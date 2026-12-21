/**
 * Upstream calls. With `PROVIDER = "geoapify"` (the default) the relay calls Geoapify and
 * translates (see `geoapify.ts`). With `PROVIDER = "valhalla"` it passes requests through to any
 * Valhalla (routing) and Pelias (geocoding) server, such as a self-hosted one, with the URL
 * variables in {@link UpstreamConfig}.
 *
 * Every request is built from scratch: a fresh URL, fresh headers (`accept`, plus `content-type`
 * when there is a body) and no cookies or credentials. Nothing from the client request is copied.
 */

export interface UpstreamConfig {
  /** `geoapify` (default when unset) or `valhalla` (Valhalla/Pelias passthrough). */
  PROVIDER?: string;
  /** Base URL of the API, e.g. `https://api.geoapify.com`, or a Valhalla/Pelias host. */
  UPSTREAM_BASE: string;
  /**
   * Appended as `apiKey` (Geoapify) or `api_key` (Valhalla/Pelias). Leave empty for an upstream
   * that needs no key.
   */
  UPSTREAM_API_KEY?: string;
  /** Valhalla mode only: full Valhalla route URL. Default `${UPSTREAM_BASE}/route/v1`. */
  ROUTE_URL?: string;
  /**
   * Valhalla mode only: Pelias prefix that `/autocomplete`, `/search` and `/reverse` are appended
   * to. Default `${UPSTREAM_BASE}/geocoding/v1`.
   */
  GEOCODING_URL?: string;
}

export type Provider = 'geoapify' | 'valhalla';

/** The configured provider; `null` for an unknown value, which the relay refuses to call. */
export function provider(cfg: UpstreamConfig): Provider | null {
  const p = (cfg.PROVIDER ?? '').trim().toLowerCase();
  if (p === '' || p === 'geoapify') return 'geoapify';
  if (p === 'valhalla') return 'valhalla';
  return null;
}

export type GeocodeEndpoint = 'autocomplete' | 'search' | 'reverse';

/**
 * Why an upstream call failed, read from the HTTP status (and, for 429, the wording of the body,
 * which never leaves the relay). `failover.ts` uses it to decide how long to stop asking Geoapify:
 * - `quota`: the key is refused or out of credits (401, 402, 403, or a 429 that clearly says the
 *   daily quota or the credits are spent, {@link isDailyQuotaMessage});
 * - `rate`: any other 429, most likely a per-second burst limit;
 * - `error`: a network error, a timeout, a redirect, a 404 or a 5xx.
 * Absent when the call itself worked but its answer could not be translated.
 */
export type UpstreamFailure = 'quota' | 'rate' | 'error';

export type UpstreamResult =
  | { kind: 'ok'; body: string }
  | { kind: 'rejected'; code?: number }
  | { kind: 'unavailable'; failure?: UpstreamFailure };

export const UPSTREAM_TIMEOUT_MS = 10_000;

/**
 * How long a place-name search waits for Geoapify when LocationIQ can stand in. Geoapify often
 * never answers this one (every smoke run on 2026-12-21 hit the full 10 s), and someone is looking
 * at the search screen.
 */
export const PLACENAME_TIMEOUT_MS = 2_500;

/**
 * Error bodies are read only this far (never passed on). Generous, since a 400 body may echo a
 * long routing URL and still has to parse as JSON for its no-route code.
 */
export const MAX_ERROR_BODY_BYTES = 64 * 1024;

/** Extra request settings for the backup providers. Geoapify calls never set them. */
export interface RequestOptions {
  /** Added to the fresh request headers, e.g. openrouteservice's `Authorization` key. */
  headers?: Record<string, string>;
  /** Defaults to {@link UPSTREAM_TIMEOUT_MS}. */
  timeoutMs?: number;
}

/**
 * A raw upstream answer: the status and body text (an error body cut at
 * {@link MAX_ERROR_BODY_BYTES}), or `failed` when there was no HTTP answer at all.
 */
export type RawUpstreamResponse =
  { kind: 'response'; status: number; text: string } | { kind: 'failed' };

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function routeUrl(cfg: UpstreamConfig): URL {
  return withKey(new URL(cfg.ROUTE_URL || `${trimSlash(cfg.UPSTREAM_BASE)}/route/v1`), cfg);
}

export function geocodeUrl(
  cfg: UpstreamConfig,
  endpoint: GeocodeEndpoint,
  params: URLSearchParams,
): URL {
  const prefix = trimSlash(cfg.GEOCODING_URL || `${trimSlash(cfg.UPSTREAM_BASE)}/geocoding/v1`);
  const url = new URL(`${prefix}/${endpoint}`);
  url.search = params.toString();
  return withKey(url, cfg);
}

function withKey(url: URL, cfg: UpstreamConfig): URL {
  if (cfg.UPSTREAM_API_KEY) url.searchParams.set('api_key', cfg.UPSTREAM_API_KEY);
  return url;
}

/** Reads a code from a parsed upstream error body. */
export type ErrorCodeReader = (json: unknown) => number | undefined;

/** Valhalla puts a numeric `error_code` in its error JSON (442 = no path found). */
export const valhallaErrorCode: ErrorCodeReader = (json) => {
  if (typeof json === 'object' && json !== null && 'error_code' in json) {
    const code = (json as { error_code: unknown }).error_code;
    if (typeof code === 'number' && Number.isInteger(code)) return code;
  }
  return undefined;
};

/** Reads at most `limit` bytes of a body as text, then cancels the rest. */
async function readLimited(res: Response, limit: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
  } catch {
    return '';
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(Math.min(size, limit));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.length - offset);
    bytes.set(part, offset);
    offset += part.byteLength;
    if (offset >= bytes.length) break;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Sends one upstream request, built from scratch: a fresh URL, `accept` (plus `content-type` with
 * a body, and any `options.headers`), no cookies or credentials, redirects not followed, and a
 * timeout. Returns the status and body text, or `failed` without an HTTP answer.
 */
export async function requestUpstream(
  url: URL,
  body?: string,
  options: RequestOptions = {},
): Promise<RawUpstreamResponse> {
  const headers = new Headers({ accept: 'application/json' });
  if (body !== undefined) headers.set('content-type', 'application/json');
  for (const [name, value] of Object.entries(options.headers ?? {})) headers.set(name, value);

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      ...(body === undefined ? {} : { body }),
      redirect: 'manual',
      signal: AbortSignal.timeout(options.timeoutMs ?? UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return { kind: 'failed' };
  }

  if (res.status >= 200 && res.status < 300) {
    try {
      return { kind: 'response', status: res.status, text: await res.text() };
    } catch {
      return { kind: 'failed' };
    }
  }
  return {
    kind: 'response',
    status: res.status,
    text: await readLimited(res, MAX_ERROR_BODY_BYTES),
  };
}

/** Wording that names the day or the account's credits: a daily quota, never a burst limit. */
const DAILY_QUOTA_WORDING = /\bdaily\b|\bper[\s-]+day\b|\bcredits?\b|\bpayment\b|\bbilling\b/i;
/** Wording of a short-term limit: requests per second or minute, a burst, a rate limit. */
const BURST_WORDING = /\bsecond\b|\bminute\b|\bburst\b|\brate\b|\btoo many requests\b/i;
/** Quota wording that names no period: counts only without {@link BURST_WORDING}. */
const QUOTA_WORDING = /\bquota\b|\bexhausted\b/i;

/**
 * Whether a 429 body (its `message`, for a JSON body) clearly says the daily quota or the credits
 * are spent. A 429 that says
 * nothing, or speaks of a per-second rate, a burst or "too many requests", is a burst limit: it
 * must not rest Geoapify until midnight.
 */
export function isDailyQuotaMessage(text: string): boolean {
  // Only the `message` of a JSON body: its `error` is the status phrase ("Too Many Requests"),
  // which every 429 carries.
  const json = parseJson(text);
  let message = text;
  if (typeof json === 'object' && json !== null) {
    const m = (json as { message?: unknown }).message;
    message = typeof m === 'string' ? m : '';
  }
  if (DAILY_QUOTA_WORDING.test(message)) return true;
  return QUOTA_WORDING.test(message) && !BURST_WORDING.test(message);
}

/** Classifies a failed status (see {@link UpstreamFailure}); `text` is the cut error body. */
export function upstreamFailure(status: number, text: string): UpstreamFailure {
  if (status === 401 || status === 402 || status === 403) return 'quota';
  if (status === 429) return isDailyQuotaMessage(text) ? 'quota' : 'rate';
  return 'error';
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Calls the upstream and classifies the outcome without ever exposing its body on failure, since
 * error pages can echo the URL and with it the API key.
 *
 * - 2xx: `ok` with the body.
 * - 400 or 422 (bad input or no route): `rejected`, with the code `readCode` finds in the body
 *   (by default Valhalla's `error_code`). Only that number leaves this function, never the body.
 *   (`/v1/route` uses {@link requestUpstream} and {@link upstreamFailureDetail} instead.)
 * - Anything else, including network errors, timeouts, redirects, 401/403/429 (our key or quota)
 *   404 (a misconfigured upstream URL) and 5xx: `unavailable`, with the {@link UpstreamFailure}
 *   that `failover.ts` reads.
 */
export async function callUpstream(
  url: URL,
  body?: string,
  readCode: ErrorCodeReader = valhallaErrorCode,
  options?: RequestOptions,
): Promise<UpstreamResult> {
  return classifyUpstream(await requestUpstream(url, body, options), readCode);
}

/** The {@link callUpstream} outcome of a raw answer. */
export function classifyUpstream(
  raw: RawUpstreamResponse,
  readCode: ErrorCodeReader = valhallaErrorCode,
): UpstreamResult {
  if (raw.kind === 'failed') return { kind: 'unavailable', failure: 'error' };
  if (raw.status >= 200 && raw.status < 300) return { kind: 'ok', body: raw.text };
  if (raw.status === 400 || raw.status === 422) {
    const json = parseJson(raw.text);
    const code = json === undefined ? undefined : readCode(json);
    return code === undefined ? { kind: 'rejected' } : { kind: 'rejected', code };
  }
  return { kind: 'unavailable', failure: upstreamFailure(raw.status, raw.text) };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * `message` with every copy of `secret` replaced by `<key>`, in any letter case and also
 * URL-encoded. An empty secret changes nothing.
 */
function redactSecret(message: string, secret: string | undefined): string {
  if (!secret) return message;
  const forms = new Set([secret, encodeURIComponent(secret)]);
  let out = message;
  for (const form of forms) out = out.replace(new RegExp(escapeRegExp(form), 'gi'), '<key>');
  return out;
}

/** A failure detail is cut to this many characters. */
export const MAX_FAILURE_DETAIL_CHARS = 200;

/**
 * A short, non-sensitive description of a failed upstream answer, for the endpoints that report
 * it (a `/v1/speedlimit` 502 and a `/v1/route` 400): the HTTP status, plus the `message` (or `error`) string of a
 * JSON error body. Anything else in the body never leaves the relay. From the message, `secret`
 * (the API key, trimmed, in any letter case and URL-encoded), any `apiKey`/`api_key`/`key`/`token`
 * value after `=` or `:` (also `%3D` or `%3A`), any other run of 20 or more key-like characters,
 * URLs and decimal numbers (coordinates) are removed, and the whole is cut to
 * {@link MAX_FAILURE_DETAIL_CHARS}. The relay sends it only with diagnostics (`DIAG_TOKEN`).
 */
export function upstreamFailureDetail(
  name: string,
  raw: RawUpstreamResponse,
  secret?: string,
): string {
  if (raw.kind === 'failed') return `${name}: no HTTP answer (network error or timeout)`;
  const head = `${name} HTTP ${raw.status}`;
  const json = parseJson(raw.text);
  let message = '';
  if (typeof json === 'object' && json !== null) {
    const { message: m, error: e } = json as { message?: unknown; error?: unknown };
    message = typeof m === 'string' ? m : typeof e === 'string' ? e : '';
  }
  message = redactSecret(message, secret?.trim());
  message = message
    .replace(/\bhttps?:\/\/\S+/gi, '<url>')
    // `apiKey=`, `api_key: `, `key=`, `token:` and their URL-encoded forms (`apiKey%3D...`).
    .replace(/\b(api_?key|key|token)(\s*[:=]\s*|%3[aAdD])[^\s&"',;]*/gi, '$1=<key>')
    // Anything else long and key-like (20 or more letters, digits, `_` or `-` in a row).
    .replace(/[A-Za-z0-9_-]{20,}/g, '<redacted>')
    .replace(/-?\d+\.\d+/g, '<n>')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim();
  return (message ? `${head}: ${message}` : head).slice(0, MAX_FAILURE_DETAIL_CHARS);
}
