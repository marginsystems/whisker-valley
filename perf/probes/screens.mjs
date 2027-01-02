#!/usr/bin/env node
/**
 * Every screen of the game at the sizes people play it: as pictures, and with --check also as checks.
 *
 *   node perf/probes/screens.mjs --dist=<abs dist dir> --out=<dir> [--only=desk,phone-hand] [--shots=1720-2-menu] [--check] [--sharp]
 *
 * Without --check it only takes the pictures and prints what it saw, so it also runs on an older build.
 * The checks: no change of the interface jumps from one frame to the next, the keyboard reaches everything, nothing
 * lies over something else or off the screen, and every way the camera or the download can fail says what to do.
 * The world is drawn for the pictures alone, and coarse and without shadows unless --sharp: a whole frame takes many
 * seconds without a graphics card.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, sleep } from '../lib.mjs';
import { serve } from '../serve.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true]; }));
const out = String(args.out ?? 'perf/out/screens');
mkdirSync(out, { recursive: true });
const only = args.only ? String(args.only).split(',') : null;
const shots = args.shots ? String(args.shots).split(',') : null;
const check = !!args.check;
const began = Date.now();

const SIZES = {
  1720: { width: 1720, height: 968 },
  900: { width: 900, height: 506 }, // the box the arcade page plays a game in on a laptop
  390: { width: 390, height: 844, touch: true },
  366: { width: 366, height: 229, touch: true }, // the same on a phone
  844: { width: 844, height: 390, touch: true },
};
/** The game loads once for each of these and is then shown at each size in turn. */
const PAGES = {
  desk: { sizes: ['1720', '900'] },
  phone: { sizes: ['390', '366', '844'] },
  'phone-hand': { sizes: ['390', '366'], hand: true },
  'desk-hand': { sizes: ['1720', '900'], hand: true },
  fail: { sizes: ['1720', '366'], fail: true },
};

/** Before any game script: few pixels, and no drawing until a picture is wanted. */
const QUIET = `(() => {
  Object.defineProperty(window, 'devicePixelRatio', { get: () => window.__dpr ?? ${args.sharp ? 1 : 0.25} });
  const gl = WebGL2RenderingContext.prototype;
  let draw = false, shadows = ${!!args.sharp}, map = false; // map: the shadow map is what is being drawn
  const hush = (on, k, skips) => { const real = on[k]; if (real) on[k] = function (...a) { if (draw && !(skips && map && !shadows)) return real.apply(this, a); }; };
  for (const k of ['clear', 'blitFramebuffer']) hush(gl, k, false);
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) hush(gl, k, true);
  const { viewport, getExtension } = gl;
  gl.viewport = function (x, y, w, h) { map = w === h && w >= 1024; return viewport.call(this, x, y, w, h); };
  gl.getExtension = function (name) { // batches are drawn through this one
    const e = getExtension.call(this, name);
    if (e && name === 'WEBGL_multi_draw' && !e.hushed) {
      e.hushed = true;
      for (const k of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']) hush(e, k, true);
    }
    return e;
  };
  // Two whole frames, because shadows take turns. The canvas keeps the last one until the next picture.
  window.__draw = (whole = false) => new Promise((done) => {
    const was = shadows;
    shadows ||= whole;
    let n = 0;
    const turn = () => { draw = ++n < 3; if (draw) requestAnimationFrame(turn); else { shadows = was; done(true); } };
    requestAnimationFrame(turn);
  });
  const ids = new WeakMap();
  let n = 0;
  const seen = (el, moving) => { // how much of it shows, and whether it or something around it is on the move
    let o = 1, m = false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const c = getComputedStyle(e);
      if (c.visibility === 'hidden' || c.display === 'none') o = 0;
      o *= Number(c.opacity);
      m ||= moving.has(e);
    }
    return [+o.toFixed(3), m];
  };
  const name = (el) => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : '')) + (el.id || !el.parentElement ? '' : ' in ' + (el.closest('[id]')?.id ?? ''));
  // Everything painted, frame by frame: what it says, how much of it shows and where it is. Words without a box of their
  // own are where their letters are, not where the element that holds them ends. A number may gain a digit, but not the
  // room it is given.
  const range = document.createRange();
  window.__frame = () => {
    const f = { t: document.timeline.currentTime, of: {}, layout: false }; // the clock the motion runs on
    const moving = new Set();
    for (const a of document.getAnimations()) {
      if (a.playState !== 'running' || !a.effect?.target || a.effect.getComputedTiming().iterations === Infinity) continue;
      moving.add(a.effect.target);
      f.layout ||= /rows|height|width|margin/i.test(a.transitionProperty ?? JSON.stringify(a.effect.getKeyframes()));
    }
    for (const el of document.querySelectorAll('#menu *, #hud *, #loading *')) {
      const words = [...el.childNodes].filter((c) => c.nodeType === 3).map((c) => c.data.trim()).join(' ').trim();
      if (!words && !el.matches('.bar, .seg i, .seg, button, .title-fold, .title-scrim, #planet-pill, #combo, #cam-wrap, #coach, .spell, .load-how')) continue;
      let r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (words && !/^[\\d.]+$/.test(words)) {
        const c = getComputedStyle(el);
        if (c.backgroundImage === 'none' && /^rgba\\(.*, 0\\)$/.test(c.backgroundColor)) { range.selectNodeContents(el); r = range.getBoundingClientRect(); }
      }
      if (!ids.has(el)) ids.set(el, ++n);
      const [shows, moves] = seen(el, moving);
      f.of[ids.get(el)] = [name(el), words, shows, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), moves];
    }
    return f;
  };
  window.__watch = (act, ms) => new Promise((done) => {
    const frames = [window.__frame()];
    Promise.resolve(act()).catch(() => {});
    const end = performance.now() + ms;
    const tick = () => { frames.push(window.__frame()); performance.now() < end ? requestAnimationFrame(tick) : done(frames); };
    requestAnimationFrame(tick);
  });
})();`;
/** What a browser answers on a computer without a camera. */
const NO_CAMERA = `navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Requested device not found', 'NotFoundError'));`;

const bad = [];
const note = (id, line) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(4)} s  ${id.padEnd(9)} ${line}`);

/**
 * What jumped: showed or vanished, changed its words in plain sight, or moved most of its way, all within one frame.
 * After a slow frame a fade looks like a cut too: there, only a change with no motion behind it counts.
 */
function jumps(frames) {
  const found = new Set();
  let slow = 0;
  const way = {};
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    const late = b.t - a.t > 50;
    if (late) slow++;
    if (b.t - a.t > 500) continue; // long enough for a whole fade: this pair proves nothing
    for (const id of new Set([...Object.keys(a.of), ...Object.keys(b.of)])) {
      const p = a.of[id], q = b.of[id], was = p?.[2] ?? 0, is = q?.[2] ?? 0;
      const what = `${(q ?? p)[0]} "${(q ?? p)[1].slice(0, 30)}"`;
      const faded = late && (p?.[7] || q?.[7]);
      if (Math.abs(is - was) > 0.75 && !faded) found.add(`${what} ${is > was ? 'appeared' : 'vanished'} in one frame`);
      if (!p || !q || Math.min(was, is) < 0.3) continue;
      if (p[1] !== q[1] && !/^[\d.]*$/.test(q[1])) found.add(`${q[0]} changed "${p[1].slice(0, 24)}" to "${q[1].slice(0, 24)}" in one frame`);
      for (const k of [3, 4, 5, 6]) {
        const w = (way[`${id}.${k}`] ??= { what, from: p[k], to: 0, max: 0, k });
        w.to = q[k];
        if (!faded && !(late && (a.layout || b.layout))) w.max = Math.max(w.max, Math.abs(q[k] - p[k]));
      }
    }
  }
  for (const w of Object.values(way)) {
    const all = Math.abs(w.to - w.from);
    if (all > 8 && w.max > all * 0.7) found.add(`${w.what} ${['', '', '', 'moved sideways', 'moved', 'changed width', 'changed height'][w.k]} by ${w.max} of ${all} px in one frame`);
  }
  return { found: [...found], frames: frames.length, slow };
}

// One browser for all of them: it keeps the compiled shaders, so only the first load is slow.
const b = await launch({ port: 9400, width: 1720, height: 968, seed: 3, extra: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const { cdp } = b;
const files = [], asked = new Map();
cdp.on('Network.responseReceived', (p) => asked.set(p.requestId, p.response.url));
cdp.on('Network.loadingFinished', (p) => files.push([asked.get(p.requestId) ?? '', p.encodedDataLength]));
await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: QUIET });

async function run(page, i) {
  const { sizes, hand = false, fail = false } = PAGES[page];
  let screen = SIZES[sizes[0]], job = page;
  const server = await serve(String(args.dist), 8900 + i); // its own address, so nothing is remembered from the page before
  files.length = b.logs.length = 0;
  const camera = hand ? null : await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: NO_CAMERA });
  const wrong = (line) => { bad.push(`${job}: ${line}`); note(job, `WRONG ${line}`); };
  const expect = (ok, line) => { if (check && !ok) wrong(line); };
  try {
    const pixels = (deviceScaleFactor) => cdp.send('Emulation.setDeviceMetricsOverride', { width: screen.width, height: screen.height, deviceScaleFactor, mobile: !!screen.touch });
    const resize = async (size) => {
      screen = SIZES[size];
      job = `${size}${hand ? '-hand' : fail ? '-fail' : ''}`;
      await pixels(screen.width > 1000 ? 1 : 2);
      await sleep(300);
      // A tip that is on the screen slides to its new place: wait for it.
      await cdp.eval(`Promise.race([new Promise((r) => setTimeout(r, 4000)), Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => 0)))]).then(() => true)`);
    };
    const each = async (fn) => { for (const size of sizes) { await resize(size); await fn(size); } await resize(sizes[0]); };
    await resize(sizes[0]);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: !!screen.touch, maxTouchPoints: 5 });
    await cdp.send('Network.setBlockedURLs', { urls: fail ? ['*gothic_buildings.glb*'] : [] });
    const shot = async (name, quality = 88, whole = false) => {
      if (shots && !shots.includes(`${job}-${name}`)) return;
      await cdp.eval(`window.__draw(${whole})`);
      const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality });
      writeFileSync(join(out, `${job}-${name}.jpg`), Buffer.from(r.data, 'base64'));
    };
    const text = (sel) => cdp.eval(`(document.querySelector('${sel}')?.innerText ?? '').replace(/\\s+/g, ' ').trim()`);
    const key = async (code, k = code, windowsVirtualKeyCode = 0) => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: k, windowsVirtualKeyCode, ...(k === ' ' || k === 'Enter' ? { text: k === ' ' ? ' ' : '\r' } : {}) });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, windowsVirtualKeyCode });
    };
    const focus = () => cdp.eval(`document.activeElement?.id || document.activeElement?.closest('[id]')?.id || document.activeElement?.tagName`);
    /** Do something and, when checking, prove that nothing jumped while it happened. */
    const act = async (what, code, ms = 900) => {
      if (!check) { await cdp.eval(`(${code}, true)`); await sleep(ms); return; }
      // Few pixels while it moves: painting them takes this computer long, and a slow frame makes a fade look like a cut.
      // The hand tracker stands still for the same reason: it looks at a picture only when the video has a new one.
      // Once the camera is off there is nothing to play, and asking for it would never be answered.
      const video = (what) => (hand ? cdp.eval(`(() => { const v = window.__wizard.tracker.video; return !v.srcObject?.active || Promise.resolve(v.${what}()).catch(() => 0).then(() => true); })()`) : null);
      await video('pause');
      await pixels(0.5);
      await sleep(250);
      const j = jumps(await cdp.eval(`window.__watch(() => (${code}), ${ms})`));
      await pixels(screen.width > 1000 ? 1 : 2);
      await video('play');
      note(job, `${what}: ${j.frames - 1} frames${j.slow ? `, ${j.slow} of them slow` : ''}${j.found.length || j.frames < 7 ? '' : ', smooth'}`);
      for (const f of j.found) wrong(`${what}: ${f}`);
      if (j.frames < 7) wrong(`${what}: too few frames to tell`);
    };
    const click = (sel) => `document.querySelector('${sel}').click()`;
    /** Boxes that must stay on the screen, clear of each other and of the arcade's own button in the top left corner. */
    const layout = async (where, boxes, scrolls = false) => {
      if (!check) return;
      const found = await cdp.eval(`(() => {
        const list = ${JSON.stringify(boxes)}.flatMap((s) => [...document.querySelectorAll(s)].map((el) => ({ s: s + (el.innerText ? ' "' + el.innerText.slice(0, 18).replace(/\\s+/g, ' ') + '"' : ''), el, r: el.getBoundingClientRect() })))
          .filter(({ el, r }) => { if (!r.width || !r.height) return false; for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden' || Number(c.opacity) < 0.3) return false; } return true; });
        const out = [];
        for (const { s, r } of list) {
          if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || (r.bottom > innerHeight + 1 && !${scrolls})) out.push(s + ' is off the screen: ' + [r.left, r.top, r.right, r.bottom].map(Math.round));
          if (r.left < 46 && r.top < 44) out.push(s + ' is under the arcade button');
        }
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          if (w > 2 && h > 2) out.push(a.s + ' lies over ' + b.s);
        }
        return out;
      })()`);
      for (const f of found) wrong(`${where}: ${f}`);
    };
    /** Breaks every landmark but these. */
    const raze = (...keep) => `(() => {
      const { landmarks, chunks } = window.__wizard;
      for (const l of landmarks.left.filter((l) => !${JSON.stringify(keep)}.includes(l.name))) {
        for (const c of chunks.list.filter((c) => c.fixed && l.buildings.includes(c.from))) {
          const at = c.object.position.clone();
          chunks.shatter(c, at, 2, at.clone().set(0, 2, 0), 5);
        }
      }
    })()`;
    /** What a longer game shows: the count on the label, the last three landmarks, and then none. */
    const goOn = async (signs) => {
      if (await cdp.eval('!window.__wizard.landmarks')) return; // an older build
      const says = async (sel, want, what) => {
        await cdp.waitFor(`${want}.test(document.querySelector('${sel}').innerText.replace(/\\s+/g, ' ').trim()) && !document.querySelector('${sel}').getAnimations({ subtree: true }).length`, 60000).catch(() => {});
        const line = await text(sel);
        note(job, `${what}: "${line}"`);
        expect(want.test(line), `${what}, but it says "${line}"`);
      };
      await cdp.eval('(window.__wizard.chunks.rebuild(), true)');
      await says('#planet-pill', /1\.0G ?12 standing$/i, 'a whole valley');
      await cdp.eval(`(${raze('Cottage', 'Crypt', 'Windmill', 'Well')}, true)`);
      await sleep(4000); // breaking so much holds the page up, so the motion is watched on a small one
      await act('three landmarks left', raze('Cottage', 'Crypt', 'Windmill'), 3000);
      await says('#planet-pill', /3 standing$/i, 'the label');
      await says('#coach', /^3 left Cottage, windmill, crypt$/, 'the tip');
      await each(async () => { await layout('three left', HUD); await shot('15-three-left'); });
      await cdp.eval(`(${raze('Cottage')}, true)`);
      await sleep(4000);
      await act('the last landmark', raze(), 4400);
      await says('#planet-pill', /all down$/i, 'the label');
      await says('#coach', signs, 'the way on');
      await each(async () => {
        await cdp.eval(`(window.__wizard.chunks.rebuild(), true)`);
        await says('#planet-pill', /12 standing$/i, 'built again');
        await cdp.eval(`(${raze()}, true)`);
        await cdp.waitFor(`/valley is yours/i.test(document.querySelector('#cast-name').innerText)`, 60000).catch(() => wrong('nothing marks the end'));
        await sleep(700);
        // In the smallest box the big line has to share its place with the spell buttons.
        await layout('all down', [...HUD, ...(screen.height < 300 ? [] : ['#cast-name b'])]);
        await shot('16-all-down');
      });
      await cdp.eval(`(window.__wizard.chunks.rebuild(), true)`);
      await says('#planet-pill', /12 standing$/i, 'built again');
    };
    const HUD = ['.spell', '#planet-pill', '#coach', '#cam-wrap', '#touch-menu', '#hints > span', '#gesture-cue'];

    const started = Date.now();
    await cdp.send('Page.navigate', { url: server.url });
    await cdp.waitFor(`!!document.querySelector('#loading .bar i') && document.readyState !== 'loading'`, 60000);
    await sleep(900);
    if (fail) {
      await cdp.waitFor(`!!document.querySelector('#loading.failed')`, 90000).catch(() => {});
      await sleep(900);
      note(job, `a file did not load: "${await text('#loading .load-msg')}" and a button "${await text('#loading button')}"`);
      expect(await cdp.eval(`!!document.querySelector('#loading.failed') && !document.querySelector('#loading button').inert`), 'no way out of a failed download');
      for (const size of sizes) {
        await resize(size);
        await layout('failed', ['#loading .load-title', '#loading .load-msg', '#loading button']);
        await shot('13-failed');
      }
      return;
    }
    if (!hand) for (const size of [...sizes].reverse()) { // ends on the first size, which the rest starts with
      await resize(size);
      await layout('loading', ['.load-seal', '.load-title', '#loading .bar', '.load-msg', '.load-how']);
      await shot('1-loading');
    }
    await cdp.waitFor('!!(window.__perf && window.__perf.loadedAt) && !!window.__wizard', 240000);
    note(job, `loaded in ${((Date.now() - started) / 1000).toFixed(1)} s, ${(files.reduce((n, f) => n + f[1], 0) / 1e6).toFixed(1)} MB in ${files.length} files`);
    await cdp.eval('window.__wizard.pinResolution(window.devicePixelRatio)');
    await sleep(1400);

    const ESC = `(document.pointerLockElement ? document.exitPointerLock() : dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' })))`;
    // In the smallest box the menu scrolls: there its title and both play buttons have to show without that.
    const menu = () => ['#menu h1', '#play-hand', '#play-mouse', '#hud .spell', '#hud #planet-pill', '#hud #touch-menu', ...(screen.height < 300 ? [] : ['.title-kicker', '#menu .sub', '#toggle-controls', '#restore', '#menu .note', '#menu-status p', '#menu .seg', '#menu .pick > span'])];
    if (hand) {
      const before = files.length, t = Date.now();
      await cdp.eval(`(window.__said = [], new MutationObserver(() => { const s = document.querySelector('#menu-status').innerText.trim(); if (window.__said.at(-1) !== s) window.__said.push(s); }).observe(document.querySelector('#menu-status'), { childList: true, characterData: true, subtree: true }), true)`);
      // Its files come a little later: unpacking them holds the page up, and the motion is wanted first.
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 1500, downloadThroughput: -1, uploadThroughput: -1 });
      await act('asking for the camera', 'void window.__wizard.start(true)', 1400);
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await cdp.waitFor('window.__wizard.tracker.running', 180000).catch(async (e) => { note(job, `hand did not start: ${await text('#menu-status')}`); throw e; });
      note(job, `hand started in ${((Date.now() - t) / 1000).toFixed(1)} s, ${(files.slice(before).reduce((n, f) => n + f[1], 0) / 1e6).toFixed(1)} MB more; said: ${JSON.stringify(await cdp.eval('window.__said'))}`);
      for (const size of sizes) {
        await resize(size);
        await sleep(size === sizes[0] ? 3400 : 3000);
        note(job, `no hand yet: "${await text('#gesture-cue')}", webcam says "${await text('#cam-label')}"`);
        await layout('waiting for a hand', HUD);
        await shot('8-hand');
        await cdp.eval(`(window.__wizard.gesture('fireball'), true)`); await sleep(500);
        note(job, `with a hand, tip: "${await text('#coach')}"`);
        await shot('9-hand-cue');
        await sleep(900);
        await layout('casting', HUD);
      }
      await resize(sizes[0]);
      // Tips wait while no hand is in view, so one is shown now and then: too short to cast anything.
      await cdp.eval(`(() => {
        const { tracker, gesture } = window.__wizard, inject = tracker.inject.bind(tracker);
        let hand = null;
        tracker.inject = (f) => { hand = f ?? hand; inject(f); };
        setInterval(() => {
          if (!hand) return;
          inject({ ...hand, t: performance.now() });
          requestAnimationFrame(() => requestAnimationFrame(() => inject(null)));
        }, 800);
        gesture('fireball');
        return true;
      })()`);
      await sleep(1600);
      await goOn(/^Thumbs up 👍 Hold it, then walk in/);
      await act('opening the menu', ESC);
      if (check && await cdp.eval(`document.querySelector('#menu').inert`)) await act('Esc once more', ESC); // the first one only gave the mouse back
      for (const size of sizes) { await resize(size); await layout('paused', menu()); await shot('10-hand-menu'); }
      if (check) {
        await resize(sizes[0]);
        expect((await text('#menu .primary')) === 'Continue', `the first button of a paused hand game says "${await text('#menu .primary')}"`);
        await act('carrying on', click('#menu .primary'), 1000);
        await act('the camera goes off', `(() => { const t = window.__wizard.tracker.video.srcObject.getVideoTracks()[0]; t.stop(); t.dispatchEvent(new Event('ended')); })()`);
        note(job, `camera off: "${await text('#menu-status')}"`);
        expect(/camera went off/i.test(await text('#menu-status')) && await cdp.eval(`!document.querySelector('#menu').inert`), 'a lost camera is not told');
        for (const size of sizes) { await resize(size); await shot('14-camera-off'); }
        // And once more while the tracker is still starting.
        await cdp.eval(`(() => {
          const md = navigator.mediaDevices, open = md.getUserMedia.bind(md);
          md.getUserMedia = async (what) => { const s = await open(what); setTimeout(() => { const t = s.getVideoTracks()[0]; t.stop(); t.dispatchEvent(new Event('ended')); }, 60); return s; };
          document.querySelector('#menu .primary').click();
        })()`);
        await sleep(2500);
        note(job, `camera off while starting: "${await text('#menu-status')}"`);
        expect(/^The camera did not start/.test(await text('#menu-status')), 'a camera lost while the tracker starts is not told');
      }
      return;
    }

    await each(async () => { await layout('menu', menu()); await shot('2-menu'); });
    await act('opening the spells', click('#toggle-controls'));
    await each(async () => {
      if (check) expect(await cdp.eval(`(() => { const m = document.querySelector('#menu'); return m.scrollWidth <= m.clientWidth + 1; })()`), 'the menu scrolls sideways');
      await layout('spells', ['.title-kicker', '#menu h1', '#menu .sub', '#play-hand', '#play-mouse', '#toggle-controls', '#menu .note', '.title-fold', '#menu .seg', '#menu .pick > span'], true);
      await shot('3-spells');
    });
    await act('closing the spells', click('#toggle-controls'), 800);
    if (!screen.touch) {
      await key('Tab', 'Tab', 9); await sleep(350);
      note(job, `Tab on the menu focuses: ${await focus()}`);
      expect(await focus() === 'play-hand', 'Tab does not reach the first button');
      await shot('4-focus');
      if (check) {
        const stops = [];
        for (let k = 0; k < 7; k++) { await key('Tab', 'Tab', 9); stops.push(await focus()); }
        note(job, `then: ${stops.join(', ')}`);
        for (const want of ['play-mouse', 'toggle-controls', 'hand-seg', 'mood-seg', 'view-seg', 'sound-seg']) expect(stops.includes(want), `Tab never reaches ${want}`);
      }
      await cdp.eval('document.activeElement?.blur()');
    }
    if (check) {
      await act('picking a sky', click('#mood-seg [value="sunset"]'), 800);
      await act('the sky back', click('#mood-seg [value="meadow"]'), 800);
      const edges = await cdp.eval(`[...document.querySelectorAll('#menu *, #hud *, #loading *')].filter((el) => { const c = getComputedStyle(el); return el.getClientRects().length && ['Top', 'Left', 'Right', 'Bottom'].some((s) => parseFloat(c['border' + s + 'Width']) > 0); }).map((el) => el.id || el.className)`);
      expect(!edges.length, `borders on ${edges}`);
    }

    // This computer has no camera: what does someone without one see?
    const t = Date.now();
    await act('asking for a camera that is not there', 'void window.__wizard.start(true)', 1500);
    await cdp.waitFor(`(() => { const s = document.querySelector('#menu-status'); return s.classList.contains('show') && /not found|no camera found/i.test(s.innerText); })()`, 60000).catch(() => {});
    await sleep(600);
    note(job, `no camera, after ${((Date.now() - t) / 1000).toFixed(1)} s: "${await text('#menu-status')}"`);
    expect(/^No camera found/.test(await text('#menu-status')), 'a missing camera is not told in plain words');
    await each(async () => { await layout('no camera', menu()); await shot('5-no-camera'); });

    if (screen.touch) await act('starting', click('#play-mouse'), 1000);
    else { await cdp.eval(`(document.querySelector('#play-mouse').focus(), true)`); await key('Space', ' ', 32); await sleep(900); }
    expect(await cdp.eval(`document.querySelector('#menu').inert === true && document.querySelector('#hud').inert === false`), 'the play button did not start the game');
    if (await cdp.eval(`!document.querySelector('#menu').classList.contains('hidden')`)) await cdp.eval('(window.__wizard.start(false), true)'); // an older build has no keyboard start
    await cdp.eval(`(window.__wizard.teleport(0, 36), window.__wizard.look(0, -0.08), true)`);
    await sleep(2600);
    note(job, `first tip: "${await text('#coach')}"; cue: "${await text('#gesture-cue')}"`);
    await each(async () => { await layout('playing', HUD); await shot('6-play'); });
    await cdp.eval(`(window.__wizard.cast('meteor'), true)`);
    await sleep(check ? 2400 : 350); // breaking the town holds the page up, so its motion is watched afterwards
    await act('a fireball', `window.__wizard.cast('fireball')`, 1700);
    await sleep(900);
    await each(async () => { await layout('playing on', HUD); await shot('7-meteor'); });
    note(job, `the score after two spells: ${await text('#combo .num')}`);
    if (check) await act('the sky by its key', `(dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', key: 't' })), dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyT', key: 't' })))`, 1500);
    await act('another world', `window.__wizard.setPlanet('mars')`);
    note(job, `the label there: "${await text('#planet-pill')}"`);
    expect(/^Crimson Ares 0\.68G/i.test(await text('#planet-pill')), 'the label does not show the name and the pull of the other world');
    await act('and home', `window.__wizard.setPlanet('meadow')`);
    await goOn(screen.touch ? /^Black hole Tap it, then walk in/ : /^7 or B Walk into a black hole/);
    await act('opening the menu', screen.touch && check ? click('#touch-menu') : ESC);
    await each(async () => { await layout('paused', menu()); await shot('11-paused'); });
    if (check) {
      expect((await text('#menu .primary')) === 'Continue', `the first button of a paused game says "${await text('#menu .primary')}"`);
      await act('restoring the valley', click('#restore'), 2600);
      await act('sound off', click('#sound-seg [value="off"]'), 700);
      await act('sound on', click('#sound-seg [value="on"]'), 700);
      await act('carrying on', click('#menu .primary'));
    }
    if (page === 'desk') { // the world itself, in full detail and with the town in the air: the README's picture
      // Without the mouse: the browser lets go of it while so large a picture is drawn, and the game would pause.
      await cdp.eval(`(HTMLCanvasElement.prototype.requestPointerLock = () => {}, document.exitPointerLock(), true)`);
      await sleep(600);
      await cdp.eval(`(window.__wizard.start(false), window.__wizard.setMood('meadow'), window.__wizard.teleport(0, 36), window.__wizard.look(0.35, -0.05), document.querySelector('#coach').style.display = document.querySelector('#gesture-cue').style.display = 'none', true)`);
      await sleep(1500);
      await cdp.eval(`(window.__wizard.cast('meteor'), true)`);
      await sleep(1500);
      await cdp.eval(`(window.__dpr = 1, window.__wizard.pinResolution(1), true)`);
      await shot('12-world', 92, true);
    }
  } finally {
    for (const l of b.logs) if (!/gl_context|landmark_projection/.test(l)) note(job, `console ${l}`);
    if (camera) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: camera.identifier });
    await cdp.send('Page.navigate', { url: 'about:blank' });
    await server.close();
  }
}

const pages = Object.keys(PAGES).filter((p) => (only ? only.includes(p) : check || p !== 'fail'));
for (const [i, p] of pages.entries()) await run(p, i).catch((e) => { bad.push(`${p}: ${e.message}`); note(p, `STOPPED ${e.message}`); });
await b.close();
for (const b of bad) console.error('BAD ' + b);
process.exit(bad.length ? 1 : 0);
