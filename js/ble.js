// Web Bluetooth sender (Chrome on Mac/Android/Windows, Bluefy on iPhone). Mirrors the Kodak app's
// slideshow batch: clock sync, play in order, wipe slides, then per slot: clear space, pages, save.
import * as P from './protocol.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WRITE_GAP_MS = 20;
const SAVE_WAIT_MS = 500;

export const supported = () => !!(navigator.bluetooth && navigator.bluetooth.requestDevice);

export class Tag {
  constructor(log = () => {}) { this.log = log; this.device = null; this.write = null; this.replies = []; this.waiters = []; }

  async connect() {
    if (!this.device) {
      this.device = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'MS01' }], optionalServices: [P.SERVICE] });
      this.device.addEventListener('gattserverdisconnected', () => this.log('Disconnected'));
    }
    this.log(`Connecting to ${this.device.name}`);
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(P.SERVICE);
    this.write = await svc.getCharacteristic(P.WRITE);
    const notify = await svc.getCharacteristic(P.NOTIFY);
    await notify.startNotifications();
    notify.addEventListener('characteristicvaluechanged', (e) => {
      const v = e.target.value;
      const r = P.parseReply(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
      if (!r) return;
      const i = this.waiters.findIndex((w) => w.cmd === r.cmd);
      if (i >= 0) this.waiters.splice(i, 1)[0].resolve(r);
      else this.replies.push(r);
    });
  }

  disconnect() { try { this.device?.gatt?.disconnect(); } catch { /* already gone */ } }

  pause(ms) { return sleep(ms); }

  nextReply(cmd, ms = 10000) {
    const i = this.replies.findIndex((r) => r.cmd === cmd);
    if (i >= 0) return Promise.resolve(this.replies.splice(i, 1)[0]);
    return new Promise((resolve) => {
      const w = { cmd, resolve: (r) => { clearTimeout(t); resolve(r); } };
      const t = setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); resolve(null); }, ms);
      this.waiters.push(w);
    });
  }

  async raw(bytes, chunk) {
    for (let i = 0; i < bytes.length; i += chunk) {
      await this.write.writeValueWithoutResponse(bytes.subarray(i, i + chunk));
      await this.pause(WRITE_GAP_MS);
    }
  }

  async ask(label, bytes) {
    this.replies = [];
    await this.raw(bytes, 180);
    const r = await this.nextReply(bytes[6]);
    this.log(`${label}: ${r ? (r.ok ? 'ok' : `status 0x${r.status.toString(16).padStart(2, '0')}`) : 'no reply'}`);
    return r;
  }

  /** slots: [{ idx, frame }] in slideshow order (1..12). onProgress(fraction, text). */
  async sendSlideshow(slots, { chunk = 180, onProgress = () => {} } = {}) {
    let good = 0, wipeRequested = false, stage = 'Preparing transfer';
    const requireOk = (label, reply) => {
      if (!reply) throw new Error(`${label}: no reply from the tag`);
      if (!reply.ok) throw new Error(`${label}: tag returned status 0x${reply.status.toString(16).padStart(2, '0')}`);
    };
    try {
      if (!Number.isInteger(chunk) || chunk < 20 || chunk > 512) throw new Error('Write size must be between 20 and 512 bytes');
      const payloads = slots.map((s) => P.encode(s.idx));
      const totalPages = payloads.reduce((n, p) => n + P.pages(p).length, 0);
      let sentPages = 0;
      stage = 'Connecting';
      await this.connect();
      stage = 'Clock'; requireOk(stage, await this.ask(stage, P.timeSync()));
      stage = 'Play in order'; requireOk(stage, await this.ask(stage, P.playInOrder()));
      stage = 'Wipe slides'; wipeRequested = true;
      requireOk(stage, await this.ask(stage, P.deleteAllSlides()));
      for (let k = 0; k < payloads.length; k++) {
        const slot = k + 1, last = slot === payloads.length, pgs = P.pages(payloads[k]);
        const label = `Slot ${slot}${slots[k].frame ? ` (frame ${slots[k].frame})` : ''}`;
        stage = `${label}: clear ${payloads[k].length} bytes`;
        requireOk(stage, await this.ask(stage, P.clearSpace(payloads[k].length)));
        let todo = pgs.map((_, i) => i), reply = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          for (const i of todo) {
            stage = `${label}: sending page ${i + 1} of ${pgs.length}`;
            await this.raw(pgs[i], chunk);
            if (attempt === 0) onProgress(++sentPages / totalPages, `Slot ${slot} of ${payloads.length}`);
          }
          await this.pause(SAVE_WAIT_MS);
          stage = `${label}: save${last ? ' + show' : ''}`;
          reply = await this.ask(stage, P.saveSlot(slot, last));
          if (!reply || reply.ok) break;
          todo = P.missingPages(reply, pgs.length);
          if (!todo.length || attempt === 2) break;
          this.log(`${label}: resending pages ${todo.map((i) => i + 1).join(', ')}`);
        }
        requireOk(stage, reply);
        good++;
        await this.pause(100);
      }
      onProgress(1, `${good} of ${payloads.length} slots saved`);
      return good;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const context = message.startsWith(stage) ? message : `${stage}: ${message}`;
      const summary = wipeRequested ? `${good} of ${slots.length} frames acknowledged before stopping. The tag's previous slides may have been erased.` : 'No wipe was requested.';
      this.log(`Send stopped: ${context}. ${summary}`);
      if (e?.name === 'NotFoundError') throw e;
      throw new Error(`${context}. ${summary}`, { cause: e });
    } finally {
      this.disconnect();
    }
  }
}
