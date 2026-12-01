import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { BUCKET_COUNT, SCORE_CAP } from "@/lib/config";
import type {
  CommunityStatsSnapshot,
  CommunitySubmissionPayload,
} from "@/lib/communitySchema";

export const COMMUNITY_STORE_FILENAME = "wielki-trebusz-community.json";
const MAX_RECENT_RUN_IDS = 500;
const BUCKET_WIDTH = SCORE_CAP / BUCKET_COUNT; // 50 pkt na koszyk (0..49, 50..99, ..., 950..1000)

export interface PersistedCommunityData {
  version: 1;
  buckets: number[];
  totalRuns: number;
  scoreSum: number;
  maxScore: number;
  gdaniskoHits: number;
  campBackfires: number;
  recentRunIds: string[];
  updatedAtIso: string;
}

export type CommunityStoreFailureCode =
  | "CORRUPT_JSON"
  | "INVALID_SCHEMA"
  | "IO_READ_FAILED"
  | "IO_WRITE_FAILED";

export class CommunityStoreUnavailableError extends Error {
  public readonly code: CommunityStoreFailureCode;
  public readonly errnoCode?: string;

  constructor(
    message: string,
    options?: {
      code?: CommunityStoreFailureCode;
      errnoCode?: string;
      cause?: unknown;
    }
  ) {
    super(
      message,
      options?.cause !== undefined ? { cause: options.cause } : undefined
    );
    this.name = "CommunityStoreUnavailableError";
    this.code = options?.code ?? "IO_READ_FAILED";
    this.errnoCode = options?.errnoCode;
    Object.setPrototypeOf(this, CommunityStoreUnavailableError.prototype);
  }
}

export function isCommunityStoreUnavailableError(
  err: unknown
): err is CommunityStoreUnavailableError {
  return (
    err instanceof CommunityStoreUnavailableError ||
    (typeof err === "object" &&
      err !== null &&
      (err as { name?: unknown }).name === "CommunityStoreUnavailableError")
  );
}

/**
 * Uczciwy, zerowy stan początkowy księgi społeczności na świeżej instancji produkcyjnej
 * (zero sztucznie pre-seedowanych gier).
 */
function createEmptyInitialData(): PersistedCommunityData {
  return {
    version: 1,
    buckets: new Array<number>(BUCKET_COUNT).fill(0),
    totalRuns: 0,
    scoreSum: 0,
    maxScore: 0,
    gdaniskoHits: 0,
    campBackfires: 0,
    recentRunIds: [],
    updatedAtIso: new Date().toISOString(),
  };
}

interface CommunityStoreSingleton {
  data: PersistedCommunityData | null;
  loadedPath: string | null;
  lastCorruptBackupPath: string | null;
  writeQueue: Promise<void>;
}

const globalForCommunityStore = globalThis as unknown as {
  __trebuszCommunityStore?: CommunityStoreSingleton;
};

function getSingleton(): CommunityStoreSingleton {
  if (!globalForCommunityStore.__trebuszCommunityStore) {
    globalForCommunityStore.__trebuszCommunityStore = {
      data: null,
      loadedPath: null,
      lastCorruptBackupPath: null,
      writeQueue: Promise.resolve(),
    };
  }
  return globalForCommunityStore.__trebuszCommunityStore;
}

export function resolveCommunityDataDir(): string {
  const envDir = process.env.PERSISTENT_DATA_DIR?.trim();
  if (envDir && envDir.length > 0) {
    return path.resolve(envDir);
  }
  return path.join(process.cwd(), "data");
}

export function resolveCommunityFilePath(): string {
  return path.join(resolveCommunityDataDir(), COMMUNITY_STORE_FILENAME);
}

export function scoreToBucketIndex(score: number): number {
  const clamped = Math.max(0, Math.min(SCORE_CAP, score));
  const rawIdx = Math.floor(clamped / BUCKET_WIDTH);
  return Math.max(0, Math.min(BUCKET_COUNT - 1, rawIdx));
}

/**
 * Oblicza liniowo interpolowany percentyl (1..99) na podstawie 20 koszyków rozkładu wyników.
 */
export function computeInterpolatedPercentile(
  buckets: readonly number[],
  score: number
): number {
  const clampedScore = Math.max(0, Math.min(SCORE_CAP, score));
  const total = buckets.reduce((acc, v) => acc + (Number.isFinite(v) && v > 0 ? v : 0), 0);

  if (clampedScore <= 0) {
    return 0;
  }

  if (total <= 0) {
    return Math.max(1, Math.min(99, Math.round((clampedScore / SCORE_CAP) * 98 + 1)));
  }

  const bucketIdx = scoreToBucketIndex(clampedScore);
  let countBelow = 0;
  for (let i = 0; i < bucketIdx; i++) {
    countBelow += Math.max(0, buckets[i] ?? 0);
  }

  const bucketLow = bucketIdx * BUCKET_WIDTH;
  const bucketHigh =
    bucketIdx === BUCKET_COUNT - 1 ? SCORE_CAP : (bucketIdx + 1) * BUCKET_WIDTH;
  const span = Math.max(1, bucketHigh - bucketLow);
  const fractionWithinBucket = Math.max(
    0,
    Math.min(1, (clampedScore - bucketLow) / span)
  );

  const countInBucket = Math.max(0, buckets[bucketIdx] ?? 0);
  const effectiveBelow = countBelow + countInBucket * fractionWithinBucket;
  const rawPct = (effectiveBelow / total) * 100;

  return Math.max(1, Math.min(99, Math.round(rawPct)));
}

function isValidPersistedData(raw: unknown): raw is PersistedCommunityData {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return false;
  if (!Array.isArray(obj.buckets) || obj.buckets.length !== BUCKET_COUNT) return false;
  for (const b of obj.buckets) {
    if (typeof b !== "number" || !Number.isInteger(b) || b < 0) return false;
  }
  if (typeof obj.totalRuns !== "number" || !Number.isInteger(obj.totalRuns) || obj.totalRuns < 0) {
    return false;
  }
  if (typeof obj.scoreSum !== "number" || !Number.isFinite(obj.scoreSum) || obj.scoreSum < 0) {
    return false;
  }
  if (
    typeof obj.maxScore !== "number" ||
    !Number.isInteger(obj.maxScore) ||
    obj.maxScore < 0 ||
    obj.maxScore > SCORE_CAP
  ) {
    return false;
  }
  if (
    typeof obj.gdaniskoHits !== "number" ||
    !Number.isInteger(obj.gdaniskoHits) ||
    obj.gdaniskoHits < 0
  ) {
    return false;
  }
  if (
    typeof obj.campBackfires !== "number" ||
    !Number.isInteger(obj.campBackfires) ||
    obj.campBackfires < 0
  ) {
    return false;
  }
  if (!Array.isArray(obj.recentRunIds)) return false;
  for (const id of obj.recentRunIds) {
    if (typeof id !== "string") return false;
  }
  if (typeof obj.updatedAtIso !== "string" || obj.updatedAtIso.length === 0) {
    return false;
  }
  return true;
}

/**
 * Atomowy zapis pliku JSON z prawdziwym wywołaniem systemowym `fsync` na deskryptorze pliku
 * oraz unikalnym sufiksem `.tmp` przed `rename`.
 */
async function atomicWriteJsonWithFsync(
  targetFilePath: string,
  payload: PersistedCommunityData
): Promise<void> {
  const dir = path.dirname(targetFilePath);
  await fs.mkdir(dir, { recursive: true });

  const uniqueSuffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString("hex")}`;
  const tmpFilePath = `${targetFilePath}.${uniqueSuffix}.tmp`;
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;

  let handle: fs.FileHandle | null = null;
  try {
    handle = await fs.open(tmpFilePath, "w", 0o600);
    await handle.writeFile(serialized, { encoding: "utf-8" });
    await handle.sync();
    await handle.close();
    handle = null;

    // Krótki retry na Windows EPERM przy równoległym skanowaniu antywirusowym; na Linux POSIX atomowy w 1 kroku
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await fs.rename(tmpFilePath, targetFilePath);
        return;
      } catch (renameErr) {
        const code = (renameErr as NodeJS.ErrnoException)?.code;
        if (attempt < 2 && (code === "EPERM" || code === "EACCES" || code === "EBUSY")) {
          await new Promise((r) => setTimeout(r, 20 * (attempt + 1)));
          continue;
        }
        throw renameErr;
      }
    }
  } finally {
    if (handle) {
      await handle.close().catch(() => {});
    }
    await fs.unlink(tmpFilePath).catch(() => {});
  }
}

async function maybeCopyCorruptDiagnosticBackup(
  targetPath: string,
  singleton: CommunityStoreSingleton
): Promise<void> {
  if (singleton.lastCorruptBackupPath === targetPath) {
    return;
  }
  try {
    await fs.copyFile(targetPath, `${targetPath}.corrupt.${Date.now()}.bak`);
    singleton.lastCorruptBackupPath = targetPath;
  } catch {
    // Kopia diagnostyczna przez copyFile jest opcjonalna; oryginał pozostaje nienaruszony.
  }
}

/**
 * Wczytuje stan księgi z dysku w trybie fail-closed:
 * - Inicjalizuje pusty stan `fresh` WYŁĄCZNIE dla potwierdzonego `err.code === "ENOENT"`.
 * - Dla uszkodzonego JSON (`SyntaxError`), błędu schematu lub błędów I/O (`EACCES`, `EPERM`, `EIO`, `EISDIR`, ...)
 *   NIGDY nie nadpisuje oryginalnego pliku na dysku i NIGDY nie zapisuje `fresh` do `singleton.data`.
 */
async function ensureStoreLoaded(): Promise<PersistedCommunityData> {
  const singleton = getSingleton();
  const targetPath = resolveCommunityFilePath();

  if (singleton.data && singleton.loadedPath === targetPath) {
    return singleton.data;
  }

  singleton.data = null;
  singleton.loadedPath = null;

  let rawText: string;
  try {
    rawText = await fs.readFile(targetPath, "utf-8");
  } catch (readErr) {
    const errnoCode = (readErr as NodeJS.ErrnoException)?.code;
    if (errnoCode === "ENOENT") {
      const fresh = createEmptyInitialData();
      try {
        await atomicWriteJsonWithFsync(targetPath, fresh);
      } catch (initWriteErr) {
        const writeErrno = (initWriteErr as NodeJS.ErrnoException)?.code;
        console.error(
          "[communityStore] Błąd I/O podczas inicjalizacji nowego pliku księgi społeczności (ENOENT) — zapis zablokowany:",
          { path: targetPath, errnoCode: writeErrno, error: initWriteErr }
        );
        throw new CommunityStoreUnavailableError(
          "Księga wyników społeczności jest tymczasowo niedostępna (błąd inicjalizacji magazynu).",
          { code: "IO_WRITE_FAILED", errnoCode: writeErrno, cause: initWriteErr }
        );
      }
      singleton.data = fresh;
      singleton.loadedPath = targetPath;
      return fresh;
    }

    console.error(
      "[communityStore] Błąd I/O odczytu pliku księgi społeczności — odmowa nadpisania oryginału (fail-closed):",
      { path: targetPath, errnoCode, error: readErr }
    );
    throw new CommunityStoreUnavailableError(
      "Księga wyników społeczności jest tymczasowo niedostępna (błąd dostępu do pliku danych).",
      { code: "IO_READ_FAILED", errnoCode, cause: readErr }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (parseErr) {
    console.error(
      "[communityStore] Uszkodzony plik JSON księgi społeczności — odmowa nadpisania oryginału (fail-closed):",
      { path: targetPath, error: parseErr }
    );
    await maybeCopyCorruptDiagnosticBackup(targetPath, singleton);
    throw new CommunityStoreUnavailableError(
      "Księga wyników społeczności jest tymczasowo niedostępna (uszkodzony plik danych).",
      { code: "CORRUPT_JSON", cause: parseErr }
    );
  }

  if (!isValidPersistedData(parsed)) {
    console.error(
      "[communityStore] Plik księgi społeczności nie przechodzi walidacji schematu — odmowa nadpisania oryginału (fail-closed):",
      { path: targetPath }
    );
    await maybeCopyCorruptDiagnosticBackup(targetPath, singleton);
    throw new CommunityStoreUnavailableError(
      "Księga wyników społeczności jest tymczasowo niedostępna (błąd schematu danych).",
      { code: "INVALID_SCHEMA" }
    );
  }

  singleton.data = {
    ...parsed,
    buckets: [...parsed.buckets],
    recentRunIds: parsed.recentRunIds
      .filter((id): id is string => typeof id === "string")
      .slice(-MAX_RECENT_RUN_IDS),
  };
  singleton.loadedPath = targetPath;
  return singleton.data;
}

function toSnapshot(data: PersistedCommunityData): CommunityStatsSnapshot {
  const avgScore =
    data.totalRuns > 0
      ? Math.max(0, Math.min(SCORE_CAP, Math.round(data.scoreSum / data.totalRuns)))
      : 0;

  return {
    buckets: [...data.buckets],
    totalRuns: data.totalRuns,
    avgScore,
    maxScore: data.maxScore,
    gdaniskoHits: data.gdaniskoHits,
    campBackfires: data.campBackfires,
  };
}

/**
 * Zwraca bieżące statystyki społeczności z kesza w RAM (z leniwym wczytaniem z dysku)
 * oraz opcjonalnie obliczony interpolowany percentyl dla wyniku `score`.
 * W razie uszkodzenia pliku lub błędu I/O zapewnia bezpieczną degradację odczytu
 * bez modyfikowania pliku na dysku i bez odblokowania zapisu przy kolejnym `POST`.
 */
export async function getCommunityStats(score?: number | null): Promise<{
  snapshot: CommunityStatsSnapshot;
  percentile: number | null;
}> {
  const singleton = getSingleton();
  const targetPath = resolveCommunityFilePath();

  let data: PersistedCommunityData;
  if (singleton.data && singleton.loadedPath === targetPath) {
    data = singleton.data;
  } else {
    try {
      let loaded!: PersistedCommunityData;
      const loadTask = singleton.writeQueue.then(async () => {
        loaded = await ensureStoreLoaded();
      });
      singleton.writeQueue = loadTask.catch(() => {});
      await loadTask;
      data = loaded;
    } catch (err) {
      if (isCommunityStoreUnavailableError(err)) {
        const degradedEmpty = createEmptyInitialData();
        const snapshot = toSnapshot(degradedEmpty);
        const percentile =
          typeof score === "number" && Number.isFinite(score)
            ? computeInterpolatedPercentile(degradedEmpty.buckets, score)
            : null;
        return { snapshot, percentile };
      }
      throw err;
    }
  }

  const snapshot = toSnapshot(data);
  const percentile =
    typeof score === "number" && Number.isFinite(score)
      ? computeInterpolatedPercentile(data.buckets, score)
      : null;

  return { snapshot, percentile };
}

/**
 * Rejestruje nową ukończoną sesję w sposób zserializowany (mutex Promise),
 * aktualizując kesz w RAM i zapisując plik atomowo z `fsync`.
 * Rzuca `CommunityStoreUnavailableError`, gdy plik księgi jest uszkodzony lub niedostępny do zapisu.
 */
export async function recordCommunityRun(
  submission: CommunitySubmissionPayload
): Promise<{
  snapshot: CommunityStatsSnapshot;
  percentile: number;
  deduplicated: boolean;
}> {
  const singleton = getSingleton();

  let result!: {
    snapshot: CommunityStatsSnapshot;
    percentile: number;
    deduplicated: boolean;
  };

  const task = singleton.writeQueue.then(async () => {
    const current = await ensureStoreLoaded();
    const targetPath = resolveCommunityFilePath();

    // Idempotentna ochrona przed duplikatami tej samej sesji (np. ponowienie sieciowe)
    if (current.recentRunIds.includes(submission.runId)) {
      result = {
        snapshot: toSnapshot(current),
        percentile: computeInterpolatedPercentile(current.buckets, submission.score),
        deduplicated: true,
      };
      return;
    }

    const nextBuckets = [...current.buckets];
    const bucketIdx = scoreToBucketIndex(submission.score);
    nextBuckets[bucketIdx] = (nextBuckets[bucketIdx] ?? 0) + 1;

    const nextRunIds = [...current.recentRunIds, submission.runId].slice(
      -MAX_RECENT_RUN_IDS
    );

    const updated: PersistedCommunityData = {
      version: 1,
      buckets: nextBuckets,
      totalRuns: current.totalRuns + 1,
      scoreSum: current.scoreSum + submission.score,
      maxScore: Math.max(current.maxScore, submission.score),
      gdaniskoHits: current.gdaniskoHits + (submission.gdanisko ? 1 : 0),
      campBackfires: current.campBackfires + (submission.campBackfire ? 1 : 0),
      recentRunIds: nextRunIds,
      updatedAtIso: new Date().toISOString(),
    };

    try {
      await atomicWriteJsonWithFsync(targetPath, updated);
    } catch (writeErr) {
      const errnoCode = (writeErr as NodeJS.ErrnoException)?.code;
      console.error(
        "[communityStore] Błąd I/O atomowego zapisu pliku księgi społeczności:",
        { path: targetPath, errnoCode, error: writeErr }
      );
      throw new CommunityStoreUnavailableError(
        "Księga wyników społeczności jest tymczasowo niedostępna (błąd zapisu pliku danych).",
        { code: "IO_WRITE_FAILED", errnoCode, cause: writeErr }
      );
    }

    singleton.data = updated;
    singleton.loadedPath = targetPath;

    result = {
      snapshot: toSnapshot(updated),
      percentile: computeInterpolatedPercentile(updated.buckets, submission.score),
      deduplicated: false,
    };
  });

  singleton.writeQueue = task.catch(() => {});
  await task;
  return result;
}

/**
 * Pomocniczy reset kesza RAM (przydatny przy zmianie `PERSISTENT_DATA_DIR` w testach).
 */
export function invalidateCommunityCacheForTests(): void {
  const singleton = getSingleton();
  singleton.data = null;
  singleton.loadedPath = null;
  singleton.lastCorruptBackupPath = null;
}
