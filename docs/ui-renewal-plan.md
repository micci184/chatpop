# chatpop UI renewal — Claude Code Issue登録指示

対象: micci184/chatpop（既存リポジトリ）。旧実装計画のデザイン節のみ本書と design-guidelines.md で上書きする。完全非営利・広告なし・OSS・Cloudflare構成・既存セキュリティ要件は維持。時間制限・二択・オンライン人数・Live Typingは未確定（リアクションは POP Reactions として別途承認: docs/pop-reactions-plan.md）、音声・画像・動画は対象外。

## 今回の作業
Issue登録のみ。実装、コミット、PR、デプロイ、既存Issueの無断クローズは行わない。git remote -v / gh auth status / gh repo view で対象確認。既存main・作業ブランチ・Issue（closed含む）・Milestone・ラベル・デザイン関連ファイルを確認し、旧I-05/I-13〜18/I-25/I-29等との重複を調査。重複する未完了Issueは内容の差分を追記して再利用、完了済みなら変更用の新Issueを作成。計画IDはGitHub実番号と区別。依存は実リンクへ変換。既存の進捗や本文を壊さない。必要なら UI Renewal milestone を作成。件数は既存Issueと照合後に確定する。

## Issue候補

### UI-01 Brand assets and semantic tokens
Scope: logo、暗背景ロゴ、favicon、OGP、既存テーマ・branding設定・CSS変数の統合。旧ピンク・紫の参照を調査し、機能上必要な色を除き置換。既存の設定によるカスタマイズ性は維持。
Acceptance: 全画面で統一色、SVG表示崩れなし、favicon 16/32/48pxで判別可能、OGPメタデータ更新、旧色残存チェック。画像内の未実装機能を広告しない。
Testing: asset load、contrast、既存themeテスト、build。

### UI-02 Refresh landing and matching screens
Depends: UI-01。
Scope: ロゴ、余白、見出し、CTA（Acid Green背景・チャコール文字）、待機モーション、キャンセル。既存同意・Turnstile・状態遷移を維持。
Acceptance: 参考画像の方向性、正確な状態文言、架空オンライン数なし、低速/失敗/待機状態、320/390/768/1440pxで表示確認。
Testing: 既存client test、キーボード、reduced motion、スクリーンショット。

### UI-03 Refresh chat interface
Depends: UI-01。
Scope: 吹き出し、ヘッダー、入力中、入力欄、送信状態、終了・通報導線。WebSocketプロトコル変更なし。
Acceptance: 左右と色で送受信区別、黒文字、IME、長文、スクロール、モバイルキーボード、既存エラー・通報動作を維持。未承認機能のダミーボタンなし。
Testing: client test、2ブラウザE2E、iOS Safari/Android Chromeで入力確認（未実施なら明記）。

### UI-04 Refresh ended, error and legal screens
Depends: UI-01。
Scope: 終了、切断、混雑、エラー、規約・プライバシー画面を統一。法的文言の変更なし。
Acceptance: 再検索・戻る・通報の操作維持、状態は文字でも識別、フォーカス移動、レスポンシブ対応。
Testing: 異常系、キーボード、既存client test。

### UI-05 Accessibility and visual regression
Depends: UI-02, UI-03, UI-04。
Scope: WCAG 2.2 AA目標の検証、axe、手動確認、視覚差分。視覚・機能回帰修正。
Acceptance: 通常文字4.5:1以上、必要な非テキストUI3:1以上、色のみの情報なし、200%拡大、320pxリフロー、focus、reduced motion、スクリーンリーダー、全状態の比較画像。未検証項目は報告し適合を断定しない。
Testing: lint、format、typecheck、test、build、既存CIとE2E。

### UI-06 Update documentation and demo
Depends: UI-05。
Scope: README、設計・Agent Skillsの旧テーマ記述更新、実動作GIF、素材の利用・ライセンス記述。
Acceptance: 画像と実装の整合、架空の動作や数値なし、公開前ゲートは維持、第三者がテーマ変更可能。
Testing: リンク・アセット確認、実通信によるデモ検証。

## 別Issue候補（今回は登録しない）
3〜5分の会話上限、二択ゲーム、オンライン人数、Live Typing。POPリアクションは承認済みで docs/pop-reactions-plan.md と Milestone「POP Reactions」で扱う。ほかは運営者が仕様を承認した後に別途設計する。特に時間制限はサーバーの期限管理、終了競合、アクセシビリティ、通報機能への影響を評価する。

## 共通の受入条件（2026-12-12 追記）
ui-reference.pngを完成イメージとし、各画面IssueでPlaywrightによる実画面スクリーンショット（390px・1440px）を参考画像と並べて比較し、レイアウト・文字・余白・形状・情報階層の差分を修正してからPRに添付する。#70〜#75はpriority:P0で、この順に進める。本番公開前の法務・セキュリティ・運用要件（#29〜#36）は維持する。

## 共通DoD
Scope/Out of Scope/Dependencies/Acceptance Criteria/Testing/DoDを各Issueに記載。既存コードとテストを尊重し、新規依存は必要性を明示。セキュリティ・法務・コスト制約は緩和しない。各Issueはレビュー可能な単位にする。

## 報告
新規・再利用Issue、実番号、URL、依存関係、推奨順序、既存計画との矛盾、未確定事項、失敗を報告。今回は実装しない。
