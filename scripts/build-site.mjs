// Builds the no-install browser demo into _site/ (published to GitHub Pages by .github/workflows/pages.yml).
//   node scripts/build-site.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] ?? path.join(root, '_site'));
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'samples'), { recursive: true });
for (const f of ['app.js', 'style.css']) fs.copyFileSync(path.join(root, 'public', f), path.join(out, f));
fs.copyFileSync(path.join(root, 'src', 'engine.js'), path.join(out, 'engine.js'));
fs.copyFileSync(path.join(root, 'web', 'shim.js'), path.join(out, 'shim.js'));
fs.copyFileSync(path.join(root, 'web', 'demo.css'), path.join(out, 'demo.css'));
for (const f of ['stock-6min.jsonl', 'simulated-rise.jsonl', 'stock-freeze.jsonl']) fs.copyFileSync(path.join(root, 'samples', f), path.join(out, 'samples', f));
let html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
// The shim must run before app.js opens its event stream. Module scripts run in document order.
html = html.replace('<script src="app.js" type="module"></script>', '<script src="shim.js" type="module"></script>\n<script src="app.js" type="module"></script>')
  .replace('<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="demo.css">')
  .replace('<title>Calm Desk</title>', '<title>Calm Desk: browser demo</title>');
if (!html.includes('shim.js') || !html.includes('demo.css')) throw new Error('index.html changed: update build-site.mjs');
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`Built ${out}`);
