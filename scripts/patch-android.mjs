import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const resDir = path.join(root, 'android', 'app', 'src', 'main', 'res');
const stylesPath = path.join(resDir, 'values', 'styles.xml');

// 1. Enforce sensorLandscape orientation on MainActivity
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, 'utf8');
  if (!xml.includes('android:screenOrientation=')) {
    xml = xml.replace(
      /<activity\s+([^>]*android:name="\.MainActivity")/,
      '<activity android:screenOrientation="sensorLandscape" $1'
    );
  } else {
    xml = xml.replace(
      /android:screenOrientation="[^"]*"/,
      'android:screenOrientation="sensorLandscape"'
    );
  }
  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log('Patched AndroidManifest.xml -> sensorLandscape');
}

// 2. Enforce AMOLED #050505 background and fullscreen no-action-bar theme
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  if (!styles.includes('android:windowFullscreen')) {
    styles = styles.replace(
      '</style>',
      '    <item name="android:windowFullscreen">true</item>\n        <item name="android:windowBackground">#050505</item>\n    </style>'
    );
    fs.writeFileSync(stylesPath, styles, 'utf8');
    console.log('Patched styles.xml -> AMOLED fullscreen');
  }
}

// 3. Copy generated GLITCH RUN PNG icons into Android mipmap densities
const icon512 = path.join(root, 'assets', 'icon-512.png');
const icon192 = path.join(root, 'assets', 'icon-192.png');
const mipmaps = ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi'];

if (fs.existsSync(icon512)) {
  for (const density of mipmaps) {
    const dir = path.join(resDir, density);
    if (!fs.existsSync(dir)) continue;
    const src = density === 'mipmap-mdpi' || density === 'mipmap-hdpi' ? (fs.existsSync(icon192) ? icon192 : icon512) : icon512;
    fs.copyFileSync(src, path.join(dir, 'ic_launcher.png'));
    fs.copyFileSync(src, path.join(dir, 'ic_launcher_round.png'));
    fs.copyFileSync(src, path.join(dir, 'ic_launcher_foreground.png'));
  }
  console.log('Copied GLITCH RUN launcher icons into Android mipmaps');
}
