/**
 * 共通ログイン（SSO・#960。`docs/sso.md`）のブラウザ側。コードの交換はバックエンドが行う。
 */

/** ログアウト後、本人がログインを押すまで自動の共通ログインを止める印 */
const SIGNED_OUT_KEY = "myroom_sso_signed_out";
/** 直近に自動で送った時刻。失敗が続いても往復し続けないようにする */
const AUTO_STARTED_KEY = "myroom_sso_auto_started";
export const AUTO_START_INTERVAL_MS = 60_000;

export function shouldAutoStartSso(params: {
  native: boolean;
  search: string;
  signedOut: boolean;
  lastStartedAt: number | null;
  now: number;
}): boolean {
  // iOSアプリは認証シートが Cookie を引き継がないので、今のログイン方式を続ける
  if (params.native || params.signedOut) return false;
  // ログインに失敗して戻ってきた画面では、理由を出して止める
  if (new URLSearchParams(params.search).has("authError")) return false;
  return (
    params.lastStartedAt == null || params.now - params.lastStartedAt >= AUTO_START_INTERVAL_MS
  );
}

function read(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function write(storage: () => Storage, key: string, value: string | null): void {
  try {
    if (value == null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // 保存できない端末では印を持たないだけ
  }
}

export function markSsoSignedOut(): void {
  write(() => window.localStorage, SIGNED_OUT_KEY, "1");
}

export function clearSsoSignedOut(): void {
  write(() => window.localStorage, SIGNED_OUT_KEY, null);
}

/** いま開いている画面で、自動で共通ログインへ送ってよいか */
export function mayAutoStartSso(native: boolean): boolean {
  if (typeof window === "undefined") return false;
  const last = Number(read(() => window.sessionStorage, AUTO_STARTED_KEY));
  return shouldAutoStartSso({
    native,
    search: window.location.search,
    signedOut: read(() => window.localStorage, SIGNED_OUT_KEY) != null,
    lastStartedAt: last > 0 ? last : null,
    now: Date.now(),
  });
}

/** 共通ログインが有効か。確かめられなければ旧ログインの画面を出す */
export async function fetchSsoEnabled(): Promise<boolean> {
  try {
    const res = await fetch("/api/auth/sso/config", {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    return ((await res.json()) as { enabled?: unknown }).enabled === true;
  } catch {
    return false;
  }
}

export function startSso({ automatic }: { automatic: boolean }): void {
  if (automatic) write(() => window.sessionStorage, AUTO_STARTED_KEY, String(Date.now()));
  const next = `${window.location.pathname}${automatic ? window.location.search : ""}`;
  window.location.assign(`/api/auth/sso/start?next=${encodeURIComponent(next)}`);
}

/**
 * 画面が bfcache から復元されたとき（共通ログインから「戻る」など）に呼ぶ。
 * 復元では state が残り effect も再実行されないので、移動中の表示はここで戻す（#984）。
 */
export function onRestoredFromCache(target: EventTarget, handler: () => void): () => void {
  const listener = (event: Event) => {
    if ((event as PageTransitionEvent).persisted) handler();
  };
  target.addEventListener("pageshow", listener);
  return () => target.removeEventListener("pageshow", listener);
}

export type SsoSession = { access_token: string; refresh_token: string; next: string };

export type SsoCallbackResult =
  | { ok: true; next: string }
  | { ok: false; error: "forbidden" | "failed" | "unavailable" };

/** 戻り先の処理。失敗は自動で再試行せず、理由を持ってログイン画面へ戻す */
export async function completeSsoCallback(
  search: string,
  deps: {
    exchange: (body: { code: string; state: string }) => Promise<Response>;
    setSession: (session: SsoSession) => Promise<{ error: unknown }>;
  }
): Promise<SsoCallbackResult> {
  const params = new URLSearchParams(search);
  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state) return { ok: false, error: "failed" };
  try {
    const res = await deps.exchange({ code, state });
    if (!res.ok) {
      const error = res.status === 403 ? "forbidden" : res.status === 400 ? "failed" : "unavailable";
      return { ok: false, error };
    }
    const session = (await res.json()) as SsoSession;
    if ((await deps.setSession(session)).error) return { ok: false, error: "failed" };
    return { ok: true, next: session.next };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}
