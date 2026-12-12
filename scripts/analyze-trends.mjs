import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const inputPath = resolve(root, "data/live-data.json");
const outputPath = resolve(root, "data/analysis-snapshot.json");
const DAY = 86_400_000;

const input = JSON.parse(await readFile(inputPath, "utf8"));
if (input.meta?.dataset !== "real_public_sources" || !input.meta?.snapshot_hash || !Array.isArray(input.rows)) {
  throw new Error("Source snapshot is missing required provenance fields");
}

const asOf = new Date(input.meta.generated_at).getTime();
if (!Number.isFinite(asOf)) throw new Error("Source snapshot has no valid generated_at timestamp");

const numberOrNull = (value) => value == null || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;
const countBy = (rows, key) => rows.reduce((counts, row) => counts.set(row[key], (counts.get(row[key]) || 0) + 1), new Map());
const coverage = (rows, key) => rows.length ? rows.filter((row) => numberOrNull(row[key]) != null).length / rows.length : 0;
const mean = (rows, key) => {
  const values = rows.map((row) => numberOrNull(row[key])).filter((value) => value != null);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
};

function eligible(dataset) {
  return input.rows.filter((row) => {
    if (row.status === "unverified_secondary") return false;
    if (dataset === "forward") return row.collection_type !== "backfill";
    if (dataset === "backfill") return row.collection_type === "backfill" && ["high", "medium"].includes(row.backfill_confidence);
    return row.collection_type !== "backfill" || ["high", "medium"].includes(row.backfill_confidence);
  });
}

function rankedGroups(current, previous, key) {
  const values = [...new Set([...current, ...previous].map((row) => row[key]).filter(Boolean))];
  return values.map((value) => {
    const now = current.filter((row) => row[key] === value);
    const before = previous.filter((row) => row[key] === value);
    const currentShare = current.length ? now.length / current.length : 0;
    const previousShare = previous.length ? before.length / previous.length : 0;
    const salaryN = now.filter((row) => numberOrNull(row.salary_midpoint) != null).length;
    const experienceN = now.filter((row) => numberOrNull(row.min_experience_years) != null).length;
    return {
      value,
      current: now.length,
      previous: before.length,
      delta: now.length - before.length,
      pct_change: before.length >= 10 && now.length >= 10 ? (now.length - before.length) / before.length : null,
      current_share: currentShare,
      previous_share: previousShare,
      share_change_pp: (currentShare - previousShare) * 100,
      salary_n: salaryN,
      salary_coverage: now.length ? salaryN / now.length : 0,
      average_salary: mean(now, "salary_midpoint"),
      experience_n: experienceN,
      experience_coverage: now.length ? experienceN / now.length : 0,
      average_min_experience: mean(now, "min_experience_years")
    };
  }).sort((a, b) => b.current - a.current || String(a.value).localeCompare(String(b.value)));
}

function scenario(period, comparison, dataset) {
  const rows = eligible(dataset);
  let currentStart;
  let previousStart;
  let previousEnd;
  let currentLabel;
  let previousLabel;
  let quarterCompletion = null;
  if (period === "quarter") {
    const asOfDate = new Date(asOf);
    const quarterIndex = Math.floor(asOfDate.getUTCMonth() / 3);
    currentStart = Date.UTC(asOfDate.getUTCFullYear(), quarterIndex * 3, 1);
    previousStart = comparison === "year_ago"
      ? Date.UTC(asOfDate.getUTCFullYear() - 1, quarterIndex * 3, 1)
      : Date.UTC(asOfDate.getUTCFullYear(), quarterIndex * 3 - 3, 1);
    const elapsed = Math.max(1, asOf - currentStart);
    const currentQuarterEnd = Date.UTC(asOfDate.getUTCFullYear(), quarterIndex * 3 + 3, 1);
    const comparisonQuarterEnd = comparison === "year_ago"
      ? Date.UTC(asOfDate.getUTCFullYear() - 1, quarterIndex * 3 + 3, 1)
      : currentStart;
    previousEnd = Math.min(comparisonQuarterEnd, previousStart + elapsed);
    currentLabel = `Q${quarterIndex + 1} ${asOfDate.getUTCFullYear()} to date`;
    const previousDate = new Date(previousStart);
    previousLabel = `Q${Math.floor(previousDate.getUTCMonth() / 3) + 1} ${previousDate.getUTCFullYear()} same span`;
    quarterCompletion = elapsed / (currentQuarterEnd - currentStart);
  } else {
    currentStart = asOf - period * DAY;
    previousEnd = comparison === "year_ago" ? asOf - 365 * DAY : currentStart;
    previousStart = previousEnd - period * DAY;
    currentLabel = `${period} days ending at snapshot`;
    previousLabel = comparison === "year_ago" ? `${period} days one year earlier` : `preceding ${period} days`;
  }
  const current = rows.filter((row) => {
    const time = new Date(row.source_posted_at).getTime();
    return time >= currentStart && time < asOf;
  });
  const previous = rows.filter((row) => {
    const time = new Date(row.source_posted_at).getTime();
    return time >= previousStart && time < previousEnd;
  });
  const currentRegular = current.filter((row) => row.collection_type !== "backfill").length;
  const previousRegular = previous.filter((row) => row.collection_type !== "backfill").length;
  const currentRegularShare = current.length ? currentRegular / current.length : 0;
  const previousRegularShare = previous.length ? previousRegular / previous.length : 0;
  const collectionMixShiftPp = Math.abs(currentRegularShare - previousRegularShare) * 100;
  const salaryRows = current.filter((row) => numberOrNull(row.salary_midpoint) != null);
  const salaryCompanies = [...new Set(salaryRows.map((row) => row.company))].sort();
  const companies = rankedGroups(current, previous, "company");
  const functions = rankedGroups(current, previous, "job_function");
  const regions = rankedGroups(current, previous, "location_group");
  const topTwoCompanyShare = companies.slice(0, 2).reduce((sum, item) => sum + item.current, 0) / Math.max(1, current.length);
  const topThreeFunctionShare = functions.slice(0, 3).reduce((sum, item) => sum + item.current, 0) / Math.max(1, current.length);

  return {
    id: `${dataset}_${period === "quarter" ? "quarter" : `${period}d`}_${comparison}`,
    dataset,
    period: period === "quarter" ? "calendar_quarter" : "rolling_days",
    days: period === "quarter" ? null : period,
    comparison,
    dates: {
      current_label: currentLabel,
      comparison_label: previousLabel,
      current_start: new Date(currentStart).toISOString(),
      current_end_exclusive: new Date(asOf).toISOString(),
      comparison_start: new Date(previousStart).toISOString(),
      comparison_end_exclusive: new Date(previousEnd).toISOString(),
      quarter_completion: quarterCompletion
    },
    totals: {
      current: current.length,
      comparison: previous.length,
      delta: current.length - previous.length,
      pct_change: previous.length >= 10 && current.length >= 10 ? (current.length - previous.length) / previous.length : null,
      current_daily_pace: current.length / Math.max(1, (asOf - currentStart) / DAY),
      comparison_daily_pace: previous.length / Math.max(1, (previousEnd - previousStart) / DAY)
    },
    comparability: {
      confidence: input.meta.first_accumulation || collectionMixShiftPp > 20 ? "low" : collectionMixShiftPp >= 10 ? "medium" : "high",
      first_accumulation: Boolean(input.meta.first_accumulation),
      current_regular_n: currentRegular,
      current_regular_share: currentRegularShare,
      comparison_regular_n: previousRegular,
      comparison_regular_share: previousRegularShare,
      collection_mix_shift_pp: collectionMixShiftPp,
      warning: period === "quarter" ? "The current quarter is incomplete, so it is compared with the same elapsed span in the earlier quarter. Archive records are point-in-time captures; zero may mean not recovered." : "Archive records are point-in-time captures. A zero may mean not recovered, not no jobs posted."
    },
    concentration: { top_two_company_share: topTwoCompanyShare, top_three_function_share: topThreeFunctionShare },
    metric_coverage: {
      salary_n: salaryRows.length,
      salary_coverage: coverage(current, "salary_midpoint"),
      salary_companies: salaryCompanies,
      experience_n: current.filter((row) => numberOrNull(row.min_experience_years) != null).length,
      experience_coverage: coverage(current, "min_experience_years"),
      requirements: "not_collected"
    },
    companies,
    functions,
    regions
  };
}

const scenarios = [];
for (const dataset of ["combined", "forward", "backfill"]) {
  for (const comparison of ["previous", "year_ago"]) scenarios.push(scenario("quarter", comparison, dataset));
  for (const days of [7, 30, 90, 365]) {
    for (const comparison of ["previous", "year_ago"]) scenarios.push(scenario(days, comparison, dataset));
  }
}

const output = {
  schema_version: 1,
  persona: "skeptical_labor_market_intelligence_strategist",
  source_snapshot_hash: input.meta.snapshot_hash,
  as_of: input.meta.generated_at,
  confidence_cap: input.meta.first_accumulation ? "low" : null,
  rules: {
    growth_minimum_each_period: 10,
    acceleration_minimum_complete_buckets: 6,
    salary_minimum_n: 20,
    salary_minimum_coverage: 0.6,
    source_mix_stable_below_pp: 10,
    source_mix_low_confidence_above_pp: 20
  },
  language_guardrail: "Counts are unique published requisitions, not confirmed hires or headcount.",
  scenarios
};

if (process.argv.includes("--check")) {
  const existing = JSON.parse(await readFile(outputPath, "utf8"));
  if (JSON.stringify(existing) !== JSON.stringify(output)) throw new Error("Analytical snapshot is stale or non-deterministic");
  console.log(`Analytical snapshot verified: ${scenarios.length} scenarios match source ${input.meta.snapshot_hash.slice(0, 12)}.`);
} else {
  await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`Analytical agent produced ${scenarios.length} deterministic scenarios from source ${input.meta.snapshot_hash.slice(0, 12)}.`);
}
