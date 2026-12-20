import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { disposeModel, maxFileBytes, parseModel } from './models.js';
import { setupServers } from './servers.js';
import { setupAppearance } from './appearance.js';
import { separationDirections } from './explosion.js';
import { drawDimensions } from './dimensions.js';
import './viewer.css';

const element = id => document.getElementById(id);
const status = element('status');
const viewport = element('viewport');
const fileInput = element('file');
const fallback = element('fallback');
const tools = element('tools');
const editor = element('editor');
const demoName = 'ESP32-S3 LCD enclosure';
const hint = 'Drag to rotate · Pinch to zoom · Two-finger drag to pan';
const directions = {
  front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0],
  top: [0, 1, 0.00001], bottom: [0, -1, 0.00001], iso: [1.35, 1.1, 1.8],
};
let viewer;
let revision = 0;
let engine;

function createViewer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.localClippingEnabled = true;
  viewport.appendChild(renderer.domElement);
  const canvas = renderer.domElement;
  const dimensionLayer = document.createElement('canvas');
  dimensionLayer.className = 'dimension-layer';
  dimensionLayer.setAttribute('aria-hidden', 'true');
  viewport.appendChild(dimensionLayer);
  const dimensionContext = dimensionLayer.getContext('2d');
  const toggle = element('dimensions');
  const slider = element('explode');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42);
  camera.position.set(...directions.iso);
  const controls = new OrbitControls(camera, canvas);
  const key = new THREE.DirectionalLight(0xffffff, 2.5);
  key.position.set(4, 7, 5);
  scene.add(key, new THREE.HemisphereLight(0xeaf4ff, 0x76828b, 2));
  const section = new THREE.Plane(new THREE.Vector3(0, -1, 0));
  const measurement = new THREE.Group();
  const guides = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineDashedMaterial({ color: 0xffc76f, depthTest: false, transparent: true, opacity: 0.85 }));
  guides.frustumCulled = false;
  guides.renderOrder = 2;
  guides.visible = false;
  scene.add(measurement, guides);
  const ray = new THREE.Raycaster();
  let current;
  let pendingFrame = false;
  let measuring = false;
  let points = [];
  const pointers = new Set();
  let tap;
  const placeGround = setupAppearance(scene, render);

  function drawFrame() {
    renderer.render(scene, camera);
    if (!dimensionContext) return;
    const ratio = renderer.getPixelRatio();
    const width = dimensionLayer.width / ratio;
    const height = dimensionLayer.height / ratio;
    dimensionContext.setTransform(ratio, 0, 0, ratio, 0, 0);
    dimensionContext.clearRect(0, 0, width, height);
    if (!current || toggle.getAttribute('aria-pressed') !== 'true') return;
    const mode = element('dimension-mode').value;
    const part = current.parts[Number(element('dimension-part').value)];
    const bounds = mode === 'part' ? part.movedBounds : mode === 'exploded' ? current.viewBounds : current.bounds;
    if (mode === 'part' && !part.visible) return;
    drawDimensions(dimensionContext, width, height, bounds, camera,
      element('dimension-unit').value, Number(element('dimension-precision').value));
  }

  function render() {
    if (pendingFrame) return;
    pendingFrame = true;
    requestAnimationFrame(() => {
      pendingFrame = false;
      drawFrame();
    });
  }

  function fit(view = 'iso') {
    if (!current) return;
    const center = current.viewBounds.getCenter(new THREE.Vector3());
    const radius = current.viewBounds.getSize(new THREE.Vector3()).length() / 2;
    const direction = typeof view === 'string' ? new THREE.Vector3(...directions[view]) : view;
    const vertical = THREE.MathUtils.degToRad(camera.fov / 2);
    const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    const distance = radius * 1.15 / Math.sin(Math.min(vertical, horizontal));
    controls.target.copy(center);
    camera.position.copy(center).addScaledVector(direction.normalize(), distance);
    camera.near = Math.max(radius * 0.001, distance / 10000);
    camera.far = distance * 20;
    controls.minDistance = radius * 0.05;
    controls.maxDistance = distance * 6;
    camera.updateProjectionMatrix();
    controls.update();
    render();
  }

  new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = viewport;
    if (!width || !height) return;
    const previousAspect = camera.aspect;
    camera.aspect = width / height;
    const oldLimit = Math.min(previousAspect, 1);
    const newLimit = Math.min(camera.aspect, 1);
    if (current && newLimit < oldLimit) {
      const offset = camera.position.clone().sub(controls.target).multiplyScalar(oldLimit / newLimit);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    }
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    dimensionLayer.width = canvas.width;
    dimensionLayer.height = canvas.height;
    render();
  }).observe(viewport);
  controls.addEventListener('change', render);

  function clearMeasure() {
    for (const shape of [...measurement.children]) {
      measurement.remove(shape);
      shape.geometry.dispose();
      shape.material.dispose();
    }
    measuring = false;
    points = [];
    render();
  }

  function pickPoint(x, y) {
    const rect = canvas.getBoundingClientRect();
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    ray.setFromCamera(new THREE.Vector2(
      2 * (x - rect.left) / rect.width - 1,
      1 - 2 * (y - rect.top) / rect.height,
    ), camera);
    const hits = ray.intersectObjects(current.parts.filter(part => part.visible).map(part => part.mesh), false);
    const hit = hits.find(item => !element('cut').checked || section.distanceToPoint(item.point) >= 0);
    if (!hit) return;
    points.push(hit.point);
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(current.radius * 0.012, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffc76f, depthTest: false }),
    );
    marker.position.copy(hit.point);
    marker.renderOrder = 3;
    measurement.add(marker);
    if (points.length === 2) {
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: 0xffc76f, depthTest: false }),
      );
      line.renderOrder = 3;
      measurement.add(line);
      status.textContent = `Distance: ${format(points[0].distanceTo(points[1]))} mm`;
      measuring = false;
    } else {
      status.textContent = 'Tap the second point.';
    }
    render();
  }

  canvas.addEventListener('pointerdown', event => {
    pointers.add(event.pointerId);
    tap = pointers.size === 1 && event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
  });
  canvas.addEventListener('pointermove', event => {
    if (tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 8) tap = null;
  });
  canvas.addEventListener('pointerup', event => {
    pointers.delete(event.pointerId);
    if (tap && measuring) pickPoint(event.clientX, event.clientY);
    tap = null;
  });
  canvas.addEventListener('pointercancel', event => {
    pointers.delete(event.pointerId);
    tap = null;
  });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    status.textContent = 'Graphics context lost. Waiting for WebGL to restore…';
  });
  canvas.addEventListener('webglcontextrestored', () => {
    status.textContent = hint;
    render();
  });

  function applyTools() {
    if (!current) return;
    const { materials, bounds } = current;
    const cutting = element('cut').checked;
    element('cut-height').disabled = !cutting;
    section.constant = THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, Number(element('cut-height').value) / 100);
    const ghost = element('ghost').checked;
    for (const [material, initial] of materials) {
      material.wireframe = element('wire').checked;
      material.transparent = ghost || initial.transparent;
      material.opacity = ghost ? initial.opacity * 0.32 : initial.opacity;
      material.depthWrite = !ghost && initial.depthWrite;
      material.clippingPlanes = cutting ? [section] : null;
      material.needsUpdate = true;
    }
    render();
  }

  function updateExplosion(recalculate = false) {
    if (!current) return;
    const { parts, bounds, radius, viewBounds } = current;
    if (recalculate) current.spreadDirections = separationDirections(parts, bounds, element('explode-mode').value);
    const amount = Number(slider.value);
    const spread = (parts.length < 2 ? 0 : amount / 100) * radius * Number(element('explode-distance').value);
    element('explode-value').value = `${amount}%`;
    const offset = new THREE.Vector3();
    viewBounds.makeEmpty();
    parts.forEach((part, index) => {
      const { mesh, start, inverseParent, ancestor, movedBounds } = part;
      part.translation.copy(current.spreadDirections[index]).multiplyScalar(spread);
      offset.copy(part.translation);
      if (ancestor) offset.sub(ancestor.translation);
      mesh.position.copy(start).add(offset.applyMatrix3(inverseParent));
      movedBounds.copy(part.bounds).translate(part.translation);
      part.visible = mesh.visible && (!ancestor || ancestor.visible);
      if (part.visible) viewBounds.union(movedBounds);
    });
    if (viewBounds.isEmpty()) viewBounds.copy(bounds);
    placeGround(viewBounds);
    guides.visible = spread > 0 && element('explode-guides').checked;
    if (guides.visible) {
      const lines = [];
      for (const part of parts) {
        if (part.visible) lines.push(...part.center, ...part.center.clone().add(part.translation));
      }
      guides.geometry.dispose();
      guides.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
      guides.material.dashSize = radius * 0.045;
      guides.material.gapSize = radius * 0.025;
      guides.computeLineDistances();
    }
    render();
  }

  function fitExplosionIfNeeded() {
    const view = current.viewBounds;
    camera.updateMatrixWorld();
    const corner = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? view.max.x : view.min.x, i & 2 ? view.max.y : view.min.y,
        i & 4 ? view.max.z : view.min.z).project(camera);
      if (Math.abs(corner.x) > 0.95 || Math.abs(corner.y) > 0.95 || Math.abs(corner.z) > 1) {
        fit(camera.position.clone().sub(controls.target));
        return;
      }
    }
  }

  function show(model, name) {
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const radius = size.length() / 2;
    const parts = [];
    const materials = new Map();
    const byMesh = new Map();
    let triangles = 0;
    model.traverse(mesh => {
      if (!mesh.isMesh || !mesh.geometry.getAttribute('position')?.count) return;
      const geometry = mesh.geometry;
      triangles += Math.floor((geometry.index?.count ?? geometry.attributes.position.count) / 3) * (mesh.isInstancedMesh ? mesh.count : 1);
      const source = 'boundingBox' in mesh ? mesh : geometry;
      if (!source.boundingBox) source.computeBoundingBox();
      const partBounds = source.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      if (partBounds.isEmpty()) return;
      let parent = mesh.parent;
      while (parent && !byMesh.has(parent)) parent = parent.parent;
      const part = {
        mesh, start: mesh.position.clone(), bounds: partBounds, movedBounds: partBounds.clone(),
        center: partBounds.getCenter(new THREE.Vector3()), translation: new THREE.Vector3(),
        inverseParent: new THREE.Matrix3().setFromMatrix4(mesh.parent.matrixWorld).invert(),
        ancestor: byMesh.get(parent),
      };
      byMesh.set(mesh, part);
      parts.push(part);
      for (const material of [mesh.material].flat()) {
        materials.set(material, {
          opacity: material.opacity, transparent: material.transparent, depthWrite: material.depthWrite,
        });
      }
    });
    if (!parts.length || !Number.isFinite(radius) || radius <= 0) throw new Error('No finite 3D mesh found.');
    if (current) {
      scene.remove(current.model);
      disposeModel(current.model);
    }
    clearMeasure();
    current = { model, parts, bounds, radius, materials, viewBounds: bounds.clone() };
    scene.add(model);
    const partsList = element('parts');
    partsList.replaceChildren();
    element('assembly').hidden = parts.length < 2;
    element('explode-panel').hidden = parts.length < 2;
    const dimensionParts = element('dimension-part');
    dimensionParts.replaceChildren();
    parts.forEach(({ mesh }, index) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = true;
      input.addEventListener('change', () => {
        mesh.visible = input.checked;
        clearMeasure();
        updateExplosion();
        status.textContent = hint;
      });
      const partName = mesh.name || `Part ${index + 1}`;
      label.append(input, ` ${partName}`);
      partsList.append(label);
      dimensionParts.add(new Option(partName, index));
    });
    for (const id of ['wire', 'ghost', 'cut']) element(id).checked = false;
    element('cut-height').value = 50;
    slider.value = 0;
    updateExplosion(true);
    applyTools();
    element('name').textContent = name;
    element('details').textContent = `${size.toArray().map(format).join(' × ')} mm (X × Y × Z) · ${triangles.toLocaleString()} triangles`;
    for (const id of ['fit', 'inspect', 'share', 'appearance-open', 'dimensions']) element(id).disabled = false;
    fallback.hidden = true;
    fit();
    status.textContent = hint;
  }

  function share() {
    drawFrame();
    const screenshot = document.createElement('canvas');
    screenshot.width = canvas.width;
    screenshot.height = canvas.height;
    const context = screenshot.getContext('2d');
    context.drawImage(canvas, 0, 0);
    context.drawImage(dimensionLayer, 0, 0);
    const png = screenshot.toDataURL('image/png');
    if (window.ScultaAndroid) {
      window.ScultaAndroid.sharePng(png.slice(png.indexOf(',') + 1));
    } else {
      const link = document.createElement('a');
      link.href = png;
      link.download = 'sculta-preview.png';
      link.click();
    }
  }

  for (const id of ['wire', 'ghost', 'cut', 'cut-height']) {
    element(id).addEventListener('input', () => {
      if (id === 'cut' || id === 'cut-height') {
        clearMeasure();
        status.textContent = hint;
      }
      applyTools();
    });
  }
  function changeExplosion(recalculate) {
    clearMeasure();
    status.textContent = hint;
    updateExplosion(recalculate);
  }
  slider.oninput = () => changeExplosion(false);
  slider.onchange = fitExplosionIfNeeded;
  element('explode-mode').onchange = () => { changeExplosion(true); fitExplosionIfNeeded(); };
  element('explode-distance').onchange = () => { changeExplosion(false); fitExplosionIfNeeded(); };
  element('explode-guides').onchange = () => updateExplosion();
  element('assemble').onclick = () => { slider.value = 0; changeExplosion(false); };
  toggle.onclick = () => {
    toggle.setAttribute('aria-pressed', String(toggle.getAttribute('aria-pressed') !== 'true'));
    render();
  };
  for (const id of ['dimension-mode', 'dimension-part', 'dimension-unit', 'dimension-precision']) {
    element(id).onchange = () => {
      element('dimension-part-row').hidden = element('dimension-mode').value !== 'part';
      render();
    };
  }
  element('measure').addEventListener('click', () => {
    clearMeasure();
    measuring = true;
    tools.close();
    status.textContent = 'Tap the first point on the model.';
  });
  element('clear-measure').addEventListener('click', () => {
    clearMeasure();
    status.textContent = hint;
  });
  return { fit, share, show };
}

function format(value) {
  return value.toLocaleString(undefined, { maximumFractionDigits: 3 });
}

async function display(bytes, extension, name, request, signal) {
  if (!viewer || request !== revision) return;
  const model = await parseModel(bytes, extension);
  if (request !== revision || signal?.aborted) {
    disposeModel(model);
    return;
  }
  try {
    viewer.show(model, name);
  } catch (error) {
    disposeModel(model);
    throw error;
  }
}

setupServers(async (bytes, name, signal) => {
  if (!viewer) throw new Error('WebGL 2 is unavailable.');
  await display(bytes, name.split('.').pop().toLowerCase(), name, ++revision, signal);
}, maxFileBytes);
element('open').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  fileInput.value = '';
  if (!file) return;
  const request = ++revision;
  try {
    const extension = file.name.split('.').pop().toLowerCase();
    if (extension === 'sculta') {
      if (file.size > 256 * 1024) throw new Error('Script is larger than 256 KiB.');
      const source = await file.text();
      if (request !== revision) return;
      element('source').value = source;
      element('script-status').textContent = '';
      if (!editor.open) editor.showModal();
      return;
    }
    if (!viewer) throw new Error('WebGL 2 is unavailable.');
    if (file.size > maxFileBytes) throw new Error('File is larger than 32 MiB.');
    status.textContent = `Opening ${file.name}…`;
    await display(await file.arrayBuffer(), extension, file.name, request);
  } catch (error) {
    if (request === revision) status.textContent = error.message;
  }
});

element('script').addEventListener('click', () => editor.showModal());
element('build').addEventListener('click', async () => {
  const request = ++revision;
  const build = element('build');
  const log = element('script-status');
  build.disabled = true;
  log.textContent = 'Building…';
  try {
    if (!viewer) throw new Error('WebGL 2 is unavailable.');
    const source = element('source').value;
    if (new TextEncoder().encode(source).length > 256 * 1024) throw new Error('Script is larger than 256 KiB.');
    if (!engine) {
      const [{ loadSculta }, { default: wasmUrl }] = await Promise.all([
        import('sculta-3d/edge'), import('sculta-3d/sculta.wasm?url'),
      ]);
      engine = await loadSculta(fetch(wasmUrl));
    }
    if (request !== revision) return;
    const session = engine.createSession();
    try {
      const result = session.eval(source, { strict: true });
      log.textContent = result.text;
      if (!result.ok) return;
      const bytes = Uint8Array.from(session.exportSceneBytes('glb'));
      if (bytes.length > maxFileBytes) throw new Error('Generated model is larger than 32 MiB.');
      await display(bytes.buffer, 'glb', 'Sculta model', request);
      if (request === revision) editor.close();
    } finally {
      session.free();
    }
  } catch (error) {
    log.textContent = error.message;
  } finally {
    build.disabled = false;
  }
});

element('inspect').addEventListener('click', () => tools.showModal());
element('fit').addEventListener('click', () => viewer.fit());
element('share').addEventListener('click', () => viewer.share());
for (const button of tools.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => {
    viewer.fit(button.dataset.view);
    tools.close();
  });
}

try {
  viewer = createViewer();
  const request = ++revision;
  fetch('./esp32-case.glb').then(response => {
    if (!response.ok) throw new Error('Bundled enclosure could not be read.');
    return response.arrayBuffer();
  }).then(bytes => display(bytes, 'glb', demoName, request)).catch(error => {
    if (request === revision) status.textContent = error.message;
  });
} catch (error) {
  status.textContent = 'WebGL 2 is unavailable. Showing the bundled enclosure preview.';
}
