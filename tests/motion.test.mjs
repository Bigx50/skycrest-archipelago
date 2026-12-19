import test from 'node:test';
import assert from 'node:assert/strict';

import {
  clamp,
  lerp,
  smoothstep,
  easeInOutSmooth,
  damp,
  wrapAngle,
  dampAngle,
  advanceBlend,
} from '../src/motion.js';

test('motion helpers: clamp, lerp, smoothstep, and ease curves', () => {
  assert.equal(clamp(-2, 0, 1), 0);
  assert.equal(clamp(0.4, 0, 1), 0.4);
  assert.equal(clamp(3, 0, 1), 1);
  assert.equal(lerp(10, 20, 0.25), 12.5);
  assert.equal(smoothstep(0, 1, -1), 0);
  assert.equal(smoothstep(0, 1, 2), 1);
  assert.ok(Math.abs(smoothstep(0, 1, 0.5) - 0.5) < 1e-9);
  assert.equal(easeInOutSmooth(0), 0);
  assert.equal(easeInOutSmooth(1), 1);
  assert.ok(easeInOutSmooth(0.25) < 0.25);
  assert.ok(easeInOutSmooth(0.75) > 0.75);
});

test('motion helpers: damp is frame-rate independent and blend advances to 1', () => {
  const a = damp(0, 10, 8, 1 / 30);
  const b = damp(0, 10, 8, 1 / 60);
  const b2 = damp(b, 10, 8, 1 / 60);
  assert.ok(Math.abs(a - b2) < 1e-9, 'two 60Hz damps should match one 30Hz damp');

  assert.equal(advanceBlend(0, 0.7, 1.4), 0.5);
  assert.equal(advanceBlend(0.8, 0.7, 1.4), 1);
  assert.equal(advanceBlend(0.2, 0.1, 0), 1);

  const wrapped = wrapAngle(Math.PI + 0.2);
  assert.ok(wrapped < 0);
  const next = dampAngle(3.0, -3.0, 10, 0.016);
  assert.ok(Math.abs(wrapAngle(next - 3.0)) < 0.2);
});
