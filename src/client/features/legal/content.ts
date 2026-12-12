import { BRANDING } from "../../../config/branding";
import { LIMITS } from "../../../config/limits";
import { REPORT_REASON_LABELS, REPORT_REASONS } from "../safety/copy";
import { type LegalDocument, operatorTodo, p, ul } from "./document";
import { formatDuration } from "./duration";

/*
 * DRAFTS of the service policies for the operator's legal review (I-31). Every factual statement follows
 * what the code does (docs/architecture.md "Server-side state" and "Blocks and reports", ADR-002/007/008,
 * docs/operations.md §4, docs/threat-model.md). Numbers come from LIMITS, so the text cannot drift from
 * the server. Legal judgments and operator details are `operatorTodo(...)`; see docs/legal-review.md.
 * Do not add statements that the service complies with a law: that is the operator's conclusion to make.
 */

/** Session lifetime (`LIMITS.sessionTtlMs`), written exactly, e.g. "24時間". */
export const SESSION_TTL_TEXT = formatDuration(LIMITS.sessionTtlMs);
/** Report retention (`LIMITS.reportTtlMs`), written exactly, e.g. "30日". */
export const REPORT_TTL_TEXT = formatDuration(LIMITS.reportTtlMs);
/** The only cookie the service sets (src/server/session/cookie.ts; checked by tests/unit/client/legal.test.tsx). */
export const SESSION_COOKIE = "__Host-chatpop_session";

const name = BRANDING.name;

// Placeholders shared by several documents.
const OPERATOR = operatorTodo("operator-name", "運営者の名称（個人名を出すかどうかを含む）");
const CONTACT = operatorTodo("contact-channel", "お問い合わせ窓口（メールアドレスやフォームなど）");
const UPDATED = operatorTodo("effective-date", "制定日・最終改定日");

export const TERMS: LegalDocument = {
  path: "/terms",
  title: "利用規約",
  lead: [
    `この利用規約（以下「本規約」）は、`,
    OPERATOR,
    `（以下「運営者」）が提供する匿名チャットサービス「${name}」（以下「本サービス」）の利用条件を定めるものです。`,
  ],
  updated: ["制定・改定日: ", UPDATED],
  sections: [
    {
      id: "service",
      heading: "1. 本サービスについて",
      blocks: [
        p(
          "本サービスは、登録やログインなしで、ランダムに選ばれた相手と1対1でテキストの会話ができるサービスです。",
          "アカウントはなく、相手を選ぶこともできません。ニックネーム・年代・国や地域（都道府県・州などを含む）は任意で入力でき、入力したものだけが相手に表示されます。",
        ),
        p(
          "本サービスは非営利で運営しています。広告の掲載、課金、寄付の受付、アフィリエイトは行っていません。",
          operatorTodo(
            "nonprofit-status",
            "非営利運営の実態（運営費の負担方法など）の記載と、この記述が実態どおりかの確認",
          ),
        ),
      ],
    },
    {
      id: "consent",
      heading: "2. 本規約への同意",
      blocks: [
        p(
          "利用者は、トップページで本規約とプライバシーポリシーに同意したうえで本サービスを利用します。同意しない場合は利用できません。",
        ),
      ],
    },
    {
      id: "age",
      heading: "3. 年齢について",
      blocks: [
        p(
          "年代は任意で入力でき、相手に表示するためにだけ使い、マッチングには使用しません。20歳未満の年代は選択肢にありません。性別は入力させません。",
        ),
        p(
          operatorTodo(
            "age-policy",
            "利用できる年齢の条件、未成年者の利用についての方針（保護者の同意の要否を含む）と、必要な年齢確認の方式（法務判断に従う）",
          ),
        ),
      ],
    },
    {
      id: "prohibited",
      heading: "4. 禁止事項",
      blocks: [
        p("利用者は、本サービスで次の行為をしてはいけません。"),
        ul(
          ["法令や公序良俗に反する行為、犯罪にかかわる行為"],
          ["嫌がらせ、脅迫、誹謗中傷、差別的な発言など、相手を傷つける行為"],
          ["性的な内容の送信、性的な目的での勧誘"],
          ["子どもの安全を脅かす行為"],
          [
            "自分や他人の名前・連絡先・住所・SNSアカウントなどの個人を特定できる情報を送ること、または相手に求めること",
          ],
          ["実際に会うことや外部のサービスへの誘導を目的とした勧誘"],
          ["宣伝、営業、宗教・政治・マルチ商法などへの勧誘、スパム"],
          ["他人へのなりすまし"],
          [
            "自動化されたプログラムによる利用、本サービスの制限や認証を回避する行為、本サービスの運営を妨げる行為",
          ],
          [
            operatorTodo(
              "prohibited-additions",
              "法令の確認結果に応じて追加・修正する禁止事項（たとえば出会い系サイト規制法が適用される場合の記載）",
            ),
          ],
        ),
      ],
    },
    {
      id: "safety",
      heading: "5. ブロックと通報",
      blocks: [
        p(
          "利用者は、会話中または会話の終了直後に、相手をブロックまたは通報できます。",
          "ブロックした相手とは、ブロックした側の匿名セッションが続くあいだ（最長",
          `${SESSION_TTL_TEXT}）マッチしません。ブロックは匿名セッション単位のため、完全に防げるものではありません。`,
        ),
        p(
          "通報は運営者が状況を把握するための参考にするもので、内容が事実かどうかを確かめるものではありません。",
          "会話の本文は保存しないため、運営者は通報された会話の内容を確認できません。個別の対応結果はお知らせしません。",
          "通報で記録される情報と保存期間は、プライバシーポリシーに記載しています。",
        ),
        p(
          operatorTodo(
            "moderation-policy",
            "通報を受けた後の対応方針（確認の頻度、利用制限などの措置、関係機関への相談の基準）",
          ),
        ),
      ],
    },
    {
      id: "conversation",
      heading: "6. 会話の内容について",
      blocks: [
        p(
          "会話の内容は、利用者自身の責任で送信してください。本サービスのサーバーは会話の本文を保存しませんが、",
          "相手が画面を保存したり書き写したりすることは防げません。知られて困ることは送らないでください。",
        ),
        p("本サービスは、会話の内容や相手の発言の正確さ・安全性を保証しません。"),
      ],
    },
    {
      id: "suspension",
      heading: "7. サービスの停止・変更・終了",
      blocks: [
        p(
          "運営者は、障害、保守、利用の急増、不正な利用への対応などのため、予告なく本サービスの全部または一部を停止することがあります。",
          "停止したとき、進行中の会話は終了します。",
        ),
        p(
          "運営者は、本サービスの内容を変更し、または提供を終了することがあります。",
          operatorTodo("termination-notice", "終了するときの告知の方法と時期"),
        ),
      ],
    },
    {
      id: "liability",
      heading: "8. 免責",
      blocks: [
        p(
          operatorTodo(
            "liability",
            "運営者の責任の範囲と免責の内容（消費者契約法などの法令との関係を含む法務判断）",
          ),
        ),
      ],
    },
    {
      id: "changes",
      heading: "9. 本規約の変更",
      blocks: [
        p(
          "運営者は、本規約を変更することがあります。変更後の本規約は、このページに掲載した時点から適用します。",
          operatorTodo(
            "terms-change-procedure",
            "変更の告知方法と、変更が効力を持つ時期についての法務確認",
          ),
        ),
      ],
    },
    {
      id: "law",
      heading: "10. 準拠法・管轄",
      blocks: [p(operatorTodo("governing-law", "準拠法と管轄裁判所"))],
    },
    {
      id: "contact",
      heading: "11. お問い合わせ",
      blocks: [p("本規約についてのお問い合わせは、お問い合わせページの窓口までお寄せください。")],
    },
  ],
};

export const PRIVACY: LegalDocument = {
  path: "/privacy",
  title: "プライバシーポリシー",
  lead: [
    OPERATOR,
    `（以下「運営者」）は、匿名チャットサービス「${name}」（以下「本サービス」）で扱う情報について、次のとおり定めます。`,
    "本サービスは、名前・メールアドレス・電話番号などの登録を求めません。",
  ],
  updated: ["制定・改定日: ", UPDATED],
  sections: [
    {
      id: "not-collected",
      heading: "1. 保存しない情報",
      blocks: [
        ul(
          [
            "会話の本文: 相手に届けるためにサーバーのメモリ上で中継するだけで、保存もログへの記録もしません。運営者が会話を読む仕組みはありません。",
          ],
          ["「入力中」の表示: 相手に伝えるだけで、保存しません。"],
          ["メールアドレス、電話番号、本名、性別: 入力欄がなく、受け取りません。"],
          [
            "任意のプロフィール（ニックネーム、年代、国・地域、都道府県・州など）: 自己申告のものだけを使い、位置情報やIPアドレスから推測しません。相手を探している間だけサーバーのメモリ上に置き、マッチした相手に渡したら破棄します。保存もログへの記録もしません。",
          ],
          [
            "IPアドレスやブラウザの種類（ユーザーエージェント）: 本サービスのプログラムは保存もログへの記録もしません。ただし、下記「4. 外部のサービス」のとおり、インフラ事業者が処理することがあります。",
          ],
        ),
      ],
    },
    {
      id: "collected",
      heading: "2. 扱う情報と利用目的",
      blocks: [
        p("本サービスは、次の情報を、それぞれの目的のためにだけ扱います。"),
        ul(
          [
            `匿名セッション: 「はじめる」を押して確認を通ると、ランダムな内部ID・有効期限・改ざん防止の署名だけを含むCookie（${SESSION_COOKIE}）をブラウザに保存します。`,
            `目的は、接続しているのが同じ利用者かどうかを区別し、制限を適用することです。Cookieは${SESSION_TTL_TEXT}で無効になります。`,
            "サーバーはCookieそのものや、発行したセッションの一覧を保存しません。ただし、Cookieに含まれる内部IDは、下記の利用回数の制限・ブロック・通報の記録に、それぞれの保存期間のあいだ含まれます。",
          ],
          [
            "接続中の状態: 待機中・会話中などの状態、相手の内部ID、会話の内部IDを、接続しているあいだだけサーバーに保持し、接続が終わると消去します。",
          ],
          [
            "表示言語: 手動で選んだ表示言語だけを、お使いのブラウザ（localStorage）に保存します。相手を探すときは、同じ表示言語の相手を少し優先するための参考として、表示言語をサーバーに送ります。探している間だけサーバーのメモリ上に置き、相手には渡さず、保存もログへの記録もしません。",
          ],
          [
            "利用回数の制限の状態: 短時間の連続送信や連続した再接続などを防ぐため、回数と時刻（再び待機できるまでの待ち時間を含む）だけを内部IDに結びつけて扱います。",
            "接続中は接続の状態と一緒に保持し、接続が終わったときにまだ制限が続いている場合はサーバーに保存して、同じセッションの次の接続に引き継ぎます。",
            "保存した状態は、制限が不要になった時点（遅くともセッションの有効期限）で自動削除します。",
          ],
          [
            `ブロックの記録: ブロックした側とされた側の内部IDと日時を、ブロックした側のセッションの有効期限まで保存し、自動削除します。`,
            `1つのセッションにつき最大${LIMITS.blockMaxPerSession}件で、それを超えると、そのセッションのいちばん古いブロックと置き換えます。`,
          ],
          [
            `通報の記録: 通報が送信されたときだけ、通報の理由（${REPORT_REASONS.map((reason) => REPORT_REASON_LABELS[reason]).join("、")}のいずれか）、`,
            `どの会話についての通報か（会話の内部ID）、通報した側とされた側の内部ID、通報の日時と削除予定の日時、通報ごとにランダムに作る管理用のIDを保存し、${REPORT_TTL_TEXT}後に自動削除します。`,
            "会話の本文、自由記述、IPアドレスは含みません。保存件数には上限があり、上限に達すると古いものから置き換えます。",
          ],
        ),
        p(
          "内部IDはランダムに作られた値で、本サービスの外の情報とは結びつきません。",
          "ただし、同じ内部IDを含む記録どうしは、その記録が保存されているあいだ（通報の記録では最長",
          `${REPORT_TTL_TEXT}）、同じ利用者のものとして結びつけることができます。`,
        ),
      ],
    },
    {
      id: "access",
      heading: "3. 記録を見られる人",
      blocks: [
        p(
          "通報とブロックの記録を見ることができるのは、本サービスを運用するインフラ（Cloudflare）の運営者のアカウントで権限を持つ者だけです。",
          "本サービスには、これらの記録を表示する画面やAPIはありません。",
        ),
        p(operatorTodo("access-holders", "記録を閲覧する担当者の範囲と管理方法")),
      ],
    },
    {
      id: "third-parties",
      heading: "4. 外部のサービス",
      blocks: [
        p(
          "本サービスは、米国の Cloudflare, Inc. が提供する次のサービスを使って運用しています。",
          "これらのサービスでは、Cloudflare が自社のプライバシーポリシーに従って情報を処理します。",
        ),
        ul(
          [
            "Cloudflare Workers / Durable Objects（サーバーとデータの保管）: 通信はCloudflareのネットワークを経由するため、IPアドレスなどの接続情報がCloudflareで処理されます。",
            "本サービスでは、障害対応のためにインフラのログ機能を有効にしています。このログにはアクセス日時、URL、IPアドレスなどのリクエスト情報が含まれることがあります。",
            operatorTodo(
              "platform-logs",
              "インフラのログ機能で記録される項目と保存期間の確認、ログ機能を使い続けるかどうか",
            ),
          ],
          [
            "Cloudflare Turnstile（ロボットでないことの確認）: 「はじめる」を押したときに、Cloudflareの確認用スクリプトがブラウザで動作し、確認に必要な情報（ブラウザの情報など）がCloudflareに送られます。",
            "本サービスのサーバーは確認結果だけをCloudflareに問い合わせ、その際に利用者のIPアドレスは送りません。",
          ],
        ),
        p(
          "Cloudflareのプライバシーポリシー: https://www.cloudflare.com/privacypolicy/ 、Turnstileについて: https://www.cloudflare.com/turnstile-privacy-policy/",
          operatorTodo("third-party-links", "参照先の内容とリンク先の最新性の確認"),
        ),
        p(
          operatorTodo(
            "cross-border",
            "Cloudflare（米国）への情報の送信が個人情報保護法の「外国にある第三者への提供」や委託にあたるかの法務判断と、必要な記載",
          ),
        ),
        p(
          "本サービスは、広告、アクセス解析、SNSのボタンなど、ほかの外部サービスを使いません。フォントや画像は本サービス自身から配信しています。",
        ),
      ],
    },
    {
      id: "secrecy",
      heading: "5. 通信の秘密",
      blocks: [
        p(
          "運営者は、会話の内容を見たり、保存したり、第三者に提供したりしません。会話の本文はサーバーに保存されないため、運営者が後から確認することもできません。",
          "通信はHTTPSで暗号化されますが、エンドツーエンド暗号化ではありません。",
        ),
        p(
          operatorTodo(
            "telecom-business-act",
            "電気通信事業法などの適用の有無についての行政確認の結果と、それに応じて必要な記載や届出",
          ),
        ),
      ],
    },
    {
      id: "retention",
      heading: "6. 保存期間と削除",
      blocks: [
        ul(
          [
            `匿名セッションのCookie: ${SESSION_TTL_TEXT}で無効になります。ブラウザのCookieを消すと、すぐに無効にできます。`,
          ],
          ["接続中の状態: 接続の終了時に消去します。"],
          [
            "利用回数の制限の状態: 接続の終了時にまだ制限が続いている場合だけ保存し、制限が不要になった時点、遅くともセッションの有効期限に自動削除します。",
          ],
          ["ブロックの記録: ブロックした側のセッションの有効期限に自動削除します。"],
          [`通報の記録: ${REPORT_TTL_TEXT}後に自動削除します。`],
        ),
        p(
          "内部IDはどの利用者のものかを運営者が知る手段がないため、利用者からの申し出によって特定の記録を探して開示・削除することは、通常はできません。",
          operatorTodo(
            "data-requests",
            "開示・訂正・削除などの請求への対応方針と窓口（個人情報保護法の適用についての法務判断を含む）",
          ),
        ),
      ],
    },
    {
      id: "minors",
      heading: "7. 未成年の方の情報",
      blocks: [
        p(
          "年代は任意で、20歳未満の年代は選択肢にありません。年代は相手に表示するためだけに扱い、保存しません。",
          operatorTodo(
            "minors-protection",
            "未成年者の保護のための方針と、利用規約の年齢条件との整合",
          ),
        ),
      ],
    },
    {
      id: "security",
      heading: "8. 安全管理",
      blocks: [
        p(
          "運営者は、保存する情報を最小限にし、自動削除し、記録へのアクセスをインフラのアカウントの権限で制限しています。",
          "セッションのCookieは署名で改ざんを防ぎ、ブラウザのスクリプトからは読めない設定（HttpOnly）にしています。",
        ),
      ],
    },
    {
      id: "changes",
      heading: "9. 本ポリシーの変更",
      blocks: [
        p(
          "運営者は、本ポリシーを変更することがあります。変更後の本ポリシーは、このページに掲載した時点から適用します。",
          operatorTodo("privacy-change-procedure", "変更の告知方法についての法務確認"),
        ),
      ],
    },
    {
      id: "contact",
      heading: "10. お問い合わせ",
      blocks: [
        p(
          "本ポリシーと情報の扱いについてのお問い合わせは、お問い合わせページの窓口までお寄せください。",
        ),
      ],
    },
  ],
};

export const CONTACT_PAGE: LegalDocument = {
  path: "/contact",
  title: "お問い合わせ",
  lead: [`「${name}」の運営者への連絡方法です。`],
  updated: ["制定・改定日: ", UPDATED],
  sections: [
    {
      id: "in-chat",
      heading: "会話中の迷惑な行為について",
      blocks: [
        p(
          "会話中または会話の終了直後であれば、画面のメニューから相手をブロック・通報できます。通報したことは相手に伝わりません。",
          "会話の本文は保存されないため、通報やお問い合わせの際に会話の内容をお送りいただいても、運営者は事実を確認できません。",
        ),
        p(
          "命や身体に危険が迫っているときは、本サービスへの連絡を待たずに、警察（110番）などの関係機関に相談してください。",
        ),
      ],
    },
    {
      id: "operator",
      heading: "運営者への連絡",
      blocks: [
        p("運営者: ", OPERATOR),
        p("窓口: ", CONTACT),
        p(
          "お問い合わせの際も、名前や連絡先など必要以上の個人情報は書かないでください。",
          operatorTodo("contact-response", "返信の有無・目安と、問い合わせ内容の保存期間"),
        ),
      ],
    },
    {
      id: "security",
      heading: "セキュリティ上の問題",
      blocks: [
        p(
          "本サービスの脆弱性を見つけた場合は、公開の場に書かず、非公開の経路でお知らせください。",
          operatorTodo(
            "security-contact",
            "脆弱性の報告先（SECURITY.md や GitHub の非公開の脆弱性報告など、I-29 で整備する経路）",
          ),
        ),
      ],
    },
  ],
};

export const LEGAL_DOCUMENTS = [TERMS, PRIVACY, CONTACT_PAGE] as const;
