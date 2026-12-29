// Session token lives strictly in JS memory (never localStorage), paired with HttpOnly cookie on server.
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export interface OfflineSyncAction {
  type: 'favorite' | 'save_media' | 'like_post';
  targetId: string;
  createdAt: string;
}

const OFFLINE_CATALOG_KEY = 'oj_offline_catalog_v1';
const OFFLINE_QUEUE_KEY = 'oj_offline_sync_queue_v1';

export function saveOfflineCatalogSnapshot(data: unknown): void {
  try {
    localStorage.setItem(OFFLINE_CATALOG_KEY, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // ignore quota exceeded
  }
}

export function loadOfflineCatalogSnapshot<T>(): T | null {
  try {
    const raw = localStorage.getItem(OFFLINE_CATALOG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: T };
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

export function enqueueOfflineAction(action: Omit<OfflineSyncAction, 'createdAt'>): void {
  try {
    const current = getOfflineQueue();
    current.push({ ...action, createdAt: new Date().toISOString() });
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(current.slice(-100)));
  } catch {
    // ignore
  }
}

export function getOfflineQueue(): OfflineSyncAction[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearOfflineQueue(): void {
  try {
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
  } catch {
    // ignore
  }
}

export async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    const message = typeof json.error === 'string' ? json.error : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return json as T;
}
