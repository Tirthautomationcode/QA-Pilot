import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';

/** Where evidence lives. Local disk today; cloud storage can implement this later. */
export interface StorageProvider {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
}

export class LocalStorageProvider implements StorageProvider {
  private readonly root: string;
  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private resolve(key: string): string {
    const full = path.resolve(this.root, key);
    if (full !== this.root && !full.startsWith(this.root + path.sep))
      throw new Error('Invalid storage key');
    return full;
  }
  async put(key: string, data: Buffer): Promise<void> {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data);
  }
  async get(key: string): Promise<Buffer> {
    return readFile(this.resolve(key));
  }
  async exists(key: string): Promise<boolean> {
    return access(this.resolve(key)).then(
      () => true,
      () => false,
    );
  }
}
