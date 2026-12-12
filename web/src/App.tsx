import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Clock,
  Download,
  Monitor,
  Palette,
  Search,
  Server,
  X,
} from 'lucide-react';
import {
  MOCK_ALERTS,
  MOCK_DEVICES,
  AlertItem,
  DeviceItem,
  DeviceStatus,
} from './data/mockFleet';
import { THEMES, ThemeId } from './themes';
import { DetailChart, Sparkline } from './components/MiniChart';
import { checkServer, ServerLink } from './api';

type TabId = 'fleet' | 'alerts' | 'export' | 'settings';

const STATUS_META: Record<
  DeviceStatus,
  { label: string; color: string; symbol: string }
> = {
  online: { label: 'ONLINE', color: 'var(--online)', symbol: '●' },
  stale: { label: 'TELAT', color: 'var(--stale)', symbol: '◐' },
  offline: { label: 'OFFLINE', color: 'var(--offline)', symbol: '○' },
};

export function App() {
  const [theme, setTheme] = useState<ThemeId>(() => {
    const saved = localStorage.getItem('tsunade-theme') as ThemeId | null;
    return saved && THEMES.some((t) => t.id === saved) ? saved : 'sage';
  });
  const [tab, setTab] = useState<TabId>('fleet');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DeviceStatus>('all');
  const [selectedDevice, setSelectedDevice] = useState<DeviceItem | null>(null);
  const [devices, setDevices] = useState<DeviceItem[]>(MOCK_DEVICES);
  const [alerts, setAlerts] = useState<AlertItem[]>(MOCK_ALERTS);
  const [live, setLive] = useState(false);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const res = await fetch('/api/v1/fleet');
        if (!res.ok) return;
        const data = await res.json();
        if (stop) return;
        setDevices(data.devices ?? []);
        setAlerts(data.alerts ?? []);
        setLive(true);
      } catch {
        if (!stop) setLive(false);
      }
    };
    load();
    const timer = window.setInterval(load, 10000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, []);
  const [server, setServer] = useState<ServerLink>({ state: 'checking' });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('tsunade-theme', theme);
  }, [theme]);

  useEffect(() => {
    let stop = false;
    const tick = () => {
      checkServer().then((next) => {
        if (!stop) setServer(next);
      });
    };
    tick();
    const id = window.setInterval(tick, 10000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, []);

  const counts = useMemo(() => {
    return {
      total: devices.length,
      online: devices.filter((d) => d.status === 'online').length,
      stale: devices.filter((d) => d.status === 'stale').length,
      offline: devices.filter((d) => d.status === 'offline').length,
    };
  }, [devices]);

  const filteredDevices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return devices.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.hostname.toLowerCase().includes(q) ||
        d.group.toLowerCase().includes(q) ||
        d.ip.toLowerCase().includes(q)
      );
    });
  }, [devices, query, statusFilter]);

  const cycleTheme = () => {
    const idx = THEMES.findIndex((t) => t.id === theme);
    const next = THEMES[(idx + 1) % THEMES.length];
    setTheme(next.id);
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <header
        style={{
          background: 'var(--surface)',
          borderBottom: '1px solid var(--border)',
          position: 'sticky',
          top: 0,
          zIndex: 20,
        }}
      >
        <div
          style={{
            maxWidth: 1160,
            margin: '0 auto',
            padding: '12px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <Activity size={18} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15, letterSpacing: '-0.01em' }}>
                Tsunade · PC Health Watcher
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {server.state === 'up'
                  ? `Terhubung ke ${server.service} ${server.version} · ${server.env}${server.ready ? '' : ' · database belum siap'}`
                  : server.state === 'checking'
                    ? 'Mengecek server Tsunade…'
                    : 'Server belum jalan · daftar PC masih contoh'}
              </div>
            </div>
          </div>

          <nav style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {(
              [
                ['fleet', 'Fleet', Monitor],
                ['alerts', `Alerts (${alerts.length})`, Bell],
                ['export', 'Export', Download],
                ['settings', 'Tema & Server', Palette],
              ] as const
            ).map(([id, label, Icon]) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 12px',
                    borderRadius: 8,
                    border: '1px solid',
                    borderColor: active ? 'var(--accent)' : 'transparent',
                    background: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                    fontWeight: active ? 600 : 500,
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  <Icon size={15} />
                  {label}
                </button>
              );
            })}

            <button
              onClick={cycleTheme}
              title="Ganti tema server"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 11px',
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--surface-alt)',
                color: 'var(--text)',
                fontSize: 12,
                fontWeight: 500,
                cursor: 'pointer',
                marginLeft: 4,
              }}
            >
              <Palette size={14} />
              {THEMES.find((t) => t.id === theme)?.name}
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main
        style={{
          maxWidth: 1160,
          width: '100%',
          margin: '0 auto',
          padding: '22px 20px 40px',
          flex: 1,
        }}
      >
        {tab === 'fleet' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Summary Cards */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: 12,
              }}
            >
              {[
                { label: 'Total PC', value: counts.total, color: 'var(--text)' },
                { label: 'Online', value: counts.online, color: 'var(--online)' },
                { label: 'Telat (Stale)', value: counts.stale, color: 'var(--stale)' },
                { label: 'Offline', value: counts.offline, color: 'var(--offline)' },
              ].map((card) => (
                <div
                  key={card.label}
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 12,
                    padding: '14px 16px',
                    boxShadow: 'var(--shadow)',
                  }}
                >
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>
                    {card.label}
                  </div>
                  <div
                    className="tabular-nums"
                    style={{
                      fontSize: 26,
                      fontWeight: 700,
                      color: card.color,
                      marginTop: 4,
                    }}
                  >
                    {card.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Alert Banner */}
            <div
              style={{
                background: 'var(--warn-soft)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '10px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                fontSize: 13,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={16} color="var(--stale)" />
                <span>
                  <strong>{alerts.length} perhatian aktif.</strong>{' '}
                  {alerts[0] ? `${alerts[0].hostname}: ${alerts[0].message}` : 'Tidak ada kejadian.'}
                </span>
              </div>
              <button
                onClick={() => setTab('alerts')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--accent)',
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                Lihat Alerts →
              </button>
            </div>

            {/* Filter & Search */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 340 }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 11,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                  }}
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari hostname, grup, atau IP..."
                  style={{
                    width: '100%',
                    padding: '8px 12px 8px 34px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    color: 'var(--text)',
                    fontSize: 13,
                    outline: 'none',
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['all', 'online', 'stale', 'offline'] as const).map((st) => {
                  const active = statusFilter === st;
                  const label =
                    st === 'all' ? 'Semua' : STATUS_META[st].label;
                  return (
                    <button
                      key={st}
                      onClick={() => setStatusFilter(st)}
                      style={{
                        padding: '6px 11px',
                        borderRadius: 8,
                        border: '1px solid',
                        borderColor: active ? 'var(--accent)' : 'var(--border)',
                        background: active ? 'var(--accent-soft)' : 'var(--surface)',
                        color: active ? 'var(--accent)' : 'var(--text-muted)',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Fleet Table */}
            <div
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 12,
                overflowX: 'auto',
                boxShadow: 'var(--shadow)',
              }}
            >
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: 13,
                  textAlign: 'left',
                }}
              >
                <thead>
                  <tr
                    style={{
                      borderBottom: '1px solid var(--border)',
                      color: 'var(--text-muted)',
                      fontSize: 12,
                    }}
                  >
                    <th style={{ padding: '11px 14px' }}>PC / Grup</th>
                    <th style={{ padding: '11px 14px' }}>Status</th>
                    <th style={{ padding: '11px 14px' }}>CPU</th>
                    <th style={{ padding: '11px 14px' }}>RAM</th>
                    <th style={{ padding: '11px 14px' }}>Disk</th>
                    <th style={{ padding: '11px 14px' }}>Suhu</th>
                    <th style={{ padding: '11px 14px' }}>Terakhir Lapor</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDevices.map((d) => {
                    const meta = STATUS_META[d.status];
                    const dimmed = d.status === 'offline' ? 0.55 : 1;
                    return (
                      <tr
                        key={d.id}
                        onClick={() => setSelectedDevice(d)}
                        style={{
                          borderBottom: '1px solid var(--border)',
                          cursor: 'pointer',
                          opacity: dimmed,
                        }}
                      >
                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ fontWeight: 600 }}>{d.hostname}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {d.group} · {d.ip}
                          </div>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: 11,
                              fontWeight: 700,
                              color: meta.color,
                            }}
                          >
                            <span className={d.status === 'online' ? 'live-dot' : undefined}>
                              {meta.symbol}
                            </span>
                            {meta.label}
                          </span>
                        </td>
                        <td className="tabular-nums" style={{ padding: '12px 14px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span>{d.cpu !== null ? `${d.cpu}%` : '—'}</span>
                            <Sparkline values={d.history.map((h) => h.cpu)} />
                          </div>
                        </td>
                        <td className="tabular-nums" style={{ padding: '12px 14px' }}>
                          {d.ram !== null ? `${d.ram}%` : '—'}
                        </td>
                        <td
                          className="tabular-nums"
                          style={{
                            padding: '12px 14px',
                            color: d.disk !== null && d.disk >= 90 ? 'var(--danger)' : undefined,
                            fontWeight: d.disk !== null && d.disk >= 90 ? 700 : undefined,
                          }}
                        >
                          {d.disk !== null ? `${d.disk}%` : '—'}
                        </td>
                        <td className="tabular-nums" style={{ padding: '12px 14px' }}>
                          {d.temp !== null ? `${d.temp.toFixed(1)}°C` : '—'}
                        </td>
                        <td style={{ padding: '12px 14px', color: 'var(--text-muted)' }}>
                          <div>{d.lastSeen}</div>
                          <div style={{ fontSize: 11 }}>{d.lastSeenLabel}</div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredDevices.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}
                      >
                        Tidak ada PC yang cocok dengan pencarian.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'alerts' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Riwayat Kejadian & Alerts</h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              {live
                ? 'Kejadian dari data yang Katsuyu kirim ke Tsunade.'
                : 'Server belum hidup, daftar ini kosong.'}
            </p>
            {alerts.map((a) => (
              <div
                key={a.id}
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderLeft: `4px solid ${
                    a.severity === 'critical' ? 'var(--danger)' : 'var(--stale)'
                  }`,
                  borderRadius: 10,
                  padding: '14px 16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>
                    {a.hostname} · {a.type}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
                    {a.message}
                  </div>
                </div>
                <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--text-muted)' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Clock size={13} /> Mulai {a.startedAt}
                  </div>
                  <div>Durasi: {a.duration}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'export' && (
          <div
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: 20,
              maxWidth: 540,
              boxShadow: 'var(--shadow)',
            }}
          >
            <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>Export Laporan Excel (.xlsx)</h2>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-muted)' }}>
              Unduh ringkasan kesehatan seluruh PC dan data historis. (Aktif setelah terhubung ke
              backend Tsunade.)
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontWeight: 600 }}>Rentang Waktu</span>
                <select
                  defaultValue="24h"
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    background: 'var(--bg)',
                    color: 'var(--text)',
                  }}
                >
                  <option value="24h">24 Jam Terakhir</option>
                  <option value="7d">7 Hari Terakhir</option>
                  <option value="30d">30 Hari Terakhir</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontWeight: 600 }}>Grup PC</span>
                <select
                  defaultValue="all"
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    background: 'var(--bg)',
                    color: 'var(--text)',
                  }}
                >
                  <option value="all">Semua Grup (6 PC)</option>
                  <option value="Keuangan">Keuangan</option>
                  <option value="Operasional">Operasional</option>
                  <option value="Kreatif">Kreatif</option>
                </select>
              </label>

              <div
                style={{
                  background: 'var(--surface-alt)',
                  padding: '10px 12px',
                  borderRadius: 8,
                  fontSize: 12,
                  color: 'var(--text-muted)',
                }}
              >
                Perkiraan isi: <strong>~51.840 baris</strong> (sheet Ringkasan + Raw + Alert).
              </div>

              <button
                disabled
                style={{
                  marginTop: 4,
                  padding: '10px 14px',
                  borderRadius: 8,
                  border: 'none',
                  background: 'var(--accent)',
                  color: '#ffffff',
                  fontWeight: 600,
                  opacity: 0.65,
                  cursor: 'not-allowed',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Download size={16} />
                Download .xlsx (Menunggu Backend)
              </button>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div>
              <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>Tema Dashboard Server</h2>
              <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-muted)' }}>
                Pilih tampilan yang paling nyaman untuk memantau server. Pilihan tersimpan otomatis
                di browser.
              </p>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: 12,
                }}
              >
                {THEMES.map((t) => {
                  const active = theme === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setTheme(t.id)}
                      style={{
                        textAlign: 'left',
                        padding: 14,
                        borderRadius: 12,
                        border: '2px solid',
                        borderColor: active ? 'var(--accent)' : 'var(--border)',
                        background: 'var(--surface)',
                        color: 'var(--text)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'flex', gap: 6 }}>
                        {t.swatch.map((hex) => (
                          <span
                            key={hex}
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: 6,
                              background: hex,
                              border: '1px solid var(--border)',
                            }}
                          />
                        ))}
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14 }}>{t.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {t.subtitle}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: 16,
                maxWidth: 540,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                <Server size={16} color="var(--accent)" />
                Info Server Tsunade
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 8 }}>
                Status koneksi:{' '}
                <strong>
                  {server.state === 'up'
                    ? `Hidup (${server.service} ${server.version}, ${server.env})`
                    : server.state === 'checking'
                      ? 'Sedang dicek'
                      : 'Belum terjangkau'}
                </strong>
                . Daftar PC diambil dari `/api/v1/fleet` saat Katsuyu mengirim sampel. Zona waktu tampilan:{' '}
                <strong>WIB (UTC+7)</strong>.
                {server.state === 'down' ? ` ${server.detail}` : ''}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Device Detail Drawer */}
      {selectedDevice && (
        <div
          onClick={() => setSelectedDevice(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.4)',
            zIndex: 40,
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 480,
              background: 'var(--surface)',
              height: '100%',
              padding: 20,
              overflowY: 'auto',
              borderLeft: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 18 }}>{selectedDevice.hostname}</h3>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  {selectedDevice.os} · {selectedDevice.ip} · {selectedDevice.agentVersion}
                </div>
              </div>
              <button
                onClick={() => setSelectedDevice(null)}
                aria-label="Tutup detail"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 6,
                  cursor: 'pointer',
                  color: 'var(--text)',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div
              style={{
                background: 'var(--surface-alt)',
                borderRadius: 10,
                padding: '10px 12px',
                fontSize: 12,
              }}
            >
              <div>
                <strong>Spesifikasi:</strong> {selectedDevice.specs}
              </div>
              <div style={{ marginTop: 4, color: 'var(--text-muted)' }}>
                Uptime: {selectedDevice.uptime} · Terakhir lapor: {selectedDevice.lastSeenLabel}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                Grafik Metrik (CPU · RAM · Disk)
              </div>
              <div
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: 10,
                  background: 'var(--bg)',
                }}
              >
                <DetailChart history={selectedDevice.history} />
              </div>
              <div
                style={{
                  display: 'flex',
                  gap: 14,
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  marginTop: 6,
                }}
              >
                <span>● CPU (aksen)</span>
                <span style={{ color: '#3b82f6' }}>● RAM</span>
                <span style={{ color: 'var(--stale)' }}>● Disk</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
