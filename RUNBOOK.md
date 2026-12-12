# Frontier AI US jobs trend — runbook

## Operating model

The official employer system is the canonical source. LinkedIn email is a discovery and reconciliation source, never the deciding record. Store every fetch as a source observation, map it to one canonical job, and create a job version only when normalized content changes.

Google Gemini, Google AI, and DeepMind are treated as the Google DeepMind/Google family, then split analytically by title, team, product keywords, and the official requisition URL. This avoids double-counting the same Google role under several brand labels.

Diversified employers use a strict named-AI-organization rule. Microsoft keeps only Microsoft AI/MAI, Microsoft Research/MSR and Copilot roles. Amazon keeps only AGI, Alexa AI and Bedrock roles. Meta is FAIR, GenAI and Meta AI through a weekly human-initiated official review. Search results are candidates, not accepted jobs: structured title/team evidence is strongest; description-only evidence must explicitly say the role belongs to the named team or organization. Generic product experience, customer use and collaboration references are rejected. DeepSeek is company-wide but a role must have an official US location.

## First accumulation

1. Run an endpoint handshake: HTTP status, schema keys, record count, response hash, and latency.
2. Fetch each complete official board once. Save an immutable raw observation before normalization.
3. Keep only US roles for the primary dashboard, but retain multi-location US rows in `job_locations`.
4. Fetch again 30–60 minutes later. A large unexplained count or schema change blocks the baseline.
5. Twenty-four hours later, run the first delta. Report it as accumulation—not a trend.
6. Use four completed weekly bins before showing growth percentages; label 4–7 weeks “early signal.” Treat 8–12 weeks as directional and 12+ weeks as a usable internal trend baseline.

The first run should record the number of open roles, salary coverage, experience coverage, state coverage, unmapped functions, and unmatched secondary records. Those are data-quality metrics, not business findings.

## Recurring cadence

| When | Source/action | What is fetched |
|---|---|---|
| Every 6 hours | Anthropic Greenhouse | Full public board; process details only for new/changed hashes |
| Every 6 hours | OpenAI Ashby | Full public board with compensation |
| Every 6 hours | xAI Greenhouse | Full public board; process details only for new/changed hashes |
| Every 12 hours | Google DeepMind / Google Careers | Official careers page and linked requisition records |
| Every 12 hours | Microsoft Careers | Microsoft AI/MAI, Microsoft Research/MSR and Copilot discovery pools; fetch official details and apply the named-org rule |
| Every 12 hours | Amazon Jobs | AGI, Alexa AI and Bedrock discovery pools; deduplicate by iCIMS ID and apply the named-org rule |
| Weekly, human initiated | Meta Careers | FAIR, GenAI and Meta AI official-role review; no unattended collection |
| Monthly, human initiated | DeepSeek Talent | Check the official page for explicitly US-located roles |
| Weekly (optional) | Job-alert email | Not used in this snapshot |
| Weekly, human initiated | LinkedIn alert manager/search audit | Spot-check alert coverage; no unattended browser scraping |
| Monthly | Source health audit | Revalidate endpoints, schemas, company IDs, alert queries, and sample records |
| One-off, then quarterly refresh | Free archives | Common Crawl / approved research backfill only |

Use jitter of ±15 minutes around automated runs. On HTTP 429 or 5xx, back off exponentially (15, 60, then 240 minutes); never rotate identities or bypass access controls.

## Endpoint sequencing per run

1. Start a `collection_runs` row.
2. Fetch the list endpoint with a normal user agent, timeout, and conditional headers when supported.
3. If the response hash is unchanged, update `last_seen_at` for observed IDs and stop.
4. For new or changed records, normalize title, locations, salary, experience, function, and skills.
5. Resolve the canonical job and save the raw source observation.
6. Cross-check secondary-only LinkedIn discoveries against the official company board.
7. Apply closure rules, run anomaly gates, then finish the run.
8. Freeze the accepted source snapshot and record its hash.
9. Run the analytical agent against that hash. It calculates comparison windows, groupings, coverage, confidence and deterministic insight facts; it does not fetch or alter source rows.
10. Run `npm run validate:analytics`. Refresh the dashboard only when the source and analytical snapshot hashes match and every validation passes.

Every completed run must reconcile live and archive sources separately. Live: `records_seen = duplicates_within_source + out_of_scope_org + outside_us + unresolved_points + unique_us_kept`. Archive: `records_seen = duplicates_within_source + outside_us + overlap_with_current + unresolved_points + unique_us_kept`. `records_seen` is the raw query-hit or capture-row count before filtering. For multi-query sources, `duplicates_within_source` includes exact-ID overlap between query pools. `out_of_scope_org` records candidates rejected by the named-AI-org rule. `overlap_with_current` applies only to archive imports and counts exact IDs already represented on the current board; these jobs are not deleted, only prevented from being added twice. Preserve the exact official ID, the matched organization, matching field, short evidence excerpt and classifier version for every accepted diversified-employer role. `unresolved_points` means a request or parsing failure; it is never silently counted as a job.

## Fact checking and de-duplication

### Identity hierarchy

1. **Exact:** company + official ATS/requisition ID.
2. **Strong:** normalized official apply URL after removing tracking parameters.
3. **Candidate only:** company + normalized title + overlapping location/team + similar description.

For fuzzy candidates, require title similarity ≥ 0.92, description similarity ≥ 0.85, compatible locations, and observed dates within 45 days. Send uncertain matches to `review`; do not merge automatically. Never merge two different official requisition IDs merely because the titles match.

A reopened record with the same official requisition ID is one canonical job with another lifecycle event. A new official ID is a new posting, even when the title is unchanged.

### Source precedence

`official ATS/requisition > official careers page > LinkedIn alert email > public library/archive`

- A LinkedIn-only item receives `unverified_secondary` and is excluded from demand and pay trends.
- Conflicting title, salary, location, or experience fields retain both claims in `source_observations`; the official value drives the canonical row.
- A role becomes closed only after it is absent from two consecutive successful official runs and its official detail/apply URL no longer represents an open requisition.
- A parser/schema failure never closes jobs.

### Run gates

Hold dashboard publication and raise a warning when:

- an official source falls by more than 30% in one run;
- more than 5% of records lack an ID or title;
- salary or location coverage changes by more than 20 percentage points;
- the response schema changes;
- a source returns a login, bot challenge, or HTML error page;
- more than 10% of secondary records cannot be reconciled for two weeks.

## Normalization rules

- **Region:** every physical location is stored; the primary group is CA, NY, or Rest of US. A role offered in CA and NY contributes once to the overall total and once to each location-specific view when the analysis is explicitly location-based.
- **Salary:** annualize only explicit base-pay ranges. Hourly × 2,080; weekly × 52; monthly × 12. Do not blend bonus/equity with base pay. Preserve currency and period.
- **Experience:** take the minimum explicitly required years, not preferred years. Null means undisclosed, never zero.
- **Function:** deterministic title/rule classifier first: Software/Engineering, Research/Science, Product, Data/Analytics, Design, Sales/GTМ, Operations/Strategy, People/Recruiting, Legal/Policy/Safety, Finance, Other. Review unknowns monthly.
- **Skills:** extract only from a versioned dictionary. Keep `title_skills` separate from description skills. “Most required” in the dashboard uses title occurrences; skill-pay analysis requires at least three salary-disclosing roles and always shows sample size.
- **Posting date:** prefer the official `publishedAt`/`updated_at`; otherwise use first seen. Never treat the LinkedIn email date as the employer posting date.

## Trend definitions

- `new postings`: canonical jobs whose `first_seen_at` falls inside the period.
- `open inventory`: jobs open at the period end.
- `closures`: canonical jobs whose verified `closed_at` falls inside the period.
- `% change`: `(current new postings - previous new postings) / previous new postings × 100`; show `—` if the previous count is zero.
- Calendar-quarter mode labels the actual quarters and compares the incomplete current quarter with the same elapsed span of the earlier quarter (for example Q3-to-date versus the first equal-duration span of Q2). Rolling modes remain 7, 30, 90, or 365 equal-day windows. Never show a red/green change from a partial quarter against a complete quarter.
- CA/NY/Rest percentages use the chosen cohort denominator and disclose multi-location counting mode.
- Average salary and experience exclude nulls and show coverage/sample size beside every average.
- A rising trend requires at least four completed comparable periods; use a confidence badge derived from coverage, run completeness, and sample size—not from the slope alone.

The Trend tab can compare the immediately preceding equal-length dates or the same-length dates one year earlier. Its source selector has three explicit modes: regular collection only, verified archive history only, or both. Verified archive history means high- or medium-confidence records; low-confidence and `unverified_secondary` observations are excluded. The company selector is applied before every company, region, function, skill, salary, and experience calculation.

While `first_accumulation` is true, all time-trend insights are low confidence. Archive captures are point-in-time evidence, not continuous weekly history; a zero may mean “not recovered.” Percentage growth requires at least 10 postings in both date windows. Acceleration requires at least six complete equal-duration buckets with stable source coverage. The dashboard must suppress those labels when the evidence does not pass the rule.

## Free backfill reality

There is no complete, free, turnkey historical dataset for every target company with title, location, salary, experience, and lifecycle dates. The workable free stack is:

- your own forward snapshots, which become the cleanest trend series;
- Common Crawl URL-index retrieval for historical official pages, with incomplete coverage;
- LinkedIn Job Library for its public paid-post window, not all jobs;
- NLx Research Hub if your research use is approved;
- small public datasets only as exploratory context, not the target-company baseline.

Backfilled observations must carry `backfill_source`, `retrieved_at`, `coverage_start`, `coverage_end`, and a confidence level. Never blend them silently with forward-collected official snapshots.

## Source reconciliation display

The Runtime tab's portal table is part of the data contract, not decoration. Each source shows:

- source observations collected in the selected current-week, previous-week, or latest-fetch window;
- latest raw listings fetched and how many were US eligible;
- duplicates or cross-source overlap removed;
- listings missing from or unverified against an official portal;
- last successful fetch and latest run status.

Portal fetch counts are explicitly separate from employer-published new-posting counts. The Runtime company selector includes only source rows assigned to that company; global secondary/archive source totals are not attributed to an individual employer. Backfill inventory is filtered from canonical historical records by company. Backfill and ingestion activity affect the Trend tab only when the user deliberately chooses an eligible-backfill dataset.

## Dashboard connection

1. Run `supabase-schema.sql` in the Supabase project.
2. Put the project URL and **anon** key in `config.js`; never place the service-role key in the browser.
3. Serve this directory over HTTP (for example `python3 -m http.server 8080`) and open `http://localhost:8080`.
4. With no credentials, the page loads the checked-in real-source snapshot. Synthetic example data appears only when `?demo=1` is explicitly requested and real data cannot be loaded.

Collectors and scheduled functions use the service-role key server-side. The browser reads only `job_posting_analytics`.
