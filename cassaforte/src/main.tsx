import './isolate.ts';
import './style.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

if (window.top !== window.self) throw new Error('Non utilizzabile dentro un’altra pagina');
createRoot(document.getElementById('root')!).render(<App />);
if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js');
