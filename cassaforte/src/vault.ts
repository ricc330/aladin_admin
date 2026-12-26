import { type Bytes, createLocks, newId, openJson, sealJson, tryUnlock, type Kdf } from './crypto.ts';
import * as store from './store.ts';

export interface FileMeta { id: string; name: string; updated: number }
export interface Settings { lockAfter: number } // secondi, 0 = subito
interface Index { files: FileMeta[]; settings: Settings }

const FILE = (id: string) => `f:${id}`;
const INDEX = 'index';
const chan = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('registro');

export class Session {
  private queue: Promise<unknown> = Promise.resolve();
  private vaultId: string;
  private key: CryptoKey;
  private index: Index;
  private constructor(vaultId: string, key: CryptoKey, index: Index) {
    this.vaultId = vaultId; this.key = key; this.index = index;
  }

  static async create(password: string, emergency: string, kdf: Kdf): Promise<Session> {
    const { locks, key } = await createLocks(password, emergency, kdf);
    const id = newId();
    const index: Index = { files: [], settings: { lockAfter: 60 } };
    await store.replaceAll({ v: 1, id, ...locks }, [[INDEX, await sealJson(key, index, INDEX)]]);
    navigator.storage?.persist?.().catch(() => {});
    await takeOver();
    return new Session(id, key, index);
  }

  static async load(vaultId: string, key: CryptoKey): Promise<Session> {
    await takeOver();
    const blob = await store.getBlob(INDEX);
    if (!blob) throw new Error('Archivio danneggiato');
    return new Session(vaultId, key, await openJson<Index>(key, blob, INDEX));
  }

  get files(): FileMeta[] { return [...this.index.files].sort((a, b) => b.updated - a.updated); }
  get settings(): Settings { return this.index.settings; }

  /** Le operazioni si accodano: ogni scrittura vede il risultato della precedente. */
  private run<T>(job: () => Promise<T>): Promise<T> {
    const p = this.queue.then(job);
    this.queue = p.catch(() => {});
    return p;
  }

  private async commit(next: Index, puts: store.Entry[] = [], dels: string[] = []) {
    await store.write(this.vaultId, [[INDEX, await sealJson(this.key, next, INDEX)], ...puts], dels);
    this.index = next;
  }

  async read(id: string): Promise<unknown> {
    await this.queue;
    const blob = await store.getBlob(FILE(id));
    if (!blob) throw new Error('Foglio non trovato');
    return openJson(this.key, blob, FILE(id));
  }

  save(id: string, name: string, data: unknown): Promise<void> {
    return this.run(async () => {
      const files = this.index.files.filter((f) => f.id !== id);
      files.push({ id, name, updated: Date.now() });
      await this.commit({ ...this.index, files }, [[FILE(id), await sealJson(this.key, data, FILE(id))]]);
    });
  }

  rename(id: string, name: string): Promise<void> {
    return this.run(() => this.commit({
      ...this.index, files: this.index.files.map((f) => (f.id === id ? { ...f, name } : f)),
    }));
  }

  remove(id: string): Promise<void> {
    return this.run(() => this.commit(
      { ...this.index, files: this.index.files.filter((f) => f.id !== id) }, [], [FILE(id)]));
  }

  updateSettings(settings: Settings): Promise<void> {
    return this.run(() => this.commit({ ...this.index, settings }));
  }

  /** Ricontrolla la password a registro aperto; la parola d'emergenza vale anche qui. */
  async verify(secret: string, kdf: Kdf): Promise<'ok' | 'wrong' | 'gone'> {
    const vault = await store.getVault();
    if (vault?.id !== this.vaultId) return 'gone';
    const r = await tryUnlock(secret, vault, kdf);
    if (r.kind === 'destroy') { await wipe(); return 'gone'; }
    return r.kind === 'open' ? 'ok' : 'wrong';
  }

  /** Cambia password e parola d'emergenza, ricifrando tutto con una chiave dati nuova. */
  changeSecrets(password: string, emergency: string, kdf: Kdf): Promise<void> {
    return this.run(async () => {
      const { locks, key } = await createLocks(password, emergency, kdf);
      const entries: store.Entry[] = [];
      for (const [k, blob] of await store.getAllBlobs())
        entries.push([k, await sealJson(key, await openJson(this.key, blob, k), k)]);
      const id = newId();
      await store.replaceAll({ v: 1, id, ...locks }, entries, this.vaultId);
      this.key = key;
      this.vaultId = id;
    });
  }

  /** Copia di sicurezza: gli stessi byte cifrati che stanno sul telefono. */
  backup(): Promise<Blob> {
    return this.run(async () => {
      const vault = await store.getVault();
      if (vault?.id !== this.vaultId) throw new Error('Archivio cambiato');
      const body = {
        app: 'registro', v: 1, id: vault.id, kdf: vault.kdf, salt: b64(vault.salt), slots: vault.slots.map(b64),
        blobs: (await store.getAllBlobs()).map(([k, v]) => [k, b64(v)]),
      };
      return new Blob([JSON.stringify(body)], { type: 'application/octet-stream' });
    });
  }
}

export type Attempt = { kind: 'open'; session: Session } | { kind: 'wrong' } | { kind: 'gone' };

export async function hasVault(): Promise<boolean> {
  const vault = await store.getVault();
  // Distruzione interrotta (telefono spento a metà): la si completa.
  if (vault && !vault.slots) { await wipe(); return false; }
  return !!vault;
}

/** Un solo campo per entrambe le parole: quella d'emergenza distrugge senza chiedere conferma. */
export async function attempt(secret: string, kdf: Kdf): Promise<Attempt> {
  const vault = await store.getVault();
  if (!vault?.slots) return { kind: 'gone' };
  const r = await tryUnlock(secret, vault, kdf);
  if (r.kind === 'destroy') { await wipe(); return { kind: 'gone' }; }
  if (r.kind === 'wrong') return r;
  return { kind: 'open', session: await Session.load(vault.id, r.key) };
}

async function wipe() {
  await store.destroy();
  chan?.postMessage('gone');
}

/** Ripristina una copia, solo dove non c'è già un archivio. */
export async function restore(text: string, password: string, kdf: Kdf): Promise<Attempt> {
  let vault: store.VaultRecord, blobs: store.Entry[];
  try {
    const b = JSON.parse(text);
    if (b.app !== 'registro' || b.v !== 1) throw 0;
    const { m, t, p } = b.kdf;
    if (![m, t, p].every(Number.isInteger) || m < 8 || m > 262144 || t < 1 || t > 10 || p !== 1) throw 0;
    vault = { v: 1, id: String(b.id), kdf: { m, t, p }, salt: unb64(b.salt), slots: [unb64(b.slots[0]), unb64(b.slots[1])] };
    blobs = b.blobs.map(([k, v]: [string, string]) => [String(k), unb64(v)]);
  } catch { throw new Error('Questo file non è una copia di sicurezza valida.'); }
  const r = await tryUnlock(password, vault, kdf);
  if (r.kind !== 'open') return { kind: 'wrong' };
  for (const [k, v] of blobs) await openJson(r.key, v, k); // verifica integrità prima di scrivere
  await store.replaceAll(vault, blobs);
  navigator.storage?.persist?.().catch(() => {});
  return { kind: 'open', session: await Session.load(vault.id, r.key) };
}

function b64(b: Bytes): string {
  let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
}
const unb64 = (s: string): Bytes => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// --- Una sola finestra aperta alla volta ------------------------------------

let onEvicted: ((gone: boolean) => void) | null = null;
export const setEvictionHandler = (h: typeof onEvicted) => { onEvicted = h; };
chan?.addEventListener('message', (e) => {
  if (e.data === 'gone') onEvicted?.(true);
  if (e.data === 'open') onEvicted?.(false);
});

async function takeOver() {
  chan?.postMessage('open'); // le altre finestre salvano e si bloccano
  const locks = navigator.locks;
  if (!locks) return;
  await new Promise<void>((done) => {
    let held = false;
    const hold = () => { held = true; done(); return new Promise<void>(() => {}); };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    locks.request('registro', { signal: ctrl.signal }, () => { clearTimeout(timer); return hold(); })
      .catch(() => { if (!held) return locks.request('registro', { steal: true }, hold); }).catch(() => {});
  });
}
