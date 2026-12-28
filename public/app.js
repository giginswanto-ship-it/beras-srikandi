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
    avgCostPerLiter,
    stockLiters,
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
    const byPrice = list.find(t => Math.round(Number(t.pricePerLiter) || 0) === unitPrice);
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
  if (!tierId) return 0;
  return cart.reduce((sum, item) => (
    item.mode !== 'karung' && item.tierId === tierId ? sum + (Number(item.qty) || 0) : sum
  ), 0);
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
  const restoreQty = round2(Number(item.stockDeducted !== undefined ? item.stockDeducted : item.qty) || 0);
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
      const deltaQty = round2(Number(item.stockDeducted !== undefined ? item.stockDeducted : item.qty) || 0);
      if (deltaQty <= 0) continue;
      const rItem = (snap.retailItems || []).find(r =>
        (item.tierId && r.tierId === item.tierId) ||
        (item.riceName && String(r.name || '').trim().toLowerCase() === String(item.riceName).trim().toLowerCase()) ||
        (Number(item.pricePerUnit) > 0 && Math.round(Number(r.pricePerLiter) || 0) === Math.round(Number(item.pricePerUnit)))
      );
      if (rItem) {
        rItem.stockLiters = Math.max(0, round2((Number(rItem.stockLiters) || 0) + direction * deltaQty));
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

function startLiveStateSync() {
  stopLiveStateSync();
  liveSyncIntervalId = setInterval(() => {
    if (!currentUser || document.visibilityState !== 'visible') return;
    syncStateFromServer({ silent: true, preserveForms: true });
  }, 5000);
}

function stopLiveStateSync() {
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
  authToken = null;
  currentUser = null;
  managedUsers = [];
  cart = [];
  lastStateFingerprint = '';
  seenOwnerPermModalIds.clear();
  seenKasirDecisionIds.clear();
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

  renderPrinterStatusUI();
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
    const avgCostPerLiter = Math.round(Number(t.avgCostPerLiter) || 0);
    // Perkiraan nilai stok eceran berdasarkan harga jual per liter
    const retailValue = Math.round(stockLiters * pricePerLiter);

    totalLiters = round2(totalLiters + stockLiters);
    totalRetailValue += retailValue;

    return {
      tierId: t.id,
      name: t.name,
      pricePerLiter,
      avgCostPerLiter,
      stockLiters,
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
        byRice[key] = { name: key, liters: 0, bags: 0, omzet: 0, cost: 0, profit: 0 };
      }
      if (item.mode === 'karung') {
        bagSold = round2(bagSold + (Number(item.qty) || 0));
        bagOmzet += Number(item.subtotal) || 0;
        byRice[key].bags = round2(byRice[key].bags + (Number(item.qty) || 0));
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
    const soldNote = dayRecap.literSold > 0 ? ` • Terjual: −${formatNum(dayRecap.literSold)} L` : '';
    stockRetailQtyEl.textContent = `⚖️ Stok Beras Eceran: ${formatNum(liveSnap.totalLiters)} Liter${soldNote}`;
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
  if (kLitersSub) kLitersSub.textContent = `${readyTierCount} dari ${(state.retailTiers || []).length} kotak terisi`;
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
  saleMode = mode;
  const btnLiter = document.getElementById('btnModeLiter');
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

  if (mode === 'liter') {
    btnLiter.className = 'mode-card active-liter';
    btnKarung.className = 'mode-card';
    title.textContent = 'Transaksi Ecer (Per Tipe Harga)';
    if (sub) sub.textContent = 'Pilih tipe harga per liter (hasil mix) & jumlah liter';
    badge.textContent = 'Mode Liter';
    badge.className = 'badge badge-amber';
    if (tierWrap) tierWrap.classList.remove('hidden');
    if (karungWrap) karungWrap.classList.add('hidden');
    qtyLabel.textContent = 'Jumlah Liter (Bulat: 1L, 2L, 3L, 4L, ...)';
    qtyUnit.textContent = 'Liter';
    qtyInput.value = '1';
    quickBtns.style.gridTemplateColumns = 'repeat(6, 1fr)';
    quickBtns.innerHTML = [1, 2, 3, 4, 5, 10].map(v =>
      `<button type="button" data-quick-qty="${v}" onclick="setQuickQty(${v})" class="btn btn-amber-soft btn-sm" style="padding:6px 4px;">${v}L</button>`
    ).join('');
  } else {
    btnKarung.className = 'mode-card active-karung';
    btnLiter.className = 'mode-card';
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
  grid.innerHTML = tiers.map(t => {
    const isSel = t.id === selectedRetailTierId;
    const rawL = round2(Number(t.stockLiters) || 0);
    const inCartL = getCartQtyForTier(t.id);
    const remAfterCartL = Math.max(0, round2(rawL - inCartL));
    const isEmpty = remAfterCartL <= 0;
    const isLow = !isEmpty && remAfterCartL < 10;
    const stockClass = isEmpty ? 'empty' : (isLow ? 'low' : 'ok');
    const cleanName = String(t.name || '').trim();
    const noteText = t.mixNotes && t.mixNotes !== 'Siap diisi / mix karung' ? t.mixNotes : 'Kotak Eceran';
    return `
      <button type="button" onclick="selectRetailTier('${escapeHtml(t.id)}')" class="tier-card ${isSel ? 'selected' : ''} ${isEmpty ? 'empty-tier' : ''}">
        <span class="tier-row-radio">${isSel ? '✓' : ''}</span>
        <div class="tier-row-main">
          <div class="tier-row-title-line">
            <span class="tier-card-price">${formatRp(t.pricePerLiter)}<small>/L</small></span>
            <span class="tier-card-name">${escapeHtml(cleanName)}</span>
          </div>
          <div class="tier-card-note">${escapeHtml(noteText)}</div>
        </div>
        <div class="tier-row-right">
          <span class="tier-stock-pill ${stockClass}">${formatNum(remAfterCartL)} L</span>
          ${inCartL > 0 ? `<span class="tier-cart-tag">🛒 ${inCartL} L</span>` : ''}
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
  const quickOpenBar = document.getElementById('kasirQuickOpenBagBar');
  const quickOpenText = document.getElementById('kasirQuickOpenBagText');

  if (saleMode === 'liter') {
    const tier = (state.retailTiers || []).find(t => t.id === selectedRetailTierId) || (state.retailTiers || [])[0];
    const tierInfo = document.getElementById('kasirTierStockInfo');
    const lowTierBadge = document.getElementById('kasirLowTierBadge');

    if (!tier) {
      if (tierInfo) tierInfo.innerHTML = '<span>Kotak: -</span><span>Harga: -</span>';
      if (lowTierBadge) lowTierBadge.classList.add('hidden');
      if (quickOpenBar) quickOpenBar.classList.add('hidden');
      subEl.textContent = 'Rp 0';
      profEl.textContent = 'Rp 0';
      return;
    }

    const rawStockL = round2(Number(tier.stockLiters) || 0);
    const inCartL = getCartQtyForTier(tier.id);
    const remAfterCartL = Math.max(0, round2(rawStockL - inCartL));
    const sellableL = Math.floor(remAfterCartL);
    const isLow = sellableL < 10;
    if (lowTierBadge) lowTierBadge.classList.toggle('hidden', !isLow);

    const owner = isOwnerUser();
    const subtotal = Math.round(qty * tier.pricePerLiter);
    const profit = Math.round(qty * (tier.pricePerLiter - (tier.avgCostPerLiter || 0)));
    const cartNote = inCartL > 0 ? ` (di keranjang ${inCartL} L)` : '';
    if (tierInfo) {
      tierInfo.innerHTML = owner
        ? `<span>Kotak Siap Jual: <b>${formatNum(remAfterCartL)} L</b>${cartNote} • Modal Mix ≈ <b>${formatRp(tier.avgCostPerLiter)}/L</b></span><span style="color:var(--accent-dark);">Jual ${formatRp(tier.pricePerLiter)}/L</span>`
        : `<span>Kotak Siap Jual: <b>${formatNum(remAfterCartL)} L</b>${cartNote}</span><span style="color:var(--accent-dark);">Jual ${formatRp(tier.pricePerLiter)}/L</span>`;
    }
    subEl.textContent = formatRp(subtotal);
    profEl.textContent = formatRp(profit);

    const totalSealedBags = state.riceTypes.reduce((s, r) => s + (Number(r.stockBags) || 0), 0);
    const isUrgent = qty > sellableL || sellableL < 10;
    if (quickOpenBar) {
      quickOpenBar.classList.toggle('hidden', totalSealedBags < 1);
      if (totalSealedBags >= 1 && quickOpenText) {
        if (isUrgent) {
          quickOpenBar.style.background = 'var(--accent-soft)';
          quickOpenBar.style.borderColor = '#f59e0b';
          quickOpenText.style.color = '#92400e';
          quickOpenText.textContent = `⚠️ Kotak ${tier.name} tinggal ${sellableL} L — buka/mix karung dari gudang?`;
        } else {
          quickOpenBar.style.background = 'var(--surface-alt)';
          quickOpenBar.style.borderColor = 'var(--border-strong)';
          quickOpenText.style.color = 'var(--text-soft)';
          quickOpenText.textContent = `Perlu isi ulang/mix kotak ${formatRp(tier.pricePerLiter)}/L? (${formatNum(totalSealedBags)} Krg tersedia di gudang)`;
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
    const subtotal = Math.round(qty * rice.sellPerBag);
    const profit = Math.round(qty * (rice.sellPerBag - rice.costPerBag));
    if (stockInfo) {
      stockInfo.innerHTML = isOwnerUser()
        ? `<span>Karung Utuh: <b>${sealedBags} Krg</b> (${formatNum(kgBag)} kg) • Modal ${formatRp(rice.costPerBag)}</span><span style="color:var(--brand);">Jual ${formatRp(rice.sellPerBag)}/Krg</span>`
        : `<span>Karung Utuh: <b>${sealedBags} Krg</b> (${formatNum(kgBag)} kg)</span><span style="color:var(--brand);">Jual ${formatRp(rice.sellPerBag)}/Krg</span>`;
    }
    subEl.textContent = formatRp(subtotal);
    profEl.textContent = formatRp(profit);
  }
}

function addToCart() {
  const qty = getKasirIntQty();
  if (!Number.isInteger(qty) || qty < 1) {
    showToast('Satuan penjualan minimal 1 (1L, 2L, 3L, 4L, ... tidak boleh pecahan)!');
    return;
  }

  if (saleMode === 'liter') {
    const tier = (state.retailTiers || []).find(t => t.id === selectedRetailTierId) || (state.retailTiers || [])[0];
    if (!tier) {
      showToast('Pilih tipe harga beras eceran terlebih dahulu!');
      return;
    }
    const available = Math.max(0, round2((Number(tier.stockLiters) || 0) - getCartQtyForTier(tier.id)));
    if (qty > available) {
      showToast(`Catatan: sisa kotak ${tier.name} tercatat ${formatNum(available)} L`);
    }
    const pricePerUnit = Math.round(tier.pricePerLiter || 0);
    const costPerUnit = Math.round(tier.avgCostPerLiter || 0);
    const subtotal = Math.round(qty * pricePerUnit);
    const totalCost = Math.round(qty * costPerUnit);

    cart.push({
      cartId: Date.now() + Math.random(),
      riceId: null,
      tierId: tier.id,
      riceName: tier.name,
      mode: 'liter',
      qty,
      unit: 'Liter',
      pricePerUnit,
      costPerUnit,
      subtotal,
      totalCost,
      profit: subtotal - totalCost
    });
    renderCart();
    renderKasirRetailTiers();
    showToast(`+ ${tier.name} (${qty} L)`);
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
      : '<span class="badge badge-amber">ECER LITER</span>';
    return `
      <div class="item-row">
        <div>
          <div class="item-title">${escapeHtml(item.riceName)} ${tag}</div>
          <div class="item-sub">${formatNum(item.qty)} ${item.unit} × ${formatRp(item.pricePerUnit)}</div>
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
        const prevTotalRetail = round2((state.retailTiers || []).reduce((s, t) => s + (Number(t.stockLiters) || 0), 0));
        const prevTierStock = round2(Number(tier.stockLiters) || 0);
        const { deductions, totalDeducted, remaining } = deductRetailStockLiters(state.retailTiers, tier, qty);
        const nextTierStock = round2(Number(tier.stockLiters) || 0);
        const nextTotalRetail = round2((state.retailTiers || []).reduce((s, t) => s + (Number(t.stockLiters) || 0), 0));
        return {
          ...item,
          riceId: null,
          tierId: tier.id,
          riceName: tier.name,
          mode: 'liter',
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
      const tag = item.mode === 'karung' ? '[KRG]' : '[L]';
      const namePart = `${item.riceName} ${tag}`.slice(0, 26).padEnd(26, ' ');
      const qtyPart = `${formatNum(item.qty)} ${item.mode === 'karung' ? 'Krg' : 'L'} x ${receiptNumRp(item.pricePerUnit)}`;
      lines.push(receiptLeftRight(`${namePart} ${qtyPart}`, receiptNumRp(item.subtotal), W));
    });
  } else {
    lines.push(receiptLeftRight(`Tgl  : ${tx.date} ${tx.timestamp}`, `#${trxNo}`, W));
    lines.push(receiptLeftRight(`Bayar: ${payLabel}`, tx.customerName ? tx.customerName.slice(0, 14) : '', W));
    if (cashierLabel) lines.push(`Kasir: ${cashierLabel}`.slice(0, W));
    lines.push(dashLine);
    (tx.items || []).forEach(item => {
      const label = item.mode === 'karung' ? '[KARUNG]' : '[ECER]';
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
          class="btn btn-amber-soft btn-xs"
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
    const val = Math.round(liters * (Number(t.pricePerLiter) || 0));
    const profitL = (Number(t.pricePerLiter) || 0) - (Number(t.avgCostPerLiter) || 0);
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
            <div class="meta-label" style="color:#92400e;font-size:11px;">Harga Jual</div>
            <div class="metric-val" style="color:var(--accent-dark);">${formatRp(t.pricePerLiter)}<span style="font-size:11.5px;font-weight:700;">/L</span></div>
            ${owner ? `<div class="metric-sub" style="color:#92400e;">Laba +${formatRp(profitL)}/L</div>` : '<div class="metric-sub" style="color:#92400e;">Harga Eceran</div>'}
          </div>
          <div class="tier-stock-metric">
            <div class="meta-label" style="font-size:11px;">Stok Kotak</div>
            <div class="metric-val" style="color:${isEmpty ? 'var(--danger)' : '#b45309'};">${formatNum(liters)} L</div>
            ${owner ? `<div class="metric-sub">Modal ${formatRp(t.avgCostPerLiter)}/L</div>` : `<div class="metric-sub">Siap: ${Math.floor(liters)} L</div>`}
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

function updateTierModalPreview() {
  const price = parseFloat(document.getElementById('mTierPrice')?.value) || 0;
  const cost = parseFloat(document.getElementById('mTierCost')?.value) || 0;
  const liters = parseFloat(document.getElementById('mTierStockLiters')?.value) || 0;
  const pEl = document.getElementById('mTierProfitPreview');
  const vEl = document.getElementById('mTierStockValPreview');
  if (pEl) pEl.textContent = `${formatRp(price - cost)}/L`;
  if (vEl) vEl.textContent = formatRp(liters * price);
}

function openTierModal(id = null) {
  document.getElementById('editTierId').value = id || '';
  if (id) {
    const t = (state.retailTiers || []).find(x => x.id === id);
    if (!t) return;
    document.getElementById('tierModalTitle').textContent = 'Edit Tipe Harga Eceran';
    document.getElementById('mTierName').value = t.name;
    document.getElementById('mTierPrice').value = t.pricePerLiter;
    document.getElementById('mTierCost').value = t.avgCostPerLiter;
    document.getElementById('mTierStockLiters').value = t.stockLiters;
    document.getElementById('mTierMixNotes').value = t.mixNotes || '';
  } else {
    document.getElementById('tierModalTitle').textContent = 'Tambah Tipe Harga Eceran';
    document.getElementById('mTierName').value = '';
    document.getElementById('mTierPrice').value = '';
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
            <button type="button" onclick="performOpenBag('${escapeHtml(r.id)}', 1, 'Buka 1 karung dari daftar stok')" ${canOpen ? '' : 'disabled style="opacity:0.45;"'} class="btn btn-amber-soft btn-xs">✂️ Buka 1 Krg</button>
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
            ${owner ? `<div style="font-size:11.5px;font-weight:700;color:var(--brand-dark);">Beli ${formatRp(r.costPerBag)} • Laba +${formatRp(r.sellPerBag - r.costPerBag)}</div>` : '<div style="font-size:11.5px;font-weight:700;color:var(--brand-dark);">Harga Jual Per Karung</div>'}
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
}

function openRiceModal(id = null) {
  document.getElementById('editRiceId').value = id || '';
  if (id) {
    const r = state.riceTypes.find(x => x.id === id);
    if (!r) return;
    const kgBag = getKgPerBag(r);
    const ratio = getLitersPerKg(r);
    const litBag = getLitersPerBag(r);
    document.getElementById('riceModalTitle').textContent = 'Edit Jenis Beras Karungan';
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
    document.getElementById('riceModalTitle').textContent = 'Tambah Jenis Beras Karungan';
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
        </div>
        <div class="item-sub" style="font-size:13px;">
          Kotak: <b>${formatNum(t.stockLiters)} L</b> • Modal Mix: ${formatRp(t.avgCostPerLiter)}/L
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
  showToast('Data jenis beras disimpan!');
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
  document.getElementById('repVolumeSplit').textContent =
    `${formatNum(recap.literSold)} Liter & ${formatNum(recap.bagSold)} Karung`;
  document.getElementById('repVolumeOmzet').textContent =
    `Ecer ${formatRp(recap.literOmzet)} | Karung ${formatRp(recap.bagOmzet)}`;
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
        <td style="font-weight:800;">${escapeHtml(item.name)} <span style="font-size:10.5px;color:var(--text-muted);">(${formatNum(item.kgPerBag || 25)}kg)</span></td>
        <td class="num-right" style="font-weight:800;color:var(--brand-dark);">${formatNum(item.stockBags)} Krg</td>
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
    retailBody.innerHTML = retailItems.map(item => `
      <tr>
        <td class="wrap-cell" style="font-weight:800;">
          ${escapeHtml(item.name)}
          <div style="font-size:10.5px;color:var(--text-muted);font-weight:600;line-height:1.25;">${escapeHtml(item.mixNotes || '')}</div>
        </td>
        <td class="num-right" style="font-weight:800;color:#b45309;">${formatNum(item.stockLiters)} L</td>
        <td class="num-right" style="color:var(--accent-dark);font-weight:700;">${formatRp(item.pricePerLiter)}</td>
        <td class="num-right" style="font-weight:800;">${formatRp(item.retailValue)}</td>
      </tr>
    `).join('');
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
            <th class="num-right">Ecer (L)</th>
            <th class="num-right">Karung</th>
            <th class="num-right">Omzet</th>
            <th class="num-right">Laba Kotor</th>
          </tr>
        </thead>
        <tbody>
          ${recap.byRice.map(r => `
            <tr>
              <td style="font-weight:800;">${escapeHtml(r.name)}</td>
              <td class="num-right">${formatNum(r.liters)} L</td>
              <td class="num-right">${formatNum(r.bags)} Krg</td>
              <td class="num-right" style="color:var(--brand);font-weight:800;">${formatRp(r.omzet)}</td>
              <td class="num-right" style="color:var(--accent-dark);font-weight:800;">${formatRp(r.profit)}</td>
            </tr>
          `).join('')}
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
          : '<span class="badge badge-amber">ECER</span>';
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
        const restoreQty = round2(Number(item.stockDeducted !== undefined ? item.stockDeducted : item.qty) || 0);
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
    `Terjual Ecer     : ${formatNum(recap.literSold)} Liter (${formatRp(recap.literOmzet)})`,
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
      lines.push(`• ${r.name}: ${formatNum(r.liters)}L / ${formatNum(r.bags)} Krg (${formatRp(r.omzet)})`);
    });
  }
  lines.push('================================');
  window.open('https://wa.me/?text=' + encodeURIComponent(lines.join('\n')), '_blank');
}

function exportDailyRecapCSV() {
  const dates = getAllActiveDates();
  const header = ['Tanggal', 'Jml_Transaksi', 'Liter_Terjual', 'Karung_Terjual', 'Omzet_Total', 'Omzet_Tunai', 'Omzet_NonTunai', 'HPP_Modal', 'Laba_Kotor', 'Biaya_Operasional_Kas', 'Kas_Keluar_NonOperasional', 'Total_Kas_Keluar', 'Perkiraan_Laba_Bersih', 'Saldo_Awal_Laci', 'Estimasi_Uang_Laci', 'Stok_Karungan', 'Nilai_Stok_Karungan', 'Stok_Eceran_Liter', 'Nilai_Stok_Eceran', 'Total_Perkiraan_Nilai_Stok'];
  const rows = dates.map(d => {
    const r = computeDailyRecap(d);
    const s = r.stockSnapshot || {};
    return [
      d, r.salesCount, r.literSold, r.bagSold, r.omzet, r.omzetCash, r.omzetNonCash,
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
  initAuthSession();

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
