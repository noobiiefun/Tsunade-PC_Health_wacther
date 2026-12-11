# Panduan Pengembangan — Tsunade PC Health Watcher

Dokumen ini merangkum cara menjalankan, menguji, dan mengembangkan tiga komponen utama yang sudah ada di repositori: **Tsunade** (`server/`), **Katsuyu** (`client/`), dan **Dashboard Web** (`web/`).

---

## 1. Struktur Repositori Saat Ini

```text
Tsunade-PC_Health_wacther/
├── client/                  # Katsuyu (Python): collector, spool SQLite WAL, system tray
│   ├── app/
│   │   ├── collector.py     # Pengambil metrik PC (psutil)
│   │   ├── config.py        # Pengaturan env KATSUYU_*
│   │   ├── main.py          # Worker latar belakang + entrypoint tray / --headless
│   │   ├── spool.py         # Antrean lokal SQLite WAL (LocalSpool)
│   │   └── tray.py          # Ikon Katsuyu di Hidden Icon Menu / system tray
│   ├── tests/
│   │   └── test_client.py
│   ├── .env.example
│   └── requirements.txt
├── server/                  # Tsunade (Python / FastAPI): API & database pusat
│   ├── app/
│   │   ├── config.py        # Pengaturan env TSUNADE_*
│   │   ├── db.py            # Inisialisasi & cek kesiapan SQLite WAL
│   │   └── main.py          # FastAPI app (/healthz, /readyz, /api/v1/info)
│   ├── tests/
│   │   └── test_health.py
│   ├── .env.example
│   └── requirements.txt
├── web/                     # Dashboard UI server (React + Vite + TypeScript)
│   ├── src/
│   │   ├── components/
│   │   │   └── MiniChart.tsx
│   │   ├── App.tsx          # Halaman Fleet, Alerts, Export, Tema & Server (mode pratinjau)
│   │   ├── index.css        # Gaya & variabel CSS untuk 4 tema
│   │   ├── main.tsx
│   │   └── themes.ts        # Daftar 4 tema server
│   ├── index.html
│   └── package.json
└── docs/
    ├── PLAN.md              # Rencana induk arsitektur & target fitur
    ├── backend-spec.md      # Spesifikasi backend (skema DB, API, Ed25519, retensi)
    ├── frontend-spec.md     # Spesifikasi frontend (layar, SSE, state, performa)
    └── DEVELOPMENT.md       # Panduan pengembangan lokal (dokumen ini)
```

### Alur Kerja Komponen

```mermaid
flowchart LR
  K["Katsuyu (client/)<br/>collector + spool SQLite + tray"] -->|"Target integrasi:<br/>POST /api/v1/ingest"| S["Tsunade (server/)<br/>FastAPI + SQLite WAL"]
  S -->|"Target integrasi:<br/>REST API + SSE"| W["Dashboard (web/)<br/>React + Vite (4 Tema)"]
```

> **Catatan status saat ini:** Ketiga folder sudah bisa dijalankan dan diuji secara terpisah. `web/` masih memakai data contoh lokal (mode pratinjau), sedangkan `client/` baru menyimpan metrik ke spool lokal dan belum mengirim ke `server/`.

---

## 2. Prasyarat Lingkungan

- **Python 3.11+** untuk menjalankan `server/` dan `client/`.
- **Node.js 20+** dan **npm** untuk menjalankan dan mem-build `web/`.
- **Git** untuk manajemen kode.

---

## 3. Menjalankan & Menguji `server/` (Tsunade)

### Persiapan

```powershell
cd server
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

### Variabel Lingkungan (`server/.env`)

| Variabel | Default | Keterangan |
|---|---|---|
| `TSUNADE_ENV` | `development` | Mode lingkungan aplikasi |
| `TSUNADE_HOST` | `0.0.0.0` | Alamat bind Uvicorn |
| `TSUNADE_PORT` | `8000` | Port server HTTP |
| `TSUNADE_DB_PATH` | `./data/tsunade.db` | Lokasi file database SQLite WAL |
| `TSUNADE_LOG_LEVEL` | `info` | Level log Uvicorn/aplikasi |

### Menjalankan Server & Tes

```powershell
# Jalankan server lokal (dari folder server/)
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

# Jalankan tes unit
pytest
```

### Endpoint yang Sudah Aktif

| Method & Path | Fungsi |
|---|---|
| `GET /healthz` | Liveness probe (`{"status": "ok"}`) |
| `GET /readyz` | Readiness probe, mengecek koneksi SQLite (`200 ready` / `503 not_ready`) |
| `GET /api/v1/info` | Metadata dasar layanan (`service`, `version`, `env`) |

---

## 4. Menjalankan & Menguji `client/` (Katsuyu)

Client Katsuyu berjalan di latar belakang untuk mengambil metrik PC (`cpu_pct`, `mem_pct`, `mem_used_mb`, `disk_pct`, `disk_free_gb`, `uptime_s`, `proc_count`) dan menyimpannya ke antrean lokal SQLite WAL (`LocalSpool`).

### Persiapan

```powershell
cd client
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

### Variabel Lingkungan (`client/.env`)

| Variabel | Default | Keterangan |
|---|---|---|
| `KATSUYU_SERVER_URL` | `http://127.0.0.1:8000` | Alamat server Tsunade tujuan |
| `KATSUYU_SAMPLE_INTERVAL_S` | `10` | Interval pengambilan sampel (detik) |
| `KATSUYU_SPOOL_DB_PATH` | `./spool/katsuyu_spool.db` | Lokasi database antrean lokal |

### Menjalankan Client & Tes

```powershell
# Mode normal: berjalan di latar belakang + ikon Katsuyu di Hidden Icon Menu (system tray)
python -m app.main

# Mode tanpa ikon tray (berguna untuk server/CLI/Linux headless)
python -m app.main --headless

# Jalankan tes unit
pytest
```

Fitur ikon tray saat ini:
- Menampilkan ringkasan metrik terakhir (`CPU % | RAM % | Disk %`).
- Menu **Pause / Resume** untuk menjeda atau melanjutkan pengumpulan metrik.
- Menu **Exit Katsuyu** untuk menghentikan worker dan menutup koneksi spool dengan aman.

---

## 5. Menjalankan & Mem-build `web/` (Dashboard UI)

Dashboard dibangun dengan React 18, Vite 6, TypeScript, dan `lucide-react` dengan ukuran bundle ringan (~53 KB gzip).

### Persiapan & Menjalankan

```powershell
cd web
npm install

# Server pengembangan (hot reload)
npm run dev

# Cek tipe TypeScript dan build produksi
npm run build

# Pratinjau hasil build produksi
npm run preview
```

### Tema & Halaman yang Tersedia

Terdapat **4 tema server** (`web/src/themes.ts`) yang tersimpan otomatis di `localStorage` browser:

| ID Tema | Nama | Karakter |
|---|---|---|
| `sage` | **Tsunade Sage** | Terang, hangat, tenang |
| `katsuyu` | **Katsuyu Mist** | Biru lembut, bersih |
| `konoha` | **Konoha Night** | Gelap, nyaman untuk pantau 24/7 |
| `anbu` | **Anbu Graphite** | Gelap netral, kontras tinggi |

Halaman di `web/src/App.tsx` (saat ini memakai data pratinjau lokal):
- **Fleet**: kartu ringkasan (Total, Online, Telat, Offline), banner perhatian, pencarian & filter status, tabel PC dengan sparkline CPU, dan panel detail saat baris diklik.
- **Alerts**: daftar kejadian aktif (disk penuh, offline, data telat).
- **Export**: form pratinjau export `.xlsx`.
- **Tema & Server**: pemilihan tema dashboard dan pengaturan tampilan server.

---

## 6. Fokus Pengembangan Berikutnya (Integrasi)

Urutan kerja berikutnya agar ketiga komponen saling terhubung sesuai [PLAN.md](PLAN.md) dan [backend-spec.md](backend-spec.md):

1. **Database & Auth di `server/`**: tambahkan tabel inti (`devices`, `enroll_tokens`, `ingest_batches`, `metrics_YYYYMM`, `metrics_1m`, `metrics_5m`, `alerts`) serta endpoint `/api/v1/enroll` dan `/api/v1/ingest` dengan verifikasi Ed25519 + nonce.
2. **Sender di `client/`**: tambahkan modul pengirim batch dari `LocalSpool` ke `POST /api/v1/ingest` dengan `ack_seq`, backoff saat server mati, dan penghapusan spool setelah ter-ack.
3. **API Query & SSE di `server/`**: implementasikan `GET /api/v1/devices`, `GET /api/v1/metrics`, `GET /api/v1/stream` (SSE), dan `GET /api/v1/export.xlsx`.
4. **Sambungkan `web/` ke `server/`**: ganti data contoh lokal di `web/` dengan fetch API + SSE realtime dari `server/`, serta aktifkan tombol unduh `.xlsx`.
