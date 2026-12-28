import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES } from '../js/templates.js';
import { dither, fit, previewData, smoothArt } from '../js/render.js';
import { encodedSize, PANEL, SIZE, SLOT_BUDGET } from '../js/protocol.js';

const photoCode = TEMPLATES.find((t) => t.id === 'photo').code;
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

async function photoLayout(film, photoEdit) {
  const calls = {};
  const art = {
    save() {}, restore() {}, beginPath() {}, clip() {},
    rect(...args) { calls.clip = args; },
    drawImage(...args) { calls.image = args.slice(1); },
  };
  const draw = new AsyncFunction('art', 'ink', 'W', 'H', 'INK', 'FONTS', 'data', 'AREA', photoCode);
  const area = film ? { top: 20, bottom: 220, height: 200 } : { top: 0, bottom: 240, height: 240 };
  const result = await draw(art, {}, 240, 240, {}, {}, { photo: { width: 800, height: 400 }, photoEdit }, area);
  return { calls, result };
}

test('photo crop stays inside the film area and pans across the image', async () => {
  const left = await photoLayout(true, { zoom: 1, x: -1 });
  const right = await photoLayout(true, { zoom: 1, x: 1 });
  assert.deepEqual(left.calls.clip, [0, 20, 240, 200]);
  assert.deepEqual(left.calls.image, [-160, 20, 400, 200]);
  assert.deepEqual(right.calls.image, [0, 20, 400, 200]);
});

test('zoom, framing and photo adjustments apply without film', async () => {
  const { calls, result } = await photoLayout(false, { zoom: 2, x: 1, y: -1, brightness: 1.2, contrast: 1.3, saturation: 0.5 });
  assert.deepEqual(calls.clip, [0, 0, 240, 240]);
  assert.deepEqual(calls.image, [0, -240, 960, 480]);
  assert.deepEqual(result.dither, { brightness: 1.2, contrast: 1.3, saturation: 1.15 * 0.5 });
});

test('brightness is neutral by default and changes the rendered inks', () => {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([128, 128, 128, 255], i);
  const neutral = dither(rgba);
  assert.deepEqual(dither(rgba, { brightness: 1 }), neutral);
  const dark = dither(rgba, { brightness: 0.5 });
  const lightness = (idx) => idx.reduce((sum, i) => sum + PANEL[i][0] + PANEL[i][1] + PANEL[i][2], 0);
  assert.ok(lightness(dark) < lightness(neutral));
});

test('poster mode maps a flat color to one ink while photo mode keeps dithered tones', () => {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([128, 128, 128, 255], i);
  const poster = fit(rgba, null, { mode: 'poster' });
  const photo = fit(rgba, null, { mode: 'photo' });
  assert.equal(new Set(poster.idx).size, 1);
  assert.ok(new Set(photo.idx).size > 1);
  assert.deepEqual(fit(rgba, null).idx, photo.idx);
  assert.equal(poster.lambda, 0);
});

test('poster preview reflects fitted six-ink output and preserves the crisp ink layer', () => {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
  const ink = new Uint8ClampedArray(rgba.length);
  let state = 123456;
  for (let i = 0; i < rgba.length; i += 4) {
    state = (1664525 * state + 1013904223) >>> 0;
    rgba.set([state & 255, (state >>> 8) & 255, (state >>> 16) & 255, i % 16 ? 255 : 0], i);
  }
  ink.set([255, 0, 0, 255], 0);
  const result = fit(rgba, ink, { mode: 'poster', brightness: 1.2, contrast: 0.8, saturation: 0.5 });
  assert.equal(result.idx[0], 3);
  assert.equal(result.size, encodedSize(result.idx));
  assert.equal(result.fits, result.size <= SLOT_BUDGET);
  assert.ok(result.idx.every((i) => i >= 0 && i < PANEL.length));
  const preview = previewData(result.idx, { data: new Uint8ClampedArray(rgba.length) }).data;
  for (let i = 0; i < result.idx.length; i++) {
    assert.deepEqual(Array.from(preview.subarray(i * 4, i * 4 + 4)), [...PANEL[result.idx[i]], 255]);
  }
});

test('poster smoothing reduces speckles from noisy colors near an ink boundary', () => {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
  let state = 123456;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    state = (1664525 * state + 1013904223) >>> 0;
    const v = (x < SIZE / 2 ? 110 : 150) + ((state >>> 24) % 70) - 35;
    rgba.set([v, v, v, 255], 4 * (y * SIZE + x));
  }
  const unsmoothed = fit(rgba, null, { mode: 'poster', smoothing: 0 });
  const smoothed = fit(rgba, null, { mode: 'poster', smoothing: 2 });
  const transitions = (idx) => {
    let n = 0;
    for (let y = 0; y < SIZE; y++) for (let x = 1; x < SIZE; x++) {
      if (idx[y * SIZE + x] !== idx[y * SIZE + x - 1]) n++;
    }
    return n;
  };
  assert.ok(transitions(smoothed.idx) < transitions(unsmoothed.idx) * 0.5);
  assert.notEqual(smoothed.idx[SIZE * 120 + 20], smoothed.idx[SIZE * 120 + 220]);
  assert.deepEqual(fit(rgba, null, { mode: 'photo', smoothing: 5 }).idx, fit(rgba, null).idx);
});

test('poster smoothing composites transparent pixels as white before blurring', () => {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
  rgba.set([0, 0, 0, 255], 0);
  const out = smoothArt(rgba, 1);
  assert.deepEqual(Array.from(out.subarray(0, 4)), [142, 142, 142, 255]);
  assert.deepEqual(Array.from(out.subarray((SIZE + 1) * 4, (SIZE + 1) * 4 + 4)), [227, 227, 227, 255]);
  assert.deepEqual(Array.from(out.subarray((2 * SIZE + 2) * 4, (2 * SIZE + 2) * 4 + 4)), [255, 255, 255, 255]);
});
