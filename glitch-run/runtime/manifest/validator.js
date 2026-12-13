/**
 * Manifest schema validator, semantic version comparator, path traversal guard,
 * and delta module resolver for GLITCH RUNTIME.
 */

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const ALLOWED_CHANNELS = ['stable', 'beta'];

export function parseSemver(version) {
  if (typeof version !== 'string') return null;
  const m = SEMVER_RE.exec(version.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] || null,
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) throw new Error(`Invalid SemVer comparison: ${a} vs ${b}`);

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  if (!pa.prerelease && !pb.prerelease) return 0;
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  return pa.prerelease === pb.prerelease ? 0 : pa.prerelease > pb.prerelease ? 1 : -1;
}

export function isSafeRelativePath(relPath) {
  if (typeof relPath !== 'string' || !relPath.length || relPath.length > 240) return false;
  if (relPath.indexOf('\0') !== -1 || relPath.indexOf('\\') !== -1) return false;
  if (relPath.indexOf('://') !== -1 || relPath[0] === '/' || relPath[0] === '.') return false;
  const segments = relPath.split('/');
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg || seg === '.' || seg === '..') return false;
  }
  return true;
}

export function validateManifest(manifest, runtimeVersion, limits) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, errors: ['Manifest must be a JSON object'] };
  }

  if (typeof manifest.game_id !== 'string' || !/^[a-z0-9-]+$/.test(manifest.game_id)) {
    errors.push('Invalid game_id');
  }
  if (!parseSemver(manifest.version)) {
    errors.push('Invalid semantic version');
  }
  if (ALLOWED_CHANNELS.indexOf(manifest.release_channel) === -1) {
    errors.push('Invalid release_channel (must be stable or beta)');
  }
  if (!parseSemver(manifest.minimum_runtime_version)) {
    errors.push('Invalid minimum_runtime_version');
  } else if (compareSemver(runtimeVersion, manifest.minimum_runtime_version) < 0) {
    errors.push(
      `Runtime ${runtimeVersion} does not meet minimum_runtime_version ${manifest.minimum_runtime_version}`
    );
  }

  if (!isSafeRelativePath(manifest.entry)) {
    errors.push('Unsafe or missing entry path');
  }

  if (!manifest.modules || typeof manifest.modules !== 'object') {
    errors.push('Missing modules section');
  } else {
    ['core', 'ui', 'optional'].forEach((group) => {
      const list = manifest.modules[group];
      if (list !== undefined && !Array.isArray(list)) {
        errors.push(`modules.${group} must be an array`);
      }
    });
  }

  if (manifest.assets !== undefined && !Array.isArray(manifest.assets)) {
    errors.push('assets must be an array');
  }

  if (!manifest.files || typeof manifest.files !== 'object') {
    errors.push('Missing files integrity map');
  } else {
    const fileKeys = Object.keys(manifest.files);
    if (!fileKeys.length) errors.push('Manifest files map cannot be empty');

    let totalSize = 0;
    for (let i = 0; i < fileKeys.length; i++) {
      const rel = fileKeys[i];
      if (!isSafeRelativePath(rel)) {
        errors.push(`Unsafe file path detected: ${rel}`);
        continue;
      }
      const meta = manifest.files[rel];
      if (!meta || typeof meta !== 'object') {
        errors.push(`Invalid file metadata for ${rel}`);
        continue;
      }
      if (!SHA256_RE.test(meta.sha256 || '')) {
        errors.push(`Invalid SHA-256 hash for ${rel}`);
      }
      if (typeof meta.size !== 'number' || meta.size < 0 || meta.size > limits.maxFileSizeBytes) {
        errors.push(`File size out of bounds for ${rel}`);
      } else {
        totalSize += meta.size;
      }
    }

    if (totalSize > limits.maxPackageSizeBytes) {
      errors.push(`Total package size ${totalSize} exceeds limit ${limits.maxPackageSizeBytes}`);
    }

    // Ensure entry and all required core/ui modules & assets exist in files map
    if (manifest.entry && !manifest.files[manifest.entry]) {
      errors.push(`Entry file ${manifest.entry} missing from files map`);
    }

    const requiredList = getRequiredFiles(manifest);
    for (let i = 0; i < requiredList.length; i++) {
      const reqPath = requiredList[i];
      if (!isSafeRelativePath(reqPath)) {
        errors.push(`Unsafe required module path: ${reqPath}`);
      } else if (!manifest.files[reqPath]) {
        errors.push(`Required dependency ${reqPath} missing from files map`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function getRequiredFiles(manifest) {
  const seen = {};
  const list = [];
  const add = (p) => {
    if (typeof p === 'string' && !seen[p]) {
      seen[p] = true;
      list.push(p);
    }
  };
  add(manifest.entry);
  if (manifest.modules) {
    (manifest.modules.core || []).forEach(add);
    (manifest.modules.ui || []).forEach(add);
  }
  (manifest.assets || []).forEach(add);
  return list;
}

export function getOptionalFiles(manifest) {
  const required = {};
  getRequiredFiles(manifest).forEach((p) => {
    required[p] = true;
  });
  const optional = [];
  if (manifest.modules && Array.isArray(manifest.modules.optional)) {
    manifest.modules.optional.forEach((p) => {
      if (!required[p] && manifest.files && manifest.files[p]) {
        optional.push(p);
      }
    });
  }
  return optional;
}

export function resolveDeltaPlan(remoteManifest, installedManifest, includeOptional = true) {
  const targetFiles = getRequiredFiles(remoteManifest).concat(
    includeOptional ? getOptionalFiles(remoteManifest) : []
  );

  const toDownload = [];
  const toReuse = [];
  let downloadBytes = 0;

  for (let i = 0; i < targetFiles.length; i++) {
    const rel = targetFiles[i];
    const remoteMeta = remoteManifest.files[rel];
    const localMeta =
      installedManifest && installedManifest.files ? installedManifest.files[rel] : null;

    if (
      localMeta &&
      localMeta.sha256 === remoteMeta.sha256 &&
      localMeta.size === remoteMeta.size
    ) {
      toReuse.push(rel);
    } else {
      toDownload.push(rel);
      downloadBytes += remoteMeta.size;
    }
  }

  return {
    allFiles: targetFiles,
    toDownload,
    toReuse,
    downloadBytes,
  };
}
