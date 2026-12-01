import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/community/route";
import type { CommunitySubmissionPayload } from "@/lib/communitySchema";
import {
  COMMUNITY_STORE_FILENAME,
  CommunityStoreUnavailableError,
  getCommunityStats,
  invalidateCommunityCacheForTests,
  recordCommunityRun,
  resolveCommunityFilePath,
} from "@/lib/communityStore";
import { BUCKET_COUNT } from "@/lib/config";
import { resetRateLimiterForTests } from "@/lib/rateLimiter";

function makeValidSubmission(
  overrides: Partial<CommunitySubmissionPayload> = {}
): CommunitySubmissionPayload {
  return {
    runId: `run_test_${Math.random().toString(36).slice(2, 12)}`,
    modeId: "kampania",
    seed: 20261362,
    score: 680,
    durationMs: 18_500,
    maxDistM: 224.6,
    gdanisko: true,
    campBackfire: false,
    salvoScores: [170, 180, 160, 170],
    callsign: "Mistrz Marquard",
    ...overrides,
  };
}

function makePostRequest(
  payload: unknown,
  clientIp = "198.51.100.42"
): NextRequest {
  const body = JSON.stringify(payload);
  return new NextRequest("https://swiadek-dziejow.pl/wielki-trebusz/api/community", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-real-ip": clientIp,
    },
    body,
  });
}

async function withSilencedConsoleError<T>(
  fn: (calls: unknown[][]) => Promise<T>
): Promise<T> {
  const originalConsoleError = console.error;
  const calls: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    calls.push(args);
  };
  try {
    return await fn(calls);
  } finally {
    console.error = originalConsoleError;
  }
}

async function withIsolatedDataDir(
  fn: (tempDir: string, storeFilePath: string) => Promise<void>
): Promise<void> {
  const prevEnv = process.env.PERSISTENT_DATA_DIR;
  const tempDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "wielki-trebusz-store-test-")
  );
  process.env.PERSISTENT_DATA_DIR = tempDir;
  invalidateCommunityCacheForTests();
  resetRateLimiterForTests();

  const storeFilePath = resolveCommunityFilePath();
  assert.equal(storeFilePath, path.join(tempDir, COMMUNITY_STORE_FILENAME));

  try {
    await fn(tempDir, storeFilePath);
  } finally {
    await fs.chmod(tempDir, 0o700).catch(() => {});
    await fs.chmod(storeFilePath, 0o700).catch(() => {});
    await fs.rm(tempDir, { recursive: true, force: true });
    if (prevEnv === undefined) {
      delete process.env.PERSISTENT_DATA_DIR;
    } else {
      process.env.PERSISTENT_DATA_DIR = prevEnv;
    }
    invalidateCommunityCacheForTests();
    resetRateLimiterForTests();
  }
}

describe("communityStore & /api/community fail-closed ledger durability", () => {
  it("initializes fresh empty ledger on disk exclusively when file is missing (ENOENT)", async () => {
    await withIsolatedDataDir(async (_tempDir, storeFilePath) => {
      await assert.rejects(
        () => fs.access(storeFilePath),
        (err: NodeJS.ErrnoException) => err.code === "ENOENT"
      );

      const { snapshot, percentile } = await getCommunityStats(500);
      assert.equal(snapshot.totalRuns, 0);
      assert.equal(snapshot.avgScore, 0);
      assert.equal(snapshot.maxScore, 0);
      assert.equal(snapshot.gdaniskoHits, 0);
      assert.equal(snapshot.campBackfires, 0);
      assert.equal(snapshot.buckets.length, BUCKET_COUNT);
      assert.ok(snapshot.buckets.every((b) => b === 0));
      assert.equal(percentile, 50);

      const persistedRaw = await fs.readFile(storeFilePath, "utf-8");
      const persisted = JSON.parse(persistedRaw) as {
        version: number;
        totalRuns: number;
        buckets: number[];
      };
      assert.equal(persisted.version, 1);
      assert.equal(persisted.totalRuns, 0);
      assert.equal(persisted.buckets.length, BUCKET_COUNT);
    });
  });

  it("never overwrites corrupt JSON on disk (SyntaxError): GET degrades safely and subsequent POST returns 503 with byte-for-byte file preservation", async () => {
    await withIsolatedDataDir(async (_tempDir, storeFilePath) => {
      const corruptBytes = Buffer.from(
        '{"version":1,"totalRuns":97,"scoreSum":64200,"truncated_corrupt_tail: [1, 2, <<<BROKEN_JSON>>>\n',
        "utf-8"
      );
      await fs.writeFile(storeFilePath, corruptBytes);
      const beforeBytes = await fs.readFile(storeFilePath);
      assert.equal(Buffer.compare(beforeBytes, corruptBytes), 0);

      await withSilencedConsoleError(async (errorLogs) => {
        // 1. Odczyt GET /api/community oraz getCommunityStats -> bezpieczna degradacja bez nadpisania pliku
        const getReq = new NextRequest(
          "https://swiadek-dziejow.pl/wielki-trebusz/api/community?score=700"
        );
        const getRes = await GET(getReq);
        assert.equal(getRes.status, 200);
        assert.equal(getRes.headers.get("Cache-Control"), "no-store, max-age=0");
        const getBody = (await getRes.json()) as {
          ok: boolean;
          totalRuns: number;
          percentile: number | null;
        };
        assert.equal(getBody.ok, true);
        assert.equal(getBody.totalRuns, 0);
        assert.equal(typeof getBody.percentile, "number");

        const afterGetBytes = await fs.readFile(storeFilePath);
        assert.equal(
          Buffer.compare(afterGetBytes, beforeBytes),
          0,
          "Corrupt file on disk must remain byte-for-byte identical after GET"
        );
        assert.ok(
          errorLogs.length >= 1,
          "console.error must be logged for corrupt JSON"
        );

        // 2. Bezpośrednie wywołanie recordCommunityRun PO odczycie GET musi rzucić CommunityStoreUnavailableError
        //    (GET nie mógł zapisać `fresh` jako zapisywalnego stanu w cachedStore!)
        await assert.rejects(
          () => recordCommunityRun(makeValidSubmission({ runId: "run_corrupt_direct_01" })),
          (err: unknown) =>
            err instanceof CommunityStoreUnavailableError &&
            err.code === "CORRUPT_JSON"
        );

        // 3. Wywołanie POST /api/community musi zwrócić HTTP 503 z no-store
        const postRes = await POST(
          makePostRequest(makeValidSubmission({ runId: "run_corrupt_http_02" }))
        );
        assert.equal(postRes.status, 503);
        assert.equal(postRes.headers.get("Cache-Control"), "no-store, max-age=0");
        const postBody = (await postRes.json()) as { ok: boolean; error: string };
        assert.equal(postBody.ok, false);
        assert.ok(typeof postBody.error === "string" && postBody.error.length > 0);

        // 4. Weryfikacja bajt-po-bajcie: uszkodzony plik na dysku NIE został nadpisany!
        const afterPostBytes = await fs.readFile(storeFilePath);
        assert.equal(
          Buffer.compare(afterPostBytes, beforeBytes),
          0,
          "Corrupt file on disk must remain byte-for-byte identical after POST 503"
        );
      });
    });
  });

  it("never overwrites file failing schema validation: preserves original bytes and returns 503 on POST", async () => {
    await withIsolatedDataDir(async (_tempDir, storeFilePath) => {
      const invalidSchemaBytes = Buffer.from(
        JSON.stringify(
          {
            version: 99,
            preciousArchiveNote: "NIE_NADPISYWAC_ORYGINALU",
            buckets: [1, 2, 3],
          },
          null,
          2
        ) + "\n",
        "utf-8"
      );
      await fs.writeFile(storeFilePath, invalidSchemaBytes);

      await withSilencedConsoleError(async (errorLogs) => {
        const stats = await getCommunityStats(400);
        assert.equal(stats.snapshot.totalRuns, 0);

        const postRes = await POST(
          makePostRequest(makeValidSubmission({ runId: "run_schema_err_0001" }))
        );
        assert.equal(postRes.status, 503);
        assert.equal(postRes.headers.get("Cache-Control"), "no-store, max-age=0");

        const diskBytesAfter = await fs.readFile(storeFilePath);
        assert.equal(
          Buffer.compare(diskBytesAfter, invalidSchemaBytes),
          0,
          "Schema-invalid JSON file must remain byte-for-byte untouched"
        );
        assert.ok(errorLogs.length >= 1);
      });
    });
  });

  it("fails closed on I/O and permission errors (directory at target path EISDIR and chmod 0o000)", async () => {
    // Wariant A: ścieżka katalogu zamiast pliku (EISDIR — deterministyczny również na koncie root w kontenerach CI)
    await withIsolatedDataDir(async (_tempDir, storeFilePath) => {
      await fs.mkdir(storeFilePath, { recursive: true });
      const sentinelFile = path.join(storeFilePath, "keep-sentinel.txt");
      await fs.writeFile(sentinelFile, "chronione-dane", "utf-8");

      await withSilencedConsoleError(async (errorLogs) => {
        const degraded = await getCommunityStats(300);
        assert.equal(degraded.snapshot.totalRuns, 0);

        await assert.rejects(
          () => recordCommunityRun(makeValidSubmission({ runId: "run_eisdir_check_1" })),
          (err: unknown) =>
            err instanceof CommunityStoreUnavailableError &&
            err.errnoCode === "EISDIR"
        );

        const postRes = await POST(
          makePostRequest(makeValidSubmission({ runId: "run_eisdir_check_2" }))
        );
        assert.equal(postRes.status, 503);
        assert.equal(postRes.headers.get("Cache-Control"), "no-store, max-age=0");

        const stat = await fs.stat(storeFilePath);
        assert.ok(stat.isDirectory());
        assert.equal(await fs.readFile(sentinelFile, "utf-8"), "chronione-dane");
        assert.ok(errorLogs.length >= 1);
      });
    });

    // Wariant B: brak uprawnień odczytu pliku (chmod 0o000 -> EACCES dla użytkownika niebędącego rootem)
    if (typeof process.getuid === "function" && process.getuid() !== 0) {
      await withIsolatedDataDir(async (_tempDir, storeFilePath) => {
        await recordCommunityRun(
          makeValidSubmission({
            runId: "run_seed_before_chmod",
            score: 720,
            salvoScores: [180, 180, 180, 180],
          })
        );
        const originalBytes = await fs.readFile(storeFilePath);

        invalidateCommunityCacheForTests();
        await fs.chmod(storeFilePath, 0o000);

        await withSilencedConsoleError(async (errorLogs) => {
          const degraded = await getCommunityStats(720);
          assert.equal(degraded.snapshot.totalRuns, 0);

          const postRes = await POST(
            makePostRequest(makeValidSubmission({ runId: "run_after_chmod_000" }))
          );
          assert.equal(postRes.status, 503);
          assert.equal(postRes.headers.get("Cache-Control"), "no-store, max-age=0");
          assert.ok(errorLogs.length >= 1);
        });

        await fs.chmod(storeFilePath, 0o600);
        const restoredBytes = await fs.readFile(storeFilePath);
        assert.equal(
          Buffer.compare(restoredBytes, originalBytes),
          0,
          "Unreadable chmod 0o000 file must never be replaced or truncated"
        );
      });
    }
  });

  it("serializes >= 25 concurrent writes (Promise.all) with zero lost records, zero .tmp collisions, deduplication, and survives cache reset", async () => {
    await withIsolatedDataDir(async (tempDir, storeFilePath) => {
      const uniqueCount = 30;
      const submissions: CommunitySubmissionPayload[] = [];

      let expectedScoreSum = 0;
      let expectedMaxScore = 0;
      let expectedGdanisko = 0;
      let expectedBackfires = 0;

      for (let i = 0; i < uniqueCount; i++) {
        const s1 = 100 + (i % 4) * 30;
        const s2 = 120 + (i % 3) * 20;
        const s3 = 110 + (i % 5) * 20;
        const s4 = 90 + (i % 4) * 25;
        const score = s1 + s2 + s3 + s4;
        const gdanisko = i % 3 === 0;
        const campBackfire = i % 7 === 0;

        expectedScoreSum += score;
        expectedMaxScore = Math.max(expectedMaxScore, score);
        if (gdanisko) expectedGdanisko += 1;
        if (campBackfire) expectedBackfires += 1;

        submissions.push(
          makeValidSubmission({
            runId: `run_concurrent_item_${String(i).padStart(3, "0")}`,
            score,
            salvoScores: [s1, s2, s3, s4],
            gdanisko,
            campBackfire,
            maxDistM: 185 + i * 1.5,
          })
        );
      }

      // Dodaj 6 równoległych duplikatów istniejących runId (łącznie 36 równoczesnych zapisów w Promise.all)
      const duplicateCalls = submissions.slice(0, 6);
      const allConcurrentCalls = [...submissions, ...duplicateCalls];

      const results = await Promise.all(
        allConcurrentCalls.map((sub) => recordCommunityRun(sub))
      );

      assert.equal(results.length, 36);
      const deduplicatedCount = results.filter((r) => r.deduplicated).length;
      const freshWriteCount = results.filter((r) => !r.deduplicated).length;
      assert.equal(deduplicatedCount, 6);
      assert.equal(freshWriteCount, uniqueCount);

      // Brak pozostawionych plików tymczasowych .tmp w katalogu
      const dirEntries = await fs.readdir(tempDir);
      const leftoverTmp = dirEntries.filter((name) => name.endsWith(".tmp"));
      assert.deepEqual(leftoverTmp, []);

      // Sprawdzenie surowego pliku JSON na dysku
      const rawDiskJson = JSON.parse(await fs.readFile(storeFilePath, "utf-8")) as {
        totalRuns: number;
        scoreSum: number;
        maxScore: number;
        gdaniskoHits: number;
        campBackfires: number;
        buckets: number[];
        recentRunIds: string[];
      };
      assert.equal(rawDiskJson.totalRuns, uniqueCount);
      assert.equal(rawDiskJson.scoreSum, expectedScoreSum);
      assert.equal(rawDiskJson.maxScore, expectedMaxScore);
      assert.equal(rawDiskJson.gdaniskoHits, expectedGdanisko);
      assert.equal(rawDiskJson.campBackfires, expectedBackfires);
      assert.equal(
        rawDiskJson.buckets.reduce((acc, v) => acc + v, 0),
        uniqueCount
      );
      assert.equal(rawDiskJson.recentRunIds.length, uniqueCount);

      // Symulacja pełnego restartu procesu / wyczyszczenia singletonu modułu
      invalidateCommunityCacheForTests();
      (
        globalThis as unknown as { __trebuszCommunityStore?: unknown }
      ).__trebuszCommunityStore = undefined;

      const reloaded = await getCommunityStats(expectedMaxScore);
      assert.equal(reloaded.snapshot.totalRuns, uniqueCount);
      assert.equal(reloaded.snapshot.maxScore, expectedMaxScore);
      assert.equal(
        reloaded.snapshot.avgScore,
        Math.round(expectedScoreSum / uniqueCount)
      );
      assert.equal(reloaded.snapshot.gdaniskoHits, expectedGdanisko);
      assert.equal(reloaded.snapshot.campBackfires, expectedBackfires);
      assert.ok(
        typeof reloaded.percentile === "number" && reloaded.percentile >= 90
      );

      // Ponowienie starego runId po restarcie nadal jest poprawnie deduplikowane z dysku
      const retryAfterRestart = await recordCommunityRun(submissions[0]);
      assert.equal(retryAfterRestart.deduplicated, true);
      assert.equal(retryAfterRestart.snapshot.totalRuns, uniqueCount);
    });
  });
});
