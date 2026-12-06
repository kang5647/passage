# Public source fixtures

Recorded CoinGecko pool metadata and Dec 5, 2026 UTC five-minute USD/base OHLCV for the exact SOL/USDC Solana pool `58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2`. Collected Dec 6 with two predeclared authenticated read-only requests. No credential is included.

Source: https://www.coingecko.com/en/api and https://www.geckoterminal.com/solana/pools/58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 . Provider-reported observations, not independent onchain verification or executable quotes. Fixtures are for reproducible adapter tests, not live market claims.

The separately predeclared second pool is SIDOOR/SOL, `3peugE6Fm4fpaVvrV2KBFN3nvLbCGEhGoUXDDxAHuscR`, for the same completed day. Its response contains 234 in-window observations and 54 older observations excluded by the day filter. The resulting 54 missing slots remain missing. Neither their cause nor future flow is inferred. Source: https://www.geckoterminal.com/solana/pools/3peugE6Fm4fpaVvrV2KBFN3nvLbCGEhGoUXDDxAHuscR .
