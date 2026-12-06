/* Passage: one shared visual / nonvisual state. No credentials or wallet code. */
'use strict';
(() => {
  const start = () => {
  const $ = id => document.getElementById(id);
  const DEFAULT_POOL = '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2';
  const FORMAT = 'passage-project';
  const MAX_FILE = 2 * 1024 * 1024;
  let versions = [], currentId = null, focused = 0, busy = false, announcementTimer;
  const active = () => versions.find(v => v.id === currentId);
  const clone = value => JSON.parse(JSON.stringify(value));
  const fmt = n => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 10, notation: Math.abs(n) > 0 && Math.abs(n) < 0.000001 ? 'scientific' : 'standard' }).format(n);
  const time = t => new Date(t * 1000).toISOString().slice(11, 16);
  const dateTime = t => new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const id = () => globalThis.crypto?.randomUUID?.() || 'p-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  function element(tag, text, className) {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (className) n.className = className;
    return n;
  }
  function say(message) {
    clearTimeout(announcementTimer);
    announcementTimer = setTimeout(() => { $('announcement').textContent = message; }, 100);
  }
  function notice(message, kind = '') {
    $('notice').className = 'notice' + (kind ? ' ' + kind : '');
    $('notice').textContent = message;
  }
  function setBusy(value) {
    busy = value;
    $('load').disabled = value;
    $('load').textContent = value ? 'Opening source…' : 'Open passage';
    $('source-form').setAttribute('aria-busy', String(value));
  }
  function poolAddress(value) {
    const input = value.trim();
    let address = input;
    if (/^https?:\/\//i.test(input)) {
      let u; try { u = new URL(input); } catch { throw new Error('Enter a valid Solana pool address or GeckoTerminal pool link.'); }
      if (!/(^|\.)geckoterminal\.com$/i.test(u.hostname)) throw new Error('Use an exact Solana pool address or a GeckoTerminal Solana pool link.');
      const match = u.pathname.match(/\/solana\/pools\/([1-9A-HJ-NP-Za-km-z]+)/);
      if (!match) throw new Error('That link does not identify a Solana pool.');
      address = match[1];
    }
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) throw new Error('A Solana pool address uses 32–44 base58 characters. Check the pool, rather than a token ticker.');
    return address;
  }
  function completedDay(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Choose a completed UTC day.');
    const start = Date.parse(value + 'T00:00:00Z');
    if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== value) throw new Error('That date is not valid.');
    const today = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
    if (start >= today) throw new Error('Choose a completed UTC day. Today can contain unfinished candles.');
    return value;
  }
  function safeLink(value) {
    try { const u = new URL(value); return u.protocol === 'https:' && /(^|\.)(coingecko\.com|geckoterminal\.com)$/.test(u.hostname) ? u.href : null; } catch { return null; }
  }
  function validateData(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The snapshot is missing its market data.');
    if (data.pool?.network !== 'solana') throw new Error('This reader requires an explicitly identified Solana pool.');
    poolAddress(data.pool.address);
    for (const token of [data.base, data.quote]) {
      if (!token || typeof token.symbol !== 'string' || token.symbol.length > 40 || typeof token.address !== 'string') throw new Error('The snapshot is missing exact base/quote token identity.');
      poolAddress(token.address);
    }
    if (data.base.address === data.quote.address) throw new Error('Base and quote must identify different tokens. This snapshot was not opened.');
    if (typeof data.priceUnit !== 'string' || !data.priceUnit || data.priceUnit.length > 100 || typeof data.volumeUnit !== 'string' || data.volumeUnit.length > 100) throw new Error('Explicit price and volume units are required.');
    if (data.intervalSeconds !== 300) throw new Error('This version of Passage supports five-minute candles.');
    if (!Array.isArray(data.candles) || data.candles.length < 1 || data.candles.length > 1000) throw new Error('The source returned no supported candles, or exceeded the 1,000-row limit. Try a different completed day.');
    const start = Number(data.window?.startTimestamp), end = Number(data.window?.endTimestamp);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 86400 + 300) throw new Error('The snapshot has an invalid UTC window.');
    let last = -Infinity;
    for (const c of data.candles) {
      if (!c || !['timestamp', 'open', 'high', 'low', 'close', 'volume'].every(k => typeof c[k] === 'number' && Number.isFinite(c[k]))) throw new Error('A candle contains invalid numbers. No values were filled in.');
      if (!Number.isInteger(c.timestamp) || c.timestamp % 300 || c.timestamp <= last || c.timestamp < start || c.timestamp + 300 > end) throw new Error('Candle timestamps are duplicated, unordered, or outside the declared window.');
      if (Math.min(c.open, c.high, c.low, c.close) <= 0 || c.volume < 0 || c.high < Math.max(c.open, c.close, c.low) || c.low > Math.min(c.open, c.close, c.high)) throw new Error('A candle has inconsistent OHLCV values.');
      last = c.timestamp;
    }
    if (!data.source || typeof data.source.provider !== 'string') throw new Error('The snapshot is missing provider attribution.');
    const actualTimes = new Set(data.candles.map(c => c.timestamp)), missing = [];
    for (let t = start; t < end; t += 300) if (!actualTimes.has(t)) missing.push(t);
    data.coverage = { expectedIntervals: Math.round((end - start) / 300), returnedIntervals: data.candles.length, missingIntervals: missing.length, missingTimestamps: missing, complete: !missing.length, syntheticIntervals: 0 };
    return data;
  }
  function validateVersion(v) {
    if (!v || typeof v !== 'object' || typeof v.note !== 'string' || v.note.length > 2000) throw new Error('A saved version has an invalid note.');
    validateData(v.data);
    const n = v.data.candles.length;
    if (v.selection !== null && (!Array.isArray(v.selection) || v.selection.length !== 2 || !v.selection.every(i => Number.isInteger(i) && i >= 0 && i < n))) throw new Error('A saved selection points outside its candles.');
    if (typeof v.createdAt !== 'string' || !Number.isFinite(Date.parse(v.createdAt))) throw new Error('A saved version has no valid creation time.');
    return { id: id(), createdAt: v.createdAt, note: v.note, selection: v.selection, data: v.data, label: typeof v.label === 'string' ? v.label.slice(0, 100) : 'Reopened snapshot' };
  }
  async function api(path) {
    const response = await fetch(path, { headers: { Accept: 'application/json' } });
    let data; try { data = await response.json(); } catch { throw new Error('The market source returned an unreadable response. Try again later; your existing work is unchanged.'); }
    if (!response.ok || data.error) throw new Error(data.error?.message || 'The market source could not complete this request.');
    return data;
  }
  function syncControls(v) {
    $('pool').value = v.data.pool.address;
    $('day').value = new Date(v.data.window.startTimestamp * 1000).toISOString().slice(0, 10);
    $('quote').value = v.data.source.currency === 'token' ? 'quote' : 'usd';
  }
  function rememberCurrent() { if (active()) active().note = $('note').value; }
  async function loadSource(event) {
    event?.preventDefault();
    if (busy) return;
    let address, day;
    try { address = poolAddress($('pool').value); day = completedDay($('day').value); } catch (e) { notice(e.message, 'error'); say(e.message); return; }
    const quoteMode = $('quote').value;
    if (versions.length >= 10) { notice('Your workspace already has ten preserved versions. Save your project and clear the workspace before opening another source. Nothing was removed.', 'warning'); return; }
    rememberCurrent(); setBusy(true); notice('Opening the exact pool and completed-day candles…');
    try {
      const data = validateData(await api('/api/candles?' + new URLSearchParams({ pool: address, date: day, quote: quoteMode })));
      if (data.pool.address !== address) throw new Error('Returned pool identity did not match your request. The result was not opened.');
      const prior = active();
      const sameContext = prior && prior.data.pool.address === data.pool.address && prior.data.base.address === data.base.address && prior.data.quote.address === data.quote.address && prior.data.priceUnit === data.priceUnit && new Date(prior.data.window.startTimestamp * 1000).toISOString().slice(0, 10) === day;
      const v = { id: id(), createdAt: new Date().toISOString(), data, note: sameContext ? prior.note : '', selection: null, label: prior ? 'Corrected source / window' : 'Original source' };
      if (sameContext && prior?.selection) {
        const selectedTimes = prior.selection.map(i => prior.data.candles[i].timestamp);
        const indices = selectedTimes.map(t => data.candles.findIndex(c => c.timestamp === t));
        if (indices.every(i => i >= 0)) v.selection = indices;
      }
      versions.push(v);
      currentId = v.id; focused = v.selection?.[0] ?? 0;
      renderAll();
      const missing = data.coverage?.missingIntervals ?? Math.max(0, Math.round((data.window.endTimestamp - data.window.startTimestamp) / 300) - data.candles.length);
      notice(`${data.candles.length} candles opened. ${missing ? missing + ' expected intervals are absent; no candles were invented.' : 'All expected five-minute intervals are present.'} ${prior ? sameContext ? 'Previous version preserved. Review your copied note and retained selection against this window.' : 'New market or day: note and selection start empty. Your previous interpretation is preserved in its original version.' : 'This is a completed-day snapshot, not a live quote.'}`, missing ? 'warning' : '');
      $('explorer').focus(); say(`Opened ${data.base.symbol} priced in ${data.priceUnit}. ${data.candles.length} candles. ${prior ? 'Previous version preserved.' : ''}`);
    } catch (e) { notice(e.message + (active() ? ' Your existing passage is unchanged.' : ''), 'error'); say(e.message); if (active()) syncControls(active()); }
    finally { setBusy(false); }
  }
  function renderIdentity(v) {
    const d = v.data, rows = [
      ['Network', 'Solana'], ['Pool', d.pool.address], ['Base token', `${d.base.symbol} · ${d.base.address}`], ['Quote token', `${d.quote.symbol} · ${d.quote.address}`],
      ['Price / volume', `${d.priceUnit} per ${d.base.symbol} / reported volume in ${d.volumeUnit}`], ['UTC window', `${dateTime(d.window.startTimestamp)} → ${dateTime(d.window.endTimestamp)} (end excluded)`],
      ['Captured', d.source.candlesFetchedAt || d.source.fetchedAt || 'Unknown capture time; imported snapshot'], ['Metadata captured', d.source.poolMetadataFetchedAt || 'Not separately supplied'],
      ['Coverage', `${d.candles.length} returned; ${d.coverage?.missingIntervals ?? 'unknown'} absent expected intervals. Missing is not zero activity.`],
      ['Provider', d.source.provider], ['Interpretation limit', 'Reported aggregate candles do not identify why a wick occurred, buy pressure, available liquidity or executable prices.']
    ];
    if (Array.isArray(d.source.limitations)) rows.push(['Source limits', d.source.limitations.join(' ')]);
    const dl = $('identity-list'); dl.replaceChildren();
    rows.forEach(([k, value]) => { dl.append(element('dt', k), element('dd', value)); });
  }
  function renderAll() {
    const v = active(); if (!v) return;
    const d = v.data;
    $('workspace').hidden = false;
    document.body.classList.add('workspace-loaded');
    syncControls(v);
    $('pair-name').textContent = `${d.base.symbol} / ${d.quote.symbol}`;
    $('source-kind').textContent = d.source.replay || d.source.mode === 'recorded-example' ? 'RECORDED EXAMPLE · COINGECKO DATA' : 'COMPLETED-DAY MARKET SNAPSHOT';
    $('source-details').textContent = `${new Date(d.window.startTimestamp * 1000).toISOString().slice(0, 10)} UTC · ${d.pool.dex || 'DEX pool'} · price ${d.priceUnit} · volume ${d.volumeUnit}`;
    const url = safeLink(d.source.url) || `https://www.geckoterminal.com/solana/pools/${d.pool.address}`;
    $('source-link').href = url;
    $('bar-count').textContent = `${d.candles.length} candles · 5 min`;
    $('chart-unit').textContent = `${d.base.symbol} price in ${d.priceUnit} · volume in ${d.volumeUnit}`;
    renderIdentity(v);
    const jump = $('jump'); jump.replaceChildren();
    d.candles.forEach((c, i) => { const o = element('option', time(c.timestamp) + ' UTC'); o.value = i; jump.append(o); });
    $('note').value = v.note;
    const dayStart = Date.parse(new Date(d.window.startTimestamp * 1000).toISOString().slice(0, 10) + 'T00:00:00Z') / 1000;
    $('window-start').value = Math.floor((d.window.startTimestamp - dayStart) / 3600);
    $('window-end').value = Math.ceil((d.window.endTimestamp - dayStart) / 3600);
    renderTable(); renderFocus(false); renderSelection(); renderVersions();
  }
  function renderTable() {
    const d = active().data, body = $('candle-rows'); body.replaceChildren();
    $('table-caption').textContent = `Exact five-minute OHLC values in ${d.priceUnit}; reported volume in ${d.volumeUnit}. UTC. Choose a candle with the jump control above; this table contains all returned rows.`;
    const fragment = document.createDocumentFragment();
    d.candles.forEach((c, i) => { const tr = document.createElement('tr'); tr.dataset.index = i;
      tr.append(element('th', time(c.timestamp))); tr.firstChild.scope = 'row';
      ['open', 'high', 'low', 'close', 'volume'].forEach(k => tr.append(element('td', String(c[k]))));
      tr.addEventListener('click', () => { focused = i; renderFocus(true); });
      fragment.append(tr);
    });
    body.append(fragment);
  }
  function focusedDescription() {
    const d = active().data, c = d.candles[focused];
    return `${dateTime(c.timestamp)}. Open ${fmt(c.open)}, high ${fmt(c.high)}, low ${fmt(c.low)}, close ${fmt(c.close)}, in ${d.priceUnit}. Reported volume ${fmt(c.volume)} ${d.volumeUnit}. Candle ${focused + 1} of ${d.candles.length}.`;
  }
  function renderFocus(announce = true) {
    const v = active(); if (!v) return;
    const d = v.data, c = d.candles[focused];
    $('focused-time').textContent = time(c.timestamp) + ' – ' + time(c.timestamp + 300);
    $('focused-index').textContent = `${focused + 1} / ${d.candles.length}`;
    const dl = $('focused-values'); dl.replaceChildren();
    [['Open', c.open, d.priceUnit], ['High', c.high, d.priceUnit], ['Low', c.low, d.priceUnit], ['Close', c.close, d.priceUnit], ['Reported volume', c.volume, d.volumeUnit], ['Upper wick', Math.max(0, c.high - Math.max(c.open, c.close)), d.priceUnit]].forEach(([name, value, unit]) => {
      const group = element('div'); group.append(element('dt', `${name} · ${unit}`), element('dd', fmt(value))); dl.append(group);
    });
    $('jump').value = focused; $('previous').disabled = focused === 0; $('next').disabled = focused === d.candles.length - 1;
    $('candle-rows').querySelectorAll('tr').forEach((tr, i) => { tr.classList.toggle('focused', i === focused); if (i === focused) tr.setAttribute('aria-current', 'true'); else tr.removeAttribute('aria-current'); });
    renderChart(); if (announce) say(focusedDescription());
  }
  function renderChart() {
    const v = active(); if (!v) return;
    const d = v.data, candles = d.candles, W = 900, H = 280, left = 18, right = 76, top = 15, bottom = 192, plotWidth = W - left - right;
    const low = Math.min(...candles.map(c => c.low)), high = Math.max(...candles.map(c => c.high)), pad = (high - low) * .08 || high * .01;
    const min = low - pad, max = high + pad, maxVol = Math.max(...candles.map(c => c.volume)) || 1;
    const x = t => left + ((t - d.window.startTimestamp) / (d.window.endTimestamp - d.window.startTimestamp)) * plotWidth;
    const y = p => bottom - (p - min) / (max - min) * (bottom - top);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('aria-hidden', 'true');
    const add = (tag, attrs, text) => { const n = document.createElementNS(svg.namespaceURI, tag); Object.entries(attrs).forEach(([k, value]) => n.setAttribute(k, String(value))); if (text !== undefined) n.textContent = text; svg.append(n); return n; };
    for (let i = 0; i <= 3; i++) { const p = min + (max - min) * i / 3, cy = y(p); add('line', { x1: left, x2: W - right + 5, y1: cy, y2: cy, stroke: '#2c4033', 'stroke-dasharray': '3 5' }); add('text', { x: W - right + 13, y: cy + 4, fill: '#a7bcaa', 'font-size': 11, 'font-family': 'monospace' }, fmt(p)); }
    if (v.selection) { const [a, b] = [...v.selection].sort((a, b) => a - b); add('rect', { x: x(candles[a].timestamp), y: top, width: Math.max(3, x(candles[b].timestamp + 300) - x(candles[a].timestamp)), height: 235, fill: '#ceef83', opacity: .09 }); }
    const width = Math.max(1, Math.min(12, plotWidth / ((d.window.endTimestamp - d.window.startTimestamp) / 300) * .64));
    candles.forEach((c, i) => { const cx = x(c.timestamp + 150), up = c.close >= c.open, color = i === focused ? '#f0ffca' : up ? '#b9d994' : '#759283';
      add('line', { x1: cx, x2: cx, y1: y(c.high), y2: y(c.low), stroke: color, 'stroke-width': i === focused ? 2 : 1 });
      add('rect', { x: cx - width / 2, y: Math.min(y(c.open), y(c.close)), width, height: Math.max(1.5, Math.abs(y(c.open) - y(c.close))), fill: color });
      add('rect', { x: cx - width / 2, y: 250 - c.volume / maxVol * 36, width, height: Math.max(.6, c.volume / maxVol * 36), fill: i === focused ? '#ceef83' : '#425c45' });
    });
    const cx = x(candles[focused].timestamp + 150); add('line', { x1: cx, x2: cx, y1: top, y2: 252, stroke: '#ceef83', 'stroke-width': 1, 'stroke-dasharray': '4 4' });
    for (let i = 0; i <= 4; i++) { const t = d.window.startTimestamp + (d.window.endTimestamp - d.window.startTimestamp) * i / 4; add('text', { x: x(t), y: 272, fill: '#a7bcaa', 'font-size': 11, 'text-anchor': i === 0 ? 'start' : i === 4 ? 'end' : 'middle', 'font-family': 'monospace' }, time(t)); }
    svg.addEventListener('click', event => { const rect = svg.getBoundingClientRect(), px = (event.clientX - rect.left) / rect.width * W, t = d.window.startTimestamp + (px - left) / plotWidth * (d.window.endTimestamp - d.window.startTimestamp); focused = candles.reduce((best, c, i) => Math.abs(c.timestamp + 150 - t) < Math.abs(candles[best].timestamp + 150 - t) ? i : best, 0); renderFocus(true); });
    $('chart').replaceChildren(svg);
  }
  function renderSelection() {
    const v = active(); if (!v) return;
    const selected = v.selection;
    if (selected) {
      const [a, b] = [...selected].sort((a, b) => a - b), d = v.data, rows = d.candles.slice(a, b + 1), first = rows[0], last = rows[rows.length - 1];
      $('selection-range').textContent = `${time(first.timestamp)} – ${time(last.timestamp + 300)} UTC`;
      $('selection-summary').textContent = `${rows.length} returned candle${rows.length === 1 ? '' : 's'} · ${((last.close / first.open - 1) * 100).toFixed(2)}% open-to-close · ${fmt(rows.reduce((n, c) => n + c.volume, 0))} ${d.volumeUnit} reported volume. Gaps remain unfilled.`;
    } else { $('selection-range').textContent = 'No bars selected yet'; $('selection-summary').textContent = 'Focus a candle, then set a start and end.'; }
    $('export').disabled = !selected; $('copy-link').disabled = !selected; $('clear-selection').disabled = !selected;
    $('candle-rows').querySelectorAll('tr').forEach((tr, i) => tr.classList.toggle('selected', !!selected && i >= Math.min(...selected) && i <= Math.max(...selected)));
    renderChart();
  }
  function renderVersions() {
    const list = $('versions'); list.replaceChildren();
    versions.forEach((v, i) => { const li = element('li'), button = element('button'); button.type = 'button'; button.setAttribute('aria-current', String(v.id === currentId));
      const date = new Date(v.data.window.startTimestamp * 1000).toISOString().slice(0, 10);
      button.append(element('span', `V${i + 1} · ${date} · ${v.data.priceUnit}`), element('span', v.id === currentId ? 'Viewing' : 'Reopen'));
      button.addEventListener('click', () => { rememberCurrent(); currentId = v.id; focused = v.selection?.[0] ?? 0; renderAll(); notice(`Reopened preserved version ${i + 1}. No market data was refetched.`); say(`Version ${i + 1} reopened. ${v.note ? 'Your note is preserved.' : ''}`); }); li.append(button); list.append(li);
    });
  }
  function mark(which) {
    const v = active(); if (!v) return;
    if (!v.selection) v.selection = [focused, focused]; else v.selection[which] = focused;
    renderSelection(); $('chart').focus(); say(`${which === 0 ? 'Start' : 'End'} set at ${time(v.data.candles[focused].timestamp)} UTC. ${$('selection-range').textContent}.`);
  }
  function project() { rememberCurrent(); return { format: FORMAT, version: 1, exportedAt: new Date().toISOString(), activeVersion: versions.findIndex(v => v.id === currentId), versions: clone(versions).map(({ id: ignored, ...v }) => v) }; }
  function download() {
    const v = active(); if (!v?.selection) return;
    const blob = new Blob([JSON.stringify(project(), null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `passage-${v.data.base.symbol.replace(/[^a-z0-9]/gi, '')}-${new Date(v.data.window.startTimestamp * 1000).toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    notice('Passage saved with exact rows, source context, your note and all preserved versions. Reopen the JSON file here.'); say('Passage saved.');
  }
  function openProject(p, origin) {
    if (p?.format !== FORMAT || p.version !== 1 || !Array.isArray(p.versions) || p.versions.length < 1 || p.versions.length > 10 || !Number.isInteger(p.activeVersion) || p.activeVersion < 0 || p.activeVersion >= p.versions.length) throw new Error('This is not a supported Passage v1 project.');
    const incoming = p.versions.map(validateVersion); rememberCurrent();
    if (versions.length + incoming.length > 10) throw new Error('That file would exceed ten workspace versions. Save your existing work and clear the workspace before importing it.');
    versions.push(...incoming); currentId = incoming[p.activeVersion].id; focused = active().selection?.[0] ?? 0;
    renderAll(); notice(`${origin} reopened. Exact saved values were used; no market request was made. Imported notes are another person's interpretation.`, 'warning'); $('explorer').focus();
  }
  function bytesToBase64(bytes) { let s = ''; for (const n of bytes) s += String.fromCharCode(n); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function base64ToBytes(value) { if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('The snapshot link is malformed.'); const s = atob(value.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); }
  async function boundedStream(stream) { const reader = stream.getReader(), chunks = []; let size = 0; while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > MAX_FILE) { await reader.cancel(); throw new Error('The snapshot exceeds the 2 MB safety limit.'); } chunks.push(value); } const out = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; } return out; }
  async function share() {
    const v = active(); if (!v?.selection) return;
    rememberCurrent(); const [a, b] = [...v.selection].sort((a, b) => a - b);
    if (b - a + 1 > 64) { notice('Snapshot links support up to 64 selected candles. Choose a shorter passage or save the full JSON file.', 'warning'); return; }
    const copy = clone(v); delete copy.id;
    copy.data.candles = copy.data.candles.slice(a, b + 1);
    copy.data.source.originalRequestedWindow = clone(copy.data.window);
    const rows = copy.data.candles, start = rows[0].timestamp, end = rows[rows.length - 1].timestamp + 300, timestamps = new Set(rows.map(c => c.timestamp)), missing = [];
    for (let t = start; t < end; t += 300) if (!timestamps.has(t)) missing.push(t);
    copy.data.window = { start: new Date(start * 1000).toISOString(), end: new Date(end * 1000).toISOString(), startTimestamp: start, endTimestamp: end };
    copy.data.coverage = { expectedIntervals: (end - start) / 300, returnedIntervals: rows.length, missingIntervals: missing.length, missingTimestamps: missing, complete: !missing.length, syntheticIntervals: 0 };
    copy.selection = [0, rows.length - 1]; copy.label = 'Shared selected excerpt';
    const p = { format: FORMAT, version: 1, exportedAt: new Date().toISOString(), activeVersion: 0, versions: [copy] }, bytes = new TextEncoder().encode(JSON.stringify(p));
    let mode = 'j1', packed = bytes;
    if ('CompressionStream' in window) { packed = await boundedStream(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))); mode = 'g1'; }
    const url = location.origin + location.pathname + '#passage=' + mode + '.' + bytesToBase64(packed);
    if (url.length > 24000) { notice('This passage makes a long link. Save the JSON file for a reliable handoff.', 'warning'); return; }
    try { await navigator.clipboard.writeText(url); $('link-fallback').hidden = true; notice('Snapshot link copied. It contains the selected public rows and your note; anyone with the link can read them. No upload was made.'); }
    catch { $('link-fallback').hidden = false; $('share-url').value = url; $('share-url').focus(); $('share-url').select(); notice('Clipboard access was unavailable. Copy the link from the selected text field; your passage is unchanged.', 'warning'); }
  }
  async function loadFragment() {
    if (!location.hash.startsWith('#passage=')) return;
    try {
      if (location.hash.length > 65000) throw new Error('That snapshot link exceeds the supported size. Ask for a saved JSON passage.');
      const payload = location.hash.slice(9), dot = payload.indexOf('.'), mode = payload.slice(0, dot), packed = base64ToBytes(payload.slice(dot + 1));
      let bytes = packed;
      if (mode === 'g1') { if (!('DecompressionStream' in window)) throw new Error('This browser cannot reopen compressed links. Ask for a saved JSON passage or use a current browser.'); bytes = await boundedStream(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))); }
      else if (mode !== 'j1') throw new Error('This snapshot link uses an unsupported version.');
      if (bytes.length > MAX_FILE) throw new Error('The snapshot is too large.');
      openProject(JSON.parse(new TextDecoder().decode(bytes)), 'Shared passage');
    } catch (e) { notice('Could not reopen this link: ' + e.message, 'error'); }
  }
  function clearWorkspace() {
    if (versions.length && !confirm('Clear all in-page versions and notes? Save your passage first if you want to keep it.')) return;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    versions = []; currentId = null; focused = 0; $('workspace').hidden = true; $('link-fallback').hidden = true; $('note').value = ''; $('import-file').value = '';
    document.body.classList.remove('workspace-loaded');
    history.replaceState(null, '', location.pathname + location.search); notice('Workspace cleared. Saved files and links remain yours.'); $('pool').focus();
  }
  async function openExample() {
    if (busy) return;
    rememberCurrent(); setBusy(true); notice('Opening the recorded CoinGecko example. This does not request a live market quote.');
    try {
      const data = validateData(await api('/api/example'));
      data.source.mode = 'recorded-example';
      const v = { id: id(), createdAt: new Date().toISOString(), data, note: '', selection: null, label: 'Recorded SOL / USDC example' };
      if (versions.length >= 10) throw new Error('Save and clear your workspace before opening another example; the ten-version limit is reached.');
      versions.push(v); currentId = v.id; focused = 0; renderAll();
      notice(`Recorded example opened: ${data.candles.length} actual CoinGecko candles. Captured ${data.source.candlesFetchedAt || data.source.fetchedAt || 'at the time recorded in source details'}. Not a live quote.`);
    } catch (e) { notice('Could not open the recorded example: ' + e.message, 'error'); }
    finally { setBusy(false); }
  }
  function refineWindow(event) {
    event.preventDefault(); const prior = active(); if (!prior) return;
    rememberCurrent();
    const startHour = Number($('window-start').value), endHour = Number($('window-end').value);
    if (startHour >= endHour) { notice('The UTC window must end after it starts. Your previous passage is unchanged.', 'error'); return; }
    if (versions.length >= 10) { notice('The workspace already has ten versions. Save your project and clear it before creating another.', 'warning'); return; }
    const date = new Date(prior.data.window.startTimestamp * 1000).toISOString().slice(0, 10), dayStart = Date.parse(date + 'T00:00:00Z') / 1000;
    const start = dayStart + startHour * 3600, end = dayStart + endHour * 3600;
    const candidates = versions.filter(v => v.data.pool.address === prior.data.pool.address && v.data.priceUnit === prior.data.priceUnit && v.data.window.startTimestamp <= start && v.data.window.endTimestamp >= end);
    const source = candidates.sort((a, b) => b.data.candles.length - a.data.candles.length)[0];
    if (!source) { notice('That wider window is not present in this snapshot. Open the completed UTC day from the source controls; your saved versions will remain.', 'warning'); return; }
    const data = clone(source.data), rows = data.candles.filter(c => c.timestamp >= start && c.timestamp + 300 <= end);
    if (!rows.length) { notice('There are no returned candles in that window. Missing intervals have not been filled. Choose a different window; your existing passage is unchanged.', 'warning'); return; }
    const timestamps = new Set(rows.map(c => c.timestamp)), missing = [];
    for (let t = start; t < end; t += 300) if (!timestamps.has(t)) missing.push(t);
    data.source.originalRequestedWindow ||= clone(data.window);
    data.window = { start: new Date(start * 1000).toISOString(), end: new Date(end * 1000).toISOString(), startTimestamp: start, endTimestamp: end };
    data.candles = rows;
    data.coverage = { expectedIntervals: (end - start) / 300, returnedIntervals: rows.length, missingIntervals: missing.length, missingTimestamps: missing, complete: !missing.length, syntheticIntervals: 0 };
    const selectedTimes = prior.selection?.map(i => prior.data.candles[i].timestamp), indices = selectedTimes?.map(t => rows.findIndex(c => c.timestamp === t));
    const v = { id: id(), createdAt: new Date().toISOString(), data, note: prior.note, selection: indices?.every(i => i >= 0) ? indices : null, label: 'Corrected UTC window' };
    versions.push(v); currentId = v.id; focused = v.selection?.[0] ?? 0; renderAll();
    notice(`UTC window corrected to ${String(startHour).padStart(2, '0')}:00–${String(endHour).padStart(2, '0')}:00. Previous version preserved; no new market fetch. Review the copied note${v.selection ? ' and retained selection' : ' and choose a new selection'}.`);
    say('Corrected window opened. Original version preserved. ' + (v.selection ? 'Selection retained.' : 'Select new bars in this window.'));
  }
  $('source-form').addEventListener('submit', loadSource);
  $('example').addEventListener('click', openExample);
  $('window-form').addEventListener('submit', refineWindow);
  $('previous').addEventListener('click', () => { if (active()) { focused = Math.max(0, focused - 1); renderFocus(); } });
  $('next').addEventListener('click', () => { if (active()) { focused = Math.min(active().data.candles.length - 1, focused + 1); renderFocus(); } });
  $('jump').addEventListener('change', () => { focused = Number($('jump').value); renderFocus(); });
  $('chart').addEventListener('keydown', e => { if (!active() || e.altKey || e.ctrlKey || e.metaKey) return; if (e.key === '[' || e.key === ']') { e.preventDefault(); mark(e.key === '[' ? 0 : 1); return; } let next = focused; if (e.key === 'ArrowLeft') next--; else if (e.key === 'ArrowRight') next++; else if (e.key === 'Home') next = 0; else if (e.key === 'End') next = active().data.candles.length - 1; else return; e.preventDefault(); focused = Math.max(0, Math.min(active().data.candles.length - 1, next)); renderFocus(); });
  $('mark-start').addEventListener('click', () => mark(0)); $('mark-end').addEventListener('click', () => mark(1));
  $('clear-selection').addEventListener('click', () => { if (active()) { active().selection = null; renderSelection(); say('Selection cleared. Your note remains.'); } });
  $('note').addEventListener('input', rememberCurrent);
  $('find-wick').addEventListener('click', () => { const cs = active()?.data.candles; if (!cs) return; focused = cs.reduce((best, c, i) => c.high - Math.max(c.open, c.close) > cs[best].high - Math.max(cs[best].open, cs[best].close) ? i : best, 0); renderFocus(); $('chart').focus(); say('Largest upper wick in the loaded window. ' + focusedDescription() + ' This does not identify its cause.'); });
  $('find-volume').addEventListener('click', () => { const cs = active()?.data.candles; if (!cs) return; focused = cs.reduce((best, c, i) => c.volume > cs[best].volume ? i : best, 0); renderFocus(); $('chart').focus(); say('Highest reported volume in the loaded window. ' + focusedDescription()); });
  $('export').addEventListener('click', download); $('copy-link').addEventListener('click', () => share().catch(e => notice('Could not create a link. Save your JSON passage instead. ' + e.message, 'error')));
  $('import-file').addEventListener('change', async () => { const f = $('import-file').files[0]; if (!f) return; try { if (f.size > MAX_FILE) throw new Error('Files must be smaller than 2 MB.'); openProject(JSON.parse(await f.text()), 'Saved passage'); } catch (e) { notice('Could not reopen the file: ' + e.message + ' Your existing work is unchanged.', 'error'); } finally { $('import-file').value = ''; } });
  $('reset').addEventListener('click', clearWorkspace);
  $('speak').addEventListener('click', () => { if (!active()) return; if (!('speechSynthesis' in window)) { notice('Browser speech is unavailable. Exact values remain in the structured reader and table.', 'warning'); return; } speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(focusedDescription()); utterance.lang = 'en-US'; utterance.rate = .9; $('speak').setAttribute('aria-pressed', 'true'); const stop = () => $('speak').setAttribute('aria-pressed', 'false'); utterance.onend = stop; utterance.onerror = stop; speechSynthesis.speak(utterance); });
  $('stop-speech').addEventListener('click', () => { if ('speechSynthesis' in window) speechSynthesis.cancel(); $('speak').setAttribute('aria-pressed', 'false'); });
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10); $('day').max = yesterday;
  for (let i = 0; i <= 24; i++) { const text = String(i).padStart(2, '0') + ':00'; if (i < 24) { const option = element('option', text); option.value = i; $('window-start').append(option); } if (i > 0) { const option = element('option', text); option.value = i; $('window-end').append(option); } }
  $('window-end').value = 24;
  window.addEventListener('hashchange', loadFragment);
  if (location.hash.startsWith('#passage=')) loadFragment(); else openExample();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
