import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

const PATHS = {
  back: 'M15 5l-7 7 7 7', more: 'M12 6v.01M12 12v.01M12 18v.01', plus: 'M12 5v14M5 12h14',
  lock: 'M7 11V8a5 5 0 0110 0v3M5 11h14v9H5z', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  up: 'M12 16V4M7 9l5-5 5 5M4 20h16', down: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  sheet: 'M4 4h16v16H4zM4 10h16M4 15h16M10 4v16', pen: 'M4 20l1-5L16 4l4 4L9 19z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', shield: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z',
};
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" aria-hidden
      strokeWidth={name === 'more' ? 3 : 1.75} strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name]} /></svg>
  );
}

export function SecretField(p: { label: string; value: string; onChange: (v: string) => void; error?: string | null; autoFocus?: boolean; hint?: string }) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-2 block font-semibold">{p.label}</label>
      <div className="cell flex">
        <input id={id} type={show ? 'text' : 'password'} value={p.value} autoFocus={p.autoFocus}
          onChange={(e) => p.onChange(e.target.value)} aria-describedby={`${id}-d`} aria-invalid={!!p.error}
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
          className="h-13 min-w-0 flex-1 bg-transparent px-4 text-lg" />
        <button type="button" className="btn-icon text-muted" aria-pressed={show}
          aria-label={show ? 'Nascondi' : 'Mostra'} onClick={() => setShow(!show)}><Icon name="eye" /></button>
      </div>
      <p id={`${id}-d`} role={p.error ? 'alert' : undefined} className={`mt-2 mb-4 min-h-5 text-sm ${p.error ? 'text-danger' : 'text-muted'}`}>{p.error || p.hint}</p>
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="px-5 pt-6 pb-[calc(env(safe-area-inset-bottom)+20px)]">
        <h2 className="mb-4 font-display text-2xl font-semibold text-balance">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function Action(p: { icon: keyof typeof PATHS; label: string; note?: string; danger?: boolean; onClick: () => void }) {
  return (
    <button className={`row ${p.danger ? 'text-danger' : ''}`} onClick={p.onClick}>
      <Icon name={p.icon} />
      <span><span className="block font-semibold">{p.label}</span>{p.note && <span className="block text-sm text-muted">{p.note}</span>}</span>
    </button>
  );
}

let picking = false;
export const isPicking = () => picking;
/** Selettore di file: mentre è aperto l'app va in secondo piano, ma non si deve bloccare. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((res) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    const done = (f: File | null) => { picking = false; res(f); };
    i.onchange = () => done(i.files?.[0] ?? null);
    i.oncancel = () => done(null);
    picking = true;
    i.click();
  });
}

export async function deliver(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    picking = true;
    try { return await navigator.share({ files: [file] }); }
    catch (e) { if ((e as Error).name === 'AbortError') return; }
    finally { picking = false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
