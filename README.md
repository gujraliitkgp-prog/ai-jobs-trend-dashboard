# JoTrAn.AI: frontier AI US jobs trend dashboard

**Live:** [gagangujral.com/ai-jobs](https://gagangujral.com/ai-jobs) · built with a two-agent workflow (a data-fetching agent and a separate analytical agent), directed and reviewed by me.

A standalone comparison dashboard plus a Supabase-ready warehouse design for US roles at Anthropic, OpenAI, xAI, Google DeepMind, Microsoft AI and Amazon AI (Meta and DeepSeek are tracked as sources, but this snapshot has no rows for them; see `data/PROVENANCE.md`). Microsoft, Amazon and Meta use a strict named-AI-organization scope; search keyword matches alone never enter the analysis. Runtime collection health and employer-demand trends have separate tabs. One selected trend cohort drives the headline, company, region, and function totals so every table reconciles.

## Included

- `index.html` — responsive two-tab dashboard. The included snapshot is from 10 Aug 2026; live mode needs your own Supabase.
- `scripts/collect-and-sync.mjs` — idempotent official-source collector, archive backfill importer, and optional Supabase REST sync.
- `scripts/analyze-trends.mjs` — deterministic analytical agent; calculates date windows, comparisons, coverage, confidence and pattern-ready facts from one frozen source snapshot.
- `ANALYTICAL_AGENT.md` — the analytical agent's skeptical pattern-spotting persona, language rules and evidence thresholds.
- `data/live-data.json` — generated real public-source snapshot used when Supabase is not yet authenticated.
- `data/analysis-snapshot.json` — 30 prevalidated rolling-window and calendar-quarter comparison scenarios tied to the exact source-snapshot hash.
- `data/PROVENANCE.md` — source endpoints, capture timestamps, counts, and limitations for the current snapshot.
- `config.js` — local Supabase public configuration.
- `supabase-schema.sql` — canonical jobs, source observations, versions, run audit, and dashboard view.
- `source-registry.yaml` — exact current source endpoints and cadence.
- `BACKFILL_PLAN.md` — free historical retrieval program, query patterns, and confidence rules.
- `RUNBOOK.md` — first-run accumulation, scheduling, validation, de-duplication, closure, and trend definitions.

## Quick start

```bash
cd ai-jobs-trend-dashboard
python3 -m http.server 8080
```

Open `http://localhost:8080`. The checked-in generated snapshot contains real public-source records. Synthetic fallback is disabled; it is available only when `?demo=1` is explicitly added to the URL.

Refresh the real snapshot and then rebuild the analytical layer with:

```bash
npm run refresh
```

The two commands are deliberately separate: `npm run collect` is the data-fetching agent; `npm run analyze` is the analytical agent. The dashboard rejects an analytical file whose source hash does not match the loaded job data. Use `npm run validate:analytics` before publishing.

For Supabase, authorize the CLI once, run `supabase-schema.sql` in the selected project, then sync with `node scripts/collect-and-sync.mjs --sync --project-ref YOUR_PROJECT_REF`. The collector obtains API keys internally through the authenticated CLI, uses the write key only in memory, and writes only the public anon/publishable key to `config.js`. A server-side `SUPABASE_SERVICE_ROLE_KEY` environment variable remains supported for non-CLI deployments. Never put a service-role or secret key in `config.js`.

The **Runtime data** tab has independent company and portal controls, a complete source equation, named-org exclusions, and a visible archive inventory. The **Trend analysis** tab has independent source set, date-window, comparison-date, company, and ranking controls. Calendar-quarter mode compares the current quarter to date with the same elapsed span of the comparison quarter. “Regular tracking + verified archive history” includes only high- and medium-confidence historical records; low-confidence and unverified secondary records never enter the comparison. Every trend observation displays exact dates and a confidence statement.

Do not put a Supabase service-role key in `config.js`; it belongs only in the server-side collector or scheduled function.


---

## About this public copy (December 2026)

- The data is public job postings from official career pages and public archives (see `data/PROVENANCE.md`). No private data and no keys: `config.js` ships empty; add your own Supabase URL and publishable (anon) key to use live mode.
- Check: `node scripts/analyze-trends.mjs --check` verifies that all 30 analytical scenarios match the frozen source snapshot (runs on every push). `scripts/test-site.mjs` needs the site build and is not run here.
- History starts fresh in this copy. All rights reserved (see `LICENSE`).
