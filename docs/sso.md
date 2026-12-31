# 共通ログイン（SSO）

仕様の正本は [status-hub の sso-gateway.md](https://github.com/guchi-apps/status-hub/blob/develop/docs/sso-gateway.md)。ここには kurashio 側の実装と検証結果を書く（#960）。

## 切り替え

`SSO_ENABLED=1` のときだけ共通ログインを使う。未設定・`1` 以外は旧ログイン（このアプリから直接 Google）。
旧コールバック `/auth/callback` は残していて、iOSアプリが常に使う。

| 環境変数 | 意味 |
|---|---|
| `SSO_ENABLED` | `1` で有効。本番は repository variable を `deploy.yml` が `.env` へ書く（変えたら再デプロイ） |
| `SSO_APP_ORIGIN` | 戻り先のオリジン。未設定は `https://myroom.gucchii.com`。開発は `http://localhost:<ポート>` |
| `ACCESS_API_URL` | StatusHub の宛先（判定APIと同じ） |

切り戻すと、共通ログインで作ったセッションも通らなくなり、旧ログインで入り直しになる。

有効にする前に、StatusHub の管理画面でアプリ `myroom` の戻り先
`<このアプリのオリジン>/auth/sso/callback` を登録し、StatusHub 側に `SUPABASE_SECRET_KEY` を設定する。
StatusHub と kurashio が同じ Supabase プロジェクトでないと成立しない。

## 流れと実装

```
保護ページ（未ログイン） → LoginScreen が自動で /api/auth/sso/start
 → StatusHub /sso/authorize → /auth/sso/callback（画面）
 → POST /api/auth/sso/exchange（コードの交換とセッション作成はバックエンド） → 元のページ
```

| 役割 | ファイル |
|---|---|
| 入口・コードの交換・セッション作成 | `backend/sso.py` |
| 共通ログインで作ったセッションの控え（`app_settings` の `sso_sessions`・最新400件） | `backend/sso_sessions.py` |
| 控えの無い OTP セッションの拒否・全アプリからのログアウト | `backend/auth.py` |
| 自動で送る条件・戻り先の処理 | `frontend/lib/sso.ts`・`app/auth/sso/callback/page.tsx` |

- OAuth 以外は、控えにある `session_id` と `sub` の組の `otp` セッションだけを通す。Google の本人情報と
  StatusHub の許可の確認は、控えたセッションにも行う
- 自動で送るのは、ログアウトしていないブラウザで、失敗して戻った画面でないときだけ（60秒に1回まで）。
  iOSアプリでは送らない
- 全アプリからのログアウト（`sessionsInvalidBefore`）以前に作ったセッションは 401 にし、
  `X-Session-Cutoff` を見たフロントは自動で入り直さない

## 動作

| 状況 | 動作 |
|---|---|
| 別のアプリでログイン済み | 操作なしで元のページ（クエリを含む）に届く |
| 許可なし・取り消し済み | StatusHub の拒否画面。ログイン中の取り消しは最大30秒でログイン画面 |
| 重要操作の再認証 | kurashio に該当する操作は無い |
| ログアウト | このアプリだけ。ログイン画面で止まり、ボタンを押すと操作なしで戻る |
| 全アプリからログアウト | 最大30秒で破棄してログイン画面 |
| セッションの期限切れ | 共通ログインがあれば操作なしで入り直し、無ければ Google |
| StatusHub停止 | ログイン済みは直前の判定を5分使い、その後は拒否。新規は「共通ログインに接続できませんでした」 |

## 認証方式（端末ごと）

| 利用形態 | 使う方式 | 確認状況 |
|---|---|---|
| Web（ブラウザ） | 共通ログイン | 模擬の認証サーバーで確認。実際の Google では未確認 |
| ホーム画面に追加したWebアプリ | 共通ログイン。ブラウザと Cookie を共有しないため、最初の1回はログインが要る見込み | **実機で未確認** |
| iOSアプリ | 今の方式（認証シート → `kurashio://auth-callback`）。共通ログインは使わない | **実機で未確認**（Swift は変更なし） |
| ウィジェット・Watch・内部API・収集 | それぞれの専用トークン | 変更なし |

## 検証の記録（2026-12-30・開発環境）

kurashio のバックエンド（`DB_MOCK=true`）とフロントの開発サーバー、status-hub `develop`（8eb6c31）を実際に
動かした。**Supabase Auth は模擬**、アプリ別トークンは環境変数で渡し、「別のアプリでログイン済み」の状態は
StatusHub のDBへ直接作った。画面遷移は HTTP のスクリプト、セッションの取り込みは `lib/sso.ts` と
`supabase-js` を Node で実行した（**ブラウザの画面では確認していない**）。

- 操作なしで `/energy?days=30` へ戻り、できたセッションで `/api/auth/me` が同じ利用者を返す
- 拒否を確認: 許可なし・取り消し（30秒後）・未登録の戻り先・使用済みコード・`state` の改ざん・
  認可を始めていないブラウザ・控えの無い OTP セッション
- 全アプリからのログアウト後は 401（`X-Session-Cutoff`）
- StatusHub 停止時、入口は `?authError=sso_unavailable` へ戻り、直前に判定したセッションは使える
- `SSO_ENABLED=0` で入口と交換が 404 になる（控えたセッションの拒否は `tests/test_sso.py`）
- `user.id`: DBの変更は無い。kurashio のデータは利用者ごとに分けていないため、見え方は変わらない

本番へ進める前に、実際の Google と開発用 Supabase、端末の実機での確認が要る。
