import * as THREE from 'three';

const key = 'sculta.appearance';
const defaults = {
  'background-color': '#283645', 'ground-color': '#526375',
  'show-ground': false, 'show-grid': false,
};

export function setupAppearance(scene, render) {
  const elements = Object.fromEntries(Object.keys(defaults).map(id => [id, document.getElementById(id)]));
  const preset = document.getElementById('background-preset');
  const dialog = document.getElementById('appearance');
  const background = new THREE.Color();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
  ground.rotation.x = -Math.PI / 2;
  const grid = new THREE.GridHelper(1, 20);
  scene.add(ground, grid);
  scene.background = background;
  let hasModel = false;

  function update(save = true) {
    const values = {};
    for (const [id, input] of Object.entries(elements)) {
      values[id] = input.type === 'checkbox' ? input.checked : input.value;
    }
    background.set(values['background-color']);
    ground.material.color.set(values['ground-color']);
    ground.visible = hasModel && values['show-ground'];
    grid.visible = ground.visible && values['show-grid'];
    const { r, g, b } = ground.material.color;
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    grid.material.color.set(luminance > 0.3 ? '#333333' : '#b9c7d3');
    elements['show-grid'].disabled = !values['show-ground'];
    preset.value = values['background-color'];
    if (preset.selectedIndex < 0) preset.value = '';
    if (save) {
      try { localStorage.setItem(key, JSON.stringify(values)); } catch { /* Settings still apply in memory. */ }
    }
    render();
  }

  function restore(values) {
    for (const [id, input] of Object.entries(elements)) {
      const value = values?.[id];
      if (input.type === 'checkbox') input.checked = typeof value === 'boolean' ? value : defaults[id];
      else input.value = /^#[a-f0-9]{6}$/i.test(value) ? value : defaults[id];
    }
  }

  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* Use defaults. */ }
  restore(saved);
  update(false);
  for (const input of Object.values(elements)) input.addEventListener('input', () => update());
  preset.addEventListener('change', () => {
    if (preset.value) {
      elements['background-color'].value = preset.value;
      update();
    } else {
      elements['background-color'].click();
    }
  });
  document.getElementById('appearance-open').onclick = () => dialog.showModal();
  document.getElementById('reset-appearance').onclick = () => { restore(defaults); update(); };

  return bounds => {
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3()).length();
    ground.position.set(center.x, bounds.min.y - size * 0.006, center.z);
    grid.position.copy(ground.position);
    grid.position.y += size * 0.002;
    ground.scale.setScalar(size * 4);
    grid.scale.setScalar(size * 4);
    if (!hasModel) {
      hasModel = true;
      update(false);
    }
  };
}
