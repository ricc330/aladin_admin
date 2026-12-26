// La libreria dei fogli ricorda da sola alcune cose (formati usati, funzioni
// recenti...) scrivendole IN CHIARO nel browser. Qui le si toglie l'accesso:
// localStorage diventa una memoria volatile e IndexedDB sparisce. Solo store.ts,
// che si è preso il riferimento prima, può scrivere sul telefono.
import './store.ts';

const mem = new Map<string, string>();
const volatile: Storage = {
  get length() { return mem.size; },
  key: (i) => [...mem.keys()][i] ?? null,
  getItem: (k) => mem.get(String(k)) ?? null,
  setItem: (k, v) => { mem.set(String(k), String(v)); },
  removeItem: (k) => { mem.delete(String(k)); },
  clear: () => mem.clear(),
};
for (const name of ['localStorage', 'sessionStorage'])
  Object.defineProperty(window, name, { value: volatile, configurable: false });
Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: false });
