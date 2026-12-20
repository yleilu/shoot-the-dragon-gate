# TON wallet message expiry

As researched on 2026-12-20.

This note is a knowledge note. It is not a spec and it binds no code. The specs hold the chosen timing values: `docs/specs/architecture.md`, sections *Timeout scheduling* and *Latency stats*. When this note and a spec disagree, the spec wins.

## Marks

Each claim has one mark.

- **[READ]**: the researcher read the claim directly on the source page.
- **[SUM]**: the researcher read the claim in a search summary.
- **[INF]**: the researcher inferred the claim.
- **[JUDGE]**: the claim is a judgment of the researcher. It is not a fact.

The date of each page read is 2026-12-20, unless the entry gives a different date.

## Practice

- Preprocessed V2 spec: "Set valid_until to 1 minute (60 seconds) from message creation time". It also says "1 minute (60 seconds) for most use cases". Source: https://docs.ton.org/standard/wallets/preprocessed-v2/specification [READ] This is a different wallet type. It is the only documented figure.
- Wallet v4: `valid_until` is a 32-bit unix time. An expired message gives error 36. Wallet v5 gives error 136. Sources: https://docs.ton.org/standard/wallets/v4 and https://docs.ton.org/standard/wallets/v5 [READ]
- Retry rule, source https://docs.ton.org/standard/wallets/how-it-works [READ]: "Retry an unchanged signed request only while its seqno is current and it has not expired. If the result is unknown, read wallet state before retrying ... If the request expired without being processed, sign a replacement with the current seqno and a new deadline."
- The library default of `@ton/ton` (`createTransfer` of wallet v4) is 60 s when the caller gives no timeout. [INF] This comes from memory. The researcher did not read it again.
- The wallet checks `valid_until` against block time, not against the sender clock. [INF/JUDGE]
- A short expiry (under 10 s) has a risk. Block time is 0.4 s. But sender clock skew, toncenter queue delay and liteserver lag (not measured) can make the check fail with error 36 or 136. The wallet drops the message with no signal, and the seqno stays the same. [INF/JUDGE]
- A long expiry gives a window for a stale duplicate. The seqno blocks a stale duplicate, so this matters only for replays. [INF/JUDGE]

## Default for the expiry

- Wallet message expiry: 60 s. [JUDGE] It is the documented figure (preprocessed V2 spec). It is wide against clock skew and toncenter delay. It gives a safe retry window.
