# Cloudflare Workers free plan limits and table capacity

As researched on 2026-12-20.

This note is a knowledge note. It is not a spec and it binds no code. The specs hold the chosen timing values: `docs/specs/architecture.md`, sections *Timeout scheduling* and *Latency stats*. When this note and a spec disagree, the spec wins.

## Marks

Each claim has one mark.

- **[READ]**: the researcher read the claim directly on the source page.
- **[SUM]**: the researcher read the claim in a search summary.
- **[INF]**: the researcher inferred the claim.
- **[JUDGE]**: the claim is a judgment of the researcher. It is not a fact.

The date of each page read is 2026-12-20, unless the entry gives a different date.

Sources:

- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/

## Limits [READ]

- Durable Object requests: 100,000 per day. Duration: 13,000 GB-s per day. Both reset at 00:00 UTC.
- A request is an HTTP request, an RPC call, a WebSocket message (billed 20:1) or an alarm invocation.
- Over the limit, "further operations ... may fail with an error".
- Duration bills 128 MB (0.125 GB) of wall-clock time while the object is active, or idle and not able to hibernate.
- The free plan can create only SQLite-backed Durable Objects. The limits are 100,000 rows written per day, 5 M rows read per day and 5 GB of storage. Each `setAlarm` writes 1 row. A delete writes 1 row.
- Hibernation needs `ctx.acceptWebSocket`. A Durable Object hibernates after 10 s of inactivity. It must have no `setTimeout`, no `setInterval` and no pending request. No duration charge applies while it hibernates. A plain `accept()` bills the whole connection time.
- The front Worker on the free plan: 100,000 requests per day, 10 ms CPU per invocation, 50 subrequests per request. A WebSocket upgrade counts as 1 request.

## Arithmetic

Basis: 1 chain read per 2 s for each table. This gives 43,200 reads per day for each table.

| Limit | Use per table-day | Tables that fit | Mark |
|---|---|---|---|
| Alarm requests | 43,200 | 100,000 / 43,200 = 2.3 | [READ] limit, arithmetic |
| Rows written (1 `setAlarm` per read, no other write) | 43,200 | 100,000 / 43,200 = 2.3 | [READ] limit, arithmetic |
| Duration | 0.125 GB x 86,400 s = 10,800 GB-s | 13,000 / 10,800 = 1.2 | [INF] |

- Each client WebSocket message adds 1/20 of a request.
- A 2 s alarm loop never lets the object sleep, because sleep needs 10 s of idle time. [INF]
- In table-hours: 13,000 / 0.125 = 104,000 s, which is 28.9 h.
- Duration is the limit that binds first. It allows about 1 table for a whole day, or about 29 table-hours per day (about 14 tables for 2 h each). Requests and rows allow about 55 table-hours. All figures drop if the reads also write rows.
- Toncenter without a key allows 1 request/s. So 2 tables at 0.5 request/s each already fill it (see `toncenter-rate-limits.md`).

Confidence: high for the limits. Medium for the hibernation inference. Alarms may continue while the WebSocket clients hibernate. So the 2 s alarm loop is the cost driver, not the WebSockets.
