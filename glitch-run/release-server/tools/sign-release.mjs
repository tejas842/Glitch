#!/usr/bin/env node
/**
 * Server-side Ed25519 Release Signer & Manifest Generator for GLITCH RUNTIME.
 * NEVER commit private keys to the client repository!
 *
 * Usage:
 *   node release-server/tools/sign-release.mjs keygen --out ./keys
 *   node release-server/tools/sign-release.mjs build \
 *     --game glitch-run --version 1.0.0 --channel stable \
 *     --min-runtime 1.0.0 --src ./www --key ./keys/private.pem --out ./dist-release
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getSignableManifestBytes } from '../../runtime/crypto/verifier.js';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      args[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    } else {
      args._.push(argv[i]);
    }
  }
  return args;
}

function walkFiles(dir, base = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, base));
    } else {
      const rel = path.relative(base, full).split(path.sep).join('/');
      if (rel === 'manifest.json' || rel === 'update.json' || rel === 'update-beta.json') continue;
      results.push({ full, rel });
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel));
}

export function generateEd25519Keypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  return {
    publicKeySpkiBase64: Buffer.from(spkiDer).toString('base64'),
    publicPem,
    privatePem,
  };
}

export function signManifest(manifest, privatePem) {
  const payload = getSignableManifestBytes(manifest);
  const sig = crypto.sign(null, Buffer.from(payload), privatePem);
  return Object.assign({}, manifest, { signature: sig.toString('base64') });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];

  if (cmd === 'keygen') {
    const outDir = path.resolve(args.out || './keys');
    fs.mkdirSync(outDir, { recursive: true });
    const kp = generateEd25519Keypair();
    fs.writeFileSync(path.join(outDir, 'private.pem'), kp.privatePem, { mode: 0o600 });
    fs.writeFileSync(path.join(outDir, 'public.pem'), kp.publicPem);
    fs.writeFileSync(path.join(outDir, 'public-spki-base64.txt'), kp.publicKeySpkiBase64 + '\n');
    console.log('Generated Ed25519 keypair in:', outDir);
    console.log('Embed this SPKI Base64 public key in runtime/config.js:');
    console.log(kp.publicKeySpkiBase64);
    process.exit(0);
  }

  if (cmd === 'build') {
    const srcDir = path.resolve(args.src || './www');
    const outDir = path.resolve(args.out || './dist-release');
    const keyPath = path.resolve(args.key || './keys/private.pem');
    const privatePem = fs.readFileSync(keyPath, 'utf8');

    const files = walkFiles(srcDir);
    const filesMap = {};
    const core = [];
    const ui = [];
    const optional = [];
    const assets = [];

    for (const f of files) {
      const buf = fs.readFileSync(f.full);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      filesMap[f.rel] = { sha256, size: buf.byteLength };
      if (f.rel.startsWith('assets/')) assets.push(f.rel);
      else if (f.rel.startsWith('css/') || f.rel.includes('ui')) ui.push(f.rel);
      else if (f.rel.includes('audio')) optional.push(f.rel);
      else core.push(f.rel);
    }

    const entry = filesMap['js/package-entry.js']
      ? 'js/package-entry.js'
      : filesMap['js/bundle.js']
        ? 'js/bundle.js'
        : core[0];

    const unsigned = {
      game_id: args.game || 'glitch-run',
      base_url: args['base-url'] || 'https://glitchrunner.vercel.app',
      version: args.version || '1.0.0',
      release_channel: args.channel || 'stable',
      minimum_runtime_version: args['min-runtime'] || '1.0.0',
      entry,
      modules: { core, ui, optional },
      assets,
      files: filesMap,
    };

    const signed = signManifest(unsigned, privatePem);
    fs.mkdirSync(outDir, { recursive: true });
    const outName = (args.channel === 'beta') ? 'update-beta.json' : 'update.json';
    fs.writeFileSync(path.join(outDir, outName), JSON.stringify(signed, null, 2));
    console.log(`Signed ${outName} written to ${path.join(outDir, outName)} (${files.length} files)`);
    process.exit(0);
  }

  console.error('Usage: sign-release.mjs <keygen|build> [options]');
  process.exit(1);
}
