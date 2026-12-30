// =============================================================================
// DUTA BERAS SRIKANDI — Aplikasi Dinamis Kasir, Kas Harian & Rekapitulasi Laba
// =============================================================================

const STORAGE_KEY = 'duta_beras_srikandi_v2';
const AUTH_SESSION_KEY = 'duta_beras_auth_v1';
const AUTH_USERS_KEY = 'duta_beras_users_v1';
const DEFAULT_KG_PER_BAG = 25;
const DEFAULT_LITERS_PER_KG = 1.25; // 1 liter beras ≈ 0,8 kg => 1 kg = 1,25 liter
const DEFAULT_ICIH_SPREAD = 5000; // Spread Duta Beras Srikandi per karung di Warung Icih/Empud

// Pure-JS SHA-256 (bekerja offline di file:// maupun http:// tanpa WebCrypto)
function sha256Hex(ascii) {
  function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }
  const utf8 = unescape(encodeURIComponent(String(ascii)));
  const maxWord = Math.pow(2, 32);
  let result = '';
  const words = [];
  const asciiBitLength = utf8.length * 8;
  const hash = [];
  const k = [];
  let primeCounter = 0;
  const isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
    }
  }
  const padded = utf8 + '\x80';
  let p = padded;
  while (p.length % 64 - 56) p += '\x00';
  for (let i = 0; i < p.length; i++) {
    const j = p.charCodeAt(i);
    words[i >> 2] |= j << ((3 - i) % 4) * 8;
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;
  for (let j = 0; j < words.length;) {
    const w = words.slice(j, j += 16);
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15], w2 = w[i - 2];
      const a = hash[0], e = hash[4];
      const temp1 = hash[7]
        + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
        + ((e & hash[5]) ^ ((~e) & hash[6]))
        + k[i]
        + (w[i] = (i < 16) ? w[i] : (
          w[i - 16]
          + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
          + w[i - 7]
          + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
        ) | 0);
      const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
        + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
      hash.pop();
    }
    for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
  }
  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += ((b < 16) ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

function hashLocalPassword(username, password) {
  const normUser = String(username || '').trim().toLowerCase();
  return sha256Hex(`DBS_AUTH_V1:${normUser}:${String(password || '')}`);
}

function getDefaultLocalUsers() {
  return [
    {
      id: 'u_owner',
      username: 'Tika',
      role: 'owner',
      label: 'Owner Toko',
      passwordHash: hashLocalPassword('Tika', '220717')
    },
    {
      id: 'u_kasir',
      username: 'encum',
      role: 'kasir',
      label: 'Kasir',
      passwordHash: hashLocalPassword('encum', '123123')
    }
  ];
}

function loadLocalUsers() {
  try {
    const raw = localStorage.getItem(AUTH_USERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {}
  const defs = getDefaultLocalUsers();
  saveLocalUsers(defs);
  return defs;
}

function saveLocalUsers(users) {
  try {
    localStorage.setItem(AUTH_USERS_KEY, JSON.stringify(users));
  } catch (e) {}
}

function loadSavedAuthSession() {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.user ? parsed : null;
  } catch (e) {
    return null;
  }
}

function saveAuthSession(session) {
  try {
    if (!session) localStorage.removeItem(AUTH_SESSION_KEY);
    else localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
  } catch (e) {}
}

const EXPENSE_CATEGORIES = [
  { id: 'operasional', label: 'Operasional Toko', affectsProfit: true, icon: '🏪', desc: 'Plastik, listrik, air, sewa' },
  { id: 'transport', label: 'Transport & Kuli', affectsProfit: true, icon: '🚚', desc: 'Bensin, ongkir, bongkar muat' },
  { id: 'gaji', label: 'Gaji & Makan', affectsProfit: true, icon: '👷', desc: 'Upah harian, makan karyawan' },
  { id: 'lainnya', label: 'Biaya Lainnya', affectsProfit: true, icon: '🧾', desc: 'Biaya rutin toko lainnya' },
  { id: 'belanja_stok', label: 'Belanja Stok Tunai', affectsProfit: false, icon: '📦', desc: 'Beli beras pakai uang laci' },
  { id: 'setor_owner', label: 'Setor / Prive Owner', affectsProfit: false, icon: '💼', desc: 'Tarik/setor kas ke pemilik' }
];

const DEFAULT_STATE = {
  version: 4,
  storeName: 'DUTA BERAS SRIKANDI',
  riceTypes: [
    { id: 'r1', name: 'Pandan Wangi', kgPerBag: 25, litersPerKg: 1.25, litersPerBag: 31.25, costPerBag: 360000, sellPerBag: 390000, stockBags: 3, stockBagsIcih: 0 },
    { id: 'r2', name: 'Setra Ramos / IR64', kgPerBag: 25, litersPerKg: 1.25, litersPerBag: 31.25, costPerBag: 315000, sellPerBag: 340000, stockBags: 5, stockBagsIcih: 0 },
    { id: 'r3', name: 'Rojo Lele', kgPerBag: 25, litersPerKg: 1.25, litersPerBag: 31.25, costPerBag: 335000, sellPerBag: 365000, stockBags: 2, stockBagsIcih: 0 },
    { id: 'r4', name: 'Beras Pulen Super', kgPerBag: 25, litersPerKg: 1.25, litersPerBag: 31.25, costPerBag: 325000, sellPerBag: 350000, stockBags: 4, stockBagsIcih: 0 }
  ],
  retailTiers: [
    { id: 't1', name: 'Eceran Rp 12.000', pricePerLiter: 12000, avgCostPerLiter: 10080, stockLiters: 31.25, mixNotes: 'Siap diisi / mix karung' },
    { id: 't2', name: 'Eceran Rp 12.500', pricePerLiter: 12500, avgCostPerLiter: 10560, stockLiters: 31.25, mixNotes: 'Siap diisi / mix karung' },
    { id: 't3', name: 'Eceran Rp 13.000', pricePerLiter: 13000, avgCostPerLiter: 10880, stockLiters: 31.25, mixNotes: 'Siap diisi / mix karung' },
    { id: 't4', name: 'Eceran Rp 13.500', pricePerLiter: 13500, avgCostPerLiter: 11120, stockLiters: 31.25, mixNotes: 'Siap diisi / mix karung' },
    { id: 't5', name: 'Eceran Rp 14.000', pricePerLiter: 14000, avgCostPerLiter: 11520, stockLiters: 0, mixNotes: 'Siap diisi / mix karung' },
    { id: 't6', name: 'Eceran Rp 15.000', pricePerLiter: 15000, avgCostPerLiter: 12500, stockLiters: 0, mixNotes: 'Siap diisi / mix karung' },
    { id: 't7', name: 'Eceran Rp 22.000', pricePerLiter: 22000, avgCostPerLiter: 18500, stockLiters: 0, mixNotes: 'Beras Khusus / Ketan / Merah' }
  ],
  sales: [],
  purchases: [],
  bagOpens: [],
  icihTransfers: [],
  icihPayments: [],
  cashOuts: [],
  stockCashRequests: [],
  dailyCashOpenings: {},
  dailyStockSnapshots: {}
};

// App Runtime State
let state = JSON.parse(JSON.stringify(DEFAULT_STATE));
let isServerOnline = false;
let forceOfflineMode = false;
let authToken = null;
let currentUser = null;
let managedUsers = [];
let currentTab = 'kasir';

function isOwnerUser() {
  return Boolean(currentUser && currentUser.role === 'owner');
}
let saleMode = 'liter';
let selectedRetailTierId = 't1';
let paymentMethod = 'tunai';
let cart = [];
let selectedExpenseCat = 'operasional';
let editExpenseCat = 'operasional';
let buyPaymentSource = 'owner_bank'; // 'owner_bank' | 'cash_drawer'
let icihPaymentMethod = 'tunai'; // 'tunai' | 'transfer'
let activeDate = getLocalDateStr();
let kasDate = activeDate;
let reportMode = 'daily'; // 'daily' | 'range' | '7days' | 'month' | 'all'
let reportDate = activeDate;
let reportStartDate = activeDate;
let reportEndDate = activeDate;
let lastSystemToday = activeDate;
let historySubTab = 'sales'; // 'sales' | 'cashouts' | 'bagopens' | 'purchases'
let lastReceiptText = '';
let lastReceiptTx = null;
let thermalSize = (function () {
  try { return localStorage.getItem('duta_beras_thermal_size') || '58mm'; } catch (e) { return '58mm'; }
})();
let manualAutoPrint = (function () {
  try { return localStorage.getItem('duta_beras_auto_print') === 'true'; } catch (e) { return false; }
})();
const COIN_SOUND_STORAGE_KEY = 'duta_beras_coin_sound_enabled';
const COIN_SOUND_PRESET_KEY = 'duta_beras_coin_sound_preset';
const COIN_BG_MONITOR_KEY = 'duta_beras_coin_bg_monitor';
let coinSoundEnabled = (function () {
  try { return localStorage.getItem(COIN_SOUND_STORAGE_KEY) !== 'false'; } catch (e) { return true; }
})();
let coinBgMonitorEnabled = (function () {
  try { return localStorage.getItem(COIN_BG_MONITOR_KEY) !== 'false'; } catch (e) { return true; }
})();
let selectedCoinSoundId = (function () {
  try {
    const saved = localStorage.getItem(COIN_SOUND_PRESET_KEY);
    if (saved === 'coin_cascade' || saved === 'coin_cashbox' || saved === 'coin_spin') return saved;
  } catch (e) {}
  return 'coin_cascade';
})();
let serverThermalPrinter = null;
let serverPrintersList = [];
let btPrinterDevice = null;
let btPrinterChar = null;
let toastTimer = null;

const THERMAL_PROFILES = {
  '58mm': { id: '58mm', label: '58 mm', cols: 32, pageWidth: '58mm', printWidth: '48mm', printFont: '10.5px', previewFont: '11px', previewW: '255px' },
  '80mm': { id: '80mm', label: '80 mm', cols: 42, pageWidth: '80mm', printWidth: '72mm', printFont: '12px', previewFont: '11.5px', previewW: '335px' },
  '110mm': { id: '110mm', label: '110 mm', cols: 56, pageWidth: '110mm', printWidth: '100mm', printFont: '12.5px', previewFont: '10.5px', previewW: '415px' }
};

// =============================================================================
// HELPERS
// =============================================================================
function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function getLocalDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getLocalTimeStr(d = new Date()) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function parseDateLocal(dateStr) {
  const [y, m, d] = (dateStr || getLocalDateStr()).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function formatDateId(dateStr, includeYear = true) {
  const d = parseDateLocal(dateStr);
  const opts = { weekday: 'short', day: 'numeric', month: 'short' };
  if (includeYear) opts.year = 'numeric';
  return d.toLocaleDateString('id-ID', opts);
}

function formatRp(num) {
  const n = Math.round(Number(num) || 0);
  const sign = n < 0 ? '-' : '';
  return sign + 'Rp ' + Math.abs(n).toLocaleString('id-ID');
}

function formatNum(num) {
  const n = round2(num);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getKgPerBag(rice) {
  return (rice && Number(rice.kgPerBag) > 0) ? round2(Number(rice.kgPerBag)) : DEFAULT_KG_PER_BAG;
}

function getLitersPerKg() {
  // Kalibrasi tetap: 1 Kg = 1,25 Liter
  return DEFAULT_LITERS_PER_KG;
}

function getLitersPerBag(rice) {
  // Selalu mengikuti kalibrasi 1 Kg = 1,25 Liter
  return round2(getKgPerBag(rice) * DEFAULT_LITERS_PER_KG);
}

function getCostPerLiter(rice) {
  const liters = getLitersPerBag(rice);
  if (!rice || !liters) return 0;
  return rice.costPerBag / liters;
}

function getCostPerKg(rice) {
  const kg = getKgPerBag(rice);
  if (!rice || !kg) return 0;
  return rice.costPerBag / kg;
}

function getRiceSellPerLiterAuto(rice) {
  const liters = getLitersPerBag(rice);
  if (!rice || !liters || !(Number(rice.sellPerBag) > 0)) return 0;
  return Math.round(Number(rice.sellPerBag) / liters);
}

function getRiceSellPerKgAuto(rice) {
  const kg = getKgPerBag(rice);
  if (!rice || !kg || !(Number(rice.sellPerBag) > 0)) return 0;
  return Math.round(Number(rice.sellPerBag) / kg);
}

function getTierPricePerKg(tier) {
  return Math.round((Number(tier?.pricePerLiter) || 0) * DEFAULT_LITERS_PER_KG);
}

function getTierCostPerKg(tier) {
  return Math.round((Number(tier?.avgCostPerLiter) || 0) * DEFAULT_LITERS_PER_KG);
}

function getTierStockKg(tier) {
  return round2((Number(tier?.stockLiters) || 0) / DEFAULT_LITERS_PER_KG);
}

function litersToKg(liters) {
  return round2((Number(liters) || 0) / DEFAULT_LITERS_PER_KG);
}

function kgToLiters(kg) {
  return round2((Number(kg) || 0) * DEFAULT_LITERS_PER_KG);
}

function getCategoryMeta(id) {
  return EXPENSE_CATEGORIES.find(c => c.id === id) || EXPENSE_CATEGORIES[0];
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

// =============================================================================
// AUDIO ENGINE: 3 REKAMAN ASLI UANG LOGAM JATUH BERGERINCING KERAS (KHUSUS OWNER)
// Sumber Wikimedia Commons:
// - coin_cascade : Coins dropped on wooden floor.ogg (Public Domain)
// - coin_cashbox : Coins dropped in metallic moneybox 0.ogg (Public Domain)
// - coin_spin    : Dropmetalthing.ogg (CC BY-SA 3.0)
// =============================================================================
const COIN_SOUND_PRESETS = [
  {
    id: 'coin_cascade',
    icon: '🪙',
    name: '1. Koin Jatuh Bergerincing',
    desc: 'Segenggam uang logam jatuh & bergerincing alami di meja/lantai (2,9 dtk)',
    gain: 2.6,
    shelfGain: 4.5,
    b64: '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'
  },
  {
    id: 'coin_cashbox',
    icon: '💰',
    name: '2. Hujan Koin Masuk Laci Logam',
    desc: 'Banyak uang logam berderai keras masuk kotak besi kasir (3,0 dtk)',
    gain: 2.5,
    shelfGain: 4.0,
    b64: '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JorbvEqd+5Uyxo9aW1s52jfF54HfZd0hZa8MF8onXf5kjXIJn37diOyiCnEfCGZ9y2vy6C41AcZdrOH5RA8veinmrHYaqTFzkM5XZltOOtTRj6SklcvklSipP/////////////////////////////////////lJjb2AGApGMImCkaCkpYUwUW02MiBp0RHjIxwkCyhyOCIjCxky4cEiQ0oSDFo71qOajTcZA1VxGWEwxbNXXLJGMigJQYIkHIgUbNKZNGHHB50D0BgYGDQBhgzEzBmTBlSwACwcxqcEmzNACzDM0nEzDRgkLUTwM4FhCS44BXemygKBAVPUvakW9f/7wGTkgAoZhM3+ayAAAAANIMAAACy+I1P5vRAIAAA0gwAAAIcbLxo6M9avIH7QEpIpHMPW+hggLWrVlLNWmclLbo0UFPAs9G3hkLMmkRV6Ew1kca+ucMHv3Ow0vR+xIIzNPuKLknnWUzhl/YZicjd1vWwqVuk0R0YuWzCAblrtZ2/SjywiSC95Zxsip3fgJuMuV0155JQ3iwbEtuUySPtzcSBmgy+JL8gZh7zMQcpxGIT7PHkg9li3IOi0GwC/1G+ztR1/4Al0WgiKSVnD2SeLQxa+MUUaltuklb7rnprf///////////////nu3lr///////////////qZUWeP///nlYasyM0EgAAHgUyUzaTAgZgmA2g2WwQiaohgkmagYgBiAJMIWMUT5BIJatXEJbixJoj8PKqivNIgIQmA7DPGnMnvOVIYrqJOlNRiES3KMM4YZGIbdt+4Hg6Ez8NSKF35BlTy+1Px6el9vdml1qtS1Lcipb1mtItP9yNyiYt3L1qliFnLO5lclXx6fv0sZpZy9jO/nnrVPrGzupSTE5Zpfq3sqPOlzxsWbmdPEa9ql7av3r3LNitnq52mtbp5Tzvat2vyKUnKncua/W89y/DDW9593+GFTm7ttugx21lFCZ/EwfNX4w3r/qhAJTQgAACQUlqHYVnD5NJEVTjB4gQkVUASnC5bEMgzdPNItAamkISL+L9NDWFdZSoxgJiuEwYRiLvNaV+sZmSkXsYawFjjuxJhrOh5oVNAahnBQGhaOinmGZo3U5WJUicFmhxsdJXFx8tPWlpASquqgEA+o4tJF1inXYxeD5HShVjVUMpxOJspJkggXRoSY4q9sVEyM0X59EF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'
  },
  {
    id: 'coin_spin',
    icon: '🔔',
    name: '3. Dentang Koin Jatuh & Berputar',
    desc: 'Dentang logam tajam memantul lalu berputar cepat nyaring (0,8 dtk)',
    gain: 2.7,
    shelfGain: 5.0,
    b64: '//vgRAAAAlEATW0AAAhTAAntoAABYOolH7m3gAP1waW/NUAABJSllt1t0kx9QIAgCYfPxOCBwEAQBMHwfB8PggCAIAgCZ8uD4PggCBzWD4Pg+CAIOlwfB8H3//y4Pv/1g+HwQBB3/6w//l+UBAyCUm29bdttrzOh4eGAAAAAAe8PDwwAAAAADz//AAAAAADx/9DAAAAAAPf/4AAAAGf+Y8MAAAz//w8MAHf/+Hh4YAAAAAB4eHh6QAd+Aef/4Gf/h4A028TcYzd9aTYSCAIBtYGnsDx5McPF2RKABxPDohFgg/b5WIBCokdCMFAAylyRw4iHA4h/BgngLAZAjT0XLAv1QaI8jqPRcqEuidEzQarVbIXkvBLEyryiJm8JkLmMQ/0Q10ezI9X1XMVFskytNOa8RgUt10oFJHo/VyuiXgPoq2qoK25PTjrHcnKNGhpJTst3sZwfK5WuJxqQ4FAws4zz9Fj3BjMcR5GYawYVb0pTeGpf21h1rzjIukYvJE6y9w3kLMSuYW4cOsFsfQvilq28GJJWHvL9nZWZOEsgx38OjBEh1zezzwM///////////1ZsTYt//////////+6aHdHkVn3/ase5EbNDSq0dRURX/9ls2kgcJSwasRoVugsK/4QRRkFQIBAIIAMNGg7CBJeYcKsxe4foQwDbCwDAAmRBQDmopQWABQMJ9IqFrYEQ5AhnhnC+J5GdGVIwZoWQNsdgypBxZw6CDDLzYh5RHsmR1FkYJfI0g5YNSLFg4UHPkWRJwqE8QQ0Ny0Tx8pkeXzAj0i2ZkmmWScQJUc8ky6TZQLqzcooOXTBEm2IOQ88cIogV0Ei65oVBzz5VLKiuX0mL5wvqUcMDpxJNIzMiP759Erk+kaGSai6tA+m9zRlVFw2Khkclw4itTpmhIGyBUTQbQUeZLQq///+yVv///zQ0B+9EH275rqqpmiEt0bWtysoGFeMIdnH0q0lYggMiAiHBzMizBhAQAEhQCSiy5LgSBFpC1gACB15gDQAn2CiytUIcFXCkhgjZGkgAosNFtDRBYeBSQ4uSSOGW/aS8z7wGNHtdLpm2O0q076wjwX7EZlUFv/LGpJCPIXoePUkm5ubvS7Omw5DDN5e1uRl41pBAl+nwtcrRPmt26GN32SKrprgoNRYMAMoJcqse7OWVNM7ltz6li1KKTOvbBoJlkpdoS2hNMcTB/F4MUpdX7VSn5nzKrNw/nK5fXrfy3oHDlvFBJKX/XcEAKrGQQjQmHDTiLolsMTNi1ymxyx/d/H90kP5YXKTDDduxzDPPOkpOW/+np7dP3nf///////////////////v/////////n///f///87f9dxdNSk0g8hFGZkBQEAoZtWI4lA6swx1dQFBmRBm//vgRKcACX2KXP5rKAEp7yufzWUQJ04pb/msAEURxS2/NaBINSlqAEhMqBNQBNWhQOSyCggBDVNxK8uwkpH1/tfAIYteiyzhpTmMQfZxQEuGiGamhfbe5vUr051yPIzFgCioQWYYajMIhthliVWpRHlh3/ijZ0eGaBgDY5XAUPwTAcmywiFJyHGTumsejZOqolZar0luxakv2M7crh++pBDNPsMLL6IiAYhpKsclcxtnKeZ0aFrsNYSicv0ljv8RiRwa+udvl0Mrampo7SgjlQDEMaz/u3D0zUu56sS/vK34dwioOAVxVYJBbrs7h5+EH2lKWFmEfOZ2MrONyzTf2DJT3GWTUOYwJdi87T9jcN87rkUu25f35frCk5/f/////////mNnL//WV0KnU/8ij+WaiN2JOXh0SfStaAlRzs+1sSWGYXCE4g8JLjAjR4+LGwMfMCMC6MwJJGAwpkIjnOTGiXHiyzQRaogQURTUGVyJoRIU3LGgKZECWmlqEECuVuN5mvEhAzBzmXrr68rvQfFVFm+LhL+hlkKt7I2JwtpbzvQ4r8vrWgJlMNPVJ4XVlCSrHI0/Nuw2KNRqAoRfVWKEOxx4WKShsb9wC1qVvrAuqKWyidjNeHZDbf5rVWcrQC/Kwurs1hEp175U6taxNw7PXJ/UlqzMEXW6snhmHd5wNF4HfmHEeAMyESmtllIcNxmdl2pqRww8EWjMthDWG5QBF4ajVas2zSmY6lUqicVgx2X/jnKKM0jtpIy61zHDX/nz8f5j+dl7v///////8v////7l//9DIv///////9/z9Y/+X7/8FHZFTtWTDRCo5spHjonQgAiEUYQoATQNKmuuCACYg0THjDBTCqzwizDgjOrzAlh0AVDZoShgBwZRNRCL8AVeHQAScEAdahhx4OJqxCAyhATAGOGAJsrLgLwkDTFQLApWIIm4VHXT3lLOVntbbM3JWJQK2qunMCgqqreu+9bjulAr2rFsypdqqz6XXJZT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ZdaAXTfmKsmIBDFEb/DOhagudc8YhuckklXoOgCxb5UXFeRB/LyKa176C8PQh+pflnDf/r////////L/////////////////+1////////bjcbtuNcnUzV1Oy8w8Mrp84nfTkq74cINhUxMIHQMWBU9MKBgaEGQBxmIgZeBgUBMMIDPg0xgLBxIGEIQBmHgYicUXQrCVEcQAAgwiDJ3ZIBEYJamEGKI9y5pUPr4TiYG0BdjXi5EAQRI0eS3Scr0ui2RqCyYHh+FqDrXhNyIwynoNrU1jHSShQPGwEGiPZLLET9DB8tFQU8nTe1BprknFgAaMr5rLwJhoVtyIoXEkEjimrl7ulUvVKzCJRCHWcOiPFp4loGcr3ZIyNp7XFyv5PTN1uVxnpeq/e7qmpbTSqRug8jLNy2lZOtBpj/ISFulAalCuH/gCK0lSvfl9PAtivpY2eX/GHubduz9xCAuMseoHDurObgSghicUHVOzeWY4uI5bbskgP/////////3e/////////////////98////////tywF5rg6qmVmEvbi2SEVS2hrcoQBE6AJw5j1iRlipdgIqiNMchGZUeYMqFyZjwAeIMKCOe9MyMOacNyeEAQFDS7D32SgEkOAFBAEW1gqiCRc0EAtEExGLtnGlE3nDjaHEvg30TEYrjJohcQRgMBbI7zQp1tx7h9XCSUsM6kDjLmaMXyjMQYapiSmNDjXYI4VamQP3DT7NuiLBUnlNe2VQRZ+XuCstcScwCwOe//vgRFKACgGKVn5rIBFX0UpPzWAAFwWRUf3HgAMDMSt/sYAF4vymJFmVFtUvS1rSGUwinl8wzKeh6pcl2NLL2YSlobm24rZyswy9GL+sio3BiVq7jk2SxaYbe73KbzrlUJ7GUhgV+9F7aOqlUAvFDqPSPyVSP1du0kgCMv7I+1s6zzVrPX/bIz25q1T8/685eu3aaAnM7nqaxyy///PD//96//////////////////5////////zPX///////q8yy7uzShMIoJHNQWFQWARcZUygBFjRowp1/R/YS2g0SeWWYkyZNactUZwYClJjTqlA8vNifC+E91H07zOZI8FAKmiwGAlpJBqOIIV7p8A0wBCcjEpkW2HwW+Cgz/oJzOZUoWwsAFENnYCrtfqq7FZO7yVyrC7T0MOXMkogClsPrlZyWDM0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fl9BOflyzPU3/z/lPLEb/LDeNvn///35dvH/+KWLfPAwb/FPtT//RpJJt67J483463Eom3Ku0v82JZrDhwqnklVHkhVypJB5wqcv2qvK1mBoVOVGWPNZZc6YJG0Nuq8ZbIo1Arvpjsoja5Yi12WvyvOIwXbsUblrr3YfFwqCHZfBs40BIRMpLVgy1o24USlr+1bd+5nP2YVMUVuDVh36osbl92UspbWy1NLAL0hycll5/551Ifb5ZiddaXV/grPUayxleHZV+qXUPNNaGzpJFJtPNcC92nPLelVPNOo8MxlHcdcwzxey1Duv5lCnWltz4s1yKOO4lJPXozKvpefv4l8peatHq2/t3v///szDnaHv/jSnvAwkhFk1hIdFhJg0yuUhcKpXlJaj2UIy3rLzCMDNHtoQJKB10DYogqr+6GrLiJiy9X8sDjvlDCtMemarN4FOjFEmPOOyWPNec6zUiiQ7zzVPi9cHuTFvsvC/rIGCRtsK62cUUZgpO1g8PZw7VW21KoXHc5giu3vw//vgRDqACLKD1/5jAIEfUUp8zGAAImGbU7mMAARMtqp3M5AA5kmkRZpJd3CdSrTfn8d7rNZR+dyvhyx2GqlqCqevY5KH3fiMRq9RTcvf+gVgbAj5Ia/wU7DzyVoVPUtX72PFsRe01y9f7griUv3K3eU0W+l4pY0RXExe7/4axmWaTM1W5hg1yxhA9BYvxB2bFPhcqNzQgqzEemJA47/O40/ssdiDv////////////////////////////5////////nezTpkSadiz0aZutZkUtCIhc4c0va5ZhKlKXrYuu4O+SDLeLldpFYBfBQGAv8lE9Z/C1yMtycKJXpfJTkZZkbZm8kWf5vnfn/LdpJxiep5LGW9twdB0QxX0hpK2sqbxx37VPJoff+XWJq6/UwXbbkrht6272mHC0YraqUWJCVB+L2KerTvqX2XRDsj1S0lxzIcmYcm8qtPDcVpYInOzTsN8wR7DMZPEtfupDy23kn2pT8px+R259bMYfSjld2kvIwFt48WzGBApimRayOqwPjKOf/4a57q/Ra5vCMYYS+/8vtNn1TWMOLrgS91wIZWvDrrLEQrcB5HYgXX/////////e/////////////////9c////////i8hl/28Of+rdSky5btsmk7mf8umasFYkEb0ASEU2HGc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fKty6ftV/qym7KGnO/DmdjD//2seeGllbllljjUKiaURhZIZ//vgRAYACQ11U+5jAAEi8Ip9zGQAFLmFV/2GAAqWsWq/sMAAVTT6FCK6JmDhAdZXSVamAylFxKpeSMqSYcdKFE1N4IECrpXJzAbSe4VA0VIoKCNTF3ocm7skaSp24CHiqjzquKAoohYLZoVxlUpb5X7L1rl3GQN2ak9rZl3QXEa0cnJcsROuH5W0tnbfOizleMGOdHFOXhYC2tPNxZYRYkmeejuruUETlpGaoBVKbDclBn1itPyY3FJi9H5HlUdx7K0Fwa0hhzpUrsw7nEo1dpWuqZZ0udMzt343Ak5JF6NcijW2dwFc68EujSo39lNVlsar2Mr9T7Xyuq5N/vrXVw/kYppRAlPL79E/n1KR7XoYcyKCZ2W012BZU/8Spcf///////9f/////////8ty4EDDy/86CoiPW0Pa3VvWOFsNqxypMtO1qVGERIcDoc4VKBEjQ1YQJNDGlAgEJT2jRgxDZhmZHQZLbcloEYBCGWmDjWrF/E+GlqHIarUa44rbs2bErGRBv4sKtVokDO48EJkbF3/uoKP4tJp6GqsKmzWYT80+0uVUQ3gekXu86sTMV0sZdJLOGqOUzruw60lfQKER8bWF2L7tQ5QylyWUx2YrRqthGsYzZfiYlr7y5+5ychzUzHajhP1JqXkNSeJUMnljwUspudo+fHXXkbFGuSCX6qvq+svgejV9HbVKzmXU+8sOVPldu6/t7nYw48TgepTLocflFG5bFG0sLCwU71Ny/3Cy/v2rHKb////////////////////Dn5/rn//9/////////8vxqg0efom3p3pjICCXEnBesvXARvQaDrnYoAOh2BgyA5AIicXdR8zhhhBEIRABdoQnnU0DRbUyTnWjb2mawWbdigZWtLrs7BzVXIPW3gmbWfPXFyZnNfrVhuRlq91c1pKjo26ovaa1p0vKSwIzyeiUSYEz9Zi1lx57ktUzNHnm+lpqtkJXrtrWIKaP2aPI38eWqbKv/brez7V6emZ/JmcnstiFWLu9SJ9PqZaqniVdCIIikynQniCMOoD+pRGkJiKBAnUIhOqqiAPGWTILrXZ4Go8FRagk5qi6xWEsYEoojqTkK/EFErgXobksssLs25eieZcYVLWYN+ln1vrurSVV5p1jq3u5sdo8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AGWVIBl0L+AcLQ9HxWBOXhEIfCURRN+JQ8VGv+OlBKHivwmIhX8JiJh39ZZgTLf9gTLMCf/yzAmWYEyzP/+EyzAmpgurAMBAEAgACAAADV2gNeD8MKkB8lCJeGB+JKC4NCXwkDTfKiwU/KtChX+0KFWnv+Vnl//sXYuz//rsXYuxTEFNRTMuOTkuNVVVVVVVVVVVVVVVVVVVVVVVVVX/+5BE0QAEYjHJfm5gAGzk6R/NvAAJ9GUXmVOAAPAG4m8oIABVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU='
  }
];

let coinAudioCtx = null;
let activeCoinSourceNode = null;
const coinAudioBuffers = {};
const coinDecodePromises = {};
const coinMasteredWavUrls = {};
const coinMasterPromises = {};
let coinAudioUnlocked = false;
let pendingCoinSoundReplay = false;
let lastCoinPlayMs = 0;

// Komponen khusus agar suara tetap berbunyi keras di HP Owner saat membuka aplikasi lain
let ownerKeepAliveAudioEl = null;
let ownerCoinPlayerEl = null;
let silentKeepAliveWavUrl = null;
let ownerKeepAliveActive = false;
let ownerBgSyncWorker = null;
let ownerSwRegistration = null;
let bgTestCountdownWorker = null;

function getCoinSoundPreset(presetId) {
  const id = presetId || selectedCoinSoundId;
  return COIN_SOUND_PRESETS.find(p => p.id === id) || COIN_SOUND_PRESETS[0];
}

function getCoinAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!coinAudioCtx) {
    try {
      coinAudioCtx = new AudioCtx();
    } catch (e) {
      return null;
    }
  }
  return coinAudioCtx;
}

function base64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

// Normalisasi peak & rapikan jeda awal rekaman asli agar langsung keras & tajam
function normalizeDecodedCoinBuffer(ctx, decoded) {
  try {
    const chCount = decoded.numberOfChannels;
    const sr = decoded.sampleRate;
    const len = decoded.length;
    let firstActive = 0;
    let peak = 0;
    for (let i = 0; i < len; i++) {
      let v = 0;
      for (let c = 0; c < chCount; c++) {
        const a = Math.abs(decoded.getChannelData(c)[i]);
        if (a > v) v = a;
      }
      if (firstActive === 0 && v > 0.015) firstActive = i;
      if (v > peak) peak = v;
    }
    const startIdx = Math.max(0, firstActive - Math.floor(0.005 * sr));
    const outLen = Math.max(1, len - startIdx);
    const gainScale = peak > 0.001 ? Math.min(4.0, 0.985 / peak) : 1.0;
    const outBuf = ctx.createBuffer(chCount, outLen, sr);
    for (let c = 0; c < chCount; c++) {
      const srcData = decoded.getChannelData(c);
      const dstData = outBuf.getChannelData(c);
      for (let i = 0; i < outLen; i++) {
        dstData[i] = Math.max(-1, Math.min(1, srcData[startIdx + i] * gainScale));
      }
    }
    return outBuf;
  } catch (e) {
    return decoded;
  }
}

function ensureRealCoinAudioBuffer(ctx, presetId) {
  const preset = getCoinSoundPreset(presetId);
  if (coinAudioBuffers[preset.id]) return Promise.resolve(coinAudioBuffers[preset.id]);
  if (!ctx || typeof ctx.decodeAudioData !== 'function') return Promise.resolve(null);
  if (coinDecodePromises[preset.id]) return coinDecodePromises[preset.id];
  coinDecodePromises[preset.id] = new Promise((resolve) => {
    const finishDecode = (decoded) => {
      if (!decoded) { resolve(null); return; }
      const normBuf = normalizeDecodedCoinBuffer(ctx, decoded);
      coinAudioBuffers[preset.id] = normBuf;
      // Siapkan juga versi WAV yang sudah diperkuat (mastered loud) untuk pemutaran latar belakang HP
      buildMasteredCoinWavUrl(normBuf, preset);
      resolve(normBuf);
    };
    try {
      const arrBuf = base64ToArrayBuffer(preset.b64);
      const p = ctx.decodeAudioData(arrBuf, finishDecode, () => {
        coinDecodePromises[preset.id] = null;
        resolve(null);
      });
      if (p && typeof p.then === 'function') {
        p.then((decoded) => {
          if (decoded && !coinAudioBuffers[preset.id]) finishDecode(decoded);
        }).catch(() => {
          coinDecodePromises[preset.id] = null;
          resolve(null);
        });
      }
    } catch (e) {
      coinDecodePromises[preset.id] = null;
      resolve(null);
    }
  });
  return coinDecodePromises[preset.id];
}

function encodeAudioBufferToWavBlobUrl(audioBuf) {
  if (!audioBuf || typeof Blob === 'undefined' || typeof URL === 'undefined') return null;
  const numCh = Math.min(2, audioBuf.numberOfChannels || 1);
  const sr = audioBuf.sampleRate || 44100;
  const len = audioBuf.length;
  const bytesPerSample = 2;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = len * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  function writeStr(off, s) {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  }
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = [];
  for (let c = 0; c < numCh; c++) channels.push(audioBuf.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

// Render rekaman asli melalui rantai penguat keras (OfflineAudioContext) ke WAV siap putar di latar belakang HP
function buildMasteredCoinWavUrl(decodedBuf, preset) {
  if (!decodedBuf || !preset) return Promise.resolve(null);
  if (coinMasteredWavUrls[preset.id]) return Promise.resolve(coinMasteredWavUrls[preset.id]);
  if (coinMasterPromises[preset.id]) return coinMasterPromises[preset.id];

  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineCtx) return Promise.resolve(null);

  coinMasterPromises[preset.id] = new Promise((resolve) => {
    try {
      const ch = Math.min(2, decodedBuf.numberOfChannels || 1);
      const sr = decodedBuf.sampleRate || 44100;
      const offCtx = new OfflineCtx(ch, decodedBuf.length, sr);

      const src = offCtx.createBufferSource();
      src.buffer = decodedBuf;

      const hp = offCtx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 240;
      hp.Q.value = 0.7;

      const shelf = offCtx.createBiquadFilter();
      shelf.type = 'highshelf';
      shelf.frequency.value = 3600;
      shelf.gain.value = (preset && preset.shelfGain) || 4.5;

      const gain = offCtx.createGain();
      gain.gain.value = (preset && preset.gain) || 2.6;

      const limiter = offCtx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 4;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.08;

      src.connect(hp);
      hp.connect(shelf);
      shelf.connect(gain);
      gain.connect(limiter);
      limiter.connect(offCtx.destination);
      src.start(0);

      const finish = (rendered) => {
        try {
          // Normalisasi puncak akhir ke 0.985 agar 100% sekeras versi Web Audio saat diputar di latar belakang HP
          let peak = 0;
          for (let c = 0; c < rendered.numberOfChannels; c++) {
            const d = rendered.getChannelData(c);
            for (let i = 0; i < d.length; i++) {
              const a = Math.abs(d[i]);
              if (a > peak) peak = a;
            }
          }
          if (peak > 0.001) {
            const scale = 0.985 / peak;
            for (let c = 0; c < rendered.numberOfChannels; c++) {
              const d = rendered.getChannelData(c);
              for (let i = 0; i < d.length; i++) {
                d[i] = Math.max(-1, Math.min(1, d[i] * scale));
              }
            }
          }
          const url = encodeAudioBufferToWavBlobUrl(rendered);
          if (url) coinMasteredWavUrls[preset.id] = url;
          resolve(url);
        } catch (e) {
          resolve(null);
        }
      };

      const p = offCtx.startRendering();
      if (p && typeof p.then === 'function') {
        p.then(finish).catch(() => resolve(null));
      } else {
        offCtx.oncomplete = (ev) => finish(ev.renderedBuffer);
      }
    } catch (e) {
      resolve(null);
    }
  });
  return coinMasterPromises[preset.id];
}

// WAV hampir hening (-90 dBFS) agar sesi audio HP Android tetap terjaga di latar belakang saat buka aplikasi lain
function getSilentKeepAliveWavUrl() {
  if (silentKeepAliveWavUrl) return silentKeepAliveWavUrl;
  if (typeof Blob === 'undefined' || typeof URL === 'undefined') return null;
  const sr = 8000;
  const numSamples = sr * 2;
  const buf = new ArrayBuffer(44 + numSamples * 2);
  const v = new DataView(buf);
  function ws(o, s) { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
  ws(0, 'RIFF');
  v.setUint32(4, 36 + numSamples * 2, true);
  ws(8, 'WAVE');
  ws(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ws(36, 'data');
  v.setUint32(40, numSamples * 2, true);
  for (let i = 0; i < numSamples; i++) {
    // Amplitudo ±1 LSB (-90 dBFS): tak terdengar telinga, tapi menjaga jalur audio tetap aktif di Android
    v.setInt16(44 + i * 2, (i & 1) ? 1 : -1, true);
  }
  silentKeepAliveWavUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  return silentKeepAliveWavUrl;
}

function getOwnerCoinPlayerElement() {
  if (ownerCoinPlayerEl) return ownerCoinPlayerEl;
  if (typeof Audio === 'undefined') return null;
  ownerCoinPlayerEl = new Audio();
  ownerCoinPlayerEl.preload = 'auto';
  ownerCoinPlayerEl.playsInline = true;
  ownerCoinPlayerEl.volume = 1.0;
  return ownerCoinPlayerEl;
}

function startOwnerBackgroundKeepAlive() {
  if (!isOwnerUser() || !coinSoundEnabled || !coinBgMonitorEnabled) {
    stopOwnerBackgroundKeepAlive();
    return;
  }
  if (typeof Audio === 'undefined') return;
  const silentUrl = getSilentKeepAliveWavUrl();
  if (!silentUrl) return;

  try {
    // Buka kunci player koin utama untuk pemutaran latar belakang HP
    const player = getOwnerCoinPlayerElement();
    if (player && !player.dataset?.unlocked) {
      player.src = silentUrl;
      player.volume = 0.01;
      const up = player.play();
      if (up && typeof up.then === 'function') {
        up.then(() => {
          player.pause();
          player.currentTime = 0;
          player.volume = 1.0;
          if (player.dataset) player.dataset.unlocked = '1';
        }).catch(() => {});
      }
    }

    if (!ownerKeepAliveAudioEl) {
      ownerKeepAliveAudioEl = new Audio(silentUrl);
      ownerKeepAliveAudioEl.loop = true;
      ownerKeepAliveAudioEl.playsInline = true;
      ownerKeepAliveAudioEl.volume = 0.02;
    }

    if (ownerKeepAliveAudioEl.paused) {
      const p = ownerKeepAliveAudioEl.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          ownerKeepAliveActive = true;
          updateOwnerMediaSession(true);
          renderCoinSoundUI();
        }).catch(() => {
          ownerKeepAliveActive = false;
          renderCoinSoundUI();
        });
      }
    } else {
      ownerKeepAliveActive = true;
      updateOwnerMediaSession(true);
    }
  } catch (e) {}
}

function stopOwnerBackgroundKeepAlive() {
  ownerKeepAliveActive = false;
  try {
    if (ownerKeepAliveAudioEl && !ownerKeepAliveAudioEl.paused) {
      ownerKeepAliveAudioEl.pause();
    }
  } catch (e) {}
  updateOwnerMediaSession(false);
}

function updateOwnerMediaSession(active) {
  try {
    if (!('mediaSession' in navigator)) return;
    if (active && isOwnerUser()) {
      const preset = getCoinSoundPreset();
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: 'Pantau Penjualan — Duta Beras Srikandi',
          artist: `Suara Koin Aktif (${preset.name})`,
          album: 'Akun Owner • Mode Latar Belakang HP'
        });
      }
      navigator.mediaSession.playbackState = 'playing';
    } else {
      navigator.mediaSession.playbackState = 'none';
    }
  } catch (e) {}
}

function registerOwnerServiceWorker() {
  try {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    navigator.serviceWorker.register('sw.js').then((reg) => {
      ownerSwRegistration = reg;
    }).catch(() => {});
  } catch (e) {}
}

function requestOwnerNotificationPermission() {
  try {
    if (!isOwnerUser() || typeof Notification === 'undefined') return;
    if (Notification.permission === 'default') {
      Notification.requestPermission().then(() => renderCoinSoundUI()).catch(() => {});
    }
  } catch (e) {}
}

function showOwnerSaleSystemNotification(title, body) {
  if (!isOwnerUser()) return;
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const opts = {
      body,
      tag: 'dbs-kasir-sale-alert',
      renotify: true,
      requireInteraction: false,
      silent: false,
      vibrate: [120, 60, 120, 60, 180]
    };
    if (ownerSwRegistration && typeof ownerSwRegistration.showNotification === 'function') {
      ownerSwRegistration.showNotification(title, opts).catch(() => {});
    } else {
      new Notification(title, opts);
    }
  } catch (e) {}
}

function playRealCoinBufferLoud(ctx, buf, preset) {
  // Hentikan suara pratinjau sebelumnya jika user cepat berpindah-pindah pilihan 1/2/3
  if (activeCoinSourceNode) {
    try { activeCoinSourceNode.stop(); } catch (e) {}
    activeCoinSourceNode = null;
  }
  const src = ctx.createBufferSource();
  activeCoinSourceNode = src;
  src.onended = () => {
    if (activeCoinSourceNode === src) activeCoinSourceNode = null;
  };
  src.buffer = buf;
  // Variasi tipis 0.985-1.015 agar tiap penjualan terasa alami
  src.playbackRate.value = 0.985 + Math.random() * 0.03;

  // Buang gemuruh rendah <240 Hz agar speaker HP bisa membunyikan gemerincing logam sangat keras & jernih
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 240;
  hp.Q.value = 0.7;

  // Angkat kilau & gemerincing logam asli di atas 3.6 kHz
  const shelf = ctx.createBiquadFilter();
  shelf.type = 'highshelf';
  shelf.frequency.value = 3600;
  shelf.gain.value = (preset && preset.shelfGain) || 4.5;

  // Penguat volume keras + kompresor maximizer agar setiap pantulan koin terdengar lantang tanpa pecah
  const gain = ctx.createGain();
  gain.gain.value = (preset && preset.gain) || 2.6;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 4;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.08;

  src.connect(hp);
  hp.connect(shelf);
  shelf.connect(gain);
  gain.connect(limiter);
  limiter.connect(ctx.destination);
  src.start(0);
  if (navigator.vibrate) { try { navigator.vibrate([45, 35, 35]); } catch (e) {} }
}

function unlockCoinAudio() {
  const ctx = getCoinAudioContext();
  if (isOwnerUser() && coinSoundEnabled && coinBgMonitorEnabled && !ownerKeepAliveActive) {
    startOwnerBackgroundKeepAlive();
  }
  if (!ctx) return;
  const onReady = () => {
    if (ctx.state === 'running') {
      const wasUnlocked = coinAudioUnlocked;
      coinAudioUnlocked = true;
      if (!wasUnlocked) renderCoinSoundUI();
      if (isOwnerUser()) {
        ensureRealCoinAudioBuffer(ctx, selectedCoinSoundId);
        if (pendingCoinSoundReplay) {
          pendingCoinSoundReplay = false;
          playCoinDropSound({ force: false, skipDebounce: true });
        }
      }
    }
  };
  if (ctx.state === 'suspended') {
    ctx.resume().then(onReady).catch(() => {});
  } else {
    onReady();
  }
}

function playCoinDropSound(options = {}) {
  // Suara uang logam jatuh HANYA muncul di akun Owner
  if (!isOwnerUser()) return false;

  const force = Boolean(options.force);
  const skipDebounce = Boolean(options.skipDebounce);
  const preset = getCoinSoundPreset(options.presetId);
  if (!force && !coinSoundEnabled) return false;

  const nowMs = Date.now();
  if (!skipDebounce && nowMs - lastCoinPlayMs < 350) return false;
  lastCoinPlayMs = nowMs;

  const isInBackground = typeof document !== 'undefined' && document.visibilityState !== 'visible';

  try {
    // Saat Owner membuka aplikasi lain di HP, prioritaskan elemen <audio> dengan WAV mastered-loud
    // karena Android/iOS menjaga jalur <audio> tetap keras di latar belakang walau AudioContext dijeda
    if (isInBackground) {
      const okBg = playCoinDropHtmlAudioFallback(preset.id, true);
      if (okBg) {
        if (navigator.vibrate) { try { navigator.vibrate([120, 60, 120, 60, 180]); } catch (e) {} }
        return true;
      }
    }

    const ctx = getCoinAudioContext();
    if (ctx) {
      const playWhenDecoded = () => {
        const cached = coinAudioBuffers[preset.id];
        if (cached) {
          coinAudioUnlocked = true;
          renderCoinSoundUI();
          playRealCoinBufferLoud(ctx, cached, preset);
          return;
        }
        ensureRealCoinAudioBuffer(ctx, preset.id).then((buf) => {
          if (buf && ctx.state === 'running') {
            coinAudioUnlocked = true;
            renderCoinSoundUI();
            playRealCoinBufferLoud(ctx, buf, preset);
          } else {
            playCoinDropHtmlAudioFallback(preset.id, false);
          }
        });
      };

      if (ctx.state === 'running') {
        playWhenDecoded();
        return true;
      }

      ctx.resume().then(() => {
        if (ctx.state === 'running') {
          playWhenDecoded();
        } else {
          playCoinDropHtmlAudioFallback(preset.id, false);
        }
      }).catch(() => {
        playCoinDropHtmlAudioFallback(preset.id, false);
      });
      return true;
    }
    return playCoinDropHtmlAudioFallback(preset.id, false);
  } catch (e) {
    return playCoinDropHtmlAudioFallback(preset.id, false);
  }
}

function playCoinDropHtmlAudioFallback(presetId, preferPersistentPlayer = false) {
  if (!isOwnerUser()) return false;
  try {
    if (typeof Audio === 'undefined') return false;
    const preset = getCoinSoundPreset(presetId);
    const audioSrc = coinMasteredWavUrls[preset.id] || ('data:audio/mpeg;base64,' + preset.b64);
    const audio = preferPersistentPlayer ? (getOwnerCoinPlayerElement() || new Audio()) : new Audio();
    audio.pause();
    audio.src = audioSrc;
    audio.currentTime = 0;
    audio.volume = 1.0;
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.then(() => {
        coinAudioUnlocked = true;
        renderCoinSoundUI();
      }).catch(() => {
        // Jika di latar belakang gagal lewat <audio>, coba cadangan Web Audio API
        if (preferPersistentPlayer) {
          const ctx = getCoinAudioContext();
          const buf = coinAudioBuffers[preset.id];
          if (ctx && buf && ctx.state === 'running') {
            try { playRealCoinBufferLoud(ctx, buf, preset); return; } catch (e) {}
          }
        }
        pendingCoinSoundReplay = true;
        renderCoinSoundUI();
      });
    }
    return true;
  } catch (e) {
    return false;
  }
}

function renderCoinSoundUI() {
  const owner = isOwnerUser();
  const activePreset = getCoinSoundPreset();
  const chk = document.getElementById('chkCoinSoundEnabled');
  if (chk) chk.checked = coinSoundEnabled;
  const chkBg = document.getElementById('chkCoinBgMonitorEnabled');
  if (chkBg) chkBg.checked = coinBgMonitorEnabled;
  const st = document.getElementById('coinSoundStatusText');
  if (st) {
    st.textContent = coinSoundEnabled
      ? `🔊 Aktif: ${activePreset.name}`
      : '🔇 Nonaktif — Suara uang logam penjualan dimatikan';
    st.style.color = coinSoundEnabled ? 'var(--brand-dark)' : 'var(--text-muted)';
  }
  const bgSt = document.getElementById('ownerBgMonitorStatus');
  if (bgSt) {
    if (!coinSoundEnabled || !coinBgMonitorEnabled) {
      bgSt.textContent = '⚪ Mode latar belakang HP nonaktif';
      bgSt.style.color = 'var(--text-muted)';
    } else if (ownerKeepAliveActive) {
      const notifOk = typeof Notification !== 'undefined' && Notification.permission === 'granted';
      bgSt.textContent = notifOk
        ? '🟢 Aktif di latar belakang HP + Notifikasi — tetap bunyi keras walau buka aplikasi lain'
        : '🟢 Jalur audio latar belakang HP aktif — tetap bunyi keras walau buka aplikasi lain';
      bgSt.style.color = 'var(--brand-dark)';
    } else {
      bgSt.textContent = '🟡 Ketuk "Tes Aktif" atau layar sekali agar jalur latar belakang HP aktif';
      bgSt.style.color = '#92400e';
    }
  }
  const listEl = document.getElementById('coinSoundPresetList');
  if (listEl) {
    const prevRendered = listEl.dataset ? listEl.dataset.renderedPreset : '';
    if (prevRendered !== activePreset.id || !listEl.innerHTML.trim()) {
      listEl.innerHTML = COIN_SOUND_PRESETS.map(p => {
        const isActive = p.id === activePreset.id;
        return `
          <div role="button" tabindex="0" onclick="selectCoinSoundPreset('${p.id}')" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;border-radius:10px;cursor:pointer;border:${isActive ? '2px solid var(--brand)' : '1.5px solid #fcd34d'};background:${isActive ? '#f0fdf4' : '#ffffff'};transition:border-color 0.15s ease, background 0.15s ease;">
            <input type="radio" name="coinSoundPresetRadio" value="${p.id}" ${isActive ? 'checked' : ''} onchange="selectCoinSoundPreset('${p.id}')" onclick="event.stopPropagation()" style="width:19px;height:19px;accent-color:var(--brand);flex-shrink:0;cursor:pointer;" />
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span style="font-size:13.5px;font-weight:800;color:${isActive ? 'var(--brand-darker)' : 'var(--text)'};">${p.icon} ${escapeHtml(p.name)}</span>
                ${isActive ? '<span class="badge badge-brand" style="font-size:10.5px;padding:1px 6px;">✅ Dipilih</span>' : ''}
              </div>
              <div style="font-size:11.5px;font-weight:600;color:var(--text-muted);margin-top:2px;line-height:1.3;">${escapeHtml(p.desc)}</div>
            </div>
            <button type="button" onclick="event.stopPropagation(); selectCoinSoundPreset('${p.id}')" class="btn ${isActive ? 'btn-brand' : 'btn-amber-soft'} btn-xs" style="min-height:36px;padding:4px 10px;white-space:nowrap;">${isActive ? '▶️ Tes' : '✅ Pilih'}</button>
          </div>
        `;
      }).join('');
      if (listEl.dataset) listEl.dataset.renderedPreset = activePreset.id;
    }
  }
  const unlockBanner = document.getElementById('ownerAudioUnlockBanner');
  if (unlockBanner) {
    const needsUnlock = !coinAudioUnlocked || (coinBgMonitorEnabled && !ownerKeepAliveActive);
    const showUnlock = Boolean(owner && coinSoundEnabled && needsUnlock);
    unlockBanner.classList.toggle('hidden', !showUnlock);
  }
}

function selectCoinSoundPreset(presetId) {
  if (!isOwnerUser()) return;
  const preset = getCoinSoundPreset(presetId);
  selectedCoinSoundId = preset.id;
  try { localStorage.setItem(COIN_SOUND_PRESET_KEY, preset.id); } catch (e) {}
  updateOwnerMediaSession(ownerKeepAliveActive);
  renderCoinSoundUI();
  unlockCoinAudio();
  playCoinDropSound({ presetId: preset.id, force: true, skipDebounce: true });
  showToast(`${preset.icon} Dipilih: ${preset.name}`);
}

function previewCoinSoundPreset(presetId) {
  selectCoinSoundPreset(presetId);
}

function activateOwnerCoinAudioFromBanner() {
  if (!isOwnerUser()) return;
  pendingCoinSoundReplay = false;
  unlockCoinAudio();
  startOwnerBackgroundKeepAlive();
  requestOwnerNotificationPermission();
  playCoinDropSound({ force: true, skipDebounce: true });
  showToast('🔊 Suara koin & mode pantau latar belakang HP aktif di akun Owner!');
}

function onToggleCoinSoundEnabled() {
  if (!isOwnerUser()) return;
  const chk = document.getElementById('chkCoinSoundEnabled');
  coinSoundEnabled = Boolean(chk && chk.checked);
  try { localStorage.setItem(COIN_SOUND_STORAGE_KEY, String(coinSoundEnabled)); } catch (e) {}
  if (coinSoundEnabled) {
    unlockCoinAudio();
    startOwnerBackgroundKeepAlive();
    requestOwnerNotificationPermission();
    playCoinDropSound({ force: true, skipDebounce: true });
    showToast('🔊 Suara uang logam penjualan Owner diaktifkan!');
  } else {
    stopOwnerBackgroundKeepAlive();
    showToast('🔇 Suara uang logam penjualan dimatikan');
  }
  renderCoinSoundUI();
}

function onToggleCoinBgMonitorEnabled() {
  if (!isOwnerUser()) return;
  const chk = document.getElementById('chkCoinBgMonitorEnabled');
  coinBgMonitorEnabled = Boolean(chk && chk.checked);
  try { localStorage.setItem(COIN_BG_MONITOR_KEY, String(coinBgMonitorEnabled)); } catch (e) {}
  if (coinBgMonitorEnabled && coinSoundEnabled) {
    unlockCoinAudio();
    startOwnerBackgroundKeepAlive();
    requestOwnerNotificationPermission();
    showToast('📡 Mode pantau latar belakang HP diaktifkan!');
  } else {
    stopOwnerBackgroundKeepAlive();
    showToast('Mode latar belakang HP dimatikan');
  }
  renderCoinSoundUI();
}

function startBackgroundCoinTest5s() {
  if (!isOwnerUser()) return;
  const preset = getCoinSoundPreset();
  unlockCoinAudio();
  startOwnerBackgroundKeepAlive();
  requestOwnerNotificationPermission();
  const ctx = getCoinAudioContext();
  if (ctx) ensureRealCoinAudioBuffer(ctx, preset.id);

  // Gunakan Web Worker timer agar hitungan 5 detik tetap akurat walau Owner langsung pindah ke WhatsApp / Home Screen!
  try {
    if (bgTestCountdownWorker) { bgTestCountdownWorker.terminate(); bgTestCountdownWorker = null; }
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      const blob = new Blob(["setTimeout(function(){ postMessage('fire'); }, 5000);"], { type: 'application/javascript' });
      const wUrl = URL.createObjectURL(blob);
      bgTestCountdownWorker = new Worker(wUrl);
      bgTestCountdownWorker.onmessage = () => {
        URL.revokeObjectURL(wUrl);
        if (bgTestCountdownWorker) { bgTestCountdownWorker.terminate(); bgTestCountdownWorker = null; }
        playCoinDropSound({ presetId: preset.id, force: true, skipDebounce: true });
        showOwnerSaleSystemNotification('🪙 Tes Suara Penjualan Beras Srikandi', `Suara ${preset.name} berhasil berbunyi di latar belakang HP!`);
      };
      showToast('⏱️ Pindah ke aplikasi lain / Home Screen sekarang! Suara koin berbunyi keras dalam 5 detik...');
      return;
    }
  } catch (e) {}

  showToast('⏱️ Pindah ke aplikasi lain sekarang! Suara koin berbunyi dalam 5 detik...');
  setTimeout(() => {
    playCoinDropSound({ presetId: preset.id, force: true, skipDebounce: true });
    showOwnerSaleSystemNotification('🪙 Tes Suara Penjualan Beras Srikandi', `Suara ${preset.name} berhasil berbunyi di latar belakang HP!`);
  }, 5000);
}

function testCoinDropSound() {
  if (!isOwnerUser()) return;
  const preset = getCoinSoundPreset();
  unlockCoinAudio();
  startOwnerBackgroundKeepAlive();
  playCoinDropSound({ presetId: preset.id, force: true, skipDebounce: true });
  showToast(`🪙 Tes suara aktif: ${preset.name}`);
}
function isKasirSaleRecord(sale) {
  if (!sale || !sale.id) return false;
  if (sale.source === 'icih_payment' || sale.linkedIcihPaymentId) return false;
  const role = String(sale.cashierRole || '').toLowerCase();
  if (role === 'owner') return false;
  return true;
}

function processSyncedSalesForCoinAlert(salesList) {
  // HANYA akun Owner yang menerima tanda suara uang logam otomatis saat ada penjualan di Kasir
  if (!isOwnerUser()) return;

  const list = Array.isArray(salesList) ? salesList : [];
  if (!salesWatcherInitialized) {
    seenSaleIds.clear();
    list.forEach(s => { if (s && s.id) seenSaleIds.add(s.id); });
    salesWatcherInitialized = true;
    return;
  }

  const newKasirSales = [];
  list.forEach(s => {
    if (!s || !s.id) return;
    if (!seenSaleIds.has(s.id)) {
      seenSaleIds.add(s.id);
      if (isKasirSaleRecord(s)) {
        newKasirSales.push(s);
      }
    }
  });

  if (newKasirSales.length > 0) {
    const latest = newKasirSales[0];
    playCoinDropSound({ skipDebounce: true });
    const kasirLbl = latest.cashierName ? ` (${latest.cashierName})` : '';
    const extraLbl = newKasirSales.length > 1 ? ` (+${newKasirSales.length - 1} lainnya)` : '';
    const summaryMsg = `Penjualan beras di warung${kasirLbl}: ${formatRp(latest.total || 0)}${extraLbl}`;
    showToast(`🪙 ${summaryMsg}`);
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      showOwnerSaleSystemNotification('🪙 Penjualan Beras Masuk!', summaryMsg);
    }
  }
}

function saveLocalCache() {
  try {
    if (!state.dailyStockSnapshots) state.dailyStockSnapshots = {};
    state.dailyStockSnapshots[getLocalDateStr()] = buildStockSnapshot(state.riceTypes, state.retailTiers);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 4,
      storeName: state.storeName,
      riceTypes: state.riceTypes,
      retailTiers: state.retailTiers || [],
      sales: state.sales,
      purchases: state.purchases,
      bagOpens: state.bagOpens || [],
      icihTransfers: state.icihTransfers || [],
      icihPayments: state.icihPayments || [],
      cashOuts: state.cashOuts,
      stockCashRequests: state.stockCashRequests || [],
      dailyCashOpenings: state.dailyCashOpenings,
      dailyStockSnapshots: state.dailyStockSnapshots
    }));
  } catch (e) {
    console.warn('Gagal simpan cache lokal:', e);
  }
}

function getTierCostValue(t) {
  const liters = Math.max(0, round2(Number(t?.stockLiters) || 0));
  if (liters <= 0) return 0;
  const rawVal = Number(t?.stockCostValue);
  if (Number.isFinite(rawVal) && rawVal > 0) return round2(rawVal);
  return round2(liters * Math.max(0, Number(t?.avgCostPerLiter) || 0));
}

function normalizeRetailTierClient(t) {
  const pricePerLiter = Math.max(0, Math.round(Number(t?.pricePerLiter) || 0));
  const avgCostPerLiter = Math.max(0, Math.round(Number(t?.avgCostPerLiter) || 0));
  const stockLiters = Math.max(0, round2(Number(t?.stockLiters) || 0));
  const rawCostVal = Number(t?.stockCostValue);
  const stockCostValue = stockLiters > 0
    ? (Number.isFinite(rawCostVal) && rawCostVal > 0 ? round2(rawCostVal) : round2(stockLiters * avgCostPerLiter))
    : 0;
  return {
    id: t?.id || ('t' + Date.now()),
    name: String(t?.name || `Eceran Rp ${pricePerLiter.toLocaleString('id-ID')}`).trim(),
    pricePerLiter,
    pricePerKg: Math.round(pricePerLiter * DEFAULT_LITERS_PER_KG),
    avgCostPerLiter,
    avgCostPerKg: Math.round(avgCostPerLiter * DEFAULT_LITERS_PER_KG),
    stockLiters,
    stockKg: round2(stockLiters / DEFAULT_LITERS_PER_KG),
    stockCostValue,
    mixNotes: String(t?.mixNotes || '').trim()
  };
}

function findMatchingRetailTier(tiers, item) {
  const list = Array.isArray(tiers) ? tiers : [];
  if (!item || list.length === 0) return null;
  if (item.tierId) {
    const byTierId = list.find(t => t.id === item.tierId);
    if (byTierId) return byTierId;
  }
  if (item.riceId) {
    const byRiceId = list.find(t => t.id === item.riceId);
    if (byRiceId) return byRiceId;
  }
  const normName = String(item.riceName || item.tierName || '').trim().toLowerCase();
  if (normName) {
    const byName = list.find(t => String(t.name || '').trim().toLowerCase() === normName);
    if (byName) return byName;
  }
  const unitPrice = Math.round(Number(item.pricePerUnit) || 0);
  if (unitPrice > 0) {
    const isKg = String(item.mode || '').toLowerCase() === 'kg';
    const byPrice = list.find(t => {
      const pL = Math.round(Number(t.pricePerLiter) || 0);
      if (isKg) return Math.round(pL * DEFAULT_LITERS_PER_KG) === unitPrice || pL === unitPrice;
      return pL === unitPrice;
    });
    if (byPrice) return byPrice;
  }
  return null;
}

function findMatchingRiceType(riceTypes, item) {
  const list = Array.isArray(riceTypes) ? riceTypes : [];
  if (!item || list.length === 0) return null;
  if (item.riceId) {
    const byId = list.find(r => r.id === item.riceId);
    if (byId) return byId;
  }
  const normName = String(item.riceName || '').trim().toLowerCase();
  if (normName) {
    const byName = list.find(r => String(r.name || '').trim().toLowerCase() === normName);
    if (byName) return byName;
  }
  return null;
}

function getCartQtyForTier(tierId) {
  // Mengembalikan total ekuivalen LITER yang sedang ada di keranjang (gabungan mode liter + mode kg × 1,25)
  if (!tierId) return 0;
  return round2(cart.reduce((sum, item) => {
    if (item.mode === 'karung' || item.tierId !== tierId) return sum;
    const qty = Number(item.qty) || 0;
    const litersEq = item.mode === 'kg' ? round2(qty * DEFAULT_LITERS_PER_KG) : qty;
    return sum + litersEq;
  }, 0));
}

function getCartQtyForRice(riceId) {
  if (!riceId) return 0;
  return cart.reduce((sum, item) => (
    item.mode === 'karung' && item.riceId === riceId ? sum + (Number(item.qty) || 0) : sum
  ), 0);
}

function deductRetailStockLiters(retailTiers, primaryTier, qty) {
  const deductions = [];
  let remaining = round2(Math.max(0, Number(qty) || 0));
  if (remaining <= 0 || !Array.isArray(retailTiers)) {
    return { deductions, totalDeducted: 0, remaining };
  }

  // 1. Potong dari kotak tipe harga terpilih terlebih dahulu
  if (primaryTier) {
    const avail = round2(Math.max(0, Number(primaryTier.stockLiters) || 0));
    const take = round2(Math.min(avail, remaining));
    if (take > 0) {
      const prevCostVal = getTierCostValue(primaryTier);
      const nextLiters = Math.max(0, round2(avail - take));
      const deductedCostVal = nextLiters <= 0 ? prevCostVal : round2(prevCostVal * (take / avail));
      primaryTier.stockLiters = nextLiters;
      primaryTier.stockCostValue = nextLiters <= 0 ? 0 : Math.max(0, round2(prevCostVal - deductedCostVal));
      deductions.push({ tierId: primaryTier.id, tierName: primaryTier.name, qty: take, costValue: deductedCostVal });
      remaining = round2(remaining - take);
    }
  }

  // 2. Jika kotak terpilih habis/kurang, otomatis potong dari kotak eceran lain yang masih berstok
  //    (prioritas selisih harga terdekat dengan kotak yang dijual, lalu stok terbesar)
  if (remaining > 0) {
    const targetPrice = primaryTier ? (Number(primaryTier.pricePerLiter) || 0) : 0;
    const candidates = retailTiers
      .filter(t => (!primaryTier || t.id !== primaryTier.id) && (Number(t.stockLiters) || 0) > 0)
      .sort((a, b) => {
        const diffA = Math.abs((Number(a.pricePerLiter) || 0) - targetPrice);
        const diffB = Math.abs((Number(b.pricePerLiter) || 0) - targetPrice);
        if (diffA !== diffB) return diffA - diffB;
        return (Number(b.stockLiters) || 0) - (Number(a.stockLiters) || 0);
      });

    for (const cand of candidates) {
      if (remaining <= 0) break;
      const avail = round2(Math.max(0, Number(cand.stockLiters) || 0));
      const take = round2(Math.min(avail, remaining));
      if (take > 0) {
        const prevCostVal = getTierCostValue(cand);
        const nextLiters = Math.max(0, round2(avail - take));
        const deductedCostVal = nextLiters <= 0 ? prevCostVal : round2(prevCostVal * (take / avail));
        cand.stockLiters = nextLiters;
        cand.stockCostValue = nextLiters <= 0 ? 0 : Math.max(0, round2(prevCostVal - deductedCostVal));
        deductions.push({ tierId: cand.id, tierName: cand.name, qty: take, costValue: deductedCostVal });
        remaining = round2(remaining - take);
      }
    }
  }

  const totalDeducted = round2(deductions.reduce((s, d) => s + d.qty, 0));
  return { deductions, totalDeducted, remaining };
}

function restoreRetailStockLiters(retailTiers, item) {
  if (!Array.isArray(retailTiers) || !item) return;
  if (Array.isArray(item.stockDeductions) && item.stockDeductions.length > 0) {
    for (const d of item.stockDeductions) {
      const q = round2(Number(d.qty) || 0);
      if (q <= 0) continue;
      const t = retailTiers.find(x => x.id === d.tierId)
        || (d.tierName ? retailTiers.find(x => String(x.name || '').trim().toLowerCase() === String(d.tierName).trim().toLowerCase()) : null);
      if (t) {
        const prevCostVal = getTierCostValue(t);
        const addCostVal = Number(d.costValue) > 0 ? round2(Number(d.costValue)) : round2(q * (Number(t.avgCostPerLiter) || 0));
        t.stockLiters = round2((Number(t.stockLiters) || 0) + q);
        t.stockCostValue = round2(prevCostVal + addCostVal);
        if (t.stockLiters > 0 && t.stockCostValue > 0) {
          t.avgCostPerLiter = Math.round(t.stockCostValue / t.stockLiters);
        }
      }
    }
    return;
  }
  const fallbackLiters = item.mode === 'kg'
    ? round2((Number(item.qty) || 0) * DEFAULT_LITERS_PER_KG)
    : (Number(item.qty) || 0);
  const restoreQty = round2(Number(item.stockDeducted !== undefined ? item.stockDeducted : fallbackLiters) || 0);
  if (restoreQty <= 0) return;
  const tier = findMatchingRetailTier(retailTiers, item);
  if (tier) {
    const prevCostVal = getTierCostValue(tier);
    const addCostVal = round2(restoreQty * (Number(tier.avgCostPerLiter) || 0));
    tier.stockLiters = round2((Number(tier.stockLiters) || 0) + restoreQty);
    tier.stockCostValue = round2(prevCostVal + addCostVal);
  }
}

function syncLocalSnapshotForBackdate(dateStr, items, direction) {
  const todayStr = getLocalDateStr();
  if (!dateStr || dateStr === todayStr) return;
  const snap = state.dailyStockSnapshots && state.dailyStockSnapshots[dateStr];
  if (!snap || !Array.isArray(items) || items.length === 0) return;

  for (const item of items) {
    if (item.mode === 'karung') {
      const deltaQty = round2(Number(item.stockDeducted !== undefined ? item.stockDeducted : item.qty) || 0);
      if (deltaQty <= 0) continue;
      const bItem = (snap.bagItems || []).find(b => b.riceId === item.riceId || (b.name && b.name === item.riceName));
      if (bItem) {
        bItem.stockBags = Math.max(0, round2((Number(bItem.stockBags) || 0) + direction * deltaQty));
        bItem.totalItemBags = round2((Number(bItem.stockBags) || 0) + (Number(bItem.stockBagsIcih) || 0));
        bItem.girangValue = Math.round(bItem.stockBags * (Number(bItem.costPerBag) || 0));
        bItem.bagsValue = bItem.girangValue + (Number(bItem.icihValue) || 0);
      }
    } else if (Array.isArray(item.stockDeductions) && item.stockDeductions.length > 0) {
      for (const d of item.stockDeductions) {
        const dq = round2(Number(d.qty) || 0);
        if (dq <= 0) continue;
        const rItem = (snap.retailItems || []).find(r =>
          (d.tierId && r.tierId === d.tierId) ||
          (d.tierName && String(r.name || '').trim().toLowerCase() === String(d.tierName).trim().toLowerCase())
        );
        if (rItem) {
          rItem.stockLiters = Math.max(0, round2((Number(rItem.stockLiters) || 0) + direction * dq));
          rItem.retailValue = Math.round(rItem.stockLiters * (Number(rItem.pricePerLiter) || 0));
        }
      }
    } else {
      const fallbackLiters = item.mode === 'kg'
        ? round2((Number(item.qty) || 0) * DEFAULT_LITERS_PER_KG)
        : (Number(item.qty) || 0);
      const deltaQty = round2(Number(item.stockDeducted !== undefined ? item.stockDeducted : fallbackLiters) || 0);
      if (deltaQty <= 0) continue;
      const rItem = (snap.retailItems || []).find(r =>
        (item.tierId && r.tierId === item.tierId) ||
        (item.riceName && String(r.name || '').trim().toLowerCase() === String(item.riceName).trim().toLowerCase()) ||
        (Number(item.pricePerUnit) > 0 && (
          Math.round(Number(r.pricePerLiter) || 0) === Math.round(Number(item.pricePerUnit)) ||
          Math.round((Number(r.pricePerLiter) || 0) * DEFAULT_LITERS_PER_KG) === Math.round(Number(item.pricePerUnit))
        ))
      );
      if (rItem) {
        rItem.stockLiters = Math.max(0, round2((Number(rItem.stockLiters) || 0) + direction * deltaQty));
        rItem.stockKg = round2(rItem.stockLiters / DEFAULT_LITERS_PER_KG);
        rItem.retailValue = Math.round(rItem.stockLiters * (Number(rItem.pricePerLiter) || 0));
      }
    }
  }

  snap.totalBagsGirang = round2((snap.bagItems || []).reduce((s, b) => s + (Number(b.stockBags) || 0), 0));
  snap.totalBagsIcih = round2((snap.bagItems || []).reduce((s, b) => s + (Number(b.stockBagsIcih) || 0), 0));
  snap.totalBags = round2(snap.totalBagsGirang + snap.totalBagsIcih);
  snap.totalBagsGirangValue = Math.round((snap.bagItems || []).reduce((s, b) => s + (Number(b.girangValue) || 0), 0));
  snap.totalBagsIcihValue = Math.round((snap.bagItems || []).reduce((s, b) => s + (Number(b.icihValue) || 0), 0));
  snap.totalBagsValue = snap.totalBagsGirangValue + snap.totalBagsIcihValue;
  snap.totalLiters = round2((snap.retailItems || []).reduce((s, r) => s + (Number(r.stockLiters) || 0), 0));
  snap.totalRetailKg = round2(snap.totalLiters / DEFAULT_LITERS_PER_KG);
  snap.totalRetailValue = Math.round((snap.retailItems || []).reduce((s, r) => s + (Number(r.retailValue) || 0), 0));
  snap.totalStockValue = snap.totalBagsValue + snap.totalRetailValue;
  snap.updatedAt = getLocalTimeStr();
}

function computeStateFingerprint(s) {
  if (!s) return '';
  const bagsSig = (s.riceTypes || []).map(r => `${r.id}:${r.stockBags || 0}:${r.stockBagsIcih || 0}:${r.costPerBag || 0}:${r.sellPerBag || 0}`).join('|');
  const retailSig = (s.retailTiers || []).map(t => `${t.id}:${t.stockLiters || 0}:${t.pricePerLiter || 0}:${t.avgCostPerLiter || 0}`).join('|');
  const lastSaleId = (s.sales && s.sales[0]) ? s.sales[0].id : '';
  const lastCashId = (s.cashOuts && s.cashOuts[0]) ? s.cashOuts[0].id : '';
  const lastOpenId = (s.bagOpens && s.bagOpens[0]) ? s.bagOpens[0].id : '';
  const reqSig = (s.stockCashRequests || []).map(r => `${r.id}:${r.status}`).join('|');
  return [
    bagsSig,
    retailSig,
    (s.sales || []).length,
    lastSaleId,
    (s.cashOuts || []).length,
    lastCashId,
    (s.bagOpens || []).length,
    lastOpenId,
    (s.purchases || []).length,
    (s.icihTransfers || []).length,
    (s.icihPayments || []).length,
    reqSig
  ].join('#');
}

let liveSyncIntervalId = null;
let isSyncingState = false;
let lastStateFingerprint = '';
const seenOwnerPermModalIds = new Set();
const seenKasirDecisionIds = new Set();
const seenSaleIds = new Set();
let salesWatcherInitialized = false;

function loadLocalCache() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.riceTypes)) {
        const def = JSON.parse(JSON.stringify(DEFAULT_STATE));
        return {
          ...def,
          ...parsed,
          riceTypes: parsed.riceTypes.map(r => {
            const kg = Math.max(0.1, round2(Number(r.kgPerBag) || DEFAULT_KG_PER_BAG));
            return {
              ...r,
              kgPerBag: kg,
              litersPerKg: DEFAULT_LITERS_PER_KG,
              litersPerBag: round2(kg * DEFAULT_LITERS_PER_KG),
              stockBags: Math.max(0, round2(Number(r.stockBags) || 0)),
              stockBagsIcih: Math.max(0, round2(Number(r.stockBagsIcih) || 0))
            };
          }),
          retailTiers: Array.isArray(parsed.retailTiers) && parsed.retailTiers.length > 0
            ? parsed.retailTiers.map(normalizeRetailTierClient)
            : def.retailTiers.map(normalizeRetailTierClient),
          sales: Array.isArray(parsed.sales) ? parsed.sales : [],
          purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
          bagOpens: Array.isArray(parsed.bagOpens) ? parsed.bagOpens : [],
          icihTransfers: Array.isArray(parsed.icihTransfers) ? parsed.icihTransfers : [],
          icihPayments: Array.isArray(parsed.icihPayments) ? parsed.icihPayments : [],
          cashOuts: Array.isArray(parsed.cashOuts) ? parsed.cashOuts : [],
          stockCashRequests: Array.isArray(parsed.stockCashRequests) ? parsed.stockCashRequests : [],
          dailyCashOpenings: parsed.dailyCashOpenings || {},
          dailyStockSnapshots: parsed.dailyStockSnapshots || {}
        };
      }
    }
  } catch (e) {
    console.warn('Gagal baca cache lokal:', e);
  }
  return JSON.parse(JSON.stringify(DEFAULT_STATE));
}

function setConnectionStatus(online) {
  isServerOnline = online;
  const pill = document.getElementById('connectionPill');
  const txt = document.getElementById('connectionText');
  if (online) {
    pill.classList.remove('offline');
    txt.textContent = 'Server';
  } else {
    pill.classList.add('offline');
    txt.textContent = 'Offline';
  }
}

// =============================================================================
// API LAYER (Server Node.js dengan fallback otomatis ke localStorage)
// =============================================================================
async function apiFetch(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (authToken) {
    headers.Authorization = 'Bearer ' + authToken;
  }
  const res = await fetch(url, {
    ...options,
    headers
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== '/api/auth/login' && url !== '/api/auth/me') {
    logoutUser(true);
    throw new Error(data.error || 'Sesi login berakhir, silakan masuk kembali');
  }
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

async function syncStateFromServer(options = {}) {
  if (!currentUser) return;
  const silent = Boolean(options.silent);
  const preserveForms = Boolean(options.preserveForms || silent);
  if (silent && isSyncingState) return;
  isSyncingState = true;

  try {
    if (forceOfflineMode) {
      const nextState = loadLocalCache();
      const nextFp = computeStateFingerprint(nextState);
      state = nextState;
      processSyncedSalesForCoinAlert(state.sales);
      setConnectionStatus(false);
      managedUsers = loadLocalUsers().map(u => ({ id: u.id, username: u.username, role: u.role, label: u.label }));
      if (!state.retailTiers.some(t => t.id === selectedRetailTierId) && state.retailTiers[0]) {
        selectedRetailTierId = state.retailTiers[0].id;
      }
      if (!silent || nextFp !== lastStateFingerprint) {
        lastStateFingerprint = nextFp;
        if (!silent) {
          renderPrinterStatusUI();
          applyRoleUI();
        }
        if (preserveForms) refreshLiveDashboardViews();
        else refreshAllViews();
      }
      return;
    }

    try {
      const data = await apiFetch('/api/state');
      const def = JSON.parse(JSON.stringify(DEFAULT_STATE));
      const nextState = {
        version: 5,
        storeName: data.storeName || 'DUTA BERAS SRIKANDI',
        riceTypes: Array.isArray(data.riceTypes) ? data.riceTypes.map(r => ({ ...r, stockBags: Math.max(0, round2(Number(r.stockBags) || 0)), stockBagsIcih: Math.max(0, round2(Number(r.stockBagsIcih) || 0)) })) : [],
        retailTiers: Array.isArray(data.retailTiers) && data.retailTiers.length > 0
          ? data.retailTiers.map(normalizeRetailTierClient)
          : def.retailTiers.map(normalizeRetailTierClient),
        sales: Array.isArray(data.sales) ? data.sales : [],
        purchases: Array.isArray(data.purchases) ? data.purchases : [],
        bagOpens: Array.isArray(data.bagOpens) ? data.bagOpens : [],
        icihTransfers: Array.isArray(data.icihTransfers) ? data.icihTransfers : [],
        icihPayments: Array.isArray(data.icihPayments) ? data.icihPayments : [],
        cashOuts: Array.isArray(data.cashOuts) ? data.cashOuts : [],
        stockCashRequests: Array.isArray(data.stockCashRequests) ? data.stockCashRequests : [],
        dailyCashOpenings: data.dailyCashOpenings || {},
        dailyStockSnapshots: data.dailyStockSnapshots || {}
      };
      const nextFp = computeStateFingerprint(nextState);
      state = nextState;
      if (data.currentUser) currentUser = data.currentUser;
      processSyncedSalesForCoinAlert(state.sales);
      if (Array.isArray(data.users)) managedUsers = data.users;
      setConnectionStatus(true);
      // Hanya timpa cache lokal jika Owner agar data modal tidak tertimpa nilai 0 dari mode kasir
      if (isOwnerUser()) saveLocalCache();

      if (!state.retailTiers.some(t => t.id === selectedRetailTierId) && state.retailTiers[0]) {
        selectedRetailTierId = state.retailTiers[0].id;
      }

      if (!silent) {
        detectServerPrinters();
        applyRoleUI();
      }

      if (!silent || nextFp !== lastStateFingerprint) {
        lastStateFingerprint = nextFp;
        if (preserveForms) refreshLiveDashboardViews();
        else refreshAllViews();
      }
    } catch (err) {
      if (!currentUser || silent) return;
      setConnectionStatus(false);
      state = loadLocalCache();
      processSyncedSalesForCoinAlert(state.sales);
      lastStateFingerprint = computeStateFingerprint(state);
      managedUsers = loadLocalUsers().map(u => ({ id: u.id, username: u.username, role: u.role, label: u.label }));
      if (!state.retailTiers.some(t => t.id === selectedRetailTierId) && state.retailTiers[0]) {
        selectedRetailTierId = state.retailTiers[0].id;
      }
      renderPrinterStatusUI();
      applyRoleUI();
      refreshAllViews();
    }
  } finally {
    isSyncingState = false;
  }
}

let liveSyncTickCount = 0;

function startOwnerBgSyncWorker() {
  stopOwnerBgSyncWorker();
  if (!isOwnerUser()) return;
  try {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return;
    const workerSrc = [
      'let timer = null;',
      'self.onmessage = function(e) {',
      "  if (e.data && e.data.cmd === 'start') {",
      '    clearInterval(timer);',
      '    const ms = Math.max(2000, Number(e.data.intervalMs) || 3000);',
      "    timer = setInterval(function(){ self.postMessage('tick'); }, ms);",
      "  } else if (e.data && e.data.cmd === 'stop') {",
      '    clearInterval(timer); timer = null;',
      '  }',
      '};'
    ].join('\n');
    const blob = new Blob([workerSrc], { type: 'application/javascript' });
    const wUrl = URL.createObjectURL(blob);
    ownerBgSyncWorker = new Worker(wUrl);
    ownerBgSyncWorker._blobUrl = wUrl;
    ownerBgSyncWorker.onmessage = () => {
      if (!currentUser || !isOwnerUser()) return;
      syncStateFromServer({ silent: true, preserveForms: true });
    };
    ownerBgSyncWorker.postMessage({ cmd: 'start', intervalMs: 3000 });
  } catch (e) {
    ownerBgSyncWorker = null;
  }
}

function stopOwnerBgSyncWorker() {
  if (ownerBgSyncWorker) {
    try { ownerBgSyncWorker.postMessage({ cmd: 'stop' }); } catch (e) {}
    try { ownerBgSyncWorker.terminate(); } catch (e) {}
    if (ownerBgSyncWorker._blobUrl) {
      try { URL.revokeObjectURL(ownerBgSyncWorker._blobUrl); } catch (e) {}
    }
    ownerBgSyncWorker = null;
  }
}

function startLiveStateSync() {
  stopLiveStateSync();
  liveSyncTickCount = 0;
  // Khusus Owner: gunakan Web Worker timer agar sinkronisasi tetap berjalan lancar tiap 3 detik saat buka aplikasi lain di HP
  if (isOwnerUser()) {
    startOwnerBgSyncWorker();
  }
  liveSyncIntervalId = setInterval(() => {
    if (!currentUser) return;
    // Jika Owner sudah dipantau oleh Web Worker aktif, tidak perlu menggandakan polling saat layar terlihat
    if (isOwnerUser() && ownerBgSyncWorker) return;
    liveSyncTickCount++;
    const isHidden = document.visibilityState !== 'visible';
    if (isHidden) {
      if (!isOwnerUser() || (liveSyncTickCount % 2 !== 0)) return;
    }
    syncStateFromServer({ silent: true, preserveForms: true });
  }, 3000);
}

function stopLiveStateSync() {
  stopOwnerBgSyncWorker();
  if (liveSyncIntervalId) {
    clearInterval(liveSyncIntervalId);
    liveSyncIntervalId = null;
  }
}

// =============================================================================
// MULTI-AKUN: LOGIN, LOGOUT, HAK AKSES KASIR / OWNER, & KELOLA AKUN
// =============================================================================
function showLoginScreen(errorMsg = '') {
  document.body.classList.add('is-logged-out');
  document.getElementById('appShell')?.classList.add('hidden');
  document.getElementById('loginScreen')?.classList.remove('hidden');
  const errEl = document.getElementById('loginError');
  if (errEl) {
    if (errorMsg) {
      errEl.textContent = errorMsg;
      errEl.classList.remove('hidden');
    } else {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
  }
  setTimeout(() => {
    const uEl = document.getElementById('loginUsername');
    if (uEl && !uEl.value) uEl.focus();
  }, 50);
}

function toggleLoginPasswordVisibility() {
  const pw = document.getElementById('loginPassword');
  const btn = document.getElementById('btnToggleLoginPw');
  if (!pw) return;
  const isHidden = pw.type === 'password';
  pw.type = isHidden ? 'text' : 'password';
  if (btn) btn.textContent = isHidden ? '🙈' : '👁️';
}

async function handleLoginSubmit(event) {
  if (event) event.preventDefault();
  unlockCoinAudio();
  const username = (document.getElementById('loginUsername')?.value || '').trim();
  const password = document.getElementById('loginPassword')?.value || '';
  const errEl = document.getElementById('loginError');
  const btn = document.getElementById('btnLoginSubmit');

  if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
  if (!username || !password) {
    showLoginScreen('Username dan password wajib diisi!');
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = '⏳ Memeriksa akun...'; }

  try {
    let loggedInUser = null;
    let loggedInToken = null;
    let serverAuthTried = false;

    if (!forceOfflineMode) {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        serverAuthTried = true;
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showLoginScreen(data.error || 'Username atau password salah!');
          return;
        }
        loggedInToken = data.token;
        loggedInUser = data.user;
      } catch (networkErr) {
        // Server tidak aktif -> fallback verifikasi offline localStorage
        serverAuthTried = false;
      }
    }

    if (!serverAuthTried) {
      const users = loadLocalUsers();
      const found = users.find(u => u.username.toLowerCase() === username.toLowerCase());
      const expected = hashLocalPassword(found ? found.username : username, password);
      if (!found || found.passwordHash !== expected) {
        showLoginScreen('Username atau password salah!');
        return;
      }
      loggedInUser = { id: found.id, username: found.username, role: found.role, label: found.label };
      loggedInToken = 'offline_' + found.id;
    }

    authToken = loggedInToken;
    currentUser = loggedInUser;
    saveAuthSession({ token: authToken, user: currentUser, mode: serverAuthTried ? 'server' : 'offline' });

    const pwEl = document.getElementById('loginPassword');
    if (pwEl) { pwEl.value = ''; pwEl.type = 'password'; }
    const tog = document.getElementById('btnToggleLoginPw');
    if (tog) tog.textContent = '👁️';

    await enterAuthenticatedApp();
    showToast(`Selamat datang, ${currentUser.username} (${currentUser.role === 'owner' ? 'Owner Toko' : 'Kasir'})!`);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🔐 MASUK APLIKASI'; }
  }
}

async function enterAuthenticatedApp() {
  document.body.classList.remove('is-logged-out');
  document.getElementById('loginScreen')?.classList.add('hidden');
  document.getElementById('appShell')?.classList.remove('hidden');
  applyRoleUI();
  switchTab(isOwnerUser() ? 'laporan' : 'kasir');
  await syncStateFromServer();
  startLiveStateSync();
}

function logoutUser(silent = false) {
  if (!silent && !confirm(`Keluar dari akun ${currentUser ? currentUser.username : ''}?`)) return;
  stopLiveStateSync();
  stopOwnerBackgroundKeepAlive();
  if (bgTestCountdownWorker) {
    try { bgTestCountdownWorker.terminate(); } catch (e) {}
    bgTestCountdownWorker = null;
  }
  authToken = null;
  currentUser = null;
  managedUsers = [];
  cart = [];
  lastStateFingerprint = '';
  seenOwnerPermModalIds.clear();
  seenKasirDecisionIds.clear();
  seenSaleIds.clear();
  salesWatcherInitialized = false;
  pendingCoinSoundReplay = false;
  selectedExpenseCat = 'operasional';
  saveAuthSession(null);
  closeAccountModal();
  document.getElementById('receiptModal')?.classList.add('hidden');
  document.getElementById('riceModal')?.classList.add('hidden');
  document.getElementById('manageRiceModal')?.classList.add('hidden');
  document.getElementById('manageTierModal')?.classList.add('hidden');
  document.getElementById('tierModal')?.classList.add('hidden');
  document.getElementById('cashOutModal')?.classList.add('hidden');
  document.getElementById('openBagEditModal')?.classList.add('hidden');
  document.getElementById('stockPermRequestModal')?.classList.add('hidden');
  document.getElementById('ownerStockPermModal')?.classList.add('hidden');
  document.getElementById('ownerAudioUnlockBanner')?.classList.add('hidden');
  showLoginScreen(silent ? 'Sesi login berakhir, silakan masuk kembali.' : '');
  if (!silent) showToast('Berhasil keluar dari akun');
}

function applyRoleUI() {
  if (!currentUser) return;
  const owner = isOwnerUser();

  const iconEl = document.getElementById('headerAccountIcon');
  const nameEl = document.getElementById('headerAccountName');
  const roleEl = document.getElementById('headerAccountRoleBadge');
  if (iconEl) iconEl.textContent = owner ? '👑' : '👤';
  if (nameEl) nameEl.textContent = currentUser.username;
  if (roleEl) {
    roleEl.textContent = owner ? 'Owner Toko' : 'Kasir';
    roleEl.className = owner ? 'role-pill-owner' : 'role-pill-kasir';
  }

  // Navigasi:
  // - Akun Owner: menu Kasir tidak diperlukan (hanya Kas Keluar, Beli & Stok, Rekap & Laba)
  // - Akun Kasir: Kasir, Kas Keluar, Buka Karung & Pindah Warung Icih
  document.getElementById('bnav-kasir')?.classList.toggle('hidden', owner);
  document.getElementById('dnav-kasir')?.classList.toggle('hidden', owner);
  if (owner) {
    document.getElementById('view-kasir')?.classList.add('hidden');
  }
  document.getElementById('bnav-stok')?.classList.remove('hidden');
  document.getElementById('dnav-stok')?.classList.remove('hidden');
  const bnavStokLabel = document.getElementById('bnavStokLabel');
  if (bnavStokLabel) bnavStokLabel.textContent = owner ? 'Beli & Stok' : 'Stok & Icih';
  const dnavStok = document.getElementById('dnav-stok');
  if (dnavStok) dnavStok.textContent = owner ? '📦 Beli Supplier & Stok' : '🏪 Buka Karung & Icih';
  document.getElementById('bnav-laporan')?.classList.toggle('hidden', !owner);
  document.getElementById('dnav-laporan')?.classList.toggle('hidden', !owner);
  renderCoinSoundUI();

  // Header pulse: sembunyikan Laba & Nilai Stok Rp dari Kasir (Sisa Stok Fisik Karung & Beras Eceran tampil di semua akun)
  document.getElementById('pulseProfitItem')?.classList.toggle('hidden', !owner);
  document.getElementById('pulseStockItem')?.classList.remove('hidden');
  document.getElementById('pulseStockVal')?.classList.toggle('hidden', !owner);
  const pulseStockLbl = document.getElementById('pulseStockLabel');
  if (pulseStockLbl) pulseStockLbl.textContent = owner ? 'Sisa Stok Fisik & Nilai' : 'Sisa Stok Fisik';

  // Tab Kasir: sembunyikan Laba Kotor Item dari Kasir
  document.getElementById('kasirItemProfitWrap')?.classList.toggle('hidden', !owner);

  // Tab Kas Keluar: sembunyikan Perkiraan Laba Harian dari Kasir
  document.getElementById('kasProfitBanner')?.classList.toggle('hidden', !owner);

  // Tab Stok: Belanja Supplier, Nilai Stok Rp, & Tambah/Edit Master khusus Owner; Sisa Stok Fisik & Buka Karung terbuka untuk Kasir & Owner
  document.getElementById('buySupplierCard')?.classList.toggle('hidden', !owner);
  const stokKpi = document.getElementById('stokKpiValuation');
  if (stokKpi) {
    stokKpi.classList.remove('hidden');
    stokKpi.classList.toggle('kpi-grid-3', owner);
  }
  document.getElementById('stokSumTotalCard')?.classList.toggle('hidden', !owner);
  document.getElementById('icihWarungCard')?.classList.remove('hidden');
  document.getElementById('icihPaymentSection')?.classList.toggle('hidden', !owner);
  const icihBadge = document.getElementById('icihHeaderBadge');
  if (icihBadge) icihBadge.textContent = owner ? 'Spread Rp 5rb/Krg' : '2 Warung';
  document.getElementById('btnAddTier')?.classList.toggle('hidden', !owner);
  document.getElementById('btnAddRice')?.classList.toggle('hidden', !owner);

  if (!owner && currentTab === 'laporan') {
    switchTab('kasir');
  } else if (owner && currentTab === 'kasir') {
    switchTab('laporan');
  }
}

async function openAccountModal() {
  if (!currentUser) return;
  const owner = isOwnerUser();
  document.getElementById('accModalName').textContent = currentUser.username;
  const badge = document.getElementById('accModalRoleBadge');
  if (badge) {
    badge.textContent = owner ? '👑 Owner Toko' : '👤 Kasir';
    badge.className = owner ? 'role-pill-owner' : 'role-pill-kasir';
  }
  const info = document.getElementById('accModalAccessInfo');
  if (info) {
    info.textContent = owner
      ? 'Akses Owner Toko: Rekap & Laba, Beli & Stok, Kas Keluar, Pindah & Pembayaran Warung Icih, Backup, dan Kelola Akun (menu Kasir khusus akun Kasir).'
      : 'Akses Kasir: Kasir Penjualan, Kas Keluar (catat & edit), Buka Karung Eceran, dan Pindah Stok Karung ke Warung Icih/Empud.';
  }
  document.getElementById('accOldPw').value = '';
  document.getElementById('accNewPw').value = '';

  const ownerSec = document.getElementById('ownerUsersSection');
  if (ownerSec) ownerSec.classList.toggle('hidden', !owner);
  document.getElementById('ownerSettingsSection')?.classList.toggle('hidden', !owner);
  document.getElementById('ownerBackupSection')?.classList.toggle('hidden', !owner);
  document.getElementById('ownerCoinSoundSection')?.classList.toggle('hidden', !owner);

  renderPrinterStatusUI();
  renderCoinSoundUI();
  renderKasView();

  if (owner) {
    if (isServerOnline && !forceOfflineMode) {
      try {
        const res = await apiFetch('/api/users');
        managedUsers = res.users || [];
      } catch (e) {}
    } else {
      managedUsers = loadLocalUsers().map(u => ({ id: u.id, username: u.username, role: u.role, label: u.label }));
    }
    renderOwnerUsersList();
  }

  document.getElementById('accountModal').classList.remove('hidden');
}

function closeAccountModal() {
  document.getElementById('accountModal')?.classList.add('hidden');
}

function renderOwnerUsersList() {
  const listEl = document.getElementById('ownerUsersList');
  const countEl = document.getElementById('ownerUsersCount');
  if (!listEl) return;
  if (countEl) countEl.textContent = `${managedUsers.length} akun`;

  listEl.innerHTML = managedUsers.map(u => {
    const isSelf = currentUser && u.id === currentUser.id;
    const rolePill = u.role === 'owner'
      ? '<span class="role-pill-owner">👑 Owner</span>'
      : '<span class="role-pill-kasir">👤 Kasir</span>';
    return `
      <div class="item-row" style="padding:8px 10px;">
        <div style="min-width:0;flex:1;">
          <div class="item-title" style="font-size:13.5px;">
            ${escapeHtml(u.username)} ${rolePill} ${isSelf ? '<span class="badge badge-slate">Aktif</span>' : ''}
          </div>
          <div class="item-sub" style="font-size:11.5px;">${escapeHtml(u.label || '')}</div>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button type="button" onclick="resetAccountPassword('${escapeHtml(u.id)}', '${escapeHtml(u.username)}')" class="btn btn-soft btn-xs">🔑 Reset PW</button>
          ${isSelf ? '' : `<button type="button" onclick="deleteAccount('${escapeHtml(u.id)}', '${escapeHtml(u.username)}')" class="btn btn-danger-soft btn-xs">Hapus</button>`}
        </div>
      </div>
    `;
  }).join('');
}

async function saveOwnPassword() {
  const oldPassword = document.getElementById('accOldPw').value || '';
  const newPassword = document.getElementById('accNewPw').value || '';
  if (!oldPassword || newPassword.length < 4) {
    showToast('Password lama wajib diisi & password baru minimal 4 karakter!');
    return;
  }

  if (isServerOnline && !forceOfflineMode) {
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword, newPassword })
      });
    } catch (err) {
      showToast('Gagal ganti password: ' + err.message);
      return;
    }
  } else {
    const users = loadLocalUsers();
    const u = users.find(x => x.id === currentUser.id);
    if (!u || u.passwordHash !== hashLocalPassword(u.username, oldPassword)) {
      showToast('Password lama tidak sesuai!');
      return;
    }
    u.passwordHash = hashLocalPassword(u.username, newPassword);
    saveLocalUsers(users);
  }

  document.getElementById('accOldPw').value = '';
  document.getElementById('accNewPw').value = '';
  showToast('✅ Password berhasil diperbarui!');
}

async function createNewAccount() {
  if (!isOwnerUser()) return;
  const username = (document.getElementById('newUserUsername').value || '').trim();
  const password = document.getElementById('newUserPassword').value || '';
  const role = document.getElementById('newUserRole').value === 'owner' ? 'owner' : 'kasir';
  const label = (document.getElementById('newUserLabel').value || '').trim() || (role === 'owner' ? 'Owner Toko' : 'Kasir');

  if (username.length < 2) { showToast('Username minimal 2 karakter!'); return; }
  if (password.length < 4) { showToast('Password minimal 4 karakter!'); return; }

  if (isServerOnline && !forceOfflineMode) {
    try {
      const res = await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({ username, password, role, label })
      });
      managedUsers = res.users || [];
    } catch (err) {
      showToast('Gagal tambah akun: ' + err.message);
      return;
    }
  } else {
    const users = loadLocalUsers();
    if (users.some(u => u.username.toLowerCase() === username.toLowerCase())) {
      showToast(`Username "${username}" sudah digunakan!`);
      return;
    }
    users.push({
      id: 'u_' + Date.now(),
      username,
      role,
      label,
      passwordHash: hashLocalPassword(username, password)
    });
    saveLocalUsers(users);
    managedUsers = users.map(u => ({ id: u.id, username: u.username, role: u.role, label: u.label }));
  }

  document.getElementById('newUserUsername').value = '';
  document.getElementById('newUserPassword').value = '';
  document.getElementById('newUserLabel').value = '';
  renderOwnerUsersList();
  showToast(`✅ Akun "${username}" berhasil ditambahkan!`);
}

async function resetAccountPassword(id, username) {
  if (!isOwnerUser()) return;
  const newPassword = prompt(`Masukkan password baru untuk akun "${username}" (minimal 4 karakter):`);
  if (newPassword === null) return;
  if (newPassword.length < 4) {
    showToast('Password baru minimal 4 karakter!');
    return;
  }

  if (isServerOnline && !forceOfflineMode) {
    try {
      const res = await apiFetch('/api/users/' + encodeURIComponent(id), {
        method: 'PUT',
        body: JSON.stringify({ password: newPassword })
      });
      managedUsers = res.users || managedUsers;
    } catch (err) {
      showToast('Gagal reset password: ' + err.message);
      return;
    }
  } else {
    const users = loadLocalUsers();
    const u = users.find(x => x.id === id);
    if (u) {
      u.passwordHash = hashLocalPassword(u.username, newPassword);
      saveLocalUsers(users);
    }
  }
  showToast(`🔑 Password akun "${username}" berhasil direset!`);
}

async function deleteAccount(id, username) {
  if (!isOwnerUser()) return;
  if (!confirm(`Hapus akun "${username}"?`)) return;

  if (isServerOnline && !forceOfflineMode) {
    try {
      const res = await apiFetch('/api/users/' + encodeURIComponent(id), { method: 'DELETE' });
      managedUsers = res.users || [];
    } catch (err) {
      showToast('Gagal hapus akun: ' + err.message);
      return;
    }
  } else {
    const users = loadLocalUsers();
    const target = users.find(u => u.id === id);
    if (target && target.role === 'owner' && users.filter(u => u.role === 'owner').length <= 1) {
      showToast('Minimal harus ada 1 akun Owner Toko!');
      return;
    }
    const next = users.filter(u => u.id !== id);
    saveLocalUsers(next);
    managedUsers = next.map(u => ({ id: u.id, username: u.username, role: u.role, label: u.label }));
  }
  renderOwnerUsersList();
  showToast(`Akun "${username}" dihapus`);
}

async function initAuthSession() {
  const saved = loadSavedAuthSession();
  if (forceOfflineMode) {
    if (saved && saved.user) {
      const users = loadLocalUsers();
      const found = users.find(u => u.id === saved.user.id || u.username.toLowerCase() === (saved.user.username || '').toLowerCase());
      if (found) {
        currentUser = { id: found.id, username: found.username, role: found.role, label: found.label };
        authToken = 'offline_' + found.id;
        await enterAuthenticatedApp();
        return;
      }
    }
    showLoginScreen();
    return;
  }

  // Cek apakah server aktif
  let serverReachable = false;
  try {
    const h = await fetch('/api/health');
    serverReachable = h.ok;
  } catch (e) {
    serverReachable = false;
  }

  if (serverReachable) {
    if (saved && saved.token && !String(saved.token).startsWith('offline_')) {
      authToken = saved.token;
      try {
        const me = await apiFetch('/api/auth/me');
        if (me && me.user) {
          currentUser = me.user;
          saveAuthSession({ token: authToken, user: currentUser, mode: 'server' });
          await enterAuthenticatedApp();
          return;
        }
      } catch (e) {
        authToken = null;
        saveAuthSession(null);
      }
    }
    showLoginScreen();
  } else {
    // Mode offline fallback
    if (saved && saved.user) {
      const users = loadLocalUsers();
      const found = users.find(u => u.id === saved.user.id || u.username.toLowerCase() === (saved.user.username || '').toLowerCase());
      if (found) {
        currentUser = { id: found.id, username: found.username, role: found.role, label: found.label };
        authToken = 'offline_' + found.id;
        await enterAuthenticatedApp();
        return;
      }
    }
    showLoginScreen();
  }
}

// =============================================================================
// DETEKSI & CETAK OTOMATIS PRINTER THERMAL (WINDOWS SERVER / BLUETOOTH / BROWSER)
// =============================================================================
function isThermalPrinterReady() {
  return Boolean(btPrinterChar || serverThermalPrinter || manualAutoPrint);
}

async function detectServerPrinters() {
  try {
    const info = await apiFetch('/api/printers');
    serverThermalPrinter = info.thermalInstalled ? info.detectedPrinter : null;
    serverPrintersList = Array.isArray(info.printers) ? info.printers : [];
  } catch (e) {
    serverThermalPrinter = null;
    serverPrintersList = [];
  }
  renderPrinterStatusUI();
}

function togglePrinterSettings() {
  const panel = document.getElementById('printerSettingsPanel');
  if (!panel) return;
  panel.classList.toggle('hidden');
  renderPrinterStatusUI();
}

function onToggleManualAutoPrint() {
  const chk = document.getElementById('chkManualAutoPrint');
  manualAutoPrint = Boolean(chk && chk.checked);
  try { localStorage.setItem('duta_beras_auto_print', manualAutoPrint ? 'true' : 'false'); } catch (e) {}
  renderPrinterStatusUI();
  showToast(manualAutoPrint
    ? `🖨️ Cetak otomatis aktif (${thermalSize})`
    : '💾 Mode simpan transaksi saja (tanpa cetak otomatis)');
}

function renderPrinterStatusUI() {
  const statusEl = document.getElementById('kasirPrinterStatusText');
  const subEl = document.getElementById('kasirPrinterStatusSub');
  const chk = document.getElementById('chkManualAutoPrint');
  const btBtn = document.getElementById('btnConnectBtPrinter');
  const prof = THERMAL_PROFILES[thermalSize] || THERMAL_PROFILES['58mm'];

  if (chk) chk.checked = manualAutoPrint;

  ['58mm', '80mm', '110mm'].forEach(sz => {
    const b = document.getElementById('btnKasirThermal' + sz.replace('mm', ''));
    if (b) b.className = sz === prof.id ? 'btn btn-brand btn-xs' : 'btn btn-soft btn-xs';
  });

  if (btBtn) {
    if (btPrinterChar) {
      btBtn.textContent = '🟢 BT Aktif';
      btBtn.className = 'btn btn-brand-soft btn-xs';
    } else {
      btBtn.textContent = '🔗 Bluetooth';
      btBtn.className = 'btn btn-soft btn-xs';
    }
  }

  if (!statusEl || !subEl) return;
  if (btPrinterChar) {
    statusEl.style.color = 'var(--brand-dark)';
    statusEl.textContent = `🟢 Printer Bluetooth Siap (${btPrinterDevice?.name || 'Thermal'}) • ${prof.label}`;
    subEl.textContent = 'Klik Simpan → transaksi tersimpan & langsung cetak otomatis';
  } else if (serverThermalPrinter) {
    statusEl.style.color = 'var(--brand-dark)';
    statusEl.textContent = `🟢 Printer Terinstal: ${serverThermalPrinter} • ${prof.label}`;
    subEl.textContent = 'Klik Simpan → transaksi tersimpan & langsung print otomatis';
  } else if (manualAutoPrint) {
    statusEl.style.color = 'var(--brand-dark)';
    statusEl.textContent = `🟢 Cetak Otomatis Aktif (Browser) • ${prof.label}`;
    subEl.textContent = 'Klik Simpan → transaksi tersimpan & langsung buka cetak thermal';
  } else {
    statusEl.style.color = 'var(--text-soft)';
    statusEl.textContent = `⚪ Printer Thermal Belum Terinstal (${prof.label})`;
    subEl.textContent = 'Klik Simpan → cukup menyimpan transaksi saja';
  }
}

async function connectBluetoothThermalPrinter() {
  if (!navigator.bluetooth) {
    showToast('Browser ini belum mendukung Web Bluetooth. Gunakan Chrome di HP Android atau aktifkan printer via ⚙️.');
    return;
  }
  try {
    const optionalServices = [
      '000018f0-0000-1000-8000-00805f9b34fb',
      '0000ff00-0000-1000-8000-00805f9b34fb',
      '49535343-fe7d-4ae5-8fa9-9fafd205e455',
      'e7810a71-73ae-499d-8c15-faa9aef0c3f2'
    ];
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices
    });
    const server = await device.gatt.connect();
    let writableChar = null;
    for (const svcUuid of optionalServices) {
      try {
        const svc = await server.getPrimaryService(svcUuid);
        const chars = await svc.getCharacteristics();
        writableChar = chars.find(c => c.properties.write || c.properties.writeWithoutResponse);
        if (writableChar) break;
      } catch (e) {}
    }
    if (!writableChar) {
      throw new Error('Karakteristik cetak ESC/POS tidak ditemukan pada perangkat ini');
    }
    btPrinterDevice = device;
    btPrinterChar = writableChar;
    device.addEventListener('gattserverdisconnected', () => {
      btPrinterChar = null;
      renderPrinterStatusUI();
      showToast('Printer Bluetooth terputus');
    });
    renderPrinterStatusUI();
    showToast(`🟢 Terhubung ke printer ${device.name || 'Bluetooth Thermal'}!`);
  } catch (err) {
    if (err && err.name === 'NotFoundError') return; // user cancelled picker
    showToast('Gagal hubungkan Bluetooth: ' + (err.message || err));
  }
}

async function sendTextToBluetoothPrinter(text) {
  if (!btPrinterChar) throw new Error('Printer Bluetooth belum terhubung');
  const encoder = new TextEncoder();
  const initCmd = new Uint8Array([0x1B, 0x40]); // ESC @ init
  const bodyBytes = encoder.encode(text + '\n\n\n');
  const full = new Uint8Array(initCmd.length + bodyBytes.length);
  full.set(initCmd, 0);
  full.set(bodyBytes, initCmd.length);

  const chunkSize = 100;
  for (let i = 0; i < full.length; i += chunkSize) {
    const slice = full.slice(i, i + chunkSize);
    if (btPrinterChar.properties.writeWithoutResponse) {
      await btPrinterChar.writeValueWithoutResponse(slice);
    } else {
      await btPrinterChar.writeValue(slice);
    }
  }
}

function showLastSavedTxBanner(tx, statusMsg) {
  const bar = document.getElementById('lastSavedTxBar');
  const title = document.getElementById('lastSavedTxTitle');
  const sub = document.getElementById('lastSavedTxSub');
  if (!bar) return;
  bar.classList.remove('hidden');
  if (title) title.textContent = `✅ Transaksi #${String(tx.id || '').slice(-6)} (${formatRp(tx.total)}) tersimpan!`;
  if (sub) sub.textContent = statusMsg;
}

function openLastSavedReceipt() {
  if (!lastReceiptTx) return;
  openReceiptModalWithTx(lastReceiptTx);
}

// =============================================================================
// COMPUTATION ENGINE (REKAP HARIAN, POSISI STOK HARIAN & PERKIRAAN LABA)
// =============================================================================
function buildStockSnapshot(riceTypes, retailTiers) {
  let totalBagsGirang = 0;
  let totalBagsIcih = 0;
  let totalBags = 0;
  let totalLiters = 0;
  let totalBagsGirangValue = 0;
  let totalBagsIcihValue = 0;
  let totalBagsValue = 0;
  let totalRetailValue = 0;

  const bagItems = (riceTypes || []).map(r => {
    const kgPerBag = getKgPerBag(r);
    const litersPerBag = getLitersPerBag(r);
    const stockBags = round2(Number(r.stockBags) || 0);
    const stockBagsIcih = round2(Number(r.stockBagsIcih) || 0);
    const totalItemBags = round2(stockBags + stockBagsIcih);
    const costPerBag = Math.round(Number(r.costPerBag) || 0);
    const costPerLiter = litersPerBag > 0 ? Math.round(costPerBag / litersPerBag) : 0;
    const girangValue = Math.round(stockBags * costPerBag);
    const icihValue = Math.round(stockBagsIcih * costPerBag);
    const bagsValue = girangValue + icihValue;

    totalBagsGirang = round2(totalBagsGirang + stockBags);
    totalBagsIcih = round2(totalBagsIcih + stockBagsIcih);
    totalBags = round2(totalBags + totalItemBags);
    totalBagsGirangValue += girangValue;
    totalBagsIcihValue += icihValue;
    totalBagsValue += bagsValue;

    return {
      riceId: r.id,
      name: r.name,
      kgPerBag,
      litersPerBag,
      stockBags,
      stockBagsIcih,
      totalItemBags,
      costPerBag,
      costPerLiter,
      girangValue,
      icihValue,
      bagsValue
    };
  });

  const retailItems = (retailTiers || []).map(t => {
    const stockLiters = round2(Number(t.stockLiters) || 0);
    const pricePerLiter = Math.round(Number(t.pricePerLiter) || 0);
    const pricePerKg = Math.round(pricePerLiter * DEFAULT_LITERS_PER_KG);
    const avgCostPerLiter = Math.round(Number(t.avgCostPerLiter) || 0);
    const avgCostPerKg = Math.round(avgCostPerLiter * DEFAULT_LITERS_PER_KG);
    // Perkiraan nilai stok eceran berdasarkan harga jual per liter
    const retailValue = Math.round(stockLiters * pricePerLiter);

    totalLiters = round2(totalLiters + stockLiters);
    totalRetailValue += retailValue;

    return {
      tierId: t.id,
      name: t.name,
      pricePerLiter,
      pricePerKg,
      avgCostPerLiter,
      avgCostPerKg,
      stockLiters,
      stockKg: round2(stockLiters / DEFAULT_LITERS_PER_KG),
      retailValue,
      mixNotes: t.mixNotes || ''
    };
  });

  return {
    updatedAt: getLocalTimeStr(),
    totalBagsGirang,
    totalBagsIcih,
    totalBags,
    totalLiters,
    totalRetailKg: round2(totalLiters / DEFAULT_LITERS_PER_KG),
    totalBagsGirangValue: Math.round(totalBagsGirangValue),
    totalBagsIcihValue: Math.round(totalBagsIcihValue),
    totalBagsValue: Math.round(totalBagsValue),
    totalRetailValue: Math.round(totalRetailValue),
    totalStockValue: Math.round(totalBagsValue + totalRetailValue),
    bagItems,
    retailItems
  };
}

function getStockSnapshotForDate(dateStr) {
  const todayStr = getLocalDateStr();
  if (!dateStr || dateStr === todayStr) {
    return buildStockSnapshot(state.riceTypes, state.retailTiers);
  }
  return (state.dailyStockSnapshots && state.dailyStockSnapshots[dateStr]) || null;
}

function computeRecapForRecords(sales, purchases, cashOuts, openingCash = 0, label = '', bagOpens = []) {
  let omzet = 0;
  let omzetCash = 0;
  let omzetNonCash = 0;
  let totalCost = 0;
  let grossProfit = 0;
  let literSold = 0;
  let literOmzet = 0;
  let kgSold = 0;
  let kgOmzet = 0;
  let bagSold = 0;
  let bagOmzet = 0;
  const byRice = {};

  for (const tx of sales) {
    const tTotal = Number(tx.total) || 0;
    const tCost = Number(tx.totalCost) || 0;
    const tProfit = Number(tx.totalProfit) || 0;
    omzet += tTotal;
    totalCost += tCost;
    grossProfit += tProfit;

    if ((tx.paymentMethod || 'tunai') === 'tunai') {
      omzetCash += tTotal;
    } else {
      omzetNonCash += tTotal;
    }

    for (const item of (tx.items || [])) {
      const key = item.riceName || 'Lainnya';
      if (!byRice[key]) {
        byRice[key] = { name: key, liters: 0, kg: 0, bags: 0, omzet: 0, cost: 0, profit: 0 };
      }
      if (item.mode === 'karung') {
        bagSold = round2(bagSold + (Number(item.qty) || 0));
        bagOmzet += Number(item.subtotal) || 0;
        byRice[key].bags = round2(byRice[key].bags + (Number(item.qty) || 0));
      } else if (item.mode === 'kg') {
        kgSold = round2(kgSold + (Number(item.qty) || 0));
        kgOmzet += Number(item.subtotal) || 0;
        byRice[key].kg = round2(byRice[key].kg + (Number(item.qty) || 0));
      } else {
        literSold = round2(literSold + (Number(item.qty) || 0));
        literOmzet += Number(item.subtotal) || 0;
        byRice[key].liters = round2(byRice[key].liters + (Number(item.qty) || 0));
      }
      byRice[key].omzet += Number(item.subtotal) || 0;
      byRice[key].cost += Number(item.totalCost) || 0;
      byRice[key].profit += Number(item.profit) || 0;
    }
  }

  let purchaseBags = 0;
  let purchaseLiters = 0;
  let purchaseTotal = 0;
  for (const p of purchases) {
    purchaseBags = round2(purchaseBags + (Number(p.bags) || 0));
    purchaseLiters = round2(purchaseLiters + (Number(p.addedLiters) || 0));
    purchaseTotal += Number(p.totalBuy) || 0;
  }

  let operationalExpense = 0;
  let nonOperationalCashOut = 0;
  let totalCashOut = 0;
  const cashOutByCategory = {};

  for (const c of cashOuts) {
    const amt = Number(c.amount) || 0;
    totalCashOut += amt;
    const cat = getCategoryMeta(c.category);
    const affectsProfit = typeof c.affectsProfit === 'boolean' ? c.affectsProfit : cat.affectsProfit;

    if (affectsProfit) operationalExpense += amt;
    else nonOperationalCashOut += amt;

    if (!cashOutByCategory[cat.id]) {
      cashOutByCategory[cat.id] = { id: cat.id, label: cat.label, icon: cat.icon, affectsProfit, total: 0, count: 0 };
    }
    cashOutByCategory[cat.id].total += amt;
    cashOutByCategory[cat.id].count += 1;
  }

  const estimatedNetProfit = grossProfit - operationalExpense;
  const netCashFlow = omzetCash - totalCashOut;
  const estimatedDrawerCash = openingCash + omzetCash - totalCashOut;
  const profitMarginPct = omzet > 0 ? round2((estimatedNetProfit / omzet) * 100) : 0;

  return {
    label,
    salesCount: sales.length,
    purchasesCount: purchases.length,
    cashOutsCount: cashOuts.length,
    omzet: Math.round(omzet),
    omzetCash: Math.round(omzetCash),
    omzetNonCash: Math.round(omzetNonCash),
    totalCost: Math.round(totalCost),
    grossProfit: Math.round(grossProfit),
    operationalExpense: Math.round(operationalExpense),
    nonOperationalCashOut: Math.round(nonOperationalCashOut),
    totalCashOut: Math.round(totalCashOut),
    estimatedNetProfit: Math.round(estimatedNetProfit),
    profitMarginPct,
    openingCash: Math.round(openingCash),
    netCashFlow: Math.round(netCashFlow),
    estimatedDrawerCash: Math.round(estimatedDrawerCash),
    literSold,
    literOmzet: Math.round(literOmzet),
    kgSold,
    kgOmzet: Math.round(kgOmzet),
    retailLitersEquivalent: round2(literSold + (kgSold * DEFAULT_LITERS_PER_KG)),
    retailOmzet: Math.round(literOmzet + kgOmzet),
    bagSold,
    bagOmzet: Math.round(bagOmzet),
    purchaseBags,
    purchaseLiters,
    purchaseTotal: Math.round(purchaseTotal),
    bagOpensCount: bagOpens.length,
    openedBagsTotal: round2(bagOpens.reduce((s, b) => s + (Number(b.bags) || 0), 0)),
    openedLitersTotal: round2(bagOpens.reduce((s, b) => s + (Number(b.addedLiters) || 0), 0)),
    byRice: Object.values(byRice).sort((a, b) => b.omzet - a.omzet),
    cashOutByCategory: Object.values(cashOutByCategory).sort((a, b) => b.total - a.total)
  };
}

function computeDailyRecap(dateStr) {
  const sales = state.sales.filter(s => s.date === dateStr);
  const purchases = state.purchases.filter(p => p.date === dateStr);
  const bagOpens = (state.bagOpens || []).filter(b => b.date === dateStr);
  const cashOuts = state.cashOuts.filter(c => c.date === dateStr);
  const openingCash = Number((state.dailyCashOpenings || {})[dateStr]) || 0;
  return {
    date: dateStr,
    stockSnapshot: getStockSnapshotForDate(dateStr),
    ...computeRecapForRecords(sales, purchases, cashOuts, openingCash, formatDateId(dateStr), bagOpens)
  };
}

function getAllActiveDates() {
  const set = new Set([getLocalDateStr()]);
  state.sales.forEach(s => s.date && set.add(s.date));
  state.purchases.forEach(p => p.date && set.add(p.date));
  (state.bagOpens || []).forEach(b => b.date && set.add(b.date));
  state.cashOuts.forEach(c => c.date && set.add(c.date));
  Object.keys(state.dailyCashOpenings || {}).forEach(d => d && set.add(d));
  Object.keys(state.dailyStockSnapshots || {}).forEach(d => d && set.add(d));
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

function getFilteredPeriodData() {
  const todayStr = getLocalDateStr();
  const allBagOpens = state.bagOpens || [];
  if (reportMode === 'daily') {
    const sales = state.sales.filter(s => s.date === reportDate);
    const purchases = state.purchases.filter(p => p.date === reportDate);
    const bagOpens = allBagOpens.filter(b => b.date === reportDate);
    const cashOuts = state.cashOuts.filter(c => c.date === reportDate);
    const opening = Number((state.dailyCashOpenings || {})[reportDate]) || 0;
    const isToday = reportDate === todayStr;
    const label = `Rekap Harian — ${formatDateId(reportDate)}${isToday ? ' (Hari Ini)' : ''}`;
    return { sales, purchases, bagOpens, cashOuts, recap: computeRecapForRecords(sales, purchases, cashOuts, opening, label, bagOpens) };
  }

  if (reportMode === 'range') {
    const sDate = reportStartDate || todayStr;
    const eDate = reportEndDate || todayStr;
    const startStr = sDate <= eDate ? sDate : eDate;
    const endStr = sDate <= eDate ? eDate : sDate;
    const sales = state.sales.filter(s => s.date >= startStr && s.date <= endStr);
    const purchases = state.purchases.filter(p => p.date >= startStr && p.date <= endStr);
    const bagOpens = allBagOpens.filter(b => b.date >= startStr && b.date <= endStr);
    const cashOuts = state.cashOuts.filter(c => c.date >= startStr && c.date <= endStr);
    const label = `Rekap Rentang (${formatDateId(startStr, false)} – ${formatDateId(endStr)})`;
    return { sales, purchases, bagOpens, cashOuts, recap: computeRecapForRecords(sales, purchases, cashOuts, 0, label, bagOpens) };
  }

  if (reportMode === '7days') {
    const end = parseDateLocal(todayStr);
    const start = new Date(end);
    start.setDate(start.getDate() - 6);
    const startStr = getLocalDateStr(start);
    const sales = state.sales.filter(s => s.date >= startStr && s.date <= todayStr);
    const purchases = state.purchases.filter(p => p.date >= startStr && p.date <= todayStr);
    const bagOpens = allBagOpens.filter(b => b.date >= startStr && b.date <= todayStr);
    const cashOuts = state.cashOuts.filter(c => c.date >= startStr && c.date <= todayStr);
    const label = `Rekap 7 Hari Terakhir (${formatDateId(startStr, false)} – ${formatDateId(todayStr, false)})`;
    return { sales, purchases, bagOpens, cashOuts, recap: computeRecapForRecords(sales, purchases, cashOuts, 0, label, bagOpens) };
  }

  if (reportMode === 'month') {
    const ym = todayStr.slice(0, 7);
    const sales = state.sales.filter(s => (s.date || '').startsWith(ym));
    const purchases = state.purchases.filter(p => (p.date || '').startsWith(ym));
    const bagOpens = allBagOpens.filter(b => (b.date || '').startsWith(ym));
    const cashOuts = state.cashOuts.filter(c => (c.date || '').startsWith(ym));
    const monthName = parseDateLocal(todayStr).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    const label = `Rekap Bulan ${monthName}`;
    return { sales, purchases, bagOpens, cashOuts, recap: computeRecapForRecords(sales, purchases, cashOuts, 0, label, bagOpens) };
  }

  return {
    sales: state.sales,
    purchases: state.purchases,
    bagOpens: allBagOpens,
    cashOuts: state.cashOuts,
    recap: computeRecapForRecords(state.sales, state.purchases, state.cashOuts, 0, 'Rekap Keseluruhan Riwayat', allBagOpens)
  };
}

// =============================================================================
// SISTEM PENANGGALAN GLOBAL & JAM REAL-TIME
// =============================================================================
function toggleGlobalDateBar() {
  const bar = document.getElementById('globalDateBar');
  if (!bar) return;
  bar.classList.toggle('hidden');
  const inp = document.getElementById('activeDateInput');
  if (inp) inp.value = activeDate;
}

function togglePulseStrip() {
  const strip = document.getElementById('pulseStripWrap');
  const btn = document.getElementById('btnTogglePulse');
  if (!strip) return;
  const isHidden = strip.classList.toggle('hidden');
  if (btn) btn.textContent = isHidden ? '📊 Info ▾' : '📊 Info';
}

function syncAllDateInputs() {
  const todayStr = getLocalDateStr();
  const isToday = activeDate === todayStr;

  const hDate = document.getElementById('headerDate');
  if (hDate) {
    const shortLbl = parseDateLocal(activeDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    hDate.textContent = '📅 ' + shortLbl;
  }

  ['activeDateInput', 'kasirDateInput', 'kasDateInput', 'buyDateInput', 'openBagDateInput', 'icihTransferDateInput', 'icihPayDateInput'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = activeDate;
  });

  const banner = document.getElementById('backdateNoticeBar');
  const noticeText = document.getElementById('backdateNoticeText');
  if (banner) {
    banner.classList.toggle('hidden', isToday);
    if (!isToday && noticeText) {
      noticeText.textContent = `📅 Tanggal Aktif: ${formatDateId(activeDate)} (Bukan Hari Ini)`;
    }
  }
}

function setGlobalActiveDate(dateStr, announce = false) {
  const next = dateStr || getLocalDateStr();
  activeDate = next;
  kasDate = next;
  reportDate = next;
  syncAllDateInputs();
  renderHeaderPulse();
  renderKasView();
  renderOpenBagTodayHistory();
  renderIcihSection();
  renderReportView();
  if (announce) {
    const isToday = next === getLocalDateStr();
    showToast(isToday ? '📅 Kembali ke tanggal Hari Ini' : `📅 Tanggal aktif: ${formatDateId(next)}`);
  }
}

function onGlobalDateChange() {
  const val = document.getElementById('activeDateInput')?.value;
  if (val) setGlobalActiveDate(val, true);
}

function shiftActiveDate(days) {
  const d = parseDateLocal(activeDate);
  d.setDate(d.getDate() + days);
  setGlobalActiveDate(getLocalDateStr(d), true);
}

function setActiveDateToday() {
  setGlobalActiveDate(getLocalDateStr(), true);
  const bar = document.getElementById('globalDateBar');
  if (bar) bar.classList.add('hidden');
}

function onFormDateChange(inputId) {
  const val = document.getElementById(inputId)?.value;
  if (!val) return;
  setGlobalActiveDate(val, false);
}

function startLiveClock() {
  function tick() {
    const now = new Date();
    const clockEl = document.getElementById('headerClock');
    if (clockEl) {
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      clockEl.textContent = `${hh}:${mm}`;
    }
    const sysToday = getLocalDateStr(now);
    if (sysToday !== lastSystemToday) {
      const wasFollowingToday = activeDate === lastSystemToday;
      lastSystemToday = sysToday;
      if (wasFollowingToday) {
        setGlobalActiveDate(sysToday, false);
        showToast('📅 Hari berganti: ' + formatDateId(sysToday));
      }
    }
  }
  tick();
  setInterval(tick, 1000);
}

// =============================================================================
// HEADER PULSE & TAB NAVIGATION
// =============================================================================
function renderHeaderPulse() {
  const todayStr = getLocalDateStr();
  const displayDate = activeDate || todayStr;
  const isToday = displayDate === todayStr;
  const dayRecap = computeDailyRecap(displayDate);
  const stockSnap = getStockSnapshotForDate(displayDate) || buildStockSnapshot(state.riceTypes, state.retailTiers);

  const omzetLbl = document.getElementById('pulseOmzetLabel');
  const kasLbl = document.getElementById('pulseCashOutLabel');
  if (omzetLbl) omzetLbl.textContent = isToday ? 'Omzet Hari Ini' : `Omzet (${formatDateId(displayDate, false)})`;
  if (kasLbl) kasLbl.textContent = isToday ? 'Kas Keluar Hari Ini' : 'Kas Keluar';

  document.getElementById('pulseOmzet').textContent = formatRp(dayRecap.omzet);
  document.getElementById('pulseCashOut').textContent = formatRp(dayRecap.totalCashOut);
  const netEl = document.getElementById('pulseNetProfit');
  netEl.textContent = formatRp(dayRecap.estimatedNetProfit);
  netEl.className = 'pulse-val ' + (dayRecap.estimatedNetProfit < 0 ? 'rose' : 'amber');
  document.getElementById('pulseDrawer').textContent = formatRp(dayRecap.estimatedDrawerCash);

  const liveSnap = buildStockSnapshot(state.riceTypes, state.retailTiers);
  const stockValEl = document.getElementById('pulseStockVal');
  const stockQtyEl = document.getElementById('pulseStockQty');
  const stockRetailQtyEl = document.getElementById('pulseStockRetailQty');
  if (stockValEl) stockValEl.textContent = `Nilai: ${formatRp(liveSnap.totalStockValue)}`;
  if (stockQtyEl) stockQtyEl.textContent = `📦 Karung: ${formatNum(liveSnap.totalBags)} Krg (Girang: ${formatNum(liveSnap.totalBagsGirang)} • Icih: ${formatNum(liveSnap.totalBagsIcih)})`;
  if (stockRetailQtyEl) {
    const soldParts = [];
    if (dayRecap.literSold > 0) soldParts.push(`−${formatNum(dayRecap.literSold)} L`);
    if (dayRecap.kgSold > 0) soldParts.push(`−${formatNum(dayRecap.kgSold)} kg`);
    const soldNote = soldParts.length > 0 ? ` • Terjual: ${soldParts.join(' & ')}` : '';
    stockRetailQtyEl.textContent = `⚖️ Stok Beras Eceran: ${formatNum(liveSnap.totalLiters)} L (≈ ${formatNum(liveSnap.totalRetailKg)} kg)${soldNote}`;
  }

  // Perbarui kartu Sisa Stok Fisik 2 Warung di Tab Kasir
  const kBags = document.getElementById('kasirPhysBags');
  const kBagsSub = document.getElementById('kasirPhysBagsSub');
  const kLiters = document.getElementById('kasirPhysLiters');
  const kLitersSub = document.getElementById('kasirPhysLitersSub');
  const readyTierCount = (state.retailTiers || []).filter(t => (Number(t.stockLiters) || 0) > 0).length;
  if (kBags) kBags.textContent = `${formatNum(liveSnap.totalBags)} Karung`;
  if (kBagsSub) kBagsSub.textContent = `🏠 Girang: ${formatNum(liveSnap.totalBagsGirang)} Krg • 🏪 Icih: ${formatNum(liveSnap.totalBagsIcih)} Krg`;
  if (kLiters) kLiters.textContent = `${formatNum(liveSnap.totalLiters)} Liter`;
  if (kLitersSub) kLitersSub.textContent = `≈ ${formatNum(liveSnap.totalRetailKg)} kg • ${readyTierCount}/${(state.retailTiers || []).length} kotak isi`;
}

function switchTab(tab) {
  if (tab === 'laporan' && !isOwnerUser()) {
    showToast('🔒 Menu Rekap & Laba khusus Owner Toko');
    tab = 'kasir';
  }
  if (tab === 'kasir' && isOwnerUser()) {
    tab = 'laporan';
  }
  currentTab = tab;
  ['kasir', 'kas', 'stok', 'laporan'].forEach(id => {
    document.getElementById('view-' + id).classList.toggle('hidden', id !== tab);
    document.getElementById('bnav-' + id).classList.toggle('active', id === tab);
    document.getElementById('dnav-' + id).classList.toggle('active', id === tab);
  });

  if (tab === 'kasir') {
    populateRiceSelects();
    renderKasirRetailTiers();
    updateKasirCalc();
  } else if (tab === 'kas') {
    renderKasView();
  } else if (tab === 'stok') {
    populateRiceSelects();
    onBuyRiceChange();
    renderOpenBagBoard();
    updateOpenBagPreview();
    renderIcihSection();
    renderRetailTierList();
    renderRiceList();
  } else if (tab === 'laporan') {
    renderReportView();
  }
  if (currentUser) {
    syncStateFromServer({ silent: true, preserveForms: true });
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function refreshLiveDashboardViews() {
  renderHeaderPulse();
  renderStockCashPermissionsUI();
  populateRiceSelects();
  renderKasirRetailTiers();
  updateKasirCalc();
  renderCart();
  renderKasView();
  renderOpenBagBoard();
  updateOpenBagPreview();
  renderIcihSection();
  renderRetailTierList();
  renderRiceList();
  renderManageRiceModalList();
  renderManageTierModalList();
  renderReportView();
}

function refreshAllViews() {
  refreshLiveDashboardViews();
  onBuyRiceChange();
}

// =============================================================================
// TAB 1: KASIR PENJUALAN (ECER: TIPE HARGA MIX | KARUNG: PER JENIS BERAS)
// =============================================================================
function setSaleMode(mode) {
  saleMode = (mode === 'karung' || mode === 'kg') ? mode : 'liter';
  const btnLiter = document.getElementById('btnModeLiter');
  const btnKg = document.getElementById('btnModeKg');
  const btnKarung = document.getElementById('btnModeKarung');
  const title = document.getElementById('kasirFormTitle');
  const sub = document.getElementById('kasirFormSub');
  const badge = document.getElementById('kasirModeBadge');
  const qtyLabel = document.getElementById('kasirQtyLabel');
  const qtyUnit = document.getElementById('kasirQtyUnit');
  const qtyInput = document.getElementById('kasirQtyInput');
  const quickBtns = document.getElementById('quickQtyButtons');
  const tierWrap = document.getElementById('kasirRetailTierWrap');
  const karungWrap = document.getElementById('kasirKarungSelectWrap');
  const tierSelectLabel = document.getElementById('kasirTierSelectLabel');

  if (btnLiter) btnLiter.className = 'mode-card';
  if (btnKg) btnKg.className = 'mode-card';
  if (btnKarung) btnKarung.className = 'mode-card';

  if (saleMode === 'liter') {
    if (btnLiter) btnLiter.className = 'mode-card active-liter';
    title.textContent = 'Transaksi Ecer (Per Liter)';
    if (sub) sub.textContent = 'Pilih tipe harga eceran & jumlah liter (harga kg otomatis terkalibrasi)';
    badge.textContent = 'Mode Liter';
    badge.className = 'badge badge-amber';
    if (tierWrap) tierWrap.classList.remove('hidden');
    if (karungWrap) karungWrap.classList.add('hidden');
    if (tierSelectLabel) tierSelectLabel.textContent = 'Pilih Jenis Harga Eceran (Per Liter — Otomatis Kg)';
    qtyLabel.textContent = 'Jumlah Liter (Bulat: 1L, 2L, 3L, 4L, ...)';
    qtyUnit.textContent = 'Liter';
    qtyInput.value = '1';
    quickBtns.style.gridTemplateColumns = 'repeat(6, 1fr)';
    quickBtns.innerHTML = [1, 2, 3, 4, 5, 10].map(v =>
      `<button type="button" data-quick-qty="${v}" onclick="setQuickQty(${v})" class="btn btn-amber-soft btn-sm" style="padding:6px 4px;">${v}L</button>`
    ).join('');
  } else if (saleMode === 'kg') {
    if (btnKg) btnKg.className = 'mode-card active-kg';
    title.textContent = 'Transaksi Ecer (Per Kilogram)';
    if (sub) sub.textContent = 'Harga/kg & potongan stok otomatis dikalibrasi (1 kg = 1,25 Liter)';
    badge.textContent = 'Mode Kilo (Kg)';
    badge.className = 'badge badge-info';
    if (tierWrap) tierWrap.classList.remove('hidden');
    if (karungWrap) karungWrap.classList.add('hidden');
    if (tierSelectLabel) tierSelectLabel.textContent = 'Pilih Jenis Harga Eceran (Per Kg — Auto ×1,25)';
    qtyLabel.textContent = 'Jumlah Kilogram (Bulat: 1 kg, 2 kg, 3 kg, 5 kg, ...)';
    qtyUnit.textContent = 'Kg';
    qtyInput.value = '1';
    quickBtns.style.gridTemplateColumns = 'repeat(6, 1fr)';
    quickBtns.innerHTML = [1, 2, 3, 4, 5, 10].map(v =>
      `<button type="button" data-quick-qty="${v}" onclick="setQuickQty(${v})" class="btn btn-blue-soft btn-sm" style="padding:6px 2px;">${v}kg</button>`
    ).join('');
  } else {
    if (btnKarung) btnKarung.className = 'mode-card active-karung';
    title.textContent = 'Transaksi Grosir (Per Jenis Karung)';
    if (sub) sub.textContent = 'Pilih jenis beras karungan utuh & jumlah karung';
    badge.textContent = 'Mode Karung';
    badge.className = 'badge badge-brand';
    if (tierWrap) tierWrap.classList.add('hidden');
    if (karungWrap) karungWrap.classList.remove('hidden');
    qtyLabel.textContent = 'Jumlah Karung (Bulat: 1, 2, 3, 4, ...)';
    qtyUnit.textContent = 'Karung';
    qtyInput.value = '1';
    quickBtns.style.gridTemplateColumns = 'repeat(4, 1fr)';
    quickBtns.innerHTML = [1, 2, 3, 5].map(v =>
      `<button type="button" data-quick-qty="${v}" onclick="setQuickQty(${v})" class="btn btn-brand-soft btn-sm">${v} Krg</button>`
    ).join('');
  }
  renderKasirRetailTiers();
  updateKasirCalc();
}

function selectRetailTier(tierId) {
  selectedRetailTierId = tierId;
  renderKasirRetailTiers();
  updateKasirCalc();
}

function renderKasirRetailTiers() {
  const grid = document.getElementById('kasirRetailTierGrid');
  if (!grid) return;
  const tiers = state.retailTiers || [];
  if (tiers.length === 0) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:span 2;">Belum ada tipe harga eceran. Tambahkan di tab Beli & Stok.</div>';
    return;
  }
  if (!tiers.some(t => t.id === selectedRetailTierId)) {
    selectedRetailTierId = tiers[0].id;
  }
  const isKg = saleMode === 'kg';
  grid.innerHTML = tiers.map(t => {
    const isSel = t.id === selectedRetailTierId;
    const rawL = round2(Number(t.stockLiters) || 0);
    const inCartL = getCartQtyForTier(t.id);
    const remAfterCartL = Math.max(0, round2(rawL - inCartL));
    const remAfterCartKg = litersToKg(remAfterCartL);
    const isEmpty = remAfterCartL <= 0;
    const isLow = !isEmpty && remAfterCartL < 10;
    const stockClass = isEmpty ? 'empty' : (isLow ? 'low' : 'ok');
    const cleanName = String(t.name || '').trim();
    const noteText = t.mixNotes && t.mixNotes !== 'Siap diisi / mix karung' ? t.mixNotes : 'Kotak Eceran';
    const priceKg = getTierPricePerKg(t);

    const primaryPriceHtml = isKg
      ? `<span class="tier-card-price kg-price">${formatRp(priceKg)}<small>/kg</small></span><span class="tier-card-alt-price liter-alt">${formatRp(t.pricePerLiter)}/L</span>`
      : `<span class="tier-card-price">${formatRp(t.pricePerLiter)}<small>/L</small></span><span class="tier-card-alt-price">${formatRp(priceKg)}/kg</span>`;
    const primaryStockText = isKg ? `${formatNum(remAfterCartKg)} kg` : `${formatNum(remAfterCartL)} L`;
    const secondaryStockText = isKg ? `${formatNum(remAfterCartL)} L` : `≈ ${formatNum(remAfterCartKg)} kg`;
    const cartTagText = isKg ? `🛒 ${formatNum(litersToKg(inCartL))} kg` : `🛒 ${formatNum(inCartL)} L`;

    return `
      <button type="button" onclick="selectRetailTier('${escapeHtml(t.id)}')" class="tier-card ${isSel ? 'selected' : ''} ${isKg ? 'mode-kg' : ''} ${isEmpty ? 'empty-tier' : ''}">
        <span class="tier-row-radio">${isSel ? '✓' : ''}</span>
        <div class="tier-row-main">
          <div class="tier-row-title-line">
            ${primaryPriceHtml}
          </div>
          <div class="tier-card-note"><b>${escapeHtml(cleanName)}</b> • ${escapeHtml(noteText)}</div>
        </div>
        <div class="tier-row-right">
          <span class="tier-stock-pill ${stockClass}">${primaryStockText}</span>
          <span class="tier-card-sub-stock">${secondaryStockText}</span>
          ${inCartL > 0 ? `<span class="tier-cart-tag">${cartTagText}</span>` : ''}
        </div>
      </button>
    `;
  }).join('');
}

function jumpToStokSection(sectionId) {
  switchTab('stok');
  const el = document.getElementById(sectionId);
  if (el) {
    setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 70);
  }
}

function jumpToOpenBagForSelectedTier() {
  const tierId = selectedRetailTierId;
  switchTab('stok');
  const sel = document.getElementById('openBagTierSelect');
  if (sel && tierId) {
    sel.value = tierId;
    updateOpenBagPreview();
    renderOpenBagBoard();
  }
  const openBagCard = document.getElementById('openBagCard');
  if (openBagCard) {
    setTimeout(() => openBagCard.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }
  const tier = (state.retailTiers || []).find(t => t.id === tierId);
  if (tier) showToast(`Pilih karung yang mau dibuka ke ${tier.name}`);
}

function sanitizeKasirQtyInput(finalize = false) {
  const input = document.getElementById('kasirQtyInput');
  if (!input) return;
  const digitsOnly = String(input.value || '').replace(/[^0-9]/g, '').replace(/^0+/, '');
  if (digitsOnly === '') {
    input.value = finalize ? '1' : '';
    return;
  }
  input.value = digitsOnly;
}

function getKasirIntQty() {
  const raw = String(document.getElementById('kasirQtyInput')?.value || '').replace(/[^0-9]/g, '');
  const n = parseInt(raw, 10);
  return Number.isInteger(n) && n >= 1 ? n : 0;
}

function stepKasirQty(delta) {
  const input = document.getElementById('kasirQtyInput');
  const cur = getKasirIntQty() || 1;
  input.value = String(Math.max(1, cur + delta));
  updateKasirCalc();
}

function setQuickQty(val) {
  const input = document.getElementById('kasirQtyInput');
  input.value = String(Math.max(1, parseInt(val, 10) || 1));
  updateKasirCalc();
}

function highlightQuickQtyButtons(activeQty) {
  const btns = document.querySelectorAll('#quickQtyButtons [data-quick-qty]');
  btns.forEach(btn => {
    const val = parseInt(btn.getAttribute('data-quick-qty'), 10);
    const isActive = val === activeQty;
    if (saleMode === 'liter') {
      btn.className = isActive ? 'btn btn-amber btn-sm' : 'btn btn-amber-soft btn-sm';
      btn.style.padding = '6px 4px';
    } else if (saleMode === 'kg') {
      btn.className = isActive ? 'btn btn-blue btn-sm' : 'btn btn-blue-soft btn-sm';
      btn.style.padding = '6px 2px';
    } else {
      btn.className = isActive ? 'btn btn-brand btn-sm' : 'btn btn-brand-soft btn-sm';
      btn.style.padding = '';
    }
  });
}

function populateRiceSelects() {
  const kSel = document.getElementById('kasirRiceSelect');
  const bSel = document.getElementById('buyRiceSelect');
  const oSel = document.getElementById('openBagRiceSelect');
  const tSel = document.getElementById('openBagTierSelect');
  const itSel = document.getElementById('icihTransferRiceSelect');
  const ipSel = document.getElementById('icihPayRiceSelect');
  const prevK = kSel ? kSel.value : '';
  const prevB = bSel ? bSel.value : '';
  const prevO = oSel ? oSel.value : '';
  const prevT = tSel ? tSel.value : '';
  const prevIT = itSel ? itSel.value : '';
  const prevIP = ipSel ? ipSel.value : '';

  const html = state.riceTypes.map(r =>
    `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}</option>`
  ).join('');

  if (kSel) kSel.innerHTML = html || '<option value="">Belum ada jenis beras</option>';
  if (bSel) bSel.innerHTML = (html || '') + '<option value="__NEW__">➕ Jenis Beras Baru (Ketik di kolom bawah)</option>';
  if (oSel) oSel.innerHTML = html || '<option value="">Belum ada jenis beras</option>';
  if (itSel) {
    itSel.innerHTML = state.riceTypes.map(r =>
      `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)} (Girang: ${formatNum(r.stockBags || 0)} Krg • Icih: ${formatNum(r.stockBagsIcih || 0)} Krg)</option>`
    ).join('') || '<option value="">Belum ada jenis beras</option>';
  }
  if (ipSel) {
    ipSel.innerHTML = state.riceTypes.map(r =>
      `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)} (Stok Warung Icih: ${formatNum(r.stockBagsIcih || 0)} Krg)</option>`
    ).join('') || '<option value="">Belum ada jenis beras</option>';
  }

  if (tSel) {
    const tierHtml = (state.retailTiers || []).map(t =>
      `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} — ${formatRp(t.pricePerLiter)}/L (Kotak: ${formatNum(t.stockLiters)} L)</option>`
    ).join('');
    tSel.innerHTML = tierHtml || '<option value="">Belum ada kotak tipe harga</option>';
    if (prevT && (state.retailTiers || []).some(t => t.id === prevT)) tSel.value = prevT;
  }

  if (kSel && prevK && state.riceTypes.some(r => r.id === prevK)) kSel.value = prevK;
  if (bSel && (prevB === '__NEW__' || (prevB && state.riceTypes.some(r => r.id === prevB)))) bSel.value = prevB;
  if (oSel && prevO && state.riceTypes.some(r => r.id === prevO)) oSel.value = prevO;
  if (itSel && prevIT && state.riceTypes.some(r => r.id === prevIT)) itSel.value = prevIT;
  if (ipSel) {
    if (prevIP && state.riceTypes.some(r => r.id === prevIP)) {
      ipSel.value = prevIP;
    } else {
      const withIcihStock = state.riceTypes.find(r => (Number(r.stockBagsIcih) || 0) > 0);
      if (withIcihStock) ipSel.value = withIcihStock.id;
    }
  }
}

function updateKasirCalc() {
  const qty = getKasirIntQty();
  highlightQuickQtyButtons(qty);

  const subEl = document.getElementById('kasirItemSubtotal');
  const profEl = document.getElementById('kasirItemProfit');
  const convInfoEl = document.getElementById('kasirItemConvInfo');
  const quickOpenBar = document.getElementById('kasirQuickOpenBagBar');
  const quickOpenText = document.getElementById('kasirQuickOpenBagText');

  if (saleMode === 'liter' || saleMode === 'kg') {
    const isKg = saleMode === 'kg';
    const tier = (state.retailTiers || []).find(t => t.id === selectedRetailTierId) || (state.retailTiers || [])[0];
    const tierInfo = document.getElementById('kasirTierStockInfo');
    const lowTierBadge = document.getElementById('kasirLowTierBadge');

    if (!tier) {
      if (tierInfo) tierInfo.innerHTML = '<span>Kotak: -</span><span>Harga: -</span>';
      if (lowTierBadge) lowTierBadge.classList.add('hidden');
      if (quickOpenBar) quickOpenBar.classList.add('hidden');
      if (convInfoEl) convInfoEl.textContent = 'Kalibrasi otomatis: 1 kg = 1,25 Liter';
      subEl.textContent = 'Rp 0';
      profEl.textContent = 'Rp 0';
      return;
    }

    const rawStockL = round2(Number(tier.stockLiters) || 0);
    const inCartL = getCartQtyForTier(tier.id);
    const remAfterCartL = Math.max(0, round2(rawStockL - inCartL));
    const remAfterCartKg = litersToKg(remAfterCartL);
    const sellableL = Math.floor(remAfterCartL);
    const sellableKg = Math.floor(remAfterCartKg);
    const isLow = sellableL < 10;
    if (lowTierBadge) lowTierBadge.classList.toggle('hidden', !isLow);

    const owner = isOwnerUser();
    const priceL = Math.round(Number(tier.pricePerLiter) || 0);
    const priceKg = getTierPricePerKg(tier);
    const costL = Math.round(Number(tier.avgCostPerLiter) || 0);
    const costKg = getTierCostPerKg(tier);
    const unitPrice = isKg ? priceKg : priceL;
    const unitCost = isKg ? costKg : costL;
    const subtotal = Math.round(qty * unitPrice);
    const profit = Math.round(qty * (unitPrice - unitCost));
    const cartNote = inCartL > 0 ? ` (di keranjang ${formatNum(inCartL)} L)` : '';

    if (tierInfo) {
      if (isKg) {
        tierInfo.innerHTML = owner
          ? `<span>Kotak Siap: <b>${formatNum(remAfterCartKg)} kg</b> (${formatNum(remAfterCartL)} L)${cartNote} • Modal ≈ <b>${formatRp(costKg)}/kg</b></span><span style="color:#0369a1;">Jual ${formatRp(priceKg)}/kg (${formatRp(priceL)}/L)</span>`
          : `<span>Kotak Siap: <b>${formatNum(remAfterCartKg)} kg</b> (${formatNum(remAfterCartL)} L)${cartNote}</span><span style="color:#0369a1;">Jual ${formatRp(priceKg)}/kg (${formatRp(priceL)}/L)</span>`;
      } else {
        tierInfo.innerHTML = owner
          ? `<span>Kotak Siap: <b>${formatNum(remAfterCartL)} L</b> (≈ ${formatNum(remAfterCartKg)} kg)${cartNote} • Modal Mix ≈ <b>${formatRp(costL)}/L</b></span><span style="color:var(--accent-dark);">Jual ${formatRp(priceL)}/L (${formatRp(priceKg)}/kg)</span>`
          : `<span>Kotak Siap: <b>${formatNum(remAfterCartL)} L</b> (≈ ${formatNum(remAfterCartKg)} kg)${cartNote}</span><span style="color:var(--accent-dark);">Jual ${formatRp(priceL)}/L (${formatRp(priceKg)}/kg)</span>`;
      }
    }
    subEl.textContent = formatRp(subtotal);
    profEl.textContent = formatRp(profit);

    if (convInfoEl) {
      if (isKg) {
        const litersUsed = kgToLiters(qty);
        convInfoEl.textContent = `⚖️ ${formatNum(qty)} kg = ${formatNum(litersUsed)} Liter (stok kotak dipotong ${formatNum(litersUsed)} L) • ${formatRp(priceKg)}/kg (${formatRp(priceL)}/L)`;
      } else {
        const kgEq = litersToKg(qty);
        convInfoEl.textContent = `⚖️ ${formatNum(qty)} Liter ≈ ${formatNum(kgEq)} kg • ${formatRp(priceL)}/L (jika per kg: ${formatRp(priceKg)}/kg)`;
      }
    }

    const totalSealedBags = state.riceTypes.reduce((s, r) => s + (Number(r.stockBags) || 0), 0);
    const neededLiters = isKg ? kgToLiters(qty) : qty;
    const isUrgent = neededLiters > remAfterCartL || sellableL < 10;
    if (quickOpenBar) {
      quickOpenBar.classList.toggle('hidden', totalSealedBags < 1);
      if (totalSealedBags >= 1 && quickOpenText) {
        if (isUrgent) {
          quickOpenBar.style.background = 'var(--accent-soft)';
          quickOpenBar.style.borderColor = '#f59e0b';
          quickOpenText.style.color = '#92400e';
          quickOpenText.textContent = isKg
            ? `⚠️ Kotak ${tier.name} tinggal ${sellableKg} kg (${formatNum(remAfterCartL)} L) — buka/mix karung?`
            : `⚠️ Kotak ${tier.name} tinggal ${sellableL} L — buka/mix karung dari gudang?`;
        } else {
          quickOpenBar.style.background = 'var(--surface-alt)';
          quickOpenBar.style.borderColor = 'var(--border-strong)';
          quickOpenText.style.color = 'var(--text-soft)';
          quickOpenText.textContent = `Perlu isi ulang/mix kotak ${formatRp(priceL)}/L (${formatRp(priceKg)}/kg)? (${formatNum(totalSealedBags)} Krg tersedia)`;
        }
      }
    }
  } else {
    const id = document.getElementById('kasirRiceSelect').value;
    const rice = state.riceTypes.find(r => r.id === id);
    const stockInfo = document.getElementById('kasirStockInfo');
    const lowBadge = document.getElementById('kasirLowStockBadge');

    if (!rice) {
      if (stockInfo) stockInfo.innerHTML = '<span>Stok: -</span><span>Harga: -</span>';
      if (lowBadge) lowBadge.classList.add('hidden');
      if (convInfoEl) convInfoEl.textContent = 'Kalibrasi otomatis: 1 kg = 1,25 Liter';
      subEl.textContent = 'Rp 0';
      profEl.textContent = 'Rp 0';
      return;
    }

    const sealedBags = Math.floor(Number(rice.stockBags) || 0);
    if (lowBadge) {
      lowBadge.textContent = 'Karung Utuh Menipis';
      lowBadge.classList.toggle('hidden', sealedBags > 1);
    }

    const kgBag = getKgPerBag(rice);
    const litBag = getLitersPerBag(rice);
    const sellLAuto = getRiceSellPerLiterAuto(rice);
    const sellKgAuto = getRiceSellPerKgAuto(rice);
    const subtotal = Math.round(qty * rice.sellPerBag);
    const profit = Math.round(qty * (rice.sellPerBag - rice.costPerBag));
    if (stockInfo) {
      stockInfo.innerHTML = isOwnerUser()
        ? `<span>Karung Utuh: <b>${sealedBags} Krg</b> (${formatNum(kgBag)} kg = ${formatNum(litBag)} L) • Modal ${formatRp(rice.costPerBag)}</span><span style="color:var(--brand);">Jual ${formatRp(rice.sellPerBag)}/Krg</span>`
        : `<span>Karung Utuh: <b>${sealedBags} Krg</b> (${formatNum(kgBag)} kg = ${formatNum(litBag)} L)</span><span style="color:var(--brand);">Jual ${formatRp(rice.sellPerBag)}/Krg</span>`;
    }
    if (convInfoEl) {
      const totalKg = round2(qty * kgBag);
      const totalL = round2(qty * litBag);
      convInfoEl.textContent = `📦 ${formatNum(qty)} Krg = ${formatNum(totalKg)} kg = ${formatNum(totalL)} L • Setara ${formatRp(sellLAuto)}/L atau ${formatRp(sellKgAuto)}/kg`;
    }
    subEl.textContent = formatRp(subtotal);
    profEl.textContent = formatRp(profit);
  }
}

function addToCart() {
  const qty = getKasirIntQty();
  if (!Number.isInteger(qty) || qty < 1) {
    showToast('Satuan penjualan minimal 1 (1L, 1 kg, 1 karung — tidak boleh pecahan)!');
    return;
  }

  if (saleMode === 'liter' || saleMode === 'kg') {
    const isKg = saleMode === 'kg';
    const tier = (state.retailTiers || []).find(t => t.id === selectedRetailTierId) || (state.retailTiers || [])[0];
    if (!tier) {
      showToast('Pilih tipe harga beras eceran terlebih dahulu!');
      return;
    }
    const availableL = Math.max(0, round2((Number(tier.stockLiters) || 0) - getCartQtyForTier(tier.id)));
    const neededL = isKg ? kgToLiters(qty) : qty;
    if (neededL > availableL) {
      showToast(isKg
        ? `Catatan: sisa kotak ${tier.name} tercatat ${formatNum(litersToKg(availableL))} kg (${formatNum(availableL)} L)`
        : `Catatan: sisa kotak ${tier.name} tercatat ${formatNum(availableL)} L`);
    }
    const pricePerUnit = isKg ? getTierPricePerKg(tier) : Math.round(tier.pricePerLiter || 0);
    const costPerUnit = isKg ? getTierCostPerKg(tier) : Math.round(tier.avgCostPerLiter || 0);
    const subtotal = Math.round(qty * pricePerUnit);
    const totalCost = Math.round(qty * costPerUnit);

    cart.push({
      cartId: Date.now() + Math.random(),
      riceId: null,
      tierId: tier.id,
      riceName: tier.name,
      mode: isKg ? 'kg' : 'liter',
      qty,
      unit: isKg ? 'Kg' : 'Liter',
      pricePerUnit,
      costPerUnit,
      subtotal,
      totalCost,
      profit: subtotal - totalCost
    });
    renderCart();
    renderKasirRetailTiers();
    showToast(isKg
      ? `+ ${tier.name} (${qty} kg = ${formatNum(neededL)} L)`
      : `+ ${tier.name} (${qty} L)`);
  } else {
    const id = document.getElementById('kasirRiceSelect').value;
    const rice = state.riceTypes.find(r => r.id === id);
    if (!rice) {
      showToast('Pilih jenis beras karungan terlebih dahulu!');
      return;
    }
    const available = Math.max(0, round2((Number(rice.stockBags) || 0) - getCartQtyForRice(rice.id)));
    if (qty > available) {
      showToast(`Catatan: sisa stok karung utuh ${rice.name} tercatat ${formatNum(available)} Krg`);
    }
    const pricePerUnit = Math.round(rice.sellPerBag || 0);
    const costPerUnit = Math.round(rice.costPerBag || 0);
    const subtotal = Math.round(qty * pricePerUnit);
    const totalCost = Math.round(qty * costPerUnit);

    cart.push({
      cartId: Date.now() + Math.random(),
      riceId: rice.id,
      tierId: null,
      riceName: rice.name,
      mode: 'karung',
      qty,
      unit: 'Karung',
      pricePerUnit,
      costPerUnit,
      subtotal,
      totalCost,
      profit: subtotal - totalCost
    });
    renderCart();
    showToast(`+ ${rice.name} (${qty} Krg)`);
  }

  document.getElementById('kasirQtyInput').value = '1';
  updateKasirCalc();
}

function removeFromCart(cartId) {
  cart = cart.filter(i => i.cartId !== cartId);
  renderCart();
  renderKasirRetailTiers();
  updateKasirCalc();
}

function clearCart() {
  cart = [];
  document.getElementById('cashReceivedInput').value = '';
  document.getElementById('customerNameInput').value = '';
  renderCart();
  renderKasirRetailTiers();
  updateKasirCalc();
}

function setPaymentMethod(method) {
  paymentMethod = method;
  document.getElementById('payOptTunai').classList.toggle('active', method === 'tunai');
  document.getElementById('payOptTransfer').classList.toggle('active', method === 'transfer');
  document.getElementById('cashPaymentBox').classList.toggle('hidden', method === 'transfer');
}

function renderCart() {
  const list = document.getElementById('cartItemsList');
  const badge = document.getElementById('cartCountBadge');
  const btnClear = document.getElementById('btnClearCart');
  const checkout = document.getElementById('cartCheckoutSection');

  badge.textContent = cart.length;

  if (cart.length === 0) {
    list.innerHTML = '<div class="empty-state">Keranjang masih kosong. Silakan pilih beras dan tambahkan item.</div>';
    btnClear.classList.add('hidden');
    checkout.classList.add('hidden');
    return;
  }

  btnClear.classList.remove('hidden');
  checkout.classList.remove('hidden');

  let total = 0;
  let totalProfit = 0;

  list.innerHTML = cart.map(item => {
    total += item.subtotal;
    totalProfit += item.profit;
    const tag = item.mode === 'karung'
      ? '<span class="badge badge-brand">KARUNG</span>'
      : (item.mode === 'kg'
        ? '<span class="badge badge-info">ECER KG</span>'
        : '<span class="badge badge-amber">ECER LITER</span>');
    const kgConvNote = item.mode === 'kg' ? ` (= ${formatNum(kgToLiters(item.qty))} L)` : '';
    return `
      <div class="item-row">
        <div>
          <div class="item-title">${escapeHtml(item.riceName)} ${tag}</div>
          <div class="item-sub">${formatNum(item.qty)} ${item.unit} × ${formatRp(item.pricePerUnit)}${kgConvNote}</div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;">
          <div style="text-align:right;">
            <div style="font-weight:800;color:var(--brand);font-size:15px;">${formatRp(item.subtotal)}</div>
            <div style="font-size:11px;font-weight:700;color:var(--accent);">Laba ${formatRp(item.profit)}</div>
          </div>
          <button type="button" onclick="removeFromCart(${item.cartId})" class="btn btn-danger-soft btn-xs">&times;</button>
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('cartTotalDisplay').textContent = formatRp(total);
  document.getElementById('cartProfitDisplay').textContent = formatRp(totalProfit);
  updateChangeDisplay();
}

function getCartTotal() {
  return cart.reduce((s, i) => s + i.subtotal, 0);
}

function setExactCash() {
  document.getElementById('cashReceivedInput').value = Math.round(getCartTotal());
  updateChangeDisplay();
}

function setCashPreset(val) {
  document.getElementById('cashReceivedInput').value = val;
  updateChangeDisplay();
}

function updateChangeDisplay() {
  const total = getCartTotal();
  const received = parseFloat(document.getElementById('cashReceivedInput').value) || 0;
  const diff = received - total;
  const el = document.getElementById('changeDisplay');
  if (received === 0) {
    el.textContent = 'Rp 0';
    el.className = 'big-num';
    el.style.color = 'var(--text-muted)';
  } else if (diff < 0) {
    el.textContent = 'Kurang ' + formatRp(Math.abs(diff));
    el.className = 'big-num danger';
    el.style.color = '';
  } else {
    el.textContent = formatRp(diff);
    el.className = 'big-num amber';
    el.style.color = '';
  }
}

async function saveSaleTransaction() {
  if (cart.length === 0) return;

  const total = getCartTotal();
  const receivedInput = parseFloat(document.getElementById('cashReceivedInput').value) || 0;
  if (paymentMethod === 'tunai' && receivedInput > 0 && receivedInput < total) {
    showToast('Uang diterima masih kurang dari total bayar!');
    return;
  }

  const txDate = document.getElementById('kasirDateInput')?.value || activeDate || getLocalDateStr();
  const payload = {
    date: txDate,
    timestamp: getLocalTimeStr(),
    customerName: document.getElementById('customerNameInput').value.trim(),
    cashierName: currentUser ? currentUser.username : '',
    cashierRole: currentUser ? currentUser.role : '',
    paymentMethod,
    received: paymentMethod === 'transfer' ? total : (receivedInput || total),
    items: cart
  };

  let savedTx = null;

  if (isServerOnline) {
    try {
      const res = await apiFetch('/api/sales', { method: 'POST', body: JSON.stringify(payload) });
      savedTx = res.sale;
      // Terapkan langsung perubahan stok eceran & karungan dari response server ke state dashboard
      if (Array.isArray(res.riceTypes)) {
        state.riceTypes = res.riceTypes.map(r => ({
          ...r,
          stockBags: Math.max(0, round2(Number(r.stockBags) || 0)),
          stockBagsIcih: Math.max(0, round2(Number(r.stockBagsIcih) || 0))
        }));
      }
      if (Array.isArray(res.retailTiers)) {
        state.retailTiers = res.retailTiers.map(normalizeRetailTierClient);
      }
      if (savedTx) {
        if (savedTx.id) seenSaleIds.add(savedTx.id);
        salesWatcherInitialized = true;
        state.sales.unshift(savedTx);
      }
      lastStateFingerprint = computeStateFingerprint(state);
      refreshLiveDashboardViews();
      await syncStateFromServer({ preserveForms: true });
    } catch (err) {
      showToast('Gagal menyimpan transaksi: ' + err.message);
      return;
    }
  } else {
    // Offline fallback: validasi & kurangi stok beras eceran / karung secara akurat
    for (const item of cart) {
      if (item.mode === 'karung') {
        if (!findMatchingRiceType(state.riceTypes, item)) {
          showToast(`Jenis beras "${item.riceName}" tidak ditemukan di data stok!`);
          return;
        }
      } else if (!findMatchingRetailTier(state.retailTiers, item)) {
        showToast(`Kotak beras eceran "${item.riceName}" tidak ditemukan di data stok!`);
        return;
      }
    }

    const totalCost = cart.reduce((s, i) => s + i.totalCost, 0);
    const totalProfit = cart.reduce((s, i) => s + i.profit, 0);
    const finalizedItems = cart.map(item => {
      const qty = Math.max(1, Math.round(Number(item.qty) || 0));
      if (item.mode === 'karung') {
        const rice = findMatchingRiceType(state.riceTypes, item);
        const prevStock = round2(Number(rice.stockBags) || 0);
        const nextStock = Math.max(0, round2(prevStock - qty));
        const stockDeducted = round2(prevStock - nextStock);
        rice.stockBags = nextStock;
        return {
          ...item,
          riceId: rice.id,
          riceName: rice.name,
          qty,
          stockBefore: prevStock,
          stockAfter: nextStock,
          stockDeducted
        };
      } else {
        const tier = findMatchingRetailTier(state.retailTiers, item);
        const isKg = item.mode === 'kg';
        const litersNeeded = isKg ? kgToLiters(qty) : qty;
        const prevTotalRetail = round2((state.retailTiers || []).reduce((s, t) => s + (Number(t.stockLiters) || 0), 0));
        const prevTierStock = round2(Number(tier.stockLiters) || 0);
        const { deductions, totalDeducted, remaining } = deductRetailStockLiters(state.retailTiers, tier, litersNeeded);
        const nextTierStock = round2(Number(tier.stockLiters) || 0);
        const nextTotalRetail = round2((state.retailTiers || []).reduce((s, t) => s + (Number(t.stockLiters) || 0), 0));
        return {
          ...item,
          riceId: null,
          tierId: tier.id,
          riceName: tier.name,
          mode: isKg ? 'kg' : 'liter',
          unit: isKg ? 'Kg' : 'Liter',
          qty,
          stockBefore: prevTierStock,
          stockAfter: nextTierStock,
          totalRetailBefore: prevTotalRetail,
          totalRetailAfter: nextTotalRetail,
          stockDeducted: totalDeducted,
          stockDeductions: deductions,
          unfulfilledLiters: remaining
        };
      }
    });

    savedTx = {
      id: 'TRX-' + Date.now(),
      ...payload,
      items: finalizedItems,
      total,
      totalCost,
      totalProfit,
      change: Math.max(0, payload.received - total)
    };
    if (savedTx.id) seenSaleIds.add(savedTx.id);
    salesWatcherInitialized = true;
    state.sales.unshift(savedTx);
    syncLocalSnapshotForBackdate(txDate, finalizedItems, -1);
    lastStateFingerprint = computeStateFingerprint(state);
    saveLocalCache();
    refreshAllViews();
  }

  lastReceiptTx = savedTx;
  lastReceiptText = buildReceiptText(savedTx, thermalSize);

  clearCart();
  setPaymentMethod('tunai');
  updateKasirCalc();

  // Jika printer thermal sudah terinstal / terhubung -> langsung print otomatis!
  // Jika belum terinstal -> cukup disimpan transaksinya saja tanpa popup cetak.
  if (btPrinterChar) {
    try {
      await sendTextToBluetoothPrinter(lastReceiptText);
      showLastSavedTxBanner(savedTx, `🖨️ Langsung dicetak ke Printer Bluetooth (${thermalSize})`);
      showToast(`🖨️ Transaksi disimpan & langsung dicetak (${thermalSize})!`);
    } catch (err) {
      showLastSavedTxBanner(savedTx, 'Transaksi tersimpan (cetak Bluetooth gagal — ketuk Struk untuk ulangi)');
      showToast('✅ Transaksi tersimpan, namun cetak Bluetooth gagal: ' + err.message);
    }
  } else if (serverThermalPrinter && isServerOnline) {
    try {
      await apiFetch('/api/print-thermal', {
        method: 'POST',
        body: JSON.stringify({ text: lastReceiptText, printerName: serverThermalPrinter, size: thermalSize })
      });
      showLastSavedTxBanner(savedTx, `🖨️ Langsung dicetak ke ${serverThermalPrinter} (${thermalSize})`);
      showToast(`🖨️ Transaksi disimpan & langsung dicetak ke ${serverThermalPrinter}!`);
    } catch (err) {
      showLastSavedTxBanner(savedTx, 'Transaksi tersimpan (cetak langsung gagal — ketuk Struk)');
      showToast('✅ Transaksi tersimpan! Gagal cetak langsung: ' + err.message);
    }
  } else if (manualAutoPrint) {
    showLastSavedTxBanner(savedTx, `🖨️ Cetak otomatis browser (${thermalSize})`);
    showToast(`🖨️ Transaksi disimpan & mencetak struk (${thermalSize})...`);
    printReceiptViaBrowserDialog();
  } else {
    showLastSavedTxBanner(savedTx, 'Printer thermal belum terinstal — transaksi tersimpan tanpa cetak');
    showToast('✅ Transaksi tersimpan! (Printer thermal belum terinstal)');
  }
}

function receiptCenter(text, width) {
  const s = String(text || '').slice(0, width);
  const pad = Math.max(0, Math.floor((width - s.length) / 2));
  return ' '.repeat(pad) + s;
}

function receiptCenterWrap(text, width) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if ((cur.length + 1 + w.length) <= width) {
      cur += ' ' + w;
    } else {
      out.push(receiptCenter(cur, width));
      cur = w;
    }
  }
  if (cur) out.push(receiptCenter(cur, width));
  return out;
}

function receiptLeftRight(left, right, width) {
  const r = String(right || '');
  const maxL = Math.max(1, width - r.length - 1);
  const l = String(left || '').slice(0, maxL);
  const spaces = Math.max(1, width - l.length - r.length);
  return l + ' '.repeat(spaces) + r;
}

function receiptNumRp(num) {
  return 'Rp' + Math.round(Number(num) || 0).toLocaleString('id-ID');
}

function setThermalSize(size) {
  if (!THERMAL_PROFILES[size]) size = '58mm';
  thermalSize = size;
  try { localStorage.setItem('duta_beras_thermal_size', size); } catch (e) {}
  renderPrinterStatusUI();
  renderReceiptModalPreview();
}

function renderReceiptModalPreview() {
  const prof = THERMAL_PROFILES[thermalSize] || THERMAL_PROFILES['58mm'];
  ['58mm', '80mm', '110mm'].forEach(sz => {
    const btn = document.getElementById('btnThermal' + sz.replace('mm', ''));
    if (!btn) return;
    btn.className = sz === prof.id ? 'btn btn-brand btn-xs' : 'btn btn-soft btn-xs';
  });

  const printBtn = document.getElementById('btnPrintThermalNow');
  if (printBtn) printBtn.textContent = `🖨️ Cetak Printer Thermal (${prof.label})`;

  if (!lastReceiptTx) return;
  lastReceiptText = buildReceiptText(lastReceiptTx, prof.id);
  const pre = document.getElementById('receiptPreviewText');
  if (pre) {
    pre.textContent = lastReceiptText;
    pre.style.fontSize = prof.previewFont;
    pre.style.width = prof.previewW;
    pre.style.maxWidth = 'none';
  }
}

function openReceiptModalWithTx(tx) {
  lastReceiptTx = tx;
  renderReceiptModalPreview();
  document.getElementById('receiptModal').classList.remove('hidden');
}

function buildReceiptText(tx, size = thermalSize) {
  const prof = THERMAL_PROFILES[size] || THERMAL_PROFILES['58mm'];
  const W = prof.cols;
  const eqLine = '='.repeat(W);
  const dashLine = '-'.repeat(W);
  const payLabel = (tx.paymentMethod || 'tunai') === 'transfer' ? 'TRANSFER/QRIS' : 'TUNAI';
  const trxNo = String(tx.id || '').slice(-6);
  const totalItems = (tx.items || []).length;

  const addrLines = W >= 42
    ? [receiptCenter('Pajagan Girang, Ciepteui. Kec. Kabandungan', W)]
    : [receiptCenter('Pajagan Girang, Ciepteui.', W), receiptCenter('Kec. Kabandungan', W)];

  const footerLines = W >= 56
    ? [receiptCenter('Terimakasih sudah berbelanja di DUTA BERAS SRIKANDI', W)]
    : [receiptCenter('Terimakasih sudah berbelanja di', W), receiptCenter('DUTA BERAS SRIKANDI', W)];

  const lines = [
    eqLine,
    ...receiptCenterWrap('DUTA BERAS SRIKANDI', W),
    ...addrLines,
    eqLine
  ];

  const cashierLabel = tx.cashierName ? tx.cashierName : '';
  if (W >= 56) {
    lines.push(receiptLeftRight(`Tanggal : ${tx.date} ${tx.timestamp}`, `No. Nota : #${trxNo}`, W));
    lines.push(receiptLeftRight(`Pembeli : ${tx.customerName || 'Umum'}`, `Bayar    : ${payLabel}`, W));
    if (cashierLabel) lines.push(receiptLeftRight(`Kasir   : ${cashierLabel}`, '', W));
    lines.push(dashLine);
    lines.push(receiptLeftRight('NAMA BARANG                QTY x HARGA', 'SUBTOTAL', W));
    lines.push(dashLine);
    (tx.items || []).forEach(item => {
      const tag = item.mode === 'karung' ? '[KRG]' : (item.mode === 'kg' ? '[KG]' : '[L]');
      const unitShort = item.mode === 'karung' ? 'Krg' : (item.mode === 'kg' ? 'Kg' : 'L');
      const namePart = `${item.riceName} ${tag}`.slice(0, 26).padEnd(26, ' ');
      const qtyPart = `${formatNum(item.qty)} ${unitShort} x ${receiptNumRp(item.pricePerUnit)}`;
      lines.push(receiptLeftRight(`${namePart} ${qtyPart}`, receiptNumRp(item.subtotal), W));
    });
  } else {
    lines.push(receiptLeftRight(`Tgl  : ${tx.date} ${tx.timestamp}`, `#${trxNo}`, W));
    lines.push(receiptLeftRight(`Bayar: ${payLabel}`, tx.customerName ? tx.customerName.slice(0, 14) : '', W));
    if (cashierLabel) lines.push(`Kasir: ${cashierLabel}`.slice(0, W));
    lines.push(dashLine);
    (tx.items || []).forEach(item => {
      const label = item.mode === 'karung' ? '[KARUNG]' : (item.mode === 'kg' ? '[KG]' : '[LITER]');
      lines.push(`${item.riceName} ${label}`.slice(0, W));
      const leftQty = `  ${formatNum(item.qty)} ${item.unit} x ${receiptNumRp(item.pricePerUnit)}`;
      lines.push(receiptLeftRight(leftQty, receiptNumRp(item.subtotal), W));
    });
  }

  lines.push(dashLine);
  lines.push(receiptLeftRight(`TOTAL (${totalItems} item)`, formatRp(tx.total), W));
  if ((tx.paymentMethod || 'tunai') === 'tunai') {
    lines.push(receiptLeftRight('TUNAI / DITERIMA', formatRp(tx.received), W));
    lines.push(receiptLeftRight('KEMBALIAN', formatRp(tx.change), W));
  } else {
    lines.push(receiptLeftRight('STATUS BAYAR', 'LUNAS (NON-TUNAI)', W));
  }
  lines.push(eqLine);
  lines.push(...footerLines);
  return lines.join('\n');
}

function openReceiptForTx(txId) {
  const tx = state.sales.find(s => s.id === txId);
  if (!tx) return;
  openReceiptModalWithTx(tx);
}

function shareReceiptWA() {
  window.open('https://wa.me/?text=' + encodeURIComponent(lastReceiptText), '_blank');
}

function copyReceiptText() {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(lastReceiptText).then(() => showToast(`Struk ${thermalSize} disalin!`));
  } else {
    const ta = document.createElement('textarea');
    ta.value = lastReceiptText;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast(`Struk ${thermalSize} disalin!`);
  }
}

async function printReceiptOnly() {
  if (btPrinterChar) {
    try {
      await sendTextToBluetoothPrinter(lastReceiptText);
      showToast(`🖨️ Dicetak ke Printer Bluetooth (${thermalSize})!`);
      return;
    } catch (err) {
      showToast('Gagal cetak Bluetooth, beralih ke dialog cetak browser...');
    }
  }
  if (serverThermalPrinter && isServerOnline) {
    try {
      await apiFetch('/api/print-thermal', {
        method: 'POST',
        body: JSON.stringify({ text: lastReceiptText, printerName: serverThermalPrinter, size: thermalSize })
      });
      showToast(`🖨️ Dicetak ke ${serverThermalPrinter} (${thermalSize})!`);
      return;
    } catch (err) {
      showToast('Gagal cetak langsung, beralih ke dialog cetak browser...');
    }
  }
  printReceiptViaBrowserDialog();
}

function printReceiptViaBrowserDialog() {
  const prof = THERMAL_PROFILES[thermalSize] || THERMAL_PROFILES['58mm'];
  const popupW = prof.id === '58mm' ? 300 : (prof.id === '80mm' ? 380 : 480);
  const w = window.open('', '_blank', `width=${popupW},height=640`);
  if (!w) {
    window.print();
    return;
  }
  w.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>Struk ${prof.label} - DUTA BERAS SRIKANDI</title>
  <style>
    @page { size: ${prof.pageWidth} auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 2mm 3mm;
      width: ${prof.pageWidth};
      background: #fff;
      color: #000;
      font-family: 'Courier New', Consolas, monospace;
      font-size: ${prof.printFont};
      line-height: 1.38;
    }
    pre {
      margin: 0;
      width: ${prof.printWidth};
      font-family: inherit;
      font-size: inherit;
      line-height: inherit;
      white-space: pre;
    }
  </style>
</head>
<body>
  <pre>${escapeHtml(lastReceiptText)}</pre>
  <script>
    window.onload = function() {
      window.focus();
      window.print();
    };
  <\/script>
</body>
</html>`);
  w.document.close();
}

function closeReceiptModal() {
  document.getElementById('receiptModal').classList.add('hidden');
}

// =============================================================================
// PERSETUJUAN BELANJA STOK PAKAI UANG TUNAI LACI (KASIR <-> OWNER BU KARTIKA)
// =============================================================================
function getOwnStockCashRequests() {
  const list = Array.isArray(state.stockCashRequests) ? state.stockCashRequests : [];
  if (!currentUser) return [];
  const uId = currentUser.id;
  const uName = String(currentUser.username || '').toLowerCase();
  return list.filter(r =>
    r.requestedById === uId || String(r.requestedBy || '').toLowerCase() === uName
  );
}

function getActiveApprovedStockCashRequest() {
  return getOwnStockCashRequests().find(r => r.status === 'approved') || null;
}

function getActivePendingStockCashRequest() {
  return getOwnStockCashRequests().find(r => r.status === 'pending') || null;
}

function getPendingStockCashRequestsForOwner() {
  return (state.stockCashRequests || []).filter(r => r.status === 'pending');
}

function renderStockCashPermissionsUI() {
  const ownerBanner = document.getElementById('ownerStockRequestBanner');
  const ownerList = document.getElementById('ownerStockReqList');
  const ownerCount = document.getElementById('ownerStockReqCountBadge');
  const kasirBanner = document.getElementById('kasirStockPermBanner');

  if (!currentUser) {
    ownerBanner?.classList.add('hidden');
    kasirBanner?.classList.add('hidden');
    return;
  }

  if (isOwnerUser()) {
    kasirBanner?.classList.add('hidden');
    const pending = getPendingStockCashRequestsForOwner();
    if (ownerBanner) ownerBanner.classList.toggle('hidden', pending.length === 0);
    if (ownerCount) ownerCount.textContent = `${pending.length} menunggu`;
    if (ownerList) {
      ownerList.innerHTML = pending.map(r => `
        <div class="perm-req-item">
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
              <span style="font-size:14px;font-weight:800;color:var(--text);">👤 ${escapeHtml(r.requestedBy || 'Kasir')}</span>
              <span class="badge badge-amber">${escapeHtml(r.date || '')} • ${escapeHtml(r.timestamp || '')}</span>
            </div>
            <div style="font-size:13.5px;font-weight:700;color:var(--text-soft);margin-top:4px;">${escapeHtml(r.note || 'Belanja stok pakai uang tunai laci')}</div>
            ${Number(r.amount) > 0 ? `<div style="font-size:16px;font-weight:900;color:var(--danger);margin-top:3px;">Perkiraan: ${formatRp(r.amount)}</div>` : ''}
          </div>
          <div class="grid-2">
            <button type="button" onclick="decideStockCashRequest('${escapeHtml(r.id)}', 'approved')" class="btn btn-brand btn-sm">✅ Ya Diizinkan</button>
            <button type="button" onclick="decideStockCashRequest('${escapeHtml(r.id)}', 'rejected')" class="btn btn-danger btn-sm">❌ Tidak Diizinkan</button>
          </div>
        </div>
      `).join('');
    }

    // Tampilkan popup otomatis 1x untuk permintaan baru yang masuk ke akun Bu Kartika
    const unseen = pending.find(r => !seenOwnerPermModalIds.has(r.id));
    if (unseen) {
      seenOwnerPermModalIds.add(unseen.id);
      const modalEl = document.getElementById('ownerStockPermModal');
      if (modalEl && modalEl.classList.contains('hidden')) {
        openOwnerStockPermModal(unseen);
      }
    }
    return;
  }

  // Akun Kasir: tampilkan status izin terbaru
  ownerBanner?.classList.add('hidden');
  if (!kasirBanner) return;

  const approved = getActiveApprovedStockCashRequest();
  const pending = getActivePendingStockCashRequest();
  const latestOwn = getOwnStockCashRequests()[0] || null;

  // Beri notifikasi toast sekali saat keputusan Bu Kartika baru masuk
  if (latestOwn && (latestOwn.status === 'approved' || latestOwn.status === 'rejected')) {
    const decKey = `${latestOwn.id}:${latestOwn.status}`;
    if (!seenKasirDecisionIds.has(decKey)) {
      seenKasirDecisionIds.add(decKey);
      if (latestOwn.status === 'approved') {
        showToast('✅ Bu Kartika mengizinkan Belanja Stok Tunai!');
      } else if (latestOwn.status === 'rejected') {
        showToast('❌ Belanja Stok Tunai Tidak Diizinkan oleh Bu Kartika');
      }
    }
  }

  if (approved) {
    kasirBanner.classList.remove('hidden');
    kasirBanner.innerHTML = `
      <div class="perm-status-box approved">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span>✅ <b>Ya Diizinkan oleh Bu Kartika</b> (${escapeHtml(approved.decidedAt || '')})</span>
          <button type="button" onclick="useApprovedStockCashRequest()" class="btn btn-brand btn-xs">📦 Pakai Izin Ini</button>
        </div>
        <div style="font-size:12px;margin-top:4px;opacity:0.9;">
          ${approved.amount > 0 ? `Perkiraan ${formatRp(approved.amount)} • ` : ''}${escapeHtml(approved.note || '')}${approved.decisionNote ? ` • Catatan: "${escapeHtml(approved.decisionNote)}"` : ''}
        </div>
      </div>
    `;
  } else if (pending) {
    kasirBanner.classList.remove('hidden');
    kasirBanner.innerHTML = `
      <div class="perm-status-box pending">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span>⏳ <b>Menunggu Izin Bu Kartika...</b> (${escapeHtml(pending.timestamp || '')})</span>
          <button type="button" onclick="cancelStockCashRequest('${escapeHtml(pending.id)}')" class="btn btn-danger-soft btn-xs">Batalkan</button>
        </div>
        <div style="font-size:12px;margin-top:4px;">
          ${pending.amount > 0 ? `Perkiraan ${formatRp(pending.amount)} • ` : ''}${escapeHtml(pending.note || '')}
        </div>
      </div>
    `;
  } else if (latestOwn && latestOwn.status === 'rejected') {
    kasirBanner.classList.remove('hidden');
    kasirBanner.innerHTML = `
      <div class="perm-status-box rejected">
        <div>❌ <b>Tidak Diizinkan oleh Bu Kartika</b> (${escapeHtml(latestOwn.decidedAt || '')})</div>
        <div style="font-size:12px;margin-top:3px;">
          ${escapeHtml(latestOwn.note || '')}${latestOwn.decisionNote ? ` • Catatan: "${escapeHtml(latestOwn.decisionNote)}"` : ''}
        </div>
      </div>
    `;
  } else {
    kasirBanner.classList.add('hidden');
    kasirBanner.innerHTML = '';
  }

  // Jika Kasir sedang memilih belanja_stok tapi izin sudah tidak ada (misal baru dipakai/ditolak), kembalikan ke operasional
  if (selectedExpenseCat === 'belanja_stok' && !approved) {
    selectedExpenseCat = 'operasional';
  }
}

function openStockPermRequestModal() {
  const modal = document.getElementById('stockPermRequestModal');
  if (!modal) return;

  const amtEl = document.getElementById('reqStockCashAmount');
  const noteEl = document.getElementById('reqStockCashNote');
  const statusBox = document.getElementById('stockPermModalStatusBox');
  const curAmt = document.getElementById('cashOutAmountInput')?.value || '';
  const curNote = document.getElementById('cashOutNoteInput')?.value || '';
  if (amtEl) amtEl.value = curAmt;
  if (noteEl) noteEl.value = curNote;

  const pending = getActivePendingStockCashRequest();
  const latestOwn = getOwnStockCashRequests()[0] || null;
  if (statusBox) {
    if (pending) {
      statusBox.classList.remove('hidden');
      statusBox.innerHTML = `<div class="perm-status-box pending">⏳ Anda sudah mengirim permintaan pada ${escapeHtml(pending.timestamp || '')}. Sedang menunggu Bu Kartika klik <b>"Ya Diizinkan"</b>.</div>`;
    } else if (latestOwn && latestOwn.status === 'rejected') {
      statusBox.classList.remove('hidden');
      statusBox.innerHTML = `<div class="perm-status-box rejected">❌ Permintaan sebelumnya <b>Tidak Diizinkan</b> oleh Bu Kartika${latestOwn.decisionNote ? ` ("${escapeHtml(latestOwn.decisionNote)}")` : ''}.</div>`;
    } else {
      statusBox.classList.add('hidden');
      statusBox.innerHTML = '';
    }
  }

  modal.classList.remove('hidden');
}

function closeStockPermRequestModal() {
  document.getElementById('stockPermRequestModal')?.classList.add('hidden');
}

async function submitStockCashRequest() {
  const amount = Math.max(0, Math.round(parseFloat(document.getElementById('reqStockCashAmount')?.value) || 0));
  const note = (document.getElementById('reqStockCashNote')?.value || '').trim() || 'Belanja stok pakai uang tunai laci';
  const payload = {
    date: kasDate || activeDate || getLocalDateStr(),
    timestamp: getLocalTimeStr(),
    amount,
    note
  };

  if (isServerOnline) {
    try {
      const res = await apiFetch('/api/stock-cash-requests', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      if (Array.isArray(res.stockCashRequests)) {
        state.stockCashRequests = res.stockCashRequests;
      }
      await syncStateFromServer({ preserveForms: true });
    } catch (err) {
      showToast('Gagal mengirim permintaan izin: ' + err.message);
      return;
    }
  } else {
    if (!Array.isArray(state.stockCashRequests)) state.stockCashRequests = [];
    state.stockCashRequests.unshift({
      id: 'IZN-' + Date.now(),
      ...payload,
      requestedBy: currentUser ? currentUser.username : 'Kasir',
      requestedById: currentUser ? currentUser.id : '',
      status: 'pending',
      decidedBy: '',
      decidedAt: '',
      decisionNote: '',
      usedCashOutId: null
    });
    lastStateFingerprint = computeStateFingerprint(state);
    saveLocalCache();
    refreshAllViews();
  }

  closeStockPermRequestModal();
  showToast('📨 Permintaan izin terkirim ke akun Bu Kartika (Owner)!');
}

async function cancelStockCashRequest(id) {
  if (!confirm('Batalkan permintaan izin Belanja Stok Tunai ini?')) return;
  if (isServerOnline) {
    try {
      await apiFetch('/api/stock-cash-requests/' + encodeURIComponent(id), { method: 'DELETE' });
      await syncStateFromServer({ preserveForms: true });
    } catch (err) {
      showToast('Gagal membatalkan permintaan: ' + err.message);
      return;
    }
  } else {
    state.stockCashRequests = (state.stockCashRequests || []).filter(r => r.id !== id);
    lastStateFingerprint = computeStateFingerprint(state);
    saveLocalCache();
    refreshAllViews();
  }
  showToast('Permintaan izin dibatalkan');
}

function useApprovedStockCashRequest() {
  const approved = getActiveApprovedStockCashRequest();
  if (!approved) {
    openStockPermRequestModal();
    return;
  }
  selectedExpenseCat = 'belanja_stok';
  const amtEl = document.getElementById('cashOutAmountInput');
  const noteEl = document.getElementById('cashOutNoteInput');
  if (amtEl && !amtEl.value && approved.amount > 0) amtEl.value = approved.amount;
  if (noteEl && !noteEl.value && approved.note) noteEl.value = approved.note;
  renderExpenseCategories();
  showToast('✅ Kategori Belanja Stok Tunai aktif — silakan klik Simpan Uang Keluar');
}

function openOwnerStockPermModal(req) {
  const modal = document.getElementById('ownerStockPermModal');
  const bodyEl = document.getElementById('ownerStockPermModalBody');
  const idEl = document.getElementById('ownerActivePermId');
  const noteEl = document.getElementById('ownerDecisionNoteInput');
  if (!modal || !req) return;
  if (idEl) idEl.value = req.id;
  if (noteEl) noteEl.value = '';
  if (bodyEl) {
    bodyEl.innerHTML = `
      <div style="font-size:13px;font-weight:800;color:#92400e;">👤 Diajukan oleh: <b>${escapeHtml(req.requestedBy || 'Kasir')}</b></div>
      <div style="font-size:12px;font-weight:600;color:#78350f;margin-top:2px;">📅 ${escapeHtml(req.date || '')} • ⏰ ${escapeHtml(req.timestamp || '')}</div>
      ${Number(req.amount) > 0 ? `<div style="font-size:20px;font-weight:900;color:var(--danger);margin-top:6px;">${formatRp(req.amount)}</div>` : ''}
      <div style="font-size:14px;font-weight:700;color:var(--text);margin-top:4px;">📝 ${escapeHtml(req.note || 'Belanja stok pakai uang tunai laci')}</div>
    `;
  }
  modal.classList.remove('hidden');
}

function closeOwnerStockPermModal() {
  document.getElementById('ownerStockPermModal')?.classList.add('hidden');
}

async function decideStockCashRequestFromModal(decision) {
  const id = document.getElementById('ownerActivePermId')?.value || '';
  const decisionNote = (document.getElementById('ownerDecisionNoteInput')?.value || '').trim();
  if (!id) return;
  await decideStockCashRequest(id, decision, decisionNote);
  closeOwnerStockPermModal();
}

async function decideStockCashRequest(id, decision, decisionNote = '') {
  if (!isOwnerUser()) {
    showToast('🔒 Hanya Owner (Bu Kartika) yang dapat memberi izin');
    return;
  }
  const normalized = decision === 'approved' ? 'approved' : 'rejected';

  if (isServerOnline) {
    try {
      await apiFetch('/api/stock-cash-requests/' + encodeURIComponent(id) + '/decide', {
        method: 'POST',
        body: JSON.stringify({ decision: normalized, decisionNote })
      });
      await syncStateFromServer({ preserveForms: true });
    } catch (err) {
      showToast('Gagal menyimpan keputusan: ' + err.message);
      return;
    }
  } else {
    const target = (state.stockCashRequests || []).find(r => r.id === id);
    if (target) {
      target.status = normalized;
      target.decidedBy = currentUser ? currentUser.username : 'Bu Kartika';
      target.decidedAt = getLocalTimeStr();
      target.decisionNote = decisionNote;
    }
    lastStateFingerprint = computeStateFingerprint(state);
    saveLocalCache();
    refreshAllViews();
  }

  showToast(normalized === 'approved'
    ? '✅ Keputusan tersimpan: Ya Diizinkan!'
    : '❌ Keputusan tersimpan: Tidak Diizinkan');
}

// =============================================================================
// TAB 2: KAS KELUAR HARIAN & SALDO LACI
// =============================================================================
function renderExpenseCategories() {
  const grid = document.getElementById('expenseCategoryGrid');
  const owner = isOwnerUser();
  const approvedReq = !owner ? getActiveApprovedStockCashRequest() : null;
  const pendingReq = !owner ? getActivePendingStockCashRequest() : null;

  grid.innerHTML = EXPENSE_CATEGORIES.map(c => {
    const activeClass = selectedExpenseCat === c.id ? (c.affectsProfit ? 'active' : 'active-nonop') : '';
    let impactTag = c.affectsProfit ? 'Mengurangi Laba & Kas' : 'Hanya Kurangi Kas Laci';
    if (!owner && c.id === 'belanja_stok') {
      if (approvedReq) impactTag = '✅ Diizinkan Bu Kartika';
      else if (pendingReq) impactTag = '⏳ Menunggu Izin Bu Kartika';
      else impactTag = '🔒 Minta Izin Bu Kartika';
    }
    return `
      <button type="button" onclick="selectExpenseCategory('${c.id}')" class="cat-chip ${activeClass}">
        <div class="cat-chip-title">${c.icon} ${c.label}</div>
        <div class="cat-chip-tag">${impactTag}</div>
      </button>
    `;
  }).join('');

  const meta = getCategoryMeta(selectedExpenseCat);
  const hint = document.getElementById('expenseImpactHint');
  if (meta.affectsProfit) {
    hint.style.color = 'var(--danger)';
    hint.textContent = `ℹ️ ${meta.label} (${meta.desc}) — dihitung sebagai biaya operasional yang mengurangi Perkiraan Laba Bersih & Uang Laci.`;
  } else {
    hint.style.color = 'var(--info)';
    hint.textContent = `ℹ️ ${meta.label} (${meta.desc}) — mengurangi estimasi Uang Laci tanpa mengurangi Laba Kotor (mencegah double-count HPP).`;
  }
}

function selectExpenseCategory(id) {
  if (id === 'belanja_stok' && !isOwnerUser()) {
    const approved = getActiveApprovedStockCashRequest();
    if (!approved) {
      openStockPermRequestModal();
      return;
    }
    selectedExpenseCat = 'belanja_stok';
    const amtEl = document.getElementById('cashOutAmountInput');
    const noteEl = document.getElementById('cashOutNoteInput');
    if (amtEl && !amtEl.value && approved.amount > 0) amtEl.value = approved.amount;
    if (noteEl && !noteEl.value && approved.note) noteEl.value = approved.note;
    renderExpenseCategories();
    return;
  }
  selectedExpenseCat = id;
  renderExpenseCategories();
}

function setCashOutPreset(val) {
  document.getElementById('cashOutAmountInput').value = val;
}

function onKasDateChange() {
  kasDate = document.getElementById('kasDateInput').value || getLocalDateStr();
  renderKasView();
}

function setKasToday() {
  kasDate = getLocalDateStr();
  document.getElementById('kasDateInput').value = kasDate;
  renderKasView();
}

function renderKasView() {
  const dateInput = document.getElementById('kasDateInput');
  if (dateInput) dateInput.value = kasDate;

  renderStockCashPermissionsUI();
  renderExpenseCategories();

  const recap = computeDailyRecap(kasDate);
  document.getElementById('openingDateBadge').textContent = formatDateId(kasDate, false);
  const openingEl = document.getElementById('openingCashInput');
  if (openingEl && document.activeElement !== openingEl) {
    openingEl.value = recap.openingCash || '';
  }

  document.getElementById('kasOpeningDisplay').textContent = formatRp(recap.openingCash);
  document.getElementById('kasSalesCashDisplay').textContent = formatRp(recap.omzetCash);
  document.getElementById('kasSalesNonCashNote').textContent = `Transfer/QRIS: ${formatRp(recap.omzetNonCash)}`;
  document.getElementById('kasTotalOutDisplay').textContent = formatRp(recap.totalCashOut);
  document.getElementById('kasOutSplitNote').textContent = `Biaya: ${formatRp(recap.operationalExpense)} | Stok/Setor: ${formatRp(recap.nonOperationalCashOut)}`;
  document.getElementById('kasDrawerDisplay').textContent = formatRp(recap.estimatedDrawerCash);

  // Update Perkiraan Laba Harian di Tab Kas Keluar
  const kasBanner = document.getElementById('kasProfitBanner');
  const kasMain = document.getElementById('kasEstProfitMain');
  const kasEq = document.getElementById('kasEstProfitEq');
  const kasNote = document.getElementById('kasEstProfitNote');
  if (kasBanner) {
    kasBanner.style.background = recap.estimatedNetProfit < 0
      ? 'linear-gradient(135deg,#7f1d1d 0%,#b91c1c 100%)'
      : 'linear-gradient(135deg,#064e3b 0%,#15803d 100%)';
  }
  if (kasMain) kasMain.textContent = formatRp(recap.estimatedNetProfit);
  if (kasEq) {
    kasEq.textContent = `Penjualan ${formatRp(recap.omzet)} − Modal ${formatRp(recap.totalCost)} − Pengeluaran Kas ${formatRp(recap.operationalExpense)}`;
  }
  if (kasNote) {
    if (recap.nonOperationalCashOut > 0) {
      const afterAllCashOut = recap.omzet - recap.totalCost - recap.totalCashOut;
      kasNote.classList.remove('hidden');
      kasNote.textContent = `Catatan: ada ${formatRp(recap.nonOperationalCashOut)} pengeluaran non-beban (Belanja Stok/Setor Owner) • Jika dikurangi semua kas keluar: ${formatRp(afterAllCashOut)}`;
    } else {
      kasNote.classList.add('hidden');
      kasNote.textContent = '';
    }
  }

  const list = state.cashOuts.filter(c => c.date === kasDate);
  document.getElementById('kasListSub').textContent = `Pengeluaran kas tanggal ${formatDateId(kasDate)}`;
  document.getElementById('kasListCount').textContent = `${list.length} catatan`;

  const container = document.getElementById('kasOutListContainer');
  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state">Belum ada uang keluar kas pada tanggal ini.</div>';
    return;
  }

  const owner = isOwnerUser();
  container.innerHTML = list.map(c => {
    const cat = getCategoryMeta(c.category);
    const affects = typeof c.affectsProfit === 'boolean' ? c.affectsProfit : cat.affectsProfit;
    const badge = affects
      ? '<span class="badge badge-danger">Biaya Laba</span>'
      : '<span class="badge badge-info">Non-Beban</span>';
    const officer = c.cashierName ? ` • 👤 ${escapeHtml(c.cashierName)}` : '';
    return `
      <div class="item-row">
        <div style="min-width:0;flex:1;">
          <div class="item-title">${cat.icon} ${escapeHtml(c.note)} ${badge}</div>
          <div class="item-sub">${c.timestamp || ''} • ${cat.label}${officer}</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
          <div style="font-weight:800;color:var(--danger);font-size:15px;">-${formatRp(c.amount)}</div>
          <button type="button" onclick="openEditCashOutModal('${escapeHtml(c.id)}')" class="btn btn-amber-soft btn-xs">✏️ Edit</button>
          ${owner ? `<button type="button" onclick="deleteCashOut('${escapeHtml(c.id)}')" class="btn btn-danger-soft btn-xs">Hapus</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

async function saveOpeningCash() {
  const amount = Math.max(0, Math.round(parseFloat(document.getElementById('openingCashInput').value) || 0));
  if (isServerOnline) {
    try {
      await apiFetch('/api/opening-cash', {
        method: 'POST',
        body: JSON.stringify({ date: kasDate, amount })
      });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menyimpan saldo awal: ' + err.message);
      return;
    }
  } else {
    state.dailyCashOpenings[kasDate] = amount;
    saveLocalCache();
    refreshAllViews();
  }
  showToast(`Saldo awal kas ${formatDateId(kasDate, false)} disimpan!`);
}

async function saveCashOut() {
  const amount = Math.round(parseFloat(document.getElementById('cashOutAmountInput').value) || 0);
  const note = document.getElementById('cashOutNoteInput').value.trim();
  const meta = getCategoryMeta(selectedExpenseCat);

  if (amount <= 0) {
    showToast('Masukkan nominal uang keluar yang valid!');
    return;
  }
  if (!note) {
    showToast('Tulis keterangan pengeluaran (misal: plastik, bensin, kuli)!');
    return;
  }

  let approvedReq = null;
  if (!isOwnerUser() && meta.id === 'belanja_stok') {
    approvedReq = getActiveApprovedStockCashRequest();
    if (!approvedReq) {
      openStockPermRequestModal();
      showToast('Minta Izin ke Bu Kartika Terlebih dahulu ya!');
      return;
    }
  }

  const payload = {
    date: kasDate,
    timestamp: getLocalTimeStr(),
    category: meta.id,
    affectsProfit: meta.affectsProfit,
    amount,
    note,
    cashierName: currentUser ? currentUser.username : '',
    ...(approvedReq ? { approvalRequestId: approvedReq.id } : {})
  };

  if (isServerOnline) {
    try {
      await apiFetch('/api/cashouts', { method: 'POST', body: JSON.stringify(payload) });
      if (approvedReq) selectedExpenseCat = 'operasional';
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menyimpan uang keluar: ' + err.message);
      return;
    }
  } else {
    const entryId = 'KAS-' + Date.now();
    state.cashOuts.unshift({
      id: entryId,
      ...payload,
      ...(approvedReq ? { approvedBy: approvedReq.decidedBy || 'Bu Kartika' } : {})
    });
    if (approvedReq) {
      approvedReq.status = 'used';
      approvedReq.usedCashOutId = entryId;
      approvedReq.usedAt = getLocalTimeStr();
      selectedExpenseCat = 'operasional';
    }
    lastStateFingerprint = computeStateFingerprint(state);
    saveLocalCache();
    refreshAllViews();
  }

  document.getElementById('cashOutAmountInput').value = '';
  document.getElementById('cashOutNoteInput').value = '';
  showToast(`Uang keluar ${formatRp(amount)} tercatat!`);
}

async function deleteCashOut(id) {
  if (!confirm('Hapus catatan uang keluar kas ini?')) return;
  if (isServerOnline) {
    try {
      await apiFetch('/api/cashouts/' + encodeURIComponent(id), { method: 'DELETE' });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menghapus: ' + err.message);
      return;
    }
  } else {
    state.cashOuts = state.cashOuts.filter(c => c.id !== id);
    saveLocalCache();
    refreshAllViews();
  }
  showToast('Catatan uang keluar dihapus');
}

function renderEditExpenseCategories() {
  const grid = document.getElementById('mCashOutCategoryGrid');
  if (!grid) return;
  grid.innerHTML = EXPENSE_CATEGORIES.map(c => {
    const activeClass = editExpenseCat === c.id ? (c.affectsProfit ? 'active' : 'active-nonop') : '';
    const impactTag = c.affectsProfit ? 'Mengurangi Laba & Kas' : 'Hanya Kurangi Kas Laci';
    return `
      <button type="button" onclick="selectEditExpenseCategory('${c.id}')" class="cat-chip ${activeClass}">
        <div class="cat-chip-title">${c.icon} ${c.label}</div>
        <div class="cat-chip-tag">${impactTag}</div>
      </button>
    `;
  }).join('');

  const meta = getCategoryMeta(editExpenseCat);
  const hint = document.getElementById('mCashOutImpactHint');
  if (hint) {
    if (meta.affectsProfit) {
      hint.style.color = 'var(--danger)';
      hint.textContent = `ℹ️ ${meta.label} (${meta.desc}) — mengurangi Perkiraan Laba Bersih & Uang Laci.`;
    } else {
      hint.style.color = 'var(--info)';
      hint.textContent = `ℹ️ ${meta.label} (${meta.desc}) — mengurangi estimasi Uang Laci tanpa mengurangi Laba Kotor.`;
    }
  }
}

function selectEditExpenseCategory(id) {
  if (id === 'belanja_stok' && !isOwnerUser()) {
    const editId = document.getElementById('editCashOutId')?.value || '';
    const existing = state.cashOuts.find(c => c.id === editId);
    if ((!existing || existing.category !== 'belanja_stok') && !getActiveApprovedStockCashRequest()) {
      openStockPermRequestModal();
      return;
    }
  }
  editExpenseCat = id;
  renderEditExpenseCategories();
}

function setEditCashOutPreset(val) {
  const el = document.getElementById('mCashOutAmount');
  if (el) el.value = val;
}

function openEditCashOutModal(id) {
  const entry = state.cashOuts.find(c => c.id === id);
  if (!entry) {
    showToast('Catatan uang keluar tidak ditemukan');
    return;
  }
  document.getElementById('editCashOutId').value = entry.id;
  document.getElementById('mCashOutDate').value = entry.date || kasDate || getLocalDateStr();
  editExpenseCat = entry.category || 'operasional';
  renderEditExpenseCategories();
  document.getElementById('mCashOutAmount').value = entry.amount || '';
  document.getElementById('mCashOutNote').value = entry.note || '';
  document.getElementById('cashOutModal').classList.remove('hidden');
}

function closeCashOutModal() {
  document.getElementById('cashOutModal').classList.add('hidden');
}

async function saveCashOutEdit() {
  const id = document.getElementById('editCashOutId').value;
  const date = document.getElementById('mCashOutDate').value || kasDate || getLocalDateStr();
  const amount = Math.round(parseFloat(document.getElementById('mCashOutAmount').value) || 0);
  const note = document.getElementById('mCashOutNote').value.trim();
  const meta = getCategoryMeta(editExpenseCat);

  if (!id) return;
  if (amount <= 0) {
    showToast('Nominal uang keluar harus lebih dari 0!');
    return;
  }
  if (!note) {
    showToast('Keterangan pengeluaran wajib diisi!');
    return;
  }

  const payload = {
    date,
    category: meta.id,
    affectsProfit: meta.affectsProfit,
    amount,
    note
  };

  if (isServerOnline) {
    try {
      await apiFetch('/api/cashouts/' + encodeURIComponent(id), {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal memperbarui catatan: ' + err.message);
      return;
    }
  } else {
    const idx = state.cashOuts.findIndex(c => c.id === id);
    if (idx === -1) {
      showToast('Catatan uang keluar tidak ditemukan');
      return;
    }
    state.cashOuts[idx] = { ...state.cashOuts[idx], ...payload };
    saveLocalCache();
    refreshAllViews();
  }

  closeCashOutModal();
  showToast(`Catatan uang keluar diperbarui (${formatRp(amount)})!`);
}

// =============================================================================
// TAB 3: BELI SUPPLIER & STOK (KONVERSI OTOMATIS KG -> LITER)
// =============================================================================
function onBuyRiceChange() {
  const id = document.getElementById('buyRiceSelect').value;
  const newInput = document.getElementById('buyNewRiceNameInput');
  const newBadge = document.getElementById('buyNewRiceBadge');
  const newHint = document.getElementById('buyNewRiceHint');

  if (id === '__NEW__') {
    document.getElementById('buyKgPerBagInput').value = DEFAULT_KG_PER_BAG;
    document.getElementById('buyLitersPerKgInput').value = DEFAULT_LITERS_PER_KG;
    document.getElementById('buyConvInput').value = round2(DEFAULT_KG_PER_BAG * DEFAULT_LITERS_PER_KG);
    document.getElementById('buyPriceBagInput').value = '';
    document.getElementById('buyPriceKgInput').value = '';
    document.getElementById('buySellBagInput').value = '';
    if (newBadge) newBadge.classList.remove('hidden');
    if (newHint) newHint.textContent = '✨ Ketik nama jenis beras baru dari supplier, lalu lengkapi jumlah karung & harganya.';
    if (newInput) newInput.focus();
    updateBuyRiceActionButtons();
    updateBuyCalc();
    return;
  }

  // Jika user memilih beras yang sudah ada, kosongkan kolom jenis beras baru
  if (newInput && newInput.value.trim() !== '') {
    newInput.value = '';
  }
  if (newBadge) newBadge.classList.add('hidden');
  if (newHint) newHint.textContent = 'Isi kolom ini bila supplier membawa nama/merek beras baru — otomatis tersimpan ke daftar stok & kasir.';

  const rice = state.riceTypes.find(r => r.id === id);
  updateBuyRiceActionButtons();
  if (!rice) return;
  const kgBag = getKgPerBag(rice);
  const ratio = getLitersPerKg(rice);
  const litBag = round2(kgBag * ratio);
  document.getElementById('buyKgPerBagInput').value = kgBag;
  document.getElementById('buyLitersPerKgInput').value = ratio;
  document.getElementById('buyConvInput').value = litBag;
  document.getElementById('buyPriceBagInput').value = rice.costPerBag || '';
  document.getElementById('buyPriceKgInput').value = rice.costPerBag && kgBag > 0 ? Math.round(rice.costPerBag / kgBag) : '';
  document.getElementById('buySellBagInput').value = rice.sellPerBag || '';
  updateBuyCalc();
}

function onBuyNewRiceNameInput() {
  const newInput = document.getElementById('buyNewRiceNameInput');
  const sel = document.getElementById('buyRiceSelect');
  const badge = document.getElementById('buyNewRiceBadge');
  const hint = document.getElementById('buyNewRiceHint');
  const typed = (newInput?.value || '').trim();

  if (typed) {
    if (sel && sel.value !== '__NEW__') sel.value = '__NEW__';
    const existing = state.riceTypes.find(r => (r.name || '').trim().toLowerCase() === typed.toLowerCase());
    if (badge) {
      badge.classList.remove('hidden');
      badge.textContent = existing ? 'Sudah Ada' : 'Jenis Baru';
    }
    if (hint) {
      hint.textContent = existing
        ? `ℹ️ "${existing.name}" sudah ada di daftar — stok akan ditambahkan ke jenis tersebut.`
        : `✨ "${typed}" akan otomatis ditambahkan sebagai jenis beras baru di daftar stok, buka karung & kasir.`;
    }
  } else {
    if (badge) badge.classList.add('hidden');
    if (hint) hint.textContent = 'Isi kolom ini bila supplier membawa nama/merek beras baru — otomatis tersimpan ke daftar stok & kasir.';
  }
  updateBuyRiceActionButtons();
}

function updateBuyRiceActionButtons() {
  const id = document.getElementById('buyRiceSelect')?.value || '';
  const hasSelected = Boolean(id && id !== '__NEW__' && state.riceTypes.some(r => r.id === id));
  const btnEdit = document.getElementById('btnEditSelectedBuyRice');
  const btnDel = document.getElementById('btnDeleteSelectedBuyRice');
  if (btnEdit) {
    btnEdit.disabled = !hasSelected;
    btnEdit.style.opacity = hasSelected ? '1' : '0.45';
  }
  if (btnDel) {
    btnDel.disabled = !hasSelected;
    btnDel.style.opacity = hasSelected ? '1' : '0.45';
  }
}

function editSelectedBuyRice() {
  const id = document.getElementById('buyRiceSelect')?.value || '';
  if (!id || id === '__NEW__' || !state.riceTypes.some(r => r.id === id)) {
    showToast('Pilih jenis beras dari daftar terlebih dahulu untuk diedit!');
    return;
  }
  openRiceModal(id);
}

async function deleteSelectedBuyRice() {
  const id = document.getElementById('buyRiceSelect')?.value || '';
  if (!id || id === '__NEW__' || !state.riceTypes.some(r => r.id === id)) {
    showToast('Pilih jenis beras dari daftar terlebih dahulu untuk dihapus!');
    return;
  }
  await deleteRiceType(id);
}

function setBuyKgPreset(kg) {
  document.getElementById('buyKgPerBagInput').value = kg;
  onBuyKgChange();
}

function onBuyKgChange() {
  const kg = Math.max(0, parseFloat(document.getElementById('buyKgPerBagInput').value) || 0);
  const ratio = DEFAULT_LITERS_PER_KG;
  const ratioEl = document.getElementById('buyLitersPerKgInput');
  if (ratioEl) ratioEl.value = ratio;
  const autoLiters = round2(kg * ratio);
  document.getElementById('buyConvInput').value = autoLiters;

  const priceBag = parseFloat(document.getElementById('buyPriceBagInput').value) || 0;
  const priceKg = parseFloat(document.getElementById('buyPriceKgInput').value) || 0;
  if (priceBag > 0 && kg > 0) {
    document.getElementById('buyPriceKgInput').value = Math.round(priceBag / kg);
  } else if (priceKg > 0 && kg > 0) {
    document.getElementById('buyPriceBagInput').value = Math.round(priceKg * kg);
  }
  updateBuyCalc();
}

function onBuyManualLiterChange() {
  // Kalibrasi tetap 1 Kg = 1,25 L
  onBuyKgChange();
}

function onBuyPriceBagChange() {
  const kg = parseFloat(document.getElementById('buyKgPerBagInput').value) || 0;
  const priceBag = parseFloat(document.getElementById('buyPriceBagInput').value) || 0;
  document.getElementById('buyPriceKgInput').value = (kg > 0 && priceBag > 0) ? Math.round(priceBag / kg) : '';
  updateBuyCalc();
}

function onBuyPriceKgChange() {
  const kg = parseFloat(document.getElementById('buyKgPerBagInput').value) || 0;
  const priceKg = parseFloat(document.getElementById('buyPriceKgInput').value) || 0;
  document.getElementById('buyPriceBagInput').value = (kg > 0 && priceKg > 0) ? Math.round(priceKg * kg) : '';
  updateBuyCalc();
}

function updateBuyCalc() {
  const bags = parseFloat(document.getElementById('buyBagsInput').value) || 0;
  const kgBag = parseFloat(document.getElementById('buyKgPerBagInput').value) || 0;
  const ratio = DEFAULT_LITERS_PER_KG;
  const conv = round2(kgBag * ratio);
  const convEl = document.getElementById('buyConvInput');
  if (convEl) convEl.value = conv;
  const priceBag = parseFloat(document.getElementById('buyPriceBagInput').value) || 0;
  const sellBag = parseFloat(document.getElementById('buySellBagInput').value) || 0;

  const badgeEl = document.getElementById('buyAutoLiterBadge');
  if (badgeEl) badgeEl.textContent = `${formatNum(conv)} L/krg`;

  const totalKg = round2(bags * kgBag);
  const totalLiters = round2(bags * conv);
  const totalConvFormulaEl = document.getElementById('buyTotalConvFormula');
  const totalConvLitersEl = document.getElementById('buyTotalConvLiters');
  if (totalConvFormulaEl) {
    totalConvFormulaEl.textContent = `${formatNum(bags)} karung × ${formatNum(kgBag)} kg = ${formatNum(totalKg)} kg (× ${formatNum(ratio)})`;
  }
  if (totalConvLitersEl) {
    totalConvLitersEl.textContent = `${formatNum(totalLiters)} Liter`;
  }

  const costPerLiter = conv > 0 ? priceBag / conv : 0;
  const costPerKg = kgBag > 0 ? priceBag / kgBag : 0;
  document.getElementById('calcCostPerLiter').textContent = formatRp(costPerLiter) + ' / L';
  document.getElementById('calcCostFormula').textContent =
    `${formatNum(kgBag)} kg × ${formatNum(ratio)} = ${formatNum(conv)} Liter  •  ${formatRp(priceBag)} ÷ ${formatNum(conv)} L`;
  const kgInfoEl = document.getElementById('calcCostPerKgInfo');
  if (kgInfoEl) kgInfoEl.textContent = `Perkiraan modal per kg: ${formatRp(costPerKg)}/kg (total ${formatNum(totalKg)} kg)`;
  document.getElementById('calcTotalBuy').textContent =
    `Total Belanja: ${formatRp(bags * priceBag)} (${formatNum(bags)} Krg = ${formatNum(totalKg)} kg = ${formatNum(totalLiters)} Liter)`;

  const profitBag = sellBag - priceBag;
  document.getElementById('calcProfitBag').textContent = `Laba: ${formatRp(profitBag)}/Krg`;
  const sellEquivEl = document.getElementById('buySellAutoEquiv');
  if (sellEquivEl) {
    const sellLAuto = conv > 0 && sellBag > 0 ? Math.round(sellBag / conv) : 0;
    const sellKgAuto = kgBag > 0 && sellBag > 0 ? Math.round(sellBag / kgBag) : 0;
    sellEquivEl.textContent = sellBag > 0
      ? `Ekuivalen jual otomatis: ${formatRp(sellLAuto)}/L • ${formatRp(sellKgAuto)}/kg (1 kg = 1,25 L)`
      : 'Ekuivalen jual otomatis: Rp 0/L • Rp 0/kg (1 kg = 1,25 L)';
  }
}

function setBuyPaymentSource(src) {
  buyPaymentSource = src === 'cash_drawer' ? 'cash_drawer' : 'owner_bank';
  const isCash = buyPaymentSource === 'cash_drawer';
  const btnBank = document.getElementById('buyPayOptBank');
  const btnCash = document.getElementById('buyPayOptCash');
  const badge = document.getElementById('buyPaySourceBadge');
  const hint = document.getElementById('buyPaySourceHint');
  if (btnBank) btnBank.classList.toggle('active', !isCash);
  if (btnCash) btnCash.classList.toggle('active', isCash);
  if (badge) {
    badge.textContent = isCash ? 'Potong Kas Laci' : 'Bukan Kas Laci';
    badge.className = isCash ? 'badge badge-info' : 'badge badge-brand';
  }
  if (hint) {
    if (isCash) {
      hint.style.background = 'var(--info-light)';
      hint.style.borderColor = '#7dd3fc';
      hint.style.color = '#0c4a6e';
      hint.innerHTML = '💵 Dibayar memakai <b>Uang Kas Laci</b> — otomatis dicatat ke Kas Keluar (Belanja Stok) untuk mengurangi kas laci tanpa menggandakan HPP.';
    } else {
      hint.style.background = 'var(--brand-soft)';
      hint.style.borderColor = '#bbf7d0';
      hint.style.color = 'var(--brand-darker)';
      hint.innerHTML = '🏦 Dibayar dari rekening/uang <b>Owner di Bank</b> — <b>tidak mengurangi</b> Uang Kas Laci warung hari ini.';
    }
  }
}

async function savePurchase() {
  const riceId = document.getElementById('buyRiceSelect').value;
  const newRiceName = (document.getElementById('buyNewRiceNameInput')?.value || '').trim();
  let rice = newRiceName
    ? state.riceTypes.find(r => (r.name || '').trim().toLowerCase() === newRiceName.toLowerCase())
    : state.riceTypes.find(r => r.id === riceId);

  if (!newRiceName && !rice) {
    showToast('Pilih jenis beras atau ketik nama di kolom Jenis Beras Baru!');
    return;
  }

  const bags = round2(parseFloat(document.getElementById('buyBagsInput').value) || 0);
  const kgPerBag = round2(parseFloat(document.getElementById('buyKgPerBagInput').value) || DEFAULT_KG_PER_BAG);
  const litersPerKg = DEFAULT_LITERS_PER_KG;
  const conv = round2(kgPerBag * DEFAULT_LITERS_PER_KG);
  const pricePerBag = Math.round(parseFloat(document.getElementById('buyPriceBagInput').value) || 0);
  const sellPerBag = Math.round(parseFloat(document.getElementById('buySellBagInput').value) || 0);
  const supplierName = document.getElementById('buySupplierInput').value.trim();
  const paymentSource = buyPaymentSource === 'cash_drawer' ? 'cash_drawer' : 'owner_bank';
  const paidFromCash = paymentSource === 'cash_drawer';
  const paymentSourceLabel = paidFromCash
    ? 'Uang Kas Laci Warung'
    : 'Uang Owner di Bank (Bukan Uang Kas)';

  if (bags <= 0 || kgPerBag <= 0 || conv <= 0 || pricePerBag <= 0) {
    showToast('Lengkapi jumlah karung, berat kg & harga beli!');
    return;
  }

  const buyDate = document.getElementById('buyDateInput')?.value || activeDate || getLocalDateStr();
  const payload = {
    riceId: newRiceName ? '' : riceId,
    newRiceName,
    supplierName,
    bags,
    kgPerBag,
    litersPerKg,
    litersPerBag: conv,
    pricePerBag,
    sellPerBag,
    paymentSource,
    paymentSourceLabel,
    paidFromCash,
    date: buyDate,
    timestamp: getLocalTimeStr()
  };

  let savedName = newRiceName || (rice ? rice.name : 'Beras');
  let savedRiceId = rice ? rice.id : '';
  let wasCreated = false;

  if (isServerOnline) {
    try {
      const res = await apiFetch('/api/purchases', { method: 'POST', body: JSON.stringify(payload) });
      savedName = res.rice?.name || savedName;
      savedRiceId = res.rice?.id || savedRiceId;
      wasCreated = Boolean(res.createdNewRice);
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menyimpan pembelian: ' + err.message);
      return;
    }
  } else {
    if (!rice && newRiceName) {
      rice = {
        id: 'r' + Date.now(),
        name: newRiceName,
        kgPerBag,
        litersPerKg,
        litersPerBag: conv,
        costPerBag: pricePerBag,
        sellPerBag,
        stockBags: 0
      };
      state.riceTypes.push(rice);
      wasCreated = true;
    }
    savedName = rice.name;
    savedRiceId = rice.id;

    const addedLiters = round2(bags * conv);
    const totalBuy = Math.round(bags * pricePerBag);
    rice.kgPerBag = kgPerBag;
    rice.litersPerKg = litersPerKg;
    rice.litersPerBag = conv;
    rice.costPerBag = pricePerBag;
    if (sellPerBag > 0) rice.sellPerBag = sellPerBag;
    // Pembelian supplier menambah stok karung utuh di gudang
    rice.stockBags = round2((rice.stockBags || 0) + bags);

    const purchaseId = 'BLI-' + Date.now();
    let linkedCashOutId = null;
    if (paidFromCash) {
      linkedCashOutId = 'KAS-' + (Date.now() + 1);
      state.cashOuts.unshift({
        id: linkedCashOutId,
        date: payload.date,
        timestamp: payload.timestamp,
        category: 'belanja_stok',
        affectsProfit: false,
        amount: totalBuy,
        note: `Belanja supplier: ${rice.name} (${bags} karung × ${kgPerBag} kg @ ${pricePerBag.toLocaleString('id-ID')})`,
        linkedPurchaseId: purchaseId
      });
    }
    state.purchases.unshift({
      id: purchaseId,
      ...payload,
      riceId: rice.id,
      riceName: rice.name,
      addedLiters,
      costPerLiter: Math.round(pricePerBag / conv),
      totalBuy,
      linkedCashOutId
    });
    saveLocalCache();
    refreshAllViews();
  }

  const newInput = document.getElementById('buyNewRiceNameInput');
  if (newInput) newInput.value = '';
  if (savedRiceId) {
    const bSel = document.getElementById('buyRiceSelect');
    if (bSel && state.riceTypes.some(r => r.id === savedRiceId)) {
      bSel.value = savedRiceId;
      onBuyRiceChange();
    }
  }
  document.getElementById('buyBagsInput').value = 1;
  setBuyPaymentSource('owner_bank');
  const payNote = paidFromCash ? ' (bayar dari Kas Laci)' : ' (bayar dari Bank Owner)';
  showToast(wasCreated
    ? `✨ Jenis beras baru "${savedName}" ditambahkan (+${formatNum(bags)} karung)${payNote}!`
    : `Stok karung utuh ${savedName} bertambah +${formatNum(bags)} karung${payNote}!`);
}

// =============================================================================
// FITUR BUKA KARUNG & MIX KE KOTAK TIPE HARGA ECERAN
// =============================================================================
function renderOpenBagBoard() {
  const grid = document.getElementById('openBagAllRiceGrid');
  const countBadge = document.getElementById('openBagTotalTypesBadge');
  const tierStatus = document.getElementById('openBagTierStatus');
  if (!grid) return;

  const query = (document.getElementById('openBagSearchInput')?.value || '').trim().toLowerCase();
  const allRice = state.riceTypes || [];
  if (countBadge) countBadge.textContent = `${allRice.length} Jenis Karung`;

  const owner = isOwnerUser();
  const selectedTierId = document.getElementById('openBagTierSelect')?.value || '';
  const tier = (state.retailTiers || []).find(t => t.id === selectedTierId) || (state.retailTiers || [])[0];
  if (tierStatus && tier) {
    tierStatus.textContent = owner
      ? `Isi saat ini: ${formatNum(tier.stockLiters)} L • Modal Mix: ${formatRp(tier.avgCostPerLiter)}/L • ${tier.mixNotes || 'Siap diisi/mix'}`
      : `Isi saat ini: ${formatNum(tier.stockLiters)} L • ${tier.mixNotes || 'Siap diisi/mix'}`;
  }

  const filtered = query
    ? allRice.filter(r => (r.name || '').toLowerCase().includes(query))
    : allRice;

  if (filtered.length === 0) {
    grid.innerHTML = '<div class="empty-state" style="padding:14px;">Tidak ada jenis beras yang cocok.</div>';
    renderOpenBagTodayHistory();
    return;
  }

  const selectedId = document.getElementById('openBagRiceSelect')?.value || '';
  const targetLabel = tier ? formatRp(tier.pricePerLiter) + '/L' : 'Kotak';
  grid.innerHTML = filtered.map(r => {
    const kgBag = getKgPerBag(r);
    const litBag = getLitersPerBag(r);
    const costL = getCostPerLiter(r);
    const bags = Number(r.stockBags) || 0;
    const canOpen = bags >= 1 && Boolean(tier);
    const isSelected = r.id === selectedId;
    const borderStyle = isSelected
      ? 'border:2px solid #d97706;background:#fffbeb;'
      : 'border:1px solid var(--border);background:var(--surface);';

    return `
      <div class="item-row" style="${borderStyle}cursor:pointer;padding:9px 11px;" onclick="selectOpenBagRice('${escapeHtml(r.id)}')">
        <div style="min-width:0;flex:1;">
          <div class="item-title" style="font-size:13.5px;">
            ${escapeHtml(r.name)}
            ${bags === 0 ? '<span class="badge badge-slate">Karung Habis</span>' : ''}
            ${bags === 1 ? '<span class="badge badge-danger">Sisa 1 Krg</span>' : ''}
          </div>
          <div class="item-sub" style="font-size:11.5px;">
            Gudang: <b style="color:var(--brand-dark);">${formatNum(bags)} Krg</b> • 1 Krg (${formatNum(kgBag)}kg) = <b>+${formatNum(litBag)} L</b>${owner ? ` • Modal ${formatRp(costL)}/L` : ''}
          </div>
        </div>
        <button
          type="button"
          onclick="event.stopPropagation(); performOpenBag('${escapeHtml(r.id)}', 1, 'Buka 1 karung ke ${escapeHtml(targetLabel)}')"
          ${canOpen ? '' : 'disabled style="opacity:0.4;"'}
          class="btn btn-blue-soft btn-xs"
          style="flex-shrink:0;"
        >✂️ Buka 1 Krg</button>
      </div>
    `;
  }).join('');

  renderOpenBagTodayHistory();
}

function renderOpenBagTodayHistory() {
  const container = document.getElementById('openBagTodayList');
  const badge = document.getElementById('openBagTodayBadge');
  const dateLbl = document.getElementById('openBagHistoryDateLabel');
  if (!container) return;

  const targetDate = document.getElementById('openBagDateInput')?.value || activeDate || getLocalDateStr();
  const todayStr = getLocalDateStr();
  if (dateLbl) dateLbl.textContent = targetDate === todayStr ? 'Hari Ini' : formatDateId(targetDate);

  const list = (state.bagOpens || []).filter(b => b.date === targetDate);
  if (badge) badge.textContent = `${list.length} kali`;

  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state" style="padding:12px;font-size:12.5px;">Belum ada karung dibuka pada tanggal ini.</div>';
    return;
  }

  const owner = isOwnerUser();
  container.innerHTML = list.map(b => `
    <div class="item-row" style="flex-direction:column;align-items:stretch;gap:8px;padding:10px 12px;background:var(--surface);">
      <div style="min-width:0;">
        <div class="item-title" style="font-size:15px;">
          ✂️ ${formatNum(b.bags)} Krg ${escapeHtml(b.riceName)} → ${escapeHtml(b.tierName || 'Kotak Eceran')}
        </div>
        <div class="item-sub" style="font-size:13px;">
          ${escapeHtml(b.timestamp || '')} • <b>+${formatNum(b.addedLiters)} L</b>${b.cashierName ? ` • Petugas: <b>${escapeHtml(b.cashierName)}</b>` : ''}${owner && b.newAvgCost ? ` • Modal Mix: ${formatRp(b.newAvgCost)}/L` : ''}
        </div>
        ${b.note ? `<div style="font-size:12.5px;color:var(--text-muted);margin-top:2px;">Catatan: ${escapeHtml(b.note)}</div>` : ''}
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;padding-top:6px;border-top:1px dashed var(--border);">
        <button type="button" onclick="openEditBagOpenModal('${escapeHtml(b.id)}')" class="btn btn-amber-soft btn-xs">✏️ Edit</button>
        <button type="button" onclick="deleteBagOpen('${escapeHtml(b.id)}')" class="btn btn-danger-soft btn-xs">🗑️ Hapus</button>
      </div>
    </div>
  `).join('');
}

function openEditBagOpenModal(id) {
  const entry = (state.bagOpens || []).find(b => b.id === id);
  if (!entry) {
    showToast('Riwayat buka karung tidak ditemukan');
    return;
  }

  document.getElementById('editOpenBagId').value = entry.id;
  document.getElementById('mOpenBagDate').value = entry.date || activeDate || getLocalDateStr();
  document.getElementById('mOpenBagQty').value = entry.bags || 1;
  document.getElementById('mOpenBagNote').value = entry.note || '';

  const riceSel = document.getElementById('mOpenBagRice');
  const tierSel = document.getElementById('mOpenBagTier');
  if (riceSel) {
    riceSel.innerHTML = (state.riceTypes || []).map(r =>
      `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)} (Gudang: ${formatNum(r.stockBags)} Krg)</option>`
    ).join('');
    const matchedRice = state.riceTypes.find(r => r.id === entry.riceId || r.name === entry.riceName);
    if (matchedRice) riceSel.value = matchedRice.id;
  }
  if (tierSel) {
    tierSel.innerHTML = (state.retailTiers || []).map(t =>
      `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} — ${formatRp(t.pricePerLiter)}/L (Kotak: ${formatNum(t.stockLiters)} L)</option>`
    ).join('');
    const matchedTier = (state.retailTiers || []).find(t => t.id === entry.tierId || t.name === entry.tierName);
    if (matchedTier) tierSel.value = matchedTier.id;
  }

  updateEditOpenBagPreview();
  document.getElementById('openBagEditModal')?.classList.remove('hidden');
}

function closeOpenBagEditModal() {
  document.getElementById('openBagEditModal')?.classList.add('hidden');
}

function setEditOpenBagQty(val) {
  const el = document.getElementById('mOpenBagQty');
  if (el) el.value = val;
  updateEditOpenBagPreview();
}

function updateEditOpenBagPreview() {
  const id = document.getElementById('editOpenBagId')?.value || '';
  const entry = (state.bagOpens || []).find(b => b.id === id);
  const riceId = document.getElementById('mOpenBagRice')?.value || '';
  const tierId = document.getElementById('mOpenBagTier')?.value || '';
  const qty = round2(parseFloat(document.getElementById('mOpenBagQty')?.value) || 0);
  const preview = document.getElementById('mOpenBagPreview');
  if (!preview) return;

  const rice = state.riceTypes.find(r => r.id === riceId);
  const tier = (state.retailTiers || []).find(t => t.id === tierId);
  if (!rice || !tier) {
    preview.textContent = 'Pilih jenis beras karungan dan kotak tujuan.';
    return;
  }

  const oldRice = entry ? state.riceTypes.find(r => r.id === entry.riceId || r.name === entry.riceName) : null;
  const availBags = oldRice && oldRice.id === rice.id
    ? round2((rice.stockBags || 0) + (Number(entry.bags) || 0))
    : round2(rice.stockBags || 0);
  const litBag = getLitersPerBag(rice);
  const addedL = round2(Math.max(0, qty) * litBag);

  if (qty <= 0) {
    preview.style.background = 'var(--danger-soft)';
    preview.style.borderColor = '#fca5a5';
    preview.style.color = '#991b1b';
    preview.textContent = '⚠️ Jumlah karung harus lebih dari 0.';
  } else if (availBags < qty) {
    preview.style.background = 'var(--danger-soft)';
    preview.style.borderColor = '#fca5a5';
    preview.style.color = '#991b1b';
    preview.textContent = `⚠️ Stok karung utuh ${rice.name} tidak cukup (tersedia ${formatNum(availBags)} Krg).`;
  } else {
    preview.style.background = 'var(--accent-soft)';
    preview.style.borderColor = '#f59e0b';
    preview.style.color = '#92400e';
    preview.textContent = `✂️ ${formatNum(qty)} Krg ${rice.name} → +${formatNum(addedL)} L ke ${tier.name} (Sisa gudang: ${formatNum(round2(availBags - qty))} Krg)`;
  }
}

async function saveOpenBagEdit() {
  const id = document.getElementById('editOpenBagId')?.value || '';
  const entry = (state.bagOpens || []).find(b => b.id === id);
  if (!entry) {
    showToast('Riwayat buka karung tidak ditemukan');
    return;
  }

  const date = document.getElementById('mOpenBagDate')?.value || entry.date || getLocalDateStr();
  const riceId = document.getElementById('mOpenBagRice')?.value || '';
  const tierId = document.getElementById('mOpenBagTier')?.value || '';
  const qty = round2(parseFloat(document.getElementById('mOpenBagQty')?.value) || 0);
  const note = (document.getElementById('mOpenBagNote')?.value || '').trim();

  const newRice = state.riceTypes.find(r => r.id === riceId);
  const newTier = (state.retailTiers || []).find(t => t.id === tierId);
  if (!newRice) {
    showToast('Pilih jenis beras karungan terlebih dahulu!');
    return;
  }
  if (!newTier) {
    showToast('Pilih kotak harga eceran tujuan terlebih dahulu!');
    return;
  }
  if (qty <= 0) {
    showToast('Jumlah karung harus lebih dari 0!');
    return;
  }

  const oldRice = state.riceTypes.find(r => r.id === entry.riceId || r.name === entry.riceName);
  const availBags = oldRice && oldRice.id === newRice.id
    ? round2((newRice.stockBags || 0) + (Number(entry.bags) || 0))
    : round2(newRice.stockBags || 0);
  if (availBags < qty) {
    showToast(`Stok karung utuh ${newRice.name} tidak cukup (tersedia ${formatNum(availBags)} Krg)!`);
    return;
  }

  const litPerBag = getLitersPerBag(newRice);
  const payload = { date, riceId: newRice.id, tierId: newTier.id, bags: qty, litersPerBag: litPerBag, note };

  if (isServerOnline) {
    try {
      await apiFetch('/api/open-bag/' + encodeURIComponent(id), {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal mengubah riwayat buka karung: ' + err.message);
      return;
    }
  } else {
    // 1. Kembalikan efek lama
    if (oldRice) {
      oldRice.stockBags = round2((oldRice.stockBags || 0) + (Number(entry.bags) || 0));
    }
    const oldTier = (state.retailTiers || []).find(t => t.id === entry.tierId || t.name === entry.tierName);
    if (oldTier) {
      const curL = round2(Number(oldTier.stockLiters) || 0);
      const curV = getTierCostValue(oldTier);
      const remL = Math.max(0, round2(curL - (Number(entry.addedLiters) || 0)));
      const remV = remL > 0 ? Math.max(0, round2(curV - (Number(entry.addedValue) || 0))) : 0;
      oldTier.stockLiters = remL;
      oldTier.stockCostValue = remV;
      if (remL > 0 && remV > 0) oldTier.avgCostPerLiter = Math.round(remV / remL);
      else if (entry.prevAvgCost > 0) oldTier.avgCostPerLiter = entry.prevAvgCost;
    }

    // 2. Terapkan nilai baru (kalibrasi 1 kg = 1,25 L & total modal eksak)
    const kgBag = getKgPerBag(newRice);
    const totalAddedKg = round2(qty * kgBag);
    const addedLiters = round2(totalAddedKg * DEFAULT_LITERS_PER_KG);
    const addedValue = Math.round(qty * (Number(newRice.costPerBag) || 0));
    const prevL = round2(Number(newTier.stockLiters) || 0);
    const prevAvg = Math.round(Number(newTier.avgCostPerLiter) || 0);
    const prevV = getTierCostValue(newTier);

    newRice.stockBags = Math.max(0, round2((newRice.stockBags || 0) - qty));
    const newL = round2(prevL + addedLiters);
    const newTotalV = round2(prevV + addedValue);
    newTier.stockLiters = newL;
    newTier.stockCostValue = newTotalV;
    newTier.avgCostPerLiter = newL > 0
      ? Math.round(newTotalV / newL)
      : Math.round(getCostPerLiter(newRice));

    const names = (newTier.mixNotes || '').replace(/^Mix:\s*/i, '').split('+').map(s => s.trim()).filter(Boolean);
    if (!names.some(n => n.toLowerCase() === newRice.name.toLowerCase())) names.push(newRice.name);
    const recent = names.slice(-3);
    newTier.mixNotes = recent.length > 1 ? `Mix: ${recent.join(' + ')}` : (recent[0] || newRice.name);

    entry.date = date;
    entry.riceId = newRice.id;
    entry.riceName = newRice.name;
    entry.tierId = newTier.id;
    entry.tierName = newTier.name;
    entry.tierPricePerLiter = newTier.pricePerLiter;
    entry.bags = qty;
    entry.kgPerBag = getKgPerBag(newRice);
    entry.litersPerBag = litPerBag;
    entry.addedLiters = addedLiters;
    entry.addedValue = addedValue;
    entry.prevAvgCost = prevAvg;
    entry.newAvgCost = newTier.avgCostPerLiter;
    entry.note = note;
    entry.stockBagsAfter = newRice.stockBags;
    entry.stockLitersAfter = newTier.stockLiters;
    entry.editedAt = getLocalTimeStr();
    entry.editedBy = currentUser ? currentUser.username : '';

    saveLocalCache();
    refreshAllViews();
  }

  closeOpenBagEditModal();
  showToast('✏️ Riwayat buka karung berhasil diperbarui!');
}

function selectOpenBagRice(riceId) {
  const sel = document.getElementById('openBagRiceSelect');
  if (!sel) return;
  sel.value = riceId;
  renderOpenBagBoard();
  updateOpenBagPreview();
}

function setOpenBagQty(val) {
  document.getElementById('openBagQtyInput').value = val;
  updateOpenBagPreview();
}

function updateOpenBagPreview() {
  const sel = document.getElementById('openBagRiceSelect');
  const tierSel = document.getElementById('openBagTierSelect');
  if (!sel) return;
  const rice = state.riceTypes.find(r => r.id === sel.value);
  const tier = (state.retailTiers || []).find(t => t.id === (tierSel?.value || '')) || (state.retailTiers || [])[0];
  const qty = round2(parseFloat(document.getElementById('openBagQtyInput').value) || 0);

  const bagsEl = document.getElementById('openBagPreviewBags');
  const bagsDeltaEl = document.getElementById('openBagPreviewBagsDelta');
  const litEl = document.getElementById('openBagPreviewLiters');
  const litDeltaEl = document.getElementById('openBagPreviewLitersDelta');
  const btn = document.getElementById('btnExecuteOpenBag');

  if (!rice || !tier) {
    bagsEl.textContent = '-';
    bagsDeltaEl.textContent = '-';
    litEl.textContent = '-';
    litDeltaEl.textContent = '-';
    return;
  }

  const curBags = Number(rice.stockBags) || 0;
  const curLiters = round2(Number(tier.stockLiters) || 0);
  const kgBag = getKgPerBag(rice);
  const totalAddedKg = round2(Math.max(0, qty) * kgBag);
  const addedLiters = round2(totalAddedKg * DEFAULT_LITERS_PER_KG);
  const nextBags = round2(curBags - Math.max(0, qty));
  const nextLiters = round2(curLiters + addedLiters);

  // Hitung perkiraan modal mix: total seluruh harga karung dibagi total liter (1 kg = 1,25 L)
  const prevVal = getTierCostValue(tier);
  const addedVal = Math.round(Math.max(0, qty) * (Number(rice.costPerBag) || 0));
  const nextTotalVal = round2(prevVal + addedVal);
  const nextAvgCost = nextLiters > 0 ? Math.round(nextTotalVal / nextLiters) : Math.round(getCostPerLiter(rice));

  const insufficient = qty <= 0 || curBags < qty;

  bagsEl.textContent = `${formatNum(curBags)} → ${formatNum(Math.max(0, nextBags))} Krg`;
  bagsEl.style.color = insufficient ? 'var(--danger)' : 'var(--text)';
  bagsDeltaEl.textContent = curBags < qty
    ? `⚠️ Stok karung utuh kurang (tersedia ${formatNum(curBags)} krg)`
    : `${rice.name} (-${formatNum(qty)} krg / ${formatNum(totalAddedKg)} kg)`;
  bagsDeltaEl.style.color = curBags < qty ? 'var(--danger)' : 'var(--text-muted)';

  litEl.textContent = `${formatNum(curLiters)} → ${formatNum(nextLiters)} L`;
  litDeltaEl.textContent = isOwnerUser()
    ? `+${formatNum(addedLiters)} L • Modal Mix: ${formatRp(nextTotalVal)} ÷ ${formatNum(nextLiters)} L = ${formatRp(nextAvgCost)}/L`
    : `+${formatNum(addedLiters)} L ke kotak ${formatRp(tier.pricePerLiter)}/L`;

  if (btn) {
    btn.disabled = insufficient;
    btn.style.opacity = insufficient ? '0.55' : '1';
  }
}

async function executeOpenBag() {
  const riceId = document.getElementById('openBagRiceSelect').value;
  const tierId = document.getElementById('openBagTierSelect')?.value || '';
  const qty = round2(parseFloat(document.getElementById('openBagQtyInput').value) || 0);
  const note = document.getElementById('openBagNoteInput').value.trim();
  const ok = await performOpenBag(riceId, qty, note, tierId);
  if (ok) {
    document.getElementById('openBagQtyInput').value = 1;
    document.getElementById('openBagNoteInput').value = '';
    updateOpenBagPreview();
  }
}

async function performOpenBag(riceId, bags, note = '', explicitTierId = '') {
  const rice = state.riceTypes.find(r => r.id === riceId);
  if (!rice) {
    showToast('Pilih jenis beras karungan terlebih dahulu!');
    return false;
  }
  const tierId = explicitTierId || document.getElementById('openBagTierSelect')?.value || (state.retailTiers[0]?.id || '');
  const tier = (state.retailTiers || []).find(t => t.id === tierId);
  if (!tier) {
    showToast('Pilih kotak tipe harga eceran tujuan terlebih dahulu!');
    return false;
  }
  const qty = round2(Number(bags) || 0);
  if (qty <= 0) {
    showToast('Jumlah karung yang dibuka harus lebih dari 0!');
    return false;
  }
  if ((rice.stockBags || 0) < qty) {
    showToast(`Stok karung utuh ${rice.name} tidak cukup (tersedia ${formatNum(rice.stockBags)} krg)!`);
    return false;
  }

  const litPerBag = getLitersPerBag(rice);
  const addedLiters = round2(qty * litPerBag);
  const openDate = document.getElementById('openBagDateInput')?.value || activeDate || getLocalDateStr();
  const payload = {
    riceId,
    tierId: tier.id,
    bags: qty,
    litersPerBag: litPerBag,
    note,
    date: openDate,
    timestamp: getLocalTimeStr()
  };

  if (isServerOnline) {
    try {
      await apiFetch('/api/open-bag', { method: 'POST', body: JSON.stringify(payload) });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal buka karung: ' + err.message);
      return false;
    }
  } else {
    const kgBag = getKgPerBag(rice);
    const totalAddedKg = round2(qty * kgBag);
    const exactAddedLiters = round2(totalAddedKg * DEFAULT_LITERS_PER_KG);
    const addedValue = Math.round(qty * (Number(rice.costPerBag) || 0));
    const prevLiters = round2(Number(tier.stockLiters) || 0);
    const prevAvgCost = Math.round(Number(tier.avgCostPerLiter) || 0);
    const prevVal = getTierCostValue(tier);

    rice.stockBags = Math.max(0, round2((rice.stockBags || 0) - qty));
    const newLiters = round2(prevLiters + exactAddedLiters);
    const newTotalVal = round2(prevVal + addedValue);
    tier.stockLiters = newLiters;
    tier.stockCostValue = newTotalVal;
    tier.avgCostPerLiter = newLiters > 0 ? Math.round(newTotalVal / newLiters) : Math.round(getCostPerLiter(rice));

    const names = (tier.mixNotes || '').replace(/^Mix:\s*/i, '').split('+').map(s => s.trim()).filter(Boolean);
    if (!names.some(n => n.toLowerCase() === rice.name.toLowerCase())) names.push(rice.name);
    const recent = names.slice(-3);
    tier.mixNotes = recent.length > 1 ? `Mix: ${recent.join(' + ')}` : (recent[0] || rice.name);

    if (!Array.isArray(state.bagOpens)) state.bagOpens = [];
    state.bagOpens.unshift({
      id: 'BKA-' + Date.now(),
      ...payload,
      riceName: rice.name,
      tierName: tier.name,
      tierPricePerLiter: tier.pricePerLiter,
      kgPerBag: getKgPerBag(rice),
      addedLiters,
      addedValue,
      prevAvgCost,
      newAvgCost: tier.avgCostPerLiter,
      cashierName: currentUser ? currentUser.username : '',
      stockBagsAfter: rice.stockBags,
      stockLitersAfter: tier.stockLiters
    });
    saveLocalCache();
    refreshAllViews();
  }

  showToast(`✂️ ${formatNum(qty)} krg ${rice.name} (+${formatNum(addedLiters)} L) dituang ke ${tier.name}!`);
  return true;
}

async function deleteBagOpen(id) {
  if (!confirm('Batalkan buka karung ini? Stok karung utuh akan dikembalikan & isi kotak eceran dikurangi.')) return;
  if (isServerOnline) {
    try {
      await apiFetch('/api/open-bag/' + encodeURIComponent(id), { method: 'DELETE' });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal membatalkan buka karung: ' + err.message);
      return;
    }
  } else {
    const entry = (state.bagOpens || []).find(b => b.id === id);
    if (entry) {
      const rice = state.riceTypes.find(r => r.id === entry.riceId || r.name === entry.riceName);
      if (rice) rice.stockBags = round2((rice.stockBags || 0) + (Number(entry.bags) || 0));
      const tier = (state.retailTiers || []).find(t => t.id === entry.tierId || t.name === entry.tierName);
      if (tier) {
        const curL = round2(Number(tier.stockLiters) || 0);
        const curV = getTierCostValue(tier);
        const remL = Math.max(0, round2(curL - (Number(entry.addedLiters) || 0)));
        const remV = remL > 0 ? Math.max(0, round2(curV - (Number(entry.addedValue) || 0))) : 0;
        tier.stockLiters = remL;
        tier.stockCostValue = remV;
        if (remL > 0 && remV > 0) tier.avgCostPerLiter = Math.round(remV / remL);
        else if (entry.prevAvgCost > 0) tier.avgCostPerLiter = entry.prevAvgCost;
      }
    }
    state.bagOpens = (state.bagOpens || []).filter(b => b.id !== id);
    saveLocalCache();
    refreshAllViews();
  }
  showToast('Riwayat buka karung dibatalkan & stok dikembalikan');
}

// =============================================================================
// FITUR PINDAH WARUNG ICIH / EMPUD (2 LOKASI KARUNG + SPREAD Rp 5.000/KARUNG)
// =============================================================================
function renderIcihSection() {
  const snap = buildStockSnapshot(state.riceTypes, state.retailTiers);
  const elGirang = document.getElementById('icihSumGirang');
  const elIcih = document.getElementById('icihSumIcih');
  if (elGirang) elGirang.textContent = `${formatNum(snap.totalBagsGirang)} Karung`;
  if (elIcih) elIcih.textContent = `${formatNum(snap.totalBagsIcih)} Karung`;

  updateIcihTransferPreview();
  renderIcihTransferList();
  if (isOwnerUser()) {
    updateIcihPaymentPreview();
    renderIcihPaymentList();
  }
}

function setIcihTransferQty(val) {
  const el = document.getElementById('icihTransferQtyInput');
  if (el) el.value = val;
  updateIcihTransferPreview();
}

function updateIcihTransferPreview() {
  const sel = document.getElementById('icihTransferRiceSelect');
  const gEl = document.getElementById('icihTrfPreviewGirang');
  const iEl = document.getElementById('icihTrfPreviewIcih');
  const hintEl = document.getElementById('icihTrfHint');
  const btn = document.getElementById('btnExecuteIcihTransfer');
  if (!sel || !gEl || !iEl) return;

  const rice = state.riceTypes.find(r => r.id === sel.value);
  const qty = Math.floor(Number(document.getElementById('icihTransferQtyInput')?.value) || 0);
  if (!rice) {
    gEl.textContent = '-';
    iEl.textContent = '-';
    if (btn) btn.disabled = true;
    return;
  }

  const curG = Number(rice.stockBags) || 0;
  const curI = Number(rice.stockBagsIcih) || 0;
  const insufficient = qty < 1 || curG < qty;

  gEl.textContent = `${formatNum(curG)} → ${formatNum(Math.max(0, round2(curG - Math.max(0, qty))))} Krg`;
  gEl.style.color = insufficient ? 'var(--danger)' : 'var(--text)';
  iEl.textContent = `${formatNum(curI)} → ${formatNum(round2(curI + Math.max(0, qty)))} Krg`;

  if (hintEl) {
    if (curG < qty) {
      hintEl.style.color = 'var(--danger)';
      hintEl.textContent = `⚠️ Stok Warung Girang untuk ${rice.name} tidak cukup (tersedia ${formatNum(curG)} Krg).`;
    } else {
      hintEl.style.color = '#0c4a6e';
      hintEl.innerHTML = `ℹ️ Pindah <b>${formatNum(Math.max(0, qty))} Krg ${escapeHtml(rice.name)}</b> ke Warung Icih/Empud — <b>belum menambah omset penjualan</b> sampai pembayaran diterima.`;
    }
  }
  if (btn) {
    btn.disabled = insufficient;
    btn.style.opacity = insufficient ? '0.55' : '1';
  }
}

async function executeIcihTransfer() {
  const riceId = document.getElementById('icihTransferRiceSelect')?.value || '';
  const rice = state.riceTypes.find(r => r.id === riceId);
  if (!rice) {
    showToast('Pilih jenis beras terlebih dahulu!');
    return;
  }
  const bags = Math.floor(Number(document.getElementById('icihTransferQtyInput')?.value) || 0);
  if (!Number.isInteger(bags) || bags < 1) {
    showToast('Jumlah karung minimal 1 karung (bilangan bulat)!');
    return;
  }
  if ((rice.stockBags || 0) < bags) {
    showToast(`Stok Warung Girang tidak cukup (tersedia ${formatNum(rice.stockBags)} Krg)!`);
    return;
  }

  const date = document.getElementById('icihTransferDateInput')?.value || activeDate || getLocalDateStr();
  const note = (document.getElementById('icihTransferNoteInput')?.value || '').trim();
  const payload = { riceId: rice.id, bags, date, timestamp: getLocalTimeStr(), note };

  if (isServerOnline) {
    try {
      await apiFetch('/api/icih/transfer', { method: 'POST', body: JSON.stringify(payload) });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal pindah karung: ' + err.message);
      return;
    }
  } else {
    rice.stockBags = Math.max(0, round2((rice.stockBags || 0) - bags));
    rice.stockBagsIcih = round2((rice.stockBagsIcih || 0) + bags);
    if (!Array.isArray(state.icihTransfers)) state.icihTransfers = [];
    state.icihTransfers.unshift({
      id: 'TRF-' + Date.now(),
      ...payload,
      riceName: rice.name,
      kgPerBag: getKgPerBag(rice),
      cashierName: currentUser ? currentUser.username : '',
      stockGirangAfter: rice.stockBags,
      stockIcihAfter: rice.stockBagsIcih
    });
    saveLocalCache();
    refreshAllViews();
  }

  document.getElementById('icihTransferQtyInput').value = 1;
  document.getElementById('icihTransferNoteInput').value = '';
  showToast(`🚚 ${formatNum(bags)} Krg ${rice.name} dipindah ke Warung Icih/Empud!`);
}

function renderIcihTransferList() {
  const container = document.getElementById('icihTransferList');
  const badge = document.getElementById('icihTransferCountBadge');
  if (!container) return;
  const list = (state.icihTransfers || []).slice(0, 15);
  if (badge) badge.textContent = `${(state.icihTransfers || []).length} kali`;
  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state" style="padding:12px;font-size:13px;">Belum ada riwayat pindah karung ke Warung Icih/Empud.</div>';
    return;
  }
  container.innerHTML = list.map(t => `
    <div class="item-row" style="flex-direction:column;align-items:stretch;gap:6px;padding:9px 11px;">
      <div>
        <div class="item-title" style="font-size:14.5px;">
          🚚 ${formatNum(t.bags)} Krg ${escapeHtml(t.riceName)} → Warung Icih
        </div>
        <div class="item-sub" style="font-size:12.5px;">
          ${escapeHtml(t.date || '')} • ${escapeHtml(t.timestamp || '')}${t.cashierName ? ` • 👤 ${escapeHtml(t.cashierName)}` : ''}${t.note ? ` • ${escapeHtml(t.note)}` : ''}
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;padding-top:5px;border-top:1px dashed var(--border);">
        <button type="button" onclick="deleteIcihTransfer('${escapeHtml(t.id)}')" class="btn btn-danger-soft btn-xs">🗑️ Batalkan Pindah</button>
      </div>
    </div>
  `).join('');
}

async function deleteIcihTransfer(id) {
  if (!confirm('Batalkan pindah karung ini? Karung akan dikembalikan dari Warung Icih/Empud ke Warung Girang.')) return;
  if (isServerOnline) {
    try {
      await apiFetch('/api/icih/transfer/' + encodeURIComponent(id), { method: 'DELETE' });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal membatalkan pindah: ' + err.message);
      return;
    }
  } else {
    const entry = (state.icihTransfers || []).find(t => t.id === id);
    if (entry) {
      const rice = state.riceTypes.find(r => r.id === entry.riceId || r.name === entry.riceName);
      if (rice) {
        if ((rice.stockBagsIcih || 0) < (Number(entry.bags) || 0)) {
          showToast(`Tidak bisa dibatalkan: sisa stok ${rice.name} di Warung Icih hanya ${formatNum(rice.stockBagsIcih || 0)} Krg!`);
          return;
        }
        rice.stockBagsIcih = Math.max(0, round2((rice.stockBagsIcih || 0) - (Number(entry.bags) || 0)));
        rice.stockBags = round2((rice.stockBags || 0) + (Number(entry.bags) || 0));
      }
    }
    state.icihTransfers = (state.icihTransfers || []).filter(t => t.id !== id);
    saveLocalCache();
    refreshAllViews();
  }
  showToast('Pindah karung dibatalkan & stok dikembalikan ke Warung Girang');
}

function setIcihPayQty(val) {
  const el = document.getElementById('icihPayQtyInput');
  if (el) el.value = val;
  updateIcihPaymentPreview();
}

function setIcihPayMethod(method) {
  icihPaymentMethod = method === 'transfer' ? 'transfer' : 'tunai';
  document.getElementById('icihPayMethodTunai')?.classList.toggle('active', icihPaymentMethod === 'tunai');
  document.getElementById('icihPayMethodTransfer')?.classList.toggle('active', icihPaymentMethod === 'transfer');
}

function onIcihSpreadSettingChange() {
  const el = document.getElementById('icihPaySpreadInput');
  const val = Math.max(0, Math.round(Number(el?.value) || 0));
  try { localStorage.setItem('duta_beras_icih_spread', String(val)); } catch (e) {}
  updateIcihPaymentPreview();
}

function updateIcihPaymentPreview() {
  const sel = document.getElementById('icihPayRiceSelect');
  const omzetEl = document.getElementById('icihPayPreviewOmzet');
  const spreadEl = document.getElementById('icihPayPreviewSpread');
  const formEl = document.getElementById('icihPayPreviewFormula');
  const btn = document.getElementById('btnExecuteIcihPayment');
  if (!sel || !omzetEl || !spreadEl || !formEl) return;

  const rice = state.riceTypes.find(r => r.id === sel.value);
  const qty = Math.floor(Number(document.getElementById('icihPayQtyInput')?.value) || 0);
  const spreadRaw = document.getElementById('icihPaySpreadInput')?.value;
  const spread = spreadRaw === '' ? DEFAULT_ICIH_SPREAD : Math.max(0, Math.round(Number(spreadRaw) || 0));

  if (!rice) {
    omzetEl.textContent = 'Rp 0';
    spreadEl.textContent = 'Rp 0';
    formEl.textContent = 'Pilih jenis beras di Warung Icih/Empud';
    if (btn) btn.disabled = true;
    return;
  }

  const curIcih = Number(rice.stockBagsIcih) || 0;
  const costBag = Math.round(Number(rice.costPerBag) || 0);
  const priceBag = costBag + spread;
  const totalOmzet = Math.max(0, qty) * priceBag;
  const totalSpread = Math.max(0, qty) * spread;
  const insufficient = qty < 1 || curIcih < qty;

  omzetEl.textContent = formatRp(totalOmzet);
  spreadEl.textContent = '+' + formatRp(totalSpread);

  if (curIcih < qty) {
    formEl.style.color = 'var(--danger)';
    formEl.textContent = `⚠️ Stok ${rice.name} di Warung Icih hanya ${formatNum(curIcih)} Krg (belum ada stok yang dipindah).`;
  } else {
    formEl.style.color = 'var(--text-soft)';
    formEl.innerHTML = `Stok Warung Icih: <b>${formatNum(curIcih)} → ${formatNum(round2(curIcih - qty))} Krg</b> • Setoran: Modal ${formatRp(costBag)} + Spread ${formatRp(spread)} = <b>${formatRp(priceBag)}/Krg</b>`;
  }
  if (btn) {
    btn.disabled = insufficient;
    btn.style.opacity = insufficient ? '0.55' : '1';
  }
}

async function executeIcihPayment() {
  if (!isOwnerUser()) {
    showToast('🔒 Terima pembayaran Warung Icih khusus Owner Toko');
    return;
  }
  const riceId = document.getElementById('icihPayRiceSelect')?.value || '';
  const rice = state.riceTypes.find(r => r.id === riceId);
  if (!rice) {
    showToast('Pilih jenis beras terlebih dahulu!');
    return;
  }
  const bags = Math.floor(Number(document.getElementById('icihPayQtyInput')?.value) || 0);
  if (!Number.isInteger(bags) || bags < 1) {
    showToast('Jumlah karung dibayar minimal 1 karung!');
    return;
  }
  if ((rice.stockBagsIcih || 0) < bags) {
    showToast(`Stok ${rice.name} di Warung Icih tidak cukup (tersedia ${formatNum(rice.stockBagsIcih || 0)} Krg)!`);
    return;
  }

  const spreadRaw = document.getElementById('icihPaySpreadInput')?.value;
  const spreadPerBag = spreadRaw === '' ? DEFAULT_ICIH_SPREAD : Math.max(0, Math.round(Number(spreadRaw) || 0));
  const date = document.getElementById('icihPayDateInput')?.value || activeDate || getLocalDateStr();
  const note = (document.getElementById('icihPayNoteInput')?.value || '').trim();
  const paymentMethod = icihPaymentMethod === 'transfer' ? 'transfer' : 'tunai';
  const payload = {
    riceId: rice.id,
    bags,
    spreadPerBag,
    paymentMethod,
    date,
    timestamp: getLocalTimeStr(),
    note
  };

  if (isServerOnline) {
    try {
      await apiFetch('/api/icih/payment', { method: 'POST', body: JSON.stringify(payload) });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menyimpan pembayaran Warung Icih: ' + err.message);
      return;
    }
  } else {
    const costPerBag = Math.round(Number(rice.costPerBag) || 0);
    const pricePerBag = costPerBag + spreadPerBag;
    const totalOmzet = Math.round(bags * pricePerBag);
    const totalCost = Math.round(bags * costPerBag);
    const totalSpread = totalOmzet - totalCost;
    const nowTs = Date.now();
    const paymentId = 'ICH-' + nowTs;
    const saleId = 'TRX-' + (nowTs + 1);

    rice.stockBagsIcih = Math.max(0, round2((rice.stockBagsIcih || 0) - bags));

    const saleTx = {
      id: saleId,
      date,
      timestamp: payload.timestamp,
      source: 'warung_icih',
      linkedIcihPaymentId: paymentId,
      paymentMethod,
      customerName: 'Warung Icih/Empud',
      cashierName: currentUser ? currentUser.username : '',
      cashierRole: currentUser ? currentUser.role : '',
      items: [{
        riceId: rice.id,
        tierId: null,
        riceName: `${rice.name} (Warung Icih)`,
        mode: 'karung',
        qty: bags,
        unit: 'Karung',
        pricePerUnit: pricePerBag,
        costPerUnit: costPerBag,
        subtotal: totalOmzet,
        totalCost,
        profit: totalSpread
      }],
      total: totalOmzet,
      totalCost,
      totalProfit: totalSpread,
      cashReceived: totalOmzet,
      change: 0,
      note
    };

    state.sales.unshift(saleTx);
    if (!Array.isArray(state.icihPayments)) state.icihPayments = [];
    state.icihPayments.unshift({
      id: paymentId,
      date,
      timestamp: payload.timestamp,
      riceId: rice.id,
      riceName: rice.name,
      bags,
      costPerBag,
      spreadPerBag,
      pricePerBag,
      totalOmzet,
      totalCost,
      totalSpread,
      paymentMethod,
      note,
      cashierName: currentUser ? currentUser.username : '',
      linkedSaleId: saleId,
      stockIcihAfter: rice.stockBagsIcih
    });
    saveLocalCache();
    refreshAllViews();
  }

  document.getElementById('icihPayQtyInput').value = 1;
  document.getElementById('icihPayNoteInput').value = '';
  showToast(`💰 Pembayaran ${formatNum(bags)} Krg dari Warung Icih dicatat (+Spread ${formatRp(bags * spreadPerBag)})!`);
}

function renderIcihPaymentList() {
  const container = document.getElementById('icihPaymentList');
  const badge = document.getElementById('icihPaymentCountBadge');
  if (!container) return;
  const list = (state.icihPayments || []).slice(0, 15);
  if (badge) badge.textContent = `${(state.icihPayments || []).length} kali`;
  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state" style="padding:12px;font-size:13px;">Belum ada pembayaran diterima dari Warung Icih/Empud.</div>';
    return;
  }
  container.innerHTML = list.map(p => `
    <div class="item-row" style="flex-direction:column;align-items:stretch;gap:6px;padding:9px 11px;background:var(--surface);">
      <div>
        <div class="item-title" style="font-size:14.5px;">
          💰 ${formatNum(p.bags)} Krg ${escapeHtml(p.riceName)}
          <span class="badge ${p.paymentMethod === 'transfer' ? 'badge-info' : 'badge-brand'}">${p.paymentMethod === 'transfer' ? 'Transfer' : 'Tunai'}</span>
        </div>
        <div class="item-sub" style="font-size:12.5px;">
          ${escapeHtml(p.date || '')} • ${escapeHtml(p.timestamp || '')} • Omset <b>${formatRp(p.totalOmzet)}</b> • Spread <b style="color:var(--accent-dark);">+${formatRp(p.totalSpread)}</b>${p.note ? ` • ${escapeHtml(p.note)}` : ''}
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;padding-top:5px;border-top:1px dashed var(--border);">
        <button type="button" onclick="deleteIcihPayment('${escapeHtml(p.id)}')" class="btn btn-danger-soft btn-xs">🗑️ Batalkan</button>
      </div>
    </div>
  `).join('');
}

async function deleteIcihPayment(id) {
  if (!confirm('Batalkan pembayaran Warung Icih ini? Stok akan dikembalikan ke Warung Icih/Empud & omset penjualan terkait dihapus.')) return;
  if (isServerOnline) {
    try {
      await apiFetch('/api/icih/payment/' + encodeURIComponent(id), { method: 'DELETE' });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal membatalkan pembayaran: ' + err.message);
      return;
    }
  } else {
    const p = (state.icihPayments || []).find(x => x.id === id);
    if (p) {
      const rice = state.riceTypes.find(r => r.id === p.riceId || r.name === p.riceName);
      if (rice) rice.stockBagsIcih = round2((rice.stockBagsIcih || 0) + (Number(p.bags) || 0));
      if (p.linkedSaleId) state.sales = state.sales.filter(s => s.id !== p.linkedSaleId);
    }
    state.icihPayments = (state.icihPayments || []).filter(x => x.id !== id);
    saveLocalCache();
    refreshAllViews();
  }
  showToast('Pembayaran Warung Icih dibatalkan & stok dikembalikan');
}

// =============================================================================
// DAFTAR KOTAK TIPE HARGA ECERAN & MODAL CRUD
// =============================================================================
function renderRetailTierList() {
  const container = document.getElementById('retailTierListContainer');
  if (!container) return;

  const snap = buildStockSnapshot(state.riceTypes, state.retailTiers);
  const elBags = document.getElementById('stokSumBags');
  const elBagsVal = document.getElementById('stokSumBagsVal');
  const elLiters = document.getElementById('stokSumLiters');
  const elRetailVal = document.getElementById('stokSumRetailVal');
  const elTotalVal = document.getElementById('stokSumTotalVal');
  const owner = isOwnerUser();
  if (elBags) elBags.textContent = `${formatNum(snap.totalBags)} Karung`;
  if (elBagsVal) {
    elBagsVal.textContent = owner
      ? `Girang: ${formatNum(snap.totalBagsGirang)} • Icih: ${formatNum(snap.totalBagsIcih)} | Beli: ${formatRp(snap.totalBagsValue)}`
      : `🏠 Girang: ${formatNum(snap.totalBagsGirang)} Krg • 🏪 Icih: ${formatNum(snap.totalBagsIcih)} Krg`;
  }
  if (elLiters) elLiters.textContent = `${formatNum(snap.totalLiters)} Liter`;
  if (elRetailVal) elRetailVal.textContent = owner ? `Nilai Jual: ${formatRp(snap.totalRetailValue)}` : 'Total isi kotak eceran';
  if (elTotalVal) elTotalVal.textContent = formatRp(snap.totalStockValue);

  const tiers = state.retailTiers || [];
  if (tiers.length === 0) {
    container.innerHTML = '<div class="empty-state">Belum ada tipe harga eceran. Klik "+ Tipe Harga" untuk menambah.</div>';
    return;
  }

  container.innerHTML = tiers.map(t => {
    const liters = round2(Number(t.stockLiters) || 0);
    const kgStock = litersToKg(liters);
    const priceL = Math.round(Number(t.pricePerLiter) || 0);
    const priceKg = getTierPricePerKg(t);
    const costL = Math.round(Number(t.avgCostPerLiter) || 0);
    const val = Math.round(liters * priceL);
    const profitL = priceL - costL;
    const profitKg = priceKg - getTierCostPerKg(t);
    const isEmpty = liters <= 0;
    const isLow = liters < 10;
    const statusPill = isEmpty
      ? '<span class="tier-stock-pill empty">Kosong</span>'
      : (isLow ? '<span class="tier-stock-pill low">Tipis</span>' : '<span class="tier-stock-pill ok">Siap Jual</span>');
    return `
      <div class="tier-stock-card ${isLow ? 'low-stock' : ''}">
        <div class="tier-stock-head">
          <div style="min-width:0;flex:1;">
            <div style="font-weight:800;font-size:15px;color:var(--text);line-height:1.25;word-break:break-word;">${escapeHtml(t.name)}</div>
            <div style="font-size:12px;color:var(--text-muted);font-weight:600;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(t.mixNotes || 'Siap diisi / mix karung')}</div>
          </div>
          ${statusPill}
        </div>
        <div class="tier-stock-metrics">
          <div class="tier-stock-metric price">
            <div class="meta-label" style="color:#92400e;font-size:11px;">Harga Jual (/L & /Kg)</div>
            <div class="metric-val" style="color:var(--accent-dark);">${formatRp(priceL)}<span style="font-size:11.5px;font-weight:700;">/L</span></div>
            <div class="metric-sub" style="color:#0369a1;font-weight:800;">= ${formatRp(priceKg)}/kg</div>
            ${owner ? `<div class="metric-sub" style="color:#92400e;">Laba +${formatRp(profitL)}/L • +${formatRp(profitKg)}/kg</div>` : ''}
          </div>
          <div class="tier-stock-metric">
            <div class="meta-label" style="font-size:11px;">Stok Kotak</div>
            <div class="metric-val" style="color:${isEmpty ? 'var(--danger)' : '#b45309'};">${formatNum(liters)} L</div>
            <div class="metric-sub" style="color:#075985;font-weight:800;">≈ ${formatNum(kgStock)} kg</div>
            ${owner ? `<div class="metric-sub">Modal ${formatRp(costL)}/L</div>` : `<div class="metric-sub">Siap: ${Math.floor(liters)} L / ${Math.floor(kgStock)} kg</div>`}
          </div>
        </div>
        ${owner ? `
        <div class="tier-stock-footer">
          <span>Nilai Stok (Harga Jual)</span>
          <span style="white-space:nowrap;">${formatRp(val)}</span>
        </div>` : ''}
      </div>
    `;
  }).join('');
}

function onTierPriceLiterInput() {
  const priceL = Math.max(0, parseFloat(document.getElementById('mTierPrice')?.value) || 0);
  const kgEl = document.getElementById('mTierPriceKg');
  if (kgEl) kgEl.value = priceL > 0 ? Math.round(priceL * DEFAULT_LITERS_PER_KG) : '';
  updateTierModalPreview();
}

function onTierPriceKgInput() {
  const priceKg = Math.max(0, parseFloat(document.getElementById('mTierPriceKg')?.value) || 0);
  const literEl = document.getElementById('mTierPrice');
  if (literEl) literEl.value = priceKg > 0 ? Math.round(priceKg / DEFAULT_LITERS_PER_KG) : '';
  updateTierModalPreview();
}

function updateTierModalPreview() {
  const price = parseFloat(document.getElementById('mTierPrice')?.value) || 0;
  const priceKg = Math.round(price * DEFAULT_LITERS_PER_KG);
  const cost = parseFloat(document.getElementById('mTierCost')?.value) || 0;
  const costKg = Math.round(cost * DEFAULT_LITERS_PER_KG);
  const liters = parseFloat(document.getElementById('mTierStockLiters')?.value) || 0;
  const pEl = document.getElementById('mTierProfitPreview');
  const pKgEl = document.getElementById('mTierProfitKgPreview');
  const vEl = document.getElementById('mTierStockValPreview');
  const sKgEl = document.getElementById('mTierStockKgPreview');
  if (pEl) pEl.textContent = `${formatRp(price - cost)}/L`;
  if (pKgEl) pKgEl.textContent = `Laba/kg: ${formatRp(priceKg - costKg)}/kg`;
  if (vEl) vEl.textContent = formatRp(liters * price);
  if (sKgEl) sKgEl.textContent = `≈ ${formatNum(litersToKg(liters))} kg`;
}

function openTierModal(id = null) {
  document.getElementById('editTierId').value = id || '';
  const priceKgEl = document.getElementById('mTierPriceKg');
  if (id) {
    const t = (state.retailTiers || []).find(x => x.id === id);
    if (!t) return;
    document.getElementById('tierModalTitle').textContent = 'Edit Tipe Harga Eceran';
    document.getElementById('mTierName').value = t.name;
    document.getElementById('mTierPrice').value = t.pricePerLiter;
    if (priceKgEl) priceKgEl.value = getTierPricePerKg(t);
    document.getElementById('mTierCost').value = t.avgCostPerLiter;
    document.getElementById('mTierStockLiters').value = t.stockLiters;
    document.getElementById('mTierMixNotes').value = t.mixNotes || '';
  } else {
    document.getElementById('tierModalTitle').textContent = 'Tambah Tipe Harga Eceran';
    document.getElementById('mTierName').value = '';
    document.getElementById('mTierPrice').value = '';
    if (priceKgEl) priceKgEl.value = '';
    document.getElementById('mTierCost').value = '';
    document.getElementById('mTierStockLiters').value = 0;
    document.getElementById('mTierMixNotes').value = '';
  }
  updateTierModalPreview();
  document.getElementById('tierModal').classList.remove('hidden');
}

function closeTierModal() {
  document.getElementById('tierModal').classList.add('hidden');
}

async function saveRetailTier() {
  const id = document.getElementById('editTierId').value;
  const pricePerLiter = Math.max(0, Math.round(parseFloat(document.getElementById('mTierPrice').value) || 0));
  const avgCostPerLiter = Math.max(0, Math.round(parseFloat(document.getElementById('mTierCost').value) || 0));
  const stockLiters = Math.max(0, round2(parseFloat(document.getElementById('mTierStockLiters').value) || 0));
  const mixNotes = document.getElementById('mTierMixNotes').value.trim();
  const rawName = document.getElementById('mTierName').value.trim();
  const name = rawName || (pricePerLiter > 0 ? `Eceran Rp ${pricePerLiter.toLocaleString('id-ID')}` : '');

  if (pricePerLiter <= 0) {
    showToast('Harga jual per liter wajib lebih dari 0!');
    return;
  }

  const stockCostValue = stockLiters > 0 ? round2(stockLiters * avgCostPerLiter) : 0;
  const payload = { name, pricePerLiter, avgCostPerLiter, stockLiters, stockCostValue, mixNotes };

  if (isServerOnline) {
    try {
      if (id) {
        await apiFetch('/api/retail-tiers/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/retail-tiers', { method: 'POST', body: JSON.stringify(payload) });
      }
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menyimpan tipe harga: ' + err.message);
      return;
    }
  } else {
    if (id) {
      const t = (state.retailTiers || []).find(x => x.id === id);
      if (t) Object.assign(t, payload);
    } else {
      state.retailTiers.push({ id: 't' + Date.now(), ...payload });
    }
    state.retailTiers.sort((a, b) => a.pricePerLiter - b.pricePerLiter);
    saveLocalCache();
    refreshAllViews();
  }

  closeTierModal();
  showToast('Tipe harga beras eceran disimpan!');
}

async function deleteRetailTier(id) {
  if ((state.retailTiers || []).length <= 1) {
    showToast('Minimal harus ada 1 tipe harga eceran!');
    return;
  }
  if (!confirm('Hapus tipe harga beras eceran ini?')) return;
  if (isServerOnline) {
    try {
      await apiFetch('/api/retail-tiers/' + encodeURIComponent(id), { method: 'DELETE' });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menghapus tipe harga: ' + err.message);
      return;
    }
  } else {
    state.retailTiers = (state.retailTiers || []).filter(t => t.id !== id);
    saveLocalCache();
    refreshAllViews();
  }
  showToast('Tipe harga eceran dihapus');
}

function renderRiceList() {
  const container = document.getElementById('riceListContainer');
  const valSub = document.getElementById('stockValuationSub');
  const snap = buildStockSnapshot(state.riceTypes, state.retailTiers);

  const owner = isOwnerUser();
  if (valSub) {
    valSub.textContent = owner
      ? `Total ${formatNum(snap.totalBags)} Krg (Girang: ${formatNum(snap.totalBagsGirang)} • Icih: ${formatNum(snap.totalBagsIcih)}) • Nilai Beli: ${formatRp(snap.totalBagsValue)}`
      : `Total ${formatNum(snap.totalBags)} Krg (🏠 Girang: ${formatNum(snap.totalBagsGirang)} • 🏪 Icih: ${formatNum(snap.totalBagsIcih)})`;
  }

  if (state.riceTypes.length === 0) {
    container.innerHTML = '<div class="empty-state">Belum ada jenis beras karungan. Klik "+ Jenis Baru" untuk menambahkan.</div>';
    return;
  }

  container.innerHTML = state.riceTypes.map(r => {
    const kgBag = getKgPerBag(r);
    const litBag = getLitersPerBag(r);
    const costL = getCostPerLiter(r);
    const costKg = getCostPerKg(r);
    const sellLAuto = getRiceSellPerLiterAuto(r);
    const sellKgAuto = getRiceSellPerKgAuto(r);
    const bagsGirang = Number(r.stockBags) || 0;
    const bagsIcih = Number(r.stockBagsIcih) || 0;
    const bagsTotal = round2(bagsGirang + bagsIcih);
    const bagsVal = Math.round(bagsTotal * (Number(r.costPerBag) || 0));
    const isLowBag = bagsGirang <= 1;
    const canOpen = bagsGirang >= 1;
    return `
      <div class="rice-card ${isLowBag ? 'low-stock' : ''}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
          <div>
            <div style="font-weight:800;font-size:15px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${escapeHtml(r.name)}
              ${isLowBag ? '<span class="badge badge-danger">Girang Tipis</span>' : ''}
              ${bagsIcih > 0 ? `<span class="badge badge-info">🏪 Icih: ${formatNum(bagsIcih)} Krg</span>` : ''}
            </div>
            <div style="font-size:12.5px;color:var(--text-muted);font-weight:600;">1 Karung (${formatNum(kgBag)} kg) → <b>${formatNum(litBag)} Liter</b>${owner ? ` • Modal ≈ <b>${formatRp(costL)}/L</b> (${formatRp(costKg)}/kg)` : ''}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${owner ? `<button type="button" onclick="openRiceModal('${escapeHtml(r.id)}')" class="btn btn-amber-soft btn-xs">✏️ Edit</button>` : ''}
            <button type="button" onclick="performOpenBag('${escapeHtml(r.id)}', 1, 'Buka 1 karung dari daftar stok')" ${canOpen ? '' : 'disabled style="opacity:0.45;"'} class="btn btn-blue-soft btn-xs">✂️ Buka 1 Krg</button>
          </div>
        </div>
        <div class="rice-metrics">
          <div class="rice-metric">
            <div class="meta-label">Stok 2 Warung (${formatNum(bagsTotal)} Krg)</div>
            <div style="font-weight:800;color:var(--brand-dark);font-size:14.5px;">🏠 Girang: ${formatNum(bagsGirang)} Krg</div>
            <div style="font-weight:800;color:#0369a1;font-size:13.5px;">🏪 Icih/Empud: ${formatNum(bagsIcih)} Krg</div>
            ${owner ? `<div style="font-size:11.5px;font-weight:700;color:var(--text-muted);margin-top:2px;">Nilai Beli Total: ${formatRp(bagsVal)}</div>` : ''}
          </div>
          <div class="rice-metric brand">
            <div class="meta-label" style="color:var(--brand-dark);">Jual Grosir / Karung</div>
            <div style="font-weight:800;color:var(--brand);font-size:15.5px;">${formatRp(r.sellPerBag)}</div>
            <div style="font-size:11.5px;font-weight:800;color:#0369a1;">≈ ${formatRp(sellLAuto)}/L • ${formatRp(sellKgAuto)}/kg</div>
            ${owner ? `<div style="font-size:11.5px;font-weight:700;color:var(--brand-dark);">Beli ${formatRp(r.costPerBag)} • Laba +${formatRp(r.sellPerBag - r.costPerBag)}</div>` : '<div style="font-size:11.5px;font-weight:700;color:var(--brand-dark);">Setara Ecer Otomatis</div>'}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function setModalKgPreset(kg) {
  document.getElementById('mRiceKg').value = kg;
  onModalKgOrRatioChange();
}

function onModalKgOrRatioChange() {
  const kg = Math.max(0, parseFloat(document.getElementById('mRiceKg').value) || 0);
  const ratio = DEFAULT_LITERS_PER_KG;
  const ratioEl = document.getElementById('mRiceRatio');
  if (ratioEl) ratioEl.value = ratio;
  const conv = round2(kg * ratio);
  document.getElementById('mRiceConv').value = conv;
  updateRiceModalPreview();
}

function onModalManualLiterChange() {
  // Kalibrasi tetap 1 Kg = 1,25 L
  onModalKgOrRatioChange();
}

function updateRiceModalPreview() {
  const kg = parseFloat(document.getElementById('mRiceKg').value) || 0;
  const ratio = DEFAULT_LITERS_PER_KG;
  const conv = round2(kg * ratio);
  const convEl = document.getElementById('mRiceConv');
  if (convEl) convEl.value = conv;
  const costBag = parseFloat(document.getElementById('mRiceCostBag').value) || 0;
  const sellBag = parseFloat(document.getElementById('mRiceSellBag').value) || 0;

  const costLiter = conv > 0 ? costBag / conv : 0;
  const costKg = kg > 0 ? costBag / kg : 0;
  document.getElementById('mCalcCostPerLiter').textContent = formatRp(costLiter) + ' / Liter';
  document.getElementById('mCalcFormula').textContent =
    `${formatNum(kg)} kg × ${formatNum(ratio)} = ${formatNum(conv)} Liter  •  Modal/kg: ${formatRp(costKg)}`;

  const pBagEl = document.getElementById('mProfitBag');
  if (pBagEl) pBagEl.textContent = sellBag > 0 ? `Laba ${formatRp(sellBag - costBag)}/Krg` : '';
  const eqEl = document.getElementById('mSellAutoEquiv');
  if (eqEl) {
    const sellL = conv > 0 && sellBag > 0 ? Math.round(sellBag / conv) : 0;
    const sellKg = kg > 0 && sellBag > 0 ? Math.round(sellBag / kg) : 0;
    eqEl.textContent = sellBag > 0
      ? `Ekuivalen jual otomatis: ${formatRp(sellL)}/L • ${formatRp(sellKg)}/kg`
      : 'Ekuivalen jual otomatis: Rp 0/L • Rp 0/kg';
  }
  const sumEl = document.getElementById('mRiceStockSummary');
  if (sumEl) {
    const bagsG = Math.max(0, round2(parseFloat(document.getElementById('mRiceStockBags')?.value) || 0));
    const bagsI = Math.max(0, round2(parseFloat(document.getElementById('mRiceStockBagsIcih')?.value) || 0));
    const totalB = round2(bagsG + bagsI);
    const totalVal = Math.round(totalB * costBag);
    sumEl.textContent = `📦 Total Stok: ${formatNum(totalB)} Karung (Girang ${formatNum(bagsG)} + Icih ${formatNum(bagsI)}) • Nilai Beli: ${formatRp(totalVal)}`;
  }
}

function openRiceModal(id = null) {
  if (!isOwnerUser()) {
    showToast('🔒 Edit data stok beras karungan khusus Owner Toko');
    return;
  }
  document.getElementById('editRiceId').value = id || '';
  const saveBtn = document.getElementById('btnSaveRiceModal');
  if (id) {
    const r = state.riceTypes.find(x => x.id === id);
    if (!r) return;
    const kgBag = getKgPerBag(r);
    const ratio = getLitersPerKg(r);
    const litBag = getLitersPerBag(r);
    document.getElementById('riceModalTitle').textContent = '✏️ Edit Stok Beras Karungan';
    if (saveBtn) saveBtn.textContent = '💾 Simpan Perubahan';
    document.getElementById('mRiceName').value = r.name;
    document.getElementById('mRiceKg').value = kgBag;
    document.getElementById('mRiceRatio').value = ratio;
    document.getElementById('mRiceConv').value = litBag;
    document.getElementById('mRiceCostBag').value = r.costPerBag;
    document.getElementById('mRiceSellBag').value = r.sellPerBag;
    document.getElementById('mRiceStockBags').value = r.stockBags || 0;
    const icihEl = document.getElementById('mRiceStockBagsIcih');
    if (icihEl) icihEl.value = r.stockBagsIcih || 0;
  } else {
    document.getElementById('riceModalTitle').textContent = '➕ Tambah Jenis Beras Karungan';
    if (saveBtn) saveBtn.textContent = '💾 Simpan';
    document.getElementById('mRiceName').value = '';
    document.getElementById('mRiceKg').value = DEFAULT_KG_PER_BAG;
    document.getElementById('mRiceRatio').value = DEFAULT_LITERS_PER_KG;
    document.getElementById('mRiceConv').value = round2(DEFAULT_KG_PER_BAG * DEFAULT_LITERS_PER_KG);
    document.getElementById('mRiceCostBag').value = '';
    document.getElementById('mRiceSellBag').value = '';
    document.getElementById('mRiceStockBags').value = 0;
    const icihEl = document.getElementById('mRiceStockBagsIcih');
    if (icihEl) icihEl.value = 0;
  }
  const delBtn = document.getElementById('btnDeleteRiceInModal');
  if (delBtn) delBtn.classList.toggle('hidden', !id);
  updateRiceModalPreview();
  document.getElementById('riceModal').classList.remove('hidden');
}

async function deleteRiceFromModal() {
  const id = document.getElementById('editRiceId')?.value || '';
  if (!id) return;
  const deleted = await deleteRiceType(id);
  if (deleted) closeRiceModal();
}

function closeRiceModal() {
  document.getElementById('riceModal').classList.add('hidden');
}

function openManageRiceModal() {
  if (!isOwnerUser()) {
    showToast('🔒 Pengelolaan daftar jenis beras khusus Owner Toko');
    return;
  }
  renderManageRiceModalList();
  document.getElementById('manageRiceModal')?.classList.remove('hidden');
}

function closeManageRiceModal() {
  document.getElementById('manageRiceModal')?.classList.add('hidden');
}

function openManageTierModal() {
  if (!isOwnerUser()) {
    showToast('🔒 Pengelolaan tipe harga eceran khusus Owner Toko');
    return;
  }
  renderManageTierModalList();
  document.getElementById('manageTierModal')?.classList.remove('hidden');
}

function closeManageTierModal() {
  document.getElementById('manageTierModal')?.classList.add('hidden');
}

function renderManageTierModalList() {
  const container = document.getElementById('manageTierListContainer');
  if (!container) return;
  const list = state.retailTiers || [];
  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state">Belum ada tipe harga eceran. Klik "+ Tambah Tipe Harga".</div>';
    return;
  }
  container.innerHTML = list.map(t => `
    <div class="item-row" style="flex-direction:column;align-items:stretch;gap:8px;padding:11px 12px;">
      <div style="min-width:0;">
        <div class="item-title" style="font-size:15.5px;">
          🏷️ ${escapeHtml(t.name)}
          <span class="badge badge-amber">${formatRp(t.pricePerLiter)}/L</span>
          <span class="badge badge-info">${formatRp(getTierPricePerKg(t))}/kg</span>
        </div>
        <div class="item-sub" style="font-size:13px;">
          Kotak: <b>${formatNum(t.stockLiters)} L</b> (≈ ${formatNum(getTierStockKg(t))} kg) • Modal Mix: ${formatRp(t.avgCostPerLiter)}/L
        </div>
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;padding-top:6px;border-top:1px dashed var(--border);">
        <button type="button" onclick="openTierModal('${escapeHtml(t.id)}')" class="btn btn-amber-soft btn-xs">✏️ Edit</button>
        <button type="button" onclick="deleteRetailTier('${escapeHtml(t.id)}')" class="btn btn-danger-soft btn-xs">🗑️ Hapus</button>
      </div>
    </div>
  `).join('');
}

function renderManageRiceModalList() {
  const container = document.getElementById('manageRiceListContainer');
  if (!container) return;
  const list = state.riceTypes || [];
  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state">Belum ada jenis beras di daftar. Klik "+ Tambah Jenis Baru".</div>';
    return;
  }
  container.innerHTML = list.map(r => {
    const kgBag = getKgPerBag(r);
    const litBag = getLitersPerBag(r);
    const bags = Number(r.stockBags) || 0;
    return `
      <div class="item-row" style="flex-direction:column;align-items:stretch;gap:8px;padding:11px 12px;">
        <div style="min-width:0;">
          <div class="item-title" style="font-size:15.5px;">
            📦 ${escapeHtml(r.name)}
            ${bags <= 0 ? '<span class="badge badge-slate">Stok 0 Krg</span>' : `<span class="badge badge-brand">${formatNum(bags)} Krg</span>`}
          </div>
          <div class="item-sub" style="font-size:13px;">
            ${formatNum(kgBag)} kg (${formatNum(litBag)} L) • Beli ${formatRp(r.costPerBag)} • Jual ${formatRp(r.sellPerBag)}/Krg
          </div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;padding-top:6px;border-top:1px dashed var(--border);">
          <button type="button" onclick="openRiceModal('${escapeHtml(r.id)}')" class="btn btn-amber-soft btn-xs">✏️ Edit</button>
          <button type="button" onclick="deleteRiceType('${escapeHtml(r.id)}')" class="btn btn-danger-soft btn-xs">🗑️ Hapus</button>
        </div>
      </div>
    `;
  }).join('');
}

async function saveRiceType() {
  const id = document.getElementById('editRiceId').value;
  const name = document.getElementById('mRiceName').value.trim();
  const kgPerBag = Math.max(0.1, round2(parseFloat(document.getElementById('mRiceKg').value) || DEFAULT_KG_PER_BAG));
  const litersPerKg = DEFAULT_LITERS_PER_KG;
  const conv = round2(kgPerBag * DEFAULT_LITERS_PER_KG);
  const costPerBag = Math.max(0, Math.round(parseFloat(document.getElementById('mRiceCostBag').value) || 0));
  const sellPerBag = Math.max(0, Math.round(parseFloat(document.getElementById('mRiceSellBag').value) || 0));
  const stockBags = Math.max(0, round2(parseFloat(document.getElementById('mRiceStockBags').value) || 0));
  const stockBagsIcih = Math.max(0, round2(parseFloat(document.getElementById('mRiceStockBagsIcih')?.value) || 0));

  if (!name) {
    showToast('Nama jenis beras wajib diisi!');
    return;
  }

  const payload = { name, kgPerBag, litersPerKg, litersPerBag: conv, costPerBag, sellPerBag, stockBags, stockBagsIcih };

  if (isServerOnline) {
    try {
      if (id) {
        await apiFetch('/api/rice/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/rice', { method: 'POST', body: JSON.stringify(payload) });
      }
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menyimpan jenis beras: ' + err.message);
      return;
    }
  } else {
    if (id) {
      const r = state.riceTypes.find(x => x.id === id);
      if (r) Object.assign(r, payload);
    } else {
      state.riceTypes.push({ id: 'r' + Date.now(), ...payload });
    }
    saveLocalCache();
    refreshAllViews();
  }

  closeRiceModal();
  showToast(id ? '✅ Perubahan stok & harga beras karungan berhasil disimpan!' : '✅ Jenis beras karungan baru berhasil disimpan!');
}

async function deleteRiceType(id) {
  const target = state.riceTypes.find(r => r.id === id);
  const label = target ? `"${target.name}"` : 'ini';
  if (!confirm(`Hapus jenis beras ${label} dari daftar?`)) return false;
  if (isServerOnline) {
    try {
      await apiFetch('/api/rice/' + encodeURIComponent(id), { method: 'DELETE' });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menghapus: ' + err.message);
      return false;
    }
  } else {
    state.riceTypes = state.riceTypes.filter(r => r.id !== id);
    saveLocalCache();
    refreshAllViews();
  }
  showToast(`Jenis beras ${label} dihapus`);
  return true;
}

// =============================================================================
// TAB 4: REKAPITULASI HARIAN & PERKIRAAN LABA
// =============================================================================
function setReportMode(mode) {
  reportMode = mode;
  document.getElementById('repModeDaily').classList.toggle('active', mode === 'daily');
  document.getElementById('repModeRange').classList.toggle('active', mode === 'range');
  document.getElementById('repMode7d').classList.toggle('active', mode === '7days');
  document.getElementById('repModeMonth').classList.toggle('active', mode === 'month');
  document.getElementById('repModeAll').classList.toggle('active', mode === 'all');
  document.getElementById('dailyDateNavWrap').classList.toggle('hidden', mode !== 'daily');
  document.getElementById('rangeDateNavWrap').classList.toggle('hidden', mode !== 'range');
  if (mode === 'range') {
    const sEl = document.getElementById('reportStartDate');
    const eEl = document.getElementById('reportEndDate');
    if (sEl) sEl.value = reportStartDate;
    if (eEl) eEl.value = reportEndDate;
  }
  renderReportView();
}

function onReportRangeChange() {
  reportStartDate = document.getElementById('reportStartDate')?.value || reportStartDate;
  reportEndDate = document.getElementById('reportEndDate')?.value || reportEndDate;
  renderReportView();
}

function onReportDateChange() {
  reportDate = document.getElementById('reportDateInput').value || getLocalDateStr();
  renderReportView();
}

function shiftReportDate(days) {
  const d = parseDateLocal(reportDate);
  d.setDate(d.getDate() + days);
  reportDate = getLocalDateStr(d);
  document.getElementById('reportDateInput').value = reportDate;
  renderReportView();
}

function setReportToday() {
  reportDate = getLocalDateStr();
  document.getElementById('reportDateInput').value = reportDate;
  renderReportView();
}

function jumpToDailyDate(dateStr) {
  reportMode = 'daily';
  reportDate = dateStr;
  setReportMode('daily');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setHistorySubTab(sub) {
  historySubTab = sub;
  document.getElementById('subTabSales').classList.toggle('active', sub === 'sales');
  document.getElementById('subTabCashOuts').classList.toggle('active', sub === 'cashouts');
  document.getElementById('subTabBagOpens').classList.toggle('active', sub === 'bagopens');
  document.getElementById('subTabPurchases').classList.toggle('active', sub === 'purchases');
  renderHistoryList();
}

function renderReportView() {
  const dateInput = document.getElementById('reportDateInput');
  if (dateInput) dateInput.value = reportDate;

  const { recap } = getFilteredPeriodData();

  // Profit Hero (Penjualan - Modal - Pengeluaran Kas Harian)
  const hero = document.getElementById('profitHeroCard');
  hero.classList.toggle('negative', recap.estimatedNetProfit < 0);
  document.getElementById('repPeriodLabel').textContent = recap.label;
  const titleEl = document.getElementById('repProfitTitle');
  if (titleEl) {
    titleEl.textContent = reportMode === 'daily' ? 'PERKIRAAN LABA HARIAN' : 'PERKIRAAN LABA PERIODE';
  }
  document.getElementById('repEstNetProfit').textContent = formatRp(recap.estimatedNetProfit);
  document.getElementById('repProfitMarginText').textContent =
    `Penjualan ${formatRp(recap.omzet)} − Modal ${formatRp(recap.totalCost)} − Pengeluaran Kas ${formatRp(recap.operationalExpense)} = ${formatRp(recap.estimatedNetProfit)} • Margin ${recap.profitMarginPct}%`;

  const extraNote = document.getElementById('repProfitExtraNote');
  if (extraNote) {
    if (recap.nonOperationalCashOut > 0) {
      const afterAll = recap.omzet - recap.totalCost - recap.totalCashOut;
      extraNote.classList.remove('hidden');
      extraNote.textContent = `Laba Kotor: ${formatRp(recap.grossProfit)} • Non-Beban (Stok/Setor): ${formatRp(recap.nonOperationalCashOut)} • Setelah semua kas keluar: ${formatRp(afterAll)}`;
    } else {
      extraNote.classList.add('hidden');
      extraNote.textContent = '';
    }
  }

  document.getElementById('repOmzet').textContent = formatRp(recap.omzet);
  document.getElementById('repModal').textContent = '-' + formatRp(recap.totalCost);
  document.getElementById('repOpExpense').textContent = '-' + formatRp(recap.operationalExpense);
  document.getElementById('repGrossProfit').textContent = formatRp(recap.estimatedNetProfit);

  // KPIs
  document.getElementById('repTxCount').textContent = `${recap.salesCount} Trx`;
  document.getElementById('repPaymentSplit').textContent =
    `Tunai ${formatRp(recap.omzetCash)} | Non-Tunai ${formatRp(recap.omzetNonCash)}`;
  document.getElementById('repVolumeSplit').textContent = recap.kgSold > 0
    ? `${formatNum(recap.literSold)} L • ${formatNum(recap.kgSold)} kg • ${formatNum(recap.bagSold)} Krg`
    : `${formatNum(recap.literSold)} Liter & ${formatNum(recap.bagSold)} Karung`;
  document.getElementById('repVolumeOmzet').textContent = recap.kgSold > 0
    ? `Ecer ${formatRp(recap.retailOmzet || (recap.literOmzet + recap.kgOmzet))} (L+Kg) | Karung ${formatRp(recap.bagOmzet)}`
    : `Ecer ${formatRp(recap.literOmzet)} | Karung ${formatRp(recap.bagOmzet)}`;
  document.getElementById('repAllCashOut').textContent = formatRp(recap.totalCashOut);
  document.getElementById('repCashOutDetail').textContent =
    `Biaya ${formatRp(recap.operationalExpense)} | Stok/Setor ${formatRp(recap.nonOperationalCashOut)}`;

  if (reportMode === 'daily') {
    document.getElementById('repDrawerCash').textContent = formatRp(recap.estimatedDrawerCash);
    document.getElementById('repDrawerNote').textContent =
      `Awal ${formatRp(recap.openingCash)} + Tunai − Keluar`;
  } else {
    document.getElementById('repDrawerCash').textContent = formatRp(recap.netCashFlow);
    document.getElementById('repDrawerNote').textContent = 'Arus Kas Tunai (Omzet Tunai − Total Kas Keluar)';
  }

  renderDailyStockValuation();
  renderWeeklyChart();
  renderRiceBreakdown(recap);
  renderDailyRecapTable();
  renderHistoryList();
}

function renderDailyStockValuation() {
  const todayStr = getLocalDateStr();
  const targetDate = reportMode === 'daily' ? reportDate : todayStr;
  const isToday = targetDate === todayStr;
  const snap = getStockSnapshotForDate(targetDate);

  const badgeEl = document.getElementById('repStockDateBadge');
  const subEl = document.getElementById('repStockSubtitle');
  const bagsQtyEl = document.getElementById('repStockBagsQty');
  const bagsValEl = document.getElementById('repStockBagsVal');
  const litQtyEl = document.getElementById('repStockLitersQty');
  const litValEl = document.getElementById('repStockLitersVal');
  const totalValEl = document.getElementById('repStockTotalVal');
  const bagsBody = document.getElementById('dailyStockBagsBody');
  const bagsFoot = document.getElementById('dailyStockBagsFoot');
  const retailBody = document.getElementById('dailyStockRetailBody');
  const retailFoot = document.getElementById('dailyStockRetailFoot');

  if (badgeEl) {
    badgeEl.textContent = isToday
      ? `Live Hari Ini (${formatDateId(targetDate, false)})`
      : `Posisi ${formatDateId(targetDate)}`;
  }

  const bagItems = snap?.bagItems || snap?.items || [];
  const retailItems = snap?.retailItems || [];

  if (!snap || (bagItems.length === 0 && retailItems.length === 0)) {
    if (subEl) subEl.textContent = `Belum ada catatan posisi stok pada tanggal ${formatDateId(targetDate)}.`;
    if (bagsQtyEl) bagsQtyEl.textContent = '-';
    if (bagsValEl) bagsValEl.textContent = 'Perkiraan Nilai: -';
    if (litQtyEl) litQtyEl.textContent = '-';
    if (litValEl) litValEl.textContent = 'Perkiraan Nilai: -';
    if (totalValEl) totalValEl.textContent = '-';
    if (bagsBody) bagsBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:14px;">Belum ada data stok karungan.</td></tr>';
    if (bagsFoot) bagsFoot.innerHTML = '';
    if (retailBody) retailBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:14px;">Belum ada data kotak eceran.</td></tr>';
    if (retailFoot) retailFoot.innerHTML = '';
    return;
  }

  if (subEl) {
    subEl.textContent = isToday
      ? 'Karungan (berdasarkan harga beli) & Kotak Eceran (berdasarkan harga jual per liter)'
      : `Rekaman posisi stok ${formatDateId(targetDate)} (${snap.updatedAt || '-'}) — Karungan (beli) & Eceran (jual)`;
  }

  if (bagsQtyEl) bagsQtyEl.textContent = `${formatNum(snap.totalBags)} Karung`;
  if (bagsValEl) bagsValEl.textContent = `Nilai Beli: ${formatRp(snap.totalBagsValue)}`;
  if (litQtyEl) litQtyEl.textContent = `${formatNum(snap.totalLiters)} Liter`;
  if (litValEl) litValEl.textContent = `Nilai Jual: ${formatRp(snap.totalRetailValue)}`;
  if (totalValEl) totalValEl.textContent = formatRp(snap.totalStockValue);

  if (bagsBody) {
    bagsBody.innerHTML = bagItems.map(item => `
      <tr>
        <td style="font-weight:800;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span>${escapeHtml(item.name)} <span style="font-size:10.5px;color:var(--text-muted);">(${formatNum(item.kgPerBag || 25)}kg)</span></span>
            ${isToday && item.riceId && isOwnerUser() ? `<button type="button" onclick="openRiceModal('${escapeHtml(item.riceId)}')" class="btn btn-amber-soft btn-xs no-print" style="min-height:26px;padding:2px 7px;font-size:11px;">✏️ Edit</button>` : ''}
          </div>
        </td>
        <td class="num-right" style="font-weight:800;color:var(--brand-dark);">${formatNum(item.totalItemBags ?? item.stockBags)} Krg</td>
        <td class="num-right" style="color:var(--text-muted);">${formatRp(item.costPerBag)}</td>
        <td class="num-right" style="font-weight:800;">${formatRp(item.bagsValue)}</td>
      </tr>
    `).join('');
  }
  if (bagsFoot) {
    bagsFoot.innerHTML = `
      <tr style="background:var(--brand-soft);border-top:2px solid var(--brand);">
        <td style="font-weight:800;color:var(--brand-darker);">TOTAL KARUNGAN</td>
        <td class="num-right" style="font-weight:800;color:var(--brand-darker);">${formatNum(snap.totalBags)} Krg</td>
        <td></td>
        <td class="num-right" style="font-weight:800;color:var(--brand);">${formatRp(snap.totalBagsValue)}</td>
      </tr>
    `;
  }

  if (retailBody) {
    retailBody.innerHTML = retailItems.map(item => {
      const pL = Math.round(Number(item.pricePerLiter) || 0);
      const pKg = item.pricePerKg || Math.round(pL * DEFAULT_LITERS_PER_KG);
      const sKg = item.stockKg !== undefined ? item.stockKg : litersToKg(item.stockLiters);
      return `
      <tr>
        <td class="wrap-cell" style="font-weight:800;">
          ${escapeHtml(item.name)}
          <div style="font-size:10.5px;color:var(--text-muted);font-weight:600;line-height:1.25;">${escapeHtml(item.mixNotes || '')}</div>
        </td>
        <td class="num-right" style="font-weight:800;color:#b45309;">
          ${formatNum(item.stockLiters)} L
          <div style="font-size:10.5px;color:#075985;font-weight:700;">≈ ${formatNum(sKg)} kg</div>
        </td>
        <td class="num-right" style="color:var(--accent-dark);font-weight:700;">
          ${formatRp(pL)}/L
          <div style="font-size:10.5px;color:#0369a1;font-weight:800;">${formatRp(pKg)}/kg</div>
        </td>
        <td class="num-right" style="font-weight:800;">${formatRp(item.retailValue)}</td>
      </tr>
    `;
    }).join('');
  }
  if (retailFoot) {
    retailFoot.innerHTML = `
      <tr style="background:var(--accent-soft);border-top:2px solid #f59e0b;">
        <td style="font-weight:800;color:#92400e;">TOTAL KOTAK ECERAN</td>
        <td class="num-right" style="font-weight:800;color:#92400e;">${formatNum(snap.totalLiters)} L</td>
        <td></td>
        <td class="num-right" style="font-weight:800;color:#b45309;">${formatRp(snap.totalRetailValue)}</td>
      </tr>
    `;
  }
}

function renderWeeklyChart() {
  const box = document.getElementById('weeklyChartBox');
  const today = parseDateLocal(getLocalDateStr());
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const ds = getLocalDateStr(d);
    const r = computeDailyRecap(ds);
    days.push({
      date: ds,
      short: d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric' }),
      omzet: r.omzet,
      expense: r.operationalExpense,
      profit: Math.max(0, r.estimatedNetProfit),
      rawProfit: r.estimatedNetProfit
    });
  }

  const maxVal = Math.max(100000, ...days.map(d => Math.max(d.omzet, d.expense, d.profit)));
  const svgW = 520;
  const svgH = 195;
  const chartH = 138;
  const topPad = 18;
  const groupW = svgW / days.length;

  const bars = days.map((d, idx) => {
    const gx = idx * groupW + 10;
    const bw = 13;
    const hOmzet = Math.round((d.omzet / maxVal) * chartH);
    const hExp = Math.round((d.expense / maxVal) * chartH);
    const hProf = Math.round((d.profit / maxVal) * chartH);
    const baseY = topPad + chartH;
    const isSel = reportMode === 'daily' && d.date === reportDate;

    return `
      <g style="cursor:pointer;" onclick="jumpToDailyDate('${d.date}')">
        ${isSel ? `<rect x="${gx - 4}" y="4" width="${groupW - 12}" height="${svgH - 8}" rx="8" fill="#f0fdf4" stroke="#86efac" />` : ''}
        <rect x="${gx + 4}" y="${baseY - hOmzet}" width="${bw}" height="${Math.max(2, hOmzet)}" rx="3" fill="#15803d">
          <title>${d.short} Omzet: ${formatRp(d.omzet)}</title>
        </rect>
        <rect x="${gx + 20}" y="${baseY - hExp}" width="${bw}" height="${Math.max(2, hExp)}" rx="3" fill="#dc2626">
          <title>${d.short} Biaya Kas: ${formatRp(d.expense)}</title>
        </rect>
        <rect x="${gx + 36}" y="${baseY - hProf}" width="${bw}" height="${Math.max(2, hProf)}" rx="3" fill="#d97706">
          <title>${d.short} Perkiraan Laba: ${formatRp(d.rawProfit)}</title>
        </rect>
        <text x="${gx + 26}" y="${svgH - 12}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${isSel ? '#15803d' : '#475569'}">${d.short}</text>
      </g>
    `;
  }).join('');

  box.innerHTML = `
    <svg viewBox="0 0 ${svgW} ${svgH}" style="width:100%;height:auto;display:block;">
      <line x1="8" y1="${topPad + chartH}" x2="${svgW - 8}" y2="${topPad + chartH}" stroke="#cbd5e1" stroke-width="1.5" />
      <line x1="8" y1="${topPad + chartH / 2}" x2="${svgW - 8}" y2="${topPad + chartH / 2}" stroke="#e2e8f0" stroke-dasharray="4 4" />
      ${bars}
    </svg>
  `;
}

function renderRiceBreakdown(recap) {
  const container = document.getElementById('riceBreakdownContainer');
  if (!recap.byRice || recap.byRice.length === 0) {
    container.innerHTML = '<div class="empty-state">Belum ada penjualan beras pada periode ini.</div>';
    return;
  }
  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Jenis Beras</th>
            <th class="num-right">Ecer (L / Kg)</th>
            <th class="num-right">Karung</th>
            <th class="num-right">Omzet</th>
            <th class="num-right">Laba Kotor</th>
          </tr>
        </thead>
        <tbody>
          ${recap.byRice.map(r => {
            const ecerParts = [];
            if ((Number(r.liters) || 0) > 0) ecerParts.push(`${formatNum(r.liters)} L`);
            if ((Number(r.kg) || 0) > 0) ecerParts.push(`${formatNum(r.kg)} kg`);
            const ecerText = ecerParts.length > 0 ? ecerParts.join(' + ') : '0 L';
            return `
            <tr>
              <td style="font-weight:800;">${escapeHtml(r.name)}</td>
              <td class="num-right">${ecerText}</td>
              <td class="num-right">${formatNum(r.bags)} Krg</td>
              <td class="num-right" style="color:var(--brand);font-weight:800;">${formatRp(r.omzet)}</td>
              <td class="num-right" style="color:var(--accent-dark);font-weight:800;">${formatRp(r.profit)}</td>
            </tr>
          `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderDailyRecapTable() {
  const tbody = document.getElementById('dailyRecapTableBody');
  const dates = getAllActiveDates();
  const todayStr = getLocalDateStr();

  if (dates.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:20px;">Belum ada aktivitas tercatat.</td></tr>';
    return;
  }

  tbody.innerHTML = dates.map(d => {
    const r = computeDailyRecap(d);
    const snap = r.stockSnapshot;
    const isSel = reportMode === 'daily' && d === reportDate;
    const isToday = d === todayStr;
    const profitColor = r.estimatedNetProfit < 0 ? 'var(--danger)' : 'var(--brand-dark)';
    const stockCell = snap
      ? `<div style="font-weight:800;color:var(--brand-dark);">${formatRp(snap.totalStockValue)}</div><div style="font-size:10.5px;color:var(--text-muted);">${formatNum(snap.totalBags)} Krg • ${formatNum(snap.totalLiters)} L</div>`
      : '<span style="color:var(--text-muted);">-</span>';
    const kasCell = r.nonOperationalCashOut > 0
      ? `<div style="color:var(--danger);font-weight:700;">-${formatRp(r.operationalExpense)}</div><div style="font-size:10.5px;color:var(--text-muted);">Total kas: -${formatRp(r.totalCashOut)}</div>`
      : `<span style="color:var(--danger);font-weight:700;">${r.operationalExpense > 0 ? '-' + formatRp(r.operationalExpense) : 'Rp 0'}</span>`;
    return `
      <tr class="clickable ${isSel ? 'row-selected' : ''}" onclick="jumpToDailyDate('${d}')">
        <td style="font-weight:800;">
          ${formatDateId(d)}
          ${isToday ? '<span class="badge badge-brand" style="margin-left:4px;">Hari Ini</span>' : ''}
        </td>
        <td class="num-right">${r.salesCount}</td>
        <td class="num-right" style="font-weight:700;">${formatRp(r.omzet)}</td>
        <td class="num-right" style="color:var(--text-soft);">${r.totalCost > 0 ? '-' + formatRp(r.totalCost) : 'Rp 0'}</td>
        <td class="num-right">${kasCell}</td>
        <td class="num-right" style="font-weight:800;color:${profitColor};">${formatRp(r.estimatedNetProfit)}</td>
        <td class="num-right">${stockCell}</td>
      </tr>
    `;
  }).join('');
}

function renderHistoryList() {
  const { sales, purchases, bagOpens, cashOuts } = getFilteredPeriodData();
  const container = document.getElementById('historyListContainer');
  const badge = document.getElementById('historyCountBadge');

  if (historySubTab === 'sales') {
    badge.textContent = `${sales.length} transaksi`;
    if (sales.length === 0) {
      container.innerHTML = '<div class="empty-state">Belum ada transaksi penjualan pada periode ini.</div>';
      return;
    }
    container.innerHTML = sales.map(tx => {
      const payBadge = (tx.paymentMethod || 'tunai') === 'transfer'
        ? '<span class="badge badge-info">Transfer/QRIS</span>'
        : '<span class="badge badge-brand">Tunai</span>';
      const itemsHtml = (tx.items || []).map(i => {
        const tag = i.mode === 'karung'
          ? '<span class="badge badge-brand">KARUNG</span>'
          : (i.mode === 'kg'
            ? '<span class="badge badge-info">ECER KG</span>'
            : '<span class="badge badge-amber">ECER L</span>');
        return `<div class="item-sub">${escapeHtml(i.riceName)} ${tag} — ${formatNum(i.qty)} ${i.unit} (${formatRp(i.subtotal)})</div>`;
      }).join('');
      return `
        <div class="item-row" style="flex-direction:column;align-items:stretch;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div style="font-size:12px;font-weight:700;color:var(--text-muted);">
              ${tx.date} • ${tx.timestamp} ${payBadge} ${tx.source === 'warung_icih' ? '<span class="badge badge-info">🏪 Warung Icih</span>' : ''} ${tx.cashierName ? '<span class="badge badge-slate">👤 ' + escapeHtml(tx.cashierName) + '</span>' : ''} ${tx.customerName ? '• <b>' + escapeHtml(tx.customerName) + '</b>' : ''}
            </div>
            <div style="display:flex;gap:6px;">
              <button type="button" onclick="openReceiptForTx('${escapeHtml(tx.id)}')" class="btn btn-soft btn-xs">Struk</button>
              <button type="button" onclick="deleteSale('${escapeHtml(tx.id)}')" class="btn btn-danger-soft btn-xs">Hapus</button>
            </div>
          </div>
          <div>${itemsHtml}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:6px;border-top:1px solid var(--border);">
            <span style="font-weight:800;color:var(--brand);font-size:16px;">${formatRp(tx.total)}</span>
            <span class="badge badge-amber">Laba Kotor: ${formatRp(tx.totalProfit)}</span>
          </div>
        </div>
      `;
    }).join('');
    return;
  }

  if (historySubTab === 'cashouts') {
    badge.textContent = `${cashOuts.length} catatan`;
    if (cashOuts.length === 0) {
      container.innerHTML = '<div class="empty-state">Belum ada uang keluar kas pada periode ini.</div>';
      return;
    }
    container.innerHTML = cashOuts.map(c => {
      const cat = getCategoryMeta(c.category);
      const affects = typeof c.affectsProfit === 'boolean' ? c.affectsProfit : cat.affectsProfit;
      return `
        <div class="item-row">
          <div style="min-width:0;flex:1;">
            <div class="item-title">
              ${cat.icon} ${escapeHtml(c.note)}
              ${affects ? '<span class="badge badge-danger">Biaya Laba</span>' : '<span class="badge badge-info">Non-Beban</span>'}
            </div>
            <div class="item-sub">${c.date} • ${c.timestamp || ''} • ${cat.label}${c.cashierName ? ' • 👤 ' + escapeHtml(c.cashierName) : ''}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
            <span style="font-weight:800;color:var(--danger);">-${formatRp(c.amount)}</span>
            <button type="button" onclick="openEditCashOutModal('${escapeHtml(c.id)}')" class="btn btn-amber-soft btn-xs">✏️ Edit</button>
            <button type="button" onclick="deleteCashOut('${escapeHtml(c.id)}')" class="btn btn-danger-soft btn-xs">Hapus</button>
          </div>
        </div>
      `;
    }).join('');
    return;
  }

  if (historySubTab === 'bagopens') {
    badge.textContent = `${bagOpens.length} buka karung`;
    if (bagOpens.length === 0) {
      container.innerHTML = '<div class="empty-state">Belum ada aktivitas buka karung pada periode ini.</div>';
      return;
    }
    container.innerHTML = bagOpens.map(b => `
      <div class="item-row" style="flex-direction:column;align-items:stretch;gap:8px;">
        <div>
          <div class="item-title">
            ✂️ ${escapeHtml(b.riceName)}
            <span class="badge badge-amber">-${formatNum(b.bags)} Krg → +${formatNum(b.addedLiters)} L</span>
          </div>
          <div class="item-sub">
            ${b.date} • ${b.timestamp || ''}${b.tierName ? ' • ke <b>' + escapeHtml(b.tierName) + '</b>' : ''}${b.cashierName ? ' • 👤 ' + escapeHtml(b.cashierName) : ''}${b.newAvgCost ? ` (Modal Mix: ${formatRp(b.newAvgCost)}/L)` : ''}${b.note ? ' • ' + escapeHtml(b.note) : ''}
          </div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;padding-top:6px;border-top:1px dashed var(--border);">
          <button type="button" onclick="openEditBagOpenModal('${escapeHtml(b.id)}')" class="btn btn-amber-soft btn-xs">✏️ Edit</button>
          <button type="button" onclick="deleteBagOpen('${escapeHtml(b.id)}')" class="btn btn-danger-soft btn-xs">🗑️ Hapus</button>
        </div>
      </div>
    `).join('');
    return;
  }

  badge.textContent = `${purchases.length} belanja`;
  if (purchases.length === 0) {
    container.innerHTML = '<div class="empty-state">Belum ada riwayat belanja supplier pada periode ini.</div>';
    return;
  }
  container.innerHTML = purchases.map(p => {
    const isCashPay = p.paymentSource === 'cash_drawer' || Boolean(p.paidFromCash);
    const paySourceBadge = isCashPay
      ? '<span class="badge badge-info">💵 Uang Kas Laci</span>'
      : '<span class="badge badge-brand">🏦 Uang Owner di Bank (Bukan Kas)</span>';
    return `
    <div class="item-row" style="flex-direction:column;align-items:stretch;gap:6px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <span style="font-size:13px;font-weight:700;color:var(--text-muted);display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${p.date} • ${p.timestamp || ''} ${p.supplierName ? '• ' + escapeHtml(p.supplierName) : ''}
          ${paySourceBadge}
        </span>
        <button type="button" onclick="deletePurchase('${escapeHtml(p.id)}')" class="btn btn-danger-soft btn-xs">Hapus</button>
      </div>
      <div style="font-weight:800;font-size:15.5px;">${escapeHtml(p.riceName)} — ${formatNum(p.bags)} Karung (${formatNum(p.addedLiters)} L)</div>
      <div class="item-sub">Beli ${formatRp(p.pricePerBag)}/krg → Modal <b style="color:var(--brand);">${formatRp(p.costPerLiter)}/L</b></div>
      <div style="font-weight:800;font-size:16.5px;">Total Belanja: ${formatRp(p.totalBuy)}</div>
    </div>
  `;
  }).join('');
}

async function deleteSale(id) {
  if (!confirm('Hapus transaksi penjualan ini? Stok beras akan dikembalikan otomatis.')) return;
  if (isServerOnline) {
    try {
      await apiFetch('/api/sales/' + encodeURIComponent(id) + '?restoreStock=true', { method: 'DELETE' });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menghapus transaksi: ' + err.message);
      return;
    }
  } else {
    const tx = state.sales.find(s => s.id === id);
    if (tx && Array.isArray(tx.items)) {
      tx.items.forEach(item => {
        const fallbackLiters = item.mode === 'kg'
    ? round2((Number(item.qty) || 0) * DEFAULT_LITERS_PER_KG)
    : (Number(item.qty) || 0);
  const restoreQty = round2(Number(item.stockDeducted !== undefined ? item.stockDeducted : fallbackLiters) || 0);
        if (restoreQty <= 0) return;
        if (item.mode === 'karung') {
          const rice = findMatchingRiceType(state.riceTypes, item);
          if (rice) {
            if (tx.source === 'warung_icih') {
              rice.stockBagsIcih = round2((Number(rice.stockBagsIcih) || 0) + restoreQty);
            } else {
              rice.stockBags = round2((Number(rice.stockBags) || 0) + restoreQty);
            }
          }
        } else {
          restoreRetailStockLiters(state.retailTiers, item);
        }
      });
      syncLocalSnapshotForBackdate(tx.date, tx.items, +1);
    }
    if (tx && tx.source === 'warung_icih') {
      state.icihPayments = (state.icihPayments || []).filter(p => p.linkedSaleId !== id && p.id !== tx.linkedIcihPaymentId);
    }
    state.sales = state.sales.filter(s => s.id !== id);
    lastStateFingerprint = computeStateFingerprint(state);
    saveLocalCache();
    refreshAllViews();
  }
  showToast('Transaksi dihapus & stok dikembalikan');
}

async function deletePurchase(id) {
  if (!confirm('Hapus riwayat pembelian supplier ini? Stok & kas keluar terkait akan dibatalkan.')) return;
  if (isServerOnline) {
    try {
      await apiFetch('/api/purchases/' + encodeURIComponent(id) + '?revertStock=true', { method: 'DELETE' });
      await syncStateFromServer();
    } catch (err) {
      showToast('Gagal menghapus pembelian: ' + err.message);
      return;
    }
  } else {
    const p = state.purchases.find(x => x.id === id);
    if (p) {
      const rice = state.riceTypes.find(r => r.id === p.riceId || r.name === p.riceName);
      if (rice) {
        rice.stockBags = Math.max(0, round2((rice.stockBags || 0) - p.bags));
      }
      if (p.linkedCashOutId) {
        state.cashOuts = state.cashOuts.filter(c => c.id !== p.linkedCashOutId);
      }
    }
    state.purchases = state.purchases.filter(x => x.id !== id);
    saveLocalCache();
    refreshAllViews();
  }
  showToast('Riwayat pembelian dihapus');
}

// =============================================================================
// SHARE WA, EXPORT CSV & BACKUP / RESTORE JSON
// =============================================================================
function shareDailyRecapWA() {
  const { recap } = getFilteredPeriodData();
  const lines = [
    '================================',
    '  REKAP DUTA BERAS SRIKANDI     ',
    '================================',
    recap.label,
    '--------------------------------',
    `Jumlah Transaksi : ${recap.salesCount} trx`,
    `Terjual Ecer (L) : ${formatNum(recap.literSold)} Liter (${formatRp(recap.literOmzet)})`,
    ...(recap.kgSold > 0 ? [`Terjual Ecer (Kg): ${formatNum(recap.kgSold)} Kg (${formatRp(recap.kgOmzet)})`] : []),
    `Terjual Karung   : ${formatNum(recap.bagSold)} Karung (${formatRp(recap.bagOmzet)})`,
    `Buka Karung      : ${formatNum(recap.openedBagsTotal || 0)} Karung (+${formatNum(recap.openedLitersTotal || 0)} L ke kotak)`,
    '--------------------------------',
    `Penjualan        : ${formatRp(recap.omzet)}`,
    `  - Tunai        : ${formatRp(recap.omzetCash)}`,
    `  - Transfer/QR  : ${formatRp(recap.omzetNonCash)}`,
    `Modal Beras      : -${formatRp(recap.totalCost)}`,
    `Pengeluaran Kas  : -${formatRp(recap.operationalExpense)}`,
    `PERKIRAAN LABA   : ${formatRp(recap.estimatedNetProfit)} (${recap.profitMarginPct}%)`,
    '--------------------------------'
  ];
  if (reportMode === 'daily') {
    lines.push(`Saldo Awal Laci  : ${formatRp(recap.openingCash)}`);
    lines.push(`Total Kas Keluar : -${formatRp(recap.totalCashOut)}`);
    lines.push(`EST. UANG LACI   : ${formatRp(recap.estimatedDrawerCash)}`);
    lines.push('--------------------------------');
  }
  const targetStockDate = reportMode === 'daily' ? reportDate : getLocalDateStr();
  const stockSnap = getStockSnapshotForDate(targetStockDate);
  if (stockSnap) {
    lines.push('Posisi Stok & Perkiraan Nilai:');
    lines.push(`• Karungan (Beli) : ${formatNum(stockSnap.totalBags)} Krg (${formatRp(stockSnap.totalBagsValue)})`);
    lines.push(`• Eceran (Jual)   : ${formatNum(stockSnap.totalLiters)} L (${formatRp(stockSnap.totalRetailValue)})`);
    lines.push(`• TOTAL NILAI STOK : ${formatRp(stockSnap.totalStockValue)}`);
    lines.push('--------------------------------');
  }
  if (recap.byRice.length > 0) {
    lines.push('Rincian Penjualan Per Beras:');
    recap.byRice.forEach(r => {
      const kgPart = (Number(r.kg) || 0) > 0 ? ` / ${formatNum(r.kg)} kg` : '';
      lines.push(`• ${r.name}: ${formatNum(r.liters)}L${kgPart} / ${formatNum(r.bags)} Krg (${formatRp(r.omzet)})`);
    });
  }
  lines.push('================================');
  window.open('https://wa.me/?text=' + encodeURIComponent(lines.join('\n')), '_blank');
}

function exportDailyRecapCSV() {
  const dates = getAllActiveDates();
  const header = ['Tanggal', 'Jml_Transaksi', 'Liter_Terjual', 'Kg_Terjual', 'Karung_Terjual', 'Omzet_Total', 'Omzet_Tunai', 'Omzet_NonTunai', 'HPP_Modal', 'Laba_Kotor', 'Biaya_Operasional_Kas', 'Kas_Keluar_NonOperasional', 'Total_Kas_Keluar', 'Perkiraan_Laba_Bersih', 'Saldo_Awal_Laci', 'Estimasi_Uang_Laci', 'Stok_Karungan', 'Nilai_Stok_Karungan', 'Stok_Eceran_Liter', 'Nilai_Stok_Eceran', 'Total_Perkiraan_Nilai_Stok'];
  const rows = dates.map(d => {
    const r = computeDailyRecap(d);
    const s = r.stockSnapshot || {};
    return [
      d, r.salesCount, r.literSold, r.kgSold || 0, r.bagSold, r.omzet, r.omzetCash, r.omzetNonCash,
      r.totalCost, r.grossProfit, r.operationalExpense, r.nonOperationalCashOut,
      r.totalCashOut, r.estimatedNetProfit, r.openingCash, r.estimatedDrawerCash,
      s.totalBags ?? '', s.totalBagsValue ?? '', s.totalLiters ?? '', s.totalRetailValue ?? '', s.totalStockValue ?? ''
    ].join(',');
  });
  const csv = [header.join(','), ...rows].join('\n');
  downloadFile(`rekap-harian-srikandi-${getLocalDateStr()}.csv`, csv, 'text/csv;charset=utf-8;');
  showToast('CSV Rekap Harian berhasil diunduh!');
}

function exportBackupJSON() {
  const data = JSON.stringify(state, null, 2);
  downloadFile(`backup-duta-beras-srikandi-${getLocalDateStr()}.json`, data, 'application/json');
  showToast('Backup JSON berhasil diunduh!');
}

function triggerImportJSON() {
  document.getElementById('importJsonFile').click();
}

function handleImportJSON(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!parsed || !Array.isArray(parsed.riceTypes)) {
        throw new Error('Struktur file backup tidak sesuai');
      }
      if (!confirm('Timpa data saat ini dengan file backup?')) return;
      if (isServerOnline) {
        await apiFetch('/api/import', { method: 'POST', body: JSON.stringify(parsed) });
        await syncStateFromServer();
      } else {
        state = { ...JSON.parse(JSON.stringify(DEFAULT_STATE)), ...parsed };
        saveLocalCache();
        refreshAllViews();
      }
      showToast('Data backup berhasil dipulihkan!');
    } catch (err) {
      showToast('Gagal restore backup: ' + err.message);
    } finally {
      event.target.value = '';
    }
  };
  reader.readAsText(file);
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// =============================================================================
// INIT
// =============================================================================
window.addEventListener('DOMContentLoaded', () => {
  const todayStr = getLocalDateStr();
  activeDate = todayStr;
  kasDate = todayStr;
  reportDate = todayStr;
  reportEndDate = todayStr;
  const weekStart = parseDateLocal(todayStr);
  weekStart.setDate(weekStart.getDate() - 6);
  reportStartDate = getLocalDateStr(weekStart);

  try {
    const savedSpread = localStorage.getItem('duta_beras_icih_spread');
    const spreadEl = document.getElementById('icihPaySpreadInput');
    if (savedSpread !== null && spreadEl) spreadEl.value = savedSpread;
  } catch (e) {}

  syncAllDateInputs();
  startLiveClock();
  setSaleMode('liter');
  setPaymentMethod('tunai');
  renderCoinSoundUI();
  registerOwnerServiceWorker();
  initAuthSession();

  // Buka kunci Web Audio otomatis pada interaksi layar pertama (click/keydown — tidak mengganggu pointerdown sebelum click)
  ['click', 'keydown'].forEach(evtName => {
    document.addEventListener(evtName, unlockCoinAudio, { passive: true });
  });

  // Sinkronisasi otomatis lintas tab / akun (offline localStorage & server)
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY && currentUser && (!isServerOnline || forceOfflineMode)) {
      syncStateFromServer({ silent: true, preserveForms: true });
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && currentUser) {
      syncStateFromServer({ silent: true, preserveForms: true });
    }
  });
  window.addEventListener('focus', () => {
    if (currentUser) {
      syncStateFromServer({ silent: true, preserveForms: true });
    }
  });
});
