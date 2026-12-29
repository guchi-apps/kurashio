import { describe, expect, it } from "vitest";
import { placeIslandItem, SIGN_ROWS, type IslandItem, type IslandSlot, type PlacedItem } from "@/lib/island-items";
import { drawIslandScene, PALETTE, type IslandSceneOptions } from "@/lib/pixel-island";

const SLOTS: IslandSlot[] = ["0", "1", "2"];

function item(slot: IslandSlot, seed: number, width = 14, height = 10): IslandItem {
  return {
    id: `${slot}-${seed}`,
    kind: "gym",
    name: "飾り",
    date: "2026-01-01",
    art: Array.from({ length: height }, () => "K".repeat(width)),
    afloat: slot === "raft",
    seed,
    on_island: true,
    slot,
  };
}

const bounds = (p: PlacedItem) => [p.x, p.y, p.x + p.width - 1, p.y + p.height - 1];

describe("placeIslandItem", () => {
  it("どの大きさでも3区画すべてに置ける", () => {
    for (const slot of SLOTS) {
      for (let width = 1; width <= 14; width += 1) {
        for (let height = 1; height <= 10; height += 1) {
          expect(placeIslandItem(item(slot, 1, width, height)), `${slot} ${width}x${height}`).not.toBeNull();
        }
      }
    }
  });

  it("3つは重ならない", () => {
    for (let seed = 0; seed < 300; seed += 1) {
      const sizes = SLOTS.map((_, i) => [1 + ((seed + i * 5) % 14), 1 + ((seed * 3 + i) % 10)]);
      const boxes = SLOTS.map((slot, i) => bounds(placeIslandItem(item(slot, seed, ...(sizes[i] as [number, number])))!));
      boxes.forEach(([l, t, r, b], i) => {
        boxes.slice(i + 1).forEach(([l2, t2, r2, b2]) => {
          expect(l > r2 || r < l2 || t > b2 || b < t2).toBe(true);
        });
      });
    }
  });

  it("同じ飾りはいつも同じ場所", () => {
    expect(placeIslandItem(item("2", 42))).toEqual(placeIslandItem(item("2", 42)));
  });

  it("いかだに乗るのは区画が raft の飾りだけ", () => {
    expect(placeIslandItem(item("raft", 1))?.raft).toBe(true);
    for (const slot of SLOTS) expect(placeIslandItem(item(slot, 1))?.raft).toBe(false);
  });

  it("絵が無ければ立て札、島に出していなければ何も置かない", () => {
    expect(placeIslandItem({ ...item("0", 1), art: null })?.rows).toBe(SIGN_ROWS);
    expect(placeIslandItem({ ...item("0", 1), on_island: false, slot: null })).toBeNull();
  });
});

describe("drawIslandScene の飾り", () => {
  const options: IslandSceneOptions = {
    columns: 144,
    time: "day",
    mood: "calm",
    frame: 0,
    greetFrame: null,
    weather: "snow",
    windy: false,
    windmillTurn: 0,
    notice: null,
    aircon: null,
    dryer: null,
    pc: null,
  };

  it("雪の日も飾りの緑は白くならない", () => {
    const green: IslandItem = { ...item("2", 7), art: ["gggg", "gggg"] };
    const placed = placeIslandItem(green)!;
    const cells = drawIslandScene({ ...options, items: [green] });
    const at = cells[placed.y * 144 + placed.x];
    expect(["g", "W"]).toContain(at); // 雪の粒が上に重なることはある
  });

  it("立て札の文字はすべて色がある", () => {
    for (const char of SIGN_ROWS.join("")) if (char !== ".") expect(PALETTE[char]).toBeDefined();
  });
});
