// IndexedDB: contiene solo byte cifrati, più sale e parametri di derivazione.
import type { Bytes, Locks } from './crypto.ts';
import { randomBytes } from './crypto.ts';

const DB = 'registro';
const STORE = 'k';
// Il riferimento si prende qui, prima che isolate.ts nasconda IndexedDB alle librerie.
const idb = globalThis.indexedDB;

export interface VaultRecord extends Locks { v: 1; id: string }
export type Entry = [string, Bytes];

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = idb.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore, t: IDBTransaction) => T): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((res, rej) => {
      const t = db.transaction(STORE, mode, { durability: 'strict' });
      const out = run(t.objectStore(STORE), t);
      t.oncomplete = () => res(out);
      t.onabort = t.onerror = () => rej(t.error ?? new Error('Archivio cambiato'));
    });
  } finally { db.close(); }
}

export async function getVault(): Promise<VaultRecord | undefined> {
  return (await tx('readonly', (s) => s.get('vault'))).result;
}

export async function getBlob(key: string): Promise<Bytes | undefined> {
  return (await tx('readonly', (s) => s.get(key))).result;
}

export async function getAllBlobs(): Promise<Entry[]> {
  const { k, v } = await tx('readonly', (s) => ({ k: s.getAllKeys(), v: s.getAll() }));
  return k.result.map((key, i) => [String(key), v.result[i]] as Entry).filter(([key]) => key !== 'vault');
}

/** Scrive solo se l'archivio è ancora quello aperto: dopo una distruzione nulla può ricomparire. */
export async function write(vaultId: string, puts: Entry[], dels: string[] = []): Promise<void> {
  await tx('readwrite', (s, t) => {
    const r = s.get('vault');
    r.onsuccess = () => {
      if (r.result?.id !== vaultId) return t.abort();
      puts.forEach(([k, v]) => s.put(v, k));
      dels.forEach((k) => s.delete(k));
    };
  });
}

/** Sostituisce in blocco l'intero archivio (creazione, cambio password, ripristino). */
export async function replaceAll(vault: VaultRecord, entries: Entry[], expected?: string): Promise<void> {
  await tx('readwrite', (s, t) => {
    const r = s.get('vault');
    r.onsuccess = () => {
      if (r.result?.id !== expected) return t.abort();
      s.clear();
      s.put(vault, 'vault');
      entries.forEach(([k, v]) => s.put(v, k));
    };
  });
}

/**
 * Distruzione. Prima le serrature (senza quelle la chiave dei dati non è più
 * ricavabile da nessuna password), poi si sovrascrive tutto, poi si elimina.
 */
export async function destroy(): Promise<void> {
  await tx('readwrite', (s) => {
    s.put(randomBytes(256), 'vault');
  });
  await tx('readwrite', (s) => {
    const cur = s.openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c) return;
      c.update(randomBytes((c.value as Bytes).byteLength || 256));
      c.continue();
    };
  }).catch(() => {});
  await tx('readwrite', (s) => { s.clear(); });
  await new Promise<void>((res) => {
    const r = idb.deleteDatabase(DB);
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
}
