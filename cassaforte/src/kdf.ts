import KdfWorker from './kdf.worker.ts?worker';
import type { Bytes, Kdf } from './crypto.ts';

/** Argon2id in un worker usa e getta: finito il calcolo, la sua memoria viene liberata. */
export const kdf: Kdf = (secret, salt, params) =>
  new Promise<Bytes>((resolve, reject) => {
    const w = new KdfWorker();
    w.onmessage = (e) => { w.terminate(); resolve(e.data); };
    w.onerror = () => { w.terminate(); reject(new Error('Calcolo della chiave non riuscito')); };
    w.postMessage({ secret, salt, params });
  });
