export type ServerLink =
  | { state: 'checking' }
  | { state: 'down'; detail: string }
  | {
      state: 'up';
      service: string;
      version: string;
      env: string;
      ready: boolean;
    };

async function readJson(path: string): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4000);
  try {
    return await fetch(path, { signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkServer(): Promise<ServerLink> {
  try {
    const health = await readJson('/healthz');
    if (!health.ok) {
      return { state: 'down', detail: `healthz ${health.status}` };
    }
    const infoRes = await readJson('/api/v1/info');
    if (!infoRes.ok) {
      return { state: 'down', detail: `info ${infoRes.status}` };
    }
    const info = (await infoRes.json()) as {
      service?: string;
      version?: string;
      env?: string;
    };
    const readyRes = await readJson('/readyz');
    return {
      state: 'up',
      service: info.service ?? 'tsunade',
      version: info.version ?? '?',
      env: info.env ?? '?',
      ready: readyRes.ok,
    };
  } catch {
    return {
      state: 'down',
      detail: 'Server Tsunade tidak menjawab di port 8000.',
    };
  }
}
