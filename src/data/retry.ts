/** Retry helper for Supabase requests: network errors + HTTP 5xx/408/429 only. 4xx and RLS errors fail fast. */
export const RETRY_DELAYS_MS = [400, 1200];

interface Failure {
  message?: string;
  status?: number;
  code?: string;
}

const NETWORK_RE = /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|timed out/i;

export function isRetryable(error: Failure | null | undefined, status?: number): boolean {
  if (!error) return false;
  const st = status ?? error.status;
  if (typeof st === 'number' && st > 0) return st >= 500 || st === 408 || st === 429;
  // status 0 / unknown: PostgREST errors have a string code (RLS = 42501, etc.) -> not retryable
  if (error.code && /^\d{5}$|^PGRST/.test(error.code)) return false;
  return NETWORK_RE.test(error.message ?? '');
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const jitter = (ms: number) => Math.round(ms * (0.8 + Math.random() * 0.4));

/** Runs `fn` (resolving to a supabase-style `{error,status}` result) up to 3 times. Thrown TypeErrors are retried too. */
export async function withRetry<T extends { error: Failure | null; status?: number }>(
  fn: () => PromiseLike<T>,
  delays = RETRY_DELAYS_MS,
  opts: { duplicateIsSuccess?: boolean } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: T | undefined;
    let thrown: unknown;
    try {
      res = await fn();
    } catch (e) {
      thrown = e;
    }
    if (res && !res.error) return res;
    // insert/upsert retry: 23505 means the earlier (timed-out) attempt actually committed
    if (opts.duplicateIsSuccess && attempt > 0 && res?.error?.code === '23505') return { ...res, error: null } as T;
    const err: Failure | null = res ? res.error : { message: thrown instanceof Error ? thrown.message : String(thrown) };
    const retry = attempt < delays.length && (thrown ? thrown instanceof TypeError || isRetryable(err) : isRetryable(err, res?.status));
    if (!retry) {
      if (res) return res;
      throw thrown;
    }
    await sleep(jitter(delays[attempt]));
  }
}
