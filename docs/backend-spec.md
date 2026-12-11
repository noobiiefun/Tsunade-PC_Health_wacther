# Spesifikasi Backend — Tsunade v1

**Pemilik:** Rasena (backend) · **Direview ulang:** Jojo Jontoru · **Client:** Katsuyu
**Perubahan dari draf awal:** identitas device memakai **Ed25519** (bukan shared secret + Argon2id), dan ambang status dibuat konsisten dengan UI.

---

## 0. Asumsi

- Metrik: `cpu_pct`, `mem_pct`, `mem_used_mb`, `disk_pct`, `disk_free_gb`, `net_rx_kbps`, `net_tx_kbps`, `temp_c` (opsional), `load1`, `uptime_s`, `proc_count`.
- Interval client 10 detik (bisa 5–60), buffer lokal 7 hari / 100.000 sampel, kirim tiap 10 detik saat online.
- Satu tenant, single-node on-prem, 1–5 admin. Waktu disimpan UTC (epoch detik), ditampilkan WIB (UTC+7) sesuai setelan.
- Client satu binary/service. Server satu VM Linux.

---

## 1. Skema database

### 1.1 Tabel inti

```sql
devices(
  id TEXT PRIMARY KEY,              -- UUIDv7
  hostname TEXT NOT NULL,
  os TEXT, os_ver TEXT, arch TEXT, agent_ver TEXT,
  group_name TEXT, labels_json TEXT,
  public_key TEXT NOT NULL,          -- Ed25519 public key, base64
  key_rotated_at INTEGER,
  prev_public_key TEXT, prev_expires_at INTEGER,
  enrolled_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  status TEXT NOT NULL DEFAULT 'active',   -- active | revoked
  revoked_at INTEGER
)

enroll_tokens(
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,          -- sha256(token), token 32 byte acak
  note TEXT, created_by TEXT,
  created_at INTEGER, expires_at INTEGER,
  max_uses INTEGER DEFAULT 1, used_count INTEGER DEFAULT 0,
  last_used_at INTEGER
)

ingest_batches(
  device_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  batch_hash TEXT NOT NULL,          -- sha256(canonical samples)
  n_samples INTEGER, first_ts INTEGER, last_ts INTEGER,
  received_at INTEGER NOT NULL,
  PRIMARY KEY(device_id, seq)
)

metrics_YYYYMM(                      -- raw, satu tabel per bulan
  device_id TEXT NOT NULL, ts INTEGER NOT NULL,
  cpu_pct REAL, mem_pct REAL, mem_used_mb REAL,
  disk_pct REAL, disk_free_gb REAL,
  net_rx_kbps REAL, net_tx_kbps REAL,
  temp_c REAL, load1 REAL, uptime_s INTEGER, proc_count INTEGER,
  PRIMARY KEY(device_id, ts)
) WITHOUT ROWID

metrics_1m(
  device_id TEXT NOT NULL, bucket_ts INTEGER NOT NULL, n INTEGER,
  cpu_avg REAL, cpu_max REAL, mem_avg REAL, mem_max REAL,
  disk_avg REAL, net_rx_avg REAL, net_tx_avg REAL,
  temp_avg REAL, temp_max REAL,
  PRIMARY KEY(device_id, bucket_ts)
) WITHOUT ROWID

metrics_5m( ... struktur sama, bucket 300 detik ... )

nonces(device_id TEXT, nonce TEXT, seen_at INTEGER, PRIMARY KEY(device_id, nonce))
users(id, username UNIQUE, pw_hash TEXT, role TEXT, totp_secret, created_at, last_login_at, disabled)
audit_log(id, at, actor, action, target_id, ip, meta_json)
alerts(id, device_id, rule, severity, started_at, resolved_at, message)
export_jobs(id, params_json, state, path, created_at, expires_at)
schema_meta(key TEXT PRIMARY KEY, value TEXT)
```

### 1.2 Index

- `metrics_*` PK `(device_id, ts)` sudah menutup query rentang per device; tidak perlu index tambahan.
- Purge raw memakai `DROP TABLE` per bulan, bukan `DELETE` jutaan baris.
- `devices(last_seen_at)`, `devices(status)`, `devices(group_name)` untuk daftar fleet.
- `ingest_batches(device_id, last_ts)` untuk hitung cursor ack.
- `nonces(seen_at)` untuk prune TTL; `alerts(device_id, started_at)`; `export_jobs(state, created_at)`.

### 1.3 Retensi dan downsampling

| Tabel | Retensi default | Alasan |
|---|---|---|
| raw `metrics_YYYYMM` | 14 hari | grafik detail dan investigasi |
| `metrics_1m` | 120 hari | grafik 1 jam–7 hari |
| `metrics_5m` | 730 hari | tren bulanan/tahunan |
| `ingest_batches` | 30 hari | cukup untuk buffer 7 hari |
| `nonces` | 10 menit | jendela timestamp ±300 detik |
| `audit_log` | 365 hari | kepatuhan |

Aturan bucket: `bucket_ts = ts - (ts % 60)` (dan `% 300`). Rollup idempoten:

```sql
INSERT INTO metrics_1m(device_id, bucket_ts, n, cpu_avg, cpu_max, mem_avg, mem_max, ...)
SELECT device_id, ts - (ts % 60), COUNT(*), AVG(cpu_pct), MAX(cpu_pct), AVG(mem_pct), MAX(mem_pct), ...
FROM metrics_202612
WHERE ts >= :from AND ts < :to
GROUP BY 1, 2
ON CONFLICT(device_id, bucket_ts) DO UPDATE SET
  n = excluded.n, cpu_avg = excluded.cpu_avg, cpu_max = excluded.cpu_max, ...;
```

- Job 1m: tiap 60 detik, jendela 15 menit terakhir.
- Job 5m: tiap 5 menit dari data 1m, jendela 60 menit.
- Setelah backfill besar, jalankan catch-up rollup dari `MIN(first_ts)` yang tertunda, dibatasi 500.000 baris per iterasi.
- Purge harian 03:00: hapus raw lebih tua dari retensi, lalu `PRAGMA optimize`.

### 1.4 Estimasi ukuran (±120 byte/baris termasuk index)

| Device | Interval | Baris/hari | Baris/bulan | Ukuran/bulan |
|---|---|---|---|---|
| 50 | 30 dtk | 144.000 | 4,3 jt | ±520 MB |
| 200 | 30 dtk | 576.000 | 17,3 jt | ±2,1 GB |
| 300 | 10 dtk | 2.592.000 | 77,8 jt | ±9,3 GB |
| 500 | 10 dtk | 4.320.000 | 129,6 jt | ±15,6 GB |

Dengan retensi raw 14 hari: 200 device @30 dtk ≈ 1 GB aktif. Aman untuk SQLite.

---

## 2. Kontrak API

Konvensi: base `/api/v1`, JSON UTF-8, body boleh `gzip`. Format error seragam:

```json
{"error":{"code":"invalid_payload","message":"ts tidak boleh > sekarang+120s","field":"samples[3].ts"}}
```

### 2.1 Peta endpoint

| Metode | Path | Auth | Fungsi |
|---|---|---|---|
| POST | `/enroll` | token enroll | tukar token jadi `device_id` + config |
| POST | `/ingest` | Ed25519 | kirim batch sampel (idempoten) |
| POST | `/heartbeat` | Ed25519 | status client + tarik config |
| GET | `/sync` | Ed25519 | ambil cursor ack + `server_time` |
| POST | `/devices/{id}/rotate-key` | Ed25519/admin | rotasi public key |
| GET | `/devices` | sesi | daftar fleet + snapshot terakhir |
| GET | `/devices/{id}` | sesi | detail hardware/OS/status |
| GET | `/metrics` | sesi | query time-series multi-device |
| GET | `/devices/{id}/samples?limit=10` | sesi | sampel terbaru untuk tabel detail |
| GET | `/alerts` | sesi | riwayat alert |
| POST | `/devices/{id}/revoke` | admin/operator | cabut device |
| POST | `/enroll-tokens` | admin | buat token enroll |
| POST | `/auth/login`, `/auth/logout` | publik/sesi | sesi admin (cookie) |
| GET | `/stream` | sesi | SSE realtime |
| GET | `/export.xlsx` | sesi | unduh Excel atau `202` job |
| POST | `/exports/preview` | sesi | hitung baris + estimasi ukuran |
| GET | `/exports/{job_id}` | sesi | status + tautan unduh |
| GET | `/healthz`, `/readyz` | publik | probe |

### 2.2 Enroll

`POST /api/v1/enroll` → `201`

```json
{"token":"et_...","hostname":"PC-01","os":"Windows","os_ver":"11 23H2",
 "arch":"x64","agent_ver":"1.0.0","public_key":"base64...","labels":{"lokasi":"gudang"}}
```

Respons:

```json
{"device_id":"...","hmac_algo":null,"sig_algo":"ed25519","server_time":1765000000,
 "config":{"interval_s":10,"batch_max":500,"retention_days":14}}
```

Public key hanya diterima sekali saat enroll. Error: `400 invalid_payload`, `401 token_invalid`, `409 token_used`, `410 token_expired`, `429 rate_limited`.

### 2.3 Ingest batch

`POST /api/v1/ingest` → `200`

```json
{"seq":128,"agent_time":1765000010,"samples":[
  {"ts":1765000010,"cpu_pct":23.4,"mem_pct":61.2,"mem_used_mb":9820,
   "disk_pct":71.0,"disk_free_gb":120.4,"net_rx_kbps":340,"net_tx_kbps":90,
   "temp_c":54,"load1":0.8,"uptime_s":530000,"proc_count":210}
]}
```

Respons:

```json
{"ack_seq":128,"accepted":120,"duplicate":0,"server_time":1765000013,
 "next_poll_ms":10000,"config":{"interval_s":10,"batch_max":500}}
```

Semantik idempotensi dan cursor:

- Baris sampel unik pada `(device_id, ts)`; batch unik pada `(device_id, seq)` + `batch_hash`.
- `INSERT ... ON CONFLICT DO NOTHING`, satu transaksi per request.
- `ack_seq` = seq tertinggi N sehingga semua seq 1..N ada di `ingest_batches` milik device. Client boleh menghapus segmen sampai `last_ts` batch N.
- Batch di atas gap tetap diterima (out-of-order aman), tetapi `ack_seq` tidak maju sampai gap terisi.
- Seq sama dengan `batch_hash` berbeda → `409 seq_conflict`; client wajib resync lewat `/sync`.
- Error: `401 bad_signature|replay_detected|clock_skew`, `413 payload_too_large` (>5 MB setelah dekompresi), `422 schema_violation`, `429 rate_limited` (+`Retry-After`), `503 server_busy`.

### 2.4 Heartbeat

`POST /api/v1/heartbeat`

```json
{"agent_time":1765000010,"buffer_depth":320,"last_sample_ts":1765000000,
 "agent_ver":"1.0.0","status":"ok"}
```

Respons:

```json
{"server_time":1765000012,"ack_seq":128,
 "config":{"interval_s":10,"batch_max":500,"retention_days":14},
 "actions":[]}
```

Heartbeat berfungsi sebagai probe "server hidup". Interval 60 detik, jitter 0–30 detik.

### 2.5 Query metrics

`GET /api/v1/metrics?device_ids=d1,d2&from=...&to=...&resolution=auto&fields=cpu_pct,mem_pct&limit=5000`

- `resolution`: `auto|raw|1m|5m`. `auto`: ≤24 jam raw, ≤7 hari 1m, >7 hari 5m.
- Respons: `{"resolution":"1m","bucket_s":60,"series":[{"device_id":"d1","points":[[ts,cpu,mem]]}],"next_cursor":null,"gaps":[[from,to]]}`
- `gaps` menandai periode tanpa data (server mati / client offline) agar UI bisa membedakan lubang dari nilai nol.
- Batas: `limit` ≤ 5000 titik per device, rentang ≤ 366 hari. Error: `400 invalid_range`, `422 resolution_too_fine`.

### 2.6 Devices

`GET /api/v1/devices?status=online|stale|offline&q=&group=&page=1&limit=50`

Status dihitung dari `last_seen_at`:
- **online** bila `now - last_seen_at ≤ max(3 × interval_s, 45)` detik
- **stale** bila ≤ 600 detik
- **offline** bila > 600 detik
- **unknown** bila belum pernah ada sampel

Respons:

```json
{"items":[{"id":"d1","hostname":"PC-01","status":"online","last_seen_at":1765000010,
 "latest":{"ts":1765000010,"cpu_pct":23.4,"mem_pct":61.2,"disk_pct":71.0,"temp_c":54}}],
 "total":42}
```

### 2.7 Auth admin

`POST /auth/login {"username","password","totp":"123456"}` → set cookie sesi `HttpOnly; Secure; SameSite=Strict`, balas `{"role":"admin","expires_in":3600}`.
CSRF token wajib untuk semua request tulis (header `X-CSRF-Token`). Role: `viewer` (baca + export), `operator` (+ enroll/revoke/rotate), `admin` (+ user & settings). Sesi 1 jam, refresh otomatis saat aktif, logout menghapus sesi server-side.

### 2.8 Realtime

`GET /api/v1/stream` (SSE): event `metrics`, `device_status`, `alert`, `backfill_start`, `backfill_progress`, `backfill_done`, `ping`. Kirim `retry: 3000` dan `id` per event (`ts:seq`) agar `Last-Event-ID` bisa dipakai untuk replay singkat. Bila cursor di luar buffer, kirim `resync` dan UI melakukan query REST penuh.

---

## 3. Skema keamanan

### 3.1 Kredensial

- **Enrollment token:** 32 byte acak (base64url), disimpan `sha256`, TTL 24 jam, `max_uses=1`, tampil sekali di UI.
- **Identitas device:** keypair **Ed25519** dibuat di client. Private key disimpan DPAPI (Windows) atau file `0600`/secret-service (Linux). Server hanya menyimpan public key. Tidak ada secret simetris di server.
- **Password admin:** Argon2id (m=64 MB, t=3, p=1) + TOTP 2FA.

### 3.2 Tanda tangan request

```
canonical = METHOD + "\n" + PATH + "\n" + ts + "\n" + nonce + "\n" + sha256_hex(body)
signature = Ed25519_sign(private_key, canonical)
```

Header: `X-Device-Id`, `X-Timestamp` (epoch detik), `X-Nonce` (16 byte acak), `X-Signature` (base64).

Server, berurutan:
1. Tolak `|now - ts| > 300` → `401 clock_skew`.
2. Tolak nonce yang sudah ada untuk device itu → `401 replay_detected`.
3. Verifikasi tanda tangan **sebelum** parsing body, constant-time.
4. Batas body 5 MB setelah dekompresi.

### 3.3 Transport dan operasional

- TLS 1.2+/1.3 wajib, HSTS. Sertifikat Let's Encrypt atau internal CA; opsi mTLS untuk LAN kantor.
- Reverse proxy (Caddy/nginx) menangani TLS, limit body, dan sanity check.
- **Rotasi:** client membuat keypair baru dan mengirim public key baru bertanda tangan kunci lama. Kunci lama berlaku 24 jam, lalu mati.
- **Revocation:** `revoked_at` diisi → semua request device jadi `401 device_revoked`. Data historis tetap ada dan ditandai revoked di UI.
- **Rate limit (token bucket):** enroll 10/menit/IP · ingest 60/menit/device dan 1 batch/detik · heartbeat 12/menit · query 120/menit/user · export 5/jam/user · login 5/menit + backoff.
- **Validasi payload:** skema ketat, maks 500 sampel/batch, `ts` tidak > now+120 dtk, tolak sampel > 30 hari, nilai wajar (0–100 %, suhu −50..150 °C, angka finite), panjang string dibatasi, tolak field tak dikenal.
- **Least privilege:** token device hanya bisa ingest/heartbeat/sync/rotate untuk dirinya sendiri. File SQLite `600`, service jalan sebagai user non-root (`NoNewPrivileges`, `ProtectSystem=strict`, `PrivateTmp`).
- **Audit:** semua aksi admin (buat/cabut token, revoke device, ubah user, ubah retensi, export) dicatat dengan aktor, IP, waktu.

### 3.4 Ancaman yang ditutup

| Ancaman | Penanganan |
|---|---|
| Token enroll dipakai ulang | Sekali pakai + kedaluwarsa + hash |
| Device palsu | Tanda tangan Ed25519 |
| Replay request | Timestamp + nonce + tanda tangan |
| Penyadapan | TLS wajib, HSTS, opsi pinning |
| Banjir data / DoS | Rate limit, batas ukuran batch, `503 + Retry-After` |
| Eskalasi hak | Scope device sendiri, RBAC terpisah |
| Insider admin | Audit log, role minimum, rotasi berkala |
| Clock skew | Toleransi 300 dtk + koreksi `server_time` di respons |

---

## 4. Stack dan batas skala

**Rekomendasi v1:** FastAPI + Uvicorn (1 worker) + SQLite WAL + APScheduler + xlsxwriter + Caddy. VM 2 vCPU / 2 GB RAM / 40 GB SSD.

```sql
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA busy_timeout=5000;
PRAGMA foreign_keys=ON;
PRAGMA cache_size=-64000;
PRAGMA temp_store=MEMORY;
```

Pola tulis: satu koneksi writer (serialize via lock), banyak reader. Satu transaksi per batch. Checkpoint WAL tiap 5 menit.

**Batas nyaman SQLite (single node):**

| Metrik | Nyaman | Mulai berat |
|---|---|---|
| Device @10 dtk | ≤ 100 | > 150 |
| Device @30 dtk | ≤ 300 | > 500 |
| Tulis berkelanjutan | ≤ 50 batch/dtk | > 100 |
| Ukuran DB | ≤ 5 GB | > 10 GB |
| Export bersamaan | 1–2 | > 3 |

**Naik ke Postgres 16 bila:** >300 device @10 dtk atau >2–3 juta baris/hari, DB >10 GB, butuh HA/multi-node, atau export paralel banyak. Skema sama; tambah partisi deklaratif `RANGE(ts)` per bulan, `COPY` untuk bulk insert, connection pool. TimescaleDB opsional (continuous aggregate menggantikan job 1m/5m). API tidak berubah.

**Backfill storm:** respons `next_poll_ms` + jitter 0–30 dtk, 1 batch/dtk/device, antrean adil per device, `503 + Retry-After` bila antrean tulis > ambang, progres `backfill_*` ke UI.

---

## 5. Export Excel

`GET /api/v1/export.xlsx?from=2026-12-01&to=2026-12-11&device_ids=d1,d2&group=&resolution=auto`

Validasi: `from < to`, rentang ≤ 366 hari, device harus ada, default 24 jam terakhir.

**Sheet "Ringkasan":** header filter (rentang, device/grup, resolusi, waktu dibuat, total device, total baris); per device: hostname, OS, grup, status, last_seen, uptime %, rata-rata & maks CPU/RAM/disk/suhu, jumlah sampel, jumlah gap, durasi offline.

**Sheet "Raw"/"1m"/"5m":** `waktu_wib` (datetime asli, bukan string), `waktu_utc`, `device_id`, `hostname`, metrik. Urut `device_id, ts`, freeze panes, autofilter, format 1 desimal, lebar kolom tetap.

**Sheet "Alert"** (opsional) dan **"Info"** (versi app, parameter, catatan batas baris).

**Cara generate:** `xlsxwriter` dengan `constant_memory=True`. ≤ 200.000 baris dibangun di `SpooledTemporaryFile` lalu `FileResponse` dengan `Content-Disposition: attachment`. > 200.000 baris menjadi job (`export_jobs`), balas `202 {job_id}`, worker menulis file temp, UI polling `GET /exports/{job_id}`, file dihapus setelah 24 jam. Query per device memakai cursor `ts > last` agar tidak memuat semua ke memori; timeout sinkron 60 detik.

**Batas baris:** hard limit Excel 1.048.576 baris/sheet → pakai 1.000.000 dan pecah `Raw_1`, `Raw_2`, …. Cap 2.000.000 baris per permintaan → `422 export_too_large`. Estimasi ±1 juta baris = 40–60 MB; UI memberi peringatan sebelum generate.

---

## 6. Operasional

- Backup harian `sqlite3 app.db ".backup backup.db"`, simpan 7 hari, uji restore bulanan.
- `/healthz` = proses hidup; `/readyz` = DB bisa ditulis (`SELECT 1`) dan disk > 10%.
- Migrasi: `schema_meta.version` + skrip idempoten saat startup.
- Metrik internal: batch/detik, lag rollup, ukuran DB, jumlah device stale, error rate.
- Log terstruktur (JSON) dengan rotasi, tanpa isi payload mentah.
