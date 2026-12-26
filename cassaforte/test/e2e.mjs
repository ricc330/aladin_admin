// Prova su telefono emulato: npm run build && npm run test:e2e
// Tre parti indipendenti in parallelo: "dati", "offline", "blocco".
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const ExcelJS = (await import('exceljs')).default;

const PART = process.argv[2];
if (!PART) {
  const codes = await Promise.all(['dati', 'offline', 'blocco'].map((p) => new Promise((r) =>
    spawn(process.execPath, [import.meta.filename, p], { stdio: 'inherit' }).on('exit', r))));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const PORT = { dati: 4199, offline: 4198, blocco: 4197 }[PART];
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const URL_ = `http://localhost:${PORT}/`;
// Server statico con le stesse intestazioni di sicurezza della pubblicazione (vercel.json)
const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const HEADERS = Object.fromEntries(JSON.parse(readFileSync('vercel.json', 'utf8')).headers[0].headers.map((h) => [h.key, h.value]));
const server = createServer((req, res) => {
  const path = new URL(req.url, URL_).pathname.replace(/\/$/, '/index.html');
  try {
    const body = readFileSync('dist' + path);
    res.writeHead(200, { ...HEADERS, Vary: 'Origin, Accept-Encoding', 'Content-Type': MIME[path.split('.').pop()] }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(PORT, r));
const stopServer = () => { server.closeAllConnections(); server.close(); };
const PASSWORD = 'cavallo-pila-graffetta', WORD = 'Papavero', NEW_PASSWORD = 'secondo-treno-verde', NEW_WORD = 'Girasole';
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'it-IT', acceptDownloads: true, colorScheme: PART === 'blocco' ? 'dark' : 'light' });
ctx.setDefaultTimeout(8000);
const page = await ctx.newPage();
const problems = [], foreign = [];
page.on('requestfailed', (r) => problems.push('fallita ' + r.url()));
page.on('pageerror', (e) => problems.push('pageerror ' + e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.type() + ' ' + m.text()));
ctx.on('request', (r) => { if (!/^(http:\/\/localhost:419[789]|blob:|data:)/.test(r.url())) foreign.push(r.url()); });
const shot = async (n) => { if (SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const step = (s) => console.log(`· [${PART}]`, s);
const field = (l) => page.getByLabel(l, { exact: true });

/** Tutto ciò che il browser ha salvato, come lo vedrebbe chi apre il telefono. */
const dump = () => page.evaluate(async () => {
  const out = [];
  const dbs = await self.__idb.databases();
  for (const { name } of dbs) {
    const db = await new Promise((r) => { const q = self.__idb.open(name); q.onsuccess = () => r(q.result); });
    for (const s of db.objectStoreNames) {
      const t = db.transaction(s).objectStore(s);
      const [k, v] = await Promise.all([t.getAllKeys(), t.getAll()].map((q) => new Promise((r) => { q.onsuccess = () => r(q.result); })));
      k.forEach((key, i) => {
        const val = v[i];
        const parts = val instanceof Uint8Array ? [val] : [val.salt, ...val.slots];
        out.push({ db: name, key: String(key), size: parts[0].length, text: parts.map((p) => new TextDecoder('latin1').decode(p)).join('') });
      });
    }
    db.close();
  }
  return { records: out, local: self.__ls.length };
});
await ctx.addInitScript(() => { self.__idb = self.indexedDB; try { self.__ls = self.localStorage; } catch {} });



const setup = async (p, w) => {
  await field('Password').fill(p); await field('Ripeti la password').fill(p);
  await page.getByRole('button', { name: 'Continua' }).click();
  await field('Parola d’emergenza').fill(w); await field('Ripeti la parola').fill(w);
};
const unlock = async (p) => { await field('Password').fill(p); await page.getByRole('button', { name: 'Apri', exact: true }).click(); };
const saved = () => page.getByText('Salvato', { exact: true }).waitFor({ timeout: 12000 });

try {
  await page.goto(URL_);

  if (PART === 'dati') {
  step('creazione'); await field('Password').waitFor(); await shot('1-password');
  await setup(PASSWORD, PASSWORD + '1');
  assert.ok(await page.getByText('Troppo simile').isVisible());
  await field('Parola d’emergenza').fill(WORD); await field('Ripeti la parola').fill(WORD); await shot('2-emergenza');
  await page.getByRole('button', { name: 'Crea il registro' }).click();
  await page.getByText('Nessun foglio').waitFor();

  step('importa .xlsx');
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Bilancio');
  ws.addRows([['Voce', 'Importo'], ['SEGRETISSIMO', 1200.5], ['Affitto', 800], ['Totale', { formula: 'SUM(B2:B3)', result: 2000.5 }]]);
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B5743' } }; });
  ws.getColumn(2).numFmt = '#,##0.00'; ws.getColumn(1).width = 22; ws.mergeCells('A6:B6'); ws.getCell('A6').value = new Date(Date.UTC(2026, 11, 26));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
  let chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importa Excel' }).click();
  await (await chooser).setFiles({ name: 'Conti casa.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx });
  await page.getByRole('button', { name: /^Conti casa/ }).waitFor(); await shot('3-elenco');

  step('apre, scrive formule italiane');
  await page.getByRole('button', { name: /^Conti casa/ }).click(); await saved(); await shot('4-foglio');
  const canvas = page.locator('canvas:visible').first();
  await canvas.waitFor();
  const box = await canvas.boundingBox();
  await page.waitForTimeout(800);
  // due tocchi = modifica, sulla riga 3 (Affitto) poi B8 circa
  const type = async (x, y, text) => {
    await page.touchscreen.tap(box.x + x, box.y + y); await page.waitForTimeout(400);
    await page.touchscreen.tap(box.x + x, box.y + y); await page.touchscreen.tap(box.x + x, box.y + y); await page.waitForTimeout(600);
    await page.keyboard.type(text, { delay: 20 }); await shot('5-modifica');
    await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  };
  await type(250, 200, '=SOMMA(B2:B3;1,5)'); await saved(); await shot('6-calcolato');

  step('esporta e rilegge');
  await page.getByRole('button', { name: 'Esporta in Excel' }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Esporta comunque' }).click();
  const back = new ExcelJS.Workbook(); await back.xlsx.load(readFileSync(await (await dl).path()));
  const out = back.worksheets[0]; const found = [];
  out.eachRow((r) => r.eachCell((c) => found.push([c.address, c.formula ?? c.value, c.formula ? c.result : ''])));
  console.log('  ', JSON.stringify(found));
  assert.ok(found.some(([, f, r]) => f === 'SUM(B2:B3,1.5)' && r === 2002), 'formula italiana calcolata');
  assert.ok(found.some(([a, f, r]) => a === 'B4' && f === 'SUM(B2:B3)' && r === 2000.5));
  assert.equal(out.getCell('A1').fill.fgColor.argb, 'FF1B5743'); assert.equal(out.views[0].ySplit, 1);
  await page.getByRole('button', { name: 'Torna ai fogli' }).click();

  step('contenuto salvato illeggibile');
  let d = await dump();
  assert.equal(d.local, 0, 'nulla in localStorage'); assert.deepEqual([...new Set(d.records.map((r) => r.db))], ['registro']);
  assert.equal(d.records.length, 3);
  for (const r of d.records) assert.ok(!/SEGRETISSIMO|Conti casa|Bilancio|Affitto|cellData|Papavero|cavallo/i.test(r.text), 'chiaro in ' + r.key);

  step('copia di sicurezza, password errata, cambio password');
  await page.getByRole('button', { name: 'Impostazioni' }).click(); await shot('7-impostazioni');
  await page.getByRole('button', { name: /^Copia di sicurezza/ }).click();
  const bk = page.waitForEvent('download'); await page.getByRole('button', { name: 'Crea la copia' }).click();
  const backup = readFileSync(await (await bk).path()); assert.ok(!backup.includes('SEGRETISSIMO'));
  await page.getByRole('button', { name: 'Impostazioni' }).click(); await page.getByRole('button', { name: /^Cambia password/ }).click();
  await field('Password attuale').fill(PASSWORD); await field('Password').fill(NEW_PASSWORD); await field('Ripeti la password').fill(NEW_PASSWORD);
  await field('Parola d’emergenza').fill(NEW_WORD); await field('Ripeti la parola').fill(NEW_WORD);
  await page.getByRole('button', { name: 'Cambia', exact: true }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Blocca' }).click(); await field('Password').waitFor(); await shot('8-bloccato');
  await unlock(PASSWORD); await page.getByText('Password errata.').waitFor();
  await unlock(WORD); await page.getByText('Password errata.').waitFor(); // la vecchia parola non vale più
  const t0 = Date.now(); await unlock(NEW_PASSWORD); await page.getByRole('button', { name: /^Conti casa/ }).waitFor(); console.log('   sblocco ms', Date.now() - t0);

  step('due finestre: la prima si blocca');
  const page2 = await ctx.newPage(); await page2.goto(URL_);
  await page2.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD); await page2.getByRole('button', { name: 'Apri', exact: true }).click();
  await page2.getByRole('button', { name: /^Conti casa/ }).waitFor(); await field('Password').waitFor();

  step('PAROLA D’EMERGENZA con altra finestra aperta sul foglio');
  await page2.getByRole('button', { name: /^Conti casa/ }).click(); await page2.getByText('Salvato', { exact: true }).waitFor();
  const before = (await dump()).records;
  await unlock(NEW_WORD); await page.getByRole('button', { name: 'Continua' }).waitFor();
  await page2.getByRole('button', { name: 'Continua' }).waitFor(); await page.waitForTimeout(1500);
  assert.ok(before.length === 3); assert.deepEqual((await dump()).records, []); await page2.close(); await shot('9-dopo');
  } else if (PART === 'blocco') {
  step('esco dall’app con una cella a metà');
  await page.clock.install();
  await setup(PASSWORD, WORD); await page.getByRole('button', { name: 'Crea il registro' }).click();
  await page.getByRole('button', { name: 'Impostazioni' }).click(); await page.getByLabel('Blocco automatico').selectOption('0'); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Nuovo' }).click(); await saved(); await page.waitForTimeout(800);
  const b = await page.locator('canvas:visible').first().boundingBox();
  const tap = () => page.touchscreen.tap(b.x + 100, b.y + 60);
  await tap(); await page.waitForTimeout(400); await tap(); await tap(); await page.waitForTimeout(600);
  await page.keyboard.type('mezza parola', { delay: 20 }); await shot('11-scuro');
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await field('Password').waitFor(); await shot('12-scuro-bloccato');
  await unlock(PASSWORD); await page.getByRole('button', { name: /^Foglio 1/ }).click(); await saved(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Esporta in Excel' }).click();
  const dl = page.waitForEvent('download'); await page.getByRole('button', { name: 'Esporta comunque' }).click();
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(readFileSync(await (await dl).path()));
  assert.ok(JSON.stringify(wb.worksheets[0].getSheetValues()).includes('mezza parola'), 'la cella in modifica è stata salvata');

  step('inattività'); await page.clock.fastForward(70000); await field('Password').waitFor();

  step('distruzione interrotta a metà: si completa alla riapertura');
  await page.evaluate(() => new Promise((r) => { const q = self.__idb.open('registro'); q.onsuccess = () => {
    const t = q.result.transaction('k', 'readwrite'); t.objectStore('k').put(new Uint8Array(256), 'vault'); t.oncomplete = () => { q.result.close(); r(); }; }; }));
  await page.reload(); await page.getByRole('button', { name: 'Continua' }).waitFor(); assert.deepEqual((await dump()).records, []);
  } else {
  step('crea, scarica la copia, distrugge');
  await setup(PASSWORD, WORD); await field('Parola d’emergenza').fill(WORD); await page.getByRole('button', { name: 'Crea il registro' }).click();
  await page.getByRole('button', { name: 'Nuovo' }).click(); await saved(); await page.getByRole('button', { name: 'Torna ai fogli' }).click();
  await page.getByRole('button', { name: 'Impostazioni' }).click(); await page.getByRole('button', { name: /^Copia di sicurezza/ }).click();
  const bk = page.waitForEvent('download'); await page.getByRole('button', { name: 'Crea la copia' }).click();
  const backup = readFileSync(await (await bk).path());
  await page.getByRole('button', { name: 'Blocca' }).click(); await unlock(WORD); await page.getByRole('button', { name: 'Continua' }).waitFor();
  step('offline: ripristino copia');
  await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForFunction(() => navigator.serviceWorker.controller);
  stopServer(); await page.reload();
  const restore = async (p) => {
    await page.reload(); const btn = page.getByRole('button', { name: /^Ripristina una copia/ }); await btn.waitFor();
    const chooser = page.waitForEvent('filechooser'); await btn.click();
    await (await chooser).setFiles({ name: 'copia.registro', mimeType: 'application/octet-stream', buffer: backup });
    await field('Password della copia').fill(p); await page.getByRole('button', { name: 'Ripristina', exact: true }).click();
  };
  await restore('sbagliata-del-tutto'); await page.getByText('Password errata per questa copia.').waitFor();
  await restore(PASSWORD); await page.getByRole('button', { name: /^Foglio 1/ }).click(); await saved(); await shot('10-offline');

  step('blocco: ricarica e resta tutto');
  await page.reload(); await unlock(PASSWORD); await page.getByRole('button', { name: /^Foglio 1/ }).waitFor();
  }
  assert.deepEqual(foreign, [], 'nessuna richiesta esterna');
  console.log(`OK [${PART}]`);
} catch (e) { console.error(e); if (SHOTS) await page.screenshot({ path: `${SHOTS}/errore-${PART}.png` }); process.exitCode = 1; }
finally {
  console.log('avvisi:', [...new Set(problems)].map((p) => p.slice(0, 300)));
  await browser.close(); stopServer();
}

