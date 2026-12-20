import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { unzipSync } from 'three/addons/libs/fflate.module.js';

export const maxFileBytes = 32 * 1024 * 1024;
const decoder = new TextDecoder();

function checkGlb(bytes) {
  const header = new DataView(bytes);
  if (bytes.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67
      || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== bytes.byteLength
      || header.getUint32(16, true) !== 0x4e4f534a
      || header.getUint32(12, true) > bytes.byteLength - 20) {
    throw new Error('Expected a valid glTF 2.0 binary (.glb) file.');
  }
  const doc = JSON.parse(decoder.decode(new Uint8Array(bytes, 20, header.getUint32(12, true))));
  if ([...(doc.buffers ?? []), ...(doc.images ?? [])].some(item => item.uri && !item.uri.startsWith('data:'))) {
    throw new Error('Use a GLB with geometry and textures embedded.');
  }
}

async function load3mf(bytes) {
  let expanded = 0;
  const models = unzipSync(new Uint8Array(bytes), { filter(entry) {
    expanded += entry.originalSize;
    if (expanded > 64 * 1024 * 1024) throw new Error('Expanded 3MF is too large.');
    return /\.model$/i.test(entry.name);
  } });
  const documents = Object.values(models).map(data => new DOMParser().parseFromString(decoder.decode(data), 'application/xml'));
  const units = new Set(documents.map(doc => {
    if (doc.documentElement.localName !== 'model') throw new Error('Invalid 3MF model XML.');
    return doc.documentElement.getAttribute('unit') || 'millimeter';
  }));
  const scales = new Map([['micron', 0.001], ['millimeter', 1], ['centimeter', 10], ['inch', 25.4], ['foot', 304.8], ['meter', 1000]]);
  const scale = scales.get(units.values().next().value);
  if (units.size !== 1 || !scale) throw new Error('Unsupported 3MF units.');
  const manager = new THREE.LoadingManager();
  let texturesLoaded;
  manager.onStart = () => {
    texturesLoaded ??= new Promise(resolve => { manager.onLoad = resolve; });
  };
  const root = new ThreeMFLoader(manager).parse(bytes);
  await texturesLoaded;
  root.scale.setScalar(scale);
  root.rotation.x = -Math.PI / 2;
  return root;
}

export async function parseModel(bytes, extension) {
  const model = new THREE.Group();
  switch (extension) {
    case 'glb': {
      checkGlb(bytes);
      const { scene, scenes } = await new GLTFLoader().parseAsync(bytes, '');
      scene.scale.multiplyScalar(1000); // glTF metres → viewer millimetres
      model.add(scene);
      // Resources from alternate scenes can be shared with the default scene.
      model.userData.scenes = scenes;
      break;
    }
    case 'stl': {
      const geometry = new STLLoader().parse(bytes);
      const material = new THREE.MeshStandardMaterial({ color: geometry.hasColors ? 0xffffff : 0x56b6ce, vertexColors: Boolean(geometry.hasColors) });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.x = -Math.PI / 2;
      model.add(mesh);
      break;
    }
    case 'obj':
      model.add(new OBJLoader().parse(decoder.decode(bytes)));
      break;
    case '3mf':
      model.add(await load3mf(bytes));
      break;
    default:
      throw new Error('Open a GLB, STL, OBJ, 3MF, or Sculta script.');
  }
  return model;
}

export function disposeModel(model) {
  const resources = new Set();
  const images = new Set();
  for (const root of [model, ...(model.userData.scenes ?? [])]) {
    root.traverse(object => {
      if (object.geometry) resources.add(object.geometry);
      if (object.isSkinnedMesh) resources.add(object.skeleton);
      if (object.isInstancedMesh) resources.add(object);
      for (const material of [object.material].flat()) {
        if (!material) continue;
        resources.add(material);
        for (const value of Object.values(material)) {
          if (!value?.isTexture) continue;
          resources.add(value);
          if (typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap) images.add(value.image);
        }
      }
    });
  }
  for (const resource of resources) resource.dispose();
  for (const image of images) image.close();
}
