# Registro

Fogli di calcolo cifrati, sul telefono, senza server. Si apre con una password; una parola d'emergenza scritta nello stesso campo distrugge tutto.

## Comandi

```sh
npm install
npm run dev        # sviluppo
npm run build      # pubblica la cartella dist/ (serve HTTPS)
npm test           # crittografia e formule italiane
npm run test:e2e   # telefono emulato, richiede Playwright e una build
```

Su Vercel: *Root Directory* = `cassaforte`. `vercel.json` contiene già le intestazioni di sicurezza.

## Come protegge i dati

- **Password → Argon2id** (64 MiB, 3 passaggi) → apre una "serratura" che contiene la chiave casuale dei dati.
- **Dati**: AES-256-GCM. Sono cifrati anche nomi dei fogli, date e impostazioni; la dimensione è arrotondata a blocchi di 64 KB.
- **Parola d'emergenza**: ha una seconda serratura, identica alla prima e in ordine casuale. Dalla memoria del telefono non si capisce quale sia.
- **Distruzione** (`destroy` in `src/store.ts`): elimina le serrature, sovrascrive con byte casuali, cancella il database. Se viene interrotta, si completa alla riapertura.
- **Nessuna uscita**: la Content-Security-Policy vieta alla pagina ogni connessione (`connect-src 'none'`).
- **Isolamento** (`src/isolate.ts`): la libreria dei fogli non può scrivere nella memoria del browser.
- **Blocco**: ricarica la pagina, così chiave e contenuti lasciano la memoria.

## Limiti da conoscere

- La distruzione non raggiunge copie di sicurezza ed esportazioni `.xlsx` salvate altrove, né copie della memoria del telefono fatte prima.
- La memoria flash può trattenere per un po' vecchi blocchi **cifrati**. Senza la password restano illeggibili: per questo conta che sia lunga.
- Un telefono già compromesso (spyware, tastiera che registra) vede ciò che si digita.
- Chi controlla l'hosting può pubblicare una versione alterata dell'app: proteggere quell'account con la verifica in due passaggi.
- Password dimenticata = dati persi.
- Niente grafici, tabelle pivot, macro. Import/export `.xlsx` porta valori, formule, stili, unioni, dimensioni e blocco riquadri; non formattazione condizionale, convalide, immagini e grafici.

Motore dei fogli: [Univer](https://github.com/dream-num/univer) (Apache 2.0).
