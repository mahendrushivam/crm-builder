import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { env } from '../env.js';

/**
 * Where uploaded guideline files live (docs/roadmap/README.md, M6: "upload storage abstraction").
 *
 * Everything that reads, serves, hashes or deletes stored files goes through this interface, keyed
 * by the `file_path` stored on guideline_versions. Today's driver is the local disk (UPLOAD_DIR).
 * An object-store driver (e.g. S3) implements the same methods; see docs/roadmap/README.md (M6)
 * and the contract test in lib/__tests__/fileStore.test.ts, which any new driver must pass.
 */
export interface FileStore {
  readonly driver: string;
  /** Moves a freshly uploaded local file (multer's output) into the store under `key`. */
  commitUpload(localPath: string, key: string): Promise<void>;
  readBuffer(key: string): Promise<Buffer>;
  /** First bytes of the file, for content sniffing. */
  readHead(key: string, bytes?: number): Promise<Buffer>;
  createReadStream(key: string): Readable;
  /** Size in bytes, or null if there is no such file. */
  size(key: string): Promise<number | null>;
  /** Deletes the file; missing files are fine. */
  remove(key: string): Promise<void>;
  /** Every stored key (for audits). */
  keys(): AsyncIterable<string>;
  /** Absolute path on local disk, when there is one (lets Express serve byte ranges). */
  localPath?(key: string): string;
}

export class FileNotFoundError extends Error {
  constructor(key: string) {
    super(`Stored file not found: ${key}`);
    this.name = 'FileNotFoundError';
  }
}

/** Keys are single file names; never let one escape the storage directory. */
function assertSafeKey(key: string) {
  if (!key || key !== path.basename(key) || key === '.' || key === '..') {
    throw new Error(`Invalid storage key: ${key}`);
  }
}

export class LocalFileStore implements FileStore {
  readonly driver = 'local';
  constructor(private readonly dir: string) {}

  localPath(key: string): string {
    assertSafeKey(key);
    return path.resolve(this.dir, key);
  }

  private async guard<T>(key: string, action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new FileNotFoundError(key);
      throw err;
    }
  }

  async commitUpload(localPath: string, key: string): Promise<void> {
    const target = this.localPath(key);
    // Multer already writes into UPLOAD_DIR, so this is usually a no-op.
    if (path.resolve(localPath) !== target) await fsp.rename(localPath, target);
  }

  readBuffer(key: string): Promise<Buffer> {
    return this.guard(key, () => fsp.readFile(this.localPath(key)));
  }

  readHead(key: string, bytes = 4096): Promise<Buffer> {
    return this.guard(key, async () => {
      const handle = await fsp.open(this.localPath(key), 'r');
      try {
        const buffer = Buffer.alloc(bytes);
        const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
        return buffer.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    });
  }

  createReadStream(key: string): Readable {
    return fs.createReadStream(this.localPath(key));
  }

  async size(key: string): Promise<number | null> {
    try {
      return (await fsp.stat(this.localPath(key))).size;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async remove(key: string): Promise<void> {
    try {
      await fsp.unlink(this.localPath(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }

  async *keys(): AsyncIterable<string> {
    const entries = await fsp.readdir(this.dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && !entry.name.startsWith('.')) yield entry.name;
    }
  }
}

let store: FileStore | null = null;

/** The configured store (STORAGE_DRIVER, default "local"). */
export function getFileStore(): FileStore {
  if (!store) {
    const driver = process.env.STORAGE_DRIVER ?? 'local';
    if (driver !== 'local') {
      throw new Error(
        `STORAGE_DRIVER=${driver} is not available in this build (supported: local).`,
      );
    }
    store = new LocalFileStore(env.uploadDir);
  }
  return store;
}

/** Tests: swap the store (null restores the configured one). */
export function setFileStore(next: FileStore | null) {
  store = next;
}
