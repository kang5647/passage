import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createApiHandler, normalizePool, normalizeCandles, closedDay, validAddress } from '../worker/api.js';

const address = '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2';
const received = '2026-12-06T09:59:00.000Z';
const now = Date.parse(received);
const input = new URL('./fixtures/', import.meta.url);
const poolRaw = JSON.parse(readFileSync(new URL('pool.raw.json', input)));
const candleRaw = JSON.parse(readFileSync(new URL('candles.raw.json', input)));
const metadata = normalizePool(poolRaw, address, received);
const window = closedDay('2026-12-05', now);
const clone = value => structuredClone(value);
const request = query => new Request('https://passage.test' + query);
const env = { COINGECKO_API_KEY: 'unit-test-placeholder-only' };

test('real declared source preserves all 288 exact bars and both mint identities', () => {
  const data = normalizeCandles(candleRaw, metadata, window, received);
  assert.equal(data.pool.address, address);
  assert.equal(data.base.address, 'So11111111111111111111111111111111111111112');
  assert.equal(data.quote.address, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
  assert.equal(data.coverage.complete, true);
  assert.equal(data.candles.length, 288);
  const raw = [...candleRaw.data.attributes.ohlcv_list].sort((a,b) => a[0]-b[0]);
  assert.deepEqual(data.candles.map(c => [c.timestamp,c.open,c.high,c.low,c.close,c.volume]), raw);
  assert.deepEqual(JSON.parse(JSON.stringify(data)), data);
  assert.equal(data.window.endTimestamp - data.window.startTimestamp, 86400);
  assert.equal(data.priceUnit, 'USD'); assert.equal(data.volumeUnit, 'USD');
});

test('missing intervals stay missing, while actual zero volume is retained', () => {
  const raw = clone(candleRaw); const missing = raw.data.attributes.ohlcv_list.pop()[0];
  raw.data.attributes.ohlcv_list[0][5] = 0;
  const data = normalizeCandles(raw, metadata, window, received);
  assert.equal(data.coverage.missingIntervals, 1);
  assert.deepEqual(data.coverage.missingTimestamps, [missing]);
  assert.equal(data.coverage.syntheticIntervals, 0);
  assert.equal(data.candles.length, 287);
  assert.equal(data.candles.find(c => c.timestamp === raw.data.attributes.ohlcv_list[0][0]).volume, 0);
});

test('second real long-tail pool preserves 54 actual gaps and excludes older observations', () => {
  const secondAddress = '3peugE6Fm4fpaVvrV2KBFN3nvLbCGEhGoUXDDxAHuscR';
  const pool = JSON.parse(readFileSync(new URL('sidoor-pool.raw.json', input)));
  const raw = JSON.parse(readFileSync(new URL('sidoor-candles.raw.json', input)));
  const meta = normalizePool(pool,secondAddress,received);
  const data = normalizeCandles(raw,meta,window,received);
  assert.equal(data.base.address,'zcRvzm7gAfYGde8gRwaSYxNryL47SjLVUQLAf1bdoor');
  assert.equal(data.quote.address,'So11111111111111111111111111111111111111112');
  assert.equal(data.pool.dexId,'meteora-damm-v2');
  assert.equal(data.candles.length,234);
  assert.equal(data.coverage.missingIntervals,54);
  assert.equal(data.coverage.excludedOutsideWindow,54);
  assert.equal(data.coverage.complete,false);
  const rawTimes = new Set(raw.data.attributes.ohlcv_list.map(row => row[0]));
  const independentlyMissing = Array.from({length:288},(_,i) => window.startTimestamp+i*300).filter(t=>!rawTimes.has(t));
  assert.deepEqual(data.coverage.missingTimestamps,independentlyMissing);
  assert.ok(data.candles.every(c=>c.timestamp>=window.startTimestamp && c.timestamp+300<=window.endTimestamp));
  assert.equal(data.candles[0].open,0.00009777646195195643);
  assert.equal(data.volumeUnit,'USD');
});

test('containing-candle boundary excludes next day rather than leaking it', () => {
  const raw = clone(candleRaw);
  raw.data.attributes.ohlcv_list.push([window.endTimestamp,10,12,9,11,100]);
  const data = normalizeCandles(raw, metadata, window, received);
  assert.equal(data.candles.length, 288);
  assert.equal(data.coverage.excludedOutsideWindow, 1);
  assert.ok(data.candles.every(c => c.timestamp + 300 <= window.endTimestamp));
});

test('wrong pool, missing decimals and conflicting candle mint fail closed', () => {
  const wrong = clone(poolRaw); wrong.data.attributes.address = metadata.base.address;
  assert.throws(() => normalizePool(wrong,address,received), { code:'IDENTITY_MISMATCH' });
  const decimals = clone(poolRaw); delete decimals.included.find(x => x.type === 'token').attributes.decimals;
  assert.throws(() => normalizePool(decimals,address,received), { code:'IDENTITY_MISMATCH' });
  const candles = clone(candleRaw); candles.meta.quote.address = metadata.base.address;
  assert.throws(() => normalizeCandles(candles,metadata,window,received), { code:'IDENTITY_MISMATCH' });
});

test('bad numeric shapes, impossible OHLC and duplicates are never imputed', () => {
  for (const edit of [rows => rows[0][1] = '1', rows => rows[0][2] = NaN,
    rows => rows[0][4] = rows[0][2] + 1, rows => rows[0][5] = -1,
    rows => rows[0][0] += 1, rows => rows.push([...rows[0]])]) {
    const raw = clone(candleRaw); edit(raw.data.attributes.ohlcv_list);
    assert.throws(() => normalizeCandles(raw,metadata,window,received), { code:'INVALID_CANDLES' });
  }
});

test('address and calendar guards reject malformed, current and ancient requests', () => {
  assert.equal(validAddress(address), true);
  assert.equal(validAddress('11111111111111111111111111111111111111111111'), false);
  assert.equal(validAddress('https://evil.example'), false);
  for (const [date,code] of [['2026-02-30','INVALID_DATE'], ['2026-12-06','DAY_NOT_COMPLETE'], ['2025-12-05','DATE_OUT_OF_RANGE']]) {
    assert.throws(() => closedDay(date,now), { code });
  }
});

test('actual HTTP handler uses fixed upstream, header-only key and metadata/day cache', async () => {
  const calls = [];
  const api = createApiHandler({ now: () => now, fetchImpl: async (url, options) => {
    calls.push({url,options});
    assert.equal(options.headers['x-cg-pro-api-key'], env.COINGECKO_API_KEY);
    assert.ok(!url.includes(env.COINGECKO_API_KEY));
    assert.equal(options.redirect, 'manual');
    return Response.json(url.includes('/ohlcv/') ? candleRaw : poolRaw);
  }});
  const path = `/api/candles?pool=${address}&date=2026-12-05&quote=usd`;
  const first = await api(request(path),env); assert.equal(first.status,200);
  const body = await first.text(); assert.ok(!body.includes(env.COINGECKO_API_KEY));
  assert.equal(JSON.parse(body).candles.length,288);
  assert.match(JSON.parse(body).source.poolResponseSha256,/^[a-f0-9]{64}$/);
  assert.match(JSON.parse(body).source.candleResponseSha256,/^[a-f0-9]{64}$/);
  assert.equal((await api(request(path),env)).status,200);
  assert.equal((await api(request(`/api/pool?address=${address}`),env)).status,200);
  assert.equal(calls.length,2);
  const parsed = new URL(calls[1].url);
  assert.equal(parsed.searchParams.get('before_timestamp'),String(window.endTimestamp-1));
  assert.equal(parsed.searchParams.get('include_empty_intervals'),'false');
  assert.equal(parsed.searchParams.get('currency'),'usd');
  assert.equal(parsed.searchParams.get('token'),'base');
});

test('quote refusal, invalid pool, incomplete day and methods make no upstream call', async () => {
  const api = createApiHandler({ now: () => now, fetchImpl: () => { throw new Error('must not fetch'); }});
  for (const [url,code] of [[`/api/candles?pool=${address}&date=2026-12-05&quote=quote`,'UNSUPPORTED_QUOTE'],
    ['/api/pool?address=SOL','INVALID_POOL'],[`/api/candles?pool=${address}&date=2026-12-06`,'DAY_NOT_COMPLETE']]) {
    assert.equal((await (await api(request(url),env)).json()).error.code,code);
  }
  assert.equal((await api(new Request(`https://passage.test/api/pool?address=${address}`,{method:'POST'}),env)).status,405);
});

test('missing configuration and provider errors never reflect credentials or provider body', async () => {
  const path = `/api/pool?address=${address}`;
  const absent = createApiHandler({now:()=>now});
  assert.equal((await (await absent(request(path),{})).json()).error.code,'API_NOT_CONFIGURED');
  for (const [status,code] of [[404,'POOL_NOT_FOUND'],[429,'UPSTREAM_RATE_LIMIT'],[401,'UPSTREAM_ACCESS'],[503,'UPSTREAM_UNAVAILABLE']]) {
    const api = createApiHandler({now:()=>now,fetchImpl:async()=>new Response('sensitive-provider-body',{status})});
    const result = await api(request(path),env); const text = await result.text();
    assert.equal(JSON.parse(text).error.code,code);
    assert.ok(!text.includes('sensitive-provider-body')); assert.ok(!text.includes(env.COINGECKO_API_KEY));
  }
});

test('a transport failure is recoverable, and concurrent identical requests coalesce', async () => {
  const failing = createApiHandler({now:()=>now,fetchImpl:async()=>{ throw new Error('private-details'); }});
  const response = await failing(request(`/api/pool?address=${address}`),env);
  assert.deepEqual((await response.json()).error,{code:'UPSTREAM_NETWORK',message:'The data request timed out or could not reach the provider. Try again later.',retryable:true});
  let calls=0;
  const api = createApiHandler({now:()=>now,fetchImpl:async()=>{ calls++; await new Promise(r=>setTimeout(r,10)); return Response.json(poolRaw); }});
  const results = await Promise.all([api(request(`/api/pool?address=${address}`),env),api(request(`/api/pool?address=${address}`),env)]);
  assert.ok(results.every(r=>r.status===200)); assert.equal(calls,1);
});

test('all redirect statuses fail closed without exposing provider body', async () => {
  for (const status of [300,301,302,303,304,307,308,399]) {
    let calls=0;
    const api=createApiHandler({now:()=>now,fetchImpl:async(url,options)=>{
      calls++; assert.ok(url.startsWith('https://pro-api.coingecko.com/'));
      assert.equal(options.redirect,'manual');
      return new Response(status===304?null:'private-provider-body',{status,headers:{Location:'https://untrusted.example/collect'}});
    }});
    const response=await api(request(`/api/pool?address=${address}`),env);
    assert.equal(response.status,502);
    const body=await response.text();assert.equal(JSON.parse(body).error.code,'UPSTREAM_REDIRECT');
    assert.ok(!body.includes('private-provider-body'));assert.ok(!body.includes(env.COINGECKO_API_KEY));
    assert.equal(calls,1);
  }
});

test('real HTTP redirect is not followed and cannot forward the API header', async () => {
  let originHeader;let destinationRequests=0;
  const server=createServer((req,res)=>{
    if(req.url==='/destination'){destinationRequests++;res.writeHead(200);res.end('{}');return;}
    originHeader=req.headers['x-cg-pro-api-key'];
    res.writeHead(302,{Location:`http://127.0.0.1:${server.address().port}/destination`});res.end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const api=createApiHandler({now:()=>now,fetchImpl:(_url,options)=>fetch(`http://127.0.0.1:${server.address().port}/origin`,options)});
    const response=await api(request(`/api/pool?address=${address}`),env);
    assert.equal((await response.json()).error.code,'UPSTREAM_REDIRECT');
    assert.equal(originHeader,env.COINGECKO_API_KEY);
    assert.equal(destinationRequests,0);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
