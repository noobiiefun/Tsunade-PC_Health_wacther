# Tsunade · PC Health Watcher

> **Katsuyu memantau dari lapangan, Tsunade yang mencatat dan menyimpulkan.**

Monitoring kesehatan PC untuk jaringan kecil: satu service ringan di setiap PC, satu server yang boleh mati kapan saja, dashboard realtime, riwayat, dan laporan Excel berisi seluruh device.

Terinspirasi **Tsunade**, ninja medis di Naruto yang jarang terlihat di garis depan tetapi memegang peran paling menentukan: menjaga kondisi para ninja lain agar tetap hidup. Di proyek ini perannya diambil alih server. Sementara **Katsuyu**, hewan kuchiyose milik Tsunade yang bisa memecah diri menjadi banyak bagian untuk menempel, memantau, dan menyelamatkan para ninja di lapangan, jadi nama client: dia yang menyebar ke tiap PC, memantau kondisi dari dekat, lalu melapor.

Nama folder repo (`Tsunade-PC_Health_wacther`) sengaja dibiarkan apa adanya. Nama produk yang dipakai di dokumen: **Tsunade PC Health Watcher**.

---

## Kenapa desainnya seperti ini

Kebanyakan monitoring berasumsi server selalu menyala. Di jaringan kecil, asumsi itu mahal: server bisa dimatikan malam hari, PC bisa hilang jaringan berhari-hari, dan justru di saat itulah data paling dibutuhkan.

Karena itu arah datanya dibalik: **server tidak pernah menghubungi PC**. Katsuyu yang menyimpan metrik secara lokal, lalu mengirim sendiri saat Tsunade hidup. Server mati bukan kegagalan, hanya jeda.

| Masalah | Jawaban |
|---|---|
| Server mati semalaman | Katsuyu menyimpan sampel di spool lokal (7 hari / 100 ribu sampel) dan mengirim saat server kembali |
| Kiriman dobel setelah reconnect | Unik per `(device_id, seq)` dan `(device_id, ts)`, `INSERT ... ON CONFLICT DO NOTHING` |
| Data telat bercampur data baru | UI menandai jendela **backfill** dan membedakan garis live vs historis |
| PC di jaringan berbeda | Cukup HTTPS keluar; tanpa port masuk, tanpa VPN wajib |
| Laporan diminta atasan | Export `.xlsx` dengan sheet Ringkasan, Raw, Alert, Info |

```mermaid
flowchart LR
  subgraph PC["PC pengguna"]
    C["Katsuyu (service)"] --> S["Spool lokal<br/>7 hari / 100k sampel"]
  end
  S -- "batch + tanda tangan<br/>saat server hidup" --> A["Tsunade API"]
  A --> D[("SQLite WAL<br/>raw → 1m → 5m")]
  D --> W["Web dashboard<br/>SSE + riwayat"]
  D --> X["Export .xlsx"]
  A -. "ack_seq" .-> S
```

---

## Dua pemeran

### Katsuyu · client

Service kecil di tiap PC (Windows service / systemd), satu binary Go tanpa runtime tambahan.

- Sampel tiap 10 detik: `cpu_pct`, `mem_pct`, `disk_pct`, `net_rx/tx`, `temp_c` (opsional), `load1`, `uptime_s`.
- RAM < 25 MB, binary ±9 MB, tidak ada dependensi.
- Menulis ke spool file kecil, bukan database; data lama dibuang otomatis setelah 7 hari.
- Kirim batch 500–1000 sampel, simpan `ack_seq`, hapus yang sudah di-ack. Putus di tengah jalan aman: kirim ulang tidak menggandakan data.
- Identitas: keypair **Ed25519** dibuat di PC (private key di DPAPI / file mode 600), server hanya menyimpan public key.

### Tsunade · server

FastAPI + SQLite WAL dalam satu VM kecil (2 vCPU / 2 GB), dengan jalur naik ke Postgres tanpa mengubah API.

- Enroll token sekali pakai, tanda tangan request + nonce anti-replay, TLS wajib.
- Ingest idempoten, rollup otomatis 10 dtk → 1 mnt → 5 mnt, retensi berlapis.
- SSE untuk dashboard realtime, turun otomatis ke polling saat koneksi bermasalah.
- Export Excel asinkron untuk data besar.

### Dashboard · web

React + Vite + Tailwind + Recharts, bahasa Indonesia, WIB.

- **Fleet**: kartu Total/Online/Stale/Offline, tabel device, pencarian, filter grup.
- **Detail device**: grafik CPU/RAM/disk/suhu untuk rentang 1 jam, 24 jam, 7 hari, 30 hari.
- **Alerts**: riwayat kejadian (offline, CPU tinggi, disk hampir penuh, gap data).
- **Reports**: pilih tanggal dan device, lihat perkiraan jumlah baris, unduh `.xlsx`.
- **Settings**: token enroll, user & role, retensi.

Status device konsisten di semua layar:

| Status | Aturan | Tampilan |
|---|---|---|
| Online | `now - last_seen <= 3 x interval` | hijau, titik berdenyut |
| Stale | `<= 10 menit` | kuning, ikon jam |
| Offline | lebih dari itu / di-revoke | abu-abu, metrik diredupkan |
| Unknown | belum pernah kirim sampel | tanda tanya |

---

## Arsitektur singkat

```
tsunade/
  client/     Katsuyu: collector, spool, sender, installer (Go)
  server/     Tsunade: enroll, ingest, metrics, alerts, export (FastAPI)
  web/        Dashboard: fleet, detail, reports, settings (React + Vite)
  docs/       Spesifikasi backend, frontend, dan rencana induk
  deploy/     Caddyfile, systemd, installer Windows, docker-compose
```

Prinsip yang tidak boleh dilanggar saat menulis kode:

1. **Idempoten di mana-mana.** Kirim ulang batch harus selalu aman.
2. **Server tidak boleh butuh koneksi ke PC.** Arah selalu PC → server.
3. **Waktu UTC di database, WIB di layar.** Tidak ada `datetime.now()` tanpa zona.
4. **Angka tanpa waktu tidak ditampilkan.** Setiap metrik membawa `last_seen`.
5. **Gagal dengan jelas.** Error koneksi, data telat, dan gap harus terlihat, bukan disembunyikan.

---

## Dokumentasi

| Dokumen | Isi |
|---|---|
| [PLAN.md](docs/PLAN.md) | Rencana induk: arsitektur, alur offline/backfill, keamanan, instalasi, fase, uji terima |
| [docs/backend-spec.md](docs/backend-spec.md) | Skema DB, kontrak API, auth Ed25519, retensi, export Excel, batas skala |
| [docs/frontend-spec.md](docs/frontend-spec.md) | Layar, wireframe, SSE, state, performa, aksesibilitas |

## Mulai mengembangkan

Saat ini repo berisi rencana dan spesifikasi; kode menyusul pada M0. Prasyarat di mesin pengembang:

- Go 1.22+ (`winget install GoLang.Go`) hanya untuk build client; PC target tidak butuh apa pun.
- Python 3.11+ dan Node 20+ untuk server dan web.

```bash
# target setelah M0
git clone https://github.com/noobiiefun/Tsunade-PC_Health_wacther.git
cd Tsunade-PC_Health_wacther
cp .env.example .env        # isi master key + admin awal
docker compose up -d        # server + caddy
```

Build client di Windows:

```powershell
cd client
go build -trimpath -ldflags "-s -w" -o katsuyu.exe ./cmd/katsuyu
.\katsuyu.exe enroll --server https://health.local --token <TOKEN>
```

Data uji cepat (setelah server hidup): satu device, 10 sampel/menit, rentang 24 jam, lalu cek grafik dan export.

## Batas yang realistis

SQLite nyaman sampai **±100 PC @10 detik** atau **±300 PC @30 detik**. Naik ke Postgres 16 saat device lebih banyak, database melewati 10 GB, atau butuh lebih dari satu node. API tidak berubah, hanya lapisan repository.

Retensi default: raw 14 hari, rollup 1 menit 120 hari, rollup 5 menit 730 hari. Semua bisa diubah di Settings.

## Keamanan

- Enroll token 32 byte, hash SHA-256, sekali pakai, kedaluwarsa 24 jam.
- Tanda tangan Ed25519 atas method, path, timestamp, nonce, dan hash body; skew ±5 menit; nonce ditolak jika berulang.
- TLS 1.2+ di reverse proxy, HSTS, rate limit per device dan per user.
- Role `viewer` / `operator` / `admin`, audit log untuk aksi admin.
- Rahasia tidak pernah masuk repo; `.env` diabaikan sejak commit pertama.

## Peta jalan

| Fase | Isi | Status |
|---|---|---|
| M0 | Repo, kontrak OpenAPI, skema DB, config contoh, `.gitignore` | sedang dikerjakan |
| M1 | Katsuyu: collector, spool, enroll, sender | rencana |
| M2 | Tsunade: ingest, rollup, auth, query | rencana |
| M3 | Dashboard: fleet, detail, realtime | rencana |
| M4 | Alert, riwayat kejadian, settings | rencana |
| M5 | Export Excel, retensi, backup | rencana |
| M6 | Installer, pilot 5 PC, uji terima | rencana |

## Lisensi

Belum ditentukan.
