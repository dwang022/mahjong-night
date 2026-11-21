// Helpers for the optional browser playtests. Needs Playwright:  npm i -D playwright && npx playwright install chromium
// (or set CHROME=/path/to/chrome to use an installed browser).
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SHOTS = path.join(ROOT, 'test/browser/shots');
fs.mkdirSync(SHOTS, { recursive: true });
export const { chromium } = await import('playwright');
export async function startServer(port, fast = '', extraEnv = {}) {
  const srv = spawn('node', ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: port, MJ_FAST: fast, ...extraEnv }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.once('data', r));
  return srv;
}
export async function launch() {
  return chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
}
export async function page(browser, w = 1280, h = 720) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
  return p;
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
