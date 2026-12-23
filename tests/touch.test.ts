import test from 'node:test';
import assert from 'node:assert/strict';
import { TouchControls } from '../src/touch.ts';

class Pad extends EventTarget {
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  classList = { add() {}, remove() {} };
  buttons: Pad[] = [];
  querySelectorAll(): Pad[] { return this.buttons; }
  setPointerCapture(): void {}
}
const send = (el: Pad, type: string, pointerId: number, clientX = 0, clientY = 0): void => {
  el.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId, clientX, clientY, pointerType: 'touch' }));
};

function setup() {
  (globalThis as { innerWidth?: number }).innerWidth = 400;
  const held: string[] = [];
  let looked = 0;
  const input = {
    touch: true, look: () => { looked++; }, beginCut() {}, dragCut() {}, endCut() {}, cancelCut() {},
    press: (code: string) => { held.push(code); }, release: (code: string) => { if (held.includes(code)) held.splice(held.indexOf(code), 1); },
  };
  const canvas = new Pad(), jump = new Pad(), spells = new Pad();
  jump.dataset['spell'] = 'jump';
  spells.buttons = [jump];
  const el = (p: Pad): HTMLElement => p as unknown as HTMLElement;
  const touch = new TouchControls(input as never, el(canvas) as HTMLCanvasElement, el(new Pad()), el(spells), () => {});
  return { touch, canvas, jump, held, looked: () => looked };
}

// An iPhone numbers its touches from about -1,000,000,000; other devices count up from 0 or 1.
for (const id of [-1024400922, -1, 0, 7]) {
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    test(`the wizard stops when touch ${id} ends with ${end}`, () => {
      const { touch, canvas } = setup();
      send(canvas, 'pointerdown', id, 60, 500);
      send(canvas, 'pointermove', id, 60, 440);
      assert.equal(touch.walking, true);
      assert.ok(touch.stick.y < -0.9);
      send(canvas, end, id);
      assert.equal(touch.walking, false);
      assert.deepEqual({ ...touch.stick }, { x: 0, y: 0 });
    });
  }

  test(`touch ${id} can walk, look and hold a button again after letting go`, () => {
    const { touch, canvas, jump, held, looked } = setup();
    for (let round = 0; round < 2; round++) {
      send(canvas, 'pointerdown', id, 60, 500);
      send(canvas, 'pointerdown', id + 1, 300, 500);
      send(canvas, 'pointermove', id + 1, 320, 500);
      assert.equal(looked(), round + 1);
      send(jump, 'pointerdown', id + 2);
      assert.deepEqual(held, ['Space']);
      send(jump, 'pointerup', id + 2);
      assert.deepEqual(held, []);
      send(canvas, 'pointerup', id + 1);
      send(canvas, 'pointerup', id);
      assert.equal(touch.walking, false);
    }
  });
}
