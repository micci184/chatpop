<p align="center">
  <img src="public/assets/logo.svg" alt="chatpop" width="240">
</p>

<p align="center"><strong>知らない誰かと、気ままにおしゃべり。</strong></p>

<p align="center"><a href="README.md">English</a> | 日本語</p>

# chatpop

chatpop は、Cloudflare だけで動く匿名の 1:1 ランダムテキストチャットです。API は Workers と Hono、マッチングと中継は
WebSocket Hibernation を使う SQLite バックエンドの Durable Object、クライアントは React / TypeScript / Vite で構成しています。
完全無料・広告なし・非営利で、コードは OSS（MIT）として公開しています。名前やデザインを変えて自分の Cloudflare アカウントへ
デプロイできるスターターキットでもあり、各手順は Agent Skills が案内します。

> **ステータス:** 開発中です。chatpop の公開サービスはまだ存在せず、このリポジトリの内容は実際の Cloudflare 環境へまだ
> デプロイされていません。一般公開は、[docs/implementation-plan.md](docs/implementation-plan.md)（§14）の法務・安全・運用の
> ゲートを満たし、運営者が明示的に承認した場合にのみ行います。デモ GIF は最初のリリースで追加します。

## 機能

- サーバー側の単一キューによるランダム 1:1 マッチング。組み合わせと配送先はすべてサーバーが決めます。「次の相手」ボタンで会話を終えて新しい相手をさがせます。
- トップ画面にオンライン人数を表示します（合計のみで、個人ごとの情報は出しません）。
- 開く時間を毎日の時間帯に絞れます（既定は常時開放）。時間外は新しい相手探しを受け付けず、トップ画面に開く時刻を表示します。
- テキストチャット、入力中表示、チャット終了、再検索、相手の退出通知。
- POP Passport（任意、初期設定はオフ）: 話した相手が提供を選んだときに、その接続元の国のスタンプを集められます。スタンプは端末に保存し、任意の復活の呪文つきバックアップで別の端末に引き継げます。シェア画像はブラウザ内で作ります。
- POP Reactions: ワンタップの5種類のリアクション（Good・Heart・Laugh・Celebrate・POP）。両方の画面で短く浮かび上がります。セッションごとに回数を制限し、保存せず、受信表示はオフにでき、Reduced Motion では短いフェードになります。
- ブロック（同じ相手とは再びマッチしない）と通報（運営者向けの、明示的で期限付きの記録）。
- 匿名セッション: アカウントなし。任意のニックネーム・年代・国や地域（検索でき、国旗つき）・都道府県や州などは相手に表示され、保存しません。マッチングはランダムで、表示言語が同じ相手を少しだけ優先します（それで待つのは最大10秒）。セッション開始ごとに Cloudflare Turnstile で確認します。
- 表示言語: 日本語・英語・韓国語・中国語（簡体字・繁体字）・スペイン語・フランス語・タイ語をトップ画面で切り替えられます（日本語以外の訳はネイティブ未確認です。[docs/i18n.md](docs/i18n.md)）。
- テーマ: 標準は Acid Green。トップページやチャットのメニューから、ダーク・サンド・ミスト・端末の設定に合わせる、を選べます（この端末だけに保存）。
- 話題のヒント: 入力欄が空のときの電球ボタンから、軽い話題の例を入力欄に入れられます。送信するまで相手には届きません。
- あいさつして終了: 会話を終えるときに、決まった短いあいさつを送ってから終了できます。相手は終了画面でそのあいさつを読めます。
- 相手が見つかったときのお知らせ（任意、初期設定はオフ）: 短い音と、パソコンのブラウザでページを見ていないときの通知で知らせます。通知に相手の情報は出ず、どこにも何も送りません。
- 翻訳（任意、初期設定はオフ、2人とも同意したときだけ）: 受け取ったメッセージを表示言語に機械翻訳して読めます。機械翻訳であることを表示し、原文はワンタップで見られます。Chrome が端末内で翻訳できるときはブラウザの中で、それ以外は運営者が有効にした Cloudflare Workers AI で翻訳します（保存もログ出力もしません。1日の上限と専用の停止スイッチがあります）。
- メッセージ本文は中継するだけで、保存もログ出力もしません。
- 運営者向けのレート制限、接続数上限、緊急停止。
- Acid Green UI: オフホワイトとチャコールにライムを1色だけ使うデザイン。モバイルファースト、キーボード・スクリーンリーダー対応、動きを減らす設定（Reduced Motion）に対応し、実際のブラウザで WCAG 2.2 AA を検査しています。

## chatpop が保証しないこと

- **絶対的な匿名性やエンドツーエンド暗号化（E2EE）は保証しません。** 通信は HTTPS / WSS で行われ、メッセージはサーバーの
  メモリ上で平文のまま中継されます。IP アドレスなどの接続情報はインフラ事業者（Cloudflare）が処理し、基盤側のリクエスト
  ログはアプリケーションの管理外です。
- **Passport の国はおおよそです。** 相手のネットワーク接続の国で（VPN や旅行で変わります）、国籍や住んでいる場所ではなく、
  スタンプに価値はありません。
- **ブロックは匿名セッション単位です。** Cookie を消して新しいセッションを始めた相手は識別できません。
- **通報は記録であり、判定ではありません。** 通報には理由と仮名のセッション ID だけを期限付きで運営者向けに残します。何かを
  証明するものではなく、メッセージ本文は含みません。
- **OSS であることは運営上の義務を免除しません。** chatpop（またはフォーク）を一般向けに運営する人は、その運営者です。
  適用される法令、必要な届出、利用年齢、安全対策、モデレーション、利用規約とプライバシーポリシーの確認は運営者の責任です。
  このリポジトリの規約類は草案であり法的助言ではありません。未決事項は [docs/legal-review.md](docs/legal-review.md) を参照してください。

## クイックスタート（ローカル）

必要なもの: Node.js 22.19 以上（`.nvmrc` 参照）、Corepack 経由の pnpm 11（正確なバージョンは `package.json` で固定）、
Git、OpenSSL。

```bash
corepack enable
pnpm install --frozen-lockfile
cp .dev.vars.example .dev.vars
```

`.dev.vars` の `SESSION_SECRET` と `PASSPORT_STAMP_SECRET` に、それぞれ別の 32 文字以上のランダムな値（例:
`openssl rand -base64 32` の出力）を設定します（`PASSPORT_STAMP_SECRET` がなくてもチャットは動きますが、POP Passport の
スタンプは発行されません）。
`.dev.vars` は git の管理対象外で、コミットしてはいけません。`TURNSTILE_SECRET_KEY` には Cloudflare の公開テストキーが
設定済みで、ローカルでのみ有効です。次に:

```bash
pnpm dev
```

`pnpm dev` は起動の前に、任意機能の POP Passport バックアップ用のローカルデータベース（`.wrangler/` 配下の SQLite
ファイル。Cloudflare のデータベースではありません）を最新の状態にします。最新なら何もしません。

`http://localhost:5173` を開き（`localhost` を使ってください）、規約に同意して開始します。マッチングを試すには、別の
ブラウザセッション（プライベートウィンドウや別のブラウザ）でも開始してください。値を表示せずに確認する方法を含む
詳しい手順は `setup` スキルにあります: [.claude/skills/setup/SKILL.md](.claude/skills/setup/SKILL.md)。

## チェック

| 内容 | コマンド |
|---|---|
| Lint / フォーマット確認 | `pnpm lint` / `pnpm format:check` |
| 型チェック | `pnpm typecheck` |
| ユニット・コンポーネント・Workers 統合テスト | `pnpm test` |
| E2E テスト（初回のみ: `pnpm exec playwright install chromium`） | `pnpm test:e2e` |
| 同じ E2E テストを Safari のエンジン WebKit で（任意。初回のみ: `pnpm exec playwright install webkit`） | `pnpm test:e2e:webkit` |
| デプロイ設定のチェック（値は表示しない） | `pnpm check:deploy` |
| ビルド | `pnpm build` |

CI はすべてのプルリクエストでこれらを実行します。各テストの範囲: [docs/testing.md](docs/testing.md)。

## カスタマイズ・デプロイ・運用

- **ブランド変更**（名前、文言、ロゴ、配色、制限値）は検証付きの設定で行います: [docs/customization.md](docs/customization.md)
  と `customize` スキル。自分で公開インスタンスを運営する場合は、独自の名前とロゴを使ってください。
- **デプロイ**は自分の Cloudflare アカウントへ（Workers Free プラン、SQLite バックエンドの Durable Objects）:
  [docs/deployment.md](docs/deployment.md) と `deploy` スキル。デプロイ・Secret の変更・ロールバックはすべて運営者の明示的な
  承認が必要で、デプロイは緊急停止がオンの状態から始まります。
- **運用**（緊急停止、制限値とその根拠、プライバシー検証）: [docs/operations.md](docs/operations.md)。
- **サービスの規約類**（利用規約、プライバシーポリシー、お問い合わせ）は運営者の法務確認待ちの草案です:
  [docs/legal-review.md](docs/legal-review.md)。

## ドキュメント

ドキュメントは英語です（このファイルと画面の文言を除く）。

| 内容 | ドキュメント |
|---|---|
| アーキテクチャと設計判断 | [docs/architecture.md](docs/architecture.md) |
| 通信プロトコル（HTTP・WebSocket） | [docs/protocol.md](docs/protocol.md) |
| 脅威モデル | [docs/threat-model.md](docs/threat-model.md) |
| セキュリティヘッダー | [docs/security-headers.md](docs/security-headers.md) |
| アクセシビリティ | [docs/accessibility.md](docs/accessibility.md) |
| デザインガイドラインとトークン | [docs/design-guidelines.md](docs/design-guidelines.md)、[docs/design-tokens.md](docs/design-tokens.md) |
| 表示言語と翻訳 | [docs/i18n.md](docs/i18n.md) |
| 国・地域のデータ | [docs/geo-data.md](docs/geo-data.md) |
| 機能の計画: プロフィール・地域・言語・オンライン人数・次の相手、POP Reactions（日本語） | [docs/feature-expansion-plan.md](docs/feature-expansion-plan.md)、[docs/pop-reactions-plan.md](docs/pop-reactions-plan.md) |
| POP Passport の計画・決定事項・検証 | [docs/pop-passport-plan.md](docs/pop-passport-plan.md) |
| 受信メッセージの翻訳（設計・決定事項・実装メモ） | [docs/translation-plan.md](docs/translation-plan.md) |
| 時間制限つきチャット（保留中、初回リリースには含めない） | [docs/timed-chat.md](docs/timed-chat.md) |
| 依存関係と固定の理由 | [docs/dependencies.md](docs/dependencies.md) |
| サードパーティのライセンス | [docs/licenses.md](docs/licenses.md) |
| 計画とロードマップ（日本語） | [docs/implementation-plan.md](docs/implementation-plan.md) |

## Agent Skills

[.claude/skills](.claude/skills) のプロジェクトスキルが、AI コーディングエージェント（と人）に `setup`、`customize`、
`deploy`、`security-review` の手順を案内します。Cloudflare アカウントに触れるのは `deploy` だけで、それも運営者が各コマンドを
承認した後に限ります。エージェント向けの指針: [AGENTS.md](AGENTS.md)。

## コントリビューションとセキュリティ

- コントリビューション歓迎です: [CONTRIBUTING.md](CONTRIBUTING.md)、[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。
- 脆弱性を見つけた場合は [SECURITY.md](SECURITY.md) の方法で非公開で報告してください。公開の Issue・プルリクエスト・
  コミットには書かないでください。

## ライセンス

[MIT](LICENSE) © chatpop contributors。同梱するサードパーティのコンポーネントはそれぞれのライセンスに従います（例: Nunito
フォントは SIL Open Font License 1.1）。詳細は [docs/licenses.md](docs/licenses.md)。
