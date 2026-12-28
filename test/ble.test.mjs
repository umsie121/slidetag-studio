import test from 'node:test';
import assert from 'node:assert/strict';
import { Tag } from '../js/ble.js';
import { missingPages, SIZE } from '../js/protocol.js';

const ok = { ok: true, status: 0xff, bitmap: new Uint8Array() };
const failed = { ok: false, status: 0x68, bitmap: new Uint8Array() };
const slots = (n) => Array.from({ length: n }, (_, i) => ({ idx: new Uint8Array(SIZE * SIZE), frame: i + 2 }));

class FakeTag extends Tag {
  constructor(respond) {
    super((line) => this.lines.push(line));
    this.lines = []; this.requests = []; this.pages = []; this.respond = respond; this.disconnected = false;
  }
  async connect() {}
  disconnect() { this.disconnected = true; }
  async pause() {}
  async raw(bytes) { this.pages.push(bytes[8]); }
  async ask(label) { this.requests.push(label); return this.respond(label); }
}

test('paces every write chunk including the last one', async () => {
  const tag = new Tag();
  const calls = [];
  tag.write = { async writeValueWithoutResponse(bytes) { calls.push(`write ${bytes.length}`); } };
  tag.pause = async (ms) => { calls.push(`pause ${ms}`); };
  await tag.raw(new Uint8Array(400), 180);
  assert.deepEqual(calls, ['write 180', 'pause 20', 'write 180', 'pause 20', 'write 40', 'pause 20']);
});

test('matches notifications by command and reads only the DataView contents', async (t) => {
  let notify;
  const device = {
    name: 'MS01-test',
    addEventListener() {},
    gatt: { async connect() { return { async getPrimaryService() { return { async getCharacteristic(id) {
      return id.endsWith('0001') ? {} : { async startNotifications() {}, addEventListener(_type, fn) { notify = fn; } };
    } }; } }; } },
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth: { async requestDevice() { return device; } } } });
  t.after(() => descriptor ? Object.defineProperty(globalThis, 'navigator', descriptor) : delete globalThis.navigator);
  const tag = new Tag();
  await tag.connect();
  const pending = tag.nextReply(0x1b, 1000);
  const emit = (cmd) => {
    const bytes = Uint8Array.from([9, 9, 0x58, 0x54, 0x45, 0x04, 8, 0, cmd, 0xff, 9]);
    notify({ target: { value: new DataView(bytes.buffer, 2, 8) } });
  };
  emit(0x01);
  emit(0x1b);
  assert.equal((await pending).cmd, 0x1b);
  assert.equal((await tag.nextReply(0x01, 10)).cmd, 0x01);
});

test('stops after a save failure and reports acknowledged frames and the wipe', async () => {
  const tag = new FakeTag((label) => label.startsWith('Slot 2 (frame 3): save') ? failed : ok);
  await assert.rejects(tag.sendSlideshow(slots(3)), /Slot 2 \(frame 3\): save: tag returned status 0x68.*1 of 3.*may have been erased/);
  assert.ok(tag.disconnected);
  assert.ok(!tag.requests.some((label) => label.startsWith('Slot 3')));
  assert.match(tag.lines.at(-1), /Send stopped/);
});

test('does not request a wipe if a setup command times out', async () => {
  const tag = new FakeTag((label) => label === 'Clock' ? null : ok);
  await assert.rejects(tag.sendSlideshow(slots(1)), /Clock: no reply.*No wipe was requested/);
  assert.ok(!tag.requests.includes('Wipe slides'));
  assert.ok(tag.disconnected);
});

test('stops without sending pages if the tag refuses to clear space', async () => {
  const tag = new FakeTag((label) => label.includes(': clear') ? failed : ok);
  await assert.rejects(tag.sendSlideshow(slots(1)), /clear 4096 bytes: tag returned status 0x68/);
  assert.equal(tag.pages.length, 0);
  assert.ok(tag.disconnected);
});

test('resends only reported missing pages and stops on an incomplete bitmap', async () => {
  let saves = 0;
  const tag = new FakeTag((label) => label.includes(': save') && saves++ === 0
    ? { ...failed, bitmap: Uint8Array.of(0xb0) } : ok);
  assert.equal(await tag.sendSlideshow(slots(1)), 1);
  assert.deepEqual(tag.pages, [0, 1, 2, 3, 1]);
  assert.ok(tag.lines.some((line) => line.includes('resending pages 2')));

  const bad = new FakeTag((label) => label.includes(': save') ? failed : ok);
  await assert.rejects(bad.sendSlideshow(slots(1)), /status 0x68/);
  assert.equal(bad.requests.filter((label) => label.includes(': save')).length, 1);
  assert.deepEqual(missingPages({ ...failed, bitmap: Uint8Array.of(0x7f) }, 9), []);
});
