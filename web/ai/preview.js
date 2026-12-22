import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { disposeModel, parseModel } from '../models.js';

export async function preview(bytes) {
  const dialog = document.getElementById('ai-preview-dialog');
  const host = document.getElementById('ai-canvas');
  const model = await parseModel(bytes.slice(0), 'glb');
  let renderer, controls, observer;
  function dispose() {
    observer?.disconnect();
    controls?.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
    host.replaceChildren();
    disposeModel(model);
  }
  try {
    const sphere = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
    if (!Number.isFinite(sphere.radius) || sphere.radius <= 0) throw Error('No finite geometry.');
    const scene = new THREE.Scene();
    model.position.sub(sphere.center);
    const key = new THREE.DirectionalLight(0xffffff, 3);
    key.position.set(2, 4, 1);
    scene.add(model, key, new THREE.HemisphereLight(0xffffff, 0x869cb3, 2));
    const camera = new THREE.PerspectiveCamera(45, 1, sphere.radius / 100, sphere.radius * 100);
    camera.position.set(1, 1, 1).normalize().multiplyScalar(sphere.radius * 3.5);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    host.append(renderer.domElement);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.maxDistance = sphere.radius * 50;
    const draw = () => renderer.render(scene, camera);
    controls.addEventListener('change', draw);
    observer = new ResizeObserver(() => {
      renderer.setSize(host.clientWidth, host.clientHeight, false);
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
      draw();
    });
    dialog.showModal();
    observer.observe(host);
    dialog.addEventListener('close', dispose, { once: true });
  } catch (error) {
    dispose();
    throw error;
  }
}
