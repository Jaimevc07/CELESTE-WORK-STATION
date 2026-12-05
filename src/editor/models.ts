// One Monaco model per open file, with dirty tracking and disk sync.
import { monaco } from "./monaco";
import { api } from "../lib/api";

export interface FileState {
  path: string;
  model: monaco.editor.ITextModel | null;
  savedVersion: number;
  binary?: boolean;
  tooLarge?: boolean;
  error?: string;
  changedOnDisk?: boolean;
  viewState?: monaco.editor.ICodeEditorViewState | null;
}

const files = new Map<string, FileState>();
const listeners = new Set<() => void>();
const key = (p: string) => p.replace(/\\/g, "/").toLowerCase();

export function onFilesChanged(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
const emit = () => listeners.forEach((f) => f());

export function getFile(path: string) {
  return files.get(key(path));
}

export function isDirty(path: string) {
  const f = files.get(key(path));
  return !!f?.model && f.model.getAlternativeVersionId() !== f.savedVersion;
}

export async function loadFile(path: string): Promise<FileState> {
  const existing = files.get(key(path));
  if (existing) return existing;
  const state: FileState = { path, model: null, savedVersion: 0 };
  files.set(key(path), state);
  try {
    const r = await api.readFile(path);
    if (r.binary) state.binary = true;
    else if (r.tooLarge) state.tooLarge = true;
    else {
      const uri = monaco.Uri.file(path);
      monaco.editor.getModel(uri)?.dispose();
      const model = monaco.editor.createModel(r.content, undefined, uri);
      state.model = model;
      state.savedVersion = model.getAlternativeVersionId();
      model.onDidChangeContent(() => emit());
    }
  } catch (e) {
    state.error = String(e);
  }
  emit();
  return state;
}

export async function saveFile(path: string) {
  const f = files.get(key(path));
  if (!f?.model) return;
  const version = f.model.getAlternativeVersionId();
  await api.writeFile(path, f.model.getValue());
  f.savedVersion = version;
  f.changedOnDisk = false;
  emit();
}

/** Called when the watcher reports a change: reload silently unless there are unsaved edits. */
export async function syncFromDisk(path: string, force = false) {
  const f = files.get(key(path));
  if (!f?.model) return;
  let r;
  try {
    r = await api.readFile(path);
  } catch {
    return; // deleted or locked
  }
  if (r.binary || r.tooLarge) return;
  if (r.content === f.model.getValue()) {
    f.changedOnDisk = false;
    emit();
    return;
  }
  if (isDirty(path) && !force) {
    f.changedOnDisk = true;
    emit();
    return;
  }
  // Keep undo history: replace the full range as one edit.
  f.model.pushEditOperations([], [{ range: f.model.getFullModelRange(), text: r.content }], () => null);
  f.savedVersion = f.model.getAlternativeVersionId();
  f.changedOnDisk = false;
  emit();
}

export function closeFile(path: string) {
  const f = files.get(key(path));
  f?.model?.dispose();
  files.delete(key(path));
  emit();
}

export function openPaths() {
  return [...files.values()].map((f) => f.path);
}
