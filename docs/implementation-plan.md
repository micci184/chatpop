# chatpop — 実装計画・GitHub Issue登録指示

- Version: 0.1.0（計画）
- Status: Draft
- 公開形態: 完全非営利の一般公開サービス + OSS + デモGIF


## 0. Claude Codeへの指示 — 今回はIssue登録のみ

既存の `chatpop` リポジトリで作業する。新しいリポジトリは作成しない。今回のゴールは計画をGitHub Issuesへ登録すること。コード実装、PR作成、デプロイ、公開設定の変更、有料契約は今回行わない。

1. `git remote -v`、`gh auth status`、`gh repo view --json nameWithOwner,url,defaultBranchRef` で対象・認証を確認。名前がchatpopでなければ中止して報告。既存のファイル・Issue・Milestone・ラベルを確認する（closedも対象、ページング漏れに注意）。
2. 7つのMilestoneと必要なラベルを作成または再利用。期日は指定しない。既存のラベル色・設定を勝手に変更しない。
3. §10の36件を登録する。タイトルは `[I-01] Initialize ...` の形式で計画IDを保持し、本文は日本語中心、技術用語は英語可。Scope、Out of Scope、Dependencies、Acceptance Criteria、Testing、Definition of Doneを記載し、MilestoneとLabelsを設定。共通要件と該当する設計節を本文に展開する。既存Issueは計画IDと目的を照合し、同一なら再利用、矛盾があれば報告する。重複作成しない。
4. 全件の実番号を取得した後、Dependenciesを実Issueリンクへ変換する。計画IDを実番号と混同しない。依存の循環・欠落・自己参照を検査。既存の人間の記述は破壊しない。安全な更新ができない場合は差分を報告する。
5. デザイン関連Issueには§8の配色、画面要件、禁止事項、同梱SVG・CSSの利用指示、スクリーンショット確認条件を含める。素材がリポジトリに未配置ならその旨をIssueに記載し、存在を捏造しない。
6. 完了時はMilestone別件数、実Issue番号とURL、再利用・新規件数、依存関係、未解決事項、実行失敗を報告する。部分失敗時は実際に登録できたものを記録する。Issue登録以外の変更はしない。

優先順位: 本書の確定仕様 > 既存の古い計画。既存コードと矛盾する場合は無断変更せずIssueで明示する。法務・ライセンス・運用の判断は運営者承認を要する。

## 1. 目的

Cloudflare上で動作する匿名ランダムチャットサービス chatpop を開発し、完全無料・広告なし・アフィリエイトなし・非営利で運営する。実装をOSSスターターキットとしても公開する。Agent Skillsによって、個人開発者がサービス名、デザイン、設定を変更し、自身の環境へデプロイできるようにする。

実際に動作するアプリケーションを開発し、GitHub READMEに実動作のGIFを掲載する。一般公開は法務・安全・運用ゲート通過後に運営者が明示承認した場合のみ開始する。

## 2. プロジェクト方針

| 項目 | 方針 |
|---|---|
| 対象 | 一般利用者・個人開発者・AI駆動開発者 |
| ライセンス | MIT（運営者が2026-12-12に決定、I-29で`LICENSE`を追加） |
| 収益化 | なし |
| インフラ | Cloudflare完結、Freeプランを基本とする |
| デザイン | Soft Pop × Dopamine UI（04採用） |
| AI Agent | Claude Codeを中心にAgent Skills対応 |
| 公開先 | GitHub |
| ドキュメント | 日本語・英語 |
| デプロイ | 利用者自身のCloudflareアカウント |
| デモ | 独立した2ブラウザ間の実通信を録画したGIF |

## 3. 技術スタック

| レイヤー | 技術 |
|---|---|
| Frontend | React / TypeScript / Vite |
| Styling | Tailwind CSS |
| Animation | Motion |
| Icons | Lucide |
| Validation | Zod |
| Backend | Cloudflare Workers / Hono |
| Static hosting | Workers Static Assets |
| State | SQLite-backed Durable Objects |
| Transport | WebSocket Hibernation API |
| Bot protection | Cloudflare Turnstile |
| Package manager | pnpm |
| Unit / Integration | Vitest / Cloudflare Workers Vitest integration |
| E2E | Playwright |
| CI | GitHub Actions |
| Deployment | Wrangler |

Next.js、Supabase、Redis、D1、Pagesの別プロジェクトはMVPでは採用しない。依存バージョンは初期化時に互換性を確認して固定する。

## 4. アーキテクチャ

```mermaid
flowchart TD
    A[Browser A] -->|HTTPS / WSS| W
    B[Browser B] -->|HTTPS / WSS| W
    subgraph CF[Cloudflare]
        W[Worker + Hono] --> S[Workers Static Assets]
        W --> T[Turnstile Siteverify]
        W --> D[Matching Coordinator Durable Object]
        D --> Q[Waiting Queue]
        D --> P[Active Pairs]
        D --> C[WebSocket Connections]
        D --> R[Minimal operational metadata]
    end
```

### 4.1 構成方針

- 単一WorkerでSPA配信とAPIを提供する。同一オリジンで運用する。
- MVPでは単一のCoordinator DOで待機キュー、ペア、WebSocketを管理する。
- マッチング、通信、ライフサイクル、セキュリティの責務はモジュールとして分離する。
- 利用者増加時はCoordinatorとChat Room DOの分割を検討する。MVPでは実装しない。
- メッセージ本文をDOストレージ、Attachment、アプリログへ保存しない。
- Hibernationでインメモリ状態が失われるため、`serializeAttachment()`、`deserializeAttachment()`、`getWebSockets()`を使用して必要な状態を復元する。
- Attachmentにはセッション識別子、状態、マッチID、期限、必要なレート制限情報のみ保持する。待機順など復元に必要な情報を定義する。
- 状態更新の途中で非同期処理が割り込むことを考慮し、ペア成立・終了を一貫した状態遷移として設計する。
- Hibernationと通常の切断・デプロイ・障害による接続喪失は区別する。後者では会話終了を基本とし、履歴の再送は保証しない。

## 5. 機能要件

| ID | 機能 | 内容 |
|---|---|---|
| F-01 | 匿名セッション | アカウント登録不要 |
| F-02 | ランダムマッチング | 1対1接続。同じ表示言語の相手を最大10秒だけ優先し、その後は誰とでもマッチする（MATCH-01、docs/feature-expansion-plan.md §3） |
| F-03 | 待機 | 待機、キャンセル、タイムアウト |
| F-04 | チャット | テキストのみ、リアルタイム送受信 |
| F-05 | 入力中表示 | 相手の入力状態を一時表示 |
| F-06 | 終了 | 双方に終了を通知 |
| F-07 | 再マッチング | 終了後に新しい相手を検索 |
| F-08 | 切断検知 | 相手の離脱を通知 |
| F-09 | ブロック | 有効な匿名セッション間で再マッチングを防止 |
| F-10 | 通報 | 明示的な通報を受付・確認できる仕組み |
| F-11 | Bot対策 | Turnstileのサーバー側検証 |
| F-12 | テーマ設定 | 名称、配色、ロゴ、文言変更 |
| F-13 | Agent Skills | 構築・カスタマイズ・デプロイ支援 |
| F-14 | レスポンシブ | PC・スマートフォン対応 |
| F-15 | 任意プロフィール | ニックネーム・年代・国や地域（検索・国旗つき）・都道府県や州など。相手への表示のみで保存しない（GEO-01・02、UI-09） |
| F-16 | 多言語UI | 日本語・英語・韓国語・簡体字中国語・繁体字中国語・スペイン語・フランス語・タイ語（I18N-01〜03） |
| F-17 | オンライン人数 | トップ画面に合計人数のみ表示（PRESENCE-01・02） |
| F-18 | 次の相手 | チャット画面のヘッダーから会話を終えて新しい相手をさがす（UI-08） |
| F-19 | POP Reactions | 5種類のワンタップリアクション。保存しない（docs/pop-reactions-plan.md） |

時間制限つきチャットと双方同意の延長（TIMER-01〜06）は保留中で、初回リリースに含めない（docs/timed-chat.md）。

### スコープ外

- 性別の取得、年代・国や地域によるマッチング（年代・国や地域・ニックネームは任意入力で相手への表示のみ。docs/protocol.md「Profile」）
- アカウントに紐づくプロフィール、フレンド、グループチャット（上の任意プロフィールはセッション中の表示だけ）
- 画像・動画・ファイル、音声・ビデオ通話
- 通常のチャット履歴の永続保存
- 課金、広告、アフィリエイト、AIチャット
- 管理画面（通報確認は認可された運営者向け手順で代替）
- 収益化・出会い目的の機能

## 6. セッション・通信設計

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> VERIFYING: 開始
    VERIFYING --> IDLE: 検証失敗
    VERIFYING --> WAITING: 検証成功・接続
    WAITING --> IDLE: キャンセル・期限切れ
    WAITING --> MATCHED: マッチング成立
    MATCHED --> ENDED: 終了・切断・ブロック
    ENDED --> WAITING: 再検索
    ENDED --> IDLE: ホーム
```

- サーバーをマッチング状態の正とする。
- セッション検証済みの場合のみ再検索を許可する。期限切れの場合は再認証する。
- 1セッションにつき有効な接続を1つに制限する方針とし、複数タブの扱いをプロトコル設計で確定する。
- マッチング候補は有効な待機者から選び、使う属性は表示言語だけ（最大10秒の優先のみ）。自己マッチ・二重マッチを禁止する。
- 切断後に自動で新しい会話を開始しない。

### WebSocketイベント

| イベント | 方向 | 用途 |
|---|---|---|
| `queue.join` | C → S | 待機開始 |
| `queue.cancel` | C → S | 待機キャンセル |
| `queue.waiting` | S → C | 待機通知 |
| `match.found` | S → C | マッチ成立 |
| `chat.send` | C → S | メッセージ送信 |
| `chat.message` | S → C | メッセージ受信 |
| `chat.ack` | S → C | サーバー受付通知（相手の既読・受信保証ではない） |
| `chat.typing` | 双方向 | 入力状態 |
| `chat.leave` | C → S | 終了 |
| `chat.ended` | S → C | 終了通知 |
| `chat.block` | C → S | ブロック |
| `chat.report` | C → S | 通報 |
| `error` | S → C | エラー通知 |

共通Zodスキーマでイベント、バージョン、識別子、サイズ制限を定義する。クライアント指定の配送先を信用せず、サーバーのペア状態とマッチIDで認可する。

## 7. セキュリティ・非機能要件

以下の数値はI-24の検証を経て初期リリースの値として確定した（根拠と検証結果は`docs/operations.md`）。デプロイ環境が必要な負荷・使用量の計測と運用判断はI-34・I-35へ移管した。

| 項目 | 仕様 |
|---|---|
| 通信 | HTTPS / WSS |
| セッション | 推測困難な識別子、サーバー側検証、有効期限 |
| Cookie | Secure / HttpOnly / SameSite（本番） |
| WebSocket | Origin許可リスト、セッション検証、イベント単位の認可 |
| Bot対策 | Turnstile Siteverify、失敗時は拒否 |
| メッセージ上限 | 500 Unicodeコードポイント・改行20まで（確定。チャット1通に十分で、フレーム上限内に収まる） |
| フレーム上限 | 8 KiB（アプリケーション受信後の検査。正規の最大フレームを上回る） |
| 送信制限 | 10秒あたり10件（セッション単位。1秒1通を10秒続ける速さは人が入力・送信する速さを上回るため、通常の会話は制限されない） |
| 再検索間隔 | 3秒（製品判断） |
| 待機上限 | 5分（製品判断） |
| セッション期限 | 24時間（製品判断） |
| 同時接続上限 | 100接続（初期リリース値。上限到達時の受付・拒否・ペアリング・中継をローカルで検証。引き上げはCloudflare上の計測後） |
| XSS | プレーンテキスト描画、HTMLを解釈しない |
| CSP | 必要な自サイト・Turnstileリソースのみ許可 |
| ログ | 本文、トークン、生IPをアプリログに出力しない |
| 緊急停止 | 新規接続拒否・既存接続終了（手順は`docs/operations.md`） |
| 監視 | 接続数、エラー数、拒否数、使用量（本文なし） |

### 7.1 脅威モデル

| 脅威 | 対策 |
|---|---|
| Cross-Site WebSocket Hijacking | Origin・Cookie・セッション検証 |
| 他のペアへの送信 | サーバー側ペア認可、マッチID検証 |
| 二重マッチ・競合 | 状態遷移の一貫性、競合テスト |
| 古いイベントの再利用 | マッチID、状態、期限の検証 |
| Bot・スパム | Turnstile、接続・イベント制限 |
| リソース枯渇 | 接続・キュー・フレーム上限、緊急停止 |
| XSS | テキスト描画、CSP |
| Hibernation後の不整合 | Attachmentから復元、異常状態の終了処理 |
| 通報機能の悪用 | 通報頻度制限、認可、保存期間、運営者の確認 |
| コスト増大 | 使用量監視、上限設定、Freeプランを基本とする |

Workersのロケーション単位のレート制限だけに依存せず、DOでセッション単位の制限を実装する。アプリケーションの上限はCloudflareの請求額を保証するハードキャップではない。

### 7.2 プライバシー・運用

- 通常の会話本文は永続保存しない。ブラウザ内の会話表示は終了時に破棄する。
- 通報は明示的な利用者操作による例外とする。保存する内容、TTL、アクセス権、削除手順をIssueで確定する。通報内容の真正性を過大に主張しない。
- ブロックは匿名セッションの有効期間内に限定され、Cookie削除等による回避を完全には防げない。
- IP等をインフラ事業者が処理する可能性があるため、絶対的な匿名性やE2EEを保証しない。
- 出会い目的、勧誘、嫌がらせ等への対応方針、通報確認、緊急停止を運用文書に記載する。
- 不特定多数への公開を行う利用者は、適用法令、届出、利用年齢、安全対策、モデレーションを個別に確認する。OSSであることは運営上の義務を免除しない。
- 検証環境はアクセス制限し、本番と分離する。不要な検証リソースは削除する。

## 8. UI / UX — Acid Green（2026-12-12 更新）

旧 Soft Pop（ピンク・紫）のデザイン方針は、[design-guidelines.md](design-guidelines.md) の Acid Green に置き換えた。
ブランド・配色・トークン・画面ごとの見た目はそちらが正。リニューアルの作業計画は [ui-renewal-plan.md](ui-renewal-plan.md)、
方向性の参考画像は [ui-reference.png](ui-reference.png)（仕様書ではない）、素材は `public/assets/`（ロゴ・favicon・OGP・`theme.css`。ライセンスは docs/licenses.md「Brand assets」）。
現在の実装トークンは [design-tokens.md](design-tokens.md) に記録されており、UI Renewal の実装時に更新する。

以下の機能・アクセシビリティ要件は維持する（見た目に関わらない部分）。

### 8.1 ブランド

- 正式サービス名・リポジトリ名: `chatpop`（小文字、感嘆符なし）。キャッチコピーは design-guidelines.md に従う。
- ロゴ・favicon はSVGを優先し、変更はレビューを受ける。外部フォント通信を無断で追加しない。

### 8.2 トークンの扱い

CSS custom propertiesを唯一の配色定義にする（値は design-guidelines.md）。本文16px以上、タップ領域44px以上。実際の組み合わせは
WCAG 2.2 AAを検証し、色のみで状態を区別しない。

### 8.3 画面の振る舞い

| 画面 | 操作・状態 |
|---|---|
| トップ | 開始で利用規約・プライバシーと注意に同意。規約・年齢方針は法務Issueで確定。架空の利用者数を表示しない |
| 待機 | キャンセル、タイムアウト、通信エラー。架空の利用者数や待ち時間を表示しない |
| チャット | 送信、入力中、送信失敗、終了、ブロック・通報。日本語IME確定時に誤送信しない |
| 終了 | 強制再マッチなし。通報の機会を確保 |
| エラー | 再試行またはホーム。内部例外・IDは表示しない |

PCは中央の読みやすい最大幅、スマホは全幅・100dvh・safe-area・ソフトキーボードに対応。320/375/390/768/1440pxで確認。
長文・長いURLの折返し、スクロール位置保持、アクセシブルな通知に対応する。

### 8.4 モーション

小さなスケール・透明度・位置変化に留め、Reduced Motionでは静止/短いフェードにする。点滅、強制音、依存誘導、過剰な演出は避ける。

### 8.5 成果物・レビュー

実装時はデスクトップとモバイルのスクリーンショットをPRに添付する。既存ロゴを無断で置き換えない。実動作GIFは本物の通信を録画する。
参考画像やOGP内のオンライン人数・タイマーは仮の表現で、未承認機能として扱う。リアクションは POP Reactions として承認済み（docs/pop-reactions-plan.md、Milestone「POP Reactions」）。

## 9. リポジトリ構成

```text
chatpop/
├── .claude/skills/
│   ├── setup/SKILL.md
│   ├── customize/SKILL.md
│   ├── deploy/SKILL.md
│   └── security-review/SKILL.md
├── .github/
│   ├── ISSUE_TEMPLATE/
│   ├── workflows/ci.yml
│   ├── workflows/release.yml
│   └── dependabot.yml
├── src/
│   ├── client/
│   │   ├── components/
│   │   ├── features/{matching,chat,session}/
│   │   ├── hooks/
│   │   ├── pages/
│   │   └── styles/
│   ├── server/
│   │   ├── index.ts
│   │   ├── routes/
│   │   ├── middleware/
│   │   ├── durable-objects/
│   │   ├── matching/
│   │   ├── session/
│   │   └── security/
│   ├── shared/{protocol,schemas,types}/
│   └── config/{branding,theme,limits}.ts
├── public/assets/
├── tests/{unit,integration,e2e}/
├── docs/
│   ├── implementation-plan.md
│   ├── architecture.md
│   ├── protocol.md
│   ├── threat-model.md
│   ├── deployment.md
│   ├── operations.md
│   └── demo.gif
├── scripts/
├── wrangler.jsonc
├── vite.config.ts
├── vitest.config.ts
├── playwright.config.ts
├── package.json
├── CLAUDE.md
├── AGENTS.md
├── README.md
├── README.ja.md
├── SECURITY.md
├── CONTRIBUTING.md
└── LICENSE
```

## 10. GitHub Milestones / Issues

7 Milestones・36 Issues。番号は計画IDであり実際のGitHub Issue番号ではない。全件を初期リリース計画とする。I-30はOSS公開ゲート、I-36は一般公開ゲートとして分離する。実際のIssue登録後に依存リンクへ置換する。


### Milestone 1 — Foundation (5 Issues)

#### I-01: Initialize repository and development environment

- **Scope:** React、Vite、TypeScript、Hono、pnpm、Wranglerの初期化
- **Dependencies:** なし
- **Acceptance Criteria:**
  - [ ] 新規cloneから依存導入・ローカル起動・ビルドが成功する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 起動・ビルドのスモークテスト
- **Labels:** `priority:P0`, `foundation`

#### I-02: Configure Cloudflare Workers and Durable Objects

- **Scope:** Static Assets、DO binding、SQLite migration、ローカル設定
- **Dependencies:** 01
- **Acceptance Criteria:**
  - [ ] SPAとAPIが同一オリジンで動作し、DO bindingが解決される
  - [ ] 共通Definition of Doneを満たす
- **Testing:** Worker・DO疎通テスト
- **Labels:** `priority:P0`, `foundation`

#### I-03: Define architecture and WebSocket protocol

- **Scope:** ADR、状態遷移、イベント、Zodスキーマ
- **Dependencies:** 01
- **Acceptance Criteria:**
  - [ ] イベント方向・認可・エラー・期限・複数タブ方針を文書化し、共通スキーマを提供する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 正常・不正イベントのスキーマテスト
- **Labels:** `priority:P0`, `foundation`

#### I-04: Configure CI and automated quality checks

- **Scope:** Lint、Format、Type Check、Build、Test
- **Dependencies:** 01
- **Acceptance Criteria:**
  - [ ] PRで品質チェックが実行され、失敗が検知される
  - [ ] 共通Definition of Doneを満たす
- **Testing:** CI正常・失敗ケース
- **Labels:** `priority:P0`, `foundation`

#### I-05: Define design tokens and UI foundations

- **Scope:** 配色、フォント、基本コンポーネント、テーマ
- **Dependencies:** 01
- **Acceptance Criteria:**
  - [ ] トークン経由で配色を変えられ、基本部品を再利用できる
  - [ ] 共通Definition of Doneを満たす
- **Testing:** コンポーネント・コントラスト確認
- **Labels:** `priority:P0`, `foundation`

### Milestone 2 — Core Backend (7 Issues)

#### I-06: Implement anonymous session management

- **Scope:** セッション発行、Cookie、期限、検証
- **Dependencies:** 02, 03
- **Acceptance Criteria:**
  - [ ] 期限切れ・改ざん・未認証セッションを拒否する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** セッション正常・異常系
- **Labels:** `priority:P0`, `backend`

#### I-07: Implement WebSocket Hibernation transport

- **Scope:** Upgrade、接続管理、Origin検証、Attachment、復元
- **Dependencies:** 02, 03, 06
- **Acceptance Criteria:**
  - [ ] 無効な接続を拒否し、Hibernation後に状態を復元できる
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 接続・Origin・復元テスト
- **Labels:** `priority:P0`, `backend`

#### I-08: Implement random matchmaking engine

- **Scope:** 待機キュー、候補選択、キャンセル、ペア生成、競合制御
- **Dependencies:** 03, 06, 07
- **Acceptance Criteria:**
  - [ ] 自己・二重マッチがなく、キャンセル・切断済み・ブロック済み候補を除外できる（ブロック統合は21）
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 同時join、cancel、close、復元テスト
- **Labels:** `priority:P0`, `backend`

#### I-09: Implement real-time message relay

- **Scope:** メッセージ配送、認可、ACK、サイズ検証
- **Dependencies:** 08
- **Acceptance Criteria:**
  - [ ] 正しいペアにのみ配送し、不正マッチIDを拒否し、本文を永続保存しない
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 複数ペア隔離・不正入力テスト
- **Labels:** `priority:P0`, `backend`

#### I-10: Implement chat lifecycle and disconnect handling

- **Scope:** 離脱、切断、再検索、マッチID無効化
- **Dependencies:** 08, 09
- **Acceptance Criteria:**
  - [ ] 双方に終了通知し、古い会話への送信を拒否する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** leave/close競合・再検索テスト
- **Labels:** `priority:P0`, `backend`

#### I-11: Implement typing indicators

- **Scope:** 入力通知、頻度制限、自動解除
- **Dependencies:** 09, 10
- **Acceptance Criteria:**
  - [ ] 有効な相手にだけ通知し、期限または終了で解除する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 期限・スパム・ペア隔離テスト
- **Labels:** `priority:P0`, `backend`

#### I-12: Implement session cleanup and expiration

- **Scope:** 期限切れ、孤立状態、Alarms
- **Dependencies:** 07, 08, 10
- **Acceptance Criteria:**
  - [ ] 期限切れ接続と待機状態を削除し、孤立ペアを解消する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 時計・Alarm・復元テスト
- **Labels:** `priority:P0`, `backend`

### Milestone 3 — Frontend & Design (6 Issues)

#### I-13: Implement landing page and branding

- **Scope:** トップ、ロゴ、キャラクター、開始CTA
- **Dependencies:** 05
- **Acceptance Criteria:**
  - [ ] 登録不要で開始でき、利用上の注意とOSS導線を表示する（接続統合は18）
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 画面・CTAテスト
- **Labels:** `priority:P0`, `frontend`

#### I-14: Implement matchmaking experience

- **Scope:** 待機、キャンセル、成立演出
- **Dependencies:** 03, 05
- **Acceptance Criteria:**
  - [ ] 待機・キャンセル・期限切れ・成立を表示できる
  - [ ] 共通Definition of Doneを満たす
- **Testing:** モックイベントによる画面テスト
- **Labels:** `priority:P0`, `frontend`

#### I-15: Implement real-time chat interface

- **Scope:** 吹き出し、入力欄、送信状態、入力中
- **Dependencies:** 03, 05
- **Acceptance Criteria:**
  - [ ] 本文を安全に描画し、日本語IMEで誤送信しない
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 送信・IME・XSS・ACKテスト
- **Labels:** `priority:P0`, `frontend`

#### I-16: Implement chat completion and rematching UI

- **Scope:** 終了、再検索、ブロック・通報導線
- **Dependencies:** 03, 05, 14, 15
- **Acceptance Criteria:**
  - [ ] 終了理由を表示し、再検索とホーム遷移が可能。通報・ブロックは21で接続する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 状態遷移・確認操作テスト
- **Labels:** `priority:P0`, `frontend`

#### I-17: Implement responsive layout and accessibility

- **Scope:** スマホ、キーボード、フォーカス、Reduced Motion
- **Dependencies:** 13, 14, 15, 16
- **Acceptance Criteria:**
  - [ ] 主要画面が狭い画面でも操作可能で、動きの軽減設定を尊重する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** モバイル・キーボード・アクセシビリティ検査
- **Labels:** `priority:P0`, `frontend`

#### I-18: Integrate client WebSocket state management

- **Scope:** 状態マシン、接続、異常系、再接続
- **Dependencies:** 07, 08, 09, 10, 11, 12, 13, 14, 15, 16
- **Acceptance Criteria:**
  - [ ] 実際のサーバーと通信でき、切断後に古い会話を復元したと誤表示しない
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 2ブラウザ・ネットワーク切断テスト
- **Labels:** `priority:P0`, `frontend`

### Milestone 4 — Security & Reliability (6 Issues)

#### I-19: Implement Cloudflare Turnstile verification

- **Scope:** Siteverify、失敗時の拒否、開発用テストキー
- **Dependencies:** 06, 13
- **Acceptance Criteria:**
  - [ ] 本番では検証成功なしにセッションを発行せず、テストキーを本番で使用しない
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 成功・失敗・再利用トークンテスト
- **Labels:** `priority:P0`, `security`

#### I-20: Implement rate limiting and resource protection

- **Scope:** 接続・イベント・フレーム・再検索上限、緊急停止
- **Dependencies:** 07, 08, 09, 12
- **Acceptance Criteria:**
  - [ ] 制限超過を拒否し、緊急停止で新規・既存接続を制御できる
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 境界値・連打・復元後の制限テスト
- **Labels:** `priority:P0`, `security`

#### I-21: Implement blocking and abuse reporting

- **Scope:** ブロック、通報、TTL、運営者の確認手順
- **Dependencies:** 08, 10, 12, 16, 18
- **Acceptance Criteria:**
  - [ ] ブロック済みセッションを除外し、明示的通報だけを限定保存し、認可された運営者のみ確認できる
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 再マッチ・通報認可・TTL・頻度制限テスト
- **Labels:** `priority:P0`, `security`

#### I-22: Implement security headers and WebSocket validation

- **Scope:** CSP、Origin、認可、ログ、XSSの統合確認
- **Dependencies:** 06, 07, 09, 15, 19
- **Acceptance Criteria:**
  - [ ] 本番設定で不正Origin・未認証イベントを拒否し、CSPとTurnstileが共存する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** ヘッダー・Origin・XSS・ログ検査
- **Labels:** `priority:P0`, `security`

#### I-23: Implement integration and end-to-end tests

- **Scope:** 複数ブラウザ、競合、不正イベント、切断
- **Dependencies:** 17, 18, 19, 20, 21, 22
- **Acceptance Criteria:**
  - [ ] 主要な正常・異常系がCIで再現可能
  - [ ] 共通Definition of Doneを満たす
- **Testing:** Vitest・Playwright一式
- **Labels:** `priority:P0`, `security`

#### I-24: Validate load, privacy and operational safeguards

- **Scope:** 負荷、Hibernation、ログ、使用量、停止
- **Dependencies:** 23
- **Acceptance Criteria:**
  - [ ] 負荷試験結果・制限値・本文非保存確認・緊急停止手順を記録する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 複数ペア・最大接続・復元・ログ監査
- **Labels:** `priority:P0`, `security`

### Milestone 5 — AI Native & Customization (4 Issues)

#### I-25: Implement configurable branding and theme system

- **Scope:** 名称、配色、ロゴ、文言、制限値の設定
- **Dependencies:** 05, 17
- **Acceptance Criteria:**
  - [ ] 設定変更だけで別ブランドへ変更でき、制限値が検証される
  - [ ] 共通Definition of Doneを満たす
- **Testing:** テーマ切替・不正設定テスト
- **Labels:** `priority:P0`, `skills`

#### I-26: Create setup and customization Agent Skills

- **Scope:** セットアップ、テーマ変更、ローカル動作確認
- **Dependencies:** 04, 25
- **Acceptance Criteria:**
  - [ ] 新規cloneでSkillsに従って起動・ブランド変更できる
  - [ ] 共通Definition of Doneを満たす
- **Testing:** クリーン環境での手順再現
- **Labels:** `priority:P0`, `skills`

#### I-27: Create deployment and security-review Agent Skills

- **Scope:** Cloudflare認証、Secrets、公開前確認、安全性レビュー
- **Dependencies:** 19, 20, 21, 22, 25
- **Acceptance Criteria:**
  - [ ] 有料変更や公開デプロイを無断で行わず、Secretsを出力しない
  - [ ] 共通Definition of Doneを満たす
- **Testing:** Skillレビュー・異常設定の検出テスト
- **Labels:** `priority:P0`, `skills`

#### I-28: Implement reproducible deployment workflow

- **Scope:** Wrangler、環境設定、初回デプロイ、停止
- **Dependencies:** 02, 24, 26, 27
- **Acceptance Criteria:**
  - [ ] 新規Cloudflare環境で再現でき、停止・削除手順がある
  - [ ] 共通Definition of Doneを満たす
- **Testing:** アクセス制限した実環境で疎通・削除確認
- **Labels:** `priority:P0`, `skills`

### Milestone 6 — OSS Release (2 Issues)

#### I-29: Prepare OSS documentation and repository policies

- **Scope:** 日英README、LICENSE、SECURITY、CONTRIBUTING、運用・法務注意
- **Dependencies:** 24, 25, 26, 27, 28
- **Acceptance Criteria:**
  - [ ] 第三者が手順を再現でき、運営責任・制約・通報方針が明記されている
  - [ ] 共通Definition of Doneを満たす
- **Testing:** リンク・手順・ライセンス確認
- **Labels:** `priority:P0`, `release`

#### I-30: Record demo GIF and publish v0.1.0

- **Scope:** 実通信の録画、README、リリースノート、Release
- **Dependencies:** 23, 24, 28, 29
- **Acceptance Criteria:**
  - [ ] 独立ブラウザで動くGIFを掲載し、OSS公開ゲート通過後にタグ・Releaseを作成する。不要な検証環境だけを停止する
  - [ ] 共通Definition of Doneを満たす
- **Testing:** 最終スモーク・公開内容・検証リソース確認
- **Labels:** `priority:P0`, `release`

### Milestone 7 — Production & Nonprofit Operations (6 Issues)

#### I-31: Confirm legal requirements and publish service policies

- **Scope:** 完全非営利（広告・課金・寄付・アフィリエイトなし）の実態、電気通信事業法・出会い系サイト規制法等の適用を管轄総合通信局・警察等へ確認。利用規約、プライバシーポリシー、年齢方針、禁止事項、連絡先、通報方針を整備する。年齢属性はマッチングに使用しない。必要な年齢確認方式は法務判断に従う。
- **Dependencies:** 03, 21
- **Acceptance Criteria:**
  - [ ] 行政確認結果と必要な届出・対応を記録し、必要な手続きが完了している
  - [ ] 年齢方針と未成年保護策、通信の秘密・保存データ・削除・委託先の扱いが明確
  - [ ] 規約・プライバシー・問い合わせ導線をUIから確認できる
- **Testing:** 文書・UI・設定の整合性レビュー。AIが適法と断定しない。
- **Labels:** `priority:P0`, `legal`, `production`

#### I-32: Configure production and restricted staging environments

- **Scope:** Worker環境分離、独立DO namespace、Turnstile、Secrets、カスタムドメイン（所有者が指定）、HTTPS、最小権限CI、ロールバック。stagingはアクセス制限。本番は初期状態で新規接続停止。
- **Dependencies:** 02, 19, 22, 28
- **Acceptance Criteria:**
  - [ ] stagingと本番のデータ・Secrets・Bindingsが混在しない
  - [ ] stagingの外部アクセスが制限され、本番は明示承認なしで開放されない
  - [ ] デプロイ・ロールバック手順を実環境で検証する
- **Testing:** 環境分離、疎通、権限、ロールバック
- **Labels:** `priority:P0`, `production`, `infrastructure`

#### I-33: Implement moderation and abuse response workflow

- **Scope:** 通報受付、運営者認可、証拠の最小化、TTL・削除、対応フロー、再発対策、緊急停止。通報本文は明示同意された範囲のみ。利用者間の個人情報交換・勧誘・性的搾取・嫌がらせ等への対応を定義する。
- **Dependencies:** 21, 31
- **Acceptance Criteria:**
  - [ ] 運営者のみが通報を確認でき、アクセス・削除・期限切れを検証できる
  - [ ] 対応担当と対応可能時間、停止判断、重大事案の扱いが文書化される
  - [ ] 対応不能時はサービスを停止できる。匿名セッション制限の回避可能性を明示する
- **Testing:** 不正アクセス、通報濫用、TTL、停止訓練
- **Labels:** `priority:P0`, `security`, `production`

#### I-34: Configure privacy-preserving monitoring and cost safeguards

- **Scope:** 死活・エラー・接続数・拒否数・DO使用量・無料枠監視、通知先、負荷上限、予算・停止条件を決定。ログに会話本文やCookieを残さない。Cloudflare側ログ設定もレビュー。
- **Dependencies:** 20, 24, 32
- **Acceptance Criteria:**
  - [ ] 通知と緊急停止がテストされ、担当者が確認可能
  - [ ] Free枠と実測値の照合、上限到達時の動作と手順が記録される
  - [ ] 監視や予算通知が請求額のハードキャップではないことを明記
- **Testing:** 閾値、通知、ログ監査、異常負荷シナリオ
- **Labels:** `priority:P0`, `production`, `observability`

#### I-35: Validate production readiness and incident response

- **Scope:** 本番同等環境のE2E、負荷、Hibernation、モデレーション、停止・復旧、運用レビュー。名称重複・商標確認も公開前に実施。
- **Dependencies:** 23, 24, 31, 32, 33, 34
- **Acceptance Criteria:**
  - [ ] 全公開ゲートを証跡付きで確認し、重大未解決リスクがない
  - [ ] 運営者が停止・復旧・通報対応を実行できる
  - [ ] 未確定の年齢・法務・費用判断が残っていれば公開不可とする
- **Testing:** 本番同等スモーク、停止訓練、法務・運用チェック
- **Labels:** `priority:P0`, `production`, `qa`

#### I-36: Launch chatpop nonprofit service and verify public access

- **Scope:** 運営者の明示承認後のみ本番接続を開放し、URL・規約・通報・OSS導線を確認。READMEとデモGIF・リリースノートを更新。
- **Dependencies:** 30, 35
- **Acceptance Criteria:**
  - [ ] 運営者の公開承認が記録されている
  - [ ] 2つの独立ブラウザで本番スモーク成功、通報・緊急停止が利用可能
  - [ ] 広告・課金・アフィリエイトなし。運用責任者が監視を確認
- **Testing:** 公開後の疎通と安全機能確認。不具合時は停止またはロールバック。
- **Labels:** `priority:P0`, `production`, `release`

### 10.1 共通Definition of Done

- [ ] ScopeとAcceptance Criteriaを満たす
- [ ] 関連する正常系・異常系のテストを追加し、CIが成功する
- [ ] Lint、Format、Type Check、Buildが成功する
- [ ] 秘密情報・チャット本文をログに出力しない
- [ ] 必要な設計文書・設定例を更新する
- [ ] Scope外の変更を混在させない

各Issueを原則1 PRとし、依存Issueが完了してから着手する。Issue番号は登録後に実番号へ置換する。

## 11. 実装順序・並行開発

```mermaid
flowchart TD
    F[Foundation I-01〜05] --> B[Backend I-06〜12]
    F --> U[Frontend I-13〜17: mock]
    B --> C[Client integration I-18]
    U --> C
    C --> S[Security and QA I-19〜24]
    U --> T[Branding I-25]
    T --> A[Skills I-26〜27]
    S --> A
    A --> D[Deployment I-28]
    D --> R[Documentation I-29]
    R --> P[OSS Release I-30]
    S --> L[Production I-31〜35]
    P --> G[Public Launch I-36]
    L --> G
```

上図は大まかな流れ。正確な着手条件は各IssueのDependenciesを参照する。セキュリティは後付けせず、各機能の実装時から認可・検証を行う。

### 工数の目安（未検証）

| フェーズ | 営業日の目安 |
|---|---|
| Foundation | 1〜2日目 |
| Backend / Frontend（並行） | 2〜5日目 |
| Security / QA | 5〜8日目 |
| Skills / Deployment | 7〜9日目 |
| OSS Release | 9〜10日目 |

基本動作は3〜5日、OSS初期リリースは7〜10日を仮の目安とする。AI駆動開発を前提とするが、実測値ではなく、デザインや安全性検証の結果によって変動する。一般公開の時期は行政確認・運用準備に依存するため見積もらない。

## 12. Agent Skills

| Skill | 責務 |
|---|---|
| setup | 前提条件確認、依存導入、ローカル起動 |
| customize | サービス名、配色、ロゴ、文言、設定変更 |
| deploy | Cloudflare認証、Secrets、デプロイ、疎通、停止手順 |
| security-review | 設定、認可、ログ、制限、公開前の安全性確認 |

```bash
git clone <repository-url>
cd chatpop
claude
```

利用者への指示例：

```text
サービス名を変更し、テーマを好みの配色にして、ローカルで動作確認して。
CloudflareのFreeプランを前提にデプロイ手順を案内して。
```

Skillsは公開範囲、費用、認証を確認する。有料プラン変更や公開デプロイを無断で実施しない。Secretsをコミット・ログ出力しない。

## 13. テスト戦略

| テスト | 対象 | ツール |
|---|---|---|
| Unit | マッチング、スキーマ、状態遷移 | Vitest |
| Integration | Worker、DO、WebSocket | Cloudflare Workers Vitest integration |
| E2E | 独立ブラウザ間の通信 | Playwright |
| Security | 認可、Origin、XSS、制限、不正イベント | Vitest / Playwright |
| Load | 同時接続、待機、メッセージ | k6等 |
| Deployment | クリーン環境への構築 | Wrangler |

リリース前に複数ペア間の配送隔離、マッチング競合、切断、Hibernation、異常フレーム、本文非保存、構築再現性を検証する。ローカルエミュレーションだけでHibernationの本番動作を保証せず、アクセス制限したCloudflare環境でも確認する。

## 14. リリースチェックリスト

- [ ] ローカルで2ブラウザ間の通信が成立する
- [ ] Cloudflare上のアクセス制限環境で動作する
- [ ] ドパガキ系UI・モバイル対応・Reduced Motionが完成する
- [ ] マッチング・切断・競合・隔離テストが成功する
- [ ] Bot対策・接続制限・通報・ブロックが動作する
- [ ] 通常のメッセージ本文が永続保存されないことを確認する
- [ ] Agent Skillsで構築・カスタマイズできる
- [ ] 第三者によるデプロイ手順の再現性を確認する
- [ ] README日英版、ライセンス、SECURITY.md、運用文書が完成する
- [x] 運営者がGitHub Private Vulnerability Reportingを有効化する（SECURITY.mdの唯一の報告経路、2026-12-12有効化。公開後も維持する）
- [ ] 独立した2ブラウザで実際に送受信するGIFをREADMEへ掲載する
- [ ] 不要な検証リソースを削除する（本番は対象外）
- [ ] 一般公開前にI-31〜36を完了し運営者の明示承認を得る
- [ ] GitHub Release v0.1.0を公開する

### デモGIF

10〜15秒程度を目安に、トップ → 待機 → マッチング成立 → 双方向メッセージ → 終了・再検索を撮影する。2ブラウザを並べ、実通信であることを示す。架空の会話を使用し、実ユーザーの会話やSecretsは映さない。

## 15. コスト・運用

- Freeプランを基本とし、SQLite-backed Durable Objectsを使用する。
- Hibernationでアイドル時の実行時間消費を抑える。
- リクエスト、DO実行時間、ストレージ、接続数の実測値と現行の無料枠を照合する。
- 無料枠内での稼働や請求額の上限を保証しない。
- 本番は完全非営利運用とし、公開前に費用・監視・通報対応・停止手順を確認する。検証環境はアクセス制限する。

## 16. 参考資料

- [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/)
- [Durable Objects](https://developers.cloudflare.com/durable-objects/)
- [WebSockets in Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
- [Durable Objects Pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Durable Objects Limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- [Turnstile server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
- [Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
- [Workers Testing](https://developers.cloudflare.com/workers/testing/)
- [Cloudflare chat demo](https://github.com/cloudflare/workers-chat-demo)

## 17. 未確定事項・設計判断

| 項目 | 状態 |
|---|---|
| 正式名称・ロゴ・キャラクター | chatpop確定、SVG初期案同梱、キャラクター未確定 |
| 最終デザイン | Soft Pop 04確定、詳細画面はレビュー対象 |
| MITライセンス | 決定（運営者承認 2026-12-12、I-29。著作権表示は「chatpop contributors」） |
| 単一Coordinator DO | MVP設計、上限100接続でローカル検証済み（I-24）、Cloudflare上の計測はI-35 |
| 通報データの内容・保持期間・管理手順 | I-21で確定 |
| 接続上限・レート制限 | I-24で根拠付きで確定（`docs/operations.md`） |
| 公開運営時の利用年齢・法令対応 | 運営者が行政機関に確認し、I-31で記録する |
| 依存ライブラリのバージョン | I-01で互換性を確認 |
| GitHub Issue・Milestone | 未登録（本書は計画） |
| 実装・デプロイ・負荷試験 | 実装・ローカル負荷試験済み、デプロイ・本番環境の負荷試験は未実施 |

本計画は既存計画をchatpopの確定方針・Soft Pop・一般公開ゲートに合わせて更新したもの。公式資料のリンクは参照先として掲載しており、この文書作成時に再検証していない。

## 18. 結論

ドパガキ系UI、Cloudflare完結の構成、Agent Skillsによるカスタマイズ体験を優先する。7 Milestones・36 Issuesで開発し、実動作GIFとともにOSSとして公開する。一般公開はI-31〜36のゲートを満たし、運営者が承認してから開始する。
