import { describe, expect, it, vi } from "vitest";
import {
  AUTO_START_INTERVAL_MS,
  completeSsoCallback,
  onRestoredFromCache,
  shouldAutoStartSso,
} from "@/lib/sso";

const base = { native: false, search: "", signedOut: false, lastStartedAt: null, now: 1_000_000 };

describe("shouldAutoStartSso", () => {
  it("ブラウザで未ログインなら自動で送る", () => {
    expect(shouldAutoStartSso(base)).toBe(true);
  });

  it("iOSアプリ・ログアウト直後・失敗して戻った画面・直前に送ったときは送らない", () => {
    expect(shouldAutoStartSso({ ...base, native: true })).toBe(false);
    expect(shouldAutoStartSso({ ...base, signedOut: true })).toBe(false);
    expect(shouldAutoStartSso({ ...base, search: "?authError=failed" })).toBe(false);
    expect(shouldAutoStartSso({ ...base, lastStartedAt: base.now - 1000 })).toBe(false);
    expect(
      shouldAutoStartSso({ ...base, lastStartedAt: base.now - AUTO_START_INTERVAL_MS })
    ).toBe(true);
  });
});

describe("completeSsoCallback", () => {
  const session = { access_token: "a", refresh_token: "r", next: "/energy" };
  const respond = (status: number, body: unknown) => async () =>
    new Response(JSON.stringify(body), { status });

  it("セッションを入れて元のページを返す", async () => {
    const setSession = vi.fn(async () => ({ error: null }));
    const result = await completeSsoCallback("?code=c&state=s", {
      exchange: respond(200, session),
      setSession,
    });
    expect(result).toEqual({ ok: true, next: "/energy" });
    expect(setSession).toHaveBeenCalledWith(session);
  });

  it.each([
    [403, "forbidden"],
    [400, "failed"],
    [503, "unavailable"],
  ])("交換の %i は %s としてログイン画面へ戻す", async (status, error) => {
    const setSession = vi.fn();
    const result = await completeSsoCallback("?code=c&state=s", {
      exchange: respond(status, {}),
      setSession,
    });
    expect(result).toEqual({ ok: false, error });
    expect(setSession).not.toHaveBeenCalled();
  });

  it("code が無ければ交換しない", async () => {
    const exchange = vi.fn();
    const result = await completeSsoCallback("?state=s", { exchange, setSession: vi.fn() });
    expect(result).toEqual({ ok: false, error: "failed" });
    expect(exchange).not.toHaveBeenCalled();
  });
});

describe("onRestoredFromCache", () => {
  const pageshow = (persisted: boolean) =>
    Object.assign(new Event("pageshow"), { persisted });

  it("bfcacheからの復元のときだけ呼び、解除後は呼ばない", () => {
    const target = new EventTarget();
    const handler = vi.fn();
    const cleanup = onRestoredFromCache(target, handler);
    target.dispatchEvent(pageshow(false));
    expect(handler).not.toHaveBeenCalled();
    target.dispatchEvent(pageshow(true));
    expect(handler).toHaveBeenCalledTimes(1);
    cleanup();
    target.dispatchEvent(pageshow(true));
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
