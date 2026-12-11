# Spesifikasi Frontend — Tsunade v1

**Pemilik:** Raisha (frontend) · **Diselaraskan:** Jojo Jontoru · **Server:** Tsunade
**Penyesuaian:** ambang status disamakan dengan backend, auth SSE memakai cookie sesi, path API memakai prefix `/api/v1`.

---

## 1. Daftar layar

| Layar | Rute | Isi utama | Aksi |
|---|---|---|---|
| **Dashboard fleet** | `/` | 4 kartu ringkas (Total, Online, Stale, Offline) + banner alert + banner backfill; tabel device: nama, status, CPU/RAM/disk/temp, last seen, grup | cari/filter (status, grup, OS), sort kolom, pilih baris, refresh manual |
| **Device detail** | `/d/:id` | Header identitas + status + uptime; grafik time-series CPU/RAM/disk/temp dengan rentang **1j / 24j / 7h / 30h**; tabel 10 sampel terbaru; panel hardware/OS (hostname, OS+versi, CPU model/core, RAM total, disk, IP, agent versi, waktu enroll) | ganti rentang/metrik, toggle live, buka riwayat penuh, copy device ID |
| **Alerts / Riwayat** | `/alerts` | Timeline kejadian: device, tipe (offline, CPU>90%, RAM>90%, disk>90%, suhu>85 °C, gap data, agent error), mulai/selesai, durasi, severity | filter tanggal/severity/device, acknowledge (opsional), tautan ke device |
| **Reports / Export** | `/reports` | Preset rentang (hari ini / 7h / 30h / kustom), multi-select device atau grup, pilihan isi (ringkasan saja / ringkasan + raw), **preview jumlah baris + estimasi ukuran**, riwayat export | **Download .xlsx**, batalkan job, unduh ulang hasil |
| **Settings** | `/settings` | Tab Device & Token (buat token sekali pakai, tampil 1x + copy, daftar/revoke), User & Role (admin/operator/viewer, reset password), Retensi, Server (zona waktu, interval, ambang alert) | simpan, revoke, regenerate token |
| **Login** | `/login` | form + error inline, kolom TOTP bila aktif | — |

**Aturan status (dipakai konsisten di semua layar):**
- **Online:** `last_seen ≤ max(3 × interval, 45 dtk)`.
- **Stale:** ≤ 10 menit (data ada tapi telat).
- **Offline:** > 10 menit, atau device di-revoke.
- **Unknown:** belum pernah mengirim sampel.

---

## 2. Wireframe ASCII

**Dashboard fleet**
```
┌──────────────────────────────────────────────────────────────────────────────┐
│ PC Health · Fleet         [🔍 Cari device…]        ⟳ 12 dtk   ◐ admin    ⚙  │
├──────────────────────────────────────────────────────────────────────────────┤
│ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐   ⚠ 3 alert aktif  [Lihat]  │
│ │ 42      │ │ 31      │ │ 6       │ │ 5       │                              │
│ │ Total   │ │ Online  │ │ Stale   │ │ Offline │                              │
│ └─────────┘ └─────────┘ └─────────┘ └─────────┘                              │
├──────────────────────────────────────────────────────────────────────────────┤
│ ⚠ Backfill: 4 device mengirim data tertunda · 12.480 sampel  ▓▓▓▓▓▓░░ 62%  ✕ │
├──────────────────────────────────────────────────────────────────────────────┤
│ Device ▲        Status      CPU     RAM     Disk    Temp   Last seen   Aksi │
│ ──────────────────────────────────────────────────────────────────────────── │
│ WS-DEV-01    ● ONLINE      23%     61%     72%     58°C   3 dtk lalu   Lihat │
│ WS-DEV-02    ● ONLINE      81% ▁▃▅ 88%     91%     74°C   8 dtk lalu   Lihat │
│ WS-DEV-03    ◐ STALE       12%     44%     51%      —     6 mnt lalu   Lihat │
│ WS-DEV-04    ○ OFFLINE      —       —       —       —     2 jam lalu   Lihat │
│ WS-DEV-05    ● ONLINE      47%     72%     63%     61°C   11 dtk lalu  Lihat │
│ … 37 baris lain (virtualized)                                                │
├──────────────────────────────────────────────────────────────────────────────┤
│ 1–25 dari 42            [ ‹ ] 1 2 [ › ]        ● Live · update 3 dtk lalu    │
└──────────────────────────────────────────────────────────────────────────────┘
```

**Device detail**
```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ‹ Fleet   WS-DEV-02   ● ONLINE      Win 11 Pro · i7-12700 · 32 GB · 1 TB NVMe│
│ Last seen 8 dtk · Uptime 12h 04m · 192.168.1.24 · agent v1.2.0        [⋯]   │
├──────────────────────────────────────────────────────────────────────────────┤
│ Rentang:  (1j) [24j]  7h  30h      Metrik: ☑CPU ☑RAM ☑Disk ☐Temp    ● live  │
├──────────────────────────────────────────────────────────────────────────────┤
│ 100% ┤                              ╭─╮                                      │
│  75% ┤        ╭──╮      ╭───────────╯ ╰──╮          ░░░░░░░░  ← backfill     │
│  50% ┤───╮────╯  ╰──────╯   ░░░░░░░░░░     ╰────────░░░░░░░░     (arsir)     │
│  25% ┤   ╰──╮                                                               │
│   0% └──────┴───────┴──────────┴──────────┴──────────┴───────────           │
│      12:00      12:15       12:30       12:45       13:00                   │
│      ▲ 12:37 · CPU 68% · RAM 74% · Disk 91% · Temp 74°C                     │
├──────────────────────────────────────────────────────────────────────────────┤
│ Sampel terbaru (10)                                       [ Lihat semua ]    │
│ Waktu        CPU   RAM   Disk  Temp   Sumber                                 │
│ 12:58:40     81%   88%   91%   74°C   live                                   │
│ 12:58:30     79%   88%   91%   73°C   live                                   │
│ 12:58:20     —     —     —     —      gap (klien offline 2 mnt)              │
├──────────────────────────────────────────────────────────────────────────────┤
│ Hardware & OS: CPU 12C/20T · RAM 32 GB (18 GB terpakai) · Disk 1 TB (91%)    │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Realtime: SSE + fallback poll

**Pilihan: SSE, bukan WebSocket.**
- Kebutuhan hanya server → client, jadi SSE cukup: satu koneksi HTTP, auto-reconnect bawaan `EventSource`, lolos proxy tanpa upgrade, hemat memori server walau banyak tab.
- WebSocket hanya bila nanti butuh perintah dua arah (remote action), dan itu tidak ada di v1.
- Endpoint: `GET /api/v1/stream?scope=fleet` dan `GET /api/v1/stream?device=<id>&metrics=cpu,ram,disk,temp`. Auth lewat cookie sesi `HttpOnly` (bukan token di query).

**Event:**

| Event | Isi | Efek UI |
|---|---|---|
| `hello` | server time, versi, `stream_epoch` | set jam acuan, mulai heartbeat |
| `metrics` | `{device_id, ts, cpu, ram, disk, temp, seq}` | update baris/kartu + titik grafik (throttle render 1 Hz) |
| `status` | `{device_id, state, last_seen}` | ubah badge, counter kartu |
| `alert` | kejadian baru/selesai | toast ringan + badge alert |
| `backfill_start` | `{devices, samples_est, window}` | tampil banner catch-up + progress |
| `backfill_progress` | `{done, total}` | progress bar, maks 4x/dtk |
| `backfill_done` | `{devices, samples, gaps}` | banner "Selesai", refresh query rentang aktif |
| `resync` | cursor kedaluwarsa | query REST penuh untuk rentang aktif |
| `ping` | tiap 20 dtk | reset timer deteksi stream mati |

**Reconnect:**
1. `EventSource` putus → backoff eksponensial 1s, 2s, 4s … cap 30s + jitter ±20%; maksimal 8 percobaan lalu mode `poll`.
2. Kirim `Last-Event-ID` otomatis; server replay event sejak cursor. Bila cursor kedaluwarsa, server kirim `resync` → query REST penuh, jangan menebak.
3. Deteksi stream "hidup tapi beku": tidak ada event/ping > 45 dtk → tutup paksa, reconnect.
4. `visibilitychange`/`offline`: tab tersembunyi → tutup stream; aktif lagi → reconnect + query catch-up sekali.
5. Saat stream mati: tabel tetap jalan dengan **poll 20–30 dtk**, badge berubah `● Polling` (kuning), bukan diam-diam basi.

**Catch-up / backfill setelah server baru hidup:**
- Banner: *"Server baru aktif. 4 device mengirim 12.480 sampel tertunda (12:00–13:00)."* dengan progress.
- Chart menandai window backfill dengan **pita arsir abu-abu** + label "backfill"; tooltip menandai `source: buffer`.
- Dedupe di client dengan kunci `device_id + ts`, jadi replay tidak menggandakan titik.
- Setelah `backfill_done`, refetch ringkasan rentang agar agregat (min/max/avg) ikut benar.

```mermaid
stateDiagram-v2
  [*] --> Live
  Live --> Reconnect: stream putus
  Reconnect --> Live: sukses + Last-Event-ID
  Reconnect --> Polling: 8x gagal
  Polling --> Live: online / manual retry
  Live --> Backfill: backfill_start
  Backfill --> Live: backfill_done
```

---

## 4. State wajib

| State | Tampilan | Copy |
|---|---|---|
| Loading awal | skeleton kartu + 8 baris tabel shimmer, chart placeholder | tanpa spinner full page |
| Kosong (belum ada device) | ilustrasi + CTA | "Belum ada device. Buat token enroll lalu jalankan agent di PC." + tombol **Buat token** |
| Kosong (filter) | ikon + reset | "Tidak ada device yang cocok. [Reset filter]" |
| Offline | badge abu-abu `○ OFFLINE`, metrik terakhir diberi label "terakhir 12:41" dan diredupkan 60%, chart berhenti di titik terakhir (tanpa interpolasi) | "Device tidak mengirim data sejak 2 jam lalu." |
| Stale | badge kuning `◐ STALE` + ikon jam, tooltip "data telat 6 mnt" | "Data terakhir 6 menit lalu, mungkin telat." |
| Gap data | garis putus + area bergaris pada sumbu waktu, tooltip "tidak ada data" | legend "gap data" |
| Error koneksi | banner atas, konten terakhir tetap tampil dengan label "data per 12:58" | "Koneksi ke server terputus. Mencoba lagi… [Coba sekarang]" |
| Error server (5xx) | panel error + request ID, tombol retry | "Server gagal memuat data." |
| Backfill | banner info + progress + tombol tutup | lihat §3 |
| Export berjalan | tombol jadi progress, preview dikunci | "Menyiapkan 148.320 baris…" |

**Live vs historis harus beda jelas, bukan cuma warna:**
- Live: pill hijau berdenyut `● LIVE`, garis solid, titik terakhir + "8 dtk lalu" yang berdetak.
- Historis: pill netral `HISTORIS 12:00–13:00`, garis muted, tanpa denyut, ada tombol "Kembali ke live".
- Rentang > 1 jam otomatis historis (query REST), bukan stream.
- Selalu tampilkan jam server + "diperbarui X lalu"; jangan tampilkan angka tanpa waktu.

---

## 5. Stack dan struktur

React 18 + Vite + TypeScript + Tailwind + Recharts + TanStack Query + TanStack Virtual + Zustand (hanya state UI/stream) + React Router. Form: react-hook-form + zod. Tanggal: date-fns. Tanpa UI kit berat.

```
src/
  app/            router, layout, providers, ErrorBoundary
  lib/            api.ts (fetch+zod), sse.ts (reconnect/cursor), format.ts, status.ts
  stores/         streamStore.ts (cursor, live/polling, backfill)
  components/
    ui/           Badge, Card, Table, Skeleton, Banner, EmptyState, ConfirmDialog
    charts/       MetricChart, RangePicker, TimeAxis, Legend, ChartTableFallback
    device/       StatusBadge, MetricBar, DeviceTable, DeviceRow, DeviceHeader, SampleTable
    fleet/        SummaryCards, FleetFilters, BackfillBanner, ConnectionPill
    export/       ExportForm, RowPreview, ExportJobList
  pages/          Dashboard, DeviceDetail, Alerts, Reports, Settings, Login
```

Aliran data: satu `EventSource` per tab di `streamStore` (bukan per komponen); komponen berlangganan selector sempit (`useDeviceMetric(id)`), jadi satu update tidak me-render 500 baris. REST via TanStack Query dengan `staleTime` per jenis (device list 15 dtk, metrics historis 5 mnt).

---

## 6. Aturan performa

- **Downsample:** server mengembalikan `step` sesuai rentang (1j → 10 dtk, 24j → 1 mnt, 7h → 5 mnt, 30h → 15 mnt). Target ≤ 800 titik/seri. Bila tetap > 1.200, LTTB di client. Jangan kirim raw 10 dtk untuk 30 hari.
- **Render:** batch update stream dengan `requestAnimationFrame`, maksimal 1 render/dtk walau sampel 10 dtk; chart `isAnimationActive={false}` saat live.
- **Tabel:** virtualisasi > 100 baris (TanStack Virtual), `React.memo` per baris, angka `tabular-nums`, tanpa layout shift.
- **Poll vs push:** push untuk fleet + device yang dibuka; poll 20–30 dtk hanya saat stream mati, tab tersembunyi, atau halaman Alerts/Reports.
- **Jaringan:** pause semua timer saat `document.hidden`; `AbortController` saat ganti rentang; cache chart per `device+range+step` (stale-while-revalidate).
- **Export:** preview count di-debounce 400 ms; > 200k baris tampilkan peringatan + saran perkecil rentang; job async dengan progress, unduh lewat tautan sekali pakai.
- Budget: JS awal < 200 KB gzip, LCP < 2,5 dtk di LAN, maksimal 4 seri per chart.

---

## 7. Aksesibilitas dan responsif

- Status tidak boleh hanya warna: ikon + teks (`● ONLINE`), kontras ≥ 4,5:1, badge punya `aria-label` lengkap.
- Tabel semantik, `th scope`, sort via `aria-sort`, fokus baris terlihat, Enter membuka detail. Chart punya alternatif tabel (`ChartTableFallback`, toggle "Lihat sebagai tabel") + `aria-describedby` ringkasan tren.
- Perubahan status diumumkan lewat `aria-live="polite"` yang di-throttle (maks 1 pesan/10 dtk), bukan tiap sampel.
- Form: label eksplisit, error di dekat field + `aria-invalid`; token enroll bisa di-copy dengan tombol dan teks.
- `prefers-reduced-motion`: matikan denyut LIVE dan animasi chart.
- Keyboard: skip link, urutan fokus logis, dialog export terperangkap fokus + Esc.
- Responsif (< 768 px): kartu ringkas 2×2, tabel jadi daftar kartu (nama + badge + 3 metrik + last seen), filter jadi bottom sheet, grafik 220 px dengan 2 metrik default (CPU/RAM), aksi jadi sticky bottom bar; target sentuh ≥ 44 px.

---

## 8. Kontrak UI ke API

`GET /api/v1/devices?status=&group=&q=&page=` · `GET /api/v1/devices/:id` · `GET /api/v1/metrics?device_ids=&from=&to=&resolution=&fields=` · `GET /api/v1/devices/:id/samples?limit=10` · `GET /api/v1/alerts?from=&to=&severity=&device=` · `POST /api/v1/exports/preview` `{from,to,deviceIds,includeRaw}` → `{rows,bytes}` · `POST /api/v1/exports` → `{jobId}` · `GET /api/v1/exports/:jobId` → `{state,url,rows}` · `GET /api/v1/stream` (SSE, cookie sesi) · CRUD token/user/retensi.

Semua waktu dikirim UTC (ISO 8601) dan ditampilkan di zona waktu user; persen dibulatkan 0 desimal, suhu 1 desimal.
