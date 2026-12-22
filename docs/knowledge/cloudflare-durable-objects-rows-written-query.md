# Cloudflare Durable Objects rows-written query

As researched on 2026-12-22.

This note is a knowledge note. It is not a spec and it binds no code. It records how to read the Durable Objects rows written of one UTC day. The limit values are in `cloudflare-workers-free-plan.md`.

## Marks

Each claim has one mark.

- **[READ]**: the researcher read the claim directly on the source page.
- **[SUM]**: the researcher read the claim in a search summary.
- **[INF]**: the researcher inferred the claim.
- **[MEASURED]**: the researcher ran a command and read the result.

The date of each read and each run is 2026-12-22 UTC.

## Dataset

Source: https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/

- The page lists four GraphQL datasets: `durableObjectsInvocationsAdaptiveGroups`, `durableObjectsPeriodicGroups`, `durableObjectsStorageGroups` and `durableObjectsSubrequestsAdaptiveGroups`. [READ]
- The example on the page does not use `rowsWritten`. [READ]
- The dataset `durableObjectsPeriodicGroups` is under `viewer.accounts(filter: {accountTag: ...})`. [MEASURED, introspection]
- Its `sum` fields are `rowsRead`, `rowsWritten`, `storageReadUnits`, `storageWriteUnits`, `storageDeletes`, `cpuTime`, `duration` and `activeTime`. [MEASURED]
- Its dimensions are `date`, `datetime`, `datetimeHour`, `namespaceId`, `name`, `objectId`, `coloCode` and `actorMemoryMb`. [MEASURED]
- The date filter is `date: "YYYY-MM-DD"`. The filter also accepts `date_geq`, `date_gt`, `date_lt` and `date_in`. [MEASURED]

## Free-plan counting rule

Source: https://developers.cloudflare.com/durable-objects/platform/pricing/

- The free plan allows 100,000 rows written each day. The count resets at 00:00 UTC. [READ]
- A delete counts as a row written. [READ]

## Query

The query returns one row for each namespace. To get the total of the account, omit the `dimensions` line. The query then returns one total row. [INF, not run]

```graphql
query($a: string!, $d: Date!) {
  viewer { accounts(filter: {accountTag: $a}) {
    durableObjectsPeriodicGroups(filter: {date: $d}, limit: 1000) {
      dimensions { namespaceId }
      sum { rowsWritten rowsRead }
    }
  } }
}
```

The variable `$a` is the account tag. Run `cf auth whoami` to read it. The variable `$d` is the UTC day, for example `2026-12-22`.

## Command

No `cf` command sends GraphQL. [MEASURED]

- `cf cli search` found `cf analytics query timeseries`, `summary` and `top-n`. These commands read datasets such as `access-logins` and `gateway-http`. [MEASURED]
- `cf cli search` found `cf sql query`, which uses `/analytics/sql`. The command rejected `SHOW TABLES` with "information_schema is not enabled". The researcher found no Durable Objects table. [MEASURED]
- `cf cli search` found no generic command for a raw request. [MEASURED]

The working route is `curl`. Send a POST to `https://api.cloudflare.com/client/v4/graphql` with a bearer token. The body is JSON with the keys `query` and `variables`. [MEASURED]

- Locally, the token is the OAuth token of the signed-in `cf` profile. [MEASURED]
- In CI, the token is an API token in `CLOUDFLARE_API_TOKEN`. [INF]
- Never print the token.

## Permission

- The OAuth token of `cf` had the scopes `account-analytics.read` and `analytics.read`. The query worked with them. [MEASURED]
- The permission name of an API token is Account Analytics Read. [INF]

## Limits

- Retention: `notOlderThan` is 90 days. [MEASURED, account settings]
- Query span: `maxDuration` is 32 days. [MEASURED, account settings]
- Page size: `maxPageSize` is 10,000. [MEASURED, account settings]
- Data delay: the docs do not state it. [INF] A query for the current UTC day returned data. [MEASURED] To read a full day, query the previous UTC day after 00:00 UTC. [INF]
- Free-plan access: the docs do not state whether the free plan can use GraphQL analytics. The query worked on a free-plan account. [MEASURED]

## Measured values

These values come from the query above. The query changes no data.

| UTC day | Rows written | Rows written by namespace | Rows read |
|---|---|---|---|
| 2026-12-21 | 40,825 | 23 / 12,562 / 28,240 | 465,872 |
| 2026-12-22 (partial day) | 101,915 | 0 / 24,495 / 77,420 | 997,729 |

The partial count of 2026-12-22 is above the limit of 100,000 rows written each day. This is the incident. [MEASURED]
