import test from 'node:test';
import assert from 'node:assert/strict';
import { download, waitFor } from '../src/hand/startup.ts';

test('a cancelled camera request stops the late stream exactly once', async () => {
  const controller = new AbortController();
  const stream = Promise.withResolvers<string>();
  const stopped: string[] = [];
  const opening = waitFor(stream.promise, controller.signal, s => stopped.push(s));
  controller.abort();
  await assert.rejects(opening, { name: 'AbortError' });
  stream.resolve('late');
  await stream.promise;
  assert.deepEqual(stopped, ['late']);
});

test('retry a broken response body once', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('ok'));
  fetch.mock.mockImplementationOnce(async () => Response.error());
  let retries = 0;
  const result = await download('asset', new AbortController().signal, () => retries++);
  assert.equal(new TextDecoder().decode(result), 'ok');
  assert.equal(retries, 1);
});

test('cancelling a stalled download skips retry', async t => {
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async () => { controller.abort(); throw controller.signal.reason; });
  await assert.rejects(download('asset', controller.signal, () => assert.fail()), { name: 'AbortError' });
});
