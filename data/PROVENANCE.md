# Live data provenance

Snapshot generated: 2026-08-03T21:14:18.908Z

This directory contains real public job-posting records and no synthetic rows. The browser dataset has 1,566 canonical US requisitions: 1,189 current official requisitions and 377 historical-only requisitions recovered from dated official-board captures. A further 571 archive rows share the same company and exact requisition ID as a current role; they remain represented once through the current source and are not added twice.

## Current official sources

| Company | Official source | Query hits | Query overlap | Outside named AI org | Outside US | Canonical US jobs |
|---|---|---:|---:|---:|---:|---:|
| Anthropic | Greenhouse | 397 | 0 | 0 | 76 | 321 |
| OpenAI | Ashby | 735 | 0 | 0 | 150 | 585 |
| xAI | Greenhouse | 198 | 0 | 0 | 16 | 182 |
| Google DeepMind | Google Careers | 84 | 0 | 0 | 23 | 61 |
| Microsoft AI family | Microsoft Careers | 430 | 96 | 280 | 0 | 54 |
| Amazon AI family | Amazon Jobs | 283 | 2 | 252 | 0 | 29 |

Microsoft includes only Microsoft AI/MAI, Microsoft Research/MSR and Copilot roles. Amazon includes only AGI, Alexa AI and Bedrock roles. Search hits are discovery candidates: an accepted diversified-employer row stores the named organization, the official field that matched, a short evidence excerpt and classifier version `named-ai-org-v1`.

Meta Careers is registered for a weekly human-initiated FAIR/GenAI/Meta AI review because unattended collection is restricted. DeepSeek's official careers page was checked and no explicitly US-located role was verified; this is not a claim that DeepSeek has no jobs globally.

## Field coverage

Salary is available for 878 of 1,566 records and explicit minimum-years experience for 834 of 1,566. Coverage varies by company and is displayed beside every average. Missing values are null, never guessed or treated as zero.

## Historical official captures

| Company | Capture | Archive timestamp | Historical-only US records |
|---|---|---|---:|
| Anthropic | Greenhouse board JSON | 2026-04-14 22:39:56 UTC | 215 |
| OpenAI | Ashby board JSON | 2026-07-15 16:09:32 UTC | 99 |

Archive records are included only when their official requisition ID is absent from the current board. They are labelled `collection_type=backfill` and `backfill_confidence=high`. Archive absence is never interpreted as zero demand.

## Reproduction

Run `npm run refresh`. The data-fetching step refreshes official lists, reuses unchanged Microsoft details from a local ID-and-timestamp cache, applies the named-org rule, replays pinned archive evidence, reconciles all exclusions and replaces `data/live-data.json` atomically. The analytical step then rebuilds 30 deterministic comparison scenarios from the new snapshot hash.
