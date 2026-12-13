import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const wwwDir = path.join(root, 'www');

fs.rmSync(wwwDir, { recursive: true, force: true });
fs.mkdirSync(wwwDir, { recursive: true });
fs.mkdirSync(path.join(wwwDir, 'js'), { recursive: true });
fs.mkdirSync(path.join(wwwDir, 'css'), { recursive: true });

const filesToCopy = ['manifest.json', 'robots.txt', 'sitemap.xml'];
for (const file of filesToCopy) {
  const src = path.join(root, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(wwwDir, file));
  }
}

const assetsSrc = path.join(root, 'assets');
if (fs.existsSync(assetsSrc)) {
  fs.cpSync(assetsSrc, path.join(wwwDir, 'assets'), { recursive: true });
}

// Minify CSS files
function minifyCss(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

for (const cssFile of ['style.css', 'animations.css']) {
  const src = path.join(root, 'css', cssFile);
  if (fs.existsSync(src)) {
    const raw = fs.readFileSync(src, 'utf8');
    fs.writeFileSync(path.join(wwwDir, 'css', cssFile), minifyCss(raw), 'utf8');
  }
}

// Bundle ES modules into a single classic Android 6+ compatible script
const jsOrder = [
  'js/config.js',
  'js/storage.js',
  'js/audio.js',
  'js/physics.js',
  'js/particles.js',
  'js/abilities.js',
  'js/environment.js',
  'js/player.js',
  'js/obstacles.js',
  'js/controls.js',
  'js/ui.js',
  'js/game.js',
  'js/main.js',
];

function stripModuleSyntax(code) {
  return code
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^export\s+(?=(const|let|var|function|class)\b)/gm, '')
    .trim();
}

const parts = jsOrder.map((rel) => stripModuleSyntax(fs.readFileSync(path.join(root, rel), 'utf8')));
const rawBundle = "(function () {\n  'use strict';\n\n" + parts.join('\n\n') + '\n})();\n';

async function obfuscateBundle(code) {
  try {
    const mod = await import('javascript-obfuscator');
    const obfuscator = mod.default || mod;
    const result = obfuscator.obfuscate(code, {
      compact: true,
      controlFlowFlattening: true,
      controlFlowFlatteningThreshold: 0.45,
      deadCodeInjection: false,
      disableConsoleOutput: true,
      identifierNamesGenerator: 'hexadecimal',
      renameGlobals: false,
      selfDefending: false,
      splitStrings: true,
      splitStringsChunkLength: 8,
      stringArray: true,
      stringArrayCallsTransform: true,
      stringArrayEncoding: ['base64'],
      stringArrayRotate: true,
      stringArrayShuffle: true,
      stringArrayThreshold: 0.85,
      target: 'browser',
      unicodeEscapeSequence: false,
    });
    console.log('Obfuscated www/js/bundle.js using javascript-obfuscator');
    return result.getObfuscatedCode();
  } catch (err) {
    // Zero-dependency fallback obfuscator (base64 + XOR payload loader, Android 6+ safe)
    const key = 0x5a;
    const srcBuf = Buffer.from(code, 'utf8');
    const encoded = Buffer.alloc(srcBuf.length);
    for (let i = 0; i < srcBuf.length; i++) {
      encoded[i] = srcBuf[i] ^ key;
    }
    const b64 = encoded.toString('base64');
    const chunks = b64.match(/.{1,120}/g) || [];
    const loader =
      '(function(_0x1a){var _0x2b=atob(_0x1a.join("")),_0x3c=new Array(_0x2b.length);' +
      'for(var _0x4d=0;_0x4d<_0x2b.length;_0x4d++){_0x3c[_0x4d]=String.fromCharCode(_0x2b.charCodeAt(_0x4d)^90);}' +
      '(new Function(_0x3c.join("")))();})(' +
      JSON.stringify(chunks) +
      ');';
    console.log('Obfuscated www/js/bundle.js using built-in XOR+Base64 fallback');
    return loader;
  }
}

const finalJs = await obfuscateBundle(rawBundle);
fs.writeFileSync(path.join(wwwDir, 'js', 'bundle.js'), finalJs, 'utf8');

// Rewrite & minify index.html in www/
let indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
indexHtml = indexHtml.replace(
  /<script type="module" src="js\/main\.js"><\/script>/,
  '<script defer src="js/bundle.js"></script>'
);
indexHtml = indexHtml
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/>\s+</g, '><')
  .trim();

fs.writeFileSync(path.join(wwwDir, 'index.html'), indexHtml, 'utf8');
console.log('Prepared obfuscated, minified Android 6+ Capacitor bundle in www/');
