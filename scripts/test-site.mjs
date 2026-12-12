import worker from "../dist/server/index.js";

const page = await worker.fetch(new Request("https://example.test/?tab=trend"));
const html = await page.text();
if (page.status !== 200 || !html.includes("JoTrAn.AI") || !html.includes("numericAudit") || !html.includes("comparabilityWarning") || !html.includes("functionHeroInsights") || !html.includes("Historical coverage gaps and next steps") || !html.includes("Backfill coverage by target company") || !html.includes("backfillCoverageWarning") || !html.includes("two or more separate company-wide snapshots") || html.includes('id="backfillBody"') || !html.includes("fetchJsonWithRetry") || !html.includes("last successfully loaded")) {
  throw new Error("Hosted page validation failed");
}
for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
  // Construction parses the browser script without executing DOM-dependent code.
  new Function(match[1]);
}

const dataResponse = await worker.fetch(new Request("https://example.test/data/live-data.json"));
const data = await dataResponse.json();
if (dataResponse.status !== 200 || data.meta?.dataset !== "real_public_sources" || !Array.isArray(data.rows) || data.rows.length < 1000) {
  throw new Error("Hosted data validation failed");
}
const accounting = data.sources.reduce((totals, source) => ({
  returned: totals.returned + Number(source.records_seen || 0),
  excluded: totals.excluded + Number(source.duplicates_within_source || 0) + Number(source.out_of_scope_org || 0) + Number(source.outside_us || 0) + Number(source.overlap_with_current || 0) + Number(source.unresolved_points || 0),
  kept: totals.kept + Number(source.unique_us_kept || 0)
}), { returned: 0, excluded: 0, kept: 0 });
if (accounting.returned !== accounting.excluded + accounting.kept || accounting.kept !== data.rows.length) {
  throw new Error("Source accounting validation failed");
}
const liveAccounting = data.sources.filter((source) => source.source_kind !== "archive").reduce((totals, source) => ({
  returned: totals.returned + Number(source.records_seen || 0),
  excluded: totals.excluded + Number(source.duplicates_within_source || 0) + Number(source.out_of_scope_org || 0) + Number(source.outside_us || 0) + Number(source.unresolved_points || 0),
  kept: totals.kept + Number(source.unique_us_kept || 0)
}), { returned: 0, excluded: 0, kept: 0 });
const archiveAccounting = data.sources.filter((source) => source.source_kind === "archive").reduce((totals, source) => ({
  returned: totals.returned + Number(source.records_seen || 0),
  excluded: totals.excluded + Number(source.duplicates_within_source || 0) + Number(source.outside_us || 0) + Number(source.overlap_with_current || 0) + Number(source.unresolved_points || 0),
  kept: totals.kept + Number(source.unique_us_kept || 0)
}), { returned: 0, excluded: 0, kept: 0 });
if (liveAccounting.returned !== liveAccounting.excluded + liveAccounting.kept || archiveAccounting.returned !== archiveAccounting.excluded + archiveAccounting.kept || liveAccounting.kept + archiveAccounting.kept !== data.rows.length) {
  throw new Error("Split live/archive accounting validation failed");
}
if (!data.sources.some((source) => source.source_kind === "archive" && source.company === "xAI") || !Array.isArray(data.archive_coverage) || data.archive_coverage.length !== 8) {
  throw new Error("Archive coverage disclosure validation failed");
}
if (!Array.isArray(data.registered_not_collected) || !data.registered_not_collected.length) {
  throw new Error("Missing-source disclosure validation failed");
}

const analysisResponse = await worker.fetch(new Request("https://example.test/data/analysis-snapshot.json"));
const analysis = await analysisResponse.json();
if (analysisResponse.status !== 200 || analysis.source_snapshot_hash !== data.meta.snapshot_hash || analysis.persona !== "skeptical_labor_market_intelligence_strategist" || analysis.scenarios?.length !== 30) {
  throw new Error("Analytical-agent snapshot validation failed");
}
const defaultScenario = analysis.scenarios.find((scenario) => scenario.id === "combined_90d_previous");
if (!defaultScenario || defaultScenario.comparability.confidence !== "low" || defaultScenario.totals.current <= 0 || defaultScenario.totals.comparison < 0) {
  throw new Error("Default trend confidence validation failed");
}
const quarterScenario = analysis.scenarios.find((scenario) => scenario.id === "combined_quarter_previous");
const quarterCurrentSpan = quarterScenario ? new Date(quarterScenario.dates.current_end_exclusive) - new Date(quarterScenario.dates.current_start) : NaN;
const quarterComparisonSpan = quarterScenario ? new Date(quarterScenario.dates.comparison_end_exclusive) - new Date(quarterScenario.dates.comparison_start) : NaN;
if (!quarterScenario || quarterScenario.dates.current_label !== "Q3 2026 to date" || quarterScenario.dates.comparison_label !== "Q2 2026 same span" || quarterCurrentSpan !== quarterComparisonSpan) {
  throw new Error("Calendar-quarter labeling validation failed");
}

const missing = await worker.fetch(new Request("https://example.test/missing"));
if (missing.status !== 404) throw new Error("Missing-route validation failed");

console.log(`Hosted build validation passed: page, ${data.rows.length.toLocaleString("en-US")} real records, reconciled source accounting, 30 deterministic analytical scenarios including calendar quarters, confidence warning, missing-source disclosure, and 404 behavior.`);
