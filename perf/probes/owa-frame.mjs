// Frame rate inside the Open Web Arcade player: the game in its sandboxed, opaque-origin iframe.
//
//   node perf/probes/owa-frame.mjs --url=https://openwebarcade.com/games/wizard
//   node perf/probes/owa-frame.mjs --dist=<abs dist dir>      (same sandbox, served locally)
//
// Opens the page in a visible Chrome window (GPU on, vsync on, audio muted), presses Play when it is
// the arcade page, attaches to the game's out-of-process frame, and records every frame there: the
// title fly-over, then mouse-and-keys play standing at the spawn, then a Meteor.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { launch, sleep } from '../lib.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true]; }));
const width = Number(args.width ?? 1440), height = Number(args.height ?? 860);

let server = null;
let url = args.url;
if (args.dist) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.ktx2': 'image/ktx2' };
  // Game on one port, a wrapper page with the arcade's iframe sandbox on another: the game gets an opaque origin, as on the arcade.
  const game = createServer(async (req, res) => {
    try { const p = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^\/+/, '') || 'index.html'; const body = await readFile(join(args.dist, p.endsWith('/') ? p + 'index.html' : p)); res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream', 'access-control-allow-origin': '*' }); res.end(body); } catch { res.writeHead(404); res.end(); }
  }).listen(8851);
  server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(args.nosandbox
      ? `<!doctype html><body style="margin:0;background:#000"><iframe id="g" src="http://127.0.0.1:8851/index.html" allow="fullscreen; gamepad; autoplay" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe></body>`
      : `<!doctype html><body style="margin:0;background:#000"><iframe id="g" src="http://127.0.0.1:8851/index.html" sandbox="allow-scripts allow-pointer-lock allow-orientation-lock" allow="fullscreen; gamepad; autoplay" referrerpolicy="no-referrer" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe></body>`);
  });
  server.listen(8850);
  server.game = game;
  url = 'http://localhost:8850/';
}

const { cdp, close } = await launch({ port: 9351, width, height, extra: [...(args.vsync ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit']), ...(args.hand ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] : [])] });
// The game frame is either out of process (its own session) or in process (its own execution context).
let frameSession = null, frameCtx = null, mainFrame = null;
cdp.on('Target.attachedToTarget', (p) => { if (p.targetInfo.type === 'iframe') { frameSession = p.sessionId; cdp.ws.send(JSON.stringify({ id: 9e6, sessionId: p.sessionId, method: 'Runtime.runIfWaitingForDebugger' })); } });
cdp.on('Runtime.executionContextCreated', (p) => { const a = p.context.auxData ?? {}; if (a.isDefault && mainFrame && a.frameId !== mainFrame && /:8851|play\.openwebarcade/.test(p.context.origin + ' ' + (p.context.name ?? '')) ) frameCtx = p.context.id; if (a.isDefault && mainFrame && a.frameId !== mainFrame) frameCtx = p.context.id; });
await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
mainFrame = (await cdp.send('Page.getFrameTree')).frameTree.frame.id;

let nextId = 1e6;
const pending = new Map();
cdp.ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.sessionId && m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const unwrap = (r) => { if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
const sendFrame = (method, params = {}) => {
  if (!frameSession) return cdp.send(method, params);
  return new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, (m) => m.error ? reject(new Error(m.error.message)) : resolve(m.result)); cdp.ws.send(JSON.stringify({ id, sessionId: frameSession, method, params })); });
};
const inFrame = async (expression) => {
  const params = { expression, awaitPromise: true, returnByValue: true, userGesture: true };
  if (!frameSession) return unwrap(await cdp.send('Runtime.evaluate', { ...params, contextId: frameCtx }));
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, (m) => { try { m.error ? reject(new Error(m.error.message)) : resolve(unwrap(m.result)); } catch (e) { reject(e); } });
    cdp.ws.send(JSON.stringify({ id, sessionId: frameSession, method: 'Runtime.evaluate', params }));
  });
};

await cdp.send('Page.navigate', { url });
if (!args.dist) {
  await cdp.waitFor(`!!document.querySelector('button') && [...document.querySelectorAll('button')].some(b => /Play in this tab/.test(b.textContent))`, 30000);
  await cdp.eval(`[...document.querySelectorAll('button')].find(b => /Play in this tab/.test(b.textContent)).click()`);
}
for (let i = 0; i < 600 && !frameSession && !frameCtx; i++) await sleep(100);
if (!frameSession && !frameCtx) { await close(); throw new Error('game frame never attached'); }
// Wait for the game to finish loading.
for (let i = 0; i < 600; i++) { try { if (await inFrame(`!!window.__wizard && !document.getElementById('loading')`)) break; } catch {} await sleep(250); }

// Records each frame's interval, the game's JS time in it, and its GPU time (EXT_disjoint_timer_query_webgl2).
const profStart = async () => { await sendFrame('Profiler.enable'); await sendFrame('Profiler.setSamplingInterval', { interval: 250 }); await sendFrame('Profiler.start'); };
const profStop = async () => {
  const { profile } = await sendFrame('Profiler.stop');
  const nodes = new Map(profile.nodes.map((n) => [n.id, n])); const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map(), incl = new Map();
  const key = (cf) => `${cf.functionName || '(anon)'} ${cf.url.split('/').pop()}:${cf.lineNumber + 1}`;
  for (let i = 0; i < profile.samples.length; i++) {
    const dt = (profile.timeDeltas[i + 1] ?? 0) / 1000; let id = profile.samples[i]; const cf = nodes.get(id).callFrame;
    if (cf.functionName === '(idle)') continue;
    self.set(key(cf), (self.get(key(cf)) ?? 0) + dt);
    const seen = new Set(); while (id !== undefined) { const k = key(nodes.get(id).callFrame); if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) ?? 0) + dt); } id = parent.get(id); }
  }
  const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 45).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${k}`);
  console.error('SELF\n' + top(self).join('\n') + '\nINCLUSIVE\n' + top(incl).join('\n'));
};
const RECORD = `(() => {
  const c = document.getElementById('game'); const gl = c.getContext('webgl2'); const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!window.__rafOrig) { window.__rafOrig = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => window.__rafOrig((t) => {
    const R = window.__rec; let q = null;
    if (R && ext && !R.busy) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); R.busy = true; }
    const st = performance.now();
    try { cb(t); } finally {
      if (R) R.cb.push(performance.now() - st);
      if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); R.busy = false; R.q.push(q); }
      if (R) for (let i = R.q.length - 1; i >= 0; i--) { const x = R.q[i]; if (gl.getQueryParameter(x, gl.QUERY_RESULT_AVAILABLE)) { if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) R.gpu.push(gl.getQueryParameter(x, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(x); R.q.splice(i, 1); } }
    }
  }); }
  const R = (window.__rec = { f: [], cb: [], gpu: [], q: [], busy: false }); let last = 0;
  const tick = (t) => { if (last) R.f.push(t - last); last = t; if (window.__rec === R) window.__rafOrig(tick); }; window.__rafOrig(tick); return true; })()`;
const STATS = `(() => { const R = window.__rec; window.__rec = null;
  const st = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const q = (k) => +s[Math.min(s.length - 1, Math.floor(k * s.length))].toFixed(1); return { mean: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1), p50: q(0.5), p95: q(0.95), worst: +s[s.length - 1].toFixed(1) }; };
  const f = R.f.slice(2); const tot = f.reduce((a, b) => a + b, 0);
  return { fps: +(1000 * f.length / tot).toFixed(1), frame: st(f), js: st(R.cb.slice(2)), gpu: st(R.gpu.slice(2)) }; })()`;
const info = await inFrame(`(() => { const c = document.getElementById('game'); const gl = c.getContext('webgl2'); const d = gl && gl.getExtension('WEBGL_debug_renderer_info'); return { origin: location.origin, opaque: self.origin, dpr: devicePixelRatio, css: [c.clientWidth, c.clientHeight], buffer: [c.width, c.height], gl: d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl && gl.getParameter(gl.RENDERER), bounce: window.__wizard.getBounceStats?.() }; })()`);
const results = { info };
if (args.cpu) await sendFrame('Emulation.setCPUThrottlingRate', { rate: Number(args.cpu) });
if (args.eval) { results.eval = await inFrame(args.eval); if (args.evalOnly) { console.log(JSON.stringify(results, null, 1)); await close(); process.exit(0); } }
if (args.pin) await inFrame(`window.__wizard.pinResolution?.(${Number(args.pin)})`);
if (args.bounce === 'off') await inFrame(`window.__wizard.setBounceEnabled?.(false)`);
results.info.timer = await inFrame(`!!document.getElementById('game').getContext('webgl2').getExtension('EXT_disjoint_timer_query_webgl2')`);
await inFrame(RECORD); await sleep(5000); results.menu = await inFrame(STATS);
if (args.hand) {
  await inFrame(`(window.__wizard.start(true), true)`);
  // The arcade page asks first, in its own panel (camera-bridge.js): press Allow there.
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    const clicked = await cdp.eval(`(() => { for (const h of document.querySelectorAll('div')) { const b = h.shadowRoot && h.shadowRoot.querySelector('button.go'); if (b && !b.disabled) { b.click(); return true; } } return false; })()`);
    if (clicked && i > 3) break;
  }
  for (let i = 0; i < 80; i++) { if (await inFrame(`window.__wizard.tracker.running`)) break; await sleep(250); }
  results.handRunning = await inFrame(`window.__wizard.tracker.running`);
  await sleep(3500);
} else { await inFrame(`window.__wizard.start(false)`); await sleep(3500); }
await inFrame(`(async () => { const w = window.__wizard; w.teleport(0, 36); w.look(0, -0.08); })()`); await sleep(1500);
if (args.evalPlay) { results.evalPlay = await inFrame(args.evalPlay); console.log(JSON.stringify(results.evalPlay, null, 1)); await close(); process.exit(0); }
if (args.breakdown) {
  // GPU time with each top-level scene group hidden, bounce on and off: what each group costs and what bounce adds to it.
  const gpu = async () => { await inFrame(RECORD); await sleep(1500); return (await inFrame(STATS)).frame.mean; };
  const names = await inFrame(`window.__wizard.scene.children.map((o, i) => i + ':' + (o.name || o.type) + ':' + (() => { let n = 0; o.traverse((m) => { if (m.isMesh) n++; }); return n; })())`);
  const rows = [];
  for (const on of [true, false]) {
    await inFrame(`window.__wizard.setBounceEnabled(${on})`); await sleep(300);
    const base = await gpu();
    rows.push(['ALL', on, base]);
    for (let i = 0; i < names.length; i++) {
      if (/Light|Camera|Object3D|Points/.test(names[i])) continue;
      await inFrame(`(() => { const o = window.__wizard.scene.children[${i}]; window.__vis = o.visible; o.visible = false; })()`); await sleep(150);
      const g = await gpu();
      await inFrame(`window.__wizard.scene.children[${i}].visible = window.__vis`);
      rows.push([names[i], on, +(base - g).toFixed(1)]);
    }
  }
  await inFrame(`window.__wizard.setBounceEnabled(true)`);
  for (const r of rows) console.error(r.join('\t'));
}
if (args.profile === 'idle') await profStart();
await inFrame(RECORD); await sleep(5000); results.idle = await inFrame(STATS);
if (args.profile === 'idle') await profStop();
results.draws = await inFrame(`(() => { const r = window.__wizard.renderer; r.info.autoReset = false; r.info.reset(); return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => { const i = { calls: r.info.render.calls, triangles: r.info.render.triangles, programs: r.info.programs.length, textures: r.info.memory.textures, geometries: r.info.memory.geometries }; r.info.autoReset = true; res(i); }))); })()`);
await inFrame(`(() => { window.__progs = new Set(window.__wizard.renderer.info.programs.map((p) => p.cacheKey)); return true; })()`);
await inFrame(`(() => { window.__loaf = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.duration > 60) window.__loaf.push({ d: Math.round(e.duration), render: Math.round(e.renderStart ? e.startTime + e.duration - e.renderStart : 0), scripts: (e.scripts || []).map((x) => ({ fn: x.sourceFunctionName || x.invoker, d: Math.round(x.duration), forced: Math.round(x.forcedStyleAndLayoutDuration || 0) })).sort((a, b) => b.d - a.d).slice(0, 5) }); }).observe({ type: 'long-animation-frame' }); return true; })()`);
await inFrame(RECORD);
await inFrame(`(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit4', key: '4' })); await new Promise(r => setTimeout(r, 40)); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Digit4', key: '4' })); })()`);
if (args.profile === 'meteor' || args.profile === true) await profStart();
await sleep(4000); results.meteor = await inFrame(STATS);
if (args.profile === 'meteor' || args.profile === true) await profStop();
await sleep(Number(args.tail ?? 0)); results.tail = args.tail ? await (async () => { await inFrame(RECORD); await sleep(5000); return inFrame(STATS); })() : null;
results.after = await inFrame(`(() => { const c = document.getElementById('game'); return { newDepth: window.__newDepth, inst: window.__wizard.getInstancerStats?.(), newPrograms: window.__wizard.renderer.info.programs.filter((p) => !window.__progs.has(p.cacheKey)).map((p) => p.name + ' ' + p.cacheKey), loaf: window.__loaf, dprNow: window.__wizard.resolution(), buffer: [c.width, c.height], bounce: window.__wizard.getBounceStats?.() }; })()`);
console.log(JSON.stringify(results, null, 1));
await close();
if (server) { server.close(); server.game.close(); }
process.exit(0);
