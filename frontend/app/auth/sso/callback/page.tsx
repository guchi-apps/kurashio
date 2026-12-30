"use client";

import { useEffect, useRef } from "react";
import { AppLoadingScreen } from "@/components/app-loading-screen";
import { completeSsoCallback } from "@/lib/sso";
import { supabase } from "@/lib/supabase-client";

/** 共通ログインの戻り先（StatusHub に登録する `redirect_uri`・#960） */
export default function SsoCallbackPage() {
  const hasRun = useRef(false);

  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;

    (async () => {
      const result = await completeSsoCallback(window.location.search, {
        exchange: (body) =>
          fetch("/api/auth/sso/exchange", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
        setSession: ({ access_token, refresh_token }) =>
          supabase.auth.setSession({ access_token, refresh_token }),
      });
      // code を履歴に残さない
      window.location.replace(result.ok ? result.next : `/?authError=${result.error}`);
    })();
  }, []);

  return <AppLoadingScreen label="ログインしています" />;
}
