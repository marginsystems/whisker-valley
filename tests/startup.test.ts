import test from 'node:test';
import assert from 'node:assert/strict';
import { download, startProblem, waitFor } from '../src/hand/startup.ts';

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

test('a download says how much has arrived', async t => {
  const body = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(3)); c.enqueue(new Uint8Array(5)); c.close(); } });
  t.mock.method(globalThis, 'fetch', async () => new Response(body));
  const seen: number[] = [];
  const bytes = await download('asset', new AbortController().signal, () => assert.fail(), n => seen.push(n));
  assert.equal(bytes.byteLength, 8);
  assert.deepEqual(seen, [3, 8]);
});

test('a download that fails twice is a network problem', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('gone', { status: 404 }));
  await assert.rejects(download('asset', new AbortController().signal, () => {}), { name: 'NetworkError' });
});

test('every start problem offers the other way to play, never the words of the browser', () => {
  const names = ['NotAllowedError', 'SecurityError', 'NotFoundError', 'OverconstrainedError', 'NotReadableError', 'AbortError', 'NotSupportedError', 'NetworkError', 'TimeoutError', 'SomethingNew'];
  for (const error of [...names.map(name => new DOMException('raw words', name)), new Error('raw words'), 'raw words']) {
    const said = startProblem(error, 'play with mouse and keys');
    assert.match(said, /, (or|but you can) play with mouse and keys\.$/);
    assert.doesNotMatch(said, /raw words|Error/);
  }
  assert.match(startProblem(new DOMException('', 'NotFoundError'), 'play by touch'), /^No camera found/);
  assert.match(startProblem(new DOMException('', 'NotAllowedError'), 'play by touch'), /^The camera is off/);
});
