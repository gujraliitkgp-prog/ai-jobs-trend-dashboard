# Free backfill plan and confidence model

Backfill is a separate acquisition program. Its purpose is to extend the timeline, not to overwrite the cleaner forward snapshots. Every recovered record is tagged `collection_type=backfill`, its source, retrieval time, historical capture time, and confidence.

## Priority 1 — NLx Research Hub request

This is the strongest free historical candidate for US labor-market research. The archive covers approximately 2010 onward and can include title, location, description, credential/education requirements, and other fields. Access is approval-based; authorized use currently centers on state workforce work and discrete nonprofit research, with other requests reviewed.

Request the narrowest useful extract:

- employers: Anthropic, OpenAI, xAI, Google DeepMind/DeepMind, Google;
- country: US;
- dates: earliest available through present;
- tables: Job and append-only JobHistory;
- fields: source ID, employer, title, location, first/last observed dates, description/requirements when available, salary, apply URL;
- purpose: non-commercial labor-market trend analysis with aggregate publication and no applicant data.

Do not call this guaranteed or immediately available. Track the request as `pending_approval`; no chart should assume NLx coverage until the delivered employer counts are audited.

## Priority 2 — Internet Archive captures of official JSON

Use CDX only to discover exact official ATS payload captures, then pin the successful capture timestamp and replay URL. De-duplicate archived requisition IDs against the current official board; only historical-only records become backfill. An official JSON capture with an employer requisition ID is high confidence. The current baseline imports dated official payloads for Anthropic, OpenAI and xAI. Google, Microsoft and Amazon have candidate individual-detail archives, but those are incomplete lower bounds and remain excluded from headline trend calculations until their coverage and date basis are measured.

## Priority 3 — Common Crawl index and WARC retrieval

Common Crawl is free and provides crawl indexes plus archived page payloads. It is useful for finding old official job URLs, but it is not a job database and misses many dynamic pages.

Runtime sequence:

1. Read `https://index.commoncrawl.org/collinfo.json` to discover current and historical collection IDs. Do not hard-code “latest.”
2. Query each collection's CDX endpoint for targeted URL patterns, one company/domain at a time.
3. Keep successful HTML/JSON captures; collapse exact content digests but preserve distinct timestamps.
4. Use the returned WARC filename, byte offset, and length to range-fetch the archived record.
5. Parse only employer/ATS records. Save crawl timestamp and URL before normalization.
6. Deduplicate by company plus exact official requisition ID. Do not use fuzzy title matching in production totals. If a future source lacks official IDs, keep those rows outside trend totals until a separately audited matching method is approved.

Initial URL patterns:

```text
boards.greenhouse.io/anthropic/jobs/*
boards-api.greenhouse.io/v1/boards/anthropic/jobs/*
boards.greenhouse.io/xai/jobs/*
boards-api.greenhouse.io/v1/boards/xai/jobs/*
jobs.ashbyhq.com/openai/*
api.ashbyhq.com/posting-api/job-board/openai*
careers.google.com/jobs/results/*
deepmind.google/careers/*
```

Query form after selecting a collection from `collinfo.json`:

```text
https://index.commoncrawl.org/{collection}-index?url={url-pattern}&output=json&filter=status:200&collapse=digest
```

Respect the index service's load guidance. Use the columnar index instead of repeated CDX calls if the discovery set becomes large.

## Priority 4 — LinkedIn Job Library

Use the public Job Library for paid LinkedIn posts from April 1, 2025 onward. Records remain for one year after closure. Search by exact company, US, and date range, then reconcile to official requisitions.

Coverage limitations are material:

- paid posts only, not every LinkedIn or employer opening;
- one-year post-close retention;
- updates can lag by roughly 24–48 hours;
- it is a secondary source, so unmatched records remain excluded from primary trend metrics.

The signed-in LinkedIn search page is not a backfill endpoint and is not scraped.

## Confidence tiers

| Tier | Evidence | Dashboard treatment |
|---|---|---|
| High | Historical official ATS payload or employer page with requisition ID and capture timestamp | Included in backfill trend; visibly marked backfill |
| Medium | NLx/LinkedIn Library record reconciled to an official ID or apply URL | Included in backfill trend with source badge |
| Low | Archive/secondary record with employer, title, location and date but no official ID | Coverage diagnostics only; excluded from primary growth |

## Backfill audit before trend use

For each company and month, calculate:

- distinct recovered requisitions;
- capture days represented / calendar days;
- share with official ID;
- salary, experience, function, and location coverage;
- duplicate/repost rate;
- overlap with any other source;
- median time between employer posting and archival observation.

Display a month in the historical trend only when it has at least two independent capture days and a documented coverage grade. A month with no recovered jobs is “no observed data,” never zero demand.

## Backfill runtime graphic contract

The dashboard source panel reads `source_run_analytics` and must always show backfill separately. For archive pulls, “reliability” means retrieval/run success; coverage is reported through distinct points, months represented, and confidence tiers. Forward-vs-backfill and this-week-vs-prior-week counts must be visible together so a large historical import cannot masquerade as a hiring surge.
