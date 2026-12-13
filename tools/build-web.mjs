// Builds www/ — the static web bundle Capacitor packages for iOS/Android
// (and the folder you'd deploy to any static host / GitHub Pages).
import { cpSync, rmSync, mkdirSync, existsSync } from 'node:fs';
rmSync('www', { recursive: true, force: true });
mkdirSync('www', { recursive: true });
for (const f of ['index.html', 'styles.css', 'sw.js', 'manifest.webmanifest', 'icon.svg', 'src'])
  if (existsSync(f)) cpSync(f, `www/${f}`, { recursive: true });
// assets/ minus heavyweight source-only dirs (3D model + generation intermediates)
if (existsSync('assets'))
  cpSync('assets', 'www/assets', { recursive: true, filter: (src) => !/(^|[\\/])(3d|generated)([\\/]|$)/.test(src) });
console.log('wrote www/ (Capacitor webDir)');
