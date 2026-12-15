/** Small bounded browser cache; durable records and the offline outbox live in IndexedDB. */
const PREFIX = 'bet:cache:';
const MAX_ENTRIES = Number(import.meta.env.VITE_CACHE_ENTRIES ?? 200);

interface Entry {
  readonly t: number;
  readonly v: string;
}

function isEntry(value: unknown): value is Entry {
  return typeof value === 'object' && value !== null
    && typeof (value as Entry).t === 'number' && typeof (value as Entry).v === 'string';
}

function storedKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key !== null && key.startsWith(PREFIX)) keys.push(key);
  }
  return keys;
}

export function cacheGet(key: string): string | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isEntry(parsed) ? parsed.v : null;
  } catch {
    return null;
  }
}

export function cacheSet(key: string, value: string): void {
  try {
    const keys = storedKeys();
    if (keys.length >= MAX_ENTRIES) {
      const aged = keys.map((k) => {
        const parsed: unknown = JSON.parse(localStorage.getItem(k) ?? 'null');
        return { k, t: isEntry(parsed) ? parsed.t : 0 };
      }).sort((a, b) => a.t - b.t);
      aged.slice(0, keys.length - MAX_ENTRIES + 1).forEach(({ k }) => localStorage.removeItem(k));
    }
    const entry: Entry = { t: Date.now(), v: value };
    localStorage.setItem(PREFIX + key, JSON.stringify(entry));
  } catch {
    /* cache is best-effort */
  }
}

export function cacheDelete(keyPrefix: string): void {
  try {
    storedKeys().filter((k) => k.startsWith(PREFIX + keyPrefix)).forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

export function cacheClear(): number {
  try {
    const keys = storedKeys();
    keys.forEach((k) => localStorage.removeItem(k));
    return keys.length;
  } catch {
    return 0;
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
