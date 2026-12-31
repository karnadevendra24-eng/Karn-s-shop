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

function isTransientGatewayStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const canRetry = method === 'GET' || method === 'HEAD';

  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'KarnBrothers');
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const maxAttempts = canRetry ? 2 : 1;
  let response: Response | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      response = await fetch(url, {
        ...options,
        headers,
        credentials: 'include',
      });
    } catch {
      if (attempt < maxAttempts) {
        await sleep(600);
        continue;
      }
      throw new ApiError('Unable to reach the server right now. Please try again in a moment.', 0);
    }

    if (isTransientGatewayStatus(response.status) && attempt < maxAttempts) {
      await sleep(600);
      continue;
    }
    break;
  }

  if (!response) {
    throw new ApiError('Unable to reach the server right now. Please try again in a moment.', 0);
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    let json: Record<string, unknown> = {};
    try {
      json = (await response.json()) as Record<string, unknown>;
    } catch {
      if (!response.ok) {
        throw new ApiError(
          isTransientGatewayStatus(response.status)
            ? 'The server is temporarily unavailable. Please try again in a moment.'
            : `Request failed (${response.status}).`,
          response.status
        );
      }
      return {} as T;
    }
    if (!response.ok) {
      const msg =
        typeof json.error === 'string' && json.error
          ? json.error
          : isTransientGatewayStatus(response.status)
            ? 'The server is temporarily unavailable. Please try again in a moment.'
            : `Request failed (${response.status}).`;
      throw new ApiError(msg, response.status, json);
    }
    return json as T;
  }

  if (!response.ok) {
    throw new ApiError(
      isTransientGatewayStatus(response.status)
        ? 'The server is temporarily unavailable. Please try again in a moment.'
        : `Request failed (${response.status}).`,
      response.status
    );
  }
  return {} as T;
}
