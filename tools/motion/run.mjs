// node tools/motion/run.mjs <folder with the .bvh files>
import fs from 'node:fs'; import path from 'node:path'; import { createServer } from 'vite';
const s = await createServer({ cacheDir: 'node_modules/.vite-motion', server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' }), m = await s.ssrLoadModule('/tools/motion/make.ts'), dir = process.argv[2], read = (f) => fs.readFileSync(path.join(dir, f + '.bvh'), 'utf8');
const j = m.make(read); fs.writeFileSync(new URL('../../src/character/clips.json', import.meta.url), j); console.log((j.length / 1000).toFixed(0) + ' KB');
await s.close();
