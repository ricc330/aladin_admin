import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { emergencyProblem, newId, passwordProblem } from './crypto.ts';
import type { Editor } from './editor.ts';
import { kdf } from './kdf.ts';
import { attempt, hasVault, restore, Session, setEvictionHandler, type FileMeta } from './vault.ts';
import { Action, deliver, Dialog, Icon, isPicking, pickFile, SecretField } from './ui.tsx';

type Screen = 'boot' | 'setup' | 'locked' | 'home';
const XLSX = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const message = (e: unknown) => (e instanceof Error ? e.message : 'Qualcosa non ha funzionato.');
/** Lascia disegnare "attendere" prima di un lavoro pesante. */
const paint = () => new Promise((r) => setTimeout(r, 50));

export function App() {
  const [screen, setScreen] = useState<Screen>('boot');
  const [session, setSession] = useState<Session | null>(null);
  const [file, setFile] = useState<FileMeta | null>(null);
  const [covered, setCovered] = useState(false);
  const flush = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => { hasVault().then((v) => setScreen(v ? 'locked' : 'setup')); }, []);

  // Bloccare = ricaricare la pagina: chiave e contenuti spariscono dalla memoria.
  const lock = useCallback(async () => {
    setCovered(true);
    await Promise.race([flush.current?.().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    location.reload();
  }, []);

  useEffect(() => {
    if (!session) return;
    setEvictionHandler((gone) => (gone ? location.reload() : void lock()));
    let last = Date.now();
    const idle = () => (Date.now() - last) / 1000;
    const limit = () => Math.max(session.settings.lockAfter, 0);
    const alive = () => { last = Date.now(); };
    const hide = () => {
      if (isPicking()) return;
      setCovered(true);
      if (document.visibilityState !== 'hidden') return;
      if (limit() === 0) void lock(); else void flush.current?.().catch(() => {});
    };
    const show = () => {
      if (document.visibilityState !== 'visible') return hide();
      if (limit() > 0 && idle() > limit() && !isPicking()) void lock(); else setCovered(false);
    };
    // Con "subito", mentre lo si usa vale comunque un minuto di inattività
    const timer = setInterval(() => { if (!isPicking() && idle() > (limit() || 60)) void lock(); }, 3000);
    const inputs = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    inputs.forEach((n) => window.addEventListener(n, alive, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', show);
    window.addEventListener('blur', hide);
    window.addEventListener('focus', show);
    return () => {
      clearInterval(timer);
      inputs.forEach((n) => window.removeEventListener(n, alive, { capture: true }));
      document.removeEventListener('visibilitychange', show);
      window.removeEventListener('blur', hide);
      window.removeEventListener('focus', show);
    };
  }, [session, lock]);

  const enter = (s: Session) => { setSession(s); setScreen('home'); };

  return (
    <>
      {screen === 'setup' && <Setup onOpen={enter} />}
      {screen === 'locked' && <Locked onOpen={enter} onGone={() => location.reload()} />}
      {screen === 'home' && session && (file
        ? <Sheet key={file.id} session={session} file={file} flush={flush} onBack={() => setFile(null)} />
        : <Home session={session} onOpen={setFile} onLock={lock} />)}
      {covered && <div className="fixed inset-0 z-[99999] bg-paper" onClick={() => setCovered(false)}><div className="ruled absolute inset-0" /></div>}
    </>
  );
}

function Gate({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative min-h-full">
      <div className="ruled pointer-events-none fixed inset-0" />
      <div className="page relative flex flex-col justify-center">{children}</div>
    </main>
  );
}

function Locked({ onOpen, onGone }: { onOpen: (s: Session) => void; onGone: () => void }) {
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!secret || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await attempt(secret, kdf);
      if (r.kind === 'open') return onOpen(r.session);
      if (r.kind === 'gone') return onGone();
      setError('Password errata.');
      setSecret('');
    } catch (err) { setError(message(err)); }
    setBusy(false);
  };
  return (
    <Gate>
      <form onSubmit={submit} className={`enter ${error ? 'shake' : ''}`}>
        <h1 className="mb-8 font-display text-5xl font-semibold tracking-tight">Registro</h1>
        <SecretField label="Password" value={secret} onChange={setSecret} error={error} autoFocus />
        <button className="btn-main mt-3 w-full" disabled={busy || !secret}>{busy ? 'Verifica…' : 'Apri'}</button>
      </form>
    </Gate>
  );
}

function useSecrets() {
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [word, setWord] = useState('');
  const [word2, setWord2] = useState('');
  return {
    password, word, setPassword, setPassword2, setWord, setWord2, password2, word2,
    passwordError: password ? passwordProblem(password) : null,
    password2Error: password2 && password2 !== password ? 'Le due password non coincidono.' : null,
    wordError: word ? emergencyProblem(word, password) : null,
    word2Error: word2 && word2 !== word ? 'Le due parole non coincidono.' : null,
    passwordOk: !passwordProblem(password) && password === password2,
    wordOk: !emergencyProblem(word, password) && word === word2,
  };
}
type Secrets = ReturnType<typeof useSecrets>;

const PasswordFields = ({ s }: { s: Secrets }) => (
  <>
    <SecretField label="Password" value={s.password} onChange={s.setPassword} error={s.passwordError}
      hint="Almeno 12 caratteri. Funzionano bene quattro parole a caso." />
    <SecretField label="Ripeti la password" value={s.password2} onChange={s.setPassword2} error={s.password2Error} />
  </>
);
const WordFields = ({ s }: { s: Secrets }) => (
  <>
    <SecretField label="Parola d’emergenza" value={s.word} onChange={s.setWord} error={s.wordError}
      hint="Maiuscole e minuscole contano." />
    <SecretField label="Ripeti la parola" value={s.word2} onChange={s.setWord2} error={s.word2Error} />
  </>
);

function Setup({ onOpen }: { onOpen: (s: Session) => void }) {
  const s = useSecrets();
  const [step, setStep] = useState<'password' | 'word' | 'restore'>('password');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backup, setBackup] = useState<File | null>(null);
  const [old, setOld] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (step === 'password') { if (s.passwordOk) setStep('word'); return; }
    if (step === 'word' && !s.wordOk) return;
    setBusy(true);
    try {
      if (step === 'word') return onOpen(await Session.create(s.password, s.word, kdf));
      const r = await restore(await backup!.text(), old, kdf);
      if (r.kind === 'open') return onOpen(r.session);
      setError('Password errata per questa copia.');
    } catch (err) { setError(message(err)); }
    setBusy(false);
  };

  return (
    <Gate>
      <form onSubmit={submit} key={step} className="enter">
        {step === 'password' && <>
          <h1 className="font-display text-5xl font-semibold tracking-tight">Registro</h1>
          <p className="mt-3 mb-8 text-muted">I tuoi fogli di calcolo restano cifrati su questo telefono. Scegli la password per aprirli: se la dimentichi, nessuno può recuperarli.</p>
          <PasswordFields s={s} />
          <button className="btn-main mt-2 w-full" disabled={!s.passwordOk}>Continua</button>
          <button type="button" className="btn mt-2 w-full text-accent" onClick={async () => {
            const f = await pickFile('*/*');
            if (f) { setBackup(f); setStep('restore'); }
          }}>Ripristina una copia di sicurezza</button>
        </>}
        {step === 'word' && <>
          <h1 className="font-display text-4xl font-semibold tracking-tight">La parola che distrugge tutto</h1>
          <p className="mt-3 mb-8 text-muted">Scrivila al posto della password e tutti i fogli vengono eliminati subito, senza conferma. Non si torna indietro.</p>
          <WordFields s={s} />
          {error && <p role="alert" className="mb-3 text-danger">{error}</p>}
          <button className="btn-main mt-2 w-full" disabled={busy || !s.wordOk}>{busy ? 'Creazione…' : 'Crea il registro'}</button>
          <button type="button" className="btn mt-2 w-full text-accent" disabled={busy} onClick={() => setStep('password')}>Indietro</button>
        </>}
        {step === 'restore' && <>
          <h1 className="font-display text-4xl font-semibold tracking-tight">Ripristina la copia</h1>
          <p className="mt-3 mb-8 break-words text-muted">{backup?.name}. Serve la password che avevi quando l’hai creata.</p>
          <SecretField label="Password della copia" value={old} onChange={setOld} error={error} />
          <button className="btn-main mt-2 w-full" disabled={busy || !old}>{busy ? 'Ripristino…' : 'Ripristina'}</button>
          <button type="button" className="btn mt-2 w-full text-accent" disabled={busy} onClick={() => { setError(null); setStep('password'); }}>Indietro</button>
        </>}
      </form>
    </Gate>
  );
}

type Panel = { kind: 'file' | 'rename' | 'delete'; file: FileMeta } | { kind: 'settings' | 'secrets' | 'backup' };

function Home({ session, onOpen, onLock }: { session: Session; onOpen: (f: FileMeta) => void; onLock: () => void }) {
  const [files, setFiles] = useState(session.files);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => setPanel(null);

  const run = async (label: string, job: () => Promise<unknown>) => {
    setBusy(label);
    setError(null);
    await paint();
    try { await job(); } catch (e) { setError(message(e)); }
    setFiles(session.files);
    setBusy(null);
  };
  const create = () => run('Creazione…', async () => {
    const names = new Set(files.map((f) => f.name));
    let n = 1;
    while (names.has(`Foglio ${n}`)) n++;
    const id = newId();
    const sheet = newId();
    await session.save(id, `Foglio ${n}`, { id, sheetOrder: [sheet], sheets: { [sheet]: { id: sheet, name: 'Foglio1', rowCount: 500, columnCount: 26 } } });
    onOpen(session.files.find((f) => f.id === id)!);
  });
  const importFile = async () => {
    const f = await pickFile(XLSX);
    if (f) await run('Importazione…', async () => {
      const { importXlsx } = await import('./xlsx.ts');
      const data = await importXlsx(f).catch(() => { throw new Error('Non riesco a leggere questo file. Serve un .xlsx senza password.'); });
      await session.save(data.id!, f.name.replace(/\.xlsx$/i, ''), data);
    });
  };

  return (
    <main className="page">
      <header className="mb-6 flex items-center">
        <h1 className="flex-1 font-display text-4xl font-semibold tracking-tight">Registro</h1>
        <button className="btn-icon" aria-label="Impostazioni" onClick={() => setPanel({ kind: 'settings' })}><Icon name="gear" /></button>
        <button className="btn-icon" aria-label="Blocca" onClick={onLock}><Icon name="lock" /></button>
      </header>
      <div className="mb-6 grid grid-cols-2 gap-3">
        <button className="btn-main" disabled={!!busy} onClick={create}><Icon name="plus" />Nuovo</button>
        <button className="btn-soft" disabled={!!busy} onClick={importFile}><Icon name="up" />Importa Excel</button>
      </div>
      <p aria-live="polite" className={error ? 'mb-4 text-danger' : 'mb-4 text-muted empty:hidden'}>{error ?? busy}</p>
      {files.length === 0 && !busy && <p className="enter mt-16 text-center text-muted">Nessun foglio. Creane uno o importa un file Excel.</p>}
      <ul className="divide-y divide-rule border-y border-rule empty:border-0">
        {files.map((f) => (
          <li key={f.id} className="enter flex items-center">
            <button className="row min-w-0 flex-1 py-3" onClick={() => onOpen(f)}>
              <span className="text-accent"><Icon name="sheet" /></span>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{f.name}</span>
                <span className="block text-sm text-muted">{new Date(f.updated).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </span>
            </button>
            <button className="btn-icon" aria-label={`Azioni per ${f.name}`} onClick={() => setPanel({ kind: 'file', file: f })}><Icon name="more" /></button>
          </li>
        ))}
      </ul>

      {panel?.kind === 'file' && <Dialog key="file" title={panel.file.name} onClose={close}>
        <Action icon="pen" label="Rinomina" onClick={() => setPanel({ kind: 'rename', file: panel.file })} />
        <Action icon="copy" label="Duplica" onClick={() => { close(); void run('Copia…', async () => session.save(newId(), `${panel.file.name} (copia)`, await session.read(panel.file.id))); }} />
        <Action icon="trash" danger label="Elimina" onClick={() => setPanel({ kind: 'delete', file: panel.file })} />
      </Dialog>}
      {panel?.kind === 'rename' && <Dialog key="rename" title="Rinomina" onClose={close}>
        <form onSubmit={(e) => {
          e.preventDefault();
          const name = String(new FormData(e.currentTarget).get('name')).trim();
          close();
          if (name) void run('Salvataggio…', () => session.rename(panel.file.id, name));
        }}>
          <div className="cell"><input name="name" aria-label="Nome" defaultValue={panel.file.name} maxLength={80} autoComplete="off" className="h-13 w-full bg-transparent px-4 text-lg" /></div>
          <button className="btn-main mt-5 w-full">Rinomina</button>
        </form>
      </Dialog>}
      {panel?.kind === 'delete' && <Dialog key="delete" title={`Eliminare “${panel.file.name}”?`} onClose={close}>
        <p className="mb-5 text-muted">Non potrai recuperarlo da questo telefono.</p>
        <div className="grid grid-cols-2 gap-3">
          <button className="btn-soft" onClick={close}>Annulla</button>
          <button className="btn bg-danger text-paper" onClick={() => { close(); void run('Eliminazione…', () => session.remove(panel.file.id)); }}>Elimina</button>
        </div>
      </Dialog>}
      {panel?.kind === 'settings' && <Dialog key="settings" title="Impostazioni" onClose={close}>
        <label className="mb-4 flex min-h-14 items-center gap-3 px-3">
          <Icon name="lock" /><span className="flex-1 font-semibold">Blocco automatico</span>
          <select defaultValue={session.settings.lockAfter} className="h-12 rounded-control border border-rule bg-paper px-3"
            onChange={(e) => void run('Salvataggio…', () => session.updateSettings({ lockAfter: +e.target.value }))}>
            <option value={0}>Appena esco</option><option value={60}>Dopo 1 minuto</option><option value={300}>Dopo 5 minuti</option><option value={900}>Dopo 15 minuti</option>
          </select>
        </label>
        <Action icon="shield" label="Cambia password e parola d’emergenza" onClick={() => setPanel({ kind: 'secrets' })} />
        <Action icon="down" label="Copia di sicurezza" note="Un file cifrato da conservare altrove" onClick={() => setPanel({ kind: 'backup' })} />
      </Dialog>}
      {panel?.kind === 'backup' && <Dialog key="backup" title="Copia di sicurezza" onClose={close}>
        <p className="mb-3 text-muted">Se perdi il telefono è l’unico modo per riavere i fogli. Si apre solo con la password attuale.</p>
        <p className="mb-5 font-semibold">La parola d’emergenza non può distruggere le copie salvate fuori da quest’app.</p>
        <button className="btn-main w-full" onClick={() => { close(); void run('Preparazione…', async () => deliver(await session.backup(), `registro-${new Date().toISOString().slice(0, 10)}.registro`)); }}>Crea la copia</button>
      </Dialog>}
      {panel?.kind === 'secrets' && <ChangeSecrets key="secrets" session={session} onClose={close} />}
    </main>
  );
}

function ChangeSecrets({ session, onClose }: { session: Session; onClose: () => void }) {
  const s = useSecrets();
  const [current, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!s.passwordOk || !s.wordOk) return;
    setBusy(true);
    setError(null);
    try {
      const r = await session.verify(current, kdf);
      if (r === 'gone') return location.reload();
      if (r === 'wrong') setError('Password attuale errata.');
      else { await session.changeSecrets(s.password, s.word, kdf); return onClose(); }
    } catch (err) { setError(message(err)); }
    setBusy(false);
  };
  return (
    <Dialog title="Cambia password e parola" onClose={onClose}>
      <form onSubmit={submit}>
        <SecretField label="Password attuale" value={current} onChange={setCurrent} error={error} />
        <PasswordFields s={s} />
        <WordFields s={s} />
        <p className="mb-4 text-sm text-muted">Le copie di sicurezza già create restano legate alla vecchia password.</p>
        <button className="btn-main w-full" disabled={busy || !current || !s.passwordOk || !s.wordOk}>{busy ? 'Ricifratura…' : 'Cambia'}</button>
      </form>
    </Dialog>
  );
}

function Sheet({ session, file, flush, onBack }: {
  session: Session; file: FileMeta; flush: React.RefObject<(() => Promise<void>) | null>; onBack: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const [status, setStatus] = useState<'open' | 'saved' | 'dirty' | 'error'>('open');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    let dirty = false;
    let timer = 0;
    const save = async (commit: boolean) => {
      clearTimeout(timer);
      const ed = editor.current;
      if (!ed) return;
      if (commit && ed.workbook.isCellEditing()) dirty = true;
      if (!dirty) return;
      const snap = await ed.snapshot(commit);
      clearTimeout(timer);
      dirty = false;
      try {
        await session.save(file.id, file.name, snap);
        setStatus(dirty ? 'dirty' : 'saved');
      } catch (e) { dirty = true; setStatus('error'); throw e; }
    };
    const later = () => {
      if (dead) return;
      dirty = true;
      setStatus('dirty');
      clearTimeout(timer);
      // senza commit: non si strappa la cella di mano a chi sta scrivendo
      timer = window.setTimeout(() => save(false).catch(() => {}), 800);
    };
    (async () => {
      const [{ openEditor }, data] = await Promise.all([import('./editor.ts'), session.read(file.id)]);
      if (dead || !host.current) return;
      editor.current = openEditor(host.current, { ...(data as object), id: file.id }, later);
      flush.current = () => save(true);
      setStatus('saved');
    })().catch((e) => { setError(message(e)); });
    return () => { dead = true; clearTimeout(timer); flush.current = null; editor.current?.dispose(); editor.current = null; };
  }, [session, file, flush]);

  const back = async () => {
    try { await flush.current?.(); onBack(); }
    catch { setError('Salvataggio non riuscito. Controlla lo spazio libero sul telefono.'); }
  };
  const exportFile = async () => {
    setError(null);
    try {
      await flush.current?.();
      const { exportXlsx } = await import('./xlsx.ts');
      await deliver(await exportXlsx(editor.current!.workbook), `${file.name}.xlsx`);
    } catch (e) { setError(message(e)); }
  };
  const [confirming, setConfirming] = useState(false);

  return (
    <main className="flex h-dvh flex-col pt-[env(safe-area-inset-top)]">
      <header className="flex items-center border-b border-rule bg-paper px-1">
        <button className="btn-icon" aria-label="Torna ai fogli" onClick={back}><Icon name="back" /></button>
        <h1 className="min-w-0 flex-1 truncate font-display text-lg font-semibold">{file.name}</h1>
        <span aria-live="polite" className={`px-2 text-sm ${status === 'error' ? 'text-danger' : 'text-muted'}`}>
          {{ open: 'Apertura…', saved: 'Salvato', dirty: 'Salvataggio…', error: 'Non salvato' }[status]}</span>
        <button className="btn-icon" aria-label="Esporta in Excel" disabled={status === 'open'} onClick={() => setConfirming(true)}><Icon name="down" /></button>
      </header>
      {error && <p role="alert" className="px-5 py-3 text-danger">{error}</p>}
      <div ref={host} className="min-h-0 flex-1 pb-[env(safe-area-inset-bottom)]" />
      {confirming && <Dialog title="Esporta in Excel" onClose={() => setConfirming(false)}>
        <p className="mb-5 text-muted">Il file .xlsx <strong className="text-ink">non è cifrato</strong>: chiunque lo riceva può leggerlo, e la parola d’emergenza non lo cancella.</p>
        <button className="btn-main w-full" onClick={() => { setConfirming(false); void exportFile(); }}>Esporta comunque</button>
      </Dialog>}
    </main>
  );
}
