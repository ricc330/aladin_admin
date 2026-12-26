import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

/** Genera sw.js con l'elenco esatto dei file: dopo la prima apertura l'app vive senza rete. */
function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    generateBundle(_, bundle) {
      // I dizionari di sillabazione (un centinaio di lingue) servono solo ai documenti di testo
      const needed = Object.values(bundle).filter((f) => f.fileName !== 'index.html'
        && !(f.type === 'chunk' && /hyphen|engine-render/.test(f.facadeModuleId ?? '')));
      const files = ['./', ...needed.map((f) => f.fileName), ...readdirSync('public')];
      const hash = createHash('sha256');
      for (const f of Object.values(bundle)) hash.update(f.type === 'chunk' ? f.code : f.source);
      const src = readFileSync('src/sw.js', 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwind(), offline()],
  worker: { format: 'es' },
  build: { modulePreload: { polyfill: false }, chunkSizeWarningLimit: 9000, assetsInlineLimit: 0 },
});
