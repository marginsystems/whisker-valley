import test from 'node:test';
import assert from 'node:assert/strict';
import { ShatterChain } from '../src/chain.ts';

const make = (best = 0) => {
  const sent: [number, boolean][] = [];
  return { sent, chain: new ShatterChain(best, (n, running) => sent.push([n, running])) };
};

test('breaks inside the gap add up and the chain is reported once when it ends', () => {
  const { chain, sent } = make(500);
  chain.add(10, 0); chain.add(15, 2);
  assert.equal(chain.update(3), 0);
  assert.equal(chain.update(4.5), 25);
  assert.equal(chain.update(5), 0);
  assert.deepEqual(sent, [[25, false]]);
});

test('a pause starts a new chain', () => {
  const { chain } = make();
  chain.add(10, 0);
  chain.add(6, 10);
  assert.equal(chain.count, 6);
});

test('a running best is sent as a checkpoint, throttled, then final', () => {
  const { chain, sent } = make(20);
  chain.add(30, 0); chain.update(0);
  chain.add(5, 1); chain.update(1);
  chain.add(5, 2.5); chain.update(2.5);
  chain.add(5, 3); chain.update(3);
  chain.update(6);
  assert.equal(chain.best, 45);
  assert.deepEqual(sent, [[30, true], [40, true], [45, false]]);
});

test('knocking over one fence is not a score', () => {
  const { chain, sent } = make();
  chain.add(3, 0);
  assert.equal(chain.update(5), 3);
  assert.equal(chain.best, 0);
  assert.deepEqual(sent, []);
});

test('a chain that ends on its last checkpoint is still confirmed as final, once', () => {
  const { chain, sent } = make(20);
  chain.add(30, 0); chain.update(0);
  chain.update(3); chain.update(4);
  chain.add(10, 10); chain.update(13);
  assert.deepEqual(sent, [[30, true], [30, false]]);
});

test('a break right after the gap finishes the old chain before starting the new one', () => {
  const { chain, sent } = make(20);
  chain.add(30, 0); chain.update(0);
  chain.add(6, 3);
  assert.equal(chain.count, 6);
  assert.equal(chain.isBest, false);
  assert.deepEqual(sent, [[30, true], [30, false]]);
});
