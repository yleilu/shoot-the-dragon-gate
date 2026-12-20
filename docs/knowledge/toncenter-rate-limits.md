# toncenter rate limits

As researched on 2026-12-20.

This note is a knowledge note. It is not a spec and it binds no code. The specs hold the chosen timing values: `docs/specs/architecture.md`, sections *Timeout scheduling* and *Latency stats*. When this note and a spec disagree, the spec wins.

## Marks

Each claim has one mark.

- **[READ]**: the researcher read the claim directly on the source page.
- **[SUM]**: the researcher read the claim in a search summary.
- **[INF]**: the researcher inferred the claim.
- **[JUDGE]**: the claim is a judgment of the researcher. It is not a fact.

The date of each page read is 2026-12-20, unless the entry gives a different date.

Sources, all [READ]:

- https://docs.ton.org/ecosystem/api/toncenter/rate-limit
- https://docs.ton.org/ecosystem/api/toncenter/v2/overview
- the v3 overview page

## Limits

- Without a key: 1 request/s. The page says: "Without any API key, the default rate limit is 1 request per second." The v2 page states the number. The v3 page says "rate-limited to a default value" with no number.
- Free plan key: 10 requests/s, 1 token for each network, shared liteservers. Plus plan: 25. Advanced plan: 100. The limit is the total for each network. Mainnet and testnet are separate.
- The error is HTTP 429 with the JSON `{"ok":false,"result":"Ratelimit exceed","code":429}`. The client must back off.
- A key change can take up to 10 min. Each network needs its own key.
- The docs do not describe a difference for v3. The same plan table applies.
- The Streaming API allows 2 concurrent connections with any token.

Confidence: high.
