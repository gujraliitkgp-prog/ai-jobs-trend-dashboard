#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";

const OUTPUT_PATH = new URL("../data/live-data.json", import.meta.url);
const CONFIG_PATH = new URL("../config.js", import.meta.url);
const MICROSOFT_CACHE_PATH = new URL("../.cache/microsoft-details.json", import.meta.url);
const USER_AGENT = "FrontierAIJobsResearch/1.0 (public labor-market research; contact: local collector)";
const NOW = new Date();
const CURRENT_WEEK_START = new Date(NOW);
CURRENT_WEEK_START.setUTCHours(0, 0, 0, 0);
CURRENT_WEEK_START.setUTCDate(CURRENT_WEEK_START.getUTCDate() - ((CURRENT_WEEK_START.getUTCDay() + 6) % 7));

const OFFICIAL_SOURCES = [
  {
    company: "Anthropic",
    sourceName: "Anthropic Greenhouse",
    sourceKind: "official_ats",
    endpoint: "https://boards-api.greenhouse.io/v1/boards/anthropic/jobs?content=true",
    type: "greenhouse"
  },
  {
    company: "OpenAI",
    sourceName: "OpenAI Ashby",
    sourceKind: "official_ats",
    endpoint: "https://api.ashbyhq.com/posting-api/job-board/openai?includeCompensation=true",
    type: "ashby"
  },
  {
    company: "xAI",
    sourceName: "xAI Greenhouse",
    sourceKind: "official_ats",
    endpoint: "https://boards-api.greenhouse.io/v1/boards/xai/jobs?content=true",
    type: "greenhouse"
  }
];

const GOOGLE_SOURCE = {
  company: "Google DeepMind",
  sourceName: "Google Careers",
  sourceKind: "official_careers",
  endpoint: "https://www.google.com/about/careers/applications/jobs/results?company=DeepMind"
};

const MICROSOFT_SOURCE = {
  company: "Microsoft AI family",
  sourceName: "Microsoft Careers",
  sourceKind: "official_careers",
  endpoint: "https://apply.careers.microsoft.com/api/pcsx/search",
  detailEndpoint: "https://apply.careers.microsoft.com/api/pcsx/position_details",
  queries: ["MAI", "\"Microsoft Research\"", "Copilot"]
};

const AMAZON_SOURCE = {
  company: "Amazon AI family",
  sourceName: "Amazon Jobs",
  sourceKind: "official_careers",
  endpoint: "https://www.amazon.jobs/en/search.json",
  queries: ["AGI", "Alexa AI", "Bedrock"]
};

const AI_ORG_CLASSIFIER_VERSION = "named-ai-org-v1";

// These captures were discovered through the Internet Archive CDX API. They are
// fixed evidence references, so recurring runs do not overload a public index.
const ARCHIVE_CAPTURES = [
  {
    company: "Anthropic",
    sourceName: "Internet Archive backfill",
    type: "greenhouse",
    timestamp: "20260414223956",
    originalUrl: "https://boards-api.greenhouse.io/v1/boards/anthropic/jobs?content=true",
    replayUrl: "https://web.archive.org/web/20260414223956id_/https://boards-api.greenhouse.io/v1/boards/anthropic/jobs?content=true",
    cdxEvidence: "https://web.archive.org/cdx/search/cdx?url=boards-api.greenhouse.io%2Fv1%2Fboards%2Fanthropic%2Fjobs%3Fcontent%3Dtrue&output=json&filter=statuscode%3A200&collapse=digest&from=2023&to=2026"
  },
  {
    company: "OpenAI",
    sourceName: "Internet Archive backfill",
    type: "ashby",
    timestamp: "20260715160932",
    originalUrl: "https://api.ashbyhq.com/posting-api/job-board/openai?includeCompensation=true",
    replayUrl: "https://web.archive.org/web/20260715160932id_/https://api.ashbyhq.com/posting-api/job-board/openai?includeCompensation=true",
    cdxEvidence: "https://web.archive.org/cdx/search/cdx?url=api.ashbyhq.com%2Fposting-api%2Fjob-board%2Fopenai%3FincludeCompensation%3Dtrue&output=json&filter=statuscode%3A200&collapse=digest&from=2023&to=2026"
  },
  {
    company: "xAI",
    sourceName: "Internet Archive backfill",
    type: "greenhouse",
    timestamp: "20250220055239",
    originalUrl: "https://boards-api.greenhouse.io/v1/boards/xai/jobs?content=true",
    replayUrl: "https://web.archive.org/web/20250220055239id_/https://boards-api.greenhouse.io/v1/boards/xai/jobs?content=true",
    cdxEvidence: "https://web.archive.org/cdx/search/cdx?url=boards-api.greenhouse.io%2Fv1%2Fboards%2Fxai%2Fjobs%3Fcontent%3Dtrue&output=json&filter=statuscode%3A200&collapse=digest&from=2023&to=2026"
  }
];

const ARCHIVE_COVERAGE = [
  { company: "Anthropic", status: "Imported", source: "Internet Archive", reason: "A dated copy of Anthropic's official Greenhouse JSON feed was recovered and every retained job passed the US and exact-requisition checks." },
  { company: "OpenAI", status: "Imported", source: "Internet Archive", reason: "A dated copy of OpenAI's official Ashby JSON feed was recovered and every retained job passed the US and exact-requisition checks." },
  { company: "xAI", status: "Imported", source: "Internet Archive", reason: "A dated copy of xAI's official Greenhouse JSON feed was recovered. It was previously missing because the collector had not registered the archived endpoint." },
  { company: "Google DeepMind", status: "Candidate lower-bound found", source: "Internet Archive", reason: "Archived official Google job-detail pages with DeepMind or Gemini in the title were found. They are opportunistic individual-page captures, not a complete board census, so they need a separate lower-bound importer and cannot yet support company growth percentages." },
  { company: "Microsoft AI family", status: "Candidate lower-bound found", source: "Internet Archive", reason: "Archived official position-detail JSON records exist, but they are a non-random subset and archived MAI, Microsoft Research and Copilot search sets were not found. Prototype separately before allowing trend calculations." },
  { company: "Amazon AI family", status: "Candidate lower-bound found", source: "Internet Archive", reason: "Archived individual job pages exist, but exact AGI, Alexa AI and Bedrock query captures were not found and older pages often lack an official posting date. Keep them out of headline trends until date and coverage quality are measured." },
  { company: "Meta AI family", status: "Manual review required", source: "Official careers pages", reason: "Automated collection is restricted without written permission. FAIR, GenAI and Meta AI roles require a human-initiated review of official pages." },
  { company: "DeepSeek", status: "No verified US feed", source: "Official careers page", reason: "No official US careers feed or qualifying historical US requisition set was found in this check." }
];

const REGISTERED_NOT_COLLECTED = [
  { source_name: "Meta Careers", company: "Meta AI family", source_kind: "manual official review", status: "Automation restricted", reason: "Meta prohibits automated collection without written permission. FAIR, GenAI and Meta AI roles require a weekly human-initiated review of official pages." },
  { source_name: "DeepSeek Talent", company: "DeepSeek", source_kind: "official careers page", status: "0 verified US roles", reason: "Official page checked: visible roles are in China; no official US careers feed was found. This does not mean DeepSeek has zero jobs globally." },
  { source_name: "LinkedIn job-alert email", company: "All targets", source_kind: "job-alert email", status: "Not used", reason: "Job-alert email (optional): not used in this snapshot." },
  { source_name: "LinkedIn manual review", company: "All targets", source_kind: "manual review", status: "Not run", reason: "No signed-in LinkedIn review was imported for this snapshot." },
  { source_name: "Common Crawl", company: "All targets", source_kind: "web archive", status: "No capture imported", reason: "No qualifying official job-page capture was added to this snapshot." },
  { source_name: "LinkedIn Job Library", company: "All targets", source_kind: "public library", status: "Not connected", reason: "No Job Library records were imported into this snapshot." },
  { source_name: "NLx Research Hub", company: "All targets", source_kind: "research dataset", status: "Not connected", reason: "Research access and an approved import were not available for this snapshot." }
];

const STATE_NAMES = new Map([
  ["alabama", "AL"], ["alaska", "AK"], ["arizona", "AZ"], ["arkansas", "AR"],
  ["california", "CA"], ["colorado", "CO"], ["connecticut", "CT"], ["delaware", "DE"],
  ["district of columbia", "DC"], ["florida", "FL"], ["georgia", "GA"], ["hawaii", "HI"],
  ["idaho", "ID"], ["illinois", "IL"], ["indiana", "IN"], ["iowa", "IA"], ["kansas", "KS"],
  ["kentucky", "KY"], ["louisiana", "LA"], ["maine", "ME"], ["maryland", "MD"],
  ["massachusetts", "MA"], ["michigan", "MI"], ["minnesota", "MN"], ["mississippi", "MS"],
  ["missouri", "MO"], ["montana", "MT"], ["nebraska", "NE"], ["nevada", "NV"],
  ["new hampshire", "NH"], ["new jersey", "NJ"], ["new mexico", "NM"], ["new york", "NY"],
  ["north carolina", "NC"], ["north dakota", "ND"], ["ohio", "OH"], ["oklahoma", "OK"],
  ["oregon", "OR"], ["pennsylvania", "PA"], ["rhode island", "RI"],
  ["south carolina", "SC"], ["south dakota", "SD"], ["tennessee", "TN"], ["texas", "TX"],
  ["utah", "UT"], ["vermont", "VT"], ["virginia", "VA"], ["washington", "WA"],
  ["west virginia", "WV"], ["wisconsin", "WI"], ["wyoming", "WY"]
]);
const STATE_CODES = new Set([...STATE_NAMES.values()]);
const CITY_STATES = new Map([
  ["san francisco", "CA"], ["mountain view", "CA"], ["palo alto", "CA"], ["los angeles", "CA"],
  ["new york", "NY"], ["seattle", "WA"], ["bellevue", "WA"], ["austin", "TX"],
  ["washington, dc", "DC"], ["washington d.c", "DC"], ["boston", "MA"], ["cambridge", "MA"],
  ["chicago", "IL"], ["denver", "CO"], ["atlanta", "GA"], ["miami", "FL"],
  ["remote - us", "OTHER"], ["remote, us", "OTHER"], ["united states", "OTHER"]
]);

const TITLE_SKILLS = [
  ["Machine Learning", /\b(machine learning|ml)\b/i], ["AI Safety", /\b(ai safety|alignment|safeguards?)\b/i],
  ["Research", /\b(research|scientist)\b/i], ["Inference", /\binference\b/i],
  ["Agents", /\b(agentic|agents?)\b/i], ["Product", /\bproduct\b/i],
  ["Security", /\bsecurity|red team\b/i], ["Data", /\bdata\b/i],
  ["Robotics", /\brobotics?\b/i], ["Multimodal", /\bmultimodal|vision|audio|video\b/i],
  ["Infrastructure", /\binfrastructure|platform|systems?\b/i], ["GPU / CUDA", /\b(gpu|cuda|kernel)\b/i],
  ["Reinforcement Learning", /\b(reinforcement learning|rlhf|rl)\b/i],
  ["Policy", /\bpolicy|governance\b/i], ["Solutions", /\bsolutions?\b/i]
];

function sha256(value) {
  return createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");
}

function stripHtml(value = "") {
  return String(value)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function slug(value) {
  return String(value || "job").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 90);
}

function stateFromLocation(value = "") {
  const text = String(value).toLowerCase();
  for (const [name, code] of STATE_NAMES) if (text.includes(name)) return code;
  for (const code of STATE_CODES) {
    if (new RegExp(`(?:^|[,;\\s])${code.toLowerCase()}(?:$|[,;\\s])`).test(text)) return code;
  }
  for (const [city, code] of CITY_STATES) if (text.includes(city)) return code;
  return null;
}

function isUnitedStates(value = "") {
  const text = String(value).toLowerCase();
  return /\b(united states|usa|u\.s\.|remote[-, ]+(us|usa)|us remote)\b/i.test(text) || stateFromLocation(text) != null;
}

function primaryCity(value = "") {
  const first = String(value).split(/[;|]/)[0].trim();
  return first.split(",")[0].trim() || null;
}

function classifyFunction(title = "") {
  const text = title.toLowerCase();
  if (/safety|alignment|eval|red team|trust|safeguard|preparedness|threat|abuse|enforcement|integrity|risk analyst|security|cyber/.test(text)) return "AI Safety, Security & Evals";
  if (/research scientist|research engineer|research manager|research economist|scientist|researcher|economic research|interpretability/.test(text)) return "Research";
  if (/robot|humanoid|electrical|mechanical|manufacturing|semiconductor|data center|fiber|construction|commissioning|facilities|power generation/.test(text)) return "Hardware, Robotics & Facilities";
  if (/infrastructure|platform|distributed|systems|gpu|cuda|kernel|inference|compiler/.test(text)) return "ML Infrastructure";
  if (/software|engineer|developer|technical lead|architect|member of technical staff|\bmts\b/.test(text)) return "Software Engineering";
  if (/data|analytics|insights/.test(text)) return "Data";
  if (/product manager|product lead|product designer|product operations|product management|product strategy|product analyst/.test(text)) return "Product";
  if (/designer|design|user experience|\bux\b|visual storytelling|video producer|video director/.test(text)) return "Design & Creative";
  if (/solution|sales|account|partnership|partner|customer|support|go.to.market|gtm|forward deployed|deployment|renewal|co.sell|demand strategist/.test(text)) return "GTM, Customer & Solutions";
  if (/marketing|communications|social media|content|events|community|narrative|webinar|brand/.test(text)) return "Marketing & Communications";
  if (/policy|legal|counsel|governance|compliance|privacy|government affairs|external affairs|global affairs|export control|political/.test(text)) return "Policy, Legal & Public Affairs";
  if (/finance|financial|treasury|payroll|credit|billing|pricing|investment banking|private equity|business strategy|strategic deals|revenue recognition/.test(text)) return "Finance & Business Strategy";
  if (/recruit|people|human resources|\bhr\b|talent|sourcer|reward|employee relations/.test(text)) return "People & Recruiting";
  if (/tutor|education|learning|training|enablement/.test(text)) return "Education & Enablement";
  if (/operations|workplace|executive assistant|program manager|project manager|procurement|sourcing|vendor|contract manager|real estate|order management|warehouse|coordinator/.test(text)) return "Operations";
  return "Other";
}

function extractExperience(text = "") {
  const required = String(text).split(/preferred qualifications?|nice to have/i)[0];
  const values = [
    ...required.matchAll(/\b(\d{1,2})(?:\+)?\s*(?:years?|yrs?)\s+(?:of\s+)?experience\b/gi),
    ...required.matchAll(/\b(\d{1,2})(?:\+)?\s*(?:years?|yrs?)\s+of\s+[^.;:\n]{1,100}?\s+experience\b/gi)
  ].map((match) => Number(match[1]));
  return values.length ? Math.max(...values.filter((value) => value <= 25)) : null;
}

function extractSalary(text = "") {
  const normalized = stripHtml(text).replace(/,/g, "");
  const match = normalized.match(/(?:US(?:A)?(?:[^$\d]{0,35})?)?\$?\s*(\d{2,6}(?:\.\d+)?)\s*([kK])?\s*(?:-|–|—|to)\s*\$?\s*(\d{2,6}(?:\.\d+)?)\s*([kK])?\s*(?:USD)?/i);
  if (!match) return { min: null, max: null };
  const min = Number(match[1]) * (match[2] ? 1000 : 1);
  const max = Number(match[3]) * (match[4] ? 1000 : 1);
  if (min < 25000 || max > 1500000 || max < min) return { min: null, max: null };
  return { min, max };
}

function titleSkills(title) {
  return TITLE_SKILLS.filter(([, pattern]) => pattern.test(title)).map(([name]) => name);
}

function isoFromUnixTuple(tuple) {
  if (!Array.isArray(tuple) || !Number.isFinite(Number(tuple[0]))) return null;
  return new Date(Number(tuple[0]) * 1000).toISOString();
}

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function fetchResponse(url, attempt = 0) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  try {
    const response = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "application/json,text/html;q=0.9,*/*;q=0.8" }, signal: controller.signal });
    if (response.status === 429 && attempt < 5) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(30000, retryAfter * 1000) : Math.min(30000, 3000 * 2 ** attempt);
      await delay(wait);
      return fetchResponse(url, attempt + 1);
    }
    if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
    return response;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchJson(url) {
  return (await fetchResponse(url)).json();
}

async function fetchText(url) {
  return (await fetchResponse(url)).text();
}

async function fetchArchivedJson(url) {
  const response = await fetchResponse(url);
  const bytes = Buffer.from(await response.arrayBuffer());
  const decoded = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
  return JSON.parse(decoded.toString("utf8"));
}

function baseRow({ company, sourceName, collectionType, confidence, id, title, applyUrl, description, location, stateCode, postedAt, employmentType, workplaceType, salaryMin, salaryMax, experience, aiOrg = null, orgMatchField = null, orgMatchEvidence = null, raw }) {
  const canonicalKey = `${company.toLowerCase().replace(/[^a-z0-9]+/g, "-")}:${id}`;
  return {
    id: canonicalKey,
    canonical_key: canonicalKey,
    official_requisition_id: String(id),
    company,
    title: String(title || "Untitled role").trim(),
    job_function: classifyFunction(title),
    employment_type: employmentType || null,
    workplace_type: workplaceType || null,
    description_text: stripHtml(description),
    primary_city: primaryCity(location),
    state_code: stateCode || "OTHER",
    location_group: stateCode === "CA" ? "CA" : stateCode === "NY" ? "NY" : "REST",
    country_code: "US",
    salary_currency: salaryMin != null || salaryMax != null ? "USD" : null,
    salary_period: salaryMin != null || salaryMax != null ? "year" : null,
    salary_min: salaryMin,
    salary_max: salaryMax,
    salary_midpoint: salaryMin != null && salaryMax != null ? (salaryMin + salaryMax) / 2 : salaryMin ?? salaryMax ?? null,
    min_experience_years: experience,
    title_skills: titleSkills(title),
    ai_org: aiOrg || company,
    org_match_field: orgMatchField || "official company board",
    org_match_evidence: orgMatchEvidence || company,
    org_classifier_version: AI_ORG_CLASSIFIER_VERSION,
    first_source_name: sourceName,
    collection_type: collectionType,
    backfill_confidence: collectionType === "backfill" ? confidence : null,
    source_posted_at: postedAt || NOW.toISOString(),
    first_seen_at: collectionType === "backfill" ? postedAt || NOW.toISOString() : NOW.toISOString(),
    last_seen_at: NOW.toISOString(),
    closed_at: null,
    status: collectionType === "backfill" ? "review" : "open",
    verification_confidence: collectionType === "backfill" ? 0.95 : 1,
    canonical_apply_url: applyUrl || null,
    content_hash: sha256({ title, description: stripHtml(description), location, salaryMin, salaryMax, experience }),
    _raw: raw
  };
}

function compactEvidence(value = "") {
  return stripHtml(value).slice(0, 180);
}

function matchNamedOrg(fields, definitions) {
  for (const [field, value] of fields) {
    const text = stripHtml(value);
    if (!text) continue;
    for (const definition of definitions) {
      if (definition.pattern.test(text)) {
        return { org: definition.org, field, evidence: compactEvidence(text.match(definition.pattern)?.[0] || text) };
      }
    }
  }
  return null;
}

function detectMicrosoftAiOrg(job) {
  const titleAndTeam = [
    ["title", job.name],
    ["team/department", [job.department, job.profession, job.discipline].filter(Boolean).join(" · ")]
  ];
  const strong = matchNamedOrg(titleAndTeam, [
    { org: "Microsoft AI", pattern: /\b(?:Microsoft AI|MAI)\b/i },
    { org: "Microsoft Research", pattern: /\b(?:Microsoft Research|MSR|AI Frontiers)\b/i },
    { org: "Copilot", pattern: /\bCopilot\b/i }
  ]);
  if (strong) return strong;

  const description = stripHtml(job.jobDescription || "");
  return matchNamedOrg([["description membership", description]], [
    { org: "Microsoft AI", pattern: /\b(?:at|join(?:ing)?|within|part of|member of|work(?:ing)? (?:at|in|with)) (?:the )?(?:Microsoft AI|MAI)(?: team| organization| org| group)?\b/i },
    { org: "Microsoft Research", pattern: /\b(?:at|join(?:ing)?|within|part of|member of|work(?:ing)? (?:at|in|with)) (?:the )?(?:Microsoft Research|AI Frontiers)(?: team| organization| org| group| lab)?\b/i },
    { org: "Copilot", pattern: /\b(?:join(?:ing)?|within|part of|member of|work(?:ing)? (?:at|in|with|on)) (?:the )?(?:Microsoft 365 )?Copilot (?:team|organization|org|group)\b/i }
  ]);
}

function detectAmazonAiOrg(job) {
  if (String(job.business_category || "").toLowerCase() === "amazon-artificial-general-intelligence") {
    return { org: "Amazon AGI", field: "business category", evidence: "amazon-artificial-general-intelligence" };
  }
  const titleAndTeam = [
    ["title", job.title],
    ["team/category", [job.business_category, job.team, job.department].filter(Boolean).join(" · ")]
  ];
  const strong = matchNamedOrg(titleAndTeam, [
    { org: "Amazon AGI", pattern: /\b(?:Amazon )?(?:AGI|Artificial General Intelligence)(?: Labs?)?\b/i },
    { org: "Alexa AI", pattern: /\bAlexa AI\b/i },
    { org: "Amazon Bedrock", pattern: /\b(?:Amazon|AWS) Bedrock\b/i }
  ]);
  if (strong) return strong;

  const description = stripHtml([job.description, job.basic_qualifications, job.preferred_qualifications].filter(Boolean).join(" "));
  return matchNamedOrg([["description membership", description]], [
    { org: "Amazon AGI", pattern: /\b(?:join(?:ing)?|within|part of|member of|on|work(?:ing)? (?:in|with)) (?:the )?(?:Amazon )?(?:AGI|Artificial General Intelligence)(?: Labs?)?(?: team| organization| org| group| lab)?\b/i },
    { org: "Alexa AI", pattern: /\b(?:join(?:ing)?|within|part of|member of|on|work(?:ing)? (?:in|with)) (?:the )?Alexa AI (?:team|organization|org|group)\b/i },
    { org: "Amazon Bedrock", pattern: /\b(?:join(?:ing)?|within|part of|member of|on|work(?:ing)? (?:in|with)) (?:the )?(?:Amazon|AWS) Bedrock (?:team|organization|org|group)\b/i }
  ]);
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function readJsonCache(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return {};
  }
}

function normalizeGreenhouse(job, source, collectionType = "forward", confidence = null) {
  const officeLocations = (job.offices || []).flatMap((office) => [office.name, office.location]).filter(Boolean);
  const location = [job.location?.name, ...officeLocations].filter(Boolean).join("; ");
  if (!isUnitedStates(location)) return null;
  const stateCode = stateFromLocation(location) || "OTHER";
  const description = job.content || "";
  const salary = extractSalary(description);
  return baseRow({
    company: source.company,
    sourceName: source.sourceName,
    collectionType,
    confidence,
    // job.id is the stable, globally unique Greenhouse board posting ID and is
    // present on 100% of records. requisition_id is an internal grouping field
    // that is reused across distinct postings (verified 2026-08-04 against the
    // live boards: xAI 198 postings / 166 requisition_ids, Anthropic 397 / 363,
    // Scale AI 215 / 196). Keying on it silently merged separate roles and
    // logged the loss as duplicates_removed.
    id: job.id,
    title: job.title,
    applyUrl: job.absolute_url,
    description,
    location,
    stateCode,
    postedAt: job.first_published || job.updated_at,
    employmentType: null,
    workplaceType: /remote/i.test(location) ? "Remote" : null,
    salaryMin: salary.min,
    salaryMax: salary.max,
    experience: extractExperience(description),
    raw: job
  });
}

function ashbyLocations(job) {
  return [job.location, ...(job.secondaryLocations || []).flatMap((location) => [location.location, location.address, location.name])].filter(Boolean).join("; ");
}

function normalizeAshby(job, source, collectionType = "forward", confidence = null) {
  const location = ashbyLocations(job);
  if (!isUnitedStates(location)) return null;
  const salaryComponent = (job.compensation?.summaryComponents || []).find((component) => component.compensationType === "Salary" && component.currencyCode === "USD" && component.interval === "1 YEAR");
  const extracted = extractSalary(job.compensation?.scrapeableCompensationSalarySummary || job.descriptionPlain || "");
  const description = job.descriptionPlain || job.descriptionHtml || "";
  return baseRow({
    company: source.company,
    sourceName: source.sourceName,
    collectionType,
    confidence,
    id: job.id,
    title: job.title,
    applyUrl: job.applyUrl || job.jobUrl,
    description,
    location,
    stateCode: stateFromLocation(location) || "OTHER",
    postedAt: job.publishedAt,
    employmentType: job.employmentType || null,
    workplaceType: job.workplaceType || (job.isRemote ? "Remote" : null),
    salaryMin: Number.isFinite(Number(salaryComponent?.minValue)) ? Number(salaryComponent.minValue) : extracted.min,
    salaryMax: Number.isFinite(Number(salaryComponent?.maxValue)) ? Number(salaryComponent.maxValue) : extracted.max,
    experience: extractExperience(description),
    raw: job
  });
}

function extractGoogleData(html) {
  const callbacks = [...html.matchAll(/AF_initDataCallback\((\{key:[\s\S]*?)\);<\/script>/g)];
  const callback = callbacks.find((match) => match[1].includes("key: 'ds:1'"));
  if (!callback) throw new Error("Google Careers ds:1 payload not found");
  const objectText = callback[1];
  const start = objectText.indexOf("data:") + 5;
  const end = objectText.lastIndexOf(", sideChannel:");
  if (start < 5 || end < start) throw new Error("Google Careers payload boundaries not found");
  return JSON.parse(objectText.slice(start, end));
}

function normalizeGoogle(job) {
  const locations = (job[9] || []).filter((location) => location?.[5] === "US");
  if (!locations.length) return null;
  const locationText = locations.map((location) => location[0]).filter(Boolean).join("; ");
  const primary = locations[0];
  const description = [job[3]?.[1], job[4]?.[1], job[10]?.[1], job[19]?.[1]].filter(Boolean).join(" ");
  const salary = extractSalary(description);
  const id = String(job[0]);
  const title = job[1];
  return baseRow({
    company: GOOGLE_SOURCE.company,
    sourceName: GOOGLE_SOURCE.sourceName,
    collectionType: "forward",
    confidence: null,
    id,
    title,
    applyUrl: `https://www.google.com/about/careers/applications/jobs/results/${id}-${slug(title)}`,
    description,
    location: locationText,
    stateCode: primary?.[4] || stateFromLocation(locationText) || "OTHER",
    postedAt: isoFromUnixTuple(job[12]),
    employmentType: null,
    workplaceType: /remote/i.test(locationText) ? "Remote" : null,
    salaryMin: salary.min,
    salaryMax: salary.max,
    experience: extractExperience(job[4]?.[1] || job[19]?.[1] || description),
    raw: { requisition: job, page_source: GOOGLE_SOURCE.endpoint }
  });
}

function dedupe(rows) {
  const result = new Map();
  let duplicates = 0;
  const duplicateKeys = new Set();
  for (const row of rows.filter(Boolean)) {
    const existing = result.get(row.canonical_key);
    if (!existing) result.set(row.canonical_key, row);
    else {
      duplicates += 1;
      duplicateKeys.add(row.canonical_key);
      if ((row.description_text?.length || 0) > (existing.description_text?.length || 0)) result.set(row.canonical_key, row);
    }
  }
  return { rows: [...result.values()], duplicates, duplicateKeys: [...duplicateKeys].sort() };
}

async function collectOfficialSource(source) {
  const payload = await fetchJson(source.endpoint);
  const rawJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
  const normalized = rawJobs.map((job) => source.type === "greenhouse" ? normalizeGreenhouse(job, source) : normalizeAshby(job, source));
  const eligible = normalized.filter(Boolean);
  const clean = dedupe(eligible);
  return {
    rows: clean.rows,
    audit: {
      source_name: source.sourceName,
      company: source.company,
      source_kind: source.sourceKind,
      endpoint: source.endpoint,
      records_seen: rawJobs.length,
      us_eligible: eligible.length,
      duplicates_removed: clean.duplicates,
      duplicates_within_source: clean.duplicates,
      overlap_with_current: 0,
      duplicate_match_rule: "same company + exact official requisition ID",
      duplicate_example_ids: clean.duplicateKeys.slice(0, 5),
      unresolved_points: 0,
      last_status: "ok",
      last_success_at: NOW.toISOString()
    }
  };
}

async function collectGoogle() {
  const firstHtml = await fetchText(GOOGLE_SOURCE.endpoint);
  const firstData = extractGoogleData(firstHtml);
  const total = Number(firstData[2] || firstData[0]?.length || 0);
  const jobs = [...(firstData[0] || [])];
  const eligible = jobs.map(normalizeGoogle).filter(Boolean);
  const clean = dedupe(eligible);
  return {
    rows: clean.rows,
    audit: {
      source_name: GOOGLE_SOURCE.sourceName,
      company: GOOGLE_SOURCE.company,
      source_kind: GOOGLE_SOURCE.sourceKind,
      endpoint: GOOGLE_SOURCE.endpoint,
      records_seen: jobs.length,
      us_eligible: eligible.length,
      duplicates_removed: clean.duplicates,
      duplicates_within_source: clean.duplicates,
      overlap_with_current: 0,
      duplicate_match_rule: "same company + exact official requisition ID",
      duplicate_example_ids: clean.duplicateKeys.slice(0, 5),
      unresolved_points: 0,
      last_status: "ok",
      last_success_at: NOW.toISOString(),
      coverage_note: `Partial live coverage: ${jobs.length} roles returned on the permitted first results page out of ${total} reported DeepMind results. Google robots.txt disallows automated page= pagination, so later pages were not fetched.`
    }
  };
}

function isoFromUnixSeconds(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return new Date(number < 1e12 ? number * 1000 : number).toISOString();
}

async function collectMicrosoft() {
  try {
    const candidates = [];
    for (const query of MICROSOFT_SOURCE.queries) {
      let start = 0;
      let total = Infinity;
      while (start < total) {
        const url = new URL(MICROSOFT_SOURCE.endpoint);
        url.searchParams.set("domain", "microsoft.com");
        url.searchParams.set("query", query);
        url.searchParams.set("location", "United States");
        url.searchParams.set("start", String(start));
        const payload = await fetchJson(url);
        const positions = payload?.data?.positions || [];
        total = Number(payload?.data?.count || 0);
        candidates.push(...positions.map((position) => ({ ...position, _query: query })));
        if (!positions.length) break;
        start += positions.length;
        await delay(650);
      }
    }

    const unique = new Map();
    for (const candidate of candidates) if (!unique.has(String(candidate.id))) unique.set(String(candidate.id), candidate);
    const detailCache = await readJsonCache(MICROSOFT_CACHE_PATH);
    let outsideUs = 0;
    let outOfScope = 0;
    let parseFailures = 0;
    const outcomes = await mapWithConcurrency([...unique.values()], 3, async (candidate) => {
      try {
        const cacheKey = `${candidate.id}:${candidate.postedTs || candidate.creationTs || "unknown"}`;
        let job = detailCache[cacheKey];
        if (!job) {
          const detailUrl = new URL(MICROSOFT_SOURCE.detailEndpoint);
          detailUrl.searchParams.set("position_id", String(candidate.id));
          detailUrl.searchParams.set("domain", "microsoft.com");
          detailUrl.searchParams.set("hl", "en");
          const payload = await fetchJson(detailUrl);
          job = payload?.data;
          if (job?.id) detailCache[cacheKey] = job;
        }
        if (!job?.id || !job?.name) {
          parseFailures += 1;
          return null;
        }
        const locations = [...(job.locations || []), ...(job.standardizedLocations || []), job.location].filter(Boolean);
        const location = locations.join("; ");
        if (!isUnitedStates(location) && !job.standardizedLocations?.includes("US")) {
          outsideUs += 1;
          return null;
        }
        const orgMatch = detectMicrosoftAiOrg(job);
        if (!orgMatch) {
          outOfScope += 1;
          return null;
        }
        const description = job.jobDescription || "";
        const salary = extractSalary(description);
        return baseRow({
          company: MICROSOFT_SOURCE.company,
          sourceName: MICROSOFT_SOURCE.sourceName,
          collectionType: "forward",
          confidence: null,
          id: job.atsJobId || job.displayJobId || job.id,
          title: job.name,
          applyUrl: job.publicUrl || `https://apply.careers.microsoft.com${job.positionUrl || ""}`,
          description,
          location,
          stateCode: stateFromLocation(location) || "OTHER",
          postedAt: isoFromUnixSeconds(job.postedTs),
          employmentType: job.efcustomTextEmploymentType?.[0] || null,
          workplaceType: job.workLocationOption || (/remote/i.test(location) ? "Remote" : null),
          salaryMin: salary.min,
          salaryMax: salary.max,
          experience: extractExperience(description),
          aiOrg: orgMatch.org,
          orgMatchField: orgMatch.field,
          orgMatchEvidence: orgMatch.evidence,
          raw: job
        });
      } catch {
        parseFailures += 1;
        return null;
      }
    });
    await mkdir(new URL("../.cache/", import.meta.url), { recursive: true });
    await writeFile(MICROSOFT_CACHE_PATH, `${JSON.stringify(detailCache)}\n`, "utf8");
    const clean = dedupe(outcomes.filter(Boolean));
    const queryOverlap = candidates.length - unique.size;
    return {
      rows: clean.rows,
      audit: {
        source_name: MICROSOFT_SOURCE.sourceName,
        company: MICROSOFT_SOURCE.company,
        source_kind: MICROSOFT_SOURCE.sourceKind,
        endpoint: MICROSOFT_SOURCE.endpoint,
        records_seen: candidates.length,
        query_hits_total: candidates.length,
        query_overlap_removed: queryOverlap,
        us_eligible: unique.size - outsideUs - parseFailures,
        outside_us: outsideUs,
        out_of_scope_org: outOfScope,
        parse_failures: parseFailures,
        duplicates_removed: queryOverlap + clean.duplicates,
        duplicates_within_source: queryOverlap + clean.duplicates,
        overlap_with_current: 0,
        duplicate_match_rule: "same employer + exact official ATS job ID across named-org queries",
        duplicate_example_ids: clean.duplicateKeys.slice(0, 5),
        unresolved_points: parseFailures,
        last_status: "ok",
        last_success_at: NOW.toISOString()
      }
    };
  } catch (error) {
    return failedSourceAudit(MICROSOFT_SOURCE, error);
  }
}

function amazonLocation(job) {
  const decoded = (job.locations || []).map((value) => {
    try {
      const location = JSON.parse(value);
      return location.normalizedLocation || location.locationNonStemming || location.location;
    } catch {
      return value;
    }
  });
  return [job.normalized_location, job.location, ...decoded].filter(Boolean).join("; ");
}

async function collectAmazon() {
  try {
    const candidates = [];
    for (const query of AMAZON_SOURCE.queries) {
      let offset = 0;
      let total = Infinity;
      while (offset < total) {
        const url = new URL(AMAZON_SOURCE.endpoint);
        url.searchParams.set("base_query", query);
        url.searchParams.set("country", "USA");
        url.searchParams.set("offset", String(offset));
        url.searchParams.set("result_limit", "100");
        url.searchParams.set("sort", "recent");
        const payload = await fetchJson(url);
        const jobs = payload?.jobs || [];
        total = Number(payload?.hits || 0);
        candidates.push(...jobs.map((job) => ({ ...job, _query: query })));
        if (!jobs.length) break;
        offset += jobs.length;
      }
    }

    const unique = new Map();
    for (const job of candidates) if (!unique.has(String(job.id_icims || job.id))) unique.set(String(job.id_icims || job.id), job);
    let outsideUs = 0;
    let outOfScope = 0;
    let parseFailures = 0;
    const normalized = [];
    for (const job of unique.values()) {
      if (!job.id_icims || !job.title) {
        parseFailures += 1;
        continue;
      }
      const location = amazonLocation(job);
      if (job.country_code !== "USA" || !isUnitedStates(location)) {
        outsideUs += 1;
        continue;
      }
      const orgMatch = detectAmazonAiOrg(job);
      if (!orgMatch) {
        outOfScope += 1;
        continue;
      }
      const description = [job.description, job.basic_qualifications, job.preferred_qualifications].filter(Boolean).join(" ");
      const salary = extractSalary(description);
      normalized.push(baseRow({
        company: AMAZON_SOURCE.company,
        sourceName: AMAZON_SOURCE.sourceName,
        collectionType: "forward",
        confidence: null,
        id: job.id_icims,
        title: job.title,
        applyUrl: `https://www.amazon.jobs${job.job_path}`,
        description,
        location,
        stateCode: job.state || stateFromLocation(location) || "OTHER",
        postedAt: job.posted_date ? new Date(job.posted_date).toISOString() : null,
        employmentType: job.job_schedule_type || null,
        workplaceType: /remote/i.test(location) ? "Remote" : null,
        salaryMin: salary.min,
        salaryMax: salary.max,
        experience: extractExperience(job.basic_qualifications || description),
        aiOrg: orgMatch.org,
        orgMatchField: orgMatch.field,
        orgMatchEvidence: orgMatch.evidence,
        raw: job
      }));
    }
    const clean = dedupe(normalized);
    const queryOverlap = candidates.length - unique.size;
    return {
      rows: clean.rows,
      audit: {
        source_name: AMAZON_SOURCE.sourceName,
        company: AMAZON_SOURCE.company,
        source_kind: AMAZON_SOURCE.sourceKind,
        endpoint: AMAZON_SOURCE.endpoint,
        records_seen: candidates.length,
        query_hits_total: candidates.length,
        query_overlap_removed: queryOverlap,
        us_eligible: unique.size - outsideUs - parseFailures,
        outside_us: outsideUs,
        out_of_scope_org: outOfScope,
        parse_failures: parseFailures,
        duplicates_removed: queryOverlap + clean.duplicates,
        duplicates_within_source: queryOverlap + clean.duplicates,
        overlap_with_current: 0,
        duplicate_match_rule: "same employer + exact Amazon iCIMS ID across named-org queries",
        duplicate_example_ids: clean.duplicateKeys.slice(0, 5),
        unresolved_points: parseFailures,
        last_status: "ok",
        last_success_at: NOW.toISOString()
      }
    };
  } catch (error) {
    return failedSourceAudit(AMAZON_SOURCE, error);
  }
}

function failedSourceAudit(source, error) {
  return {
    rows: [],
    audit: {
      source_name: source.sourceName,
      company: source.company,
      source_kind: source.sourceKind,
      endpoint: source.endpoint,
      records_seen: 0,
      query_hits_total: 0,
      query_overlap_removed: 0,
      us_eligible: 0,
      outside_us: 0,
      out_of_scope_org: 0,
      parse_failures: 0,
      duplicates_removed: 0,
      duplicates_within_source: 0,
      overlap_with_current: 0,
      duplicate_match_rule: "same employer + exact official requisition ID",
      duplicate_example_ids: [],
      unresolved_points: 0,
      last_status: "failed",
      last_success_at: null,
      error: error.message
    }
  };
}

async function collectArchive(capture, currentKeys) {
  try {
    const payload = await fetchArchivedJson(capture.replayUrl);
    const rawJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
    const source = { company: capture.company, sourceName: capture.sourceName };
    const eligible = rawJobs.map((job) => capture.type === "greenhouse"
      ? normalizeGreenhouse(job, source, "backfill", "high")
      : normalizeAshby(job, source, "backfill", "high")).filter(Boolean);
    const currentOverlap = eligible.filter((row) => currentKeys.has(row.canonical_key));
    const historicalOnly = eligible.filter((row) => !currentKeys.has(row.canonical_key));
    const clean = dedupe(historicalOnly);
    const duplicateExampleIds = [...new Set([...currentOverlap.map((row) => row.canonical_key), ...clean.duplicateKeys])].sort().slice(0, 5);
    return {
      rows: clean.rows,
      audit: {
        source_name: capture.sourceName,
        company: capture.company,
        source_kind: "archive",
        endpoint: capture.cdxEvidence,
        capture_timestamp: capture.timestamp,
        capture_url: capture.replayUrl,
        records_seen: rawJobs.length,
        us_eligible: eligible.length,
        duplicates_removed: eligible.length - clean.rows.length,
        duplicates_within_source: clean.duplicates,
        overlap_with_current: currentOverlap.length,
        duplicate_match_rule: "same company + exact official requisition ID",
        duplicate_example_ids: duplicateExampleIds,
        unresolved_points: 0,
        last_status: "ok",
        last_success_at: NOW.toISOString()
      }
    };
  } catch (error) {
    return {
      rows: [],
      audit: {
        source_name: capture.sourceName,
        company: capture.company,
        source_kind: "archive",
        endpoint: capture.cdxEvidence,
        capture_timestamp: capture.timestamp,
        records_seen: 0,
        us_eligible: 0,
        duplicates_removed: 0,
        duplicates_within_source: 0,
        overlap_with_current: 0,
        duplicate_match_rule: "same company + exact official requisition ID",
        duplicate_example_ids: [],
        unresolved_points: 0,
        last_status: "failed",
        last_success_at: null,
        error: error.message
      }
    };
  }
}

function sourceRowsFromAudits(audits, rows) {
  const bySourceCompany = new Map();
  for (const audit of audits) {
    const key = `${audit.source_name}\u0000${audit.company}`;
    const existing = bySourceCompany.get(key);
    if (!existing || audit.last_status === "ok") bySourceCompany.set(key, { ...audit });
  }
  return [...bySourceCompany.values()].map((audit) => {
    const sourceRows = rows.filter((row) => row.first_source_name === audit.source_name && row.company === audit.company);
    const isArchive = audit.source_kind === "archive";
    return {
      source_name: audit.source_name,
      company: audit.company,
      source_kind: audit.source_kind,
      endpoint: audit.endpoint,
      records_seen: audit.records_seen,
      query_hits_total: audit.query_hits_total ?? audit.records_seen,
      query_overlap_removed: audit.query_overlap_removed || 0,
      us_eligible: audit.us_eligible,
      outside_us: Number(audit.outside_us ?? Math.max(0, audit.records_seen - audit.us_eligible)),
      out_of_scope_org: audit.out_of_scope_org || 0,
      parse_failures: audit.parse_failures || 0,
      duplicates_removed: audit.duplicates_removed,
      duplicates_within_source: audit.duplicates_within_source || 0,
      overlap_with_current: audit.overlap_with_current || 0,
      duplicate_match_rule: audit.duplicate_match_rule,
      duplicate_example_ids: audit.duplicate_example_ids || [],
      unique_us_kept: sourceRows.length,
      unresolved_points: audit.unresolved_points,
      current_week_points: sourceRows.length,
      previous_week_points: 0,
      forward_points: sourceRows.filter((row) => row.collection_type !== "backfill").length,
      backfill_points: sourceRows.filter((row) => row.collection_type === "backfill").length,
      last_status: audit.last_status,
      last_success_at: audit.last_success_at,
      capture_timestamp: audit.capture_timestamp || null,
      coverage_note: audit.coverage_note || null,
      error: audit.error || null,
      is_first_accumulation: true,
      note: audit.coverage_note || (isArchive ? "Historical official payload; first import window" : "Official current board; first accumulation window")
    };
  });
}

async function supabaseRequest(path, options = {}) {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for --sync");
  const response = await fetch(`${base}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "content-type": "application/json",
      ...(options.headers || {})
    }
  });
  if (!response.ok) throw new Error(`Supabase ${response.status}: ${(await response.text()).slice(0, 500)}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

function argumentValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : null;
}

function resolveSupabaseCredentials() {
  const projectRef = argumentValue("--project-ref") || process.env.SUPABASE_PROJECT_REF;
  const url = process.env.SUPABASE_URL || (projectRef ? `https://${projectRef}.supabase.co` : null);
  let serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || null;
  let publicKey = process.env.SUPABASE_ANON_KEY || null;
  if (projectRef && (!serviceRoleKey || !publicKey)) {
    const result = execFileSync("supabase", ["projects", "api-keys", "--project-ref", projectRef, "--output", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    const keys = JSON.parse(result);
    const keyValue = (key) => key.api_key || key.apiKey || key.key || null;
    const service = keys.find((key) => key.name === "service_role" || key.id === "service_role" || key.role === "service_role" || key.type === "secret");
    const client = keys.find((key) => key.name === "anon" || key.id === "anon" || key.role === "anon" || key.type === "publishable");
    serviceRoleKey ||= keyValue(service || {});
    publicKey ||= keyValue(client || {});
  }
  if (!url || !serviceRoleKey) throw new Error("Supply --project-ref or set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for --sync");
  return { projectRef, url, serviceRoleKey, publicKey };
}

async function writePublicConfig(credentials) {
  if (!credentials.publicKey) throw new Error("Supabase public anon/publishable key was not returned");
  const config = `window.AI_JOBS_CONFIG = {\n  supabaseUrl: ${JSON.stringify(credentials.url)},\n  supabaseAnonKey: ${JSON.stringify(credentials.publicKey)},\n  view: "job_posting_analytics",\n  sourceView: "source_run_analytics",\n  refreshMinutes: 15\n};\n`;
  await writeFile(CONFIG_PATH, config, { encoding: "utf8", mode: 0o644 });
}

async function syncSupabase(data) {
  const companies = await supabaseRequest("companies?select=id,slug,display_name");
  const companyIds = new Map(companies.map((company) => [company.display_name, company.id]));
  const sources = await supabaseRequest("source_registry?select=id,source_name,company_id");
  const sourceIds = new Map(sources.map((source) => [`${source.source_name}\u0000${source.company_id || "global"}`, source.id]));
  const sourceByName = new Map(sources.map((source) => [source.source_name, source.id]));
  const idByCanonical = new Map();

  for (let start = 0; start < data.rows.length; start += 200) {
    const payload = data.rows.slice(start, start + 200).map((row) => ({
      company_id: companyIds.get(row.company),
      canonical_key: row.canonical_key,
      official_requisition_id: row.official_requisition_id,
      canonical_apply_url: row.canonical_apply_url,
      title: row.title,
      job_function: row.job_function,
      employment_type: row.employment_type,
      workplace_type: row.workplace_type,
      description_text: row.description_text,
      primary_city: row.primary_city,
      primary_state_code: row.state_code,
      country_code: "US",
      salary_currency: row.salary_currency,
      salary_period: row.salary_period,
      salary_min: row.salary_min,
      salary_max: row.salary_max,
      min_experience_years: row.min_experience_years,
      title_skills: row.title_skills,
      ai_org: row.ai_org,
      org_match_field: row.org_match_field,
      org_match_evidence: row.org_match_evidence,
      org_classifier_version: row.org_classifier_version,
      first_source_name: row.first_source_name,
      collection_type: row.collection_type,
      backfill_confidence: row.backfill_confidence,
      source_posted_at: row.source_posted_at,
      first_seen_at: row.first_seen_at,
      last_seen_at: row.last_seen_at,
      closed_at: row.closed_at,
      status: row.status,
      verification_confidence: row.verification_confidence,
      content_hash: row.content_hash,
      updated_at: NOW.toISOString()
    }));
    const inserted = await supabaseRequest("job_postings?on_conflict=canonical_key", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(payload)
    });
    for (const row of inserted || []) idByCanonical.set(row.canonical_key, row.id);
  }

  for (const sourceSummary of data.sources) {
    const companyId = companyIds.get(sourceSummary.company);
    const sourceId = sourceIds.get(`${sourceSummary.source_name}\u0000${companyId || "global"}`) || sourceByName.get(sourceSummary.source_name);
    if (!sourceId) continue;
    const run = await supabaseRequest("collection_runs", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        source_id: sourceId,
        started_at: data.meta.generated_at,
        finished_at: data.meta.generated_at,
        status: sourceSummary.last_status === "ok" ? "ok" : "failed",
        records_seen: sourceSummary.records_seen,
        records_new: sourceSummary.forward_points + sourceSummary.backfill_points,
        response_hash: data.meta.snapshot_hash,
        audit: {
          us_eligible: sourceSummary.us_eligible,
          outside_us: sourceSummary.outside_us,
          out_of_scope_org: sourceSummary.out_of_scope_org,
          query_hits_total: sourceSummary.query_hits_total,
          query_overlap_removed: sourceSummary.query_overlap_removed,
          parse_failures: sourceSummary.parse_failures,
          duplicates_removed: sourceSummary.duplicates_removed,
          duplicates_within_source: sourceSummary.duplicates_within_source,
          overlap_with_current: sourceSummary.overlap_with_current,
          unique_us_kept: sourceSummary.unique_us_kept,
          duplicate_match_rule: sourceSummary.duplicate_match_rule,
          duplicate_example_ids: sourceSummary.duplicate_example_ids,
          unresolved_points: sourceSummary.unresolved_points,
          capture_timestamp: sourceSummary.capture_timestamp,
          is_first_accumulation: true
        }
      })
    });
    const runId = run?.[0]?.id;
    if (!runId) continue;
    const observations = data.rows.filter((row) => row.first_source_name === sourceSummary.source_name && row.company === sourceSummary.company).map((row) => ({
      run_id: runId,
      source_id: sourceId,
      job_id: idByCanonical.get(row.canonical_key),
      source_job_id: row.official_requisition_id,
      source_url: row.canonical_apply_url,
      source_posted_at: row.source_posted_at,
      observed_at: data.meta.generated_at,
      raw_hash: row.content_hash,
      payload: row._raw,
      verification_status: "verified"
    })).filter((row) => row.job_id);
    for (let start = 0; start < observations.length; start += 200) {
      await supabaseRequest("source_observations", { method: "POST", body: JSON.stringify(observations.slice(start, start + 200)) });
    }
  }
}

async function main() {
  let previousSnapshot = null;
  try {
    previousSnapshot = JSON.parse(await readFile(OUTPUT_PATH, "utf8"));
  } catch {
    // A missing or unreadable prior snapshot means this is the first accumulation.
  }
  const officialResults = [];
  for (const source of OFFICIAL_SOURCES) officialResults.push(await collectOfficialSource(source));
  officialResults.push(await collectGoogle());
  officialResults.push(await collectMicrosoft());
  officialResults.push(await collectAmazon());
  const official = dedupe(officialResults.flatMap((result) => result.rows));
  const currentKeys = new Set(official.rows.map((row) => row.canonical_key));

  const archiveResults = [];
  for (const capture of ARCHIVE_CAPTURES) archiveResults.push(await collectArchive(capture, currentKeys));
  const backfill = dedupe(archiveResults.flatMap((result) => result.rows));
  const rows = [...official.rows, ...backfill.rows].sort((a, b) => new Date(a.source_posted_at) - new Date(b.source_posted_at));
  const audits = [...officialResults.map((result) => result.audit), ...archiveResults.map((result) => result.audit)];
  const sources = sourceRowsFromAudits(audits, rows);
  // The browser needs normalized analytics fields, not full job descriptions or
  // raw payloads. Supabase sync still receives the complete in-memory rows.
  const publicRows = rows.map(({ _raw, description_text, canonical_apply_url, content_hash, ...row }) => row);
  const meta = {
    generated_at: NOW.toISOString(),
    snapshot_hash: sha256(publicRows),
    dataset: "real_public_sources",
    first_accumulation: !previousSnapshot?.meta?.snapshot_hash,
    previous_snapshot_hash: previousSnapshot?.meta?.snapshot_hash || null,
    previous_generated_at: previousSnapshot?.meta?.generated_at || null,
    previous_official_current_records: previousSnapshot?.meta?.official_current_records ?? null,
    previous_historical_backfill_records: previousSnapshot?.meta?.historical_backfill_records ?? null,
    previous_total_records: Array.isArray(previousSnapshot?.rows) ? previousSnapshot.rows.length : null,
    official_current_records: official.rows.length,
    historical_backfill_records: backfill.rows.length,
    trend_eligible_backfill_records: backfill.rows.filter((row) => row.backfill_confidence === "high" || row.backfill_confidence === "medium").length,
    caveat: previousSnapshot?.meta?.snapshot_hash
      ? "Repeated verified accumulation. Historical archive coverage remains incomplete; absence from an archive is not zero hiring demand."
      : "First accumulation. Historical archive coverage is incomplete; absence from an archive is not zero hiring demand."
  };
  const output = { meta, rows: publicRows, sources, registered_not_collected: REGISTERED_NOT_COLLECTED, archive_coverage: ARCHIVE_COVERAGE };
  await mkdir(new URL("../data/", import.meta.url), { recursive: true });
  const temporaryOutput = new URL("../data/live-data.next.json", import.meta.url);
  await writeFile(temporaryOutput, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  await rename(temporaryOutput, OUTPUT_PATH);
  if (process.argv.includes("--sync")) {
    const credentials = resolveSupabaseCredentials();
    process.env.SUPABASE_URL = credentials.url;
    process.env.SUPABASE_SERVICE_ROLE_KEY = credentials.serviceRoleKey;
    await syncSupabase({ meta, rows, sources });
    await writePublicConfig(credentials);
  }
  process.stdout.write(`${JSON.stringify({ output: OUTPUT_PATH.pathname, ...meta, sources: sources.map((source) => ({ name: source.source_name, company: source.company, status: source.last_status, us: source.us_eligible, forward: source.forward_points, backfill: source.backfill_points, error: source.error })) }, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
