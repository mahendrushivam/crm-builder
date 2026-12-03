import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FileNotFoundError, LocalFileStore, type FileStore } from '../fileStore.js';

/**
 * The behaviour every FileStore driver must have. A future object-store driver (e.g. S3) should
 * run this same suite against a test bucket.
 */
function fileStoreContract(
  name: string,
  make: () => Promise<{ store: FileStore; stage: (name: string, body: string) => Promise<string> }>,
) {
  describe(`${name} file store`, () => {
    it('commits uploads and reads them back whole, in part and as a stream', async () => {
      const { store, stage } = await make();
      await store.commitUpload(await stage('upload.tmp', 'hello world'), 'k1-hello.txt');
      expect((await store.readBuffer('k1-hello.txt')).toString()).toBe('hello world');
      expect((await store.readHead('k1-hello.txt', 5)).toString()).toBe('hello');
      expect(await store.size('k1-hello.txt')).toBe(11);
      let streamed = '';
      for await (const chunk of store.createReadStream('k1-hello.txt')) streamed += chunk;
      expect(streamed).toBe('hello world');
      const keys: string[] = [];
      for await (const key of store.keys()) keys.push(key);
      expect(keys).toContain('k1-hello.txt');
    });

    it('reports missing files clearly and removes idempotently', async () => {
      const { store, stage } = await make();
      expect(await store.size('nope.txt')).toBeNull();
      await expect(store.readBuffer('nope.txt')).rejects.toBeInstanceOf(FileNotFoundError);
      await expect(store.readHead('nope.txt')).rejects.toBeInstanceOf(FileNotFoundError);
      await store.commitUpload(await stage('x.tmp', 'x'), 'k2-x.txt');
      await store.remove('k2-x.txt');
      await store.remove('k2-x.txt');
      expect(await store.size('k2-x.txt')).toBeNull();
    });

    it('refuses keys that would escape the store', async () => {
      const { store } = await make();
      await expect(store.readBuffer('../etc/passwd')).rejects.toThrow(/Invalid storage key/);
      await expect(store.remove('a/b.txt')).rejects.toThrow(/Invalid storage key/);
    });
  });
}

const dirs: string[] = [];
afterAll(() => Promise.all(dirs.map((d) => fs.rm(d, { recursive: true, force: true }))));

fileStoreContract('local', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'store-'));
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), 'staging-'));
  dirs.push(dir, staging);
  return {
    store: new LocalFileStore(dir),
    stage: async (name, body) => {
      const file = path.join(staging, name);
      await fs.writeFile(file, body);
      return file;
    },
  };
});

describe('LocalFileStore', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'store-local-'));
    dirs.push(dir);
  });

  it('exposes local paths so downloads can serve byte ranges', () => {
    expect(new LocalFileStore(dir).localPath('a.pdf')).toBe(path.join(dir, 'a.pdf'));
  });
});
