// 브라우저에서 같은 앱의 API를 호출하고 서버가 보낸 오류를 일관되게 전달합니다.
export class ApiError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData))
    headers.set('Content-Type', 'application/json');
  const request: RequestInit = {
    ...options,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  };
  let canRetry = (options.method ?? 'GET').toUpperCase() === 'GET';
  for (;;) {
    const response = await fetch(`/api${path}`, request);
    let result: { data?: T; error?: { code?: string; message?: string } };
    try {
      result = await response.json();
    } catch (error) {
      options.signal?.throwIfAborted();
      if (!(error instanceof SyntaxError || error instanceof TypeError)) throw error;
      if (canRetry && response.ok) {
        canRetry = false;
        continue;
      }
      throw new ApiError(
        'INVALID_RESPONSE',
        '서버 응답을 읽을 수 없습니다. 처리 결과를 확인한 뒤 다시 시도해 주세요.',
        response.status,
      );
    }
    if (!response.ok || result.error)
      throw new ApiError(
        result.error?.code ?? 'NETWORK',
        result.error?.message ?? '요청을 처리하지 못했습니다.',
        response.status,
      );
    return result.data as T;
  }
}

export const action = <T>(shootId: string, body: unknown, deferAssignment = false) =>
  api<T>(
    `/shoots/${encodeURIComponent(shootId)}/actions${deferAssignment ? '?assignment=deferred' : ''}`,
    { method: 'POST', body: JSON.stringify(body) },
  );
