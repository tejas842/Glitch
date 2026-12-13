import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const wwwDir = path.join(root, 'www');

fs.rmSync(wwwDir, { recursive: true, force: true });
fs.mkdirSync(wwwDir, { recursive: true });

const filesToCopy = ['index.html', 'manifest.json', 'robots.txt', 'sitemap.xml'];
const dirsToCopy = ['css', 'js', 'assets'];

for (const file of filesToCopy) {
  const src = path.join(root, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(wwwDir, file));
  }
}

for (const dir of dirsToCopy) {
  const src = path.join(root, dir);
  if (fs.existsSync(src)) {
    fs.cpSync(src, path.join(wwwDir, dir), { recursive: true });
  }
}

console.log('Prepared Capacitor web bundle in www/');
