// Requires puppeteer-core and a production build. Only mocked IPC, no changes to servers.
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const browser = await puppeteer.launch({
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
});
try {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.evaluateOnNewDocument(() => {
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => 1,
      invoke: async (name) => {
        if (name.startsWith('plugin:')) return 1;
        if (name === 'list_instance_mods' || name === 'list_server_worlds') return [];
        if (name === 'get_app_status')
          return { performanceMode: 'visual', database: {}, system: { disks: [] }, java: {} };
        if (name === 'get_recent_events') return [];
        if (name === 'list_server_instances')
          return ['Survival Fabric', 'Survival Fabric 2', 'โลกทดสอบภาษาไทยที่มีชื่อยาวมากสำหรับการแสดงผล'].map(
            (name, i) => ({
              record: {
                name,
                id: String(i),
                worldDir: 'world 2',
                port: 25565 + i,
                engine: 'fabric',
                minecraftVersion: '1.21.11',
              },
              runtime: { state: 'online' },
            }),
          );
        if (name === 'browse_catalog')
          return {
            hits: Array.from({ length: 12 }, (_, i) => ({
              title: 'Long test title ' + i,
              projectId: String(i),
              downloads: 5000,
              author: 'Test',
              description: 'Test description',
            })),
            totalHits: 12,
          };
        if (name === 'scan_server_mods') return [];
        throw Error(name);
      },
    };
    localStorage.setItem('msm_force_motion_v1', '1');
  });
  await p.setRequestInterception(true);
  p.on('request', (req) => {
    const file = new URL(req.url()).pathname;
    const type =
      file === '/'
        ? 'text/html'
        : file.endsWith('.js')
          ? 'text/javascript'
          : file.endsWith('.css')
            ? 'text/css'
            : 'font/woff2';
    if (file === '/' || /^\/assets\/[\w.-]+$/.test(file))
      return req.respond({
        contentType: type,
        body: readFileSync(new URL('../dist' + (file === '/' ? '/index.html' : file), import.meta.url)),
      });
    req.abort();
  });
  await p.goto('http://localhost/');
  await p.waitForSelector('dd strong', { timeout: 3000 });
  await p.evaluate(() => document.fonts.ready);
  const wait = async (ms = 200) => new Promise((r) => setTimeout(r, ms));
  await p.setViewport({ width: 1240, height: 780 });
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 280));
  });
  async function shot(name) {
    await wait(450);
    if (process.env.CAPTURE) await p.screenshot({ path: name + '.png' });
  }
  await shot('outside');
  await p.click('.door-pin');
  await p.waitForSelector('canvas[data-phase=inside]', { timeout: 8000 });
  await shot('cabin');
  for (const [x, y, title] of [
    [320, 370, 'Profiles'],
    [872, 345, 'Worlds'],
    [560, 472, 'Settings'],
    [901, 522, 'Mods'],
    [610, 362, 'Server Manager'],
  ]) {
    await p.mouse.click(x, y);
    await wait(410);
    const front = await p.$eval('.float-pane[data-front=true]', (e) => e.ariaLabel).catch(() => '-');
    console.log(title, front);
    assert.notEqual(front, '-');
    assert(front.startsWith(title));
    if (title === 'Settings') {
      await p.click('.bindings summary');
      await p.select('.bindings select', 'plugins');
      await wait(200);
      assert((await p.evaluate(() => localStorage.getItem('msm-cabin-links-v1'))).includes('plugins'));
      await p.click('.bindings button');
    }
    await p.click('.float-pane[data-front=true] header button[title="ย่อ"]');
    await wait(300);
  }
  await p.click('.float-dock button:nth-child(6)');
  await wait(380);
  await p.click('.float-pane[data-front=true] .chest-tabs button:nth-child(3)');
  await wait(410);
  await shot('two');
  assert.equal(await p.$eval('.float-pane[data-front=true]', (e) => e.ariaLabel), 'Plugins');
  await p.click('.float-pane[data-front=true] .chest-tabs button:nth-child(2)');
  await wait(405);
  assert.equal(
    await p.$eval('.float-pane[data-front=true] .shelf-item footer button', (e) => e.disabled),
    false,
  );
  await p.click('.float-dock button:nth-child(2)');
  await wait(290);
  await p.click('.room-guide button');
  await p.waitForSelector('canvas[data-phase=outside]', { timeout: 8500 });
  await wait(600);
  await p.setViewport({ width: 960, height: 640 });
  await shot('small');
  console.log('finished', errors);
  assert.equal(errors.length, 0);
} finally {
  await browser.close();
}
