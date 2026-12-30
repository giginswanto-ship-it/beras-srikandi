<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>DUTA BERAS SRIKANDI — Kasir, Kas Harian & Rekap Laba</title>
  <meta name="theme-color" content="#15803d" />
  <link rel="manifest" href="manifest.json" />
  <link rel="stylesheet" href="styles.css?v=21" />
</head>
<body class="is-logged-out">

  <!-- ==================== LOGIN SCREEN (MULTI AKUN) ==================== -->
  <div id="loginScreen" class="login-screen">
    <form class="login-card" onsubmit="handleLoginSubmit(event)">
      <div class="login-brand">
        <div class="login-logo">🌾</div>
        <h1 class="login-title">DUTA BERAS SRIKANDI</h1>
        <p class="login-addr">Pajagan Girang, Ciepteui. Kec. Kabandungan</p>
        <span class="login-role-pill">🔐 LOGIN MULTI AKUN • KASIR & OWNER</span>
      </div>

      <div id="loginError" class="login-error hidden"></div>

      <div class="field">
        <label class="field-label" for="loginUsername">👤 Username</label>
        <input type="text" id="loginUsername" class="input" placeholder="Masukkan username..." autocomplete="username" autocapitalize="none" required />
      </div>

      <div class="field" style="margin-bottom:16px;">
        <label class="field-label" for="loginPassword">🔑 Password</label>
        <div class="pw-input-wrap">
          <input type="password" id="loginPassword" class="input" placeholder="Masukkan password..." autocomplete="current-password" required />
          <button type="button" id="btnToggleLoginPw" onclick="toggleLoginPasswordVisibility()" class="pw-toggle-btn" title="Tampilkan / Sembunyikan Password">👁️</button>
        </div>
      </div>

      <button type="submit" id="btnLoginSubmit" class="btn btn-brand btn-block" style="font-size:16px;">🔐 MASUK APLIKASI</button>

      <div style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--border);text-align:center;font-size:11.5px;color:var(--text-muted);font-weight:600;line-height:1.5;">
        Masuk sebagai <b>Kasir</b> (Kasir, Kas Keluar, Buka Karung & Pindah Warung Icih)<br/>atau <b>Owner Toko</b> (Rekap & Laba, Beli & Stok, Kas Keluar & Kelola Akun).
      </div>
    </form>
  </div>

  <!-- ==================== APP SHELL (TAMPIL SETELAH LOGIN) ==================== -->
  <div id="appShell" class="hidden">

  <!-- ==================== HEADER (RAMPING & HEMAT RUANG LAYAR HP) ==================== -->
  <header class="app-header">
    <div class="header-inner">
      <div class="brand-wrap">
        <div class="brand-logo">🌾</div>
        <h1 class="brand-title">DUTA BERAS SRIKANDI</h1>
      </div>
      <div class="header-right">
        <span id="connectionPill" class="status-pill" title="Status Database">
          <span class="status-dot"></span>
          <span id="connectionText">Server</span>
        </span>
        <button type="button" id="headerDateBtn" onclick="toggleGlobalDateBar()" class="date-chip" title="Klik untuk ubah tanggal aktif">
          <span id="headerDate">📅 -</span>
          <span id="headerClock" class="date-chip-clock">--:--</span>
        </button>
      </div>
    </div>

    <!-- Bar Akun Aktif (Ringkas 1 Baris) -->
    <div class="account-strip no-print">
      <div class="account-strip-inner">
        <div class="account-user-info">
          <span id="headerAccountIcon" style="font-size:14px;">👤</span>
          <span id="headerAccountName" class="account-name">-</span>
          <span id="headerAccountRoleBadge" class="role-pill-kasir">Kasir</span>
        </div>
        <div class="account-actions">
          <button type="button" id="btnTogglePulse" onclick="togglePulseStrip()" class="account-mini-btn" title="Tampilkan / Sembunyikan Ringkasan Harian">📊 Info</button>
          <button type="button" onclick="openAccountModal()" class="account-mini-btn">⚙️ Pengaturan</button>
          <button type="button" onclick="logoutUser()" class="account-mini-btn logout">🚪 Keluar</button>
        </div>
      </div>
    </div>

    <!-- Panel Pemilih Tanggal Aktif (Klik Tanggal di Header untuk Buka/Tutup) -->
    <div id="globalDateBar" class="date-bar-panel hidden no-print">
      <div class="date-bar-inner">
        <button type="button" onclick="shiftActiveDate(-1)" class="btn btn-xs" style="background:rgba(255,255,255,0.18);color:#fff;">◀</button>
        <input type="date" id="activeDateInput" onchange="onGlobalDateChange()" />
        <button type="button" onclick="shiftActiveDate(1)" class="btn btn-xs" style="background:rgba(255,255,255,0.18);color:#fff;">▶</button>
        <button type="button" onclick="setActiveDateToday()" class="btn btn-xs" style="background:#fef3c7;color:#92400e;">Hari Ini</button>
      </div>
    </div>

    <!-- Peringatan Jika Tanggal Aktif Bukan Hari Ini -->
    <div id="backdateNoticeBar" class="backdate-banner hidden no-print">
      <div class="backdate-inner">
        <span id="backdateNoticeText">📅 Mode Tanggal: -</span>
        <button type="button" onclick="setActiveDateToday()" class="btn btn-amber btn-xs" style="min-height:26px;padding:2px 8px;">Ke Hari Ini</button>
      </div>
    </div>

    <!-- ==================== DESKTOP NAV ==================== -->
    <nav class="desktop-nav">
      <div class="desktop-nav-inner">
        <button onclick="switchTab('kasir')" id="dnav-kasir" class="dnav-btn active">🛒 Kasir Penjualan</button>
        <button onclick="switchTab('kas')" id="dnav-kas" class="dnav-btn">💸 Kas Keluar Harian</button>
        <button onclick="switchTab('stok')" id="dnav-stok" class="dnav-btn">📦 Beli Supplier & Stok</button>
        <button onclick="switchTab('laporan')" id="dnav-laporan" class="dnav-btn">📊 Rekap Harian & Laba</button>
      </div>
    </nav>
  </header>

  <!-- Ticker Ringkasan Harian (Ikut Scroll agar Top Bar Tidak Makan Layar HP) -->
  <div id="pulseStripWrap" class="pulse-strip no-print">
    <div class="pulse-inner">
      <div class="pulse-item">
        <span id="pulseOmzetLabel" class="pulse-label">Omzet Hari Ini</span>
        <span id="pulseOmzet" class="pulse-val">Rp 0</span>
      </div>
      <div class="pulse-item">
        <span id="pulseCashOutLabel" class="pulse-label">Kas Keluar Hari Ini</span>
        <span id="pulseCashOut" class="pulse-val rose">Rp 0</span>
      </div>
      <div id="pulseProfitItem" class="pulse-item">
        <span class="pulse-label">Perkiraan Laba Harian</span>
        <span id="pulseNetProfit" class="pulse-val amber">Rp 0</span>
        <span style="font-size:11px;color:#d1fae5;font-weight:600;">Jual − Modal − Kas</span>
      </div>
      <div class="pulse-item">
        <span class="pulse-label">Est. Uang Laci</span>
        <span id="pulseDrawer" class="pulse-val">Rp 0</span>
      </div>
      <div id="pulseStockItem" class="pulse-item pulse-item-stock">
        <div style="min-width:0;flex:1;">
          <span id="pulseStockLabel" class="pulse-label">Sisa Stok Fisik</span>
          <span id="pulseStockQty" class="pulse-val" style="display:block;color:#86efac;">Girang: 0 Krg • Icih: 0 Krg</span>
          <span id="pulseStockRetailQty" style="display:block;font-size:14px;font-weight:900;color:#fde68a;margin-top:1px;">⚖️ Stok Beras Eceran: 0 Liter</span>
        </div>
        <span id="pulseStockVal" style="font-size:12px;color:#fef08a;font-weight:800;white-space:nowrap;">Nilai: Rp 0</span>
      </div>
    </div>
  </div>

  <!-- ==================== MAIN CONTENT ==================== -->
  <main class="app-main">

    <!-- BANNER AKTIVASI AUDIO & PANTAU LATAR BELAKANG HP (KHUSUS OWNER, HILANG OTOMATIS SETELAH 1X SENTUH) -->
    <div id="ownerAudioUnlockBanner" class="hidden no-print" style="margin-bottom:12px;background:linear-gradient(90deg,#fef3c7 0%,#fde68a 100%);border:1.5px solid #f59e0b;border-radius:12px;padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;box-shadow:0 2px 8px rgba(217,119,6,0.14);">
      <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
        <span style="font-size:20px;line-height:1;">🪙</span>
        <div style="font-size:13px;font-weight:800;color:#78350f;line-height:1.3;">
          Aktifkan suara koin keras & pantau latar belakang HP agar tetap berbunyi walau sedang buka aplikasi lain.
        </div>
      </div>
      <button type="button" onclick="activateOwnerCoinAudioFromBanner()" class="btn btn-amber btn-xs" style="min-height:36px;padding:4px 12px;white-space:nowrap;">🔊 Aktifkan Suara</button>
    </div>

    <!-- BANNER PERMINTAAN IZIN BELANJA STOK TUNAI (KHUSUS OWNER BU KARTIKA) -->
    <div id="ownerStockRequestBanner" class="perm-owner-banner hidden no-print">
      <div class="perm-owner-head">
        <div style="display:flex;align-items:center;gap:7px;min-width:0;">
          <span style="font-size:20px;">🔔</span>
          <div>
            <div style="font-size:14.5px;font-weight:900;color:#92400e;line-height:1.2;">Permintaan Belanja Stok Pakai Uang Tunai Laci</div>
            <div style="font-size:12px;font-weight:600;color:#78350f;">Kasir menunggu persetujuan Bu Kartika</div>
          </div>
        </div>
        <span id="ownerStockReqCountBadge" class="badge badge-danger">0 menunggu</span>
      </div>
      <div id="ownerStockReqList" class="list-stack" style="margin-top:10px;"></div>
    </div>

    <!-- ============================================================ -->
    <!-- TAB 1: KASIR PENJUALAN                                       -->
    <!-- ============================================================ -->
    <section id="view-kasir">
      <div class="grid-split">
        <!-- Kolom Kiri: Pilih Mode & Tambah Item -->
        <div class="stack">
          <!-- RINGKASAN SISA STOK FISIK 2 WARUNG (TAMPIL DI AKUN KASIR & OWNER) -->
          <div id="kasirPhysicalStockCard" class="card" style="padding:12px 14px;border:1.5px solid #86efac;background:linear-gradient(180deg,#f0fdf4 0%,#ffffff 100%);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              <span style="font-size:14.5px;font-weight:800;color:var(--brand-darker);">📦 Sisa Stok Fisik (2 Warung)</span>
              <div style="display:flex;gap:5px;">
                <button type="button" onclick="jumpToStokSection('openBagCard')" class="btn btn-blue-soft btn-xs">✂️ Buka Karung</button>
                <button type="button" onclick="jumpToStokSection('icihWarungCard')" class="btn btn-blue-soft btn-xs">🏪 Pindah Icih</button>
              </div>
            </div>
            <div class="grid-2" style="gap:8px;">
              <div style="background:var(--surface);border:1.5px solid #bbf7d0;border-radius:11px;padding:9px 11px;">
                <div class="meta-label" style="color:var(--brand-dark);">Karung Utuh (2 Warung)</div>
                <div id="kasirPhysBags" style="font-size:20px;font-weight:900;color:var(--brand-darker);line-height:1.2;margin-top:2px;">0 Karung</div>
                <div id="kasirPhysBagsSub" style="font-size:12.5px;font-weight:700;color:var(--text-soft);margin-top:3px;line-height:1.35;">🏠 Girang: 0 • 🏪 Icih: 0</div>
              </div>
              <div style="background:var(--accent-soft);border:1.5px solid #fde68a;border-radius:11px;padding:9px 11px;">
                <div class="meta-label" style="color:#92400e;">Stok Eceran</div>
                <div id="kasirPhysLiters" style="font-size:20px;font-weight:900;color:#b45309;line-height:1.2;margin-top:2px;">0 Liter</div>
                <div id="kasirPhysLitersSub" style="font-size:12.5px;font-weight:700;color:#78350f;margin-top:3px;line-height:1.35;">Siap jual di kotak ecer</div>
              </div>
            </div>
          </div>

          <div class="grid-3">
            <button id="btnModeLiter" onclick="setSaleMode('liter')" class="mode-card active-liter">
              <div class="mode-top">
                <span class="badge badge-amber">Liter</span>
                <span style="font-size:18px;">⚖️</span>
              </div>
              <div>
                <div class="mode-title">ECER LITER</div>
                <div class="mode-sub">Per Liter</div>
              </div>
            </button>

            <button id="btnModeKg" onclick="setSaleMode('kg')" class="mode-card">
              <div class="mode-top">
                <span class="badge badge-info">Kilo</span>
                <span style="font-size:18px;">🏋️</span>
              </div>
              <div>
                <div class="mode-title">ECER KILO</div>
                <div class="mode-sub">Auto ×1,25</div>
              </div>
            </button>

            <button id="btnModeKarung" onclick="setSaleMode('karung')" class="mode-card">
              <div class="mode-top">
                <span class="badge badge-brand">Grosir</span>
                <span style="font-size:18px;">📦</span>
              </div>
              <div>
                <div class="mode-title">KARUNG</div>
                <div class="mode-sub">Per Karung</div>
              </div>
            </button>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h2 id="kasirFormTitle" class="card-title" style="color:var(--brand-dark);">Transaksi Ecer (Per Tipe Harga)</h2>
                <p id="kasirFormSub" class="card-sub">Pilih tipe harga per liter & jumlah liter</p>
              </div>
              <span id="kasirModeBadge" class="badge badge-amber">Mode Liter</span>
            </div>

            <div class="inline-date-row">
              <label for="kasirDateInput">📅 Tanggal Transaksi</label>
              <input type="date" id="kasirDateInput" onchange="onFormDateChange('kasirDateInput')" />
            </div>

            <!-- MODE ECER: PILIH TIPE HARGA (LITER & KILOGRAM TERKALIBRASI OTOMATIS) -->
            <div id="kasirRetailTierWrap" class="field">
              <label class="field-label">
                <span id="kasirTierSelectLabel">Pilih Jenis Harga Eceran (Otomatis Liter & Kg)</span>
                <span id="kasirLowTierBadge" class="badge badge-danger hidden">Kotak Tipis</span>
              </label>
              <div style="font-size:11.5px;font-weight:700;color:#075985;background:#f0f9ff;border:1px solid #bae6fd;border-radius:9px;padding:6px 10px;margin-bottom:8px;">
                🔄 Kalibrasi Otomatis <b>1 kg = 1,25 Liter</b> — harga per Liter & per Kg sudah terhitung otomatis.
              </div>
              <div id="kasirRetailTierGrid" class="tier-grid"></div>
              <div id="kasirTierStockInfo" class="helper-text" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-weight:700;">
                <span>Kotak: -</span>
                <span>Harga: -</span>
              </div>
              <div id="kasirQuickOpenBagBar" class="hidden" style="margin-top:8px;padding:10px 12px;border-radius:10px;background:var(--accent-soft);border:1.5px solid #f59e0b;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <span id="kasirQuickOpenBagText" style="font-size:12px;font-weight:800;color:#92400e;">Kotak eceran menipis!</span>
                <button type="button" onclick="jumpToOpenBagForSelectedTier()" class="btn btn-blue btn-xs">✂️ Buka Karung ke Kotak Ini</button>
              </div>
            </div>

            <!-- MODE KARUNG: PILIH JENIS BERAS PER KARUNG -->
            <div id="kasirKarungSelectWrap" class="field hidden">
              <label class="field-label" for="kasirRiceSelect">
                <span>Pilih Jenis Beras (Karungan)</span>
                <span id="kasirLowStockBadge" class="badge badge-danger hidden">Stok Menipis</span>
              </label>
              <select id="kasirRiceSelect" onchange="updateKasirCalc()" class="select"></select>
              <div id="kasirStockInfo" class="helper-text" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-weight:700;">
                <span>Stok: -</span>
                <span>Harga: -</span>
              </div>
            </div>

            <div class="field">
              <label id="kasirQtyLabel" class="field-label" for="kasirQtyInput">Jumlah Liter (Bulat: 1L, 2L, 3L, 4L, ...)</label>
              <div class="input-row">
                <button type="button" onclick="stepKasirQty(-1)" class="btn btn-soft" style="min-width:48px;font-size:20px;">−</button>
                <input type="text" id="kasirQtyInput" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="1" onbeforeinput="if(event.data && /[^0-9]/.test(event.data)) event.preventDefault();" oninput="sanitizeKasirQtyInput(false); updateKasirCalc()" onblur="sanitizeKasirQtyInput(true); updateKasirCalc()" class="input input-lg" placeholder="1" />
                <button type="button" onclick="stepKasirQty(1)" class="btn btn-soft" style="min-width:48px;font-size:20px;">+</button>
                <span id="kasirQtyUnit" class="unit-box">Liter</span>
              </div>
              <div id="quickQtyButtons" style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-top:8px;"></div>
            </div>

            <div class="highlight-box" style="margin-bottom:14px;flex-direction:column;align-items:stretch;gap:6px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
                <div>
                  <div class="meta-label">Subtotal Item</div>
                  <div id="kasirItemSubtotal" class="big-num brand">Rp 0</div>
                </div>
                <div id="kasirItemProfitWrap" style="text-align:right;">
                  <div class="meta-label">Laba Kotor Item</div>
                  <div id="kasirItemProfit" class="big-num amber" style="font-size:19px;">Rp 0</div>
                </div>
              </div>
              <div id="kasirItemConvInfo" style="font-size:12px;font-weight:700;color:#075985;border-top:1px dashed var(--border-strong);padding-top:5px;">
                Kalibrasi otomatis: 1 kg = 1,25 Liter
              </div>
            </div>

            <button onclick="addToCart()" class="btn btn-brand btn-block">+ Tambah ke Keranjang</button>
          </div>
        </div>

        <!-- Kolom Kanan: Keranjang & Pembayaran -->
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">
              🛒 Keranjang Belanja
              <span id="cartCountBadge" class="badge badge-brand">0</span>
            </h3>
            <button onclick="clearCart()" id="btnClearCart" class="btn btn-danger-soft btn-xs hidden">Kosongkan</button>
          </div>

          <div id="lastSavedTxBar" class="hidden" style="margin-bottom:12px;padding:10px 12px;border-radius:12px;background:var(--brand-soft);border:1.5px solid var(--brand);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <div style="min-width:0;">
              <div id="lastSavedTxTitle" style="font-size:12.5px;font-weight:800;color:var(--brand-darker);">✅ Transaksi tersimpan</div>
              <div id="lastSavedTxSub" style="font-size:11px;font-weight:600;color:var(--brand-dark);"></div>
            </div>
            <button type="button" onclick="openLastSavedReceipt()" class="btn btn-brand-soft btn-xs">🧾 Struk / WA</button>
          </div>

          <div id="cartItemsList" class="list-stack">
            <div class="empty-state">Keranjang masih kosong. Silakan pilih beras dan tambahkan item.</div>
          </div>

          <div id="cartCheckoutSection" class="divider-dashed hidden">
            <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:4px;">
              <span style="font-weight:800;color:var(--text-soft);">TOTAL BAYAR</span>
              <span id="cartTotalDisplay" class="big-num brand" style="font-size:28px;">Rp 0</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:14px;">
              <span style="color:var(--text-muted);font-weight:600;">Estimasi Laba Kotor Transaksi</span>
              <span id="cartProfitDisplay" style="font-weight:800;color:var(--accent);">Rp 0</span>
            </div>

            <div class="field">
              <label class="field-label">Metode Pembayaran</label>
              <div class="pay-toggle">
                <button type="button" id="payOptTunai" onclick="setPaymentMethod('tunai')" class="pay-opt active">💵 Tunai (Masuk Laci)</button>
                <button type="button" id="payOptTransfer" onclick="setPaymentMethod('transfer')" class="pay-opt">📱 Transfer / QRIS</button>
              </div>
            </div>

            <div class="field">
              <label class="field-label" for="customerNameInput">Nama Pembeli / Warung (Opsional)</label>
              <input type="text" id="customerNameInput" class="input" placeholder="Misal: Bu Siti / Warung Maju" />
            </div>

            <div id="cashPaymentBox" style="background:var(--surface-alt);border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:14px;">
              <div class="field">
                <label class="field-label" for="cashReceivedInput">Uang Diterima (Rp)</label>
                <input type="number" id="cashReceivedInput" oninput="updateChangeDisplay()" class="input" placeholder="Masukkan nominal diterima" />
              </div>
              <div class="grid-4" style="margin-bottom:10px;">
                <button type="button" onclick="setExactCash()" class="btn btn-brand-soft btn-xs">Uang Pas</button>
                <button type="button" onclick="setCashPreset(50000)" class="btn btn-soft btn-xs">50rb</button>
                <button type="button" onclick="setCashPreset(100000)" class="btn btn-soft btn-xs">100rb</button>
                <button type="button" onclick="setCashPreset(200000)" class="btn btn-soft btn-xs">200rb</button>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid var(--border);">
                <span style="font-weight:800;font-size:13px;color:var(--text-soft);">KEMBALIAN</span>
                <span id="changeDisplay" class="big-num amber" style="font-size:21px;">Rp 0</span>
              </div>
            </div>

            <button id="btnSaveSaleMain" onclick="saveSaleTransaction()" class="btn btn-brand btn-block" style="font-size:17.5px;min-height:56px;">
              ✅ SIMPAN TRANSAKSI & CETAK STRUK
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ============================================================ -->
    <!-- TAB 2: KAS KELUAR HARIAN & SALDO LACI                        -->
    <!-- ============================================================ -->
    <section id="view-kas" class="hidden">
      <div class="stack">
        <!-- Ringkasan Kas Laci Hari Ini / Tanggal Dipilih -->
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">💰 Pengelolaan Kas Harian</h2>
              <p class="card-sub">Catat saldo awal laci & semua uang keluar agar perkiraan laba dan sisa kas akurat</p>
            </div>
            <div class="date-nav">
              <input type="date" id="kasDateInput" onchange="onKasDateChange()" />
              <button onclick="setKasToday()" class="btn btn-brand-soft btn-xs">Hari Ini</button>
            </div>
          </div>

          <div class="kpi-grid kpi-grid-4">
            <div class="kpi-card">
              <div class="meta-label">Saldo Awal Laci</div>
              <div id="kasOpeningDisplay" class="kpi-val">Rp 0</div>
              <div class="kpi-note">Modal kembalian pagi</div>
            </div>
            <div class="kpi-card">
              <div class="meta-label">Penjualan Tunai</div>
              <div id="kasSalesCashDisplay" class="kpi-val" style="color:var(--brand);">Rp 0</div>
              <div id="kasSalesNonCashNote" class="kpi-note">Transfer/QRIS: Rp 0</div>
            </div>
            <div class="kpi-card danger">
              <div class="meta-label">Total Uang Keluar</div>
              <div id="kasTotalOutDisplay" class="kpi-val" style="color:var(--danger);">Rp 0</div>
              <div id="kasOutSplitNote" class="kpi-note">Biaya: Rp 0 | Lain: Rp 0</div>
            </div>
            <div class="kpi-card brand">
              <div class="meta-label">Est. Uang di Laci</div>
              <div id="kasDrawerDisplay" class="kpi-val" style="color:var(--brand-dark);">Rp 0</div>
              <div class="kpi-note">Awal + Tunai − Keluar</div>
            </div>
          </div>

          <!-- Perkiraan Laba Harian Langsung di Tab Kas Keluar -->
          <div id="kasProfitBanner" style="margin-top:12px;padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,#064e3b 0%,#15803d 100%);color:#fff;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <div>
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:#bbf7d0;">Perkiraan Laba Harian (Penjualan − Modal − Pengeluaran Kas Harian)</div>
                <div id="kasEstProfitMain" style="font-size:26px;font-weight:800;line-height:1.15;margin-top:2px;">Rp 0</div>
              </div>
              <div id="kasEstProfitEq" style="font-size:12.5px;font-weight:700;color:#ecfdf5;background:rgba(255,255,255,0.14);padding:8px 12px;border-radius:10px;">
                Penjualan Rp 0 − Modal Rp 0 − Kas Keluar Rp 0
              </div>
            </div>
            <div id="kasEstProfitNote" style="font-size:11.5px;color:#fde68a;font-weight:600;margin-top:6px;" class="hidden"></div>
          </div>
        </div>

        <div class="grid-split">
          <!-- Kiri: Form Catat Uang Keluar (Saldo Awal ada di Pengaturan) -->
          <div class="stack">
            <div class="card card-accent">
              <div class="card-header">
                <div>
                  <h3 class="card-title" style="color:var(--danger);">💸 Catat Uang Keluar Kas Harian</h3>
                  <p class="card-sub">Pilih kategori biaya operasional atau pengeluaran kas lainnya</p>
                </div>
              </div>

              <div class="field">
                <label class="field-label">Kategori Pengeluaran</label>
                <div id="kasirStockPermBanner" class="hidden" style="margin-bottom:10px;"></div>
                <div id="expenseCategoryGrid" class="cat-grid"></div>
                <div id="expenseImpactHint" class="helper-text" style="margin-top:6px;font-weight:700;color:var(--brand-dark);"></div>
              </div>

              <div class="field">
                <label class="field-label" for="cashOutAmountInput">Nominal Uang Keluar (Rp)</label>
                <input type="number" id="cashOutAmountInput" class="input input-lg" step="500" placeholder="0" />
                <div class="grid-4" style="margin-top:8px;">
                  <button type="button" onclick="setCashOutPreset(10000)" class="btn btn-soft btn-xs">10rb</button>
                  <button type="button" onclick="setCashOutPreset(20000)" class="btn btn-soft btn-xs">20rb</button>
                  <button type="button" onclick="setCashOutPreset(50000)" class="btn btn-soft btn-xs">50rb</button>
                  <button type="button" onclick="setCashOutPreset(100000)" class="btn btn-soft btn-xs">100rb</button>
                </div>
              </div>

              <div class="field">
                <label class="field-label" for="cashOutNoteInput">Keterangan Pengeluaran</label>
                <input type="text" id="cashOutNoteInput" class="input" placeholder="Misal: Plastik 1kg & 5kg, bensin, kuli bongkar" />
              </div>

              <button onclick="saveCashOut()" class="btn btn-brand btn-block">💾 Simpan Uang Keluar</button>
            </div>
          </div>

          <!-- Kanan: Daftar Uang Keluar Tanggal Terpilih -->
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">📋 Daftar Uang Keluar</h3>
                <p id="kasListSub" class="card-sub">Pengeluaran kas pada tanggal dipilih</p>
              </div>
              <span id="kasListCount" class="badge badge-danger">0 item</span>
            </div>
            <div id="kasOutListContainer" class="list-stack"></div>
          </div>
        </div>
      </div>
    </section>

    <!-- ============================================================ -->
    <!-- TAB 3: BELI SUPPLIER & STOK BERAS                            -->
    <!-- ============================================================ -->
    <section id="view-stok" class="hidden">
      <div class="grid-split">
        <!-- Kiri: Form Belanja dari Supplier (Khusus Owner) -->
        <div id="buySupplierCard" class="card card-accent">
          <div class="card-header">
            <div>
              <h2 class="card-title" style="color:var(--brand-dark);">🚚 Belanja dari Supplier</h2>
              <p class="card-sub">Konversi kg → liter otomatis & langsung hitung perkiraan modal per liter</p>
            </div>
            <span class="badge badge-brand">Auto kg → L</span>
          </div>

          <div class="inline-date-row">
            <label for="buyDateInput">📅 Tanggal Belanja</label>
            <input type="date" id="buyDateInput" onchange="onFormDateChange('buyDateInput')" />
          </div>

          <div class="field">
            <label class="field-label" for="buyRiceSelect">Pilih Jenis Beras (Dari Daftar)</label>
            <select id="buyRiceSelect" onchange="onBuyRiceChange()" class="select"></select>
          </div>

          <div class="field" style="background:var(--brand-soft);border:1.5px dashed var(--brand);border-radius:12px;padding:10px 12px;">
            <label class="field-label" for="buyNewRiceNameInput" style="color:var(--brand-darker);">
              <span>Jenis Beras Baru (Jika Nama Berubah / Belum Ada)</span>
              <span id="buyNewRiceBadge" class="badge badge-brand hidden">Baru</span>
            </label>
            <input type="text" id="buyNewRiceNameInput" oninput="onBuyNewRiceNameInput()" class="input" placeholder="Kosongkan jika pakai daftar di atas, atau ketik nama baru..." />
            <div id="buyNewRiceHint" class="helper-text" style="color:var(--brand-dark);font-weight:600;">
              Isi kolom ini bila supplier membawa nama/merek beras baru — otomatis tersimpan ke daftar stok & kasir.
            </div>
          </div>

          <div class="field">
            <label class="field-label" for="buySupplierInput">Nama Supplier / Agen (Opsional)</label>
            <input type="text" id="buySupplierInput" class="input" placeholder="Misal: Agen Beras Makmur" />
          </div>

          <div class="grid-2" style="margin-bottom:10px;">
            <div>
              <label class="field-label" for="buyBagsInput">Jumlah Karung</label>
              <input type="number" id="buyBagsInput" min="1" step="1" value="1" oninput="updateBuyCalc()" class="input input-lg" />
            </div>
            <div>
              <label class="field-label" for="buyKgPerBagInput">
                <span>Berat / Karung (kg)</span>
                <span id="buyAutoLiterBadge" class="badge badge-amber">31,25 L</span>
              </label>
              <input type="number" id="buyKgPerBagInput" min="1" step="0.5" value="25" oninput="onBuyKgChange()" class="input input-lg input-amber" />
            </div>
          </div>

          <div class="grid-4" style="margin-bottom:12px;">
            <button type="button" onclick="setBuyKgPreset(5)" class="btn btn-soft btn-xs">5 kg</button>
            <button type="button" onclick="setBuyKgPreset(10)" class="btn btn-soft btn-xs">10 kg</button>
            <button type="button" onclick="setBuyKgPreset(25)" class="btn btn-amber-soft btn-xs">25 kg</button>
            <button type="button" onclick="setBuyKgPreset(50)" class="btn btn-soft btn-xs">50 kg</button>
          </div>

          <div class="field" style="margin-bottom:12px;">
            <label class="field-label" for="buyConvInput">
              <span>Liter / Karung</span>
              <span class="badge badge-brand">1 kg = 1,25 L</span>
            </label>
            <input type="number" id="buyConvInput" min="1" step="0.25" value="31.25" readonly class="input" style="background:var(--brand-soft);border-color:var(--brand);color:var(--brand-darker);" />
          </div>

          <!-- Total Konversi Otomatis untuk Seluruh Karung yang Dibeli -->
          <div style="background:var(--accent-soft);border:1.5px solid #f59e0b;border-radius:12px;padding:10px 12px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              <div class="meta-label" style="color:#92400e;">Total Konversi Otomatis (kg → Liter)</div>
              <div id="buyTotalConvFormula" style="font-size:12px;font-weight:700;color:#78350f;">1 karung × 25 kg = 25 kg</div>
            </div>
            <div id="buyTotalConvLiters" style="font-size:20px;font-weight:800;color:#b45309;">31.25 Liter</div>
          </div>

          <div class="grid-2" style="margin-bottom:12px;">
            <div>
              <label class="field-label" for="buyPriceBagInput">Harga Beli / Karung (Rp)</label>
              <input type="number" id="buyPriceBagInput" step="500" placeholder="Contoh: 325000" oninput="onBuyPriceBagChange()" class="input" />
            </div>
            <div>
              <label class="field-label" for="buyPriceKgInput">Atau Harga Beli / kg (Rp)</label>
              <input type="number" id="buyPriceKgInput" step="100" placeholder="Contoh: 13000" oninput="onBuyPriceKgChange()" class="input" />
            </div>
          </div>

          <div class="highlight-box brand" style="margin-bottom:14px;">
            <div class="meta-label" style="color:var(--brand-dark);">Perkiraan Harga Modal per Liter (Otomatis)</div>
            <div id="calcCostPerLiter" class="big-num brand" style="font-size:30px;">Rp 0</div>
            <div id="calcCostFormula" style="font-size:12px;font-weight:700;color:var(--brand-dark);">25 kg × 1,25 = 31,25 Liter</div>
            <div id="calcCostPerKgInfo" style="font-size:12px;font-weight:700;color:var(--text-soft);">Modal per kg: Rp 0/kg</div>
            <div id="calcTotalBuy" style="font-size:12.5px;font-weight:800;color:var(--text);margin-top:2px;">Total Belanja: Rp 0</div>
          </div>

          <div style="background:var(--surface-alt);border:1px solid var(--border);border-radius:12px;padding:10px;margin-bottom:12px;">
            <label class="field-label" for="buySellBagInput" style="font-size:12.5px;">
              <span>Harga Jual Grosir / Karung (Rp)</span>
              <span id="calcProfitBag" style="color:var(--brand);">Laba: Rp 0/Krg</span>
            </label>
            <input type="number" id="buySellBagInput" step="1000" oninput="updateBuyCalc()" class="input" placeholder="Contoh: 350000" />
            <div class="helper-text" id="buySellAutoEquiv" style="color:#075985;font-weight:700;">Ekuivalen jual: Rp 0/L • Rp 0/kg (1 kg = 1,25 L)</div>
            <div class="helper-text">Harga jual eceran (Liter & Kg otomatis) diatur per kotak tipe harga di bawah.</div>
          </div>

          <div class="field" style="margin-bottom:14px;">
            <label class="field-label">
              <span>💳 Sumber Pembayaran ke Supplier</span>
              <span id="buyPaySourceBadge" class="badge badge-brand">Bukan Kas Laci</span>
            </label>
            <div class="pay-toggle" style="margin-bottom:8px;">
              <button type="button" id="buyPayOptBank" onclick="setBuyPaymentSource('owner_bank')" class="pay-opt active" style="padding:8px 6px;line-height:1.25;">🏦 Uang Owner di Bank<br/><span style="font-size:11.5px;font-weight:700;opacity:0.85;">(Bukan Uang Kas)</span></button>
              <button type="button" id="buyPayOptCash" onclick="setBuyPaymentSource('cash_drawer')" class="pay-opt" style="padding:8px 6px;line-height:1.25;">💵 Uang Kas Laci<br/><span style="font-size:11.5px;font-weight:700;opacity:0.85;">(Potong Kas Hari Ini)</span></button>
            </div>
            <div id="buyPaySourceHint" class="helper-text" style="background:var(--brand-soft);border:1px solid #bbf7d0;border-radius:10px;padding:8px 10px;color:var(--brand-darker);font-weight:700;">
              🏦 Dibayar dari rekening/uang Owner di Bank — <b>tidak mengurangi</b> Uang Kas Laci warung hari ini.
            </div>
          </div>

          <button onclick="savePurchase()" class="btn btn-blue btn-block">💾 Simpan Pembelian (Tambah Karung Utuh)</button>
        </div>

        <!-- Kanan: Buka Karung & Mix ke Kotak Eceran + Pindah Warung Icih + Daftar Kotak Eceran + Daftar Karungan -->
        <div class="stack">
          <!-- PINTASAN CEPAT TAB STOK (TAMPIL UNTUK KASIR & OWNER) -->
          <div class="grid-2" style="gap:8px;">
            <button type="button" onclick="jumpToStokSection('openBagCard')" class="btn btn-blue-soft btn-sm">✂️ Buka Karung Ecer</button>
            <button type="button" onclick="jumpToStokSection('icihWarungCard')" class="btn btn-blue-soft btn-sm">🏪 Pindah Warung Icih</button>
          </div>

          <!-- FITUR BUKA KARUNG & MIX KE KOTAK TIPE HARGA ECERAN -->
          <div id="openBagCard" class="card" style="border:2px solid #f59e0b;background:linear-gradient(180deg, #fffbeb 0%, #ffffff 28%);">
            <div class="card-header">
              <div>
                <h3 class="card-title" style="color:#92400e;">✂️ Buka Karung & Mix ke Kotak Eceran</h3>
                <p class="card-sub">Buka karung jenis beras apapun lalu tuang/mix ke kotak tipe harga per liter</p>
              </div>
              <span id="openBagTotalTypesBadge" class="badge badge-amber">0 Jenis</span>
            </div>

            <div class="inline-date-row">
              <label for="openBagDateInput">📅 Tanggal Buka Karung</label>
              <input type="date" id="openBagDateInput" onchange="onFormDateChange('openBagDateInput')" />
            </div>

            <!-- LANGKAH 1: PILIH KOTAK TIPE HARGA TUJUAN -->
            <div class="field" style="background:#fffbeb;border:1.5px solid #f59e0b;border-radius:12px;padding:10px 12px;">
              <label class="field-label" for="openBagTierSelect" style="color:#92400e;">
                <span>1. Tuang / Mix ke Kotak Harga Eceran</span>
                <span class="badge badge-amber">Tujuan</span>
              </label>
              <select id="openBagTierSelect" onchange="updateOpenBagPreview(); renderOpenBagBoard()" class="select"></select>
              <div id="openBagTierStatus" class="helper-text" style="color:#78350f;font-weight:700;">Kotak: -</div>
            </div>

            <!-- LANGKAH 2: PAPAN CEPAT SEMUA JENIS BERAS KARUNGAN -->
            <div style="margin-bottom:14px;">
              <label class="field-label" style="margin-bottom:6px;">
                <span>2. Pilih Karung yang Dibuka (Klik "Buka 1 Krg" untuk Mix Cepat)</span>
              </label>
              <input type="text" id="openBagSearchInput" oninput="renderOpenBagBoard()" class="input" style="min-height:38px;font-size:13.5px;margin-bottom:8px;" placeholder="🔍 Cari jenis beras karungan di gudang..." />
              <div id="openBagAllRiceGrid" class="list-stack" style="max-height:240px;overflow-y:auto;padding-right:2px;"></div>
            </div>

            <!-- FORM BUKA BANYAK KARUNG / DENGAN CATATAN -->
            <div style="padding-top:12px;border-top:1.5px dashed #fcd34d;">
              <div class="field">
                <label class="field-label" for="openBagRiceSelect">
                  <span>Buka Banyak Karung (Pilih Jenis Beras)</span>
                </label>
                <select id="openBagRiceSelect" onchange="updateOpenBagPreview(); renderOpenBagBoard()" class="select"></select>
              </div>

              <div class="grid-2" style="margin-bottom:10px;">
                <div>
                  <label class="field-label" for="openBagQtyInput">Jumlah Karung Dibuka</label>
                  <input type="number" id="openBagQtyInput" min="1" step="1" value="1" oninput="updateOpenBagPreview()" class="input input-lg input-amber" />
                </div>
                <div>
                  <label class="field-label">Tombol Cepat</label>
                  <div class="grid-3" style="height:46px;">
                    <button type="button" onclick="setOpenBagQty(1)" class="btn btn-blue-soft btn-sm">1 Krg</button>
                    <button type="button" onclick="setOpenBagQty(2)" class="btn btn-blue-soft btn-sm">2 Krg</button>
                    <button type="button" onclick="setOpenBagQty(3)" class="btn btn-blue-soft btn-sm">3 Krg</button>
                  </div>
                </div>
              </div>

              <!-- Live Preview Perubahan Karung Utuh -> Kotak Harga Mix -->
              <div class="grid-2" style="margin-bottom:10px;">
                <div style="background:var(--surface);border:1.5px solid var(--border-strong);border-radius:12px;padding:10px;">
                  <div class="meta-label">Stok Karung Utuh</div>
                  <div id="openBagPreviewBags" style="font-size:14.5px;font-weight:800;color:var(--danger);margin-top:3px;">0 → 0 Krg</div>
                  <div id="openBagPreviewBagsDelta" style="font-size:11px;font-weight:700;color:var(--text-muted);">-1 Karung</div>
                </div>
                <div style="background:var(--brand-soft);border:1.5px solid var(--brand);border-radius:12px;padding:10px;">
                  <div class="meta-label" style="color:var(--brand-dark);">Isi Kotak Eceran</div>
                  <div id="openBagPreviewLiters" style="font-size:14.5px;font-weight:800;color:var(--brand-dark);margin-top:3px;">0 → 0 L</div>
                  <div id="openBagPreviewLitersDelta" style="font-size:11px;font-weight:700;color:var(--brand);">+0 L • Modal Mix: Rp 0/L</div>
                </div>
              </div>

              <div class="field">
                <label class="field-label" for="openBagNoteInput">Catatan Mix (Opsional)</label>
                <input type="text" id="openBagNoteInput" class="input" placeholder="Misal: Mix 1 Setra + 1 Pandan Wangi" />
              </div>

              <button id="btnExecuteOpenBag" onclick="executeOpenBag()" class="btn btn-blue btn-block">✂️ Buka Karung & Tuang ke Kotak Harga</button>
            </div>

            <!-- RIWAYAT BUKA KARUNG TANGGAL AKTIF -->
            <div style="margin-top:14px;padding-top:12px;border-top:1.5px dashed #fcd34d;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                <span style="font-size:13px;font-weight:800;color:#92400e;">📋 Riwayat Buka Karung (<span id="openBagHistoryDateLabel">Hari Ini</span>)</span>
                <span id="openBagTodayBadge" class="badge badge-amber">0 kali</span>
              </div>
              <div id="openBagTodayList" class="list-stack"></div>
            </div>
          </div>

          <!-- ==================== FITUR PINDAH WARUNG ICIH / EMPUD (KARUNG) ==================== -->
          <div id="icihWarungCard" class="card" style="border:2px solid #0284c7;background:linear-gradient(180deg, #f0f9ff 0%, #ffffff 24%);">
            <div class="card-header">
              <div>
                <h3 class="card-title" style="color:#075985;">🏪 Pindah & Stok Warung Icih / Empud</h3>
                <p class="card-sub">Kelola stok karung utuh di 2 warung (Warung Girang & Warung Icih/Empud)</p>
              </div>
              <span id="icihHeaderBadge" class="badge badge-info">Spread Rp 5rb/Krg</span>
            </div>

            <!-- RINGKASAN SISA STOK KARUNG DI 2 WARUNG -->
            <div class="grid-2" style="margin-bottom:14px;">
              <div style="background:var(--brand-soft);border:1.5px solid #86efac;border-radius:12px;padding:10px 12px;">
                <div class="meta-label" style="color:var(--brand-dark);">🏠 Warung Girang</div>
                <div id="icihSumGirang" style="font-size:21px;font-weight:900;color:var(--brand-darker);margin-top:2px;">0 Karung</div>
                <div style="font-size:12px;font-weight:700;color:var(--brand-dark);">Stok karung utuh utama</div>
              </div>
              <div style="background:var(--info-light);border:1.5px solid #38bdf8;border-radius:12px;padding:10px 12px;">
                <div class="meta-label" style="color:#075985;">🏪 Warung Icih / Empud</div>
                <div id="icihSumIcih" style="font-size:21px;font-weight:900;color:#0369a1;margin-top:2px;">0 Karung</div>
                <div style="font-size:12px;font-weight:700;color:#0c4a6e;">Titipan belum dibayar</div>
              </div>
            </div>

            <!-- BAGIAN A: PINDAH KARUNG WARUNG GIRANG -> WARUNG ICIH/EMPUD (KASIR & OWNER) -->
            <div style="background:var(--surface);border:1.5px solid var(--border-strong);border-radius:14px;padding:12px;margin-bottom:14px;">
              <div style="font-size:15px;font-weight:800;color:#075985;margin-bottom:8px;">🚚 1. Pindah Karung ke Warung Icih / Empud</div>
              <div class="inline-date-row">
                <label for="icihTransferDateInput">📅 Tanggal Pindah</label>
                <input type="date" id="icihTransferDateInput" onchange="onFormDateChange('icihTransferDateInput')" />
              </div>

              <div class="field">
                <label class="field-label" for="icihTransferRiceSelect">Pilih Jenis Beras (Dari Warung Girang)</label>
                <select id="icihTransferRiceSelect" onchange="updateIcihTransferPreview()" class="select"></select>
              </div>

              <div class="grid-2" style="margin-bottom:10px;">
                <div>
                  <label class="field-label" for="icihTransferQtyInput">Jumlah Karung</label>
                  <input type="number" id="icihTransferQtyInput" min="1" step="1" value="1" oninput="updateIcihTransferPreview()" class="input input-lg" />
                </div>
                <div>
                  <label class="field-label">Tombol Cepat</label>
                  <div class="grid-3" style="height:48px;">
                    <button type="button" onclick="setIcihTransferQty(1)" class="btn btn-blue-soft btn-sm">1 Krg</button>
                    <button type="button" onclick="setIcihTransferQty(2)" class="btn btn-blue-soft btn-sm">2 Krg</button>
                    <button type="button" onclick="setIcihTransferQty(5)" class="btn btn-blue-soft btn-sm">5 Krg</button>
                  </div>
                </div>
              </div>

              <div class="grid-2" style="margin-bottom:10px;">
                <div style="background:var(--surface-alt);border:1px solid var(--border);border-radius:10px;padding:9px 10px;">
                  <div class="meta-label">🏠 Warung Girang</div>
                  <div id="icihTrfPreviewGirang" style="font-size:15px;font-weight:800;color:var(--text);margin-top:2px;">0 → 0 Krg</div>
                </div>
                <div style="background:var(--info-light);border:1px solid #7dd3fc;border-radius:10px;padding:9px 10px;">
                  <div class="meta-label" style="color:#075985;">🏪 Warung Icih/Empud</div>
                  <div id="icihTrfPreviewIcih" style="font-size:15px;font-weight:800;color:#0369a1;margin-top:2px;">0 → 0 Krg</div>
                </div>
              </div>
              <div id="icihTrfHint" class="helper-text" style="margin-bottom:10px;font-weight:700;color:#0c4a6e;">
                ℹ️ Pindah stok antar warung — <b>belum menambah omset penjualan</b> sampai pembayaran diterima.
              </div>

              <div class="field">
                <label class="field-label" for="icihTransferNoteInput">Catatan Pindah (Opsional)</label>
                <input type="text" id="icihTransferNoteInput" class="input" placeholder="Misal: Kirim sore ke Warung Icih" />
              </div>

              <button type="button" id="btnExecuteIcihTransfer" onclick="executeIcihTransfer()" class="btn btn-blue btn-block">🚚 Pindah Karung ke Warung Icih</button>

              <div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border-strong);">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                  <span style="font-size:13.5px;font-weight:800;color:#075985;">📋 Riwayat Pindah Karung</span>
                  <span id="icihTransferCountBadge" class="badge badge-info">0 kali</span>
                </div>
                <div id="icihTransferList" class="list-stack"></div>
              </div>
            </div>

            <!-- BAGIAN B: TERIMA PEMBAYARAN DARI WARUNG ICIH (KHUSUS OWNER — SPREAD Rp 5.000/KARUNG) -->
            <div id="icihPaymentSection" style="background:var(--brand-soft);border:1.5px solid var(--brand);border-radius:14px;padding:12px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
                <span style="font-size:15px;font-weight:800;color:var(--brand-darker);">💰 2. Terima Pembayaran Warung Icih</span>
                <span class="badge badge-brand">Masuk Omset + Spread Rp 5.000/Krg</span>
              </div>
              <p class="helper-text" style="margin-top:0;margin-bottom:10px;color:var(--brand-darker);font-weight:600;">
                Mengurangi stok di <b>Warung Icih/Empud</b> dan mencatatnya sebagai <b>Omset Penjualan Duta Beras Srikandi</b> dengan spread <b>Rp 5.000 / karung</b>.
              </p>

              <div class="inline-date-row">
                <label for="icihPayDateInput">📅 Tanggal Pembayaran</label>
                <input type="date" id="icihPayDateInput" onchange="onFormDateChange('icihPayDateInput')" />
              </div>

              <div class="field">
                <label class="field-label" for="icihPayRiceSelect">Pilih Jenis Beras (Stok di Warung Icih)</label>
                <select id="icihPayRiceSelect" onchange="updateIcihPaymentPreview()" class="select"></select>
              </div>

              <div class="grid-2" style="margin-bottom:10px;">
                <div>
                  <label class="field-label" for="icihPayQtyInput">Jumlah Karung Dibayar</label>
                  <input type="number" id="icihPayQtyInput" min="1" step="1" value="1" oninput="updateIcihPaymentPreview()" class="input input-lg input-amber" />
                </div>
                <div>
                  <label class="field-label">Tombol Cepat</label>
                  <div class="grid-3" style="height:48px;">
                    <button type="button" onclick="setIcihPayQty(1)" class="btn btn-amber-soft btn-sm">1 Krg</button>
                    <button type="button" onclick="setIcihPayQty(2)" class="btn btn-amber-soft btn-sm">2 Krg</button>
                    <button type="button" onclick="setIcihPayQty(5)" class="btn btn-amber-soft btn-sm">5 Krg</button>
                  </div>
                </div>
              </div>

              <div class="field">
                <label class="field-label">Metode Terima Pembayaran</label>
                <div class="pay-toggle">
                  <button type="button" id="icihPayMethodTunai" onclick="setIcihPayMethod('tunai')" class="pay-opt active">💵 Tunai (Kas Laci)</button>
                  <button type="button" id="icihPayMethodTransfer" onclick="setIcihPayMethod('transfer')" class="pay-opt">🏦 Transfer (Bank)</button>
                </div>
              </div>

              <div class="highlight-box" style="margin-bottom:10px;background:var(--surface);border-color:var(--brand);flex-direction:column;align-items:stretch;gap:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <div>
                    <div class="meta-label">Omset Penjualan (+)</div>
                    <div id="icihPayPreviewOmzet" class="big-num brand" style="font-size:22px;">Rp 0</div>
                  </div>
                  <div style="text-align:right;">
                    <div class="meta-label" style="color:#92400e;">Spread / Laba (+)</div>
                    <div id="icihPayPreviewSpread" class="big-num amber" style="font-size:21px;">Rp 0</div>
                  </div>
                </div>
                <div id="icihPayPreviewFormula" style="font-size:12.5px;font-weight:700;color:var(--text-soft);border-top:1px dashed var(--border);padding-top:6px;">
                  Pilih jenis beras di Warung Icih/Empud
                </div>
              </div>

              <div class="field">
                <label class="field-label" for="icihPayNoteInput">Catatan Pembayaran (Opsional)</label>
                <input type="text" id="icihPayNoteInput" class="input" placeholder="Misal: Setoran lunas Warung Icih" />
              </div>

              <button type="button" id="btnExecuteIcihPayment" onclick="executeIcihPayment()" class="btn btn-brand btn-block">💰 Terima Pembayaran & Tambah Omset</button>

              <div style="margin-top:12px;padding-top:10px;border-top:1px dashed #86efac;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                  <span style="font-size:13.5px;font-weight:800;color:var(--brand-darker);">📋 Riwayat Pembayaran Warung Icih</span>
                  <span id="icihPaymentCountBadge" class="badge badge-brand">0 kali</span>
                </div>
                <div id="icihPaymentList" class="list-stack"></div>
              </div>
            </div>
          </div>

          <!-- RINGKASAN 3 KARTU NILAI STOK HARGA BELI + KOTAK TIPE HARGA ECERAN -->
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">🏷️ Kotak Beras Eceran (Otomatis /L & /Kg)</h3>
                <p id="retailTierValSub" class="card-sub">Stok beras eceran siap jual — kalibrasi otomatis 1 kg = 1,25 Liter</p>
              </div>
            </div>

            <div id="stokKpiValuation" class="kpi-grid kpi-grid-3" style="margin-bottom:14px;">
              <div class="kpi-card">
                <div class="meta-label">Stok Fisik Karungan</div>
                <div id="stokSumBags" class="kpi-val" style="color:var(--brand-dark);font-size:19px;">0 Karung</div>
                <div id="stokSumBagsVal" class="kpi-note" style="font-weight:800;color:var(--text);">Nilai: Rp 0</div>
              </div>
              <div class="kpi-card amber">
                <div class="meta-label" style="color:#92400e;">Stok Fisik Eceran</div>
                <div id="stokSumLiters" class="kpi-val" style="color:#b45309;font-size:19px;">0 Liter</div>
                <div id="stokSumRetailVal" class="kpi-note" style="font-weight:800;color:#78350f;">Nilai: Rp 0</div>
              </div>
              <div id="stokSumTotalCard" class="kpi-card brand">
                <div class="meta-label" style="color:var(--brand-dark);">Total Perkiraan Nilai Stok</div>
                <div id="stokSumTotalVal" class="kpi-val" style="color:var(--brand);font-size:20px;">Rp 0</div>
                <div class="kpi-note">Karungan (Beli) + Eceran (Jual)</div>
              </div>
            </div>

            <div id="retailTierListContainer" class="list-stack"></div>
          </div>

          <!-- DAFTAR STOK KARUNGAN PER JENIS BERAS -->
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">📦 Stok Karungan Utuh (Per Jenis Beras)</h3>
                <p id="stockValuationSub" class="card-sub">Stok 2 warung (Warung Girang & Warung Icih/Empud)</p>
              </div>
            </div>

            <div id="riceListContainer" class="list-stack"></div>
          </div>
        </div>
      </div>
    </section>

    <!-- ============================================================ -->
    <!-- TAB 4: REKAPITULASI HARIAN & PERKIRAAN LABA                  -->
    <!-- ============================================================ -->
    <section id="view-laporan" class="hidden">
      <div class="stack">

        <!-- Bar Kontrol Periode & Tanggal -->
        <div class="card no-print">
          <div class="period-bar">
            <div class="seg-group" style="flex-wrap:wrap;">
              <button id="repModeDaily" onclick="setReportMode('daily')" class="seg-btn active">Per Hari</button>
              <button id="repModeRange" onclick="setReportMode('range')" class="seg-btn">Rentang</button>
              <button id="repMode7d" onclick="setReportMode('7days')" class="seg-btn">7 Hari</button>
              <button id="repModeMonth" onclick="setReportMode('month')" class="seg-btn">Bulan Ini</button>
              <button id="repModeAll" onclick="setReportMode('all')" class="seg-btn">Semua</button>
            </div>

            <div id="dailyDateNavWrap" class="date-nav" style="width:100%;justify-content:space-between;">
              <button onclick="shiftReportDate(-1)" class="btn btn-soft btn-xs">◀ Kemarin</button>
              <input type="date" id="reportDateInput" onchange="onReportDateChange()" style="flex:1;" />
              <button onclick="shiftReportDate(1)" class="btn btn-soft btn-xs">Besok ▶</button>
              <button onclick="setReportToday()" class="btn btn-brand-soft btn-xs">Hari Ini</button>
            </div>

            <div id="rangeDateNavWrap" class="grid-2 hidden" style="width:100%;">
              <div>
                <label class="field-label" for="reportStartDate" style="font-size:11px;margin-bottom:3px;">Dari Tanggal</label>
                <input type="date" id="reportStartDate" onchange="onReportRangeChange()" class="input" style="min-height:38px;font-size:13px;padding:6px 8px;" />
              </div>
              <div>
                <label class="field-label" for="reportEndDate" style="font-size:11px;margin-bottom:3px;">Sampai Tanggal</label>
                <input type="date" id="reportEndDate" onchange="onReportRangeChange()" class="input" style="min-height:38px;font-size:13px;padding:6px 8px;" />
              </div>
            </div>
          </div>
        </div>

        <!-- HERO CARD: PERKIRAAN LABA HARIAN & RUMUS TRANSPARAN -->
        <div id="profitHeroCard" class="profit-hero">
          <div class="profit-hero-top">
            <div>
              <div id="repPeriodLabel" style="font-size:12px;font-weight:700;color:#bbf7d0;text-transform:uppercase;letter-spacing:0.04em;">
                Rekap Harian — Hari Ini
              </div>
              <div id="repProfitTitle" style="font-size:14px;font-weight:800;margin-top:2px;">PERKIRAAN LABA HARIAN</div>
              <div id="repEstNetProfit" class="profit-hero-amount">Rp 0</div>
              <div id="repProfitMarginText" style="font-size:12.5px;color:#d1fae5;font-weight:700;">
                Penjualan Rp 0 − Modal Rp 0 − Pengeluaran Kas Harian Rp 0 = Rp 0 • Margin 0%
              </div>
              <div id="repProfitExtraNote" class="hidden" style="font-size:11.5px;color:#fde68a;font-weight:600;margin-top:4px;"></div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;" class="no-print">
              <button onclick="shareDailyRecapWA()" class="btn btn-sm" style="background:rgba(255,255,255,0.18);color:#fff;border:1px solid rgba(255,255,255,0.3);">📲 Kirim WA</button>
              <button onclick="window.print()" class="btn btn-sm" style="background:rgba(255,255,255,0.18);color:#fff;border:1px solid rgba(255,255,255,0.3);">🖨️ Cetak</button>
            </div>
          </div>

          <div class="profit-formula">
            <div class="formula-step">
              <div class="formula-step-label">1. Penjualan</div>
              <div id="repOmzet" class="formula-step-val">Rp 0</div>
            </div>
            <div class="formula-step">
              <div class="formula-step-label">2. − Modal Beras</div>
              <div id="repModal" class="formula-step-val">Rp 0</div>
            </div>
            <div class="formula-step">
              <div class="formula-step-label">3. − Pengeluaran Kas Harian</div>
              <div id="repOpExpense" class="formula-step-val" style="color:#fecaca;">Rp 0</div>
            </div>
            <div class="formula-step" style="background:rgba(255,255,255,0.22);border:1px solid rgba(255,255,255,0.3);">
              <div class="formula-step-label" style="color:#fef08a;">4. = Perkiraan Laba</div>
              <div id="repGrossProfit" class="formula-step-val" style="color:#fef08a;">Rp 0</div>
            </div>
          </div>
        </div>

        <!-- KPI AKTIVITAS TRANSAKSI & KAS LACI -->
        <div class="kpi-grid kpi-grid-4">
          <div class="kpi-card">
            <div class="meta-label">Aktivitas Penjualan</div>
            <div id="repTxCount" class="kpi-val">0 Trx</div>
            <div id="repPaymentSplit" class="kpi-note">Tunai Rp 0 | Non-Tunai Rp 0</div>
          </div>
          <div class="kpi-card">
            <div class="meta-label">Volume Terjual</div>
            <div id="repVolumeSplit" class="kpi-val" style="font-size:16px;">0 L & 0 Krg</div>
            <div id="repVolumeOmzet" class="kpi-note">Ecer Rp 0 | Karung Rp 0</div>
          </div>
          <div class="kpi-card danger">
            <div class="meta-label">Total Uang Keluar Kas</div>
            <div id="repAllCashOut" class="kpi-val" style="color:var(--danger);">Rp 0</div>
            <div id="repCashOutDetail" class="kpi-note">Biaya: Rp 0 | Stok/Setor: Rp 0</div>
          </div>
          <div class="kpi-card amber">
            <div class="meta-label">Est. Uang Laci / Arus Kas</div>
            <div id="repDrawerCash" class="kpi-val" style="color:#92400e;">Rp 0</div>
            <div id="repDrawerNote" class="kpi-note">Awal Rp 0 + Tunai − Keluar</div>
          </div>
        </div>

        <!-- POSISI STOK BERAS HARIAN (KARUNGAN & ECERAN + PERKIRAAN NILAI HARGA BELI) -->
        <div class="card card-accent">
          <div class="card-header">
            <div>
              <h3 class="card-title" style="color:var(--brand-dark);">📦 Posisi Stok Beras & Perkiraan Nilai Stok Harian</h3>
              <p id="repStockSubtitle" class="card-sub">Berdasarkan harga beli (modal karungan & modal eceran per liter)</p>
            </div>
            <span id="repStockDateBadge" class="badge badge-brand">Hari Ini</span>
          </div>

          <div class="kpi-grid kpi-grid-3" style="margin-bottom:14px;">
            <div class="kpi-card">
              <div class="meta-label">Stok Bentuk Karungan</div>
              <div id="repStockBagsQty" class="kpi-val" style="color:var(--brand-dark);">0 Karung</div>
              <div id="repStockBagsVal" class="kpi-note" style="font-weight:800;color:var(--text);">Perkiraan Nilai: Rp 0</div>
            </div>
            <div class="kpi-card amber">
              <div class="meta-label" style="color:#92400e;">Stok Bentuk Eceran (Kotak)</div>
              <div id="repStockLitersQty" class="kpi-val" style="color:#b45309;">0 Liter</div>
              <div id="repStockLitersVal" class="kpi-note" style="font-weight:800;color:#78350f;">Perkiraan Nilai: Rp 0</div>
            </div>
            <div class="kpi-card brand">
              <div class="meta-label" style="color:var(--brand-dark);">Total Perkiraan Nilai Stok</div>
              <div id="repStockTotalVal" class="kpi-val" style="color:var(--brand);font-size:21px;">Rp 0</div>
              <div class="kpi-note">Karungan (Beli) + Eceran (Jual)</div>
            </div>
          </div>

          <div style="font-size:12px;font-weight:800;color:var(--brand-dark);margin-bottom:6px;">1. Stok Karungan Utuh (Harga Beli)</div>
          <div class="table-wrap" style="margin-bottom:14px;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Jenis Beras</th>
                  <th class="num-right">Karung</th>
                  <th class="num-right">Beli/Krg</th>
                  <th class="num-right">Nilai Beli</th>
                </tr>
              </thead>
              <tbody id="dailyStockBagsBody"></tbody>
              <tfoot id="dailyStockBagsFoot"></tfoot>
            </table>
          </div>

          <div style="font-size:12px;font-weight:800;color:#92400e;margin-bottom:6px;">2. Stok Kotak Eceran (Berdasarkan Harga Jual)</div>
          <div class="table-wrap">
            <table class="data-table compact-mobile">
              <thead>
                <tr>
                  <th>Tipe Eceran</th>
                  <th class="num-right">Stok</th>
                  <th class="num-right">Harga /L & /Kg</th>
                  <th class="num-right">Nilai</th>
                </tr>
              </thead>
              <tbody id="dailyStockRetailBody"></tbody>
              <tfoot id="dailyStockRetailFoot"></tfoot>
            </table>
          </div>
        </div>

        <!-- GRAFIK TREN 7 HARI + REKAP PER JENIS BERAS -->
        <div class="grid-split">
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">📈 Tren 7 Hari Terakhir</h3>
                <p class="card-sub">Perbandingan Omzet, Biaya Kas Keluar, dan Perkiraan Laba Bersih</p>
              </div>
            </div>
            <div class="chart-legend">
              <span><i class="legend-dot" style="background:#15803d;"></i>Omzet</span>
              <span><i class="legend-dot" style="background:#dc2626;"></i>Biaya Kas Keluar</span>
              <span><i class="legend-dot" style="background:#d97706;"></i>Perkiraan Laba</span>
            </div>
            <div id="weeklyChartBox" class="chart-box"></div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">🌾 Rekap Penjualan Per Jenis Beras</h3>
                <p class="card-sub">Volume terjual & kontribusi laba per jenis beras</p>
              </div>
            </div>
            <div id="riceBreakdownContainer"></div>
          </div>
        </div>

        <!-- TABEL REKAPITULASI HARIAN (SEMUA HARI AKTIF) -->
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">📅 Rekapitulasi Aktivitas Harian (Per Tanggal)</h3>
              <p class="card-sub">Klik baris tanggal manapun untuk melihat rincian lengkap hari tersebut</p>
            </div>
            <div class="no-print" style="display:flex;gap:6px;flex-wrap:wrap;">
              <button onclick="exportDailyRecapCSV()" class="btn btn-brand-soft btn-xs">⬇️ Export CSV</button>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th class="num-right">Trx</th>
                  <th class="num-right">Penjualan</th>
                  <th class="num-right">Modal</th>
                  <th class="num-right">Pengeluaran Kas</th>
                  <th class="num-right">Perkiraan Laba Harian</th>
                  <th class="num-right">Stok & Nilai Stok</th>
                </tr>
              </thead>
              <tbody id="dailyRecapTableBody"></tbody>
            </table>
          </div>
        </div>

        <!-- RIWAYAT DETAIL AKTIVITAS -->
        <div class="card">
          <div class="card-header">
            <div class="seg-group" style="flex-wrap:wrap;">
              <button id="subTabSales" onclick="setHistorySubTab('sales')" class="seg-btn active">Penjualan</button>
              <button id="subTabCashOuts" onclick="setHistorySubTab('cashouts')" class="seg-btn">Kas Keluar</button>
              <button id="subTabBagOpens" onclick="setHistorySubTab('bagopens')" class="seg-btn">Buka Karung</button>
              <button id="subTabPurchases" onclick="setHistorySubTab('purchases')" class="seg-btn">Beli Supplier</button>
            </div>
            <span id="historyCountBadge" class="badge badge-slate">0 data</span>
          </div>
          <div id="historyListContainer" class="list-stack"></div>
        </div>

      </div>
    </section>

  </main>

  <!-- ==================== MOBILE BOTTOM NAV ==================== -->
  <nav class="bottom-nav">
    <div class="bottom-nav-inner">
      <button onclick="switchTab('kasir')" id="bnav-kasir" class="bnav-btn active">
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/></svg>
        <span>Kasir</span>
      </button>
      <button onclick="switchTab('kas')" id="bnav-kas" class="bnav-btn">
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z"/></svg>
        <span>Kas Keluar</span>
      </button>
      <button onclick="switchTab('stok')" id="bnav-stok" class="bnav-btn">
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/></svg>
        <span id="bnavStokLabel">Beli & Stok</span>
      </button>
      <button onclick="switchTab('laporan')" id="bnav-laporan" class="bnav-btn">
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
        <span>Rekap & Laba</span>
      </button>
    </div>
  </nav>
  </div> <!-- end #appShell -->

  <!-- ==================== MODAL TAMBAH / EDIT JENIS BERAS ==================== -->
  <div id="riceModal" class="modal-backdrop hidden" style="z-index:66;">
    <div class="modal-panel">
      <div class="card-header">
        <h3 id="riceModalTitle" class="card-title" style="color:var(--brand-dark);">Tambah Jenis Beras</h3>
        <button onclick="closeRiceModal()" class="btn btn-soft btn-xs">&times;</button>
      </div>
      <input type="hidden" id="editRiceId" />
      <div class="field">
        <label class="field-label" for="mRiceName">Nama Jenis Beras</label>
        <input type="text" id="mRiceName" class="input" placeholder="Contoh: Pandan Wangi" />
      </div>
      <div class="grid-2" style="margin-bottom:8px;">
        <div>
          <label class="field-label" for="mRiceKg">Berat / Karung (kg)</label>
          <input type="number" id="mRiceKg" step="0.5" value="25" oninput="onModalKgOrRatioChange()" class="input input-amber" />
        </div>
        <div>
          <label class="field-label" for="mRiceRatio">Kalibrasi (1 kg = 1,25 L)</label>
          <input type="number" id="mRiceRatio" step="0.01" value="1.25" readonly class="input" style="background:var(--surface-alt);color:var(--brand-darker);" />
        </div>
      </div>
      <div class="grid-4" style="margin-bottom:10px;">
        <button type="button" onclick="setModalKgPreset(5)" class="btn btn-soft btn-xs">5 kg</button>
        <button type="button" onclick="setModalKgPreset(10)" class="btn btn-soft btn-xs">10 kg</button>
        <button type="button" onclick="setModalKgPreset(25)" class="btn btn-amber-soft btn-xs">25 kg</button>
        <button type="button" onclick="setModalKgPreset(50)" class="btn btn-soft btn-xs">50 kg</button>
      </div>
      <div class="grid-2" style="margin-bottom:12px;">
        <div>
          <label class="field-label" for="mRiceConv">
            <span>Konversi (Liter)</span>
            <span class="badge badge-brand">1 kg = 1,25 L</span>
          </label>
          <input type="number" id="mRiceConv" step="0.25" value="31.25" readonly class="input" style="background:var(--brand-soft);border-color:var(--brand);" />
        </div>
        <div>
          <label class="field-label" for="mRiceCostBag">Harga Beli / Karung (Rp)</label>
          <input type="number" id="mRiceCostBag" step="500" placeholder="325000" oninput="updateRiceModalPreview()" class="input" />
        </div>
      </div>

      <!-- Preview Otomatis Modal per Liter di dalam Modal -->
      <div class="highlight-box brand" style="margin-bottom:12px;padding:10px 12px;">
        <div class="meta-label" style="color:var(--brand-dark);">Perkiraan Harga Beli (Modal) per Liter</div>
        <div id="mCalcCostPerLiter" class="big-num brand" style="font-size:24px;">Rp 0</div>
        <div id="mCalcFormula" style="font-size:11.5px;font-weight:700;color:var(--brand-dark);">25 kg × 1,25 = 31,25 Liter</div>
      </div>

      <div class="field" style="margin-bottom:10px;">
        <label class="field-label" for="mRiceSellBag">
          <span>Harga Jual / Karung (Rp)</span>
          <span id="mProfitBag" style="font-size:12px;color:var(--brand);"></span>
        </label>
        <input type="number" id="mRiceSellBag" step="1000" placeholder="350000" oninput="updateRiceModalPreview()" class="input" />
        <div id="mSellAutoEquiv" class="helper-text" style="color:#075985;font-weight:700;">Ekuivalen jual: Rp 0/L • Rp 0/kg</div>
      </div>
      <div class="grid-2" style="margin-bottom:10px;">
        <div>
          <label class="field-label" for="mRiceStockBags">🏠 Jumlah Karung Girang</label>
          <input type="number" id="mRiceStockBags" step="1" min="0" value="0" oninput="updateRiceModalPreview()" class="input" />
        </div>
        <div>
          <label class="field-label" for="mRiceStockBagsIcih">🏪 Jumlah Karung Icih</label>
          <input type="number" id="mRiceStockBagsIcih" step="1" min="0" value="0" oninput="updateRiceModalPreview()" class="input" />
        </div>
      </div>
      <div id="mRiceStockSummary" style="background:var(--accent-soft);border:1.5px solid #f59e0b;border-radius:10px;padding:8px 11px;margin-bottom:14px;font-size:12.5px;font-weight:800;color:#92400e;">
        Total Stok: 0 Karung • Nilai Beli: Rp 0
      </div>
      <div class="grid-2">
        <button type="button" onclick="closeRiceModal()" class="btn btn-soft">Batal</button>
        <button type="button" id="btnSaveRiceModal" onclick="saveRiceType()" class="btn btn-brand">💾 Simpan Perubahan</button>
      </div>
      <button type="button" id="btnDeleteRiceInModal" onclick="deleteRiceFromModal()" class="btn btn-danger-soft btn-sm btn-block hidden" style="margin-top:10px;">🗑️ Hapus Jenis Beras Ini</button>
    </div>
  </div>

  <!-- ==================== MODAL KELOLA DAFTAR JENIS BERAS (EDIT / HAPUS) ==================== -->
  <div id="manageRiceModal" class="modal-backdrop hidden" style="z-index:63;">
    <div class="modal-panel" style="max-width:480px;">
      <div class="card-header">
        <div>
          <h3 class="card-title" style="color:var(--brand-dark);">📋 Kelola Jenis Beras</h3>
          <p class="card-sub">Tambah, edit nama/harga, atau hapus jenis beras</p>
        </div>
        <button type="button" onclick="closeManageRiceModal()" class="btn btn-soft btn-xs">&times;</button>
      </div>
      <div id="manageRiceListContainer" class="list-stack" style="max-height:55vh;overflow-y:auto;margin-bottom:14px;"></div>
      <div class="grid-2">
        <button type="button" onclick="closeManageRiceModal()" class="btn btn-soft">Tutup</button>
        <button type="button" onclick="openRiceModal()" class="btn btn-blue">+ Tambah Jenis Baru</button>
      </div>
    </div>
  </div>

  <!-- ==================== MODAL KELOLA TIPE HARGA ECERAN (EDIT / HAPUS) ==================== -->
  <div id="manageTierModal" class="modal-backdrop hidden" style="z-index:63;">
    <div class="modal-panel" style="max-width:480px;">
      <div class="card-header">
        <div>
          <h3 class="card-title" style="color:#92400e;">🏷️ Kelola Tipe Harga Eceran</h3>
          <p class="card-sub">Tambah, edit harga/modal mix, atau hapus kotak eceran</p>
        </div>
        <button type="button" onclick="closeManageTierModal()" class="btn btn-soft btn-xs">&times;</button>
      </div>
      <div id="manageTierListContainer" class="list-stack" style="max-height:55vh;overflow-y:auto;margin-bottom:14px;"></div>
      <div class="grid-2">
        <button type="button" onclick="closeManageTierModal()" class="btn btn-soft">Tutup</button>
        <button type="button" onclick="openTierModal()" class="btn btn-blue">+ Tambah Tipe Harga</button>
      </div>
    </div>
  </div>

  <!-- ==================== MODAL TAMBAH / EDIT TIPE HARGA ECERAN ==================== -->
  <div id="tierModal" class="modal-backdrop hidden" style="z-index:66;">
    <div class="modal-panel">
      <div class="card-header">
        <h3 id="tierModalTitle" class="card-title" style="color:#92400e;">Tambah Tipe Harga Eceran</h3>
        <button onclick="closeTierModal()" class="btn btn-soft btn-xs">&times;</button>
      </div>
      <input type="hidden" id="editTierId" />
      <div class="field">
        <label class="field-label" for="mTierName">Nama / Label Kotak Eceran</label>
        <input type="text" id="mTierName" class="input" placeholder="Misal: Eceran Super (Rp 13.500)" />
      </div>
      <div class="grid-2" style="margin-bottom:10px;">
        <div>
          <label class="field-label" for="mTierPrice">Harga Jual / Liter (Rp)</label>
          <input type="number" id="mTierPrice" step="100" placeholder="13500" oninput="onTierPriceLiterInput()" class="input input-amber" />
        </div>
        <div>
          <label class="field-label" for="mTierPriceKg">Harga Jual / Kg (Auto ×1,25)</label>
          <input type="number" id="mTierPriceKg" step="100" placeholder="16875" oninput="onTierPriceKgInput()" class="input" style="background:#f0f9ff;border-color:#0284c7;color:#075985;" />
        </div>
      </div>
      <div class="field" style="margin-bottom:12px;">
        <label class="field-label" for="mTierCost">Modal Mix / Liter (Rp)</label>
        <input type="number" id="mTierCost" step="100" placeholder="11000" oninput="updateTierModalPreview()" class="input" />
      </div>
      <div class="highlight-box" style="margin-bottom:12px;">
        <div>
          <div class="meta-label">Estimasi Laba / L & / Kg</div>
          <div id="mTierProfitPreview" class="big-num brand" style="font-size:18px;">Rp 0/L</div>
          <div id="mTierProfitKgPreview" style="font-size:12px;font-weight:800;color:#0369a1;margin-top:2px;">Rp 0/kg</div>
        </div>
        <div style="text-align:right;">
          <div class="meta-label">Nilai Stok (Harga Jual)</div>
          <div id="mTierStockValPreview" class="big-num amber" style="font-size:17px;">Rp 0</div>
          <div id="mTierStockKgPreview" style="font-size:11.5px;font-weight:700;color:var(--text-muted);margin-top:2px;">≈ 0 kg</div>
        </div>
      </div>
      <div class="field">
        <label class="field-label" for="mTierStockLiters">Stok Kotak Saat Ini (Liter)</label>
        <input type="number" id="mTierStockLiters" step="0.25" value="0" oninput="updateTierModalPreview()" class="input" />
      </div>
      <div class="field" style="margin-bottom:16px;">
        <label class="field-label" for="mTierMixNotes">Catatan Campuran / Mix (Opsional)</label>
        <input type="text" id="mTierMixNotes" class="input" placeholder="Misal: Mix Setra Ramos + Pandan Wangi" />
      </div>
      <div class="grid-2">
        <button onclick="closeTierModal()" class="btn btn-soft">Batal</button>
        <button onclick="saveRetailTier()" class="btn btn-brand">💾 Simpan Tipe Harga</button>
      </div>
    </div>
  </div>

  <!-- ==================== MODAL EDIT CATATAN UANG KELUAR ==================== -->
  <div id="cashOutModal" class="modal-backdrop hidden">
    <div class="modal-panel">
      <div class="card-header">
        <h3 class="card-title" style="color:var(--danger);">✏️ Edit Catatan Uang Keluar</h3>
        <button type="button" onclick="closeCashOutModal()" class="btn btn-soft btn-xs">&times;</button>
      </div>
      <input type="hidden" id="editCashOutId" />

      <div class="field">
        <label class="field-label" for="mCashOutDate">📅 Tanggal Pengeluaran</label>
        <input type="date" id="mCashOutDate" class="input" />
      </div>

      <div class="field">
        <label class="field-label">Kategori Pengeluaran</label>
        <div id="mCashOutCategoryGrid" class="cat-grid"></div>
        <div id="mCashOutImpactHint" class="helper-text" style="margin-top:6px;font-weight:700;"></div>
      </div>

      <div class="field">
        <label class="field-label" for="mCashOutAmount">Nominal Uang Keluar (Rp)</label>
        <input type="number" id="mCashOutAmount" class="input input-lg" step="500" placeholder="0" />
        <div class="grid-4" style="margin-top:8px;">
          <button type="button" onclick="setEditCashOutPreset(10000)" class="btn btn-soft btn-xs">10rb</button>
          <button type="button" onclick="setEditCashOutPreset(20000)" class="btn btn-soft btn-xs">20rb</button>
          <button type="button" onclick="setEditCashOutPreset(50000)" class="btn btn-soft btn-xs">50rb</button>
          <button type="button" onclick="setEditCashOutPreset(100000)" class="btn btn-soft btn-xs">100rb</button>
        </div>
      </div>

      <div class="field" style="margin-bottom:16px;">
        <label class="field-label" for="mCashOutNote">Keterangan Pengeluaran</label>
        <input type="text" id="mCashOutNote" class="input" placeholder="Misal: Plastik 1kg & 5kg, bensin, kuli bongkar" />
      </div>

      <div class="grid-2">
        <button type="button" onclick="closeCashOutModal()" class="btn btn-soft">Batal</button>
        <button type="button" onclick="saveCashOutEdit()" class="btn btn-brand">💾 Simpan Perubahan</button>
      </div>
    </div>
  </div>

  <!-- ==================== MODAL EDIT RIWAYAT BUKA KARUNG ==================== -->
  <div id="openBagEditModal" class="modal-backdrop hidden">
    <div class="modal-panel" style="max-width:460px;">
      <div class="card-header">
        <h3 class="card-title" style="color:#92400e;">✏️ Edit Riwayat Buka Karung</h3>
        <button type="button" onclick="closeOpenBagEditModal()" class="btn btn-soft btn-xs">&times;</button>
      </div>
      <input type="hidden" id="editOpenBagId" />

      <div class="field">
        <label class="field-label" for="mOpenBagDate">📅 Tanggal Buka Karung</label>
        <input type="date" id="mOpenBagDate" class="input" />
      </div>

      <div class="field">
        <label class="field-label" for="mOpenBagTier">🏷️ Kotak Harga Eceran Tujuan</label>
        <select id="mOpenBagTier" onchange="updateEditOpenBagPreview()" class="select"></select>
      </div>

      <div class="field">
        <label class="field-label" for="mOpenBagRice">📦 Jenis Beras Karungan</label>
        <select id="mOpenBagRice" onchange="updateEditOpenBagPreview()" class="select"></select>
      </div>

      <div class="grid-2" style="margin-bottom:10px;">
        <div>
          <label class="field-label" for="mOpenBagQty">Jumlah Karung</label>
          <input type="number" id="mOpenBagQty" min="1" step="1" value="1" oninput="updateEditOpenBagPreview()" class="input input-lg input-amber" />
        </div>
        <div>
          <label class="field-label">Tombol Cepat</label>
          <div class="grid-3" style="height:48px;">
            <button type="button" onclick="setEditOpenBagQty(1)" class="btn btn-blue-soft btn-sm">1 Krg</button>
            <button type="button" onclick="setEditOpenBagQty(2)" class="btn btn-blue-soft btn-sm">2 Krg</button>
            <button type="button" onclick="setEditOpenBagQty(3)" class="btn btn-blue-soft btn-sm">3 Krg</button>
          </div>
        </div>
      </div>

      <div id="mOpenBagPreview" class="helper-text" style="background:var(--accent-soft);border:1.5px solid #f59e0b;border-radius:10px;padding:9px 11px;margin-bottom:12px;color:#92400e;font-weight:700;">
        Preview perubahan stok akan tampil di sini.
      </div>

      <div class="field" style="margin-bottom:16px;">
        <label class="field-label" for="mOpenBagNote">Catatan Mix (Opsional)</label>
        <input type="text" id="mOpenBagNote" class="input" placeholder="Misal: Mix 1 Setra + 1 Pandan Wangi" />
      </div>

      <div class="grid-2">
        <button type="button" onclick="closeOpenBagEditModal()" class="btn btn-soft">Batal</button>
        <button type="button" onclick="saveOpenBagEdit()" class="btn btn-brand">💾 Simpan Perubahan</button>
      </div>
    </div>
  </div>

  <!-- ==================== MODAL STRUK TRANSAKSI (3 UKURAN THERMAL) ==================== -->
  <div id="receiptModal" class="modal-backdrop hidden">
    <div class="modal-panel" style="max-width:460px;">
      <div style="text-align:center;">
        <div style="font-size:34px;">🧾</div>
        <h3 style="margin:2px 0 2px;font-size:18px;font-weight:800;color:var(--brand-dark);">DUTA BERAS SRIKANDI</h3>
        <div style="font-size:11.5px;color:var(--text-muted);font-weight:600;">Pajagan Girang, Ciepteui. Kec. Kabandungan</div>
      </div>

      <!-- Pilihan 3 Ukuran Printer Thermal -->
      <div class="grid-3" style="margin-top:12px;">
        <button type="button" id="btnThermal58" onclick="setThermalSize('58mm')" class="btn btn-brand-soft btn-xs" style="flex-direction:column;min-height:52px;gap:1px;padding:6px 4px;">
          <span style="font-size:13px;font-weight:800;">58 mm</span>
          <span style="font-size:10px;opacity:0.85;">Mini / HP (32)</span>
        </button>
        <button type="button" id="btnThermal80" onclick="setThermalSize('80mm')" class="btn btn-soft btn-xs" style="flex-direction:column;min-height:52px;gap:1px;padding:6px 4px;">
          <span style="font-size:13px;font-weight:800;">80 mm</span>
          <span style="font-size:10px;opacity:0.85;">Standar (42)</span>
        </button>
        <button type="button" id="btnThermal110" onclick="setThermalSize('110mm')" class="btn btn-soft btn-xs" style="flex-direction:column;min-height:52px;gap:1px;padding:6px 4px;">
          <span style="font-size:13px;font-weight:800;">110 mm</span>
          <span style="font-size:10px;opacity:0.85;">Lebar / Nota (56)</span>
        </button>
      </div>

      <div id="receiptPaperWrap" style="margin:10px 0;background:#e2e8f0;padding:10px;border-radius:12px;overflow-x:auto;">
        <pre id="receiptPreviewText" class="receipt-pre" style="margin:0 auto;background:#fff;border:1px dashed #94a3b8;color:#000;box-shadow:0 2px 8px rgba(0,0,0,0.08);"></pre>
      </div>

      <div class="stack" style="gap:8px;">
        <button id="btnPrintThermalNow" onclick="printReceiptOnly()" class="btn btn-amber btn-block">🖨️ Cetak Printer Thermal (58 mm)</button>
        <div class="grid-2">
          <button onclick="shareReceiptWA()" class="btn btn-wa">📲 Kirim WA</button>
          <button onclick="copyReceiptText()" class="btn btn-soft">📋 Salin Teks</button>
        </div>
        <button onclick="closeReceiptModal()" class="btn btn-brand btn-block">Tutup & Transaksi Baru</button>
      </div>
    </div>
  </div>

  <!-- ==================== PUSAT PENGATURAN (SEMUA PENGATURAN DISIMPAN DI SINI) ==================== -->
  <div id="accountModal" class="modal-backdrop hidden">
    <div class="modal-panel" style="max-width:480px;">
      <div class="card-header">
        <h3 class="card-title" style="color:var(--brand-dark);">⚙️ Pengaturan Aplikasi</h3>
        <button type="button" onclick="closeAccountModal()" class="btn btn-soft btn-xs">&times;</button>
      </div>

      <!-- 1. Info Akun Aktif -->
      <div style="background:var(--brand-soft);border:1.5px solid var(--brand);border-radius:12px;padding:12px;margin-bottom:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div>
            <div style="font-size:11.5px;font-weight:800;color:var(--brand-dark);text-transform:uppercase;">Akun Sedang Aktif</div>
            <div id="accModalName" style="font-size:19px;font-weight:900;color:var(--text);">-</div>
          </div>
          <span id="accModalRoleBadge" class="role-pill-kasir">Kasir</span>
        </div>
        <div id="accModalAccessInfo" style="font-size:12.5px;color:var(--text-soft);font-weight:600;margin-top:6px;"></div>
      </div>

      <!-- 2. Pengaturan Saldo Awal Kas Laci (Kasir & Owner) -->
      <div style="background:var(--surface-alt);border:1.5px solid var(--border);border-radius:12px;padding:12px;margin-bottom:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;">
          <div style="font-size:14px;font-weight:800;color:var(--text);">🏦 Saldo Awal Kas Laci</div>
          <span id="openingDateBadge" class="badge badge-slate"></span>
        </div>
        <div class="input-row">
          <input type="number" id="openingCashInput" class="input" step="1000" placeholder="Misal: 200000" />
          <button type="button" onclick="saveOpeningCash()" class="btn btn-brand btn-sm" style="min-width:96px;">Simpan</button>
        </div>
        <div class="helper-text">Modal uang kembalian awal di laci pada tanggal aktif.</div>
      </div>

      <!-- 3. Pengaturan Printer Thermal (Kasir & Owner) -->
      <div style="background:var(--surface-alt);border:1.5px solid var(--border);border-radius:12px;padding:12px;margin-bottom:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <div style="min-width:0;flex:1;">
            <div style="font-size:14px;font-weight:800;color:var(--text);">🖨️ Pengaturan Printer Thermal</div>
            <div id="kasirPrinterStatusText" style="font-size:12.5px;font-weight:800;color:var(--text-soft);margin-top:2px;">⚪ Printer Thermal Belum Terinstal</div>
            <div id="kasirPrinterStatusSub" style="font-size:11.5px;font-weight:600;color:var(--text-muted);">Cukup simpan transaksi (tanpa cetak otomatis)</div>
          </div>
          <button type="button" id="btnConnectBtPrinter" onclick="connectBluetoothThermalPrinter()" class="btn btn-soft btn-xs" title="Hubungkan Printer Thermal Bluetooth">🔗 Bluetooth</button>
        </div>
        <div id="printerSettingsPanel" style="padding-top:8px;border-top:1px dashed var(--border-strong);display:flex;flex-direction:column;gap:8px;">
          <div>
            <div style="font-size:12px;font-weight:800;color:var(--text-soft);margin-bottom:5px;">Ukuran Kertas Thermal:</div>
            <div class="grid-3">
              <button type="button" id="btnKasirThermal58" onclick="setThermalSize('58mm')" class="btn btn-brand btn-xs">58 mm</button>
              <button type="button" id="btnKasirThermal80" onclick="setThermalSize('80mm')" class="btn btn-soft btn-xs">80 mm</button>
              <button type="button" id="btnKasirThermal110" onclick="setThermalSize('110mm')" class="btn btn-soft btn-xs">110 mm</button>
            </div>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;color:var(--text-soft);cursor:pointer;">
            <input type="checkbox" id="chkManualAutoPrint" onchange="onToggleManualAutoPrint()" style="width:18px;height:18px;accent-color:var(--brand);" />
            <span>Cetak otomatis lewat browser saat simpan transaksi</span>
          </label>
        </div>
      </div>

      <!-- 3B. Pengaturan Suara Uang Logam Penjualan (Khusus Owner) -->
      <div id="ownerCoinSoundSection" class="hidden" style="background:#fffbeb;border:1.5px solid #f59e0b;border-radius:12px;padding:12px;margin-bottom:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <div style="min-width:0;flex:1;">
            <div style="font-size:14px;font-weight:800;color:#92400e;">🪙 Suara Uang Logam Penjualan (Khusus Owner)</div>
            <div id="coinSoundStatusText" style="font-size:12px;font-weight:700;color:var(--brand-dark);margin-top:2px;">🔊 Aktif — Berbunyi otomatis keras di akun Owner setiap ada penjualan beras</div>
          </div>
          <button type="button" onclick="testCoinDropSound()" class="btn btn-amber btn-xs" style="min-height:36px;padding:4px 12px;">🔊 Tes Aktif</button>
        </div>

        <div style="margin-bottom:8px;">
          <div style="font-size:12px;font-weight:800;color:#92400e;margin-bottom:6px;">Pilih Jenis Suara Uang Logam Asli (3 Pilihan):</div>
          <div id="coinSoundPresetList" class="list-stack" style="gap:6px;"></div>
        </div>

        <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;color:var(--text-soft);cursor:pointer;padding-top:8px;border-top:1px dashed #fcd34d;">
          <input type="checkbox" id="chkCoinSoundEnabled" checked onchange="onToggleCoinSoundEnabled()" style="width:18px;height:18px;accent-color:var(--brand);" />
          <span>Bunyikan suara uang logam jatuh keras otomatis di akun Owner setiap ada penjualan beras di Kasir</span>
        </label>

        <!-- Mode Pantau Latar Belakang HP (Tetap Bunyi Saat Buka Aplikasi Lain) -->
        <div style="margin-top:8px;padding-top:8px;border-top:1px dashed #fcd34d;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <div style="min-width:0;flex:1;">
              <div style="font-size:12.5px;font-weight:800;color:#92400e;">📡 Mode Pantau Latar Belakang HP</div>
              <div id="ownerBgMonitorStatus" style="font-size:11.5px;font-weight:700;color:#92400e;margin-top:1px;">🟡 Ketuk "Tes Aktif" sekali agar jalur latar belakang HP aktif</div>
            </div>
            <button type="button" onclick="startBackgroundCoinTest5s()" class="btn btn-blue-soft btn-xs" style="min-height:34px;padding:4px 10px;white-space:nowrap;">⏱️ Tes 5 Detik</button>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-soft);cursor:pointer;">
            <input type="checkbox" id="chkCoinBgMonitorEnabled" checked onchange="onToggleCoinBgMonitorEnabled()" style="width:18px;height:18px;accent-color:var(--brand);" />
            <span>Tetap bunyikan keras walau Owner sedang membuka aplikasi lain di HP</span>
          </label>
          <div style="font-size:11px;font-weight:600;color:#78350f;margin-top:5px;line-height:1.35;">
            💡 Tips HP: Besarkan volume Media, biarkan aplikasi tetap terbuka di latar belakang (jangan di-swipe tutup), & gunakan tombol <b>⏱️ Tes 5 Detik</b> lalu pindah ke aplikasi lain untuk menguji langsung di HP Anda.
          </div>
        </div>
      </div>

      <!-- 4. Master Data & Rumus Bisnis (Khusus Owner) -->
      <div id="ownerSettingsSection" class="hidden" style="background:var(--brand-soft);border:1.5px solid #86efac;border-radius:12px;padding:12px;margin-bottom:12px;">
        <div style="font-size:14px;font-weight:800;color:var(--brand-darker);margin-bottom:8px;">🌾 Master Beras, Harga & Rumus (Owner)</div>
        <div class="grid-2" style="margin-bottom:10px;">
          <button type="button" onclick="openManageRiceModal()" class="btn btn-blue-soft btn-sm">📋 Kelola Jenis Beras</button>
          <button type="button" onclick="openManageTierModal()" class="btn btn-blue-soft btn-sm">🏷️ Kelola Harga Ecer</button>
        </div>
        <div class="grid-2" style="padding-top:8px;border-top:1px dashed #86efac;">
          <div>
            <label class="field-label" for="buyLitersPerKgInput" style="font-size:12px;">Kalibrasi Tetap (1 kg = 1,25 L)</label>
            <input type="number" id="buyLitersPerKgInput" value="1.25" readonly class="input" style="min-height:40px;font-size:14px;background:var(--surface-alt);color:var(--brand-darker);" />
          </div>
          <div>
            <label class="field-label" for="icihPaySpreadInput" style="font-size:12px;">Spread Icih (Rp/Krg)</label>
            <input type="number" id="icihPaySpreadInput" min="0" step="500" value="5000" oninput="onIcihSpreadSettingChange()" class="input" style="min-height:40px;font-size:14px;" />
          </div>
        </div>
      </div>

      <!-- 5. Backup & Restore Database (Khusus Owner) -->
      <div id="ownerBackupSection" class="hidden" style="background:var(--surface-alt);border:1.5px solid var(--border);border-radius:12px;padding:12px;margin-bottom:12px;">
        <div style="font-size:14px;font-weight:800;color:var(--text);margin-bottom:8px;">💾 Backup & Restore Database</div>
        <div class="grid-3">
          <button type="button" onclick="exportDailyRecapCSV()" class="btn btn-brand-soft btn-xs">⬇️ CSV</button>
          <button type="button" onclick="exportBackupJSON()" class="btn btn-soft btn-xs">💾 Backup</button>
          <button type="button" onclick="triggerImportJSON()" class="btn btn-amber-soft btn-xs">📂 Restore</button>
        </div>
        <input type="file" id="importJsonFile" accept=".json" class="hidden" onchange="handleImportJSON(event)" />
      </div>

      <!-- 6. Ganti Password Sendiri -->
      <div style="background:var(--surface-alt);border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:12px;">
        <div style="font-size:14px;font-weight:800;color:var(--text);margin-bottom:8px;">🔑 Ganti Password Akun Ini</div>
        <div class="grid-2" style="margin-bottom:8px;">
          <input type="password" id="accOldPw" class="input" style="min-height:42px;font-size:14px;" placeholder="Password lama" />
          <input type="password" id="accNewPw" class="input" style="min-height:42px;font-size:14px;" placeholder="Password baru" />
        </div>
        <button type="button" onclick="saveOwnPassword()" class="btn btn-brand btn-sm btn-block">💾 Simpan Password Baru</button>
      </div>

      <!-- 7. Manajemen Semua Akun (Khusus Owner Toko) -->
      <div id="ownerUsersSection" class="hidden" style="background:#fffbeb;border:1.5px solid #f59e0b;border-radius:12px;padding:12px;margin-bottom:14px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;">
          <div style="font-size:14px;font-weight:800;color:#92400e;">👑 Kelola Akun Toko (Khusus Owner)</div>
          <span id="ownerUsersCount" class="badge badge-amber">0 akun</span>
        </div>
        <div id="ownerUsersList" class="list-stack" style="margin-bottom:12px;"></div>

        <div style="padding-top:10px;border-top:1px dashed #f59e0b;">
          <div style="font-size:12.5px;font-weight:800;color:#92400e;margin-bottom:6px;">➕ Tambah Akun Baru</div>
          <div class="grid-2" style="margin-bottom:6px;">
            <input type="text" id="newUserUsername" class="input" style="min-height:40px;font-size:13.5px;" placeholder="Username baru" autocapitalize="none" />
            <input type="password" id="newUserPassword" class="input" style="min-height:40px;font-size:13.5px;" placeholder="Password (min 4)" />
          </div>
          <div class="grid-2" style="margin-bottom:8px;">
            <select id="newUserRole" class="select" style="min-height:40px;font-size:13.5px;">
              <option value="kasir">Kasir</option>
              <option value="owner">Owner Toko</option>
            </select>
            <input type="text" id="newUserLabel" class="input" style="min-height:40px;font-size:13.5px;" placeholder="Label (mis: Kasir Shift 2)" />
          </div>
          <button type="button" onclick="createNewAccount()" class="btn btn-brand btn-sm btn-block">+ Tambah Akun</button>
        </div>
      </div>

      <div class="grid-2">
        <button type="button" onclick="closeAccountModal()" class="btn btn-soft">Tutup</button>
        <button type="button" onclick="logoutUser()" class="btn btn-danger">🚪 Keluar / Ganti Akun</button>
      </div>
    </div>
  </div>

  <!-- ==================== POPUP MINTA IZIN KE BU KARTIKA (BELANJA STOK TUNAI) ==================== -->
  <div id="stockPermRequestModal" class="modal-backdrop hidden" style="z-index:72;">
    <div class="modal-panel" style="max-width:440px;">
      <div style="text-align:center;margin-bottom:12px;">
        <div style="width:58px;height:58px;margin:0 auto 8px;border-radius:16px;background:var(--accent-light);border:2px solid #f59e0b;display:flex;align-items:center;justify-content:center;font-size:30px;">🙏</div>
        <h3 style="margin:0;font-size:19px;font-weight:900;color:#92400e;line-height:1.28;">Minta Izin ke Bu Kartika Terlebih dahulu ya</h3>
        <p style="margin:6px 0 0;font-size:13px;font-weight:600;color:var(--text-soft);line-height:1.4;">
          Belanja stok pakai uang tunai laci hanya bisa dilakukan jika <b>Bu Kartika (Owner)</b> sudah menekan tombol <b>"Ya Diizinkan"</b>.
        </p>
      </div>

      <div id="stockPermModalStatusBox" class="hidden" style="margin-bottom:12px;"></div>

      <div class="field">
        <label class="field-label" for="reqStockCashAmount">Perkiraan Nominal Belanja (Rp)</label>
        <input type="number" id="reqStockCashAmount" class="input input-lg" step="1000" placeholder="Misal: 350000" />
      </div>

      <div class="field" style="margin-bottom:14px;">
        <label class="field-label" for="reqStockCashNote">Keperluan / Keterangan Belanja</label>
        <input type="text" id="reqStockCashNote" class="input" placeholder="Misal: Beli 2 karung beras Setra Ramos" />
      </div>

      <div class="stack" style="gap:8px;">
        <button type="button" id="btnSendStockPermReq" onclick="submitStockCashRequest()" class="btn btn-blue btn-block">📨 Kirim Permintaan Izin ke Bu Kartika</button>
        <button type="button" onclick="closeStockPermRequestModal()" class="btn btn-soft btn-block">Tutup</button>
      </div>
    </div>
  </div>

  <!-- ==================== POPUP NOTIFIKASI PERMINTAAN MASUK (KHUSUS OWNER BU KARTIKA) ==================== -->
  <div id="ownerStockPermModal" class="modal-backdrop hidden" style="z-index:74;">
    <div class="modal-panel" style="max-width:450px;">
      <div style="text-align:center;margin-bottom:12px;">
        <div style="width:58px;height:58px;margin:0 auto 8px;border-radius:16px;background:var(--danger-light);border:2px solid #ef4444;display:flex;align-items:center;justify-content:center;font-size:28px;">🔔</div>
        <h3 style="margin:0;font-size:18.5px;font-weight:900;color:#991b1b;line-height:1.25;">Permintaan Belanja Stok Pakai Uang Tunai Laci</h3>
        <p style="margin:5px 0 0;font-size:13px;font-weight:600;color:var(--text-soft);">Konfirmasi persetujuan Owner (Bu Kartika)</p>
      </div>

      <div id="ownerStockPermModalBody" style="background:var(--accent-soft);border:1.5px solid #f59e0b;border-radius:12px;padding:12px;margin-bottom:12px;"></div>

      <div class="field" style="margin-bottom:14px;">
        <label class="field-label" for="ownerDecisionNoteInput">Catatan Owner (Opsional)</label>
        <input type="text" id="ownerDecisionNoteInput" class="input" placeholder="Misal: Silakan beli 1 karung saja / Pakai transfer" />
      </div>

      <input type="hidden" id="ownerActivePermId" />
      <div class="grid-2" style="margin-bottom:8px;">
        <button type="button" onclick="decideStockCashRequestFromModal('approved')" class="btn btn-brand">✅ Ya Diizinkan</button>
        <button type="button" onclick="decideStockCashRequestFromModal('rejected')" class="btn btn-danger">❌ Tidak Diizinkan</button>
      </div>
      <button type="button" onclick="closeOwnerStockPermModal()" class="btn btn-soft btn-sm btn-block">Tutup Sementara</button>
    </div>
  </div>

  <!-- Toast Notifikasi -->
  <div id="toast" class="toast hidden"></div>

  <script src="app.js?v=43"></script>
</body>
</html>
