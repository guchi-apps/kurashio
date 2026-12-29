import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { IslandHero } from "@/components/island-hero";

function render(fetched: boolean): string {
  return renderToStaticMarkup(
    <IslandHero
      days={null}
      readings={null}
      loaded
      fetched={fetched}
      lightStatus={null}
      onOpenSensor={() => {}}
    />
  );
}

describe("IslandHero", () => {
  it("前回データに島が無くても、取得が終わるまでは失敗と言わない", () => {
    expect(render(false)).not.toContain("島を読み込めませんでした");
  });

  it("取得が終わっても島が無ければ、読み込めなかったと出す", () => {
    expect(render(true)).toContain("島を読み込めませんでした");
  });
});
