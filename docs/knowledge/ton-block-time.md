# TON block time

As researched on 2026-12-20.

This note is a knowledge note. It is not a spec and it binds no code. The specs hold the chosen timing values: `docs/specs/architecture.md`, sections *Timeout scheduling* and *Latency stats*. When this note and a spec disagree, the spec wins.

## Marks

Each claim has one mark.

- **[READ]**: the researcher read the claim directly on the source page.
- **[SUM]**: the researcher read the claim in a search summary.
- **[INF]**: the researcher inferred the claim.
- **[JUDGE]**: the claim is a judgment of the researcher. It is not a fact.

The date of each page read is 2026-12-20, unless the entry gives a different date.

## Block interval and finalization lag

| Network | Block interval | Finalization lag | Mark |
|---|---|---|---|
| Mainnet | about 400 ms (about 2.5 s before 2026-04-09) | about 1 s (about 10 s before) | [READ] |
| Testnet | about 450 ms (about 2.2 blocks/s) | about 1 to 2 s | [READ] |

- Source: https://docs.ton.org/ecosystem/subsecond. The page status reads "As of April 9th 2026".
- The page says: "mainnet runs with a block interval of about 400 ms instead of ~2.5 s before the upgrade".
- The old figure of about 2 s is out of date.
- The docs give no separate interval for the masterchain and the basechain.
- The docs give this sequence: about 0.4 s for a shard block, about 0.8 s until the masterchain commits it. [READ]

## Rollout timeline

- Source: https://t.me/s/toncore/104. [SUM] The researcher read it through a fetch summary. The document is a summary of a Telegram post.
- Testnet got Sub-Second mode on 2026-01-23, at 2 to 3 blocks/s on average.
- The basechain fast consensus vote ran on 2026-04-02. The full activation vote for the basechain and the masterchain ran on 2026-04-07.
- The mainnet target is 200 to 400 ms. Right after launch, the block time was "still slightly below the target". 7% of the validators had not updated.

## Send-to-visible latency

- The docs give no number for the time from `sendBoc` to the moment the message is visible. [READ]
- The docs give this timeline: send, then about 0.1 s pending, then about 0.4 s in a shard block (confirmed), then about 0.8 s finalized in the masterchain. [READ]
- The docs say that polling over HTTP has a "10+ seconds" delay. This is a claim about slow polling. It is not a measured toncenter bound. [READ]
- The docs give no worst case. [READ]
- A wallet message also needs a validator to pick up the external message. [INF]
- Typical: 1 to 3 s. Worst case: tens of seconds under load or toncenter lag. [JUDGE]
- Streaming API v2 (SSE and WebSocket) has a latency of 30 to 100 ms. Any valid token gives 2 concurrent streaming connections. The testnet endpoint is https://testnet.toncenter.com/api/streaming/v2/ws. The statuses are pending, confirmed, finalized and trace_invalidated. [READ] Source: the same subsecond page.
- A Durable Object cannot use this API from a hibernated state unless it holds a socket. The researcher says to consider it. [JUDGE]

## Contract `now()`

- In the TVM, `now()` is the block generation time (`gen_utime`) of the block that holds the transaction. [INF] This comes from the knowledge of the researcher. The researcher did not read it again in this research.
- So a contract sees time at block granularity (about 0.4 s). It does not see the clock of the sender.
- A contract checks a deadline against block time. Block time lags the wall clock by up to about the finalization lag. [INF]

Confidence: high for the block times (official docs). Low to medium for the latency figures.
