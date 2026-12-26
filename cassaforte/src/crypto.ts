// Primitive crittografiche. Nessun algoritmo "fatto in casa": AES-256-GCM di
// WebCrypto per i dati, Argon2id (hash-wasm) per ricavare la chiave dalla password.

export interface KdfParams { m: number; t: number; p: number }
export const KDF: KdfParams = { m: 65536, t: 3, p: 1 }; // 64 MiB, 3 passaggi

export type Bytes = Uint8Array<ArrayBuffer>;
export type Kdf = (secret: string, salt: Bytes, params: KdfParams) => Promise<Bytes>;

const enc = new TextEncoder();
const dec = new TextDecoder();
const IV = 12;
const PAD = 64 * 1024;

export function randomBytes(n: number): Bytes {
  const out = new Uint8Array(n);
  // getRandomValues accetta al massimo 65536 byte per chiamata
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)));
  return out;
}

export const newId = () => crypto.randomUUID();

/** Stessa parola, stessi byte: tastiere diverse possono comporre gli accenti in modo diverso. */
export const normalizeSecret = (s: string) => s.normalize('NFKC');

export function importKey(raw: Bytes): Promise<CryptoKey> {
  // extractable = false: nemmeno il codice dell'app può rileggere la chiave
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encrypt(key: CryptoKey, data: Bytes, aad: string): Promise<Bytes> {
  const iv = randomBytes(IV);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, data);
  const out = new Uint8Array(IV + ct.byteLength);
  out.set(iv);
  out.set(new Uint8Array(ct), IV);
  return out;
}

async function decrypt(key: CryptoKey, blob: Bytes, aad: string): Promise<Bytes> {
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: blob.subarray(0, IV), additionalData: enc.encode(aad) }, key, blob.subarray(IV));
  return new Uint8Array(pt);
}

/** Cifra un valore JSON. Il riempimento nasconde la dimensione reale del contenuto. */
export async function sealJson(key: CryptoKey, value: unknown, aad: string): Promise<Bytes> {
  const body = enc.encode(JSON.stringify(value));
  const padded = new Uint8Array(Math.ceil((body.length + 4) / PAD) * PAD);
  new DataView(padded.buffer).setUint32(0, body.length);
  padded.set(body, 4);
  const out = await encrypt(key, padded, aad);
  body.fill(0);
  padded.fill(0);
  return out;
}

export async function openJson<T>(key: CryptoKey, blob: Bytes, aad: string): Promise<T> {
  const padded = await decrypt(key, blob, aad);
  const len = new DataView(padded.buffer).getUint32(0);
  const value = JSON.parse(dec.decode(padded.subarray(4, 4 + len))) as T;
  padded.fill(0);
  return value;
}

// --- Serrature -------------------------------------------------------------
// Due "slot" indistinguibili e in ordine casuale: uno, aperto dalla password,
// contiene la chiave dei dati; l'altro, aperto dalla parola d'emergenza,
// contiene l'ordine di distruzione. Chi legge la memoria del telefono non può
// capire quale sia quale.

const OPEN = 1;
const DESTROY = 2;

export interface Locks { salt: Bytes; kdf: KdfParams; slots: [Bytes, Bytes] }
export type Unlocked = { kind: 'open'; key: CryptoKey } | { kind: 'destroy' } | { kind: 'wrong' };

export async function createLocks(password: string, emergency: string, kdf: Kdf, params = KDF)
  : Promise<{ locks: Locks; key: CryptoKey }> {
  const salt = randomBytes(32);
  const dek = randomBytes(32);
  const seal = async (secret: string, type: number, body: Bytes) => {
    const raw = await kdf(normalizeSecret(secret), salt, params);
    const kek = await importKey(raw);
    raw.fill(0);
    const payload = new Uint8Array(33);
    payload[0] = type;
    payload.set(body, 1);
    const slot = await encrypt(kek, payload, 'slot');
    payload.fill(0);
    return slot;
  };
  const a = await seal(password, OPEN, dek);
  const b = await seal(emergency, DESTROY, randomBytes(32));
  const key = await importKey(dek);
  dek.fill(0);
  const slots: [Bytes, Bytes] = randomBytes(1)[0] & 1 ? [a, b] : [b, a];
  return { locks: { salt, kdf: params, slots }, key };
}

export async function tryUnlock(secret: string, locks: Locks, kdf: Kdf): Promise<Unlocked> {
  const raw = await kdf(normalizeSecret(secret), locks.salt, locks.kdf);
  const kek = await importKey(raw);
  raw.fill(0);
  let result: Unlocked = { kind: 'wrong' };
  for (const slot of locks.slots) {
    try {
      const payload = await decrypt(kek, slot, 'slot');
      const dek = payload.slice(1);
      result = payload[0] === OPEN ? { kind: 'open', key: await importKey(dek) } : { kind: 'destroy' };
      dek.fill(0);
      payload.fill(0);
    } catch { /* questo slot non si apre con questa parola */ }
  }
  return result;
}

// --- Regole sulle parole ---------------------------------------------------

export const MIN_PASSWORD = 12;
export const MIN_EMERGENCY = 4;

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

export function passwordProblem(p: string): string | null {
  const s = normalizeSecret(p);
  if ([...s].length < MIN_PASSWORD) return `Servono almeno ${MIN_PASSWORD} caratteri.`;
  if (new Set(s).size < 6) return 'Troppo ripetitiva: usa caratteri più vari.';
  return null;
}

/** La parola d'emergenza non deve poter partire per un errore di battitura della password. */
export function emergencyProblem(e: string, password: string): string | null {
  const w = normalizeSecret(e);
  if ([...w].length < MIN_EMERGENCY) return `Servono almeno ${MIN_EMERGENCY} caratteri.`;
  if (w !== w.trim()) return 'Togli gli spazi all’inizio o alla fine.';
  if (distance(w.toLowerCase(), normalizeSecret(password).toLowerCase()) < 4)
    return 'Troppo simile alla password: un errore di battitura cancellerebbe tutto.';
  return null;
}
