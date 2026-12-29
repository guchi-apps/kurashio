import { describe, expect, it } from "vitest";
import {
  drawIslandScene,
  isIslandItemUnlocked,
  ISLAND_HEIGHT,
  ISLAND_MILESTONES,
  PALETTE,
  paintIslandCells,
  type ShioMood,
  type TimeOfDay,
} from "@/lib/pixel-island";

const scene = (over: Partial<Parameters<typeof drawIslandScene>[0]> = {}) =>
  drawIslandScene({
    columns: 144,
    days: 1,
    time: "day",
    mood: "calm",
    frame: 0,
    greetFrame: null,
    ...over,
  });

describe("島の成長", () => {
  it("決めた日に増え、前の日にはまだ無い", () => {
    expect(isIslandItemUnlocked("house", 29)).toBe(false);
    expect(isIslandItemUnlocked("house", 30)).toBe(true);
    expect(isIslandItemUnlocked("house", 400)).toBe(true);
  });

  it("節目を越えると絵が変わる（描き忘れ・隠れて見えないものが無い）", () => {
    for (const { day, key } of ISLAND_MILESTONES.slice(1)) {
      // シオの居場所は4日周期なので、同じ場所になる日どうしで比べる
      expect(scene({ days: day + 3 }).join(""), key).not.toBe(scene({ days: day - 1 }).join(""));
    }
  });
});

describe("描画", () => {
  const times: TimeOfDay[] = ["day", "evening", "night"];
  const moods: ShioMood[] = ["calm", "hot", "cold", "stuffy", "sleepy", "waiting"];

  it("どの組み合わせでも全マスが埋まり、色が決まっている", () => {
    for (const time of times) {
      for (const mood of moods) {
        for (const columns of [144, 306]) {
          const cells = scene({ columns, days: 365, time, mood, frame: 7, greetFrame: 3 });
          expect(cells).toHaveLength(columns * ISLAND_HEIGHT);
          expect(Array.from(cells).every((cell) => cell in PALETTE)).toBe(true);
          expect(paintIslandCells(cells, time)).toHaveLength(columns * ISLAND_HEIGHT * 4);
        }
      }
    }
  });

  it("時間帯で空の色が変わり、同じ条件なら同じ絵になる", () => {
    const sky = times.map((time) => paintIslandCells(scene({ time }), time).slice(0, 3).join());
    expect(new Set(sky).size).toBe(3);
    expect(scene()).toEqual(scene());
  });
});
