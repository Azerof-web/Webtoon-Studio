import { createEmptyProject, type StudioProject } from "../types/studio";

const DB_NAME = "webtoon-studio-db";
const DB_VERSION = 1;
const STORE_NAME = "projects";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadProject(id = "proj_main"): Promise<StudioProject | null> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as StudioProject) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveProject(project: StudioProject): Promise<void> {
  const db = await openDb();
  const payload: StudioProject = {
    ...project,
    updatedAt: Date.now(),
  };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(payload);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function clearProject(id = "proj_main"): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export function exportProjectToJsonFile(project: StudioProject): void {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = (project.name || "webtoon_projeto")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_");
  a.href = url;
  a.download = `${safeName}.webtoon.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importProjectFromJsonFile(file: File): Promise<StudioProject> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<StudioProject>;
  if (!parsed || !Array.isArray(parsed.scenes)) {
    throw new Error("Arquivo de projeto inválido.");
  }
  const base = createEmptyProject(parsed.name || "Projeto Importado");
  return {
    ...base,
    ...parsed,
    id: "proj_main",
    updatedAt: Date.now(),
    bible: { ...base.bible, ...(parsed.bible || {}) },
    timeline: {
      clips: Array.isArray(parsed.timeline?.clips) ? parsed.timeline.clips : [],
      extras: Array.isArray(parsed.timeline?.extras) ? parsed.timeline.extras : [],
    },
  };
}
