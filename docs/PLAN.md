# Tsunade PC Health Watcher — Rencana Induk (v2)

**Nama produk:** Tsunade PC Health Watcher · **Client:** Katsuyu · **Server:** Tsunade
**Status:** fondasi awal `server/`, `client/` (Python + tray Katsuyu), dan `web/` (UI pratinjau 4 tema) sudah ada di repo; integrasi API berjalan bertahap.
**Pemilik:** Jojo Jontoru · **Backend:** Rasena · **Frontend:** Raisha
**Dokumen:** [Panduan pengembangan](DEVELOPMENT.md) · [Spesifikasi backend](backend-spec.md) · [Spesifikasi frontend](frontend-spec.md)

---

## 0. Ringkasan satu menit

Satu program kecil dipasang di setiap PC. Program itu mencatat kondisi PC (CPU, RAM, disk, suhu, jaringan) tiap 10 detik dan menyimpannya di PC itu sendiri. Saat server hidup, catatan dikirim dan langsung tampil di dashboard. Saat server mati, catatan tetap terkumpul di PC dan dikirim otomatis begitu server hidup lagi, tanpa duplikat. Semua device bisa dilihat, riwayatnya ditelusuri, dan laporannya diunduh sebagai file Excel asli.

**Tiga hal yang membuat ini aman dan ringan:**
1. Server tidak pernah menghubungi PC. PC yang menghubungi server. Jadi server boleh mati, pindah alamat, atau baru dinyalakan kapan saja.
2. Setiap PC punya kunci identitas sendiri (Ed25519). Tanpa kunci itu, data tidak diterima.
3. Data lama dirapikan otomatis: detail 14 hari, ringkasan per menit 120 hari, ringkasan per 5 menit 2 tahun.

---

## 1. Keputusan arsitektur

| Bagian | Pilihan | Alasan singkat |
|---|---|---|
| Client | Go, satu binary | ±9 MB, tanpa runtime, RAM ±20 MB, jalan sebagai service |
| Antrean lokal | File segmen append-only (JSONL) | Lebih kecil dari database, tahan mati listrik, gampang dibersihkan |
| Pengiriman | HTTPS batch + backoff | Hanya butuh port 443 keluar, aman di balik firewall/NAT |
| Identitas device | Keypair Ed25519 saat enroll | Server hanya simpan public key; private key di DPAPI/Linux secret |
| Server | FastAPI + SQLite WAL → Postgres | Satu VM kecil sudah cukup; jalur upgrade jelas |
| UI | React + Vite + TypeScript + Tailwind + Recharts | Ringan, grafik bagus, SSE mudah |
| Realtime | Server-Sent Events (SSE) | Satu arah, reconnect otomatis, hemat memori |
| Export | xlsxwriter (streaming) | File `.xlsx` asli, RAM server tetap kecil |
| Interval | 10 detik default (5–60 bisa diatur) | Cukup realtime, tetap hemat |

**Koreksi dari review:** skema awal memakai *device secret* simetris. Itu bermasalah karena hash Argon2id tidak bisa dipakai memverifikasi HMAC. Solusinya: pakai **keypair Ed25519** sejak versi pertama, bukan ditunda ke v2. Tidak ada secret simetris yang perlu disimpan server.

---

## 2. Arsitektur

```
 ┌──────────── PC 1 ────────────┐        ┌──────────── PC N ────────────┐
 │ Katsuyu (Windows service)     │        │ Katsuyu                       │
 │  collector ──► spool/        │        │  collector ──► spool/        │
 │  (10 dtk)     segmen JSONL   │        │                              │
 │                   │          │        │                              │
 │  sender ◄── ack ──┘          │        │  sender                      │
 └───────────────────┬──────────┘        └───────────┬──────────────────┘
                     │ HTTPS 443 (selalu keluar)     │
          ┌──────────▼────────────────────────────────▼──────────┐
          │ Caddy / nginx — TLS, batas body, rate limit          │
          ├──────────────────────────────────────────────────────┤
          │ FastAPI                                              │
          │  /api/v1/enroll   /api/v1/ingest   /api/v1/sync      │
          │  /api/v1/devices  /api/v1/metrics  /api/v1/stream    │
          │  /api/v1/export.xlsx   /api/v1/auth/*                │
          ├──────────────────────────────────────────────────────┤
          │ SQLite WAL (atau Postgres) + job rollup & purge      │
          └──────────────────────────┬───────────────────────────┘
                                     │
                          ┌──────────▼───────────┐
                          │ Web UI (React)       │
                          │ Fleet · Device · Log │
                          │ Reports · Settings   │
                          └──────────────────────┘
```

```mermaid
sequenceDiagram
    participant C as Client PC
    participant S as Server
    participant U as UI

    C->>C: kumpulkan metrik tiap 10 dtk
    C->>C: tulis ke segmen spool (seq naik)
    alt server hidup
        C->>S: POST /ingest (batch, Ed25519)
        S->>S: simpan idempoten (device_id, seq)
        S-->>C: ack_seq
        C->>C: hapus segmen yang sudah di-ack
        S-->>U: SSE metrics
    else server mati
        C->>C: simpan terus, backoff 5s→60s + acak
    end
```

---

## 3. Alur "server mati lalu hidup"

1. Collector menulis satu baris JSON per sampel ke segmen aktif (`spool/000042.jsonl`). Segmen ditutup tiap 4 MB, dibuat baru dengan nomor naik.
2. Sender membaca segmen tertua, mengirim maksimal 500 sampel per request.
3. Gagal? Jeda bertambah 5s → 10 → 20 → 40 → 60 (maks), ditambah acak 0–30% supaya 100 PC tidak menyerbu bersamaan.
4. Server menyimpan dengan kunci unik `(device_id, seq)` dan `(device_id, ts)`. Kiriman ganda diabaikan, bukan digandakan.
5. Server membalas `ack_seq`. Client hanya menghapus segmen yang seluruh sampelnya sudah di-ack.
6. Saat server hidup lagi, gelombang backfill masuk. Server membatasi 1 batch/detik/device, menjawab `503 + Retry-After` bila antrean penuh, dan mengirim progres ke UI.
7. UI menampilkan banner **"Catch-up: 4 device, 12.480 sampel"**, lalu **"Live"** setelah selesai. Grafik menandai area backfill dengan pita arsir.

**Batas buffer:** 7 hari atau 100.000 sampel, mana yang lebih dulu. Pada 10 detik, 7 hari ≈ 60.000 sampel ≈ 6–8 MB. Bila penuh, segmen tertua dibuang dan client mengirim alert `buffer_overflow` (satu kali per 24 jam).

**Catatan penting:** server tidak bisa "membangunkan" client di balik NAT. Client yang mendeteksi sendiri lewat percobaan kirim/heartbeat. Kalau nanti butuh perintah langsung dari server (misal "kirim sekarang"), itu butuh koneksi dua arah permanen atau broker MQTT. Tidak dipakai di v1 karena menambah berat dan titik gagal.

---

## 4. Client (agent)

### 4.1 Metrik default

| Kelompok | Isi | Biaya |
|---|---|---|
| CPU | total %, per-core, load1 (Linux) | sangat ringan |
| RAM | terpakai %, MB terpakai, total, swap | ringan |
| Disk | per volume: % terpakai, GB sisa; IO opsional | ringan |
| Disk health | status SMART + suhu (bila `smartctl` tersedia) | opsional |
| Jaringan | KB/detik masuk & keluar, interface naik/turun | ringan |
| Sistem | uptime, waktu boot, OS + versi + build, arsitektur | sekali saat start |
| Identitas | hostname, grup/lokasi, IP LAN | sekali saat start |
| Proses | 5 teratas: nama + CPU/RAM | opsional, mati default |
| Laptop | baterai %, status charger | ringan |
| Windows | butuh restart (pending reboot) | ringan |

Tidak diambil: isi file, screenshot, ketikan, riwayat browser, password, nama user login (default mati). Client hanya mengirim, tidak menerima perintah. Ini yang membuatnya aman dipasang di PC kerja.

### 4.2 Format spool

```
spool/
  000041.jsonl     ← sudah terkirim, menunggu dihapus
  000042.jsonl     ← sedang dikirim
  000043.jsonl     ← aktif ditulis
  cursor.json      ← {"last_ack_seq": 41230}
```

Satu baris = satu sampel:
```json
{"seq":41231,"ts":1765000010,"cpu":23.4,"mem":61.2,"mem_used_mb":9820,"disk":[{"m":"C:","pct":71,"free_gb":120.4}],"rx":340,"tx":90,"temp":54,"uptime":530000}
```

Ukuran rata-rata ±110 byte/sampel. Tanpa SQLite di client: binary lebih kecil, tidak ada file database yang bisa terkunci.

### 4.3 Konfigurasi

```toml
# Windows: C:\ProgramData\Katsuyu\client.toml
# Linux:   /etc/katsuyu/client.toml
server_url     = "https://mon.perusahaan.local"
interval_sec   = 10
batch_max      = 500
buffer_days    = 7
collect_procs  = false
tls_pin_sha256 = ""      # opsional untuk server internal
proxy          = ""      # opsional, atau ikut setelan sistem
```

### 4.4 Instalasi (target < 2 menit per PC)

```powershell
# Windows: satu baris, senyap, langsung jalan sebagai service
katsuyu-setup.exe /S /server=https://mon.perusahaan.local /token=ENROLL-7F3K-2Q
```

```bash
# Linux
curl -fsSL https://mon.perusahaan.local/install.sh | sudo bash -s -- \
  --server https://mon.perusahaan.local --token ENROLL-7F3K-2Q
```

Yang dilakukan installer:
1. Cek arsitektur dan ruang disk.
2. Salin binary ke `Program Files\Katsuyu` (Linux: `/usr/local/bin`).
3. Tulis config, lalu enroll: buat keypair Ed25519, kirim public key + token.
4. Simpan private key dengan DPAPI (Windows) atau file `0600` (Linux).
5. Daftarkan service, jalankan, tunggu kiriman pertama.
6. Cetak: `OK — terdaftar sebagai PC-KASIR-01 (device 4f1c…)`.

Uninstall menghapus service + data lokal dan menandai device nonaktif di server. Binary ditandatangani (code signing) supaya tidak kena peringatan SmartScreen; tanpa sertifikat, instalasi tetap jalan tapi ada peringatan Windows.

### 4.5 Pemakaian resource (target)

| Item | Target |
|---|---|
| Binary | 8–12 MB |
| RAM saat idle | < 25 MB |
| CPU rata-rata | < 1% |
| Disk lokal | < 10 MB (7 hari) |
| Waktu install | < 2 menit |
| Butuh restart | tidak |

---

## 5. Server, data, retensi

### 5.1 Stack v1

FastAPI + Uvicorn (1 worker) + SQLite WAL + APScheduler (rollup/purge) + xlsxwriter + Caddy (TLS otomatis).
Pola tulis: satu koneksi writer, banyak reader, satu transaksi per batch.

```sql
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA busy_timeout=5000;
PRAGMA foreign_keys=ON;
PRAGMA cache_size=-64000;
```

### 5.2 Skema inti

```sql
devices(
  id TEXT PRIMARY KEY,              -- UUIDv7
  hostname, os, os_ver, arch, agent_ver,
  group_name, labels_json,
  public_key TEXT NOT NULL,         -- Ed25519, base64
  key_rotated_at, prev_public_key, prev_expires_at,
  enrolled_at, last_seen_at,
  status TEXT DEFAULT 'active',     -- active|revoked
  revoked_at
)

enroll_tokens(
  id, token_hash,                   -- sha256(token), 32 byte acak
  note, created_by, created_at, expires_at,
  max_uses DEFAULT 1, used_count, last_used_at
)

ingest_batches(                     -- idempotensi batch
  device_id, seq, batch_hash, n_samples,
  first_ts, last_ts, received_at,
  PRIMARY KEY(device_id, seq)
)

metrics_YYYYMM(                     -- raw per bulan
  device_id, ts,
  cpu_pct, mem_pct, mem_used_mb,
  disk_pct, disk_free_gb, net_rx_kbps, net_tx_kbps,
  temp_c, load1, uptime_s, proc_count,
  PRIMARY KEY(device_id, ts)
) WITHOUT ROWID

metrics_1m / metrics_5m(            -- rollup idempoten
  device_id, bucket_ts, n,
  cpu_avg, cpu_max, mem_avg, mem_max,
  disk_avg, net_rx_avg, net_tx_avg, temp_avg, temp_max,
  PRIMARY KEY(device_id, bucket_ts)
) WITHOUT ROWID

nonces(device_id, nonce, seen_at, PRIMARY KEY(device_id, nonce))
users(id, username UNIQUE, pw_hash, role, totp_secret, created_at, disabled)
audit_log(id, at, actor, action, target_id, ip, meta_json)
alerts(id, device_id, rule, severity, started_at, resolved_at, message)
export_jobs(id, params_json, state, path, created_at, expires_at)
schema_meta(key PRIMARY KEY, value)
```

Detail lengkap, index, dan query rollup ada di [spesifikasi backend](backend-spec.md).

### 5.3 Retensi

| Data | Simpan | Alasan |
|---|---|---|
| Raw 10 detik | 14 hari | grafik detail & investigasi |
| Ringkasan 1 menit | 120 hari | grafik 1 jam–7 hari |
| Ringkasan 5 menit | 730 hari | tren bulanan/tahunan |
| `ingest_batches` | 30 hari | cukup untuk buffer client 7 hari |
| `nonces` | 10 menit | jendela anti-replay |
| `audit_log` | 365 hari | jejak aksi admin |

Partisi raw per bulan: pembersihan cukup `DROP TABLE`, bukan `DELETE` jutaan baris. Rollup jalan tiap 60 detik (jendela 15 menit) dan tiap 5 menit; setelah backfill besar, rollup mengejar rentang tertunda bertahap maksimal 500 ribu baris per iterasi. Purge tiap hari 03:00.

### 5.4 Kapasitas (estimasi ±120 byte/baris)

| Device | Interval | Baris/hari | Ukuran/bulan |
|---|---|---|---|
| 50 | 30 dtk | 144.000 | ±520 MB |
| 200 | 30 dtk | 576.000 | ±2,1 GB |
| 300 | 10 dtk | 2.592.000 | ±9,3 GB |
| 500 | 10 dtk | 4.320.000 | ±15,6 GB |

Batas nyaman SQLite: ≤ 100 device @10 dtk atau ≤ 300 device @30 dtk, DB ≤ 5 GB, tulis ≤ 50 batch/detik. Naik ke Postgres 16 bila lebih dari itu, butuh HA, atau export paralel banyak. Skema dan API tidak berubah, hanya lapisan repository.

---

## 6. Keamanan

| Ancaman | Penanganan |
|---|---|
| Token enroll bocor / dipakai ulang | 32 byte acak, disimpan `sha256`, sekali pakai, kedaluwarsa 24 jam, terikat ke device pertama |
| Device palsu | Keypair Ed25519; server hanya menyimpan public key; private key di DPAPI/secret-service |
| Replay request | `X-Timestamp` ±300 dtk + `X-Nonce` unik per device (disimpan 10 menit) + tanda tangan |
| Penyadapan | TLS 1.2+/1.3 wajib, HSTS, opsi pin sertifikat untuk server internal |
| Body dimanipulasi | Tanda tangan mencakup method, path, timestamp, nonce, dan `sha256(body)`; verifikasi sebelum parsing |
| DoS / banjir data | Batas body 5 MB (setelah dekompresi), maks 500 sampel/batch, rate limit per device & per IP |
| Eskalasi hak | Device hanya boleh ingest/heartbeat/sync untuk dirinya; RBAC admin/operator/viewer |
| Server diambil alih | Password Argon2id + TOTP 2FA, sesi HttpOnly + SameSite=Strict, CSRF token, rate limit login, audit log |
| Data pribadi | Default tanpa nama user/proses, retensi terbatas, hostname bisa disamarkan |
| Insider admin | Audit log semua aksi, role minimum, rotasi kunci berkala |

**Alur enroll:**
1. Admin membuat token di UI (sekali tampil, berlaku 24 jam).
2. Installer menjalankan client dengan token itu.
3. Client membuat keypair Ed25519, kirim public key + token.
4. Server mencatat device, mengembalikan `device_id` + config. Token langsung hangus.
5. Setiap request berikutnya ditandatangani private key; server verifikasi dengan public key.

**Rotasi kunci:** client membuat keypair baru, kirim public key baru bertanda tangan kunci lama. Kunci lama berlaku 24 jam, lalu mati. **Revocation:** device ditandai revoked, semua request langsung ditolak, data historis tetap ada.

**Tanda tangan:**
```
canonical = METHOD + "\n" + PATH + "\n" + ts + "\n" + nonce + "\n" + sha256_hex(body)
signature = Ed25519_sign(private_key, canonical)
```

**Rate limit awal:** enroll 10/menit/IP · ingest 60/menit/device · heartbeat 12/menit · query 120/menit/user · export 5/jam/user · login 5/menit dengan backoff.

---

## 7. API ringkas

| Metode | Path | Auth | Fungsi |
|---|---|---|---|
| POST | `/api/v1/enroll` | token enroll | tukar token → `device_id` + config |
| POST | `/api/v1/ingest` | Ed25519 | kirim batch, balas `ack_seq` |
| POST | `/api/v1/heartbeat` | Ed25519 | sinyal hidup + tarik config |
| GET | `/api/v1/sync` | Ed25519 | ambil cursor ack + `server_time` |
| GET | `/api/v1/devices` | sesi | daftar fleet + snapshot terakhir |
| GET | `/api/v1/devices/{id}` | sesi | detail hardware/OS |
| GET | `/api/v1/metrics` | sesi | time-series + penanda `gaps` |
| GET | `/api/v1/alerts` | sesi | riwayat kejadian |
| GET | `/api/v1/stream` | sesi (cookie) | SSE realtime |
| GET | `/api/v1/export.xlsx` | sesi | unduh Excel (atau `202` job) |
| POST | `/api/v1/exports/preview` | sesi | hitung baris + estimasi ukuran |
| GET | `/api/v1/exports/{job}` | sesi | status + tautan unduh |
| POST | `/api/v1/admin/...` | admin/operator | token, revoke, user, retensi |

Contoh ingest:
```http
POST /api/v1/ingest
X-Device-Id: 4f1c…
X-Timestamp: 1765000012
X-Nonce: 9f2a…
X-Signature: 3b7c…
Content-Encoding: gzip

{"seq":128,"agent_time":1765000010,"samples":[{"ts":1765000010,"cpu_pct":23.4,…}]}
```

Balasan:
```json
{"ack_seq":128,"accepted":120,"duplicate":0,
 "server_time":1765000013,"next_poll_ms":30000,
 "config":{"interval_s":10,"batch_max":500,"retention_days":14}}
```

**Semantik penting:**
- `ack_seq` hanya maju sampai celah (gap) terisi. Batch di atas celah tetap diterima, tetapi belum di-ack.
- Seq sama dengan isi berbeda → `409 seq_conflict`; client wajib resync lewat `/sync`.
- Respons metrics menyertakan `gaps` supaya UI bisa membedakan "nol" dan "tidak ada data".
- Kode error standar: `401 bad_signature|replay_detected|clock_skew`, `409 seq_conflict`, `413 payload_too_large`, `422 schema_violation`, `429 rate_limited` (+ `Retry-After`), `503 server_busy`.

Status device: **online** bila `now − last_seen ≤ max(3×interval, 45 dtk)`, **stale** ≤ 10 menit, **offline** > 10 menit, **unknown** belum pernah kirim. Angka ini bisa diatur admin.

---

## 8. UI server

| Layar | Isi utama |
|---|---|
| **Dashboard** | 4 kartu (Total, Online, Stale, Offline) + banner alert + banner backfill; tabel device dengan CPU/RAM/disk/suhu, status, last seen; filter grup/status/OS; pencarian |
| **Device detail** | Header identitas + status + uptime; grafik CPU/RAM/disk/suhu (1j / 24j / 7h / 30h); 10 sampel terbaru; panel hardware/OS; toggle live |
| **Log / Alerts** | Timeline kejadian: offline > 5 mnt, disk > 90%, RAM > 90% selama 10 mnt, suhu > 85 °C, gap data, buffer penuh; filter tanggal/severity/device |
| **Reports** | Rentang tanggal + preset, multi-pilih device/grup, preview jumlah baris & estimasi ukuran, tombol **Download .xlsx**, daftar export terakhir |
| **Settings** | Token enroll (buat/cabut), user & role, retensi, ambang alert, zona waktu |

**Realtime:** SSE untuk dashboard dan device yang sedang dibuka. Event: `hello`, `metrics`, `status`, `alert`, `backfill_start/progress/done`, `ping` 20 detik. Reconnect pakai `Last-Event-ID` + backoff 1–30 detik; bila 8 kali gagal, UI pindah ke **polling 20–30 detik** dengan badge kuning `● Polling`, bukan diam-diam basi.

**Pembeda live vs historis** dibuat jelas: live = pill hijau berdenyut, garis solid, titik terakhir berdetak. Historis = pill netral, garis muted, tombol "Kembali ke live". Rentang > 1 jam otomatis mode historis (query REST), bukan stream.

**State wajib:** skeleton saat loading, kosong dengan CTA "Buat token", offline dengan metrik diredupkan + label "terakhir 12:41", gap sebagai garis putus, error koneksi dengan data terakhir tetap tampil, backfill dengan progress.

Detail lengkap + wireframe ASCII ada di [spesifikasi frontend](frontend-spec.md).

---

## 9. Laporan Excel

Satu file `.xlsx`, dibuat di server:

1. **Ringkasan** — satu baris per device: hostname, grup, OS, status, rata-rata & maks CPU/RAM/disk/suhu, uptime, jumlah sampel, jumlah gap, durasi offline, terakhir terlihat.
2. **Raw / 1m / 5m** — kolom `waktu_wib` (datetime asli), `waktu_utc`, device, hostname, metrik. Freeze header, autofilter, angka 1 desimal.
3. **Alert** — kejadian + durasi.
4. **Info** — parameter filter, waktu dibuat, versi aplikasi.

Aturan: `xlsxwriter` dengan `constant_memory=True`; ≤ 200.000 baris dibuat langsung dan dikirim; di atas itu jadi job latar dengan progress dan tautan unduh sekali pakai (file dihapus setelah 24 jam). Batas 1.000.000 baris per sheet (dipecah `Raw_1`, `Raw_2`, …), cap 2.000.000 baris per permintaan → `422 export_too_large` dengan saran persempit tanggal atau pakai resolusi 1m/5m. Estimasi 1 juta baris ≈ 40–60 MB, UI memberi peringatan sebelum membuat.

---

## 10. Fase, pemilik, estimasi

| Fase | Isi | Pemilik | Estimasi |
|---|---|---|---|
| **M0** | Repo, kontrak API, skema DB, config contoh, CI | Jojo | 0,5 hari |
| **M1** | Client: collector, spool segmen, enroll Ed25519, sender + backoff | Jojo | 3 hari |
| **M2** | Server: enroll, ingest idempoten, DB, rollup, purge, auth | Rasena | 4 hari |
| **M3** | UI: login, dashboard fleet, device detail, SSE, state | Raisha | 4 hari |
| **M4** | Alert + export Excel + preview + job async | Rasena + Raisha | 2 hari |
| **M5** | Installer Windows/Linux, service, code signing, dokumentasi | Jojo | 2 hari |
| **M6** | Hardening, load test, pilot 5 PC | Semua | 2 hari |

Total ±2,5 minggu kalau backend dan frontend paralel. Build client butuh Go terpasang di mesin build (`winget install GoLang.Go`); PC target tidak butuh apa pun.

**Prasyarat teknis yang sudah dicek di mesin ini:** Python 3.14, Node 24, Docker 29, Git 2.55 tersedia. Go belum terpasang, perlu ditambahkan untuk build client.

---

## 11. Uji terima (pilot)

- Server dimatikan 6 jam lalu dinyalakan: semua sampel masuk, nol duplikat, UI menandai catch-up dan selesai.
- Dua client mengirim batch yang sama: data tetap satu baris per `(device_id, ts)`.
- Client memakai < 25 MB RAM dan < 1% CPU rata-rata selama 24 jam.
- Install di PC baru < 2 menit tanpa restart; metrik pertama muncul < 30 detik.
- Token enroll bekas ditolak; device revoked langsung gagal kirim.
- Request dengan timestamp 10 menit lalu atau nonce yang dipakai ulang ditolak.
- Export 30 hari × 20 device terbuka di Excel tanpa rusak; file > 200 ribu baris menjadi job dan bisa diunduh.
- Dashboard tetap jujur saat stream mati: badge berubah ke Polling, bukan menampilkan angka basi sebagai live.

---

## 12. Risiko dan mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| PC di balik firewall/proxy ketat | Data tidak terkirim | Hanya butuh HTTPS keluar 443; dukung proxy sistem dan pinning |
| Jam PC tidak akurat | Urutan waktu kacau | Simpan `ts` client + `received_at` server; toleransi 300 dtk; tampilkan selisih |
| Backfill storm saat server hidup | Server lambat | Jitter, 1 batch/dtk/device, antrean adil, `503 + Retry-After` |
| SQLite terkunci saat import besar | UI lambat | WAL, writer tunggal, batch kecil, rollup terjadwal, jalur Postgres |
| Antivirus curiga pada client | Instalasi gagal | Binary ditandatangani, tidak ada perilaku mencurigakan, dokumentasi izin |
| Data sensitif (nama PC) | Privasi | Default minimal, retensi terbatas, RBAC + audit |
| Server mati lama > 7 hari | Data lama hilang | Buffer 7 hari + alert `buffer_overflow`; bisa dinaikkan ke 14 hari |

---

## 13. Yang perlu diputuskan pemilik

1. Jumlah PC dan OS-nya (Windows saja atau campur Linux?).
2. Jaringan: satu LAN kantor, banyak cabang, atau lewat internet?
3. Apakah nama user yang login perlu dicatat? (default: tidak)
4. Server: PC kantor, VPS kecil, atau Docker di NAS?
5. Ambang alert yang diinginkan (disk penuh, suhu, offline berapa lama).

Selama belum dijawab, rencana memakai default: 50 PC Windows, satu LAN, tanpa nama user, server 2 vCPU/2 GB, alert disk > 90%, suhu > 85 °C, offline > 5 menit.
