import {
  getNotCleanedWashrooms,
  getSlaIncidents,
  getCleaningRequestStats,
  getTopLocations,
  getCleanerPerformance,
  getRecentActivities,
  getHeatMap,
  getDashboardCounts,
  UpstreamAuthError,
  UpstreamForbiddenError,
} from "./saafApiService.js";

const MAX_SPOKEN_CHARS = 194; // Strictly under 195 characters

const FALLBACK_REPLY =
  "Sorry, try asking for today's score, summary, not cleaned washrooms, issues, or SLA alerts.";

function matchesAny(text, keywords) {
  return keywords.some((kw) => text.includes(kw));
}

function formatNum(value, decimals = 1) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return num.toFixed(decimals);
}

function toCount(value) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.round(num);
}

/**
 * Ensures the spoken reply is strictly under 195 characters.
 * @param {string} text
 * @returns {string}
 */
function finalizeSpeech(text) {
  const normalized = String(text ?? "").replace(/\s+/g, " ").trim();
  if (normalized.length <= MAX_SPOKEN_CHARS) {
    return normalized;
  }
  const sliced = normalized.slice(0, MAX_SPOKEN_CHARS - 3);
  const lastSpace = sliced.lastIndexOf(" ");
  const base = lastSpace > 80 ? sliced.slice(0, lastSpace) : sliced;
  return `${base.trimEnd()}...`;
}

async function handleNotCleaned() {
  const res = await getNotCleanedWashrooms();
  const meta = res?.metadata ?? {};
  const notCleaned = toCount(meta.not_cleaned_count ?? res?.count);
  const total = toCount(meta.total_washrooms);
  const coverage = formatNum(meta.coverage_percentage);
  const names = Array.isArray(res?.data)
    ? res.data
        .map((item) => item?.name)
        .filter((name) => typeof name === "string" && name.trim().length > 0)
        .slice(0, 3)
    : [];

  if (notCleaned === null && total === null && names.length === 0) {
    return "No washroom cleaning coverage data is available for today.";
  }

  if (notCleaned === 0) {
    return total !== null
      ? `All ${total} washrooms are cleaned today, with 100% coverage.`
      : "All washrooms are cleaned today.";
  }

  const parts = [];
  if (notCleaned !== null && total !== null) {
    parts.push(`${notCleaned} of ${total} washrooms are not cleaned today`);
  } else if (notCleaned !== null) {
    parts.push(`${notCleaned} washrooms are not cleaned today`);
  } else {
    parts.push("Some washrooms are not cleaned today");
  }

  if (coverage !== null) {
    parts.push(`coverage is ${coverage}%`);
  }

  let reply = `${parts.join(", ")}.`;
  if (names.length > 0) {
    reply += ` Including ${names.join(", ")}.`;
  }
  return reply;
}

async function handleSlaIncidents() {
  const res = await getSlaIncidents();
  const summary = res?.summary ?? {};
  const open = toCount(summary.open);
  const newToday = toCount(summary.newBreachesToday);
  const exhausted = toCount(summary.exhausted);

  if (open === null && newToday === null && exhausted === null) {
    return "No SLA incident data is available for today.";
  }

  if (open === 0 && (newToday ?? 0) === 0 && (exhausted ?? 0) === 0) {
    return "There are zero open SLA breaches or escalations today.";
  }

  return `SLA status: ${open ?? 0} open, ${newToday ?? 0} new breaches today, and ${exhausted ?? 0} exhausted.`;
}

async function handleCleaningRequests() {
  try {
    const res = await getCleaningRequestStats();
    const data = res?.data ?? {};
    const pending = toCount(data.pending);
    const inProgress = toCount(data.in_progress);
    const urgent = toCount(data.urgent);

    if (pending === null && inProgress === null && urgent === null) {
      return "No cleaning request stats are available right now.";
    }

    return `Cleaning requests: ${pending ?? 0} pending, ${inProgress ?? 0} in progress, and ${urgent ?? 0} urgent.`;
  } catch (err) {
    if (err instanceof UpstreamForbiddenError) {
      return "Cleaning requests are not enabled for this organization.";
    }
    throw err;
  }
}

async function handleTopOrWorstLocation(isWorst) {
  const res = await getTopLocations();
  const rawList = Array.isArray(res)
    ? res
    : Array.isArray(res?.data)
      ? res.data
      : [];

  const valid = rawList.filter(
    (entry) =>
      entry &&
      typeof entry.name === "string" &&
      entry.name.trim().length > 0 &&
      entry.currentScore !== null &&
      entry.currentScore !== undefined &&
      Number.isFinite(Number(entry.currentScore))
  );

  if (valid.length === 0) {
    return "No scored washroom locations are available for today.";
  }

  const target = isWorst ? valid[valid.length - 1] : valid[0];
  const score = formatNum(target.currentScore);
  const label = isWorst ? "Lowest" : "Top";
  return `${label} washroom today is ${target.name.trim()} with a score of ${score}.`;
}

async function handleCleanerPerformance() {
  const res = await getCleanerPerformance();
  const stats = res?.stats ?? {};
  const totalTasks = toCount(stats.totalTasks);
  const completionRate = formatNum(stats.completionRate);
  const bestDay =
    typeof stats.bestDay === "string" && stats.bestDay.trim().length > 0
      ? stats.bestDay.trim()
      : null;

  if (totalTasks === null && completionRate === null && !bestDay) {
    return "No weekly cleaner performance data is available.";
  }

  let reply = `This week: ${totalTasks ?? 0} total tasks`;
  if (completionRate !== null) {
    reply += `, ${completionRate}% completion rate`;
  }
  if (bestDay) {
    reply += `, best day ${bestDay}`;
  }
  return `${reply}.`;
}

async function handleRecentActivity() {
  const res = await getRecentActivities();
  const item = Array.isArray(res?.data) ? res.data[0] : null;

  if (!item) {
    return "No recent cleaning activity is recorded for today.";
  }

  const cleaner = item.cleanerName || "A cleaner";
  const location = item.locationName || "a washroom";
  const status = item.status ? ` (${item.status})` : "";
  const score = formatNum(item.score);
  const scorePart = score !== null ? ` with score ${score}` : "";

  return `Latest activity: ${cleaner} at ${location}${status}${scorePart}.`;
}

async function handleAverageScore() {
  const res = await getHeatMap();
  const meta = res?.metadata ?? {};
  const avgScore = formatNum(meta.overall_avg_score);
  const total = toCount(meta.total_washrooms ?? res?.count);

  if (avgScore === null) {
    return "No hygiene score data is available for today.";
  }

  if (total !== null) {
    return `Today's average hygiene score is ${avgScore} across ${total} washrooms.`;
  }
  return `Today's average hygiene score is ${avgScore}.`;
}

async function handleDailySummary() {
  const res = await getDashboardCounts();
  const data = res?.data ?? {};
  const completed = toCount(data.completedTasks);
  const ongoing = toCount(data.ongoingTasks);
  const repairs = toCount(data.totalRepairs);
  const locations = toCount(data.totalLocations);

  if (
    completed === null &&
    ongoing === null &&
    repairs === null &&
    locations === null
  ) {
    return "No daily summary data is available for today.";
  }

  return `Today across ${locations ?? 0} locations: ${completed ?? 0} tasks completed, ${ongoing ?? 0} ongoing, and ${repairs ?? 0} repairs.`;
}

/**
 * Routes a user transcript/query to the matching SaafAI upstream intent
 * and builds a concise spoken response strictly under 195 characters.
 * @param {string} rawQuery
 * @returns {Promise<string>}
 */
export async function routeCommand(rawQuery) {
  const query = String(rawQuery ?? "").toLowerCase().trim();
  if (!query) {
    return finalizeSpeech(FALLBACK_REPLY);
  }

  try {
    // Specific intents matched BEFORE broad ones (score, summary)
    if (
      matchesAny(query, ["not cleaned", "uncleaned", "missed", "coverage"])
    ) {
      return finalizeSpeech(await handleNotCleaned());
    }

    if (matchesAny(query, ["sla", "breach", "escalation"])) {
      return finalizeSpeech(await handleSlaIncidents());
    }

    if (
      matchesAny(query, ["request", "issue", "ticket", "pending", "urgent"])
    ) {
      return finalizeSpeech(await handleCleaningRequests());
    }

    if (matchesAny(query, ["top", "best", "highest"])) {
      return finalizeSpeech(await handleTopOrWorstLocation(false));
    }

    if (matchesAny(query, ["worst", "lowest", "bottom"])) {
      return finalizeSpeech(await handleTopOrWorstLocation(true));
    }

    if (
      matchesAny(query, [
        "cleaner",
        "performance",
        "completion",
        "weekly",
        "week",
      ])
    ) {
      return finalizeSpeech(await handleCleanerPerformance());
    }

    if (matchesAny(query, ["last", "recent", "latest", "activity"])) {
      return finalizeSpeech(await handleRecentActivity());
    }

    if (matchesAny(query, ["average", "score", "hygiene", "rating"])) {
      return finalizeSpeech(await handleAverageScore());
    }

    if (
      matchesAny(query, [
        "summary",
        "overview",
        "status",
        "today",
        "count",
        "repair",
        "task",
      ])
    ) {
      return finalizeSpeech(await handleDailySummary());
    }

    return finalizeSpeech(FALLBACK_REPLY);
  } catch (err) {
    if (err instanceof UpstreamAuthError) {
      return finalizeSpeech(
        "Backend authentication expired. Please refresh the token."
      );
    }
    console.error("[CommandRouter Error]", err?.message || err);
    return finalizeSpeech(
      "Sorry, I could not reach the dashboard right now. Please try again."
    );
  }
}
