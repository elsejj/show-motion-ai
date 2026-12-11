import type { DraftIR } from "../../shared/ir/types";
import { api } from "./api";

type DirectoryPickerFn = (options?: {
  mode?: "read" | "readwrite";
}) => Promise<FileSystemDirectoryHandle>;

interface HandleWithPermission extends FileSystemDirectoryHandle {
  queryPermission?: (desc: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (desc: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
}

const DB_NAME = "ppt2vid-fs-sync";
const STORE_NAME = "handles";

export function isFsAccessSupported(): boolean {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getSavedDirectoryHandle(
  projectId: string,
): Promise<FileSystemDirectoryHandle | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const db = await openHandleDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(projectId);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveDirectoryHandle(
  projectId: string,
  handle: FileSystemDirectoryHandle,
): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(handle, projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

export async function pickAndAuthorizeDirectory(
  projectId: string,
): Promise<FileSystemDirectoryHandle> {
  if (!isFsAccessSupported()) {
    throw new Error("当前浏览器不支持 File System Access API，请使用 Chrome 或 Edge");
  }
  const picker = (window as unknown as { showDirectoryPicker: DirectoryPickerFn })
    .showDirectoryPicker;
  const handle = await picker({ mode: "readwrite" });
  await saveDirectoryHandle(projectId, handle);
  return handle;
}

export async function ensureReadWritePermission(
  handle: FileSystemDirectoryHandle,
): Promise<boolean> {
  const h = handle as HandleWithPermission;
  if (typeof h.queryPermission === "function") {
    const state = await h.queryPermission({ mode: "readwrite" });
    if (state === "granted") return true;
  }
  if (typeof h.requestPermission === "function") {
    const state = await h.requestPermission({ mode: "readwrite" });
    return state === "granted";
  }
  return true;
}

async function computeBytesSha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function getOrCreateSubdir(
  root: FileSystemDirectoryHandle,
  segments: string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle | null> {
  let current = root;
  for (const seg of segments) {
    try {
      current = await current.getDirectoryHandle(seg, { create });
    } catch {
      return null;
    }
  }
  return current;
}

export async function pullProjectToLocalDirectory(
  projectId: string,
  slug: string,
  dirHandle: FileSystemDirectoryHandle,
  onProgress?: (msg: string) => void,
): Promise<{ downloaded: number; skipped: number; total: number }> {
  const granted = await ensureReadWritePermission(dirHandle);
  if (!granted) {
    throw new Error("未授予本地目录读写权限");
  }

  const files = await api.getProjectFiles(projectId);
  let downloaded = 0;
  let skipped = 0;

  for (let i = 0; i < files.length; i++) {
    const entry = files[i]!;
    const parts = entry.path.split("/").filter(Boolean);
    const fileName = parts.pop();
    if (!fileName) continue;

    const parentDir = await getOrCreateSubdir(dirHandle, parts, true);
    if (!parentDir) continue;

    let sameHash = false;
    try {
      const existingHandle = await parentDir.getFileHandle(fileName, {
        create: false,
      });
      const existingFile = await existingHandle.getFile();
      if (existingFile.size === entry.size) {
        const localSha = await computeBytesSha256(
          await existingFile.arrayBuffer(),
        );
        if (localSha === entry.sha256) {
          sameHash = true;
        }
      }
    } catch {
      sameHash = false;
    }

    if (sameHash) {
      skipped += 1;
      continue;
    }

    onProgress?.(`正在拉取 (${i + 1}/${files.length}): ${entry.path}`);
    const encodedRel = entry.path.split("/").map(encodeURIComponent).join("/");
    const mediaUrl = `/api/media/projects/${encodeURIComponent(slug)}/${encodedRel}`;
    const res = await fetch(mediaUrl);
    if (!res.ok) {
      throw new Error(`下载文件失败 ${entry.path}: HTTP ${res.status}`);
    }

    const fileHandle = await parentDir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      if (res.body) {
        await res.body.pipeTo(writable);
      } else {
        await writable.write(await res.arrayBuffer());
        await writable.close();
      }
    } catch (err) {
      await writable.abort().catch(() => undefined);
      throw err;
    }
    downloaded += 1;
  }

  return { downloaded, skipped, total: files.length };
}

export async function pushLocalDirectoryToServer(
  projectId: string,
  dirHandle: FileSystemDirectoryHandle,
): Promise<{ draftPushed: boolean; uploadedAssets: number }> {
  const granted = await ensureReadWritePermission(dirHandle);
  if (!granted) {
    throw new Error("未授予本地目录读取权限");
  }

  let draftPushed = false;
  try {
    const draftHandle = await dirHandle.getFileHandle("draft.ir.json", {
      create: false,
    });
    const draftFile = await draftHandle.getFile();
    const parsed = JSON.parse(await draftFile.text()) as DraftIR;
    await api.patchDraft(projectId, parsed);
    draftPushed = true;
  } catch {
    draftPushed = false;
  }

  let uploadedAssets = 0;
  try {
    const assetsDir = await dirHandle.getDirectoryHandle("assets", {
      create: false,
    });
    const serverFiles = await api.getProjectFiles(projectId);
    const serverMap = new Map(serverFiles.map((f) => [f.path, f.sha256]));

    for await (const [name, handle] of (
      assetsDir as unknown as {
        entries: () => AsyncIterable<[string, FileSystemHandle]>;
      }
    ).entries()) {
      if (handle.kind !== "file") continue;
      if (!/\.(png|jpe?g|webp)$/i.test(name)) continue;
      const file = await (handle as FileSystemFileHandle).getFile();
      const sha = await computeBytesSha256(await file.arrayBuffer());
      if (serverMap.get(`assets/${name}`) === sha) continue;
      await api.uploadAsset(projectId, file);
      uploadedAssets += 1;
    }
  } catch {
    // assets folder optional
  }

  return { draftPushed, uploadedAssets };
}

export function triggerBrowserDownload(url: string, filename: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
