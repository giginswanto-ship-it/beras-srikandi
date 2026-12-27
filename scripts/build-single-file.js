const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
let css = fs.readFileSync(path.join(root, 'public', 'styles.css'), 'utf8');
let js = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');

// 1. Enhance high-contrast mobile-first readability & thumb-friendly touch targets (min 48px)
css += `
/* ==================== HIGH-CONTRAST & THUMB-FRIENDLY HP ENHANCEMENTS ==================== */
body {
  font-size: 17px;
  color: #0f172a;
}
.btn {
  min-height: 48px;
}
.input, .select, .textarea {
  min-height: 48px;
  font-size: 17.5px;
  border-color: #94a3b8;
  color: #0f172a;
}
.field-label {
  color: #1e293b;
  font-size: 15px;
}
.bnav-btn {
  min-height: 58px;
  font-size: 12.5px;
}
`;

// 2. Convert app.js into pure standalone localStorage mode (no network /api calls, zero 404s)
js = js.replace(
  /let forceOfflineMode = false;/,
  `let forceOfflineMode = true;`
);

js = js.replace(
  /function setConnectionStatus\(online\) \{[\s\S]*?\n\}/,
  `function setConnectionStatus() {
  isServerOnline = false;
  const pill = document.getElementById('connectionPill');
  const txt = document.getElementById('connectionText');
  if (pill) pill.classList.remove('offline');
  if (txt) txt.textContent = 'HP';
}`
);

// 3. Inline CSS & JS cleanly into single standalone HTML
html = html.replace(
  /<link rel="stylesheet" href="styles\.css\?v=\d+" \/>/,
  `<style>\n${css}\n  </style>`
);

html = html.replace(
  /<span id="connectionText">[^<]*<\/span>/,
  `<span id="connectionText">HP</span>`
);

html = html.replace(
  /<script src="app\.js\?v=\d+"><\/script>/,
  `<script>\n${js}\n  </script>`
);

const outPath = path.join(root, 'DUTA-BERAS-SRIKANDI.html');
const pagesIndexPath = path.join(root, 'index.html');
fs.writeFileSync(outPath, html, 'utf8');
fs.writeFileSync(pagesIndexPath, html, 'utf8');

// Verify extracted inline script syntax
new vm.Script(js);
console.log('BUILT & SYNTAX-VERIFIED:', outPath, '&', pagesIndexPath, 'Size:', Math.round(html.length / 1024), 'KB');
