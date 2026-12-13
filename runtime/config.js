export const RUNTIME_CONFIG = {
  runtimeVersion: '1.0.0',
  defaultGameId: 'glitch-run',
  defaultChannel: 'stable', // 'stable' | 'beta'
  releaseBaseUrl: 'https://glitchrunner.vercel.app',
  updateManifestPath: 'update.json',
  betaManifestPath: 'update-beta.json',
  // Ed25519 SPKI DER public key (Base64). Generate via `npm run release:keygen` and paste here.
  trustedPublicKeySpkiBase64: '',
  limits: {
    maxFileSizeBytes: 15 * 1024 * 1024,
    maxPackageSizeBytes: 60 * 1024 * 1024,
    minFreeStorageBytes: 25 * 1024 * 1024,
    maxDownloadRetries: 3,
    retryBaseDelayMs: 600,
    requestTimeoutMs: 12000,
  },
};
