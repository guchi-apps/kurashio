import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { IslandHero } from "@/components/island-hero";

function render(loaded: boolean): string {
  return renderToStaticMarkup(
    <IslandHero
      readings={null}
      loaded={loaded}
      source={{ energy: null, weather: null, aircon: null, garbage: null, appliances: {} }}
      lightStatus={null}
      onOpenSensor={() => {}}
    />
  );
}

describe("IslandHero", () => {
  it("データが無くても島を出し、読み込み中は「待っている」と言わない", () => {
    expect(render(false)).toContain("<canvas");
    expect(render(false)).not.toContain("お部屋のデータを待っているよ");
    expect(render(true)).toContain("お部屋のデータを待っているよ");
  });

  it("日数を出さない", () => {
    expect(render(true)).not.toContain("DAY");
  });
});
