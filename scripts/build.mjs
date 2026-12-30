import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function build(options = { quiet: false }) {
  const ui = path.join(root, 'ui');
  mkdirSync(ui, { recursive: true });

  await esbuild.build({
    bundle: true,
    minify: true,
    sourcemap: false,
    logLevel: options.quiet ? 'warning' : 'info',
    entryPoints: [path.join(root, 'src/renderer/renderer.ts')],
    platform: 'browser',
    format: 'iife',
    outfile: path.join(ui, 'renderer.js'),
    loader: { '.css': 'css' },
  });

  copyFileSync(path.join(root, 'src/renderer/index.html'), path.join(ui, 'index.html'));

  const assets = path.join(root, 'rust/assets');
  for (const f of ['icon.ico', 'icon.svg']) {
    const src = path.join(assets, f);
    const dest = path.join(ui, f === 'icon.ico' ? 'favicon.ico' : 'favicon.svg');
    copyFileSync(src, dest);
  }
}

const normalizeEntry = (p) => {
  let resolved;
  try {
    resolved = realpathSync(p);
  } catch {
    resolved = path.resolve(p);
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};
const invokedDirectly = Boolean(process.argv[1]) && normalizeEntry(process.argv[1]) === normalizeEntry(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  await build();
}
