const UPSTREAM_TIMEOUT_MS = 8000;

const istDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
});

export class UpstreamAuthError extends Error {
  constructor(message = "Upstream authentication expired") {
    super(message);
    this.name = "UpstreamAuthError";
    this.status = 401;
  }
}

export class UpstreamForbiddenError extends Error {
  constructor(message = "Upstream endpoint forbidden") {
    super(message);
    this.name = "UpstreamForbiddenError";
    this.status = 403;
  }
}

/**
 * Returns YYYY-MM-DD formatted strictly in IST (Asia/Kolkata).
 * @param {number} offsetDays
 * @returns {string}
 */
export function getIstDate(offsetDays = 0) {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  return istDateFormatter.format(target);
}

/**
 * Performs an authenticated HTTP GET request to the SaafAI backend.
 * @param {string} path
 * @param {Record<string, string | number | undefined | null>} params
 * @returns {Promise<any>}
 */
async function saafGet(path, params = {}) {
  const baseUrl = process.env.BACKEND_BASE_URL.replace(/\/+$/, "");
  const url = new URL(`${baseUrl}${path}`);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${process.env.BACKEND_API_TOKEN}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });

  if (response.status === 401) {
    console.error("UPSTREAM JWT EXPIRED");
    throw new UpstreamAuthError();
  }

  if (response.status === 403) {
    throw new UpstreamForbiddenError();
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Upstream HTTP ${response.status} on ${path}: ${body}`);
  }

  return response.json();
}

export function getNotCleanedWashrooms() {
  const today = getIstDate(0);
  return saafGet("/api/reports/not-cleaned-washrooms", {
    company_id: process.env.BACKEND_COMPANY_ID,
    start_date: today,
    end_date: today,
  });
}

export function getSlaIncidents() {
  const today = getIstDate(0);
  return saafGet("/api/sla-logs/incidents", {
    company_id: process.env.BACKEND_COMPANY_ID,
    startDate: today,
    endDate: today,
  });
}

export function getCleaningRequestStats() {
  return saafGet("/api/cleaning-requests/stats", {
    company_id: process.env.BACKEND_COMPANY_ID,
  });
}

export function getTopLocations() {
  const today = getIstDate(0);
  return saafGet("/api/dashboard/top-locations", {
    companyId: process.env.BACKEND_COMPANY_ID,
    date: today,
  });
}

export function getCleanerPerformance() {
  const today = getIstDate(0);
  const sixDaysAgo = getIstDate(-6);
  return saafGet("/api/dashboard/graph-cleaner-performance", {
    companyId: process.env.BACKEND_COMPANY_ID,
    start_date: sixDaysAgo,
    end_date: today,
  });
}

export function getRecentActivities() {
  const today = getIstDate(0);
  return saafGet("/api/dashboard/activities", {
    companyId: process.env.BACKEND_COMPANY_ID,
    limit: 1,
    date: today,
  });
}

export function getHeatMap() {
  const today = getIstDate(0);
  return saafGet("/api/dashboard/heat-map", {
    company_id: process.env.BACKEND_COMPANY_ID,
    start_date: today,
    end_date: today,
  });
}

export function getDashboardCounts() {
  const today = getIstDate(0);
  return saafGet("/api/dashboard/counts", {
    companyId: process.env.BACKEND_COMPANY_ID,
    date: today,
  });
}
