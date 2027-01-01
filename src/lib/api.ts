export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

const rawApiBase = (import.meta.env.VITE_API_URL || '').trim();
export const API_BASE_URL = rawApiBase.replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (/^(https?:\/\/|data:|blob:)/i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'KarnBrothers');
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(apiUrl(url), {
    cache: 'no-store',
    ...options,
    credentials: 'include',
    headers,
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const msg =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Request failed (${response.status}).`;
    throw new ApiError(msg, response.status, data);
  }
  return data as T;
}
