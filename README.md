# DUTA BERAS SRIKANDI — Aplikasi Kasir, Stok Beras & Rekap Laba Harian

Aplikasi web **mobile-first** khusus layar HP (hijau zamrud `#15803d` & aksen emas hangat `#d97706`, kontras tinggi, tombol besar ramah jempol) untuk warung **DUTA BERAS SRIKANDI** (`Pajagan Girang, Ciepteui. Kec. Kabandungan`).

Tersedia dalam **2 mode lengkap**:
1. **Versi Satu File Offline (`DUTA-BERAS-SRIKANDI.html`)** — langsung buka di browser HP/PC tanpa instalasi; seluruh data otomatis tersimpan di `localStorage`.
2. **Versi Server Lokal (`server.js` + `public/` + `data/database.json`)** — dijalankan dengan `Jalankan-Aplikasi.bat` atau `npm start` di `http://localhost:3000` (juga mendukung deteksi & cetak langsung printer thermal Windows).

---

## Ringkasan Rumus & Pengaturan Bisnis

### 1. Konversi Otomatis `kg → Liter` & Harga Modal per Liter
- Default konversi: **1 kg = 1,25 Liter** (contoh: 1 karung `25 kg` = `31,25 Liter`, dapat disesuaikan per jenis beras).
- **Total Konversi Pembelian Supplier:**
  - `Total Kg = Jumlah Karung × Kg per Karung`
  - `Total Liter = Total Kg × Liter per Kg`
- **Perkiraan Harga Modal per Liter (Otomatis):**
  - `Modal per Liter = Harga Beli per Karung ÷ Liter per Karung`
- Mendukung kolom **Jenis Beras Baru** serta tombol **Tambah, Edit & Hapus Jenis Beras** (termasuk modal **Kelola Jenis Beras** tepat di atas dropdown) jika nama beras dari supplier berubah atau sudah tidak tersedia.
- **Sumber Pembayaran Belanja Supplier:** pilihan jelas antara **🏦 Uang Owner di Bank (Bukan Uang Kas)** *(default, tidak mengurangi kas laci warung)* dan **💵 Uang Kas Laci Hari Ini** *(otomatis dicatat ke Kas Keluar kategori Belanja Stok tanpa menggandakan HPP)*.

### 2. Penjualan Kasir (Eceran Liter, Eceran Kilogram & Karungan)
- **Satuan penjualan terkecil:** bilangan bulat minimal **1** (`1L, 2L, 3L, ...`, `1 kg, 2 kg, 3 kg, ...`, atau `1 karung, 2 karung, ...`) — tidak menerima pecahan.
- **Kalibrasi Otomatis Liter ↔ Kilogram (`1 kg = 1,25 Liter`):**
  - Kasir dapat langsung memilih 3 mode transaksi: **⚖️ ECER LITER**, **🏋️ ECER KILO**, dan **📦 KARUNG**.
  - Harga per Kg untuk setiap kotak eceran otomatis dikalibrasi (`Harga/Kg = Harga/Liter × 1,25`), dan pemotongan stok kotak eceran (Liter) otomatis terkonversi (`Qty Kg × 1,25 Liter`).
  - Setiap jenis beras karungan juga otomatis menampilkan ekuivalen harga per Liter dan per Kg.
- **Penjualan Eceran (per Liter / per Kg):** mengikuti **7 tipe harga eceran** (hasil mix jenis beras), bukan per merek karung:
  - `Rp 12.000/L` (`Rp 15.000/kg`), `Rp 12.500/L` (`Rp 15.625/kg`), `Rp 13.000/L` (`Rp 16.250/kg`), `Rp 13.500/L` (`Rp 16.875/kg`), `Rp 14.000/L` (`Rp 17.500/kg`), `Rp 15.000/L` (`Rp 18.750/kg`), `Rp 22.000/L` (`Rp 27.500/kg`)
- **Penjualan Karungan (per Karung):** tetap mengikuti **jenis beras per karung** (mis. Pandan Wangi, Setra Ramos / IR64, Rojo Lele, Beras Pulen Super, dst.).

### 3. Fitur Buka Karung & Mix ke Kotak Eceran
- Berlaku untuk semua jenis stok beras karungan di **Warung Girang**.
- Membuka `N` karung mengurangi stok karungan utuh Warung Girang (`stockBags`) dan menambah stok literan (`stockLiters`) ke kotak harga eceran tujuan.
- **Modal rata-rata tertimbang per liter (HPP mix):**
  - `avgCostPerLiter baru = ((Stok Lama × Modal Lama) + (Liter Masuk × Modal Beras Karung)) ÷ (Stok Lama + Liter Masuk)`

### 3B. Fitur Pindah Warung Icih / Empud (2 Lokasi Stok Karungan + Spread Rp 5.000/Krg)
- Sisa stok karungan utuh tercatat terpisah di **2 warung**:
  - **Warung Girang** (`stockBags`)
  - **Warung Icih / Empud** (`stockBagsIcih`)
- **Pindah Karung (Kasir & Owner):** memindahkan `N` karung dari Warung Girang → Warung Icih/Empud (**belum** menambah omset penjualan).
- **Pembayaran Diterima dari Warung Icih (Owner):** mengurangi stok di Warung Icih/Empud dan baru menambah **Omset Penjualan Duta Beras Srikandi** dengan **spread Rp 5.000 per karung**:
  - `Harga Setoran / Karung = Modal Beli / Karung + Rp 5.000`
  - `Omset Penjualan (+) = Jumlah Karung × (Modal Beli + Rp 5.000)`
  - `Laba / Spread (+) = Jumlah Karung × Rp 5.000`

### 4. Perkiraan Nilai Stok Harian & Sisa Stok Fisik (2 Warung)
Tersimpan otomatis per tanggal (`dailyStockSnapshots[YYYY-MM-DD]`):
- **Stok Karungan Utuh 2 Warung (berdasarkan Harga Beli):** `(stockBags Warung Girang + stockBagsIcih Warung Icih/Empud) × costPerBag`
- **Stok Kotak Eceran (berdasarkan Harga Jual):** `stockLiters × pricePerLiter`
- **Total Nilai Stok:** `Nilai Stok Karungan 2 Warung (Harga Beli) + Nilai Stok Eceran (Harga Jual)`
- **Sisa Stok Fisik (Karung di 2 Warung & Liter Eceran)** tampil di kedua akun (Kasir & Owner), sedangkan nominal nilai stok (Rp) hanya tampil untuk Owner.

### 5. Perkiraan Laba Harian & Kas Keluar
- **Perkiraan Laba Harian:**
  - `Laba Harian = Total Penjualan − Total Modal (HPP) − Pengeluaran Kas Harian (Operasional)`
- **Estimasi Uang di Laci:**
  - `Modal Awal Laci + Penjualan Tunai − Total Kas Keluar`
- **Tombol Edit Catatan Uang Kas Keluar:** Tersedia di tab **Kas Keluar** dan sub-tab riwayat **Kas Keluar** (dapat mengubah tanggal, kategori, nominal, dan keterangan dengan perhitungan ulang otomatis).

### 6. Sistem Multi Akun (Kasir & Owner Toko)
- Dilengkapi halaman login khusus layar HP, sesi token HMAC di server lokal & hash SHA-256 di mode offline `localStorage`, serta pencatatan nama petugas di struk & riwayat.
- **Akun Kasir (`encum`):** Diizinkan mengakses **3 menu operasional warung**: **Kasir**, **Kas Keluar** (catat & edit), dan **Stok & Icih** (**Buka Karung** beserta edit/hapus riwayat buka karung + **Pindah Stok Karung ke Warung Icih/Empud**), serta melihat **Sisa Stok Fisik** (karung utuh di Warung Girang & Warung Icih/Empud, serta total liter eceran). Informasi modal/HPP, laba, spread, belanja supplier, pembayaran Warung Icih, nilai stok (Rp), ubah/hapus master, dan rekap disembunyikan serta diblokir di server (`HTTP 403`).
- **Akun Owner Toko (`Tika`):** Akses penuh ke **semua 4 menu** (**Kasir**, **Kas Keluar**, **Beli & Stok**, **Rekap & Laba**), backup/restore, serta **Kelola Akun** (tambah akun, reset password, hapus akun).

### 7. Sistem Penanggalan
- Jam & tanggal real-time di header dengan pergantian otomatis tengah malam.
- Pemilih tanggal aktif global, input tanggal pada semua form (Kasir, Kas Keluar, Belanja Supplier, Buka Karung), serta filter **Rentang Tanggal** (`Dari – Sampai`) pada tab Rekap & Laba.

### 8. Struk & Printer Thermal (3 Ukuran + Auto-Print)
- **Header Struk:**
  - `DUTA BERAS SRIKANDI`
  - `Pajagan Girang, Ciepteui. Kec. Kabandungan`
- **Footnote Struk:**
  - `Terimakasih sudah berbelanja di DUTA BERAS SRIKANDI`
- **3 Ukuran Kertas Thermal:** `58 mm` (32 kolom), `80 mm` (42 kolom), `110 mm` (56 kolom).
- **Perilaku Tombol `SIMPAN TRANSAKSI & CETAK STRUK`:**
  - Jika printer thermal sudah terinstal/terhubung (Windows via `GET /api/printers` + `POST /api/print-thermal`, atau HP Android Chrome via **Web Bluetooth ESC/POS**), struk otomatis langsung dicetak.
  - Jika printer thermal belum terinstal, transaksi cukup langsung disimpan tanpa popup cetak, disertai tombol opsional **Struk / WA**.

---

## Cara Menjalankan

### A. Versi File Tunggal (HP / Offline)
Buka langsung file `DUTA-BERAS-SRIKANDI.html` di browser HP atau PC.

### B. Versi Server Lokal (Node.js ≥ 16, tanpa dependensi tambahan)
```bash
npm start
```
Atau klik ganda `Jalankan-Aplikasi.bat` di Windows, lalu buka `http://localhost:3000`.

### C. Membangun Ulang File Tunggal dari `public/`
```bash
npm run build
```

---

## Struktur Proyek
- `DUTA-BERAS-SRIKANDI.html` & `index.html` — Aplikasi satu file lengkap (`localStorage`, siap buka langsung di HP atau via GitHub Pages)
- `server.js` — Server HTTP & REST API + deteksi/cetak printer thermal Windows
- `public/index.html`, `public/styles.css`, `public/app.js` — Antarmuka & logika aplikasi mobile-first (top bar ramping & huruf diperbesar)
- `data/database.json` — Data awal & penyimpanan JSON server lokal
- `scripts/build-single-file.js` — Skrip pembuat `DUTA-BERAS-SRIKANDI.html` & `index.html`
- `Jalankan-Aplikasi.bat` — Peluncur cepat untuk Windows
- `package.json` — Konfigurasi & skrip NPM
