import { handleStaticApiRequest } from './staticApi';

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

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const result = await handleStaticApiRequest(url, options);
  if (result.status >= 400) {
    const msg =
      typeof result.data.error === 'string' && result.data.error
        ? result.data.error
        : `Request failed (${result.status}).`;
    throw new ApiError(msg, result.status, result.data);
  }
  return result.data as T;
}
