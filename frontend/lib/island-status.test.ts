import { describe, expect, it } from "vitest";
import {
  buildIslandMessage,
  fitIslandCanvas,
  getTimeOfDay,
  pickIslandReadings,
  resolveShioMood,
  type IslandSensor,
} from "@/lib/island-status";

function sensor(
  id: number,
  values: { temperature?: number; humidity?: number; co2?: number },
  stale = false
): IslandSensor {
  return { id, name: `部屋${id}`, latest: { device_id: id, ...values }, stale };
}

describe("pickIslandReadings", () => {
  it("止まっているセンサーを飛ばし、受信中の先頭を使う", () => {
    const readings = pickIslandReadings([
      sensor(1, { temperature: 30 }, true),
      sensor(2, { temperature: 22, co2: 600 }),
    ]);
    expect(readings?.main.id).toBe(2);
    expect(readings?.co2?.id).toBe(2);
  });

  it("CO₂を測れなければ、受信中の別のセンサーから出す", () => {
    const readings = pickIslandReadings([
      sensor(1, { temperature: 22 }),
      sensor(2, { co2: 2000 }, true),
      sensor(3, { temperature: 21, co2: 700 }),
    ]);
    expect(readings?.main.id).toBe(1);
    expect(readings?.co2?.id).toBe(3);
  });

  it("CO₂センサーが無ければ null、室温が1つも無ければ全体が null", () => {
    expect(pickIslandReadings([sensor(1, { temperature: 22 })])?.co2).toBeNull();
    expect(pickIslandReadings([sensor(1, { co2: 700 })])).toBeNull();
    expect(pickIslandReadings([])).toBeNull();
  });

  it("全部止まっていれば最後の値を出すが、シオは待っている様子にする", () => {
    const readings = pickIslandReadings([sensor(1, { temperature: 35, co2: 3000 }, true)]);
    expect(readings?.main.id).toBe(1);
    expect(resolveShioMood(readings, "day")).toBe("waiting");
  });
});

describe("getTimeOfDay", () => {
  it.each([
    [4, "night"],
    [5, "day"],
    [15, "day"],
    [16, "evening"],
    [18, "evening"],
    [19, "night"],
    [0, "night"],
  ])("%i時は %s", (hour, expected) => {
    expect(getTimeOfDay(new Date(2026, 0, 1, hour))).toBe(expected);
  });
});

describe("resolveShioMood", () => {
  const mood = (values: Parameters<typeof sensor>[1], time: "day" | "night" = "day") =>
    resolveShioMood(pickIslandReadings([sensor(1, values)]), time);

  it("換気・暑さ・寒さ・夜の順に決める", () => {
    expect(mood({ temperature: 30, co2: 1500 })).toBe("stuffy");
    expect(mood({ temperature: 28, co2: 1499 })).toBe("hot");
    expect(mood({ temperature: 17.9 }, "night")).toBe("cold");
    expect(mood({ temperature: 18 }, "night")).toBe("sleepy");
    expect(mood({ temperature: 27.9 })).toBe("calm");
    expect(resolveShioMood(null, "day")).toBe("waiting");
  });
});

describe("buildIslandMessage", () => {
  const calm = pickIslandReadings([sensor(1, { temperature: 22, co2: 600 })]);

  it("部屋の注意を、その日に増えたものより先に出す", () => {
    expect(buildIslandMessage("hot", calm, 30)).toBe("お部屋が暑いね。");
    const elevated = pickIslandReadings([sensor(1, { temperature: 22, co2: 1200 })]);
    expect(buildIslandMessage("calm", elevated, 30)).toContain("こもって");
    expect(buildIslandMessage("calm", calm, 30)).toBe("丘の上に家ができた。");
    expect(buildIslandMessage("sleepy", calm, 31)).toBe("うとうと……。");
    expect(buildIslandMessage("calm", calm, 31)).not.toBe("");
  });
});

describe("fitIslandCanvas", () => {
  it.each([
    [393, 3],
    [360, 2.625],
    [320, 2],
    [916, 1],
    [100, 1],
  ])("幅%i・画素比%fでも1マスが端末画素の整数倍になり、幅を埋める", (width, ratio) => {
    const { columns, cssWidth, cssHeight } = fitIslandCanvas(width, ratio);
    const cell = (cssHeight * ratio) / 126;
    expect(cell).toBeCloseTo(Math.round(cell));
    expect((cssWidth * ratio) / columns).toBeCloseTo(cell);
    expect(cssWidth).toBeGreaterThanOrEqual(width - 0.001);
    expect(cssHeight).toBeLessThanOrEqual(380);
  });
});
