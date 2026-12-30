const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');

const EXPENSE_CATEGORIES = [
  { id: 'operasional', label: 'Operasional Toko', affectsProfit: true, icon: '🏪' },
  { id: 'transport', label: 'Transport & Kuli', affectsProfit: true, icon: '🚚' },
  { id: 'gaji', label: 'Gaji & Makan', affectsProfit: true, icon: '👷' },
  { id: 'lainnya', label: 'Biaya Lainnya', affectsProfit: true, icon: '🧾' },
  { id: 'belanja_stok', label: 'Belanja Stok Tunai', affectsProfit: false, icon: '📦' },
  { id: 'setor_owner', label: 'Setor / Prive Owner', affectsProfit: false, icon: '💼' }
];

const DEFAULT_KG_PER_BAG = 25;
const DEFAULT_LITERS_PER_KG = 1.25; // 1 liter beras ≈ 0,8 kg => 1 kg = 1,25 liter (25 kg = 31,25 liter)
const DEFAULT_ICIH_SPREAD = 5000; // Spread Duta Beras Srikandi dari penjualan Warung Icih/Empud (Rp 5.000/karung)

function hashUserPassword(username, password) {
  const normUser = String(username || '').trim().toLowerCase();
  return crypto
    .createHash('sha256')
    .update(`DBS_AUTH_V1:${normUser}:${String(password || '')}`)
    .digest('hex');
}

function getDefaultUsers() {
  return [
    {
      id: 'u_owner',
      username: 'Tika',
      role: 'owner',
      label: 'Owner Toko',
      passwordHash: hashUserPassword('Tika', '220717')
    },
    {
      id: 'u_kasir',
      username: 'encum',
      role: 'kasir',
      label: 'Kasir',
      passwordHash: hashUserPassword('encum', '123123')
    }
  ];
}

function normalizeUser(u) {
  const username = String(u.username || '').trim();
  const role = u.role === 'owner' ? 'owner' : 'kasir';
  const label = String(u.label || (role === 'owner' ? 'Owner Toko' : 'Kasir')).trim();
  const passwordHash = u.passwordHash
    ? String(u.passwordHash)
    : hashUserPassword(username, u.password || '');
  return {
    id: u.id || ('u_' + Date.now() + '_' + Math.floor(Math.random() * 1000)),
    username,
    role,
    label,
    passwordHash
  };
}

function toPublicUser(u) {
  return {
    id: u.id,
    username: u.username,
    role: u.role,
    label: u.label || (u.role === 'owner' ? 'Owner Toko' : 'Kasir')
  };
}

function createAuthToken(user, secret) {
  const payload = Buffer.from(JSON.stringify({
    uid: user.id,
    username: user.username,
    role: user.role,
    iat: Date.now()
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyAuthFromRequest(req, db) {
  const hdr = String(req.headers.authorization || '');
  if (!hdr.startsWith('Bearer ')) return null;
  const token = hdr.slice(7).trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expected = crypto.createHmac('sha256', db.authSecret).update(payload).digest('hex');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const user = (db.users || []).find(u => u.id === parsed.uid);
    return user ? toPublicUser(user) : null;
  } catch (e) {
    return null;
  }
}

function sanitizeStateForKasir(db) {
  return {
    version: db.version,
    storeName: db.storeName,
    riceTypes: (db.riceTypes || []).map(r => ({
      ...r,
      costPerBag: 0
    })),
    retailTiers: (db.retailTiers || []).map(t => ({
      ...t,
      avgCostPerLiter: 0,
      stockCostValue: 0
    })),
    sales: (db.sales || []).map(s => ({
      ...s,
      totalCost: 0,
      totalProfit: 0,
      items: (s.items || []).map(it => ({
        ...it,
        costPerUnit: 0,
        totalCost: 0,
        profit: 0
      }))
    })),
    purchases: [],
    bagOpens: (db.bagOpens || []).map(b => ({
      ...b,
      addedValue: 0,
      prevAvgCost: 0,
      newAvgCost: 0
    })),
    icihTransfers: db.icihTransfers || [],
    icihPayments: [],
    cashOuts: db.cashOuts || [],
    stockCashRequests: db.stockCashRequests || [],
    dailyCashOpenings: db.dailyCashOpenings || {},
    dailyStockSnapshots: {},
    expenseCategories: EXPENSE_CATEGORIES,
    dailyRecaps: []
  };
}

const DEFAULT_DB = {
  version: 4,
  storeName: 'DUTA BERAS SRIKANDI',
  riceTypes: [
    {
      id: 'r1',
      name: 'Pandan Wangi',
      kgPerBag: 25,
      litersPerKg: 1.25,
      litersPerBag: 31.25,
      costPerBag: 360000,
      sellPerBag: 390000,
      stockBags: 3
    },
    {
      id: 'r2',
      name: 'Setra Ramos / IR64',
      kgPerBag: 25,
      litersPerKg: 1.25,
      litersPerBag: 31.25,
      costPerBag: 315000,
      sellPerBag: 340000,
      stockBags: 5
    },
    {
      id: 'r3',
      name: 'Rojo Lele',
      kgPerBag: 25,
      litersPerKg: 1.25,
      litersPerBag: 31.25,
      costPerBag: 335000,
      sellPerBag: 365000,
      stockBags: 2
    },
    {
      id: 'r4',
      name: 'Beras Pulen Super',
      kgPerBag: 25,
      litersPerKg: 1.25,
      litersPerBag: 31.25,
      costPerBag: 325000,
      sellPerBag: 350000,
      stockBags: 4
    }
  ],
  retailTiers: [
    {
      id: 't1',
      name: 'Eceran Rp 12.000',
      pricePerLiter: 12000,
      avgCostPerLiter: 10080,
      stockLiters: 31.25,
      mixNotes: 'Siap diisi / mix karung'
    },
    {
      id: 't2',
      name: 'Eceran Rp 12.500',
      pricePerLiter: 12500,
      avgCostPerLiter: 10560,
      stockLiters: 31.25,
      mixNotes: 'Siap diisi / mix karung'
    },
    {
      id: 't3',
      name: 'Eceran Rp 13.000',
      pricePerLiter: 13000,
      avgCostPerLiter: 10880,
      stockLiters: 31.25,
      mixNotes: 'Siap diisi / mix karung'
    },
    {
      id: 't4',
      name: 'Eceran Rp 13.500',
      pricePerLiter: 13500,
      avgCostPerLiter: 11120,
      stockLiters: 31.25,
      mixNotes: 'Siap diisi / mix karung'
    },
    {
      id: 't5',
      name: 'Eceran Rp 14.000',
      pricePerLiter: 14000,
      avgCostPerLiter: 11520,
      stockLiters: 0,
      mixNotes: 'Siap diisi / mix karung'
    },
    {
      id: 't6',
      name: 'Eceran Rp 15.000',
      pricePerLiter: 15000,
      avgCostPerLiter: 12500,
      stockLiters: 0,
      mixNotes: 'Siap diisi / mix karung'
    },
    {
      id: 't7',
      name: 'Eceran Rp 22.000',
      pricePerLiter: 22000,
      avgCostPerLiter: 18500,
      stockLiters: 0,
      mixNotes: 'Beras Khusus / Ketan / Merah'
    }
  ],
  sales: [],
  purchases: [],
  bagOpens: [],
  icihTransfers: [],
  icihPayments: [],
  cashOuts: [],
  stockCashRequests: [],
  dailyCashOpenings: {},
  dailyStockSnapshots: {},
  authSecret: crypto.randomBytes(24).toString('hex'),
  users: getDefaultUsers()
};

function getTierCostValue(t) {
  const liters = Math.max(0, round2(Number(t && t.stockLiters) || 0));
  if (liters <= 0) return 0;
  const rawVal = Number(t && t.stockCostValue);
  if (Number.isFinite(rawVal) && rawVal > 0) return round2(rawVal);
  return round2(liters * Math.max(0, Number(t && t.avgCostPerLiter) || 0));
}

function normalizeTier(t) {
  const pricePerLiter = Math.max(0, Math.round(Number(t.pricePerLiter) || 0));
  const avgCostPerLiter = Math.max(0, Math.round(Number(t.avgCostPerLiter) || 0));
  const stockLiters = Math.max(0, round2(Number(t.stockLiters) || 0));
  const rawCostVal = Number(t.stockCostValue);
  const stockCostValue = stockLiters > 0
    ? (Number.isFinite(rawCostVal) && rawCostVal > 0 ? round2(rawCostVal) : round2(stockLiters * avgCostPerLiter))
    : 0;
  return {
    id: t.id || ('t' + Date.now()),
    name: String(t.name || `Eceran Rp ${pricePerLiter.toLocaleString('id-ID')}`).trim(),
    pricePerLiter,
    avgCostPerLiter,
    stockLiters,
    stockCostValue,
    mixNotes: String(t.mixNotes || '').trim()
  };
}

function findMatchingRetailTier(retailTiers, item) {
  const list = Array.isArray(retailTiers) ? retailTiers : [];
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

function syncSnapshotForBackdate(db, dateStr, items, direction) {
  const todayStr = getLocalDateStr();
  if (!dateStr || dateStr === todayStr) return;
  const snap = db.dailyStockSnapshots && db.dailyStockSnapshots[dateStr];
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
    const kgPerBag = Number(r.kgPerBag) || DEFAULT_KG_PER_BAG;
    const litersPerBag = Number(r.litersPerBag) || round2(kgPerBag * DEFAULT_LITERS_PER_KG);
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
    // Perkiraan nilai stok eceran dihitung berdasarkan harga jual per liter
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

function normalizeRice(r) {
  const kgPerBag = Math.max(0.1, round2(Number(r.kgPerBag) || DEFAULT_KG_PER_BAG));
  // Kalibrasi tetap: 1 kg = 1,25 liter
  const litersPerKg = DEFAULT_LITERS_PER_KG;
  const litersPerBag = round2(kgPerBag * DEFAULT_LITERS_PER_KG);
  const stockBags = Math.max(0, round2(Number(r.stockBags) || 0));
  const stockBagsIcih = Math.max(0, round2(Number(r.stockBagsIcih) || 0));
  return {
    ...r,
    kgPerBag,
    litersPerKg,
    litersPerBag,
    stockBags,
    stockBagsIcih
  };
}

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2), 'utf8');
  }
}

function normalizeDb(data) {
  const base = JSON.parse(JSON.stringify(DEFAULT_DB));
  if (!data || typeof data !== 'object') return base;
  const users = Array.isArray(data.users) && data.users.length > 0
    ? data.users.map(normalizeUser).filter(u => u.username)
    : getDefaultUsers();
  return {
    version: 5,
    storeName: data.storeName || base.storeName,
    riceTypes: Array.isArray(data.riceTypes) ? data.riceTypes.map(normalizeRice) : base.riceTypes,
    retailTiers: Array.isArray(data.retailTiers) && data.retailTiers.length > 0
      ? data.retailTiers.map(normalizeTier)
      : base.retailTiers,
    sales: Array.isArray(data.sales) ? data.sales : [],
    purchases: Array.isArray(data.purchases) ? data.purchases : [],
    bagOpens: Array.isArray(data.bagOpens) ? data.bagOpens : [],
    icihTransfers: Array.isArray(data.icihTransfers) ? data.icihTransfers : [],
    icihPayments: Array.isArray(data.icihPayments) ? data.icihPayments : [],
    cashOuts: Array.isArray(data.cashOuts) ? data.cashOuts : [],
    stockCashRequests: Array.isArray(data.stockCashRequests) ? data.stockCashRequests : [],
    dailyCashOpenings: data.dailyCashOpenings && typeof data.dailyCashOpenings === 'object'
      ? data.dailyCashOpenings
      : {},
    dailyStockSnapshots: data.dailyStockSnapshots && typeof data.dailyStockSnapshots === 'object'
      ? data.dailyStockSnapshots
      : {},
    authSecret: typeof data.authSecret === 'string' && data.authSecret.length >= 16
      ? data.authSecret
      : base.authSecret,
    users
  };
}

function readDb() {
  ensureDb();
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    return normalizeDb(JSON.parse(raw));
  } catch (err) {
    console.error('Gagal membaca database, menggunakan default:', err.message);
    return JSON.parse(JSON.stringify(DEFAULT_DB));
  }
}

function writeDb(data) {
  ensureDb();
  const normalized = normalizeDb(data);
  normalized.dailyStockSnapshots[getLocalDateStr()] = buildStockSnapshot(normalized.riceTypes, normalized.retailTiers);
  const tmpFile = DB_FILE + '.tmp';
  fs.writeFileSync(tmpFile, JSON.stringify(normalized, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
  return normalized;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function getLocalDateStr(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLocalTimeStr(dateObj = new Date()) {
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function computeDailyRecap(db, dateStr) {
  const sales = db.sales.filter(s => s.date === dateStr);
  const purchases = db.purchases.filter(p => p.date === dateStr);
  const bagOpens = (db.bagOpens || []).filter(b => b.date === dateStr);
  const cashOuts = db.cashOuts.filter(c => c.date === dateStr);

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
    const catMeta = EXPENSE_CATEGORIES.find(x => x.id === c.category);
    const affectsProfit = typeof c.affectsProfit === 'boolean'
      ? c.affectsProfit
      : (catMeta ? catMeta.affectsProfit : true);

    if (affectsProfit) {
      operationalExpense += amt;
    } else {
      nonOperationalCashOut += amt;
    }

    const catKey = c.category || 'lainnya';
    if (!cashOutByCategory[catKey]) {
      cashOutByCategory[catKey] = {
        id: catKey,
        label: catMeta ? catMeta.label : catKey,
        affectsProfit,
        total: 0,
        count: 0
      };
    }
    cashOutByCategory[catKey].total += amt;
    cashOutByCategory[catKey].count += 1;
  }

  let openedBagsTotal = 0;
  let openedLitersTotal = 0;
  for (const b of bagOpens) {
    openedBagsTotal = round2(openedBagsTotal + (Number(b.bags) || 0));
    openedLitersTotal = round2(openedLitersTotal + (Number(b.addedLiters) || 0));
  }

  const openingCash = Number(db.dailyCashOpenings[dateStr]) || 0;
  const estimatedNetProfit = grossProfit - operationalExpense;
  const netCashFlow = omzetCash - totalCashOut;
  const estimatedDrawerCash = openingCash + omzetCash - totalCashOut;
  const profitMarginPct = omzet > 0 ? round2((estimatedNetProfit / omzet) * 100) : 0;

  const isToday = dateStr === getLocalDateStr();
  const stockSnapshot = isToday
    ? buildStockSnapshot(db.riceTypes, db.retailTiers)
    : ((db.dailyStockSnapshots && db.dailyStockSnapshots[dateStr]) || null);

  return {
    date: dateStr,
    salesCount: sales.length,
    purchasesCount: purchases.length,
    bagOpensCount: bagOpens.length,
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
    openedBagsTotal,
    openedLitersTotal,
    stockSnapshot,
    byRice: Object.values(byRice).sort((a, b) => b.omzet - a.omzet),
    cashOutByCategory: Object.values(cashOutByCategory).sort((a, b) => b.total - a.total)
  };
}

function getAllActiveDates(db) {
  const dateSet = new Set();
  dateSet.add(getLocalDateStr());
  db.sales.forEach(s => s.date && dateSet.add(s.date));
  db.purchases.forEach(p => p.date && dateSet.add(p.date));
  (db.bagOpens || []).forEach(b => b.date && dateSet.add(b.date));
  (db.icihTransfers || []).forEach(t => t.date && dateSet.add(t.date));
  (db.icihPayments || []).forEach(p => p.date && dateSet.add(p.date));
  db.cashOuts.forEach(c => c.date && dateSet.add(c.date));
  Object.keys(db.dailyCashOpenings || {}).forEach(d => d && dateSet.add(d));
  Object.keys(db.dailyStockSnapshots || {}).forEach(d => d && dateSet.add(d));
  return Array.from(dateSet).sort((a, b) => b.localeCompare(a));
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error('Payload terlalu besar'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error('Format JSON tidak valid'));
      }
    });
    req.on('error', reject);
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const fullPath = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Pragma': 'no-cache'
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  // CORS headers for flexibility
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    // ==================== API ROUTES ====================
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, serverTime: new Date().toISOString(), localDate: getLocalDateStr() });
    }

    // --- Auth Routes (Multi-Akun Kasir & Owner Toko) ---
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (!username || !password) {
        return sendJson(res, 400, { error: 'Username dan password wajib diisi' });
      }
      let db = readDb();
      // Pastikan authSecret & users tersimpan di disk agar token bertahan setelah restart
      if (!fs.existsSync(DB_FILE) || !JSON.parse(fs.readFileSync(DB_FILE, 'utf8')).authSecret) {
        db = writeDb(db);
      }
      const user = (db.users || []).find(u => u.username.toLowerCase() === username.toLowerCase());
      const expectedHash = hashUserPassword(user ? user.username : username, password);
      if (!user || user.passwordHash !== expectedHash) {
        return sendJson(res, 401, { error: 'Username atau password salah!' });
      }
      const token = createAuthToken(user, db.authSecret);
      return sendJson(res, 200, { token, user: toPublicUser(user) });
    }

    if (pathname === '/api/auth/me' && req.method === 'GET') {
      const db = readDb();
      const authUser = verifyAuthFromRequest(req, db);
      if (!authUser) return sendJson(res, 401, { error: 'Sesi login tidak valid atau telah berakhir' });
      return sendJson(res, 200, { authenticated: true, user: authUser });
    }

    if (pathname === '/api/auth/change-password' && req.method === 'POST') {
      const db = readDb();
      const authUser = verifyAuthFromRequest(req, db);
      if (!authUser) return sendJson(res, 401, { error: 'Silakan login terlebih dahulu' });
      const body = await parseJsonBody(req);
      const oldPassword = String(body.oldPassword || '');
      const newPassword = String(body.newPassword || '');
      if (!oldPassword || newPassword.length < 4) {
        return sendJson(res, 400, { error: 'Password baru minimal 4 karakter' });
      }
      const user = db.users.find(u => u.id === authUser.id);
      if (!user || user.passwordHash !== hashUserPassword(user.username, oldPassword)) {
        return sendJson(res, 400, { error: 'Password lama tidak sesuai' });
      }
      user.passwordHash = hashUserPassword(user.username, newPassword);
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }

    // Semua endpoint /api/* lainnya wajib login
    let authUser = null;
    if (pathname.startsWith('/api/')) {
      const authDb = readDb();
      authUser = verifyAuthFromRequest(req, authDb);
      if (!authUser) {
        return sendJson(res, 401, { error: 'Silakan login terlebih dahulu' });
      }
    }
    const isOwner = Boolean(authUser && authUser.role === 'owner');
    const denyIfNotOwner = () => {
      if (!isOwner) {
        sendJson(res, 403, { error: 'Akses ditolak: fitur ini khusus Owner Toko' });
        return true;
      }
      return false;
    };

    // --- User Management (Khusus Owner Toko) ---
    if (pathname === '/api/users' && req.method === 'GET') {
      if (denyIfNotOwner()) return;
      const db = readDb();
      return sendJson(res, 200, { users: (db.users || []).map(toPublicUser) });
    }

    if (pathname === '/api/users' && req.method === 'POST') {
      if (denyIfNotOwner()) return;
      const body = await parseJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const role = body.role === 'owner' ? 'owner' : 'kasir';
      const label = String(body.label || (role === 'owner' ? 'Owner Toko' : 'Kasir')).trim();
      if (!username || username.length < 2) return sendJson(res, 400, { error: 'Username minimal 2 karakter' });
      if (password.length < 4) return sendJson(res, 400, { error: 'Password minimal 4 karakter' });

      const db = readDb();
      if (db.users.some(u => u.username.toLowerCase() === username.toLowerCase())) {
        return sendJson(res, 400, { error: `Username "${username}" sudah digunakan` });
      }
      const newUser = {
        id: 'u_' + Date.now(),
        username,
        role,
        label,
        passwordHash: hashUserPassword(username, password)
      };
      db.users.push(newUser);
      writeDb(db);
      return sendJson(res, 201, { user: toPublicUser(newUser), users: db.users.map(toPublicUser) });
    }

    if (pathname.startsWith('/api/users/') && req.method === 'PUT') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/users/'.length));
      const body = await parseJsonBody(req);
      const db = readDb();
      const target = db.users.find(u => u.id === id);
      if (!target) return sendJson(res, 404, { error: 'Akun tidak ditemukan' });

      if (body.label !== undefined) target.label = String(body.label).trim() || target.label;
      if (body.role !== undefined) {
        const nextRole = body.role === 'owner' ? 'owner' : 'kasir';
        if (target.role === 'owner' && nextRole !== 'owner') {
          const ownerCount = db.users.filter(u => u.role === 'owner').length;
          if (ownerCount <= 1) return sendJson(res, 400, { error: 'Minimal harus ada 1 akun Owner Toko' });
        }
        target.role = nextRole;
      }
      if (body.password && String(body.password).length >= 4) {
        target.passwordHash = hashUserPassword(target.username, String(body.password));
      } else if (body.password !== undefined && String(body.password).length > 0) {
        return sendJson(res, 400, { error: 'Password baru minimal 4 karakter' });
      }
      writeDb(db);
      return sendJson(res, 200, { user: toPublicUser(target), users: db.users.map(toPublicUser) });
    }

    if (pathname.startsWith('/api/users/') && req.method === 'DELETE') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/users/'.length));
      const db = readDb();
      if (id === authUser.id) return sendJson(res, 400, { error: 'Tidak dapat menghapus akun yang sedang dipakai login' });
      const target = db.users.find(u => u.id === id);
      if (!target) return sendJson(res, 404, { error: 'Akun tidak ditemukan' });
      if (target.role === 'owner' && db.users.filter(u => u.role === 'owner').length <= 1) {
        return sendJson(res, 400, { error: 'Minimal harus ada 1 akun Owner Toko' });
      }
      db.users = db.users.filter(u => u.id !== id);
      writeDb(db);
      return sendJson(res, 200, { ok: true, users: db.users.map(toPublicUser) });
    }

    if (pathname === '/api/state' && req.method === 'GET') {
      let db = readDb();
      const today = getLocalDateStr();
      if (!db.dailyStockSnapshots[today]) {
        db = writeDb(db);
      } else {
        db.dailyStockSnapshots[today] = buildStockSnapshot(db.riceTypes, db.retailTiers);
      }
      if (!isOwner) {
        return sendJson(res, 200, {
          ...sanitizeStateForKasir(db),
          currentUser: authUser
        });
      }
      const dates = getAllActiveDates(db);
      const dailyRecaps = dates.map(d => computeDailyRecap(db, d));
      const { authSecret, users, ...safeDb } = db;
      return sendJson(res, 200, {
        ...safeDb,
        users: (users || []).map(toPublicUser),
        currentUser: authUser,
        expenseCategories: EXPENSE_CATEGORIES,
        dailyRecaps
      });
    }

    if (pathname === '/api/recap' && req.method === 'GET') {
      if (denyIfNotOwner()) return;
      const db = readDb();
      const dateParam = urlObj.searchParams.get('date');
      if (dateParam) {
        return sendJson(res, 200, computeDailyRecap(db, dateParam));
      }
      const dates = getAllActiveDates(db);
      return sendJson(res, 200, { recaps: dates.map(d => computeDailyRecap(db, d)) });
    }

    // --- Rice Types (Khusus Owner) ---
    if (pathname === '/api/rice' && req.method === 'POST') {
      if (denyIfNotOwner()) return;
      const body = await parseJsonBody(req);
      const name = String(body.name || '').trim();
      if (!name) return sendJson(res, 400, { error: 'Nama jenis beras wajib diisi' });

      const db = readDb();
      const kgPerBag = Math.max(0.1, round2(Number(body.kgPerBag) || DEFAULT_KG_PER_BAG));
      const litersPerKg = DEFAULT_LITERS_PER_KG;
      const conv = round2(kgPerBag * DEFAULT_LITERS_PER_KG);
      const stockBags = Math.max(0, round2(Number(body.stockBags) || 0));
      const stockBagsIcih = Math.max(0, round2(Number(body.stockBagsIcih) || 0));
      const stockLiters = body.stockLiters !== undefined && body.stockLiters !== ''
        ? Math.max(0, round2(Number(body.stockLiters) || 0))
        : round2(stockBags * conv);

      const newRice = {
        id: 'r' + Date.now(),
        name,
        kgPerBag,
        litersPerKg,
        litersPerBag: conv,
        costPerBag: Math.max(0, Number(body.costPerBag) || 0),
        sellPerLiter: Math.max(0, Number(body.sellPerLiter) || 0),
        sellPerBag: Math.max(0, Number(body.sellPerBag) || 0),
        stockBags,
        stockBagsIcih,
        stockLiters
      };
      db.riceTypes.push(newRice);
      writeDb(db);
      return sendJson(res, 201, { rice: newRice });
    }

    if (pathname.startsWith('/api/rice/') && req.method === 'PUT') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/rice/'.length));
      const body = await parseJsonBody(req);
      const db = readDb();
      const rice = db.riceTypes.find(r => r.id === id);
      if (!rice) return sendJson(res, 404, { error: 'Jenis beras tidak ditemukan' });

      if (body.name !== undefined) rice.name = String(body.name).trim() || rice.name;
      if (body.kgPerBag !== undefined) rice.kgPerBag = Math.max(0.1, round2(Number(body.kgPerBag) || rice.kgPerBag || DEFAULT_KG_PER_BAG));
      rice.litersPerKg = DEFAULT_LITERS_PER_KG;
      rice.litersPerBag = round2((rice.kgPerBag || DEFAULT_KG_PER_BAG) * DEFAULT_LITERS_PER_KG);
      if (body.costPerBag !== undefined) rice.costPerBag = Math.max(0, Number(body.costPerBag) || 0);
      if (body.sellPerLiter !== undefined) rice.sellPerLiter = Math.max(0, Number(body.sellPerLiter) || 0);
      if (body.sellPerBag !== undefined) rice.sellPerBag = Math.max(0, Number(body.sellPerBag) || 0);
      if (body.stockBags !== undefined) rice.stockBags = Math.max(0, round2(Number(body.stockBags) || 0));
      if (body.stockBagsIcih !== undefined) rice.stockBagsIcih = Math.max(0, round2(Number(body.stockBagsIcih) || 0));
      if (body.stockLiters !== undefined) rice.stockLiters = Math.max(0, round2(Number(body.stockLiters) || 0));

      writeDb(db);
      return sendJson(res, 200, { rice });
    }

    if (pathname.startsWith('/api/rice/') && req.method === 'DELETE') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/rice/'.length));
      const db = readDb();
      db.riceTypes = db.riceTypes.filter(r => r.id !== id);
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }

    // --- Retail Tiers (Tipe Harga Eceran per Liter / Kotak Mix - Khusus Owner) ---
    if (pathname === '/api/retail-tiers' && req.method === 'POST') {
      if (denyIfNotOwner()) return;
      const body = await parseJsonBody(req);
      const pricePerLiter = Math.round(Number(body.pricePerLiter) || 0);
      if (pricePerLiter <= 0) return sendJson(res, 400, { error: 'Harga jual per liter wajib lebih dari 0' });
      const name = String(body.name || `Eceran Rp ${pricePerLiter.toLocaleString('id-ID')}`).trim();
      const db = readDb();
      const tier = normalizeTier({
        id: 't' + Date.now(),
        name,
        pricePerLiter,
        avgCostPerLiter: Math.max(0, Math.round(Number(body.avgCostPerLiter) || 0)),
        stockLiters: Math.max(0, round2(Number(body.stockLiters) || 0)),
        mixNotes: String(body.mixNotes || '').trim()
      });
      db.retailTiers.push(tier);
      db.retailTiers.sort((a, b) => a.pricePerLiter - b.pricePerLiter);
      writeDb(db);
      return sendJson(res, 201, { tier });
    }

    if (pathname.startsWith('/api/retail-tiers/') && req.method === 'PUT') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/retail-tiers/'.length));
      const body = await parseJsonBody(req);
      const db = readDb();
      const tier = db.retailTiers.find(t => t.id === id);
      if (!tier) return sendJson(res, 404, { error: 'Tipe harga eceran tidak ditemukan' });

      if (body.name !== undefined) tier.name = String(body.name).trim() || tier.name;
      if (body.pricePerLiter !== undefined) tier.pricePerLiter = Math.max(0, Math.round(Number(body.pricePerLiter) || 0));
      if (body.avgCostPerLiter !== undefined) tier.avgCostPerLiter = Math.max(0, Math.round(Number(body.avgCostPerLiter) || 0));
      if (body.stockLiters !== undefined) tier.stockLiters = Math.max(0, round2(Number(body.stockLiters) || 0));
      if (body.avgCostPerLiter !== undefined || body.stockLiters !== undefined) {
        tier.stockCostValue = tier.stockLiters > 0 ? round2(tier.stockLiters * tier.avgCostPerLiter) : 0;
      }
      if (body.mixNotes !== undefined) tier.mixNotes = String(body.mixNotes || '').trim();

      db.retailTiers.sort((a, b) => a.pricePerLiter - b.pricePerLiter);
      writeDb(db);
      return sendJson(res, 200, { tier });
    }

    if (pathname.startsWith('/api/retail-tiers/') && req.method === 'DELETE') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/retail-tiers/'.length));
      const db = readDb();
      if (db.retailTiers.length <= 1) {
        return sendJson(res, 400, { error: 'Minimal harus ada 1 tipe harga eceran' });
      }
      db.retailTiers = db.retailTiers.filter(t => t.id !== id);
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }

    // --- Sales ---
    if (pathname === '/api/sales' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) return sendJson(res, 400, { error: 'Keranjang penjualan kosong' });

      const db = readDb();
      const sanitizedItems = [];
      let total = 0;
      let totalCost = 0;
      let totalProfit = 0;

      for (const rawItem of items) {
        const rawMode = String(rawItem.mode || 'liter').toLowerCase();
        const mode = (rawMode === 'karung' || rawMode === 'kg') ? rawMode : 'liter';
        const rawQty = Number(rawItem.qty);
        if (!Number.isFinite(rawQty) || rawQty < 1 || !Number.isInteger(rawQty)) {
          return sendJson(res, 400, {
            error: 'Satuan penjualan terkecil adalah 1 liter/kg/karung (harus bilangan bulat, tidak boleh pecahan)'
          });
        }
        const qty = rawQty;

        if (mode === 'karung') {
          const rice = findMatchingRiceType(db.riceTypes, rawItem);
          if (!rice) {
            return sendJson(res, 400, {
              error: `Jenis beras karungan "${rawItem.riceName || rawItem.riceId || '-'}" tidak ditemukan di data stok`
            });
          }
          const pricePerUnit = Number(rawItem.pricePerUnit) || (Number(rice.sellPerBag) || 0);
          const costPerUnit = Number(rice.costPerBag) || 0;
          const subtotal = Math.round(qty * pricePerUnit);
          const itemCost = Math.round(qty * costPerUnit);
          const profit = subtotal - itemCost;

          const prevStock = round2(Number(rice.stockBags) || 0);
          const nextStock = Math.max(0, round2(prevStock - qty));
          const stockDeducted = round2(prevStock - nextStock);
          rice.stockBags = nextStock;

          sanitizedItems.push({
            riceId: rice.id,
            tierId: null,
            riceName: rice.name,
            mode: 'karung',
            qty,
            unit: 'Karung',
            pricePerUnit: Math.round(pricePerUnit),
            costPerUnit: Math.round(costPerUnit),
            subtotal,
            totalCost: itemCost,
            profit,
            stockBefore: prevStock,
            stockAfter: nextStock,
            stockDeducted
          });

          total += subtotal;
          totalCost += itemCost;
          totalProfit += profit;
        } else {
          // Penjualan eceran (per liter atau per kg) WAJIB terhubung ke Kotak Tipe Harga Eceran agar stok berkurang akurat
          const tier = findMatchingRetailTier(db.retailTiers, rawItem);
          if (!tier) {
            return sendJson(res, 400, {
              error: `Kotak beras eceran "${rawItem.riceName || rawItem.tierId || '-'}" tidak ditemukan di data stok`
            });
          }
          const isKgMode = mode === 'kg';
          const defaultPrice = isKgMode
            ? Math.round((Number(tier.pricePerLiter) || 0) * DEFAULT_LITERS_PER_KG)
            : (Number(tier.pricePerLiter) || 0);
          const pricePerUnit = Number(rawItem.pricePerUnit) || defaultPrice;
          const costPerUnit = isKgMode
            ? Math.round((Number(tier.avgCostPerLiter) || 0) * DEFAULT_LITERS_PER_KG)
            : (Number(tier.avgCostPerLiter) || 0);
          const litersNeeded = isKgMode ? round2(qty * DEFAULT_LITERS_PER_KG) : qty;

          const subtotal = Math.round(qty * pricePerUnit);
          const itemCost = Math.round(qty * costPerUnit);
          const profit = subtotal - itemCost;

          const prevTotalRetail = round2(db.retailTiers.reduce((s, t) => s + (Number(t.stockLiters) || 0), 0));
          const prevTierStock = round2(Number(tier.stockLiters) || 0);
          const { deductions, totalDeducted, remaining } = deductRetailStockLiters(db.retailTiers, tier, litersNeeded);
          const nextTierStock = round2(Number(tier.stockLiters) || 0);
          const nextTotalRetail = round2(db.retailTiers.reduce((s, t) => s + (Number(t.stockLiters) || 0), 0));

          sanitizedItems.push({
            riceId: null,
            tierId: tier.id,
            riceName: tier.name,
            mode: isKgMode ? 'kg' : 'liter',
            qty,
            unit: isKgMode ? 'Kg' : 'Liter',
            pricePerUnit: Math.round(pricePerUnit),
            costPerUnit: Math.round(costPerUnit),
            subtotal,
            totalCost: itemCost,
            profit,
            stockBefore: prevTierStock,
            stockAfter: nextTierStock,
            totalRetailBefore: prevTotalRetail,
            totalRetailAfter: nextTotalRetail,
            stockDeducted: totalDeducted,
            stockDeductions: deductions,
            unfulfilledLiters: remaining
          });

          total += subtotal;
          totalCost += itemCost;
          totalProfit += profit;
        }
      }

      if (sanitizedItems.length === 0) {
        return sendJson(res, 400, { error: 'Tidak ada item valid dalam transaksi' });
      }

      const paymentMethod = body.paymentMethod === 'transfer' ? 'transfer' : 'tunai';
      const received = paymentMethod === 'transfer' ? total : Math.max(0, Number(body.received) || total);
      const change = Math.max(0, received - total);
      const dateStr = body.date || getLocalDateStr();

      const tx = {
        id: 'TRX-' + Date.now(),
        date: dateStr,
        timestamp: body.timestamp || getLocalTimeStr(),
        customerName: String(body.customerName || '').trim(),
        cashierName: authUser ? authUser.username : '',
        cashierRole: authUser ? authUser.role : '',
        paymentMethod,
        items: sanitizedItems,
        total,
        totalCost,
        totalProfit,
        received,
        change
      };

      db.sales.unshift(tx);
      syncSnapshotForBackdate(db, dateStr, sanitizedItems, -1);
      const savedDb = writeDb(db);
      const respTx = isOwner ? tx : {
        ...tx,
        totalCost: 0,
        totalProfit: 0,
        items: tx.items.map(it => ({ ...it, costPerUnit: 0, totalCost: 0, profit: 0 }))
      };
      const respRiceTypes = isOwner
        ? savedDb.riceTypes
        : savedDb.riceTypes.map(r => ({ ...r, costPerBag: 0 }));
      const respRetailTiers = isOwner
        ? savedDb.retailTiers
        : savedDb.retailTiers.map(t => ({ ...t, avgCostPerLiter: 0, stockCostValue: 0 }));
      return sendJson(res, 201, {
        sale: respTx,
        riceTypes: respRiceTypes,
        retailTiers: respRetailTiers,
        stockSnapshot: isOwner ? buildStockSnapshot(savedDb.riceTypes, savedDb.retailTiers) : null,
        recap: isOwner ? computeDailyRecap(savedDb, dateStr) : null
      });
    }

    if (pathname.startsWith('/api/sales/') && req.method === 'DELETE') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/sales/'.length));
      const restoreStock = urlObj.searchParams.get('restoreStock') !== 'false';
      const db = readDb();
      const tx = db.sales.find(s => s.id === id);
      if (!tx) return sendJson(res, 404, { error: 'Transaksi tidak ditemukan' });

      if (restoreStock && Array.isArray(tx.items)) {
        for (const item of tx.items) {
          const fallbackLiters = item.mode === 'kg'
    ? round2((Number(item.qty) || 0) * DEFAULT_LITERS_PER_KG)
    : (Number(item.qty) || 0);
  const restoreQty = round2(Number(item.stockDeducted !== undefined ? item.stockDeducted : fallbackLiters) || 0);
          if (restoreQty <= 0) continue;
          if (item.mode === 'karung') {
            const rice = findMatchingRiceType(db.riceTypes, item);
            if (rice) {
              if (tx.source === 'warung_icih') {
                rice.stockBagsIcih = round2((Number(rice.stockBagsIcih) || 0) + restoreQty);
              } else {
                rice.stockBags = round2((Number(rice.stockBags) || 0) + restoreQty);
              }
            }
          } else {
            restoreRetailStockLiters(db.retailTiers, item);
          }
        }
        syncSnapshotForBackdate(db, tx.date, tx.items, +1);
      }

      if (tx.source === 'warung_icih') {
        db.icihPayments = (db.icihPayments || []).filter(p => p.linkedSaleId !== id && p.id !== tx.linkedIcihPaymentId);
      }

      db.sales = db.sales.filter(s => s.id !== id);
      writeDb(db);
      return sendJson(res, 200, { ok: true, restoredStock: restoreStock });
    }

    // --- Purchases (Khusus Owner) ---
    if (pathname === '/api/purchases' && req.method === 'POST') {
      if (denyIfNotOwner()) return;
      const body = await parseJsonBody(req);
      const db = readDb();
      const newRiceName = String(body.newRiceName || '').trim();
      let rice = null;
      let createdNewRice = false;

      if (newRiceName) {
        // Cek apakah nama sudah ada (case-insensitive); jika belum, otomatis buat jenis beras baru
        rice = db.riceTypes.find(r => (r.name || '').trim().toLowerCase() === newRiceName.toLowerCase());
        if (!rice) {
          const initKg = Math.max(0.1, round2(Number(body.kgPerBag) || DEFAULT_KG_PER_BAG));
          const initRatio = DEFAULT_LITERS_PER_KG;
          const initConv = round2(initKg * DEFAULT_LITERS_PER_KG);
          rice = {
            id: 'r' + Date.now(),
            name: newRiceName,
            kgPerBag: initKg,
            litersPerKg: initRatio,
            litersPerBag: initConv,
            costPerBag: Math.max(0, Number(body.pricePerBag) || 0),
            sellPerLiter: Math.max(0, Number(body.sellPerLiter) || 0),
            sellPerBag: Math.max(0, Number(body.sellPerBag) || 0),
            stockBags: 0,
            stockLiters: 0
          };
          db.riceTypes.push(rice);
          createdNewRice = true;
        }
      } else {
        rice = db.riceTypes.find(r => r.id === body.riceId);
      }

      if (!rice) return sendJson(res, 404, { error: 'Pilih jenis beras atau isi kolom Jenis Beras Baru!' });

      const bags = round2(Number(body.bags) || 0);
      const kgPerBag = Math.max(0.1, round2(Number(body.kgPerBag) || rice.kgPerBag || DEFAULT_KG_PER_BAG));
      const litersPerKg = DEFAULT_LITERS_PER_KG;
      const conv = round2(kgPerBag * DEFAULT_LITERS_PER_KG);
      const priceBag = Math.max(0, Number(body.pricePerBag) || 0);
      const sellLiter = Number(body.sellPerLiter) || 0;
      const sellBag = Number(body.sellPerBag) || 0;
      const paymentSource = body.paymentSource === 'cash_drawer'
        ? 'cash_drawer'
        : (body.paymentSource === 'owner_bank'
            ? 'owner_bank'
            : (body.paidFromCash ? 'cash_drawer' : 'owner_bank'));
      const paidFromCash = paymentSource === 'cash_drawer';
      const paymentSourceLabel = paidFromCash
        ? 'Uang Kas Laci Warung'
        : 'Uang Owner di Bank (Bukan Uang Kas)';

      if (bags <= 0 || priceBag <= 0) {
        return sendJson(res, 400, { error: 'Jumlah karung dan harga beli wajib lebih dari 0' });
      }

      const addedLiters = round2(bags * conv);
      const costPerLiter = Math.round(priceBag / conv);
      const totalBuy = Math.round(bags * priceBag);
      const dateStr = body.date || getLocalDateStr();
      const timestamp = body.timestamp || getLocalTimeStr();

      rice.kgPerBag = kgPerBag;
      rice.litersPerKg = litersPerKg;
      rice.litersPerBag = conv;
      rice.costPerBag = priceBag;
      if (sellLiter > 0) rice.sellPerLiter = sellLiter;
      if (sellBag > 0) rice.sellPerBag = sellBag;
      // Pembelian dari supplier menambah stok karung utuh di gudang
      rice.stockBags = round2((rice.stockBags || 0) + bags);

      const purchaseId = 'BLI-' + Date.now();
      let linkedCashOutId = null;

      if (paidFromCash) {
        linkedCashOutId = 'KAS-' + (Date.now() + 1);
        db.cashOuts.unshift({
          id: linkedCashOutId,
          date: dateStr,
          timestamp,
          category: 'belanja_stok',
          affectsProfit: false,
          amount: totalBuy,
          note: `Belanja supplier: ${rice.name} (${bags} karung × ${kgPerBag} kg @ ${priceBag.toLocaleString('id-ID')})`,
          linkedPurchaseId: purchaseId
        });
      }

      const purchase = {
        id: purchaseId,
        date: dateStr,
        timestamp,
        riceId: rice.id,
        riceName: rice.name,
        supplierName: String(body.supplierName || '').trim(),
        bags,
        kgPerBag,
        litersPerKg,
        litersPerBag: conv,
        addedLiters,
        pricePerBag: priceBag,
        costPerLiter,
        totalBuy,
        paymentSource,
        paymentSourceLabel,
        paidFromCash,
        linkedCashOutId
      };

      db.purchases.unshift(purchase);
      writeDb(db);
      return sendJson(res, 201, { purchase, rice, createdNewRice, recap: computeDailyRecap(db, dateStr) });
    }

    if (pathname.startsWith('/api/purchases/') && req.method === 'DELETE') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/purchases/'.length));
      const revertStock = urlObj.searchParams.get('revertStock') !== 'false';
      const db = readDb();
      const p = db.purchases.find(x => x.id === id);
      if (!p) return sendJson(res, 404, { error: 'Riwayat pembelian tidak ditemukan' });

      if (revertStock) {
        const rice = db.riceTypes.find(r => r.id === p.riceId || r.name === p.riceName);
        if (rice) {
          rice.stockBags = Math.max(0, round2((rice.stockBags || 0) - (Number(p.bags) || 0)));
        }
      }

      if (p.linkedCashOutId) {
        db.cashOuts = db.cashOuts.filter(c => c.id !== p.linkedCashOutId);
      }

      db.purchases = db.purchases.filter(x => x.id !== id);
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }

    // --- Buka Karung & Mix ke Kotak Tipe Harga Eceran (Kasir & Owner) ---
    if (pathname === '/api/open-bag' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const db = readDb();
      const rice = db.riceTypes.find(r => r.id === body.riceId);
      if (!rice) return sendJson(res, 404, { error: 'Jenis beras karungan tidak ditemukan' });

      const tier = db.retailTiers.find(t => t.id === body.tierId) || db.retailTiers[0];
      if (!tier) return sendJson(res, 404, { error: 'Kotak tipe harga eceran tujuan tidak ditemukan' });

      const bags = round2(Number(body.bags) || 1);
      if (bags <= 0) return sendJson(res, 400, { error: 'Jumlah karung yang dibuka harus lebih dari 0' });
      if ((rice.stockBags || 0) < bags) {
        return sendJson(res, 400, {
          error: `Stok karung utuh ${rice.name} tidak cukup (tersedia ${rice.stockBags || 0} karung)`
        });
      }

      const kgPerBag = Number(rice.kgPerBag) || DEFAULT_KG_PER_BAG;
      const totalAddedKg = round2(bags * kgPerBag);
      const litersPerBag = round2(kgPerBag * DEFAULT_LITERS_PER_KG);
      // Konversi total kg seluruh karung ke liter (1 kg = 1,25 L)
      const addedLiters = round2(totalAddedKg * DEFAULT_LITERS_PER_KG);
      const addedValue = Math.round(bags * (Number(rice.costPerBag) || 0));

      const prevLiters = round2(Number(tier.stockLiters) || 0);
      const prevAvgCost = Math.round(Number(tier.avgCostPerLiter) || 0);
      const prevValue = getTierCostValue(tier);

      rice.stockBags = Math.max(0, round2((rice.stockBags || 0) - bags));
      const newLiters = round2(prevLiters + addedLiters);
      const newTotalCostValue = round2(prevValue + addedValue);
      tier.stockLiters = newLiters;
      tier.stockCostValue = newTotalCostValue;
      tier.avgCostPerLiter = newLiters > 0
        ? Math.round(newTotalCostValue / newLiters)
        : Math.round((Number(rice.costPerBag) || 0) / litersPerBag);

      // Catat komposisi mix beras di kotak eceran
      const existingNames = (tier.mixNotes || '')
        .replace(/^Mix:\s*/i, '')
        .split('+')
        .map(s => s.trim())
        .filter(Boolean);
      if (!existingNames.some(n => n.toLowerCase() === rice.name.toLowerCase())) {
        existingNames.push(rice.name);
      }
      const recentMix = existingNames.slice(-3);
      tier.mixNotes = recentMix.length > 1 ? `Mix: ${recentMix.join(' + ')}` : (recentMix[0] || rice.name);

      const dateStr = body.date || getLocalDateStr();
      const entry = {
        id: 'BKA-' + Date.now(),
        date: dateStr,
        timestamp: body.timestamp || getLocalTimeStr(),
        riceId: rice.id,
        riceName: rice.name,
        tierId: tier.id,
        tierName: tier.name,
        tierPricePerLiter: tier.pricePerLiter,
        bags,
        kgPerBag,
        litersPerBag,
        addedLiters,
        addedValue,
        prevAvgCost,
        newAvgCost: tier.avgCostPerLiter,
        note: String(body.note || '').trim(),
        cashierName: authUser ? authUser.username : '',
        stockBagsAfter: rice.stockBags,
        stockLitersAfter: tier.stockLiters
      };

      db.bagOpens.unshift(entry);
      writeDb(db);
      return sendJson(res, 201, {
        bagOpen: isOwner ? entry : { ...entry, addedValue: 0, prevAvgCost: 0, newAvgCost: 0 },
        rice: isOwner ? rice : { ...rice, costPerBag: 0 },
        tier: isOwner ? tier : { ...tier, avgCostPerLiter: 0, stockCostValue: 0 },
        recap: isOwner ? computeDailyRecap(db, dateStr) : null
      });
    }

    if (pathname.startsWith('/api/open-bag/') && req.method === 'PUT') {
      const id = decodeURIComponent(pathname.slice('/api/open-bag/'.length));
      const body = await parseJsonBody(req);
      const db = readDb();
      const entry = (db.bagOpens || []).find(b => b.id === id);
      if (!entry) return sendJson(res, 404, { error: 'Riwayat buka karung tidak ditemukan' });

      const newRice = db.riceTypes.find(r => r.id === (body.riceId || entry.riceId))
        || db.riceTypes.find(r => r.name === entry.riceName);
      if (!newRice) return sendJson(res, 404, { error: 'Jenis beras karungan tidak ditemukan' });

      const newTier = db.retailTiers.find(t => t.id === (body.tierId || entry.tierId))
        || db.retailTiers.find(t => t.name === entry.tierName)
        || db.retailTiers[0];
      if (!newTier) return sendJson(res, 404, { error: 'Kotak tipe harga eceran tujuan tidak ditemukan' });

      const newBags = round2(Number(body.bags) || 0);
      if (newBags <= 0) return sendJson(res, 400, { error: 'Jumlah karung yang dibuka harus lebih dari 0' });

      const oldRice = db.riceTypes.find(r => r.id === entry.riceId || r.name === entry.riceName);
      const oldTier = db.retailTiers.find(t => t.id === entry.tierId || t.name === entry.tierName);

      // Validasi kecukupan stok karung utuh setelah efek lama dikembalikan
      const availBags = oldRice && oldRice.id === newRice.id
        ? round2((newRice.stockBags || 0) + (Number(entry.bags) || 0))
        : round2(newRice.stockBags || 0);
      if (availBags < newBags) {
        return sendJson(res, 400, {
          error: `Stok karung utuh ${newRice.name} tidak cukup (tersedia ${availBags} karung)`
        });
      }

      // 1. Kembalikan efek riwayat lama
      if (oldRice) {
        oldRice.stockBags = round2((oldRice.stockBags || 0) + (Number(entry.bags) || 0));
      }
      if (oldTier) {
        const curLiters = round2(Number(oldTier.stockLiters) || 0);
        const curVal = getTierCostValue(oldTier);
        const remLiters = Math.max(0, round2(curLiters - (Number(entry.addedLiters) || 0)));
        const remVal = remLiters > 0 ? Math.max(0, round2(curVal - (Number(entry.addedValue) || 0))) : 0;
        oldTier.stockLiters = remLiters;
        oldTier.stockCostValue = remVal;
        if (remLiters > 0 && remVal > 0) {
          oldTier.avgCostPerLiter = Math.round(remVal / remLiters);
        } else if (entry.prevAvgCost > 0) {
          oldTier.avgCostPerLiter = entry.prevAvgCost;
        }
      }

      // 2. Terapkan nilai baru
      const kgPerBag = Number(newRice.kgPerBag) || DEFAULT_KG_PER_BAG;
      const totalAddedKg = round2(newBags * kgPerBag);
      const litersPerBag = round2(kgPerBag * DEFAULT_LITERS_PER_KG);
      const addedLiters = round2(totalAddedKg * DEFAULT_LITERS_PER_KG);
      const addedValue = Math.round(newBags * (Number(newRice.costPerBag) || 0));

      const prevLiters = round2(Number(newTier.stockLiters) || 0);
      const prevAvgCost = Math.round(Number(newTier.avgCostPerLiter) || 0);
      const prevValue = getTierCostValue(newTier);

      newRice.stockBags = Math.max(0, round2((newRice.stockBags || 0) - newBags));
      const newLiters = round2(prevLiters + addedLiters);
      const newTotalCostValue = round2(prevValue + addedValue);
      newTier.stockLiters = newLiters;
      newTier.stockCostValue = newTotalCostValue;
      newTier.avgCostPerLiter = newLiters > 0
        ? Math.round(newTotalCostValue / newLiters)
        : Math.round((Number(newRice.costPerBag) || 0) / litersPerBag);

      const existingNames = (newTier.mixNotes || '')
        .replace(/^Mix:\s*/i, '')
        .split('+')
        .map(s => s.trim())
        .filter(Boolean);
      if (!existingNames.some(n => n.toLowerCase() === newRice.name.toLowerCase())) {
        existingNames.push(newRice.name);
      }
      const recentMix = existingNames.slice(-3);
      newTier.mixNotes = recentMix.length > 1 ? `Mix: ${recentMix.join(' + ')}` : (recentMix[0] || newRice.name);

      const dateStr = body.date ? String(body.date).trim() : entry.date;
      entry.date = dateStr;
      entry.riceId = newRice.id;
      entry.riceName = newRice.name;
      entry.tierId = newTier.id;
      entry.tierName = newTier.name;
      entry.tierPricePerLiter = newTier.pricePerLiter;
      entry.bags = newBags;
      entry.kgPerBag = kgPerBag;
      entry.litersPerBag = litersPerBag;
      entry.addedLiters = addedLiters;
      entry.addedValue = addedValue;
      entry.prevAvgCost = prevAvgCost;
      entry.newAvgCost = newTier.avgCostPerLiter;
      entry.note = body.note !== undefined ? String(body.note).trim() : (entry.note || '');
      entry.stockBagsAfter = newRice.stockBags;
      entry.stockLitersAfter = newTier.stockLiters;
      entry.editedAt = getLocalTimeStr();
      entry.editedBy = authUser ? authUser.username : '';

      writeDb(db);
      return sendJson(res, 200, {
        bagOpen: isOwner ? entry : { ...entry, addedValue: 0, prevAvgCost: 0, newAvgCost: 0 },
        rice: isOwner ? newRice : { ...newRice, costPerBag: 0 },
        tier: isOwner ? newTier : { ...newTier, avgCostPerLiter: 0, stockCostValue: 0 },
        recap: isOwner ? computeDailyRecap(db, dateStr) : null
      });
    }

    if (pathname.startsWith('/api/open-bag/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/open-bag/'.length));
      const db = readDb();
      const entry = (db.bagOpens || []).find(b => b.id === id);
      if (!entry) return sendJson(res, 404, { error: 'Riwayat buka karung tidak ditemukan' });

      const rice = db.riceTypes.find(r => r.id === entry.riceId || r.name === entry.riceName);
      if (rice) {
        rice.stockBags = round2((rice.stockBags || 0) + (Number(entry.bags) || 0));
      }

      const tier = db.retailTiers.find(t => t.id === entry.tierId || t.name === entry.tierName);
      if (tier) {
        const curLiters = round2(Number(tier.stockLiters) || 0);
        const curVal = getTierCostValue(tier);
        const remLiters = Math.max(0, round2(curLiters - (Number(entry.addedLiters) || 0)));
        const remVal = remLiters > 0 ? Math.max(0, round2(curVal - (Number(entry.addedValue) || 0))) : 0;
        tier.stockLiters = remLiters;
        tier.stockCostValue = remVal;
        if (remLiters > 0 && remVal > 0) {
          tier.avgCostPerLiter = Math.round(remVal / remLiters);
        } else if (entry.prevAvgCost > 0) {
          tier.avgCostPerLiter = entry.prevAvgCost;
        }
      }

      db.bagOpens = db.bagOpens.filter(b => b.id !== id);
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }

    // --- Pindah Karung ke Warung Icih/Empud (Kasir & Owner) ---
    if (pathname === '/api/icih/transfer' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const db = readDb();
      const rice = db.riceTypes.find(r => r.id === body.riceId);
      if (!rice) return sendJson(res, 404, { error: 'Jenis beras karungan tidak ditemukan' });

      const bags = Math.floor(Number(body.bags) || 0);
      if (!Number.isInteger(bags) || bags < 1) {
        return sendJson(res, 400, { error: 'Jumlah karung yang dipindah minimal 1 karung (bilangan bulat)' });
      }
      if ((rice.stockBags || 0) < bags) {
        return sendJson(res, 400, {
          error: `Stok karung di Warung Girang tidak cukup (tersedia ${rice.stockBags || 0} karung)`
        });
      }

      rice.stockBags = Math.max(0, round2((rice.stockBags || 0) - bags));
      rice.stockBagsIcih = round2((rice.stockBagsIcih || 0) + bags);

      const dateStr = body.date || getLocalDateStr();
      const entry = {
        id: 'TRF-' + Date.now(),
        date: dateStr,
        timestamp: body.timestamp || getLocalTimeStr(),
        riceId: rice.id,
        riceName: rice.name,
        bags,
        kgPerBag: Number(rice.kgPerBag) || DEFAULT_KG_PER_BAG,
        note: String(body.note || '').trim(),
        cashierName: authUser ? authUser.username : '',
        stockGirangAfter: rice.stockBags,
        stockIcihAfter: rice.stockBagsIcih
      };

      db.icihTransfers.unshift(entry);
      writeDb(db);
      return sendJson(res, 201, {
        transfer: entry,
        rice: isOwner ? rice : { ...rice, costPerBag: 0 },
        recap: isOwner ? computeDailyRecap(db, dateStr) : null
      });
    }

    if (pathname.startsWith('/api/icih/transfer/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/icih/transfer/'.length));
      const db = readDb();
      const entry = (db.icihTransfers || []).find(t => t.id === id);
      if (!entry) return sendJson(res, 404, { error: 'Riwayat pindah karung tidak ditemukan' });

      const rice = db.riceTypes.find(r => r.id === entry.riceId || r.name === entry.riceName);
      if (rice) {
        if ((rice.stockBagsIcih || 0) < (Number(entry.bags) || 0)) {
          return sendJson(res, 400, {
            error: `Tidak dapat dibatalkan: sisa stok ${rice.name} di Warung Icih/Empud hanya ${rice.stockBagsIcih || 0} karung (sebagian sudah dibayar/terjual).`
          });
        }
        rice.stockBagsIcih = Math.max(0, round2((rice.stockBagsIcih || 0) - (Number(entry.bags) || 0)));
        rice.stockBags = round2((rice.stockBags || 0) + (Number(entry.bags) || 0));
      }

      db.icihTransfers = (db.icihTransfers || []).filter(t => t.id !== id);
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }

    // --- Terima Pembayaran dari Warung Icih/Empud (Khusus Owner: Mengurangi Stok Icih & Tambah Omset + Spread Rp 5.000/Krg) ---
    if (pathname === '/api/icih/payment' && req.method === 'POST') {
      if (denyIfNotOwner()) return;
      const body = await parseJsonBody(req);
      const db = readDb();
      const rice = db.riceTypes.find(r => r.id === body.riceId);
      if (!rice) return sendJson(res, 404, { error: 'Jenis beras tidak ditemukan' });

      const bags = Math.floor(Number(body.bags) || 0);
      if (!Number.isInteger(bags) || bags < 1) {
        return sendJson(res, 400, { error: 'Jumlah karung yang dibayar minimal 1 karung (bilangan bulat)' });
      }
      if ((rice.stockBagsIcih || 0) < bags) {
        return sendJson(res, 400, {
          error: `Stok ${rice.name} di Warung Icih/Empud tidak cukup (tersedia ${rice.stockBagsIcih || 0} karung)`
        });
      }

      const costPerBag = Math.max(0, Math.round(Number(rice.costPerBag) || 0));
      const spreadPerBag = body.spreadPerBag !== undefined && body.spreadPerBag !== ''
        ? Math.max(0, Math.round(Number(body.spreadPerBag)))
        : DEFAULT_ICIH_SPREAD;
      const pricePerBag = costPerBag + spreadPerBag;
      const totalOmzet = Math.round(bags * pricePerBag);
      const totalCost = Math.round(bags * costPerBag);
      const totalSpread = totalOmzet - totalCost;
      const paymentMethod = body.paymentMethod === 'transfer' ? 'transfer' : 'tunai';
      const dateStr = body.date || getLocalDateStr();
      const timestamp = body.timestamp || getLocalTimeStr();
      const note = String(body.note || '').trim();

      rice.stockBagsIcih = Math.max(0, round2((rice.stockBagsIcih || 0) - bags));

      const nowTs = Date.now();
      const paymentId = 'ICH-' + nowTs;
      const saleId = 'TRX-' + (nowTs + 1);

      const saleTx = {
        id: saleId,
        date: dateStr,
        timestamp,
        source: 'warung_icih',
        linkedIcihPaymentId: paymentId,
        paymentMethod,
        customerName: 'Warung Icih/Empud',
        cashierName: authUser ? authUser.username : '',
        cashierRole: authUser ? authUser.role : '',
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

      const paymentEntry = {
        id: paymentId,
        date: dateStr,
        timestamp,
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
        cashierName: authUser ? authUser.username : '',
        linkedSaleId: saleId,
        stockIcihAfter: rice.stockBagsIcih
      };

      db.sales.unshift(saleTx);
      db.icihPayments.unshift(paymentEntry);
      writeDb(db);

      return sendJson(res, 201, {
        payment: paymentEntry,
        sale: saleTx,
        rice,
        recap: computeDailyRecap(db, dateStr)
      });
    }

    if (pathname.startsWith('/api/icih/payment/') && req.method === 'DELETE') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/icih/payment/'.length));
      const db = readDb();
      const p = (db.icihPayments || []).find(x => x.id === id);
      if (!p) return sendJson(res, 404, { error: 'Riwayat pembayaran Warung Icih tidak ditemukan' });

      const rice = db.riceTypes.find(r => r.id === p.riceId || r.name === p.riceName);
      if (rice) {
        rice.stockBagsIcih = round2((rice.stockBagsIcih || 0) + (Number(p.bags) || 0));
      }

      if (p.linkedSaleId) {
        db.sales = db.sales.filter(s => s.id !== p.linkedSaleId);
      }
      db.icihPayments = (db.icihPayments || []).filter(x => x.id !== id);
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }

    // --- Permintaan Izin Belanja Stok Pakai Uang Tunai Laci (Kasir -> Owner Bu Kartika) ---
    if (pathname === '/api/stock-cash-requests' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const db = readDb();
      const amount = Math.max(0, Math.round(Number(body.amount) || 0));
      const note = String(body.note || '').trim();
      const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : getLocalDateStr();
      const requester = authUser ? authUser.username : 'Kasir';

      const reqEntry = {
        id: 'IZN-' + Date.now(),
        date: dateStr,
        timestamp: body.timestamp || getLocalTimeStr(),
        requestedBy: requester,
        requestedById: authUser ? authUser.id : '',
        amount,
        note: note || 'Permintaan belanja stok pakai uang tunai laci',
        status: 'pending',
        decidedBy: '',
        decidedAt: '',
        decisionNote: '',
        usedCashOutId: null
      };

      db.stockCashRequests.unshift(reqEntry);
      writeDb(db);
      return sendJson(res, 201, { request: reqEntry, stockCashRequests: db.stockCashRequests });
    }

    if (pathname.startsWith('/api/stock-cash-requests/') && pathname.endsWith('/decide') && req.method === 'POST') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/stock-cash-requests/'.length, -'/decide'.length));
      const body = await parseJsonBody(req);
      const decision = body.decision === 'approved' ? 'approved' : (body.decision === 'rejected' ? 'rejected' : '');
      if (!decision) {
        return sendJson(res, 400, { error: 'Keputusan harus approved (Ya Diizinkan) atau rejected (Tidak Diizinkan)' });
      }
      const db = readDb();
      const target = (db.stockCashRequests || []).find(r => r.id === id);
      if (!target) return sendJson(res, 404, { error: 'Permintaan izin tidak ditemukan' });

      target.status = decision;
      target.decidedBy = authUser ? authUser.username : 'Owner';
      target.decidedAt = getLocalTimeStr();
      target.decisionNote = String(body.decisionNote || '').trim();

      writeDb(db);
      return sendJson(res, 200, { request: target, stockCashRequests: db.stockCashRequests });
    }

    if (pathname.startsWith('/api/stock-cash-requests/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/stock-cash-requests/'.length));
      const db = readDb();
      const target = (db.stockCashRequests || []).find(r => r.id === id);
      if (!target) return sendJson(res, 404, { error: 'Permintaan izin tidak ditemukan' });
      if (!isOwner) {
        const isOwn = target.requestedById === authUser.id || target.requestedBy === authUser.username;
        if (!isOwn || target.status !== 'pending') {
          return sendJson(res, 403, { error: 'Hanya dapat membatalkan permintaan izin Anda yang masih menunggu' });
        }
      }
      db.stockCashRequests = (db.stockCashRequests || []).filter(r => r.id !== id);
      writeDb(db);
      return sendJson(res, 200, { ok: true, stockCashRequests: db.stockCashRequests });
    }

    // --- Daily Cash Outs (Uang Keluar Kas Harian) ---
    if (pathname === '/api/cashouts' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const amount = Math.round(Number(body.amount) || 0);
      const note = String(body.note || '').trim();
      const category = String(body.category || 'operasional');
      if (amount <= 0) return sendJson(res, 400, { error: 'Nominal uang keluar harus lebih dari 0' });
      if (!note) return sendJson(res, 400, { error: 'Keterangan pengeluaran wajib diisi' });

      const catMeta = EXPENSE_CATEGORIES.find(c => c.id === category) || EXPENSE_CATEGORIES[0];
      const affectsProfit = typeof body.affectsProfit === 'boolean' ? body.affectsProfit : catMeta.affectsProfit;
      const dateStr = body.date || getLocalDateStr();

      const db = readDb();
      let approvedReq = null;
      if (!isOwner && catMeta.id === 'belanja_stok') {
        const reqList = db.stockCashRequests || [];
        approvedReq = (body.approvalRequestId
          ? reqList.find(r => r.id === body.approvalRequestId && r.status === 'approved')
          : null)
          || reqList.find(r =>
            r.status === 'approved' &&
            (r.requestedById === authUser.id || String(r.requestedBy || '').toLowerCase() === String(authUser.username || '').toLowerCase())
          );
        if (!approvedReq) {
          return sendJson(res, 403, {
            error: 'Minta Izin ke Bu Kartika Terlebih dahulu ya! Belanja Stok Tunai hanya bisa dilakukan setelah diizinkan Owner.'
          });
        }
      }

      const entry = {
        id: 'KAS-' + Date.now(),
        date: dateStr,
        timestamp: body.timestamp || getLocalTimeStr(),
        category: catMeta.id,
        affectsProfit,
        amount,
        note,
        cashierName: authUser ? authUser.username : '',
        ...(approvedReq ? { approvalRequestId: approvedReq.id, approvedBy: approvedReq.decidedBy || 'Bu Kartika' } : {})
      };
      if (approvedReq) {
        approvedReq.status = 'used';
        approvedReq.usedCashOutId = entry.id;
        approvedReq.usedAt = getLocalTimeStr();
      }
      db.cashOuts.unshift(entry);
      writeDb(db);
      return sendJson(res, 201, {
        cashOut: entry,
        stockCashRequests: db.stockCashRequests,
        recap: isOwner ? computeDailyRecap(db, dateStr) : null
      });
    }

    if (pathname.startsWith('/api/cashouts/') && req.method === 'PUT') {
      const id = decodeURIComponent(pathname.slice('/api/cashouts/'.length));
      const body = await parseJsonBody(req);
      const db = readDb();
      const entry = db.cashOuts.find(c => c.id === id);
      if (!entry) return sendJson(res, 404, { error: 'Catatan uang keluar tidak ditemukan' });

      const amount = Math.round(Number(body.amount) || 0);
      const note = String(body.note || '').trim();
      const category = String(body.category || entry.category || 'operasional');
      if (amount <= 0) return sendJson(res, 400, { error: 'Nominal uang keluar harus lebih dari 0' });
      if (!note) return sendJson(res, 400, { error: 'Keterangan pengeluaran wajib diisi' });

      const catMeta = EXPENSE_CATEGORIES.find(c => c.id === category) || EXPENSE_CATEGORIES[0];
      if (!isOwner && catMeta.id === 'belanja_stok' && entry.category !== 'belanja_stok') {
        const reqList = db.stockCashRequests || [];
        const approvedReq = reqList.find(r =>
          r.status === 'approved' &&
          (r.requestedById === authUser.id || String(r.requestedBy || '').toLowerCase() === String(authUser.username || '').toLowerCase())
        );
        if (!approvedReq) {
          return sendJson(res, 403, {
            error: 'Minta Izin ke Bu Kartika Terlebih dahulu ya! Tidak bisa mengubah ke Belanja Stok Tunai tanpa izin Owner.'
          });
        }
        approvedReq.status = 'used';
        approvedReq.usedCashOutId = entry.id;
        approvedReq.usedAt = getLocalTimeStr();
        entry.approvalRequestId = approvedReq.id;
        entry.approvedBy = approvedReq.decidedBy || 'Bu Kartika';
      }
      const affectsProfit = typeof body.affectsProfit === 'boolean' ? body.affectsProfit : catMeta.affectsProfit;
      const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : entry.date;

      entry.date = dateStr;
      entry.category = catMeta.id;
      entry.affectsProfit = affectsProfit;
      entry.amount = amount;
      entry.note = note;
      entry.updatedBy = authUser ? authUser.username : '';

      writeDb(db);
      return sendJson(res, 200, { cashOut: entry, recap: isOwner ? computeDailyRecap(db, dateStr) : null });
    }

    if (pathname.startsWith('/api/cashouts/') && req.method === 'DELETE') {
      if (denyIfNotOwner()) return;
      const id = decodeURIComponent(pathname.slice('/api/cashouts/'.length));
      const db = readDb();
      db.cashOuts = db.cashOuts.filter(c => c.id !== id);
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }

    // --- Daily Opening Cash (Saldo Awal Kas Laci Harian) ---
    if (pathname === '/api/opening-cash' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const dateStr = body.date || getLocalDateStr();
      const amount = Math.max(0, Math.round(Number(body.amount) || 0));
      const db = readDb();
      db.dailyCashOpenings[dateStr] = amount;
      writeDb(db);
      return sendJson(res, 200, { date: dateStr, amount, recap: computeDailyRecap(db, dateStr) });
    }

    // --- Backup & Restore (Khusus Owner) ---
    if (pathname === '/api/import' && req.method === 'POST') {
      if (denyIfNotOwner()) return;
      const body = await parseJsonBody(req);
      if (!body || !Array.isArray(body.riceTypes)) {
        return sendJson(res, 400, { error: 'Format file backup tidak valid' });
      }
      const existing = readDb();
      const merged = {
        ...body,
        authSecret: existing.authSecret,
        users: Array.isArray(body.users) && body.users.length > 0 ? body.users : existing.users
      };
      const saved = writeDb(merged);
      return sendJson(res, 200, { ok: true, riceCount: saved.riceTypes.length, salesCount: saved.sales.length });
    }

    // --- Thermal Printer Detection & Silent Direct Print (Windows) ---
    if (pathname === '/api/printers' && req.method === 'GET') {
      const info = await detectInstalledThermalPrinters();
      return sendJson(res, 200, info);
    }

    if (pathname === '/api/print-thermal' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const text = String(body.text || '');
      const requestedName = String(body.printerName || '').trim();
      if (!text) return sendJson(res, 400, { error: 'Teks struk kosong' });

      const info = await detectInstalledThermalPrinters();
      const targetPrinter = requestedName || info.detectedPrinter;
      if (!targetPrinter) {
        return sendJson(res, 404, { ok: false, thermalInstalled: false, error: 'Printer thermal belum terinstal' });
      }

      try {
        await printTextToWindowsPrinter(targetPrinter, text);
        return sendJson(res, 200, { ok: true, printedTo: targetPrinter });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: 'Gagal mencetak ke printer: ' + err.message });
      }
    }

    // Static files
    if (req.method === 'GET') {
      return serveStatic(req, res, pathname);
    }

    res.writeHead(404);
    res.end('Not Found');
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: err.message || 'Kesalahan server internal' });
  }
});

function detectInstalledThermalPrinters() {
  return new Promise(resolve => {
    if (process.platform !== 'win32') {
      return resolve({ thermalInstalled: false, detectedPrinter: null, printers: [] });
    }
    const psScript = 'Get-Printer | Select-Object Name,DriverName,PortName | ConvertTo-Json -Compress';
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 4500 }, (err, stdout) => {
      if (err || !stdout || !stdout.trim()) {
        return resolve({ thermalInstalled: false, detectedPrinter: null, printers: [] });
      }
      try {
        const parsed = JSON.parse(stdout.trim());
        const list = Array.isArray(parsed) ? parsed : [parsed];
        const virtualRe = /(microsoft print to pdf|xps document|onenote|fax|root print queue|pdfcreator|foxit|cutepdf|adobe pdf)/i;
        const thermalRe = /(thermal|pos|58|80|110|xp-|xprinter|epson|tm-|eppos|panda|iware|vsc|kassen|blueprint|rpp|mpt|zjiang|bluetooth|receipt|bixolon|star|rongta|gprinter|sunmi)/i;

        const physical = list.filter(p => p && p.Name && !virtualRe.test(String(p.Name)) && !virtualRe.test(String(p.DriverName || '')));
        const thermalFirst = physical.find(p => thermalRe.test(String(p.Name)) || thermalRe.test(String(p.DriverName || '')) || thermalRe.test(String(p.PortName || '')));
        const chosen = thermalFirst || physical[0] || null;

        resolve({
          thermalInstalled: Boolean(chosen),
          detectedPrinter: chosen ? chosen.Name : null,
          printers: physical.map(p => ({ name: p.Name, driver: p.DriverName || '', port: p.PortName || '' }))
        });
      } catch (e) {
        resolve({ thermalInstalled: false, detectedPrinter: null, printers: [] });
      }
    });
  });
}

function printTextToWindowsPrinter(printerName, text) {
  return new Promise((resolve, reject) => {
    const tmpFile = path.join(os.tmpdir(), `struk-srikandi-${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, text + '\r\n\r\n\r\n', 'utf8');
    const safePrinter = printerName.replace(/'/g, "''");
    const safeFile = tmpFile.replace(/'/g, "''");
    const psCmd = `Get-Content -Raw -Encoding UTF8 -Path '${safeFile}' | Out-Printer -Name '${safePrinter}'`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { timeout: 8000 }, err => {
      try { fs.unlinkSync(tmpFile); } catch (e) {}
      if (err) return reject(err);
      resolve();
    });
  });
}

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('====================================================');
  console.log('  DUTA BERAS SRIKANDI - Server Aktif!');
  console.log(`  Buka di PC : http://localhost:${PORT}`);
  const ips = getLocalIPs();
  ips.forEach(ip => console.log(`  Buka di HP : http://${ip}:${PORT}`));
  console.log(`  Database   : ${DB_FILE}`);
  console.log('====================================================');
});
