# Cloudflare Durable Object alarms

As researched on 2026-12-20.

This note is a knowledge note. It is not a spec and it binds no code. The specs hold the chosen timing values: `docs/specs/architecture.md`, sections *Timeout scheduling* and *Latency stats*. When this note and a spec disagree, the spec wins.

## Marks

Each claim has one mark.

- **[READ]**: the researcher read the claim directly on the source page.
- **[SUM]**: the researcher read the claim in a search summary.
- **[INF]**: the researcher inferred the claim.
- **[JUDGE]**: the claim is a judgment of the researcher. It is not a fact.

The date of each page read is 2026-12-20, unless the entry gives a different date.

## Alarm behavior

Source: https://developers.cloudflare.com/durable-objects/api/alarms/

- An alarm runs at least once. After an uncaught exception, the alarm retries. The backoff is exponential, "starting at a 2 second delay ... up to 6 retries". [READ]
- Each Durable Object has one alarm. A call to `setAlarm` overrides it. The time is in ms since the epoch. [READ]
- The docs do not state the firing precision or the minimum granularity of an alarm. [READ]
- The maximum wall time of an alarm handler is 15 min. Source: https://developers.cloudflare.com/workers/platform/limits/ [READ]
- Each `setAlarm` writes 1 row. Source: https://developers.cloudflare.com/durable-objects/platform/pricing/ [READ]
- An alarm runs "when the scheduled time is reached". An alarm with a past time fires at once. [INF]

Confidence: high for the retry rule. None for the precision. Treat the precision as unknown and measure it.
