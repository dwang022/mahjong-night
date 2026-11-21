// Builds dist/mahjong-solo.html: one self-contained file (three.js, fonts, styles all inlined)
// with the referee running in the page. Usage: npx -y -p esbuild node solo/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let esbuild;
try { esbuild = createRequire(pathToFileURL(process.env.ESBUILD_FROM || root + '/').href)('esbuild'); } catch {
  // under `npx -p esbuild` the package is not in this folder: find it beside the esbuild command on the PATH
  const bin = (process.env.PATH || '').split(path.delimiter).map((d) => path.join(d, 'esbuild')).find((f) => fs.existsSync(f));
  if (!bin) throw new Error('esbuild not found. Run: npx -y -p esbuild node solo/build.mjs');
  esbuild = createRequire(fs.realpathSync(bin))('esbuild');
}
const res = await esbuild.build({
  entryPoints: [path.join(root, 'solo/entry.js')], bundle: true, format: 'esm', minify: true, write: false, target: 'es2020', legalComments: 'none',
  plugins: [{ name: 'paths', setup(b) {
    b.onResolve({ filter: /^\/shared\// }, (a) => ({ path: path.join(root, a.path) }));
    b.onResolve({ filter: /^three\/addons\// }, (a) => ({ path: path.join(root, 'node_modules/three/examples/jsm', a.path.slice('three/addons/'.length)) }));
    b.onResolve({ filter: /^three$/ }, () => ({ path: path.join(root, 'node_modules/three/build/three.module.js') }));
  } }],
});
const js = res.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
let css = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8');
css = css.replace(/url\(\/fonts\/([\w.-]+)(?:\?[\w=]+)?\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(root, 'public/fonts', f)).toString('base64')})`);
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const out = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<title>Mahjong Night</title>
<style>${css}</style></head>
<body>${body}<script type="module">${js}</script></body></html>`;
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
// Fragment form (no doctype/html/head/body) for hosts that wrap the page in their own skeleton.
fs.writeFileSync(path.join(root, 'dist/mahjong-night.html'), `<title>Mahjong Night</title>\n<style>${css}</style>\n${body}<script type="module">${js}</script>\n`);
fs.writeFileSync(path.join(root, 'dist/mahjong-solo.html'), out);
console.log('dist/mahjong-solo.html', (out.length / 1024 / 1024).toFixed(2) + ' MB');
