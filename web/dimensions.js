import * as THREE from 'three';

const unitScale = { mm: 1, cm: 10, in: 25.4 };
const axes = ['X', 'Y', 'Z'];

export function drawDimensions(context, width, height, bounds, camera, unit, precision) {
  const size = bounds.getSize(new THREE.Vector3());
  const gap = size.length() * 0.07;
  const center = bounds.getCenter(new THREE.Vector3());
  const side = camera.position.clone().sub(center);
  const corner = bounds.min.clone();
  for (let axis = 0; axis < 3; axis++) {
    if (side.getComponent(axis) >= 0) corner.setComponent(axis, bounds.max.getComponent(axis));
  }
  const project = point => {
    const ndc = point.clone().project(camera);
    return ndc.z >= -1 && ndc.z <= 1
      ? { x: (ndc.x + 1) * width / 2, y: (1 - ndc.y) * height / 2 }
      : null;
  };
  const labels = [];
  context.font = '600 13px sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  function stroke(points) {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) context.lineTo(point.x, point.y);
    context.lineWidth = 4;
    context.strokeStyle = '#10151d';
    context.stroke();
    context.lineWidth = 1.4;
    context.strokeStyle = '#e2f1fd';
    context.stroke();
  }

  const projectCenter = project(center);
  for (let axis = 0; axis < 3; axis++) {
    const distance = size.getComponent(axis);
    const a = corner.clone().setComponent(axis, bounds.min.getComponent(axis));
    const b = corner.clone().setComponent(axis, bounds.max.getComponent(axis));
    // Move each callout away from the corner it measures.
    const offsetAxis = (axis + 1) % 3;
    const offset = new THREE.Vector3().setComponent(offsetAxis, side.getComponent(offsetAxis) >= 0 ? gap : -gap);
    const [originA, originB, start, end] = [a, b, a.clone().add(offset), b.clone().add(offset)].map(project);
    if (!start || !end || !originA || !originB) continue;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    const text = `${axes[axis]}: ${(distance / unitScale[unit]).toLocaleString(undefined, { maximumFractionDigits: precision })} ${unit}`;
    const half = Math.min(width / 2, context.measureText(text).width / 2 + 6);
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const nx = length > 8 ? -dy / length : 0;
    const ny = length > 8 ? dx / length : -1;
    const sign = projectCenter && nx * (mid.x - projectCenter.x) + ny * (mid.y - projectCenter.y) < 0 ? -1 : 1;
    const x = THREE.MathUtils.clamp(mid.x + nx * sign * 13, half, width - half);
    let y = THREE.MathUtils.clamp(mid.y + ny * sign * 13, 12, height - 12);
    // Try nearby positions when axis labels would collide.
    for (const delta of [0, -23, 23, -46, 46]) {
      const candidate = THREE.MathUtils.clamp(y + delta, 12, height - 12);
      if (labels.every(label => Math.abs(label.y - candidate) >= 21 || Math.abs(label.x - x) >= label.half + half)) {
        y = candidate;
        break;
      }
    }
    labels.push({ text, x, y, half });
    if (length < 8) continue;
    stroke([originA, start, end, originB]);
    for (const [tip, direction] of [[start, 1], [end, -1]]) {
      const base = { x: tip.x + dx / length * 7 * direction, y: tip.y + dy / length * 7 * direction };
      stroke([{ x: base.x + nx * 3, y: base.y + ny * 3 }, tip, { x: base.x - nx * 3, y: base.y - ny * 3 }]);
    }
  }
  for (const { text, x, y, half } of labels) {
    context.fillStyle = '#10151ded';
    context.fillRect(x - half, y - 10, half * 2, 20);
    context.fillStyle = '#f3f8ff';
    context.fillText(text, x, y, half * 2 - 4);
  }
}
