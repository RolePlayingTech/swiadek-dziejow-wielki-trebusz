"use client";

/**
 * First-party privacy-safe Mumro conversion helper for Wielki Trebusz 3D.
 * Uses GET keepalive against collect.gif (never navigator.sendBeacon POST, which returns 405).
 * Zero cookies, zero PII, strict token allowlist ^[A-Za-z0-9_.:/-]+$.
 */

export const MUMRO_PROPERTY_ID = "wa_DRu7oiXMoXiW117JsnANN4fb" as const;
const COLLECTOR_ENDPOINT = "https://app.mumro.io/api/website-analytics/collect.gif";

export type TrebuszGoalKey =
  | "trebusz_first_shot"
  | "trebusz_complete"
  | "game_share_card"
  | "outbound_youtube_click"
  | "eco_cross_nav";

const firedSessionOnce = new Set<string>();
let lastYoutubeClickMs = 0;

function sanitizeToken(raw: string, maxLen = 120): string {
  return raw
    .replace(/[^A-Za-z0-9_.:/-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, maxLen);
}

function makeAnonId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

function getOrCreateStorageId(kind: "local" | "session", key: string): string {
  try {
    const store = kind === "local" ? window.localStorage : window.sessionStorage;
    const existing = store.getItem(key);
    if (existing && /^[A-Za-z0-9_.:/-]{6,120}$/.test(existing)) {
      return existing;
    }
    const next = makeAnonId();
    store.setItem(key, next);
    return next;
  } catch {
    return makeAnonId();
  }
}

function isBotOrOptedOut(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return true;
  }
  const win = window as Window & {
    __SWIADEK_E2E_ANALYTICS_TEST__?: boolean;
    globalPrivacyControl?: boolean;
  };
  if (win.__SWIADEK_E2E_ANALYTICS_TEST__ === true) {
    return false;
  }
  if (navigator.webdriver === true) {
    return true;
  }
  const ua = navigator.userAgent || "";
  if (/bot|crawler|spider|headlesschrome|lighthouse|gtmetrix/i.test(ua)) {
    return true;
  }
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (
    navigator.doNotTrack === "1" ||
    win.globalPrivacyControl === true ||
    nav.globalPrivacyControl === true
  ) {
    return true;
  }
  return false;
}

function readPersistedUtms(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const storageKey = `mumro_wa_utm_${MUMRO_PROPERTY_ID}`;
  try {
    const sp = new URLSearchParams(window.location.search);
    const live: Record<string, string> = {};
    const pairs: Array<[string, string]> = [
      ["utm_source", "us"],
      ["utm_medium", "um"],
      ["utm_campaign", "uc"],
      ["utm_content", "uco"],
    ];
    for (const [full, short] of pairs) {
      const val = sp.get(full);
      if (val) {
        const clean = sanitizeToken(val, 120);
        if (clean) live[short] = clean;
      }
    }
    if (Object.keys(live).length > 0) {
      window.sessionStorage.setItem(storageKey, JSON.stringify(live));
      return live;
    }
    const stored = window.sessionStorage.getItem(storageKey);
    if (stored) {
      const parsed = JSON.parse(stored) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const short of ["us", "um", "uc", "uco"]) {
        if (typeof parsed[short] === "string" && parsed[short]) {
          out[short] = sanitizeToken(parsed[short] as string, 120);
        }
      }
      return out;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

export function trackMumroConversion(
  goal: TrebuszGoalKey,
  options: {
    term?: string;
    titlePrefix?: string;
    dedupeKey?: string;
  } = {}
): void {
  if (isBotOrOptedOut()) return;

  if (options.dedupeKey) {
    const fullKey = `${goal}:${options.dedupeKey}`;
    if (firedSessionOnce.has(fullKey)) return;
    try {
      const sKey = `sd_goal_${sanitizeToken(fullKey, 80)}`;
      if (window.sessionStorage.getItem(sKey) === "1") {
        firedSessionOnce.add(fullKey);
        return;
      }
      window.sessionStorage.setItem(sKey, "1");
    } catch {
      // fallback to in-memory dedupe
    }
    firedSessionOnce.add(fullKey);
  }

  const vid = getOrCreateStorageId("local", `mumro_wa_vid_${MUMRO_PROPERTY_ID}`);
  const sid = getOrCreateStorageId("session", `mumro_wa_sid_${MUMRO_PROPERTY_ID}`);
  const utms = readPersistedUtms();

  const pageTitle = document.title || "Wielki Trebusz 3D | Świadek Dziejów";
  const taggedTitle = options.titlePrefix
    ? `[${goal}] ${options.titlePrefix} | ${pageTitle}`.slice(0, 500)
    : `[${goal}] ${pageTitle}`.slice(0, 500);

  const params = new URLSearchParams();
  params.set("p", MUMRO_PROPERTY_ID);
  params.set("et", "conversion");
  params.set("goal", goal);
  params.set("u", window.location.href.slice(0, 2048));
  if (document.referrer) {
    params.set("r", document.referrer.slice(0, 2048));
  }
  params.set("t", taggedTitle);
  params.set("vid", vid);
  params.set("sid", sid);
  if (navigator.language) {
    params.set("lang", navigator.language.slice(0, 32));
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) params.set("tz", tz.slice(0, 64));
  } catch {
    // ignore
  }
  if (window.screen) {
    params.set("sw", String(window.screen.width || 0));
    params.set("sh", String(window.screen.height || 0));
  }
  for (const [k, v] of Object.entries(utms)) {
    if (v) params.set(k, v);
  }
  if (options.term) {
    const cleanTerm = sanitizeToken(options.term, 150);
    if (cleanTerm) params.set("ut", cleanTerm);
  }

  const url = `${COLLECTOR_ENDPOINT}?${params.toString()}`;

  try {
    fetch(url, {
      method: "GET",
      mode: "no-cors",
      keepalive: true,
      credentials: "omit",
    }).catch(() => {
      const img = new Image(1, 1);
      img.src = url;
    });
  } catch {
    try {
      const img = new Image(1, 1);
      img.src = url;
    } catch {
      // ignore offline
    }
  }
}

export function trackTrebuszFirstShot(modeId: string, outcome: string): void {
  trackMumroConversion("trebusz_first_shot", {
    dedupeKey: "session",
    term: `mode:${modeId}_out:${outcome}`,
  });
}

export function trackTrebuszComplete(
  runId: string,
  score: number,
  gdanisko: boolean,
  backfire: boolean
): void {
  trackMumroConversion("trebusz_complete", {
    dedupeKey: `run:${runId}`,
    term: `score:${Math.round(score)}_gdan:${gdanisko ? 1 : 0}_bf:${backfire ? 1 : 0}`,
  });
}

export function trackGameShareCard(format: string): void {
  trackMumroConversion("game_share_card", {
    dedupeKey: "session:trebusz",
    term: `app:trebusz_fmt:${format.replace(":", "x")}`,
  });
}

export function trackOutboundYouTubeClick(videoOrChannel: string, placement: string): void {
  const now = Date.now();
  if (now - lastYoutubeClickMs < 1000) return;
  lastYoutubeClickMs = now;
  trackMumroConversion("outbound_youtube_click", {
    term: `vid:${videoOrChannel}_loc:${placement}`,
    titlePrefix: `yt:${videoOrChannel}`,
  });
}

export function trackEcoCrossNav(destination: string, placement: string): void {
  trackMumroConversion("eco_cross_nav", {
    term: `to:${destination}_from:trebusz_${placement}`,
  });
}
