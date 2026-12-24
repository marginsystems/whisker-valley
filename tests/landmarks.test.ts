import test from 'node:test';
import assert from 'node:assert/strict';
import { Landmarks } from '../src/landmarks.ts';
import { REMIX } from '../src/remix.config.ts';

const { windmill, chapel, well } = REMIX.town.landmarkNames;

/** A valley of three landmarks, one of them made of two buildings, with something else in between. */
function valley() {
  const stands = new Map<{ name: string }, number>();
  for (const name of ['windmill', 'Well_ring', 'Well_roof', 'Chapel_nave', 'fence 3']) stands.set({ name }, 10);
  const buildings = [...stands.keys()];
  const landmarks = new Landmarks(buildings, { whole: () => 10, standing: (b) => stands.get(b)! });
  const leave = (name: string, area: number): void => { stands.set(buildings.find((b) => b.name === name)!, area); };
  return { landmarks, leave, left: () => landmarks.left.map((l) => l.name), fallen: () => landmarks.look().map((l) => l.name) };
}

test('only the landmarks of the valley count', () => {
  const { landmarks, left } = valley();
  assert.deepEqual(landmarks.all.map((l) => l.name), [windmill, chapel, well]);
  assert.equal(left().length, 3);
});

test('a landmark is down once less than half of it stands, and is told once', () => {
  const { leave, left, fallen } = valley();
  leave('windmill', 5);
  assert.deepEqual(fallen(), []);
  leave('windmill', 4.9);
  assert.deepEqual(fallen(), [windmill]);
  assert.deepEqual(left(), [chapel, well]);
  leave('windmill', 0);
  assert.deepEqual(fallen(), []);
});

test('all the buildings of a landmark count together', () => {
  const { leave, fallen } = valley();
  leave('Well_roof', 0);
  assert.deepEqual(fallen(), []);
  leave('Well_ring', 9);
  assert.deepEqual(fallen(), [well]);
});

test('a valley that is built again stands again, and can come down again', () => {
  const { leave, left, fallen } = valley();
  for (const area of [0, 10, 0]) {
    for (const name of ['windmill', 'Well_ring', 'Well_roof', 'Chapel_nave']) leave(name, area);
    assert.equal(fallen().length, area ? 0 : 3);
    assert.equal(left().length, area ? 3 : 0);
  }
});
