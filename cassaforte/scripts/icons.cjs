// Rigenera le icone in public/ (richiede Playwright): node scripts/icons.cjs
const { chromium } = require('playwright');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%">
<rect width="512" height="512" fill="#1b5743"/>
<g fill="none" stroke="#f1f4ee" stroke-opacity=".38" stroke-width="10"><path d="M128 213h256M128 299h256M213 128v256M299 128v256"/><rect x="128" y="128" width="256" height="256" rx="22"/></g>
<rect x="213" y="213" width="86" height="86" fill="#e9b949"/></svg>`;
(async () => {
  const b = await chromium.launch();
  for (const s of [180, 192, 512]) {
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<body style="margin:0;height:100vh">${svg}</body>`);
    await p.screenshot({ path: `public/icon-${s}.png` });
  }
  await b.close();
})();
