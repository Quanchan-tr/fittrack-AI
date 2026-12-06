import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMonotoneSplinePath } from '../src/lib/splinePath.ts';

function sampleCubicBezierY(y0, cy1, cy2, y3, t) {
  const mt = 1 - t;
  return (
    mt * mt * mt * y0 +
    3 * mt * mt * t * cy1 +
    3 * mt * t * t * cy2 +
    t * t * t * y3
  );
}

test('buildMonotoneSplinePath never overshoots below zero baseline after sharp drop', () => {
  const baselineY = 200;
  const plotH = 180;
  const maxVal = 6;
  const series = [1, 6, 0, 0, 1, 0, 0, 4, 0];
  const points = series.map((v, idx) => ({
    x: 40 + idx * 70,
    y: baselineY - (v / maxVal) * plotH,
  }));

  const path = buildMonotoneSplinePath(points);
  const segments = [...path.matchAll(/C\s*([-\d.]+)\s+([-\d.]+),\s*([-\d.]+)\s+([-\d.]+),\s*([-\d.]+)\s+([-\d.]+)/g)];

  assert.equal(segments.length, points.length - 1);

  segments.forEach((seg, idx) => {
    const cy1 = Number(seg[2]);
    const cy2 = Number(seg[4]);
    const y0 = points[idx].y;
    const y3 = points[idx + 1].y;

    assert.ok(cy1 <= baselineY + 1e-6, `Segment ${idx} cp1y (${cy1}) dipped below baseline (${baselineY})`);
    assert.ok(cy2 <= baselineY + 1e-6, `Segment ${idx} cp2y (${cy2}) dipped below baseline (${baselineY})`);

    for (let step = 0; step <= 20; step++) {
      const y = sampleCubicBezierY(y0, cy1, cy2, y3, step / 20);
      assert.ok(y <= baselineY + 1e-6, `Sampled Y (${y}) at segment ${idx} dipped below baseline (${baselineY})`);
      assert.ok(y >= 20 - 1e-6, `Sampled Y (${y}) at segment ${idx} overshot peak`);
    }
  });
});

test('buildMonotoneSplinePath keeps consecutive zero points strictly flat on baseline', () => {
  const baselineY = 200;
  const points = [
    { x: 0, y: 50 },
    { x: 100, y: baselineY },
    { x: 200, y: baselineY },
    { x: 300, y: 120 },
  ];

  const path = buildMonotoneSplinePath(points);
  const segments = [...path.matchAll(/C\s*([-\d.]+)\s+([-\d.]+),\s*([-\d.]+)\s+([-\d.]+),\s*([-\d.]+)\s+([-\d.]+)/g)];
  const flatSeg = segments[1];

  assert.equal(Number(flatSeg[2]), baselineY);
  assert.equal(Number(flatSeg[4]), baselineY);
});
