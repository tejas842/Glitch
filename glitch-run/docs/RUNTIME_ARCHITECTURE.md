# GLITCH RUNTIME — Architecture & Publishing Guide

## 1. Core Separation

- **GLITCH RUNTIME (`runtime/`)**: Permanent application shell responsible for discovery, Ed25519 signature verification, SHA-256 file integrity checks, app-private versioned storage, atomic updates, crash recovery, and automatic rollback. Never overwritten by game updates.
- **GAME PACKAGE (`js/`, `css/`, `assets/`)**: Independently versioned game implementation loaded through the controlled **Game Runtime API** (`js/package-entry.js`).

## 2. App-Private Storage Layout

```text
app-data/
├── games/<gameId>/
│   ├── versions/<semver>/        # Complete independently launchable package + manifest.json
│   ├── metadata/
│   │   ├── active-version.json   # Atomic active & previous known-good version pointers
│   │   ├── versions.json         # Installed, failed, and rollback history registry
│   │   └── journal.json          # Persistent crash-recovery transaction journal
│   ├── staging/<semver>/         # Isolated update staging (never overwrites active)
│   └── failed/<semver>-<ts>/     # Quarantined failed packages + diagnostic.json
└── user-data/<gameId>/           # Strictly isolated player data (survives updates & rollbacks)
    ├── settings.json
    ├── progress.json
    └── high-scores.json
```

### Platform Storage Semantics
- **Android (Capacitor)**: Uses `@capacitor/filesystem` with `Directory.Data` (true OS-enforced application-private directory). Persists across app restarts and is never cleared like browser cache.
- **Web Browser Fallback**: Uses IndexedDB (`glitch_runtime_appdata_v1`). *Important*: Ordinary browser storage (IndexedDB/OPFS) can be evicted by the browser under storage pressure and is **not** equivalent to native Android app-private storage.

## 3. Game Runtime API Contract

Every game package entry module must expose:
- `initialize(runtimeContext)` — Receives frozen `{ container, version, runtimeVersion, userData, dryRun }`. Has **zero** access to runtime storage, version metadata, or signing keys.
- `start()` / `pause()` / `resume()` / `stop()` / `dispose()`
- `getVersion()` — Returns semantic version string.
- `healthCheck()` — Returns `{ ok: boolean, systems?: object }`.

## 4. Security Architecture

1. **Ed25519 Digital Signatures**: Every release manifest is canonically serialized (excluding `signature`) and verified against the trusted SPKI public key embedded in `runtime/config.js`. Private signing keys stay exclusively on the release server.
2. **SHA-256 Integrity**: Every downloaded or reused file is verified for exact byte length and SHA-256 hash before staging.
3. **Path Traversal & Quota Guards**: Rejects `..`, leading `/`, `\\`, null bytes, and oversized files/packages before any write.
4. **Crash-Safe Rollback**: `journal.json` records `pendingHealthConfirmation: true` at `ACTIVATE`. If the app crashes before post-activation `healthCheck()` confirms stability, the next launch automatically quarantines the broken version and restores `previousVersion`.

## 5. Publishing Future Game Versions

1. Generate your Ed25519 keypair once (keep `keys/private.pem` strictly offline/server-side):
   ```bash
   npm run release:keygen
   ```
   Copy the printed SPKI Base64 public key into `runtime/config.js` (`trustedPublicKeySpkiBase64`).
2. Prepare the game package bundle:
   ```bash
   npm run build:www
   ```
3. Generate and sign the new release manifest (e.g., `1.1.0`):
   ```bash
   node release-server/tools/sign-release.mjs build \
     --game glitch-run --version 1.1.0 --channel stable \
     --min-runtime 1.0.0 --src ./www --key ./keys/private.pem --out ./dist-release
   ```
4. Upload the package files to Supabase Storage bucket `game-packages/glitch-run/1.1.0/` and insert the signed `manifest.json` row into `public.releases` with `status = 'published'`.
5. Run the full 12-scenario runtime verification suite anytime:
   ```bash
   npm run test:runtime
   ```
