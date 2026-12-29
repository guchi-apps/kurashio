import { getCo2Level } from "@/lib/device-metrics";
import { formatGarbageCategories, type GarbageDay, type GarbageSchedule } from "@/lib/garbage";
import { parseDataTimestamp } from "@/lib/offline-cache";
import type { ShioMood, TimeOfDay } from "@/lib/pixel-island";
import type { IslandAircon, IslandNotice, IslandWeather } from "@/lib/pixel-island-scenery";
import { ROOM_APPLIANCE_FRESHNESS_MS } from "@/lib/room-layout";
import {
  isAirconPowerOff,
  type AirconData,
  type EnergyBreakdown,
  type IslandApplianceKind,
  type IslandAppliances,
  type IslandApplianceSetting,
  type LatestData,
  type OutdoorLocationWeather,
} from "@/lib/types";

/** 島の下に出す数値の候補（ホームの表示順・引き継ぎ元は除いたもの） */
export interface IslandSensor {
  id: number;
  name: string;
  latest: LatestData | null | undefined;
  /** 受信が止まっている。値は最後に届いたもの */
  stale: boolean;
}

export interface IslandReadings {
  /** 室温・湿度を出すセンサー */
  main: IslandSensor;
  /** CO₂を出すセンサー。`main` が測れないときは別のセンサーになる */
  co2: IslandSensor | null;
}

/**
 * どのセンサーの値を島に出すか。
 *
 * **ID 1 に固定しない。** 止めて隠したセンサーは値を取っていないため、島が「データなし」のままになる。
 * 受信中で室温を持つ最初のセンサーを使い、1台も無ければ止まっているものの最後の値へ倒す。
 */
export function pickIslandReadings(sensors: readonly IslandSensor[]): IslandReadings | null {
  const withTemperature = sensors.filter((sensor) => sensor.latest?.temperature != null);
  const main = withTemperature.find((sensor) => !sensor.stale) ?? withTemperature[0];
  if (!main) return null;
  if (main.latest?.co2 != null) return { main, co2: main };
  const co2 = sensors.find((sensor) => !sensor.stale && sensor.latest?.co2 != null) ?? null;
  return { main, co2 };
}

/** 朝・昼は5〜16時、夕方は16〜19時、それ以外は夜。季節の日の出・日の入りには合わせない */
export function getTimeOfDay(now: Date): TimeOfDay {
  const hour = now.getHours();
  if (hour >= 5 && hour < 16) return "day";
  if (hour >= 16 && hour < 19) return "evening";
  return "night";
}

export const SHIO_HOT_CELSIUS = 28;
export const SHIO_COLD_CELSIUS = 18;

/** 換気 → 暑さ・寒さの順で優先する。止まったセンサーの古い値では暑がらせない */
export function resolveShioMood(readings: IslandReadings | null, time: TimeOfDay): ShioMood {
  if (!readings || readings.main.stale) return "waiting";
  const temperature = readings.main.latest?.temperature;
  const co2 = readings.co2?.latest?.co2;
  if (co2 != null && getCo2Level(co2).level === "high") return "stuffy";
  if (temperature != null && temperature >= SHIO_HOT_CELSIUS) return "hot";
  if (temperature != null && temperature < SHIO_COLD_CELSIUS) return "cold";
  return time === "night" ? "sleepy" : "calm";
}

/** 島を動かす、いまの部屋と屋外のデータ。分からないものは null（動かさない・既定の絵にする） */
export interface IslandSource {
  energy: EnergyBreakdown | null;
  weather: OutdoorLocationWeather | null;
  aircon: AirconData | null;
  garbage: GarbageSchedule | null;
  /** 物干し・ノートPCに割り当てたプラグ */
  appliances: IslandAppliances;
}

export interface IslandLive {
  /** プラグの消費電力の合計（W）。新しい値が1つも無ければ null */
  watts: number | null;
  weather: IslandWeather;
  windy: boolean;
  aircon: IslandAircon | null;
  /** ゴミの日の前夜〜収集時刻のあいだだけ、その日の予定 */
  garbageDay: GarbageDay | null;
  /** 物干し（乾燥機）。割り当てが無ければ null（置かない） */
  dryer: boolean | null;
  /** 机とノートPC。割り当てが無ければ null（置かない） */
  pc: boolean | null;
}

export const DEFAULT_ISLAND_THRESHOLDS_W: Record<IslandApplianceKind, number> = {
  dryer: 100,
  pc: 30,
};

/** この風速（m/s）から雲を速く、雨を斜めにする */
export const ISLAND_WINDY_MPS = 7;
/** 前日のこの時刻から、翌日の収集を知らせる */
const GARBAGE_EVE_HOUR = 18;
const AIRCON_FRESHNESS_MS = 90 * 60 * 1000;
const WEATHER_FRESHNESS_MS = 2 * 60 * 60 * 1000;

function isFresh(value: string | null | undefined, now: Date, limitMs: number): boolean {
  const at = parseDataTimestamp(value ?? undefined);
  return at != null && now.getTime() - at <= limitMs;
}

/** プラグが応答しなくなると最後のWが残り続けるので、新しい値だけを足す */
function sumFreshWatts(energy: EnergyBreakdown | null, now: Date): number | null {
  const fresh = (energy?.sources ?? []).filter(
    (row) => row.power_w != null && isFresh(row.power_updated_at, now, ROOM_APPLIANCE_FRESHNESS_MS)
  );
  return fresh.length ? fresh.reduce((sum, row) => sum + (row.power_w ?? 0), 0) : null;
}

/** 割り当てたプラグが動いているか。値が古い・無いときは止まっているとみなす */
function resolveAppliance(
  setting: IslandApplianceSetting | undefined,
  energy: EnergyBreakdown | null,
  now: Date
): boolean | null {
  if (!setting) return null;
  const row = energy?.sources.find((source) => source.source === setting.source);
  if (row?.power_w == null) return false;
  if (!isFresh(row.power_updated_at, now, ROOM_APPLIANCE_FRESHNESS_MS)) return false;
  return row.power_w >= setting.threshold_w;
}

function resolveWeather(icon: string | null | undefined): IslandWeather {
  if (icon === "rain" || icon === "storm") return "rain";
  if (icon === "snow") return "snow";
  return icon === "cloud" || icon === "fog" ? "cloudy" : "clear";
}

/** 除湿・送風・自動は、暖めているか冷やしているかが分からないので絵にしない */
function resolveAircon(data: AirconData | null, now: Date): IslandAircon | null {
  if (!data?.power || isAirconPowerOff(data.power)) return null;
  if (!isFresh(data.datetime, now, AIRCON_FRESHNESS_MS)) return null;
  const mode = data.mode?.toUpperCase();
  if (mode === "HEATING") return "heat";
  return mode === "COOLING" || mode === "DRY_COOL" ? "cool" : null;
}

function toDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * いま知らせるゴミの日。応答の「今日・明日」ではなく日付で照らすので、日をまたいだ画面や
 * 前回のデータでも間違えない。
 */
export function resolveGarbageNotice(
  schedule: GarbageSchedule | null,
  now: Date
): GarbageDay | null {
  if (!schedule?.configured) return null;
  const find = (date: Date) =>
    [schedule.today, schedule.tomorrow, ...schedule.upcoming].find(
      (day) => day.date === toDateKey(date) && day.categories.length > 0
    ) ?? null;
  const [hour, minute] = (schedule.collection_time ?? "08:30").split(":").map(Number);
  if (now.getHours() * 60 + now.getMinutes() < hour * 60 + minute) return find(now);
  if (now.getHours() < GARBAGE_EVE_HOUR) return null;
  return find(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
}

export function resolveIslandLive(source: IslandSource, now: Date): IslandLive {
  const weather = isFresh(source.weather?.observed_at, now, WEATHER_FRESHNESS_MS)
    ? source.weather
    : null;
  return {
    watts: sumFreshWatts(source.energy, now),
    weather: resolveWeather(weather?.weather_icon),
    windy: (weather?.wind_speed ?? 0) >= ISLAND_WINDY_MPS,
    aircon: resolveAircon(source.aircon, now),
    garbageDay: resolveGarbageNotice(source.garbage, now),
    dryer: resolveAppliance(source.appliances.dryer, source.energy, now),
    pc: resolveAppliance(source.appliances.pc, source.energy, now),
  };
}

/** 風車が1コマで回る角度（度）。4枚羽根なので、45度以上にすると逆に回って見える */
export function windmillStep(watts: number | null): number {
  if (watts == null || watts < 1) return 0;
  if (watts < 100) return 7;
  if (watts < 500) return 16;
  return watts < 1500 ? 28 : 41;
}

/** 灯台の合図。換気はいますぐの用事なので、ゴミの日より優先する */
export function resolveIslandNotice(mood: ShioMood, live: IslandLive): IslandNotice | null {
  if (mood === "stuffy") return "air";
  return live.garbageDay ? "trash" : null;
}

const CALM_MESSAGES = [
  "滝のそばでひと休み。",
  "きょうもいい風。",
  "草の上でのんびり。",
  "海をながめているよ。",
  "波の音がきこえるね。",
];

/** 島の帯に出すひとこと。灯台の合図・部屋の注意を先に、次に島で動いているもの */
export function buildIslandMessage(
  mood: ShioMood,
  readings: IslandReadings | null,
  live: IslandLive,
  now: Date
): string {
  if (mood === "stuffy") return "空気がこもっているよ。換気しよう。";
  if (live.garbageDay) {
    const when = live.garbageDay.date === toDateKey(now) ? "今日" : "明日";
    return `${when}は${formatGarbageCategories(live.garbageDay)}の日だよ。`;
  }
  if (mood === "waiting") return "お部屋のデータを待っているよ。";
  if (mood === "hot") return "お部屋が暑いね。";
  if (mood === "cold") return "お部屋が寒いね。";
  const co2 = readings?.co2?.latest?.co2;
  if (co2 != null && getCo2Level(co2).level === "elevated") return "空気が少しこもってきたかも。";
  if (live.weather === "snow") return "雪だ！ 島がまっ白だよ。";
  if (live.weather === "rain") return "外は雨だね。";
  if (live.watts != null && live.watts >= 1500) return "風車がすごいいきおい！";
  if (live.aircon === "heat") return "たき火、あったかいね。";
  if (live.aircon === "cool") return "すずしい風がきたよ。";
  if (mood === "sleepy") return "うとうと……。";
  return CALM_MESSAGES[now.getDate() % CALM_MESSAGES.length];
}

/**
 * 島を描く大きさ。1マスを端末の画素の整数倍にして、にじみや粒の不揃いを防ぐ。
 * 割り切れない幅はマスを足して埋めるので、右端は最大1マス未満はみ出す（親が隠す）。
 */
export function fitIslandCanvas(
  width: number,
  pixelRatio: number,
  maxHeight = 380
): { columns: number; cssWidth: number; cssHeight: number } {
  const devicePixels = width * pixelRatio;
  const cell = Math.max(
    1,
    Math.min(Math.floor(devicePixels / 144), Math.floor((maxHeight * pixelRatio) / 126))
  );
  const columns = Math.max(144, Math.ceil(devicePixels / cell));
  return {
    columns,
    cssWidth: (columns * cell) / pixelRatio,
    cssHeight: (126 * cell) / pixelRatio,
  };
}
