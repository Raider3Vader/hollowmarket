// Builds public/people from the downloaded library.
//   node tools/people/run.mjs <folder with the .fbx, .jpg files> [who ...]
// Needs the game's dev server on port 5190 and playwright-core with Chrome.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.cwd() + '/')('playwright-core');
const here = path.dirname(new URL(import.meta.url).pathname), out = path.join(here, '../../public/people/'), [raw, ...who] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=metal'] });
const open = async () => {
  const p = await b.newPage({ viewport: { width: 620, height: 900 } });
  p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/404|FBXLoader/.test(m.text()) && console.log(m.text().slice(0, 1500)));
  await p.route('**/raw/**', (r) => { const f = path.join(raw, path.basename(new URL(r.request().url()).pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404 }); });
  await p.goto('http://localhost:5190/tools/people/forge.html'); await p.waitForFunction(() => window.forge, null, { timeout: 20000 });
  return p;
};
const first = await open(), ids = who.length ? who : await first.evaluate(() => forge.ids);
for (const [n, a, c] of [['wool', 'caban_nor_gl_1k.jpg', 'caban_diff_1k.jpg'], ['leather', 'brown_leather_nor_gl_1k.jpg', 'brown_leather_albedo_1k.jpg']]) fs.writeFileSync(`${out}${n}.png`, Buffer.from(await first.evaluate(([a, c]) => forge.grain(a, c), [a, c]), 'base64'));
await Promise.all(ids.map(async (id) => {
  const p = await open(), t = Date.now(), file = Buffer.from(await p.evaluate((id) => forge.make(id), id), 'base64');
  fs.writeFileSync(`${out}${id}.bin`, file); console.log(id, (file.length / 1e6).toFixed(2), 'MB', Date.now() - t, 'ms');
  for (const [n, eye, at] of [['front', [-1.2, 1.35, -4], [0, 0.95, 0]], ['back', [1.6, 1.5, 3.8], [0, 0.95, 0]], ['face', [-0.45, 1.68, -1.15], [0, 1.6, 0]]]) { await p.evaluate(([id, eye, at]) => forge.show(id, eye, at), [id, eye, at]); await p.waitForTimeout(80); await p.screenshot({ path: `${id}-${n}.png` }); }
}));
await b.close();
