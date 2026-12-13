/**
 * App-private persistent storage abstraction for GLITCH RUNTIME.
 *
 * Platform priority:
 * 1. Native Android/iOS via Capacitor Filesystem (Directory.Data — true app-private storage).
 * 2. Browser fallback via IndexedDB (best-effort persistent storage; NOT equivalent to native app-private FS).
 * 3. Node/Test adapter injected explicitly for automated testing.
 */

export class CapacitorStorageAdapter {
  constructor(filesystemPlugin) {
    this.fs = filesystemPlugin;
    this.rootPrefix = 'app-data';
    this.platform = 'capacitor-native';
  }

  _fullPath(relPath) {
    const clean = relPath.replace(/^\/+/, '');
    return clean ? `${this.rootPrefix}/${clean}` : this.rootPrefix;
  }

  async ensureDir(relDir) {
    try {
      await this.fs.mkdir({
        path: this._fullPath(relDir),
        directory: 'DATA',
        recursive: true,
      });
    } catch (err) {
      // Directory already exists
    }
  }

  async writeText(relPath, content) {
    const parent = relPath.split('/').slice(0, -1).join('/');
    if (parent) await this.ensureDir(parent);
    await this.fs.writeFile({
      path: this._fullPath(relPath),
      data: String(content),
      directory: 'DATA',
      encoding: 'utf8',
      recursive: true,
    });
  }

  async readText(relPath) {
    const res = await this.fs.readFile({
      path: this._fullPath(relPath),
      directory: 'DATA',
      encoding: 'utf8',
    });
    return res.data;
  }

  async writeBytes(relPath, uint8Array) {
    const parent = relPath.split('/').slice(0, -1).join('/');
    if (parent) await this.ensureDir(parent);
    const b64 = bytesToBase64(uint8Array);
    await this.fs.writeFile({
      path: this._fullPath(relPath),
      data: b64,
      directory: 'DATA',
      recursive: true,
    });
  }

  async readBytes(relPath) {
    const res = await this.fs.readFile({
      path: this._fullPath(relPath),
      directory: 'DATA',
    });
    return base64ToBytes(res.data);
  }

  async exists(relPath) {
    try {
      await this.fs.stat({
        path: this._fullPath(relPath),
        directory: 'DATA',
      });
      return true;
    } catch (err) {
      return false;
    }
  }

  async listDir(relDir) {
    try {
      const res = await this.fs.readdir({
        path: this._fullPath(relDir),
        directory: 'DATA',
      });
      return (res.files || []).map((f) => (typeof f === 'string' ? f : f.name));
    } catch (err) {
      return [];
    }
  }

  async remove(relPath) {
    try {
      const stat = await this.fs.stat({
        path: this._fullPath(relPath),
        directory: 'DATA',
      });
      if (stat.type === 'directory') {
        await this.fs.rmdir({
          path: this._fullPath(relPath),
          directory: 'DATA',
          recursive: true,
        });
      } else {
        await this.fs.deleteFile({
          path: this._fullPath(relPath),
          directory: 'DATA',
        });
      }
    } catch (err) {
      // Already absent
    }
  }

  async move(fromPath, toPath) {
    const parent = toPath.split('/').slice(0, -1).join('/');
    if (parent) await this.ensureDir(parent);
    await this.fs.rename({
      from: this._fullPath(fromPath),
      to: this._fullPath(toPath),
      directory: 'DATA',
      toDirectory: 'DATA',
    });
  }

  async copyFile(fromPath, toPath) {
    const data = await this.readBytes(fromPath);
    await this.writeBytes(toPath, data);
  }

  async getAvailableSpaceBytes() {
    if (navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        if (est && typeof est.quota === 'number' && typeof est.usage === 'number') {
          return Math.max(0, est.quota - est.usage);
        }
      } catch (err) {
        // Fallback below
      }
    }
    return 256 * 1024 * 1024;
  }
}

export class IndexedDBStorageAdapter {
  constructor(dbName = 'glitch_runtime_appdata_v1') {
    this.dbName = dbName;
    this.storeName = 'files';
    this.platform = 'browser-indexeddb';
    this._dbPromise = null;
  }

  _open() {
    if (this._dbPromise) return this._dbPromise;
    this._dbPromise = new Promise((resolve, reject) => {
      const req = window.indexedDB.open(this.dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this._dbPromise;
  }

  _norm(relPath) {
    return relPath.replace(/^\/+/, '').replace(/\/+$/, '');
  }

  async ensureDir() {
    // Virtual paths in IndexedDB
  }

  async writeText(relPath, content) {
    const encoder = new TextEncoder();
    await this.writeBytes(relPath, encoder.encode(String(content)));
  }

  async readText(relPath) {
    const bytes = await this.readBytes(relPath);
    const decoder = new TextDecoder('utf-8');
    return decoder.decode(bytes);
  }

  async writeBytes(relPath, uint8Array) {
    const db = await this._open();
    const key = this._norm(relPath);
    const copy = new Uint8Array(uint8Array);
    await new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      tx.objectStore(this.storeName).put(copy, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async readBytes(relPath) {
    const db = await this._open();
    const key = this._norm(relPath);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const req = tx.objectStore(this.storeName).get(key);
      req.onsuccess = () => {
        if (req.result === undefined) {
          reject(new Error('ENOENT: ' + key));
        } else {
          resolve(new Uint8Array(req.result));
        }
      };
      req.onerror = () => reject(req.error);
    });
  }

  async exists(relPath) {
    const key = this._norm(relPath);
    const keys = await this._allKeys();
    const prefix = key + '/';
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === key || keys[i].indexOf(prefix) === 0) return true;
    }
    return false;
  }

  async listDir(relDir) {
    const prefix = this._norm(relDir);
    const fullPrefix = prefix ? prefix + '/' : '';
    const keys = await this._allKeys();
    const entries = {};
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!fullPrefix || k.indexOf(fullPrefix) === 0) {
        const rest = k.slice(fullPrefix.length);
        const top = rest.split('/')[0];
        if (top) entries[top] = true;
      }
    }
    return Object.keys(entries);
  }

  async remove(relPath) {
    const key = this._norm(relPath);
    const prefix = key + '/';
    const keys = await this._allKeys();
    const toDelete = keys.filter((k) => k === key || k.indexOf(prefix) === 0);
    if (!toDelete.length) return;
    const db = await this._open();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      for (let i = 0; i < toDelete.length; i++) {
        store.delete(toDelete[i]);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async move(fromPath, toPath) {
    const fromKey = this._norm(fromPath);
    const toKey = this._norm(toPath);
    const prefix = fromKey + '/';
    const keys = await this._allKeys();
    const matching = keys.filter((k) => k === fromKey || k.indexOf(prefix) === 0);
    for (let i = 0; i < matching.length; i++) {
      const oldKey = matching[i];
      const newKey = oldKey === fromKey ? toKey : toKey + oldKey.slice(fromKey.length);
      const data = await this.readBytes(oldKey);
      await this.writeBytes(newKey, data);
    }
    await this.remove(fromKey);
  }

  async copyFile(fromPath, toPath) {
    const data = await this.readBytes(fromPath);
    await this.writeBytes(toPath, data);
  }

  async getAvailableSpaceBytes() {
    if (navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        if (est && typeof est.quota === 'number' && typeof est.usage === 'number') {
          return Math.max(0, est.quota - est.usage);
        }
      } catch (err) {
        // Fallback below
      }
    }
    return 128 * 1024 * 1024;
  }

  async _allKeys() {
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const req = tx.objectStore(this.storeName).getAllKeys();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }
}

export function createDefaultStorageAdapter() {
  if (
    typeof window !== 'undefined' &&
    window.Capacitor &&
    window.Capacitor.Plugins &&
    window.Capacitor.Plugins.Filesystem
  ) {
    return new CapacitorStorageAdapter(window.Capacitor.Plugins.Filesystem);
  }
  return new IndexedDBStorageAdapter();
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
