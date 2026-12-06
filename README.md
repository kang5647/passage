# Passage

**Read the market. Share the moment.** Investigate an exact Solana pool, select the candles you mean, and share a portable passage with your note attached.

Built for the [Long Tail Consumer Apps track](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/), starting December 6, 2026. Earlier work was idea research and bounded data experiments.

App: https://passage-solana-chart-reader.lunarmouse9.chatgpt.site (owner preview until public release). The submission video will be linked here after separate hosting.

## Try it

The app opens a clearly labelled recorded CoinGecko SOL/USDC example for December 5, 2026 UTC. No key, wallet or account is needed to use the recorded example when the site is public.

1. Inspect the exact pool, token mints, denomination, source times and coverage.
2. Find the largest upper wick or highest reported volume. Focus the explorer and use Left/Right, Home/End, `[` for selection start and `]` for selection end. Buttons provide the same actions. A semantic table exposes full source number strings.
3. Select three candles and add a note. Save a JSON passage, or create a snapshot link. Links contain only selected bars; saved files retain the version history.
4. Reopen the link or file in a fresh browser. The recipient receives the same values, units and note without another market request.
5. Refine the UTC window. The original version remains available. A different pool or day starts a new interpretation.

Unsaved work stays in page memory and clears on reload. Anyone with a snapshot link can read its contents. Long links have a file-download fallback. Browser speech is optional; availability depends on the browser.

## Run locally

Node.js 22 or newer; no npm dependencies or install step.

```sh
git clone https://github.com/kang5647/passage.git
cd passage
npm run build
npm run dev
```

Open http://127.0.0.1:4173. The recorded example works without a key. For fresh completed-day data, copy `.env.example` to `.env`, set `COINGECKO_API_KEY` to your own Pro/Analyst key and restart the server. `.env` is ignored by Git. `PORT` overrides the local port.

```sh
npm test
npm run build
npm run validate
```

Build output is `dist/server/index.js`, a Cloudflare Worker ES module with `default.fetch(request, env, ctx)`. Configure `COINGECKO_API_KEY` as a server-side secret on your own host. `.openai/hosting.json` identifies this project's Sites deployment; replace its project ID when deploying a separate copy. Edit `app/*` and `worker/api.js`; `worker/index.js` is composed by the build script. Local macOS development can also read the author's existing Keychain entry; other environments simply use `.env` or the environment variable.

## How CoinGecko API is used

CoinGecko Onchain API supplies exact Solana pool metadata and five-minute OHLCV. The server requests `/onchain/networks/solana/pools/{address}` with token metadata and `/onchain/networks/solana/pools/{address}/ohlcv/minute` with `aggregate=5`, `currency=usd` and `token=base`. The browser receives normalized candles, token identities, UTC windows, coverage and source receipts; it never receives the key.

Fresh requests accept completed UTC days within the recent history limit. Prices are USD per base token. Unsupported quote-token denomination is explicitly refused. Missing intervals remain missing. Metadata and candles have separate fetched-at receipts and response hashes; these are provenance aids, not proof of provider authenticity. A five-minute bounded isolate cache and request coalescing reduce repeated provider calls; the per-isolate rate limit is not a global quota guarantee.

**Powered by [CoinGecko API](https://www.coingecko.com/en/api/).** Attribution appears alongside the data and travels in exports. Recorded data is dated, not a live executable quote. CoinGecko does not endorse Passage. Third-party data retains its provider's terms and is not covered by the software license. Complimentary hackathon access expires December 31, 2026; recorded passages remain usable independently of fresh API access.

## How Solana is used

The working object is an actual Solana DEX pool, including its exact pool address and base/quote mint identities. This identity drives inspection, portable selections and correction history. Passage is read-only and requires no wallet connection or transaction.

## Screenshots

![Pool identity and candle reader](app/docs/screenshots/overview.png)
![Selected passage and annotation](app/docs/screenshots/selected-note.png)
![Corrected UTC window with original version preserved](app/docs/screenshots/correction.png)

## Verification and limits

The backend's 11 Node tests cover exact source identity, real missing intervals, completed-day filtering, malformed data, base58 addresses, sanitized failures, caching and concurrent requests. Recorded adapter fixtures contain no key.

Independent local Chromium checks exercised keyboard navigation, exact three-bar selection, annotation, file and fragment-link reopening in fresh contexts, zero recipient API requests, preserved corrections, second-pool gaps, cross-pool note isolation and hostile imports. Mobile layout was checked at 390px. Optional browser harness commands are documented in `tests/README.md`.

These are technical checks, not a blind-user study, VoiceOver certification, customer validation or proof of preference. Accessible Trade Terminal and TradingView already offer accessible chart navigation; Passage focuses on the complete exact-pool → selected evidence → recipient reopening → correction workflow. A full comparative user study remains outstanding.

Provider-reported volume is not signed flow or available liquidity. Missing intervals do not establish zero prices. Wicks do not establish causes or predict returns. Pool identity is provider-reported, not independently verified on-chain. Imported passages are untrusted snapshots, not authenticated market records.

## Implementation

Vanilla HTML/CSS/JavaScript, SVG candles, a semantic HTML table, optional browser speech, and a server-only Worker adapter. No chart framework, AI service, database or paid dependency is required. Source code is MIT licensed; see `LICENSE`.

Demo recordings and renders are kept outside the repository. Only links, screenshots, scripts and lightweight provenance belong here.
