import test from 'node:test';
import assert from 'node:assert/strict';
import { argon2id } from 'hash-wasm';
import { createLocks, tryUnlock, sealJson, openJson, emergencyProblem, passwordProblem, type Kdf } from '../src/crypto.ts';
import { IT_TO_EN, toEngine } from '../src/italian.ts';

const params = { m: 64, t: 1, p: 1 };
const kdf: Kdf = async (password, salt, p) => (await argon2id({
  password, salt, memorySize: p.m, iterations: p.t, parallelism: p.p, hashLength: 32, outputType: 'binary' })) as never;

test('le due parole aprono slot diversi, le altre nulla', async () => {
  const { locks, key } = await createLocks('cavallo-pila-9', 'papavero', kdf, params);
  const blob = await sealJson(key, { segreto: 'IBAN' }, 'f:1');
  const ok = await tryUnlock('cavallo-pila-9', locks, kdf);
  assert.equal(ok.kind, 'open');
  if (ok.kind === 'open') assert.deepEqual(await openJson(ok.key, blob, 'f:1'), { segreto: 'IBAN' });
  assert.equal((await tryUnlock('papavero', locks, kdf)).kind, 'destroy');
  assert.equal((await tryUnlock('Papavero', locks, kdf)).kind, 'wrong');
  assert.equal(locks.slots[0].length, locks.slots[1].length);
});

test('la chiave non è estraibile e le manomissioni vengono rifiutate', async () => {
  const { key } = await createLocks('cavallo-pila-9', 'papavero', kdf, params);
  await assert.rejects(crypto.subtle.exportKey('raw', key));
  const blob = await sealJson(key, 1, 'f:1');
  await assert.rejects(openJson(key, blob, 'f:2')); // blob scambiati tra fogli
  blob[40] ^= 1;
  await assert.rejects(openJson(key, blob, 'f:1'));
});

test('il riempimento nasconde la dimensione', async () => {
  const { key } = await createLocks('cavallo-pila-9', 'papavero', kdf, params);
  const [a, b] = [await sealJson(key, 'x', 'a'), await sealJson(key, 'x'.repeat(40000), 'a')];
  assert.equal(a.length, b.length);
});

test('regole sulle parole', () => {
  assert.ok(passwordProblem('corta'));
  assert.ok(passwordProblem('aaaaaaaaaaaaaaa'));
  assert.equal(passwordProblem('cavallo-pila-9'), null);
  assert.ok(emergencyProblem('cavallo-pila-8', 'cavallo-pila-9'));
  assert.equal(emergencyProblem('papavero', 'cavallo-pila-9'), null);
});

test('formule italiane', async () => {
  const { ALL_IMPLEMENTED_FUNCTIONS } = await import('@univerjs/engine-formula');
  const en = new Set((ALL_IMPLEMENTED_FUNCTIONS as unknown as [unknown, string][]).map((f) => f[1]));
  assert.deepEqual([...new Set(IT_TO_EN.values())].filter((n) => !en.has(n)), []);
  const t = (f: string) => toEngine(f, (n) => en.has(n));
  assert.equal(t('=SOMMA(A1:A3;1,5)'), '=SUM(A1:A3,1.5)');
  assert.equal(t('=se(A1>=10;"sì; 1,5";CERCA.VERT(B1;Foglio2!A:C;2;FALSO))'), '=IF(A1>=10,"sì; 1,5",VLOOKUP(B1,Foglio2!A:C,2,FALSE))');
  assert.equal(t('=A1*1,22'), '=A1*1.22');
  assert.equal(t('=CONTA.PIU.SE(A:A;">3")'), '=COUNTIFS(A:A,">3")');
  assert.equal(t('=SUM(1,5)'), '=SUM(1,5)');
  assert.equal(t('=ROUND(A1,2)+DB(1,2,3,4)'), '=ROUND(A1,2)+DB(1,2,3,4)');
  assert.equal(t('=SOMMA({1\\2;3\\4})'), '=SUM({1,2;3,4})');
  assert.equal(t('=SUM({1,2;3,4})'), '=SUM({1,2;3,4})');
  assert.equal(t("='E o 1,5;x'!A1"), "='E o 1,5;x'!A1");
  assert.equal(t('=E(A1=VERO;B1)'), '=AND(A1=TRUE,B1)');
  assert.equal(t('ciao;1,5'), 'ciao;1,5');
});
