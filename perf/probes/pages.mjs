#!/usr/bin/env node
/** Pictures of whole web pages at desktop and phone width:  node perf/probes/pages.mjs <out dir> <name>=<url> ... */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, sleep } from '../lib.mjs';
const [out, ...pages] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await launch({ port: 9390, width: 1720, height: 1000 });
try {
  for (const [width, height] of [[1720, 1000], [390, 844]]) for (const page of pages) {
    const at = page.indexOf('='), name = page.slice(0, at), url = page.slice(at + 1);
    await b.cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    await b.cdp.send('Page.navigate', { url });
    await sleep(3500);
    const { cssContentSize: size } = await b.cdp.send('Page.getLayoutMetrics');
    const r = await b.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 80, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(size.height, 9000), scale: 1 } });
    writeFileSync(join(out, `${name}-${width}.jpg`), Buffer.from(r.data, 'base64'));
    console.log(name, width, 'page height', Math.round(size.height), 'title', await b.cdp.eval('document.title'));
  }
} finally { await b.close(); }
