import { describe, expect, it } from "vitest";
import {
  buildIslandMessage,
  fitIslandCanvas,
  getTimeOfDay,
  pickIslandReadings,
  resolveGarbageNotice,
  resolveIslandLive,
  resolveIslandNotice,
  resolveShioMood,
  windmillStep,
  type IslandLive,
  type IslandSensor,
} from "@/lib/island-status";
import type { GarbageDay, GarbageSchedule } from "@/lib/garbage";
import type { EnergyBreakdown, OutdoorLocationWeather } from "@/lib/types";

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

const NOW = new Date(2026, 11, 29, 12, 0);
const QUIET: IslandLive = {
  watts: null,
  weather: "clear",
  windy: false,
  aircon: null,
  garbageDay: null,
  dryer: null,
  pc: null,
};

function garbageDay(date: string, days_until: number, name?: string): GarbageDay {
  const categories = name ? [{ id: name, name, color: "#000", note: "" }] : [];
  return { date, weekday: "", days_until, categories, notes: [] };
}

const schedule: GarbageSchedule = {
  configured: true,
  area: "",
  collection_time: "08:30",
  today: garbageDay("2026-12-29", 0, "普通ごみ"),
  tomorrow: garbageDay("2026-12-30", 1, "リサイクルごみ"),
  upcoming: [],
};

describe("resolveGarbageNotice", () => {
  const at = (day: number, hour: number, minute = 0) =>
    resolveGarbageNotice(schedule, new Date(2026, 11, day, hour, minute))?.date ?? null;

  it("前日の18時から収集時刻までだけ知らせる", () => {
    expect(at(29, 8, 29)).toBe("2026-12-29");
    expect(at(29, 8, 30)).toBeNull();
    expect(at(29, 17, 59)).toBeNull();
    expect(at(29, 18)).toBe("2026-12-30");
  });

  it("日をまたいで古くなった予定でも、日付で照らす", () => {
    expect(at(30, 7)).toBe("2026-12-30");
    expect(at(30, 20)).toBeNull();
  });

  it("未設定なら知らせない", () => {
    expect(resolveGarbageNotice(null, NOW)).toBeNull();
    expect(resolveGarbageNotice({ ...schedule, configured: false }, new Date(2026, 11, 29, 7))).toBeNull();
  });
});

describe("resolveIslandLive", () => {
  const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
  const energy = (...rows: [number | null, string | null][]) =>
    ({
      sources: rows.map(([power_w, power_updated_at]) => ({ power_w, power_updated_at })),
    }) as unknown as EnergyBreakdown;
  const weather = (icon: string, wind_speed: number | null, minutes = 10) =>
    ({ weather_icon: icon, wind_speed, observed_at: ago(minutes) }) as OutdoorLocationWeather;
  const live = (over: Partial<Parameters<typeof resolveIslandLive>[0]>) =>
    resolveIslandLive(
      { energy: null, weather: null, aircon: null, garbage: null, appliances: {}, ...over },
      NOW
    );

  it("応答の止まったプラグの値は足さず、1台も新しくなければ不明にする", () => {
    expect(live({ energy: energy([80, ago(3)], [400, ago(60)], [null, null]) }).watts).toBe(80);
    expect(live({ energy: energy([400, ago(60)]) }).watts).toBeNull();
    expect(live({}).watts).toBeNull();
  });

  it("天気と風。古い天気は使わない", () => {
    expect(live({ weather: weather("storm", 9) })).toMatchObject({ weather: "rain", windy: true });
    expect(live({ weather: weather("snow", null) })).toMatchObject({ weather: "snow", windy: false });
    expect(live({ weather: weather("fog", 1) }).weather).toBe("cloudy");
    expect(live({ weather: weather("cloud-sun", 1) }).weather).toBe("clear");
    expect(live({ weather: weather("rain", 9, 200) })).toMatchObject({ weather: "clear", windy: false });
  });

  it("物干し・ノートPCは、割り当てたプラグがしきい値以上で値が新しいときだけ動く", () => {
    const appliances = {
      dryer: { source: "tapo:dryer", threshold_w: 100 },
      pc: { source: "tapo:desk", threshold_w: 30 },
    };
    const plugs = (rows: [string, number | null, number][]) =>
      ({
        sources: rows.map(([source, power_w, minutes]) => ({
          source,
          power_w,
          power_updated_at: ago(minutes),
        })),
      }) as unknown as EnergyBreakdown;
    const run = (rows: [string, number | null, number][]) =>
      live({ appliances, energy: plugs(rows) });
    expect(run([["tapo:dryer", 100, 3], ["tapo:desk", 29, 3]])).toMatchObject({
      dryer: true,
      pc: false,
    });
    expect(run([["tapo:dryer", 500, 60], ["tapo:desk", null, 3]])).toMatchObject({
      dryer: false,
      pc: false,
    });
    // 割り当てがあれば、値が無くても置物は出す。割り当てが無ければ置かない
    expect(live({ appliances })).toMatchObject({ dryer: false, pc: false });
    expect(live({})).toMatchObject({ dryer: null, pc: null });
  });

  it("エアコンは動いていて、暖房か冷房と分かるときだけ", () => {
    const aircon = (power: string, mode: string, minutes = 5) =>
      live({ aircon: { power, mode, datetime: ago(minutes) } }).aircon;
    expect(aircon("ON", "HEATING")).toBe("heat");
    expect(aircon("ON", "COOLING")).toBe("cool");
    expect(aircon("OFF", "HEATING")).toBeNull();
    expect(aircon("ON", "AUTO")).toBeNull();
    expect(aircon("ON", "HEATING", 600)).toBeNull();
  });
});

describe("windmillStep", () => {
  it("多いほど速く、不明なら止まる。逆回りに見える45度には届かない", () => {
    const steps = [null, 50, 300, 900, 9000].map(windmillStep);
    expect(steps[0]).toBe(0);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(Math.max(...steps)).toBeLessThan(45);
  });
});

describe("resolveIslandNotice", () => {
  it("換気をゴミの日より優先する", () => {
    const trash = { ...QUIET, garbageDay: schedule.tomorrow };
    expect(resolveIslandNotice("stuffy", trash)).toBe("air");
    expect(resolveIslandNotice("calm", trash)).toBe("trash");
    expect(resolveIslandNotice("calm", QUIET)).toBeNull();
  });
});

describe("buildIslandMessage", () => {
  const calm = pickIslandReadings([sensor(1, { temperature: 22, co2: 600 })]);
  const say = (mood: Parameters<typeof buildIslandMessage>[0], over: Partial<IslandLive> = {}) =>
    buildIslandMessage(mood, calm, { ...QUIET, ...over }, NOW);

  it("灯台の合図と部屋の注意を、島の様子より先に出す", () => {
    expect(say("stuffy", { garbageDay: schedule.tomorrow })).toContain("換気");
    expect(say("hot", { garbageDay: schedule.tomorrow })).toBe("明日はリサイクルごみの日だよ。");
    expect(say("calm", { garbageDay: schedule.today })).toBe("今日は普通ごみの日だよ。");
    expect(say("hot", { weather: "rain" })).toBe("お部屋が暑いね。");
    const elevated = pickIslandReadings([sensor(1, { temperature: 22, co2: 1200 })]);
    expect(buildIslandMessage("calm", elevated, QUIET, NOW)).toContain("こもって");
  });

  it("島で動いているものを話し、何も無ければのんびりする", () => {
    expect(say("calm", { weather: "rain" })).toContain("雨");
    expect(say("sleepy", { aircon: "heat" })).toContain("たき火");
    expect(say("sleepy")).toBe("うとうと……。");
    expect(say("calm")).not.toBe("");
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
