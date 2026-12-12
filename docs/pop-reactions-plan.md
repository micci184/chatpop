# chatpop POP Reactions — 設計・実装計画

状態: サーバー（#82）とボタン・演出（#83）を実装済み。読み上げと受信表示の設定（#84）、検証と文書（#85）が残る。運営者の承認を受けて追加する機能で、UI Renewal（#74・#75）の完了後に着手する。
GitHub Milestone「POP Reactions」で管理し、REACT-01〜04は計画IDであってGitHubのIssue番号ではない（対応表は §12）。
この文書は実装前の設計であり、実装後は `docs/protocol.md`・`docs/architecture.md`・`docs/threat-model.md`・
`docs/design-guidelines.md` が正となる（REACT-01・REACT-04で反映する）。

## 1. 目的

- 文字を打たずに、ワンタップで相手に反応を伝える。匿名チャットの心理的なハードルを下げる。
- Acid Greenのブランドと一貫した、chatpop独自の軽い遊び心として作る。
- メッセージ単位のリアクションではなく、チャット全体に向けた一時的なイベント（Google Meetのリアクションに近い）。

## 2. リアクションの種類

| ID | 表示名（ja / en） | アイコン（Lucide） | 意味 |
|---|---|---|---|
| `good` | Good / Good | `ThumbsUp` | 肯定・共感 |
| `heart` | Heart / Heart | `Heart` | 好意的な反応（恋愛的な演出はしない） |
| `laugh` | Laugh / Laugh | `Laugh` | 笑い・面白い |
| `celebrate` | Celebrate / Celebrate | `PartyPopper` | 祝福・お祝い |
| `pop` | POP / POP | `Zap` | 驚き・盛り上がり |

- 2026-12-13 の運営者の指示で3種類から5種類に拡張した（`laugh`・`celebrate` を追加。実装は REACT-05、
  全体計画は [feature-expansion-plan.md](feature-expansion-plan.md) §9）。#82・#83 は3種類で実装済み。
- IDは言語に依存しない固定値で、`src/shared/schemas` の `z.enum(REACTIONS)` だけを正とする。
- アイコンはアウトライン（塗りなし）。絵文字・画像素材・独自アイコンは使わない。
- 既存のチャット用アイコン（`src/client/features/chat/icons.tsx`）は塗りのインラインSVGで、同等品はない。
  実装計画 §3 は Icons に Lucide を挙げており、運営者の決定どおり REACT-02で `lucide-react` を **固定バージョン** で追加する
  （ISCライセンス。名前付きimportの3アイコンだけがバンドルに入る。`docs/dependencies.md` と `docs/licenses.md` に記録し、
  ビルド前後のJSサイズ差をPRに記載する）。既存アイコンのLucide置換は対象外。

## 3. デザイン

色はすべて既存のセマンティックトークン（CSSカスタムプロパティ）で指定し、コンポーネントにカラーコードを書かない。

| 用途 | 指示書の名前 | トークン（`public/assets/theme.css`） |
|---|---|---|
| アイコン（線） | Ink | `primary`（`text-primary`） |
| ボタン通常時の背景 | Surface（グレー） | `accent`（`bg-accent`）。トークンの `surface` はオフホワイトなので使わない |
| ホバー・押下・浮上する円 | Brand（Acid Green） | `brand`（`bg-brand`）、線は `on-brand` |
| 無効時 | — | 既存の `disabled` 表現（透明度）＋文言。色だけで状態を伝えない |
| フォーカス | — | 既存の `focus`（3pxのアウトライン） |

コントラスト: アイコンと背景は `primary`/`accent` 12.95:1、`on-brand`/`brand` 13.49:1（非テキスト3:1を満たす）。
グレーやライムの円は背景との境界にならない（`accent`/`background` 1.15:1）が、ボタンの識別はアイコン自体と
アクセシブルな名称で行うので問題ない（`docs/design-tokens.md` の規則どおり、円の塗りを唯一の手がかりにしない）。

- アイコン 24px、`strokeWidth` 1.8、正円の背景。ボタン 44〜48px（タップ領域は44×44px以上）、間隔12〜16px。
- 浮上する演出は48〜56pxのBrandの円に、Inkのアウトラインアイコン。
- 使わない: 絵文字、塗りつぶしアイコン、リアクションごとの個別色（赤・ピンクなど）、グラデーション、強い影、
  グラスモーフィズム、カード、追加のバースト装飾、紙吹雪、全画面の演出、点滅、効果音、振動。

### 配置

- 入力欄（Composer）のすぐ上に、5つのボタン（Good / Heart / Laugh / Celebrate / POP の順）を横一列で並べる。入力欄・送信ボタンの位置と大きさは変えない。
- 320pxでも横スクロールを出さない（3×48px＋2×12px＝168pxなので収まる）。
- ボタンは `onPointerDown` で `preventDefault` し、入力欄のフォーカス（＝ソフトウェアキーボード）を奪わない。
  キーボード操作（Tab・Enter・Space）では通常どおりフォーカスが移る。
- PCでは `title` ではなく、フォーカス・ホバーで出る簡素なツールチップ（文言は i18n）。モバイルはホバーを前提にしない。
  アクセシブルな名称は `aria-label`（例: 「Goodを送る」/「Send Good」）。

## 4. アニメーション

- 描画はメッセージ一覧（スクロール領域）の上に重ねた `position: absolute` / `pointer-events: none` /
  `overflow: hidden` のレイヤーで行う。スクロール領域の中には入れないので、スクロール位置・レイアウトに影響しない。
- 基本位置は右下付近。同時表示中の要素は横方向に少しずらす（例: 0・−24・+24px の決まった順。乱数は不要）。
- CSSの `@keyframes` で `transform`・`opacity` だけを動かす。アニメーションライブラリは追加しない
  （`src/client/features/matching/matching.css` と同じく機能ごとのCSSに置く）。

| ID | 出現 | 移動 | 消え方 | 時間 |
|---|---|---|---|---|
| `good` | 軽いバウンス（scale 0.6→1.08→1） | 上へ浮上 | 後半でフェード | 1,500ms |
| `heart` | ゆるい拡大縮小（1→1.06→1） | 上へ浮上 | 後半でフェード | 1,500ms |
| `laugh` | 左右に軽く揺れる（±8°程度、2往復まで） | 上へ浮上 | 後半でフェード | 1,500ms |
| `celebrate` | 軽く回転しながら弾む（−12°→0°、scale 0.6→1.08→1） | 上へ浮上 | 後半でフェード | 1,500ms |
| `pop` | 短く弾ける（scale 0.4→1.15→1、やや速い） | 少し速く浮上 | 後半でフェード | 1,300ms |

- 終了は `animationend` と、念のための上限タイマー（時間＋200ms）で要素を外す。どちらか先に来た方で1回だけ消す。
- **Reduced Motion**（既存の `useReducedMotion`）では浮上・拡大をせず、定位置で短いフェード（約600ms）にする。
- 1つの演出の追加・削除で再レンダリングするのはオーバーレイだけにする（メッセージ一覧を再描画しない）。

## 5. 動作の流れ

1. 利用者がボタンを押す。クライアントは送信可能か（§7）を確認し、`clientReactionId`（UUID）を付けて送る。
2. サーバーが §6 の順で検証する。受理すると、相手に `chat.reaction`、送信者に `chat.reacted`（ACK）を送る。
3. 送信者はACK（`chat.reacted`）を受けてから演出を出す。拒否されたものは演出しない。
4. 受信者は `chat.reaction` を受けて演出を出す（受信表示が有効なときだけ）。
5. 重複防止: 送信者は `clientReactionId`、受信者はサーバーが付ける `reactionId` を、現在のマッチの間だけ
   小さな上限付き集合（直近32件）で覚え、同じIDは二度描画しない。マッチが変わると集合は捨てる。

楽観的に押した瞬間に演出しない理由: 拒否（レート制限・チャット終了）されたリアクションが送信者側だけに見えるのを避けるため。
ACKは通常数十msで届くので体感の遅れは小さい。

## 6. WebSocketプロトコル（REACT-01で確定・`docs/protocol.md` に反映）

既存の命名（`chat.block`→`chat.blocked`、`chat.report`→`chat.reported`、相手には名詞形）に合わせる。

| 方向 | `type` | ペイロード（`v`・`type` 以外） |
|---|---|---|
| C→S | `chat.react` | `matchId`、`clientReactionId`（`clientMsgId` と同じ形式。UUIDを推奨）、`reaction`（`good \| heart \| laugh \| celebrate \| pop`） |
| S→送信者 | `chat.reacted` | `matchId`、`clientReactionId`、`reaction`、`sentAt` |
| S→相手 | `chat.reaction` | `matchId`、`reactionId`（サーバーが生成するUUID）、`reaction`、`sentAt` |

```json
{ "v": 3, "type": "chat.react", "matchId": "…", "clientReactionId": "…", "reaction": "good" }
```

- スキーマはすべて `z.strictObject`。`reaction` は enum のみで、任意文字列・HTML・SVG・URLは `invalid_event`。
- 相手には `clientReactionId` を渡さない（クライアントが選んだ値を相手に届ける抜け道にしない）。
- 認可の順序は既存の §5 と同じ:
  1. マッチ対象のイベント: `MATCHED` の現在の `matchId` のみ。`ENDED`（`lastMatchId`）は対象にしない。違えば `stale_match`。
  2. レート制限（§7）を超えれば `rate_limited` + `retryAfterMs`（`rejected: "chat.react"`）。配送しない。
  3. 相手の接続が閉じかけ・読めない場合は `chat.send` と同じく `stale_match` で配送しない。
- 配送先は常にサーバーのマッチ情報（`partnerSessionId`）から決める。クライアントは宛先を指定できない。
- ブロック・退出・切断で `ENDED` になった後の `chat.react` は `stale_match`。`chat.ended` の後に `chat.reaction` は届かない。
- `chat.react` を受理しても、メッセージ・入力中表示の状態や制限には影響しない（カウンターは別）。
- ワイヤ形式の変更なので `PROTOCOL_VERSION` を 2 から 3 に上げる（§16 で決定）。
- エラー応答の新しいコードは作らない（`stale_match`・`invalid_event`・`rate_limited` を再利用）。

## 7. 連打・荒らし対策

### 設定値（暫定・`src/config/limits.ts` の `LIMITS` に集約し `LimitsSchema` で検証）

| キー | 初期値 | 意味 |
|---|---|---|
| `reactionMinIntervalMs` | 700 | 同一セッションの受理済みリアクションの最短間隔 |
| `reactionIntervalToleranceMs` | 200 | 通信の揺らぎの許容幅。サーバーは 500 ms から受理する（拒否は違反に数えるため）。クライアントは 700 ms 待つ |
| `reactionRate` | `{ count: 5, windowMs: 10_000 }` | 任意の連続10秒（スライディングウィンドウ）で5回まで |
| `reactionMaxConcurrent` | 3 | クライアントの同時描画数（送受信の合計） |
| `reactionAnimationMs` | 1,500（1,200〜1,600で検証） | 演出の長さの上限 |

- `LimitsSchema` の相互チェックに加える: `reactionMinIntervalMs × reactionRate.count ≤ reactionRate.windowMs`、
  フレーム予算（`frameRate`）の最悪ケースの計算にリアクション分を含める。
- 効果音・振動・自動再送はなし。

### サーバー（Coordinator DO）

- セッション単位（内部 `sessionId`）。全種類で**共通**の1つの制限なので、アイコンを交互に押しても回避できない。
- `SessionLimitState` に `reactions: number[]`（受理した時刻だけ、最大 `reactionRate.count` 件、古い順）を追加する。
  既存の `sends`・`reports` と同じ仕組みで、接続中はアタッチメント（Hibernation後も保持）、接続の間は `LimitStore`
  （DO SQLite）に入るため、再読み込み・別タブ・再接続でリセットされない。既存データとの互換のため `.default([])`。
- 種類（good / heart / pop）は保存しない。時刻だけで最短間隔と回数の両方を判定できる。
- 受理されたリアクションだけを数える（`chat.send` と同じ）。拒否はフレーム予算と違反カウントに入る。
  既存の `violationRate`（60秒で30回）により、制限を無視して送り続ける改造クライアントは `4008` で切断される。
- 既存の `errorReplyRate` により、不正なイベントへのエラー応答は増えすぎない。ログは既存の固定カテゴリのみで、
  リアクション内容・種類・IDはログに出さない。
- DOストレージへの書き込みは増やさない（アタッチメントの更新は `chat.send` と同じ。`LimitStore` への保存は切断時のみ）。

### クライアント

- 最短間隔の間と、直近10秒で上限に達している間はボタンを無効化する（`aria-disabled` と見た目。理由は控えめな文言で伝える）。
  サーバーが `rate_limited` を返したときも同じ表示にし、`retryAfterMs` 後に戻す。
- 切断中・再接続中・`MATCHED` 以外ではボタンを出さない（または無効化）。切断前に押したものを再送しない。
- 同時描画は送受信合計で3つまで。超えた分は**捨てる**（キューに貯めない）。
- チャット終了・アンマウントで演出・タイマーをすべて破棄する。
- リアクションの制限でメッセージ送信を止めない。

## 8. プライバシー

- リアクションは一時的なイベント。チャット履歴（`chatState` のメッセージ）・アタッチメント・ストレージ・ログに種類やIDを残さない。
- 例外はレート制限に必要な受理時刻の配列（§7）のみ。既存の `LimitStore` の保持期限（セッション期限）と同じに消える。
- ランキング・ポイント・累計数・分析はなし。終了後の未配送リアクションを保存・再配送しない。
- 受信表示の設定はブラウザに保存しない（§16 で決定）。

## 9. アクセシビリティ（WCAG 2.2 AA）

- ボタン: 実際の `<button>`、`aria-label`、フォーカスリング、44×44px以上、色だけで状態を伝えない（無効時は文言も）。
- 演出の要素は `aria-hidden`。読み上げは既存の `ChatAnnouncer`（polite）経由で
  「相手のリアクション: Good」を出し、連続した場合はまとめる（例: 3秒に1回まで、最新のみ）。自分の送信は読み上げない
  （押したボタンで分かるため）。メッセージの読み上げを妨げないよう、メッセージがある場合はそちらを優先する。
- Reduced Motion は §4。
- 受信リアクションの表示ON/OFFを、チャット画面の既存メニュー（`ChatHeader` の「…」）に置く。OFFにすると受信の演出と
  読み上げをどちらも止める。送信は引き続き可能。トップ画面には設定を足さない。

## 10. 多言語化

- 既存の `src/client/i18n/locale.ts`（`Localized<T>`・`useCopy`）に合わせ、`src/client/features/reactions/copy.ts` に
  ja / en を置く。韓国語・中国語は `LOCALES` と各 `_I18N` に追加すれば対応できる構成のまま。
- 対象: リアクション名、ツールチップ、アクセシブルな名称、制限中の文言、表示設定、読み上げ。外部の翻訳APIは使わない。

## 11. インフラ・パフォーマンス

- 既存のWorkers・Coordinator DO・WebSocket Hibernationのみ。外部DB・外部API・CDN・ポーリングは追加しない。
- 1リアクションは「受信1フレーム＋送信2フレーム」で、`chat.send` と同等。最大でもセッションあたり10秒に5回。
- DOの起動はWebSocketメッセージで既に起きる分だけ。ストレージ書き込み・アラームは増やさない。
- クライアントはオーバーレイだけを再描画し、要素・タイマーは演出終了で必ず破棄する（長時間でもメモリが増え続けない）。

## 12. Issue分割と依存関係

| 計画ID | Issue | タイトル | 依存 |
|---|---|---|---|
| REACT-01 | #82 | Implement POP reaction protocol and server-side relay | 既存の基盤（#7・#9・#10・#20・#21・#80、いずれも完了） |
| REACT-02 | #83 | Implement reaction controls and animations | #82、#74（#70・#72は完了）。通信仕様確定後はモックで並行可。サーバー統合まで完了にしない |
| REACT-03 | #84 | Implement reaction accessibility and display preferences | #83、#80（i18n基盤・完了） |
| REACT-04 | #85 | Validate POP reactions and update documentation | #82・#83・#84、#75 |

推奨順: UI Renewal（#74 → #75）→ #82 → #83 → #84 → #85。ラベルは `priority:P1`（既存の P0 作業の後）、Milestone は「POP Reactions」。
基本的なアクセシビリティ（ボタン名・キーボード・フォーカス・Reduced Motion）はREACT-02から入れ、REACT-03に先送りしない。
初回リリース（#30 v0.1.0）に含めるかは運営者が決める（§16）。含める場合は #30 が #85 に依存する。

## 13. テスト

- 単体: スキーマ（正しい種別・不正な種別・余分なフィールド）、レート制限の純関数（最短間隔、スライディング10秒、
  境界値、種類をまたいだ共通カウント、時計の巻き戻し）、`LimitsSchema` の相互チェック、クライアントの重複防止・同時数上限・破棄。
- 統合（workerd）: 正しい相手だけに配送、他のマッチ・マッチ前・終了後・ブロック後の拒否、相手切断中の拒否、
  再接続・別タブ・Hibernation後も制限が続く、メッセージと並行して送れる、上限超過は配送されない、
  `chat.reaction` が `chat.ended` の後に来ない。
- E2E（Playwright・独立した2ブラウザコンテキスト）: 5種類の送受信、双方の表示、重複なし、連打、同時数上限、
  スクロール・入力・送信への影響なし、終了時の片付け、受信表示OFF、Reduced Motion、日本語・英語、320/375/390/768/1440px。
- 不正利用: 直接のWebSocket送信、不正な種別・マッチID、過剰送信、制限中の再接続、複数タブ、終了・ブロックとの競合。
- iOS Safari・Android Chromeの実機確認。できない場合は未検証として明記し、完了扱いにしない。

## 14. 共通の受入条件

- [ ] Good・Heart・Laugh・Celebrate・POPの5種類を送信できる
- [ ] Lucideのアウトラインアイコンを使い、サイズ・線幅・配色が揃っている
- [ ] 絵文字や不要な画像素材を使っていない。Acid Greenの既存デザインと整合している
- [ ] 正しいチャット相手にのみ配送され、送信者・受信者の双方に演出が出る
- [ ] 同一イベントが重複描画されない
- [ ] 画面下部から上方向へ自然に浮上し、画面全体を覆わない
- [ ] サーバー側の送信間隔・回数制限が機能し、WebSocketを直接操作しても同一セッションの制限を回避できない
- [ ] 不正なリアクション種別、他のマッチへの送信が拒否される
- [ ] 同時アニメーション数が制限され、キューに無制限に貯まらない
- [ ] メッセージ入力・スクロール・送信を妨げない。終了後に演出やタイマーが残らない
- [ ] リアクション履歴が永続保存されない
- [ ] Reduced Motionが機能し、受信リアクションの表示を無効化できる
- [ ] キーボード・スクリーンリーダーに対応し、i18n基盤と整合している
- [ ] スマートフォン・PCの双方で動作し、既存のセキュリティ機能が維持されている
- [ ] 既存のCI・テストが成功し、PC・モバイルのスクリーンショットがある
- [ ] 未検証事項が明記されている

## 15. 対象外

絵文字リアクション、カスタム画像、追加購入、メッセージ単位のリアクション、履歴の保存、ランキング、
ポイント・実績・バッジ、効果音、振動、紙吹雪、全画面アニメーション、フレンド登録、外部サービス連携、新しいインフラ、
時間制限チャット、二択ゲーム、お題ガチャ、既存アイコンのLucide置換。

## 16. 運営者の判断

決定済み（2026-12-12）:

- **アイコン**: `lucide-react` を固定バージョンで追加する（#83）。
- **設定値**: §7 の暫定値（700ms・10秒に5回・同時3個・1,500ms）で実装し、負荷試験と操作感で調整する。
- **プロトコルのバージョン**: `PROTOCOL_VERSION` を 3 に上げる（#82、`docs/protocol.md` §10 の原則どおり）。
- **受信表示設定**: 保存しない。タブの間だけ有効で、閉じると表示ONに戻る。`localStorage` を使わないので
  プライバシーポリシーの変更は不要（#84）。

未決定:

1. **リリース範囲**: v0.1.0（#30）に含めるか、公開後の追加機能にするか。
