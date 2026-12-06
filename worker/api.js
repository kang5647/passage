// Passage's server-only CoinGecko adapter. Never send env.COINGECKO_API_KEY to clients.
const API_ROOT = 'https://pro-api.coingecko.com/api/v3';
const PROVIDER = 'CoinGecko Onchain API';
const INTERVAL = 300;
const ADDRESS_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export class ApiError extends Error {
  constructor(code, message, status = 422, retryable = false) {
    super(message); Object.assign(this, { code, status, retryable });
  }
}

export function validAddress(value) {
  if (typeof value !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
  let number = 0n;
  for (const character of value) number = number * 58n + BigInt(ADDRESS_ALPHABET.indexOf(character));
  let bytes = 0; for (; number > 0n; number >>= 8n) bytes++;
  return bytes + (value.match(/^1*/)?.[0].length || 0) === 32;
}

export function closedDay(date, now = Date.now()) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new ApiError('INVALID_DATE', 'Choose a completed UTC date in YYYY-MM-DD format.');
  }
  const start = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== date) {
    throw new ApiError('INVALID_DATE', 'That calendar date does not exist.');
  }
  const end = start + 86400000;
  if (end > now) throw new ApiError('DAY_NOT_COMPLETE', 'Choose a completed UTC day. Today is still forming.');
  // Scope the public proxy to a recent, bounded data product, not a deep-history scraper.
  if (start < now - 183 * 86400000) throw new ApiError('DATE_OUT_OF_RANGE', 'Choose a completed day within the last 182 days.');
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString(),
    startTimestamp: start / 1000, endTimestamp: end / 1000 };
}

function identityFailure() { throw new ApiError('IDENTITY_MISMATCH', 'The provider returned inconsistent pool or token identities. No candles were loaded.', 502); }
function tokenFrom(raw, relationship) {
  const id = relationship?.data?.id;
  if (typeof id !== 'string' || !id.startsWith('solana_')) identityFailure();
  const address = id.slice(7);
  if (!validAddress(address)) identityFailure();
  const entry = raw.included?.find(item => item.id === id && item.type === 'token');
  const data = entry?.attributes;
  if (!data || data.address !== address || !Number.isInteger(data.decimals) || data.decimals < 0 || data.decimals > 255) identityFailure();
  return { address, name: String(data.name || 'Unnamed token').slice(0, 160),
    symbol: String(data.symbol || 'Unknown').slice(0, 40), decimals: data.decimals };
}

export function normalizePool(raw, address, fetchedAt, responseSha256) {
  const item = raw?.data;
  if (!validAddress(address) || item?.id !== 'solana_' + address || item?.type !== 'pool' || item?.attributes?.address !== address) identityFailure();
  const base = tokenFrom(raw, item.relationships?.base_token);
  const quote = tokenFrom(raw, item.relationships?.quote_token);
  if (base.address === quote.address) identityFailure();
  const dexId = item.relationships?.dex?.data?.id;
  if (typeof dexId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(dexId)) identityFailure();
  const dex = raw.included?.find(entry => entry.type === 'dex' && entry.id === dexId)?.attributes?.name || dexId;
  return { pool: { address, network: 'solana', name: String(item.attributes.name || `${base.symbol} / ${quote.symbol}`).slice(0, 240), dex: String(dex).slice(0, 120), dexId },
    base, quote, source: { provider: PROVIDER, fetchedAt, poolMetadataFetchedAt: fetchedAt,
      ...(responseSha256 ? { poolResponseSha256: responseSha256 } : {}),
      url: `https://www.geckoterminal.com/solana/pools/${address}`,
      attributionUrl: 'https://www.coingecko.com/en/api',
      identityBasis: 'Provider-reported pool and mint identities; not independent chain verification.' } };
}

export function normalizeCandles(raw, metadata, window, fetchedAt, responseSha256) {
  if (raw?.meta?.base?.address !== metadata.base.address || raw?.meta?.quote?.address !== metadata.quote.address) identityFailure();
  const rows = raw?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(rows) || rows.length > 1000) throw new ApiError('INVALID_CANDLES', 'The provider returned an invalid candle list.', 502);
  const seen = new Set(); const candles = []; let outsideWindow = 0;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 6 || row.some(value => typeof value !== 'number' || !Number.isFinite(value))) {
      throw new ApiError('INVALID_CANDLES', 'The provider returned malformed candle values. No data was replaced with zero.', 502);
    }
    const [timestamp, open, high, low, close, volume] = row;
    if (!Number.isInteger(timestamp) || timestamp % INTERVAL || low <= 0 || high < low || open < low || open > high || close < low || close > high || volume < 0 || seen.has(timestamp)) {
      throw new ApiError('INVALID_CANDLES', 'The provider returned duplicate, misaligned or inconsistent candles.', 502);
    }
    seen.add(timestamp);
    if (timestamp < window.startTimestamp || timestamp + INTERVAL > window.endTimestamp) { outsideWindow++; continue; }
    candles.push({ timestamp, open, high, low, close, volume });
  }
  candles.sort((a, b) => a.timestamp - b.timestamp);
  const found = new Set(candles.map(candle => candle.timestamp));
  const missingTimestamps = [];
  for (let stamp = window.startTimestamp; stamp < window.endTimestamp; stamp += INTERVAL) if (!found.has(stamp)) missingTimestamps.push(stamp);
  return { ...metadata, priceUnit: 'USD', volumeUnit: 'USD', tokenOrientation: 'base',
    intervalSeconds: INTERVAL, window,
    coverage: { expectedIntervals: 288, returnedIntervals: candles.length,
      missingIntervals: missingTimestamps.length, missingTimestamps, complete: missingTimestamps.length === 0,
      excludedOutsideWindow: outsideWindow, syntheticIntervals: 0 },
    source: { ...metadata.source, fetchedAt, candlesFetchedAt: fetchedAt, currency: 'usd',
      ...(responseSha256 ? { candleResponseSha256: responseSha256 } : {}),
      includeEmptyIntervals: false,
      limitations: ['Provider-reported USD candles, not executable quotes or independently verified trades.',
        'Missing intervals may reflect no swaps or provider coverage. They are not zero-price candles.',
        'Volume is reported aggregate USD volume, not signed flow, liquidity or available depth.',
        'Pool metadata and historical candles are separate observations.'] }, candles };
}

function response(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', ...extra } });
}

export function createApiHandler({ fetchImpl = (...args) => fetch(...args), now = () => Date.now() } = {}) {
  const cache = new Map(); const pending = new Map(); const budgets = new Map();
  function boundedSet(map, key, value, limit) {
    if (map.size >= limit && !map.has(key)) map.delete(map.keys().next().value);
    map.set(key, value);
  }
  async function upstream(path, env) {
    const cached = cache.get(path);
    if (cached && cached.until > now()) return cached.value;
    if (pending.has(path)) return pending.get(path);
    if (typeof env?.COINGECKO_API_KEY !== 'string' || !env.COINGECKO_API_KEY.trim()) {
      throw new ApiError('API_NOT_CONFIGURED', 'Live data is not configured. Open the recorded example or import a saved passage.', 503);
    }
    const job = (async () => {
      const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 12000);
      try {
        // Older Worker compatibility dates do not support redirect:'error'. Manual never
        // follows Location; reject every 3xx before inspecting any provider body.
        const res = await fetchImpl(API_ROOT + path, { redirect: 'manual', signal: controller.signal,
          headers: { 'x-cg-pro-api-key': env.COINGECKO_API_KEY, Accept: 'application/json' } });
        if (res.status >= 300 && res.status < 400) {
          throw new ApiError('UPSTREAM_REDIRECT', 'The data source redirected unexpectedly. No market data was loaded.', 502);
        }
        if (!res.ok) {
          if (res.status === 404) throw new ApiError('POOL_NOT_FOUND', 'This pool is not available from the provider. Check the full pool address.', 404);
          if (res.status === 429) throw new ApiError('UPSTREAM_RATE_LIMIT', 'The data provider is rate limiting requests. Try again later.', 429, true);
          if (res.status === 401 || res.status === 403) throw new ApiError('UPSTREAM_ACCESS', 'The server cannot access this data with its configured API plan.', 503);
          throw new ApiError('UPSTREAM_UNAVAILABLE', 'The data provider could not complete this request. Your saved passages are unchanged.', 502, true);
        }
        // Bound a response before parsing. The expected one-day dataset is much smaller.
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.byteLength > 500000) throw new ApiError('UPSTREAM_RESPONSE_TOO_LARGE', 'The provider returned too much data for one passage.', 502);
        const text = new TextDecoder().decode(bytes);
        let raw; try { raw = JSON.parse(text); } catch { throw new ApiError('UPSTREAM_INVALID_JSON', 'The provider returned an unreadable response.', 502); }
        const hash = await crypto.subtle.digest('SHA-256', bytes);
        const responseSha256 = [...new Uint8Array(hash)].map(value => value.toString(16).padStart(2, '0')).join('');
        const value = { raw, fetchedAt: new Date(now()).toISOString(), responseSha256 };
        boundedSet(cache, path, { until: now() + 300000, value }, 32);
        return value;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError('UPSTREAM_NETWORK', 'The data request timed out or could not reach the provider. Try again later.', 502, true);
      } finally { clearTimeout(timer); }
    })();
    pending.set(path, job);
    try { return await job; } finally { pending.delete(path); }
  }
  return async function handle(request, env = {}, ctx = {}) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return null;
    try {
      if (request.method !== 'GET') throw new ApiError('METHOD_NOT_ALLOWED', 'This is a read-only data API. Use GET.', 405);
      if (!['/api/pool', '/api/candles'].includes(url.pathname)) throw new ApiError('NOT_FOUND', 'This API route does not exist.', 404);
      const address = url.searchParams.get(url.pathname === '/api/pool' ? 'address' : 'pool');
      if (!validAddress(address)) throw new ApiError('INVALID_POOL', 'Enter a full Solana pool address, not a token name or mint.');
      let window;
      if (url.pathname === '/api/candles') {
        const quote = url.searchParams.get('quote') || 'usd';
        if (quote !== 'usd') throw new ApiError('UNSUPPORTED_QUOTE', 'This version reads base-token candles in USD. Pool-quote conversion is not supported; USD values will not be relabeled.');
        window = closedDay(url.searchParams.get('date'), now());
      }
      // Per-isolate, per-client bound supplements server cache; not a global distributed quota.
      const hour = Math.floor(now() / 3600000);
      const client = request.headers.get('CF-Connecting-IP') || 'local';
      const record = budgets.get(client);
      const used = record?.hour === hour ? record.count : 0;
      if (used >= 60) throw new ApiError('REQUEST_LIMIT', 'This viewer has reached its hourly request limit. Saved passages still work.', 429, true);
      boundedSet(budgets, client, { hour, count: used + 1 }, 256);
      const metaResult = await upstream(`/onchain/networks/solana/pools/${address}?include=base_token,quote_token,dex`, env);
      const metadata = normalizePool(metaResult.raw, address, metaResult.fetchedAt, metaResult.responseSha256);
      if (!window) return response(metadata);
      const params = new URLSearchParams({ aggregate: '5', before_timestamp: String(window.endTimestamp - 1),
        limit: '288', currency: 'usd', token: 'base', include_empty_intervals: 'false' });
      const data = await upstream(`/onchain/networks/solana/pools/${address}/ohlcv/minute?${params}`, env);
      return response(normalizeCandles(data.raw, metadata, window, data.fetchedAt, data.responseSha256));
    } catch (error) {
      const safe = error instanceof ApiError ? error : new ApiError('INTERNAL_ERROR', 'The data request could not be completed.', 500);
      return response({ error: { code: safe.code, message: safe.message, retryable: safe.retryable } }, safe.status);
    }
  };
}

export const handleApi = createApiHandler();
