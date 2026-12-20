import * as THREE from 'three';

export function separationDirections(parts, bounds, mode) {
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const radial = parts.map(part => part.center.clone().sub(center));
  if (mode === 'auto') {
    const centers = new THREE.Box3().setFromPoints(parts.map(part => part.center));
    const spread = centers.getSize(new THREE.Vector3()).toArray();
    const axis = spread.indexOf(Math.max(...spread));
    const otherSpread = Math.hypot(...spread.filter((_, index) => index !== axis));
    if (spread[axis] > 2 * otherSpread) mode = String(axis);
    else if (spread[axis] < size.length() * 1e-6) mode = '1';
  }
  if (mode !== 'auto' && mode !== 'radial') {
    const axis = Number(mode);
    const ordered = parts.map((part, index) => ({ index, coordinate: part.center.getComponent(axis) }));
    ordered.sort((a, b) => a.coordinate - b.coordinate);
    const directions = [];
    ordered.forEach(({ index }, rank) => {
      directions[index] = new THREE.Vector3().setComponent(axis, 2 * rank / Math.max(1, parts.length - 1) - 1);
    });
    return directions;
  }
  // Spread coincident centers in distinct directions; radial vectors alone cannot separate them.
  const tolerance = size.length() * 1e-6;
  return radial.map((direction, index) => {
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    const fallback = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    if (direction.length() <= tolerance) return fallback;
    // A small evenly distributed component separates otherwise collinear parts.
    return direction.normalize().addScaledVector(fallback, 0.15);
  });
}
