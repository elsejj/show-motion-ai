import { rm } from "node:fs/promises";
import type { WorkspaceService } from "../services/workspace-service";

export interface StorageAdapter {
  put(key: string, data: Uint8Array | Blob, contentType?: string): Promise<string>;
  getBytes(key: string): Promise<Uint8Array | null>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
  getPublicOrProxyUrl(key: string): string;
}

export class LocalStorageAdapter implements StorageAdapter {
  constructor(private readonly workspace: WorkspaceService) {}

  async put(key: string, data: Uint8Array | Blob): Promise<string> {
    const absPath = await this.workspace.resolveSafeWorkspacePath(key);
    const bytes =
      data instanceof Uint8Array
        ? data
        : new Uint8Array(await data.arrayBuffer());
    await this.workspace.atomicWriteBytes(absPath, bytes);
    return this.workspace.toWorkspaceRelativePath(absPath);
  }

  async getBytes(key: string): Promise<Uint8Array | null> {
    const absPath = await this.workspace.resolveSafeWorkspacePath(key);
    const file = Bun.file(absPath);
    if (!(await file.exists())) return null;
    return new Uint8Array(await file.arrayBuffer());
  }

  async exists(key: string): Promise<boolean> {
    const absPath = await this.workspace.resolveSafeWorkspacePath(key);
    return Bun.file(absPath).exists();
  }

  async delete(key: string): Promise<void> {
    const absPath = await this.workspace.resolveSafeWorkspacePath(key);
    await rm(absPath, { force: true });
  }

  getPublicOrProxyUrl(key: string): string {
    const normalized = key.replace(/^\/+/, "");
    return `/api/media/${normalized}`;
  }
}
