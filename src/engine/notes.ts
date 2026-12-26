// Notes the person pins to the plant in the viewer, for agents to read.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Vec3 } from '../contract/types.ts';
import { appendLine, readLines } from '../store/files.ts';

export interface Note { id: string; at: string; revision: string; part?: string; point?: Vec3; text: string; resolved?: string }
const file = (folder: string): string => join(folder, 'notes.jsonl');

export function readNotes(folder: string): Note[] {
  const out = new Map<string, Note>();
  for (const line of readLines<Partial<Note> & { id: string }>(file(folder))) out.set(line.id, { ...out.get(line.id), ...line } as Note);
  return [...out.values()];
}
export function addNote(folder: string, note: Omit<Note, 'id' | 'at'>): Note {
  const full = { id: randomUUID().slice(0, 8), at: new Date().toISOString(), ...note };
  appendLine(file(folder), full);
  return full;
}
/** False when there is no such note. */
export function resolveNote(folder: string, id: string, answer: string): boolean {
  if (!readNotes(folder).some((n) => n.id === id)) return false;
  appendLine(file(folder), { id, resolved: answer || 'done' });
  return true;
}
