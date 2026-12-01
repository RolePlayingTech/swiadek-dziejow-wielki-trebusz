import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_TREBUCHET_CONFIG,
  PROJECTILES,
  simulateTrebuchetShot,
  TREBUCHET_DIMENSIONS,
  type TrebuchetDimensions,
} from "@/engine/trebuchetPhysics";
import type {
  ProjectileTypeId,
  ShotSimulationResult,
  SiegeMission,
  TrebuchetConfig,
} from "@/types/trebuchet";

/** Otwarty poligon balistyczny (zamek poza zasięgiem, czysty pomiar lotu do poziomu gruntu y = 0) */
const OPEN_RANGE_MISSION: SiegeMission = {
  index: 0,
  id: "open-ballistic-range",
  titlePl: "Poligon Balistyczny",
  subtitlePl: "Pomiar swobodnego zasięgu RK4",
  historicalContextPl: "Test fizyki potrójnego wahadła Lagrange’a.",
  castleDistanceM: 1000,
  targetCenterYM: 9.0,
  targetRadiusM: 4.0,
  targetZone: "kurtyna",
  windSpeedMs: 0,
  recommendedProjectileId: "granit_100",
  hintPl: "",
};

function assertFiniteSimulation(
  res: ShotSimulationResult,
  label: string
): void {
  const scalarEntries: Array<[string, number]> = [
    ["releaseTimeS", res.releaseTimeS],
    ["impactTimeS", res.impactTimeS],
    ["releaseSpeedMs", res.releaseSpeedMs],
    ["releaseSpeedKmh", res.releaseSpeedKmh],
    ["releaseAngleDeg", res.releaseAngleDeg],
    ["kineticEnergyKj", res.kineticEnergyKj],
    ["impactKineticEnergyKj", res.impactKineticEnergyKj],
    ["potentialEnergyDropKj", res.potentialEnergyDropKj],
    ["energyEfficiencyPct", res.energyEfficiencyPct],
    ["maxHeightM", res.maxHeightM],
    ["impactDistanceM", res.impactDistanceM],
    ["impactHeightM", res.impactHeightM],
    ["impactSpeedMs", res.impactSpeedMs],
    ["bricksDislodged", res.bricksDislodged],
    ["salvoScore", res.salvoScore],
    ["distanceErrorM", res.distanceErrorM],
  ];

  for (const [key, value] of scalarEntries) {
    assert.ok(
      Number.isFinite(value),
      `${label}: scalar "${key}" must be finite, got ${String(value)}`
    );
  }

  assert.ok(res.frames.length >= 2, `${label}: expected >= 2 keyframes`);
  let prevT = -1;
  for (let i = 0; i < res.frames.length; i++) {
    const f = res.frames[i];
    const frameNums = [
      f.t,
      f.beamAngleRad,
      f.boxX,
      f.boxY,
      f.boxWorldAngleRad,
      f.tipX,
      f.tipY,
      f.projX,
      f.projY,
      f.projVx,
      f.projVy,
    ];
    for (const v of frameNums) {
      assert.ok(
        Number.isFinite(v),
        `${label}: frame[${i}] contains non-finite value ${String(v)}`
      );
    }
    assert.ok(f.t >= prevT, `${label}: frame timestamps must be non-decreasing`);
    assert.ok(f.projY >= 0, `${label}: frame[${i}].projY must be >= 0`);
    prevT = f.t;
  }
}

describe("trebuchetPhysics RK4 3-DOF Euler-Lagrange engine", () => {
  it("is 100% deterministic: identical inputs produce bit-identical trajectory, release velocity, and range", () => {
    const cfg: TrebuchetConfig = {
      ...DEFAULT_TREBUCHET_CONFIG,
      counterweightMassKg: 9500,
      prongAngleDeg: 38,
      slingLengthM: 11.4,
      hingedCounterweight: true,
      projectileId: "granit_100",
      windSpeedMs: -2.5,
    };

    const runA = simulateTrebuchetShot(cfg, OPEN_RANGE_MISSION);
    const runB = simulateTrebuchetShot({ ...cfg }, { ...OPEN_RANGE_MISSION });
    assertFiniteSimulation(runA, "determinism-open-range");

    assert.equal(runA.releaseSpeedMs, runB.releaseSpeedMs);
    assert.equal(runA.releaseAngleDeg, runB.releaseAngleDeg);
    assert.equal(runA.impactDistanceM, runB.impactDistanceM);
    assert.equal(runA.impactTimeS, runB.impactTimeS);
    assert.deepEqual(runA, runB);

    // Również deterministyczna detekcja kolizji z bryłami zamku i Gdaniskiem
    const castleMission: SiegeMission = {
      ...OPEN_RANGE_MISSION,
      castleDistanceM: 215,
      targetZone: "gdanisko_wykusz",
      targetCenterYM: 8.5,
    };
    const siegeA = simulateTrebuchetShot(cfg, castleMission);
    const siegeB = simulateTrebuchetShot(cfg, castleMission);
    assert.deepEqual(siegeA, siegeB);
  });

  it("fires backward into own camp (distanceM < 0 and camp_backfire outcome) at small prong angle δ = 2°", () => {
    const res = simulateTrebuchetShot(
      {
        ...DEFAULT_TREBUCHET_CONFIG,
        prongAngleDeg: 2,
      },
      OPEN_RANGE_MISSION
    );

    assertFiniteSimulation(res, "backfire-delta-2deg");
    assert.ok(
      res.impactDistanceM < -20,
      `Expected backward camp impact (< -20 m) for δ = 2°, got ${res.impactDistanceM} m`
    );
    assert.equal(res.outcome, "camp_backfire");
    assert.ok(
      res.releaseAngleDeg > 90,
      `Expected backward release angle (> 90°) for δ = 2°, got ${res.releaseAngleDeg}°`
    );
    assert.equal(res.salvoScore, 0);
  });

  it("achieves optimal ballistic range around δ = 40°–45°, clearly outperforming δ = 15° and δ = 75°", () => {
    const shot15 = simulateTrebuchetShot(
      { ...DEFAULT_TREBUCHET_CONFIG, prongAngleDeg: 15 },
      OPEN_RANGE_MISSION
    );
    const shot40 = simulateTrebuchetShot(
      { ...DEFAULT_TREBUCHET_CONFIG, prongAngleDeg: 40 },
      OPEN_RANGE_MISSION
    );
    const shot42 = simulateTrebuchetShot(
      { ...DEFAULT_TREBUCHET_CONFIG, prongAngleDeg: 42 },
      OPEN_RANGE_MISSION
    );
    const shot45 = simulateTrebuchetShot(
      { ...DEFAULT_TREBUCHET_CONFIG, prongAngleDeg: 45 },
      OPEN_RANGE_MISSION
    );
    const shot75 = simulateTrebuchetShot(
      { ...DEFAULT_TREBUCHET_CONFIG, prongAngleDeg: 75 },
      OPEN_RANGE_MISSION
    );

    assertFiniteSimulation(shot15, "delta-15");
    assertFiniteSimulation(shot40, "delta-40");
    assertFiniteSimulation(shot42, "delta-42");
    assertFiniteSimulation(shot45, "delta-45");
    assertFiniteSimulation(shot75, "delta-75");

    const bestWindowRange = Math.max(
      shot40.impactDistanceM,
      shot42.impactDistanceM,
      shot45.impactDistanceM
    );
    assert.ok(
      bestWindowRange > 235,
      `Expected optimal range > 235 m in 40°–45°, got ${bestWindowRange} m`
    );
    assert.ok(
      shot40.impactDistanceM > shot15.impactDistanceM + 150,
      `δ=40° (${shot40.impactDistanceM} m) must clearly beat δ=15° (${shot15.impactDistanceM} m)`
    );
    assert.ok(
      shot45.impactDistanceM > shot15.impactDistanceM + 150,
      `δ=45° (${shot45.impactDistanceM} m) must clearly beat δ=15° (${shot15.impactDistanceM} m)`
    );
    assert.ok(
      shot42.impactDistanceM > shot75.impactDistanceM + 180,
      `δ=42° (${shot42.impactDistanceM} m) must clearly beat δ=75° (${shot75.impactDistanceM} m)`
    );
    assert.equal(shot75.outcome, "ground_slam");

    // Weryfikacja pełnego skanu 0°..80° — globalne maksimum zasięgu leży w oknie 40°–45°
    let peakDeg = 0;
    let peakDist = -Infinity;
    for (let deg = 0; deg <= 80; deg += 1) {
      const r = simulateTrebuchetShot(
        { ...DEFAULT_TREBUCHET_CONFIG, prongAngleDeg: deg },
        OPEN_RANGE_MISSION
      );
      if (r.impactDistanceM > peakDist) {
        peakDist = r.impactDistanceM;
        peakDeg = deg;
      }
    }
    assert.ok(
      peakDeg >= 40 && peakDeg <= 45,
      `Expected global peak range angle in 40°..45°, found ${peakDeg}° (${peakDist} m)`
    );
  });

  it("reduces range by ~25–35% (~30.6% per Siano 2001) when counterweight is locked rigid (hingedCounterweight = false vs true)", () => {
    for (const prongAngleDeg of [34, 40]) {
      const hingedShot = simulateTrebuchetShot(
        {
          ...DEFAULT_TREBUCHET_CONFIG,
          prongAngleDeg,
          hingedCounterweight: true,
        },
        OPEN_RANGE_MISSION
      );
      const lockedShot = simulateTrebuchetShot(
        {
          ...DEFAULT_TREBUCHET_CONFIG,
          prongAngleDeg,
          hingedCounterweight: false,
        },
        OPEN_RANGE_MISSION
      );

      assertFiniteSimulation(hingedShot, `hinged-true-${prongAngleDeg}`);
      assertFiniteSimulation(lockedShot, `hinged-false-${prongAngleDeg}`);

      const dropFraction =
        (hingedShot.impactDistanceM - lockedShot.impactDistanceM) /
        hingedShot.impactDistanceM;

      assert.ok(
        dropFraction >= 0.25 && dropFraction <= 0.35,
        `Expected ~25–35% range drop when locking counterweight at δ=${prongAngleDeg}°, got ${(
          dropFraction * 100
        ).toFixed(2)}% (${hingedShot.impactDistanceM} m -> ${lockedShot.impactDistanceM} m)`
      );
      assert.ok(
        hingedShot.energyEfficiencyPct > lockedShot.energyEfficiencyPct,
        "Hinged counterweight must achieve higher energy transfer efficiency η than rigid box"
      );
    }
  });

  it("is strictly monotonic with respect to counterweight mass and projectile mass", () => {
    // 1. Monotoniczność względem masy skrzyni przeciwwagi (3 t -> 16 t)
    const massesKg = [3000, 5000, 7500, 10000, 13000, 16000];
    let prevDist = -Infinity;
    let prevSpeed = -Infinity;

    for (const counterweightMassKg of massesKg) {
      const res = simulateTrebuchetShot(
        {
          ...DEFAULT_TREBUCHET_CONFIG,
          prongAngleDeg: 40,
          counterweightMassKg,
        },
        OPEN_RANGE_MISSION
      );
      assertFiniteSimulation(res, `mass-${counterweightMassKg}`);
      assert.ok(
        res.releaseSpeedMs > prevSpeed,
        `Release speed must increase with counterweight mass (${counterweightMassKg} kg: ${res.releaseSpeedMs} <= ${prevSpeed})`
      );
      assert.ok(
        res.impactDistanceM > prevDist,
        `Range must increase with counterweight mass (${counterweightMassKg} kg: ${res.impactDistanceM} <= ${prevDist})`
      );
      prevSpeed = res.releaseSpeedMs;
      prevDist = res.impactDistanceM;
    }

    // 2. Monotoniczność prędkości wylotowej względem masy wszystkich pocisków (65 < 85 < 100 < 145 kg)
    const allProjectilesByMass: ProjectileTypeId[] = [
      "granit_65",
      "smola_85",
      "granit_100",
      "glaz_145",
    ];
    let prevProjSpeed = Infinity;
    for (const projectileId of allProjectilesByMass) {
      const res = simulateTrebuchetShot(
        {
          ...DEFAULT_TREBUCHET_CONFIG,
          prongAngleDeg: 40,
          projectileId,
        },
        OPEN_RANGE_MISSION
      );
      assertFiniteSimulation(res, `proj-speed-${projectileId}`);
      assert.ok(
        res.releaseSpeedMs < prevProjSpeed,
        `Heavier projectile ${projectileId} (${PROJECTILES[projectileId].massKg} kg) must have lower release speed (${res.releaseSpeedMs} >= ${prevProjSpeed})`
      );
      prevProjSpeed = res.releaseSpeedMs;
    }

    // 3. Monotoniczność zasięgu pocisków kamiennych (65 kg > 100 kg > 145 kg)
    const stoneProjectilesByMass: ProjectileTypeId[] = [
      "granit_65",
      "granit_100",
      "glaz_145",
    ];
    let prevStoneRange = Infinity;
    for (const projectileId of stoneProjectilesByMass) {
      const res = simulateTrebuchetShot(
        {
          ...DEFAULT_TREBUCHET_CONFIG,
          prongAngleDeg: 40,
          projectileId,
        },
        OPEN_RANGE_MISSION
      );
      assert.ok(
        res.impactDistanceM < prevStoneRange,
        `Heavier stone ${projectileId} must fly shorter distance (${res.impactDistanceM} >= ${prevStoneRange})`
      );
      prevStoneRange = res.impactDistanceM;
    }
  });

  it("handles extreme boundary cases (δ = 0°, δ = 80°, extreme arm & sling proportions, beam overload, non-finite inputs) without NaN/Infinity", () => {
    const shotZero = simulateTrebuchetShot(
      { ...DEFAULT_TREBUCHET_CONFIG, prongAngleDeg: 0 },
      OPEN_RANGE_MISSION
    );
    assertFiniteSimulation(shotZero, "boundary-delta-0");
    assert.equal(shotZero.outcome, "camp_backfire");
    assert.ok(shotZero.impactDistanceM < 0);

    const shotEighty = simulateTrebuchetShot(
      { ...DEFAULT_TREBUCHET_CONFIG, prongAngleDeg: 80 },
      OPEN_RANGE_MISSION
    );
    assertFiniteSimulation(shotEighty, "boundary-delta-80");
    assert.equal(shotEighty.outcome, "ground_slam");

    // Skrajne proporcje ramion belki (od 2.5:1 do 8.0:1) oraz długości procy
    const armVariants: Array<{
      name: string;
      dims: Partial<TrebuchetDimensions>;
      slingLengthM: number;
      hinged: boolean;
    }> = [
      {
        name: "krótkie przełożenie 2.5:1 i krótka proca",
        dims: { longArmM: 8.5, shortArmM: 3.4, axleHeightM: 9.5, hangerLengthM: 2.0 },
        slingLengthM: 8.0,
        hinged: true,
      },
      {
        name: "klasyczne Bellifortis/Siano 5.0:1",
        dims: { ...TREBUCHET_DIMENSIONS },
        slingLengthM: 11.2,
        hinged: true,
      },
      {
        name: "smukłe przełożenie 8.0:1 i długa proca",
        dims: { longArmM: 17.6, shortArmM: 2.2, axleHeightM: 15.0, hangerLengthM: 3.2 },
        slingLengthM: 14.5,
        hinged: true,
      },
      {
        name: "sztywna skrzynia przy skrajnym przełożeniu 7.5:1",
        dims: { longArmM: 16.5, shortArmM: 2.2, beamMassKg: 2400 },
        slingLengthM: 14.0,
        hinged: false,
      },
    ];

    for (const variant of armVariants) {
      const res = simulateTrebuchetShot(
        {
          ...DEFAULT_TREBUCHET_CONFIG,
          prongAngleDeg: 38,
          slingLengthM: variant.slingLengthM,
          hingedCounterweight: variant.hinged,
        },
        OPEN_RANGE_MISSION,
        variant.dims
      );
      assertFiniteSimulation(res, variant.name);
    }

    // Przeciążenie belki (beam_overload) + skrajne wiatry + wartości spoza zakresu / NaN
    const overloadRes = simulateTrebuchetShot(
      {
        counterweightMassKg: 16000,
        prongAngleDeg: 36,
        slingLengthM: 11.2,
        hingedCounterweight: false,
        projectileId: "granit_65",
        windSpeedMs: 15,
      },
      OPEN_RANGE_MISSION
    );
    assertFiniteSimulation(overloadRes, "beam-overload");
    assert.equal(overloadRes.outcome, "beam_overload");

    const malformedRes = simulateTrebuchetShot(
      {
        counterweightMassKg: Number.NaN,
        prongAngleDeg: Number.POSITIVE_INFINITY,
        slingLengthM: -999,
        hingedCounterweight: true,
        projectileId: "smola_85",
        windSpeedMs: Number.NEGATIVE_INFINITY,
      },
      OPEN_RANGE_MISSION,
      {
        longArmM: Number.NaN,
        shortArmM: -5,
      }
    );
    assertFiniteSimulation(malformedRes, "defensive-clamping");
  });
});
