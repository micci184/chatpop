import { BRANDING } from "../../../config/branding";
import { LIMITS } from "../../../config/limits";
import { PASSPORT } from "../../../config/passport";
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
/** The chat session cookie (src/server/session/cookie.ts; checked by tests/unit/client/legal.test.tsx). */
export const SESSION_COOKIE = "__Host-chatpop_session";
/** The POP Passport backup's cookie, set only once a backup is on (src/server/passport/cookie.ts). */
export const PASSPORT_COOKIE = "__Host-chatpop_passport";
/** Sync credential lifetime (`PASSPORT.backup.syncTokenTtlMs`), e.g. "180日". */
export const PASSPORT_TOKEN_TTL_TEXT = formatDuration(PASSPORT.backup.syncTokenTtlMs);
/** A backup unused this long is deleted (`PASSPORT.backup.retentionMs`), e.g. "730日". */
export const PASSPORT_RETENTION_TEXT = formatDuration(PASSPORT.backup.retentionMs);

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
      id: "passport",
      heading: "7. POP Passport",
      blocks: [
        p(
          "POP Passport は、会話した相手の接続元の国・地域のスタンプを集める任意の機能です。「スタンプを集める」と「自分の接続元の国を相手に提供する」は、どちらも初期設定はオフで、オフのままでも会話できます。",
        ),
        p(
          "スタンプは記念のためのもので、金銭的な価値はなく、換金・交換・順位づけはできません。",
          "接続元の国・地域は、接続に使っているネットワークから判定したもので、VPNや旅行中は実際と違うことがあり、相手の国籍や住んでいる場所を示すものではありません。",
        ),
        p(
          "スタンプはお使いのブラウザに保存されるため、ブラウザのデータを消すと失われます。任意のバックアップをオンにすると、表示される復活の呪文で別の端末に引き継げます。",
          "復活の呪文は再表示できず、運営者も知ることができないため、なくした場合は引き継げません。復活の呪文は他人に教えないでください。他人の呪文を使ってはいけません。",
        ),
        p(
          "運営者は、障害や不正な利用への対応のため、POP Passport だけを停止することがあります。POP Passport を終了するときは、バックアップを削除します。",
          operatorTodo(
            "passport-termination",
            "POP Passport を終了するときの告知の方法と時期、バックアップを削除するまでの期間",
          ),
        ),
      ],
    },
    {
      id: "suspension",
      heading: "8. サービスの停止・変更・終了",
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
      heading: "9. 免責",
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
      heading: "10. 本規約の変更",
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
      heading: "11. 準拠法・管轄",
      blocks: [p(operatorTodo("governing-law", "準拠法と管轄裁判所"))],
    },
    {
      id: "contact",
      heading: "12. お問い合わせ",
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
            "（POP Passport の接続元の国・地域はこれとは別のもので、下記「2. 扱う情報と利用目的」のとおり、オンにした場合だけ扱います。）",
          ],
          [
            "IPアドレスやブラウザの種類（ユーザーエージェント）: 本サービスのプログラムは保存もログへの記録もしません。ただし、下記「4. 外部のサービス」のとおり、インフラ事業者が処理することがあります。",
          ],
          [
            "POP Passport のスタンプをどの会話・どの相手から受け取ったか: 記録しません。スタンプには国・地域と発行日時だけが含まれ、会話や相手、匿名セッションを示す情報は含みません。",
          ],
          [
            "機械翻訳の原文と訳文: 翻訳は任意で、最初はオフです。送った人が翻訳を許可し、受け取った人が翻訳をオンにしたときだけ行います。対応するブラウザでは端末の中で翻訳し、どこにも送りません。それ以外のときは、受け取ったメッセージの本文、推定した言語と表示言語を下記「4. 外部のサービス」の Cloudflare Workers AI に送って翻訳します。本サービスは原文も訳文も保存もログへの記録もしません。相手に伝わるのは、あなたが翻訳を許可しているかどうかだけです。",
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
            "トップページの入力内容（一時保存）: POP Passport のページへ移動するとき、トップページで入力中のニックネーム・年代・国・地域を、そのタブ（sessionStorage）にだけ一時保存します。トップページに戻って入力欄に戻した時点で消去し、タブを閉じたときにも消えます。どこにも送りません。",
          ],
          [
            "翻訳の設定: 「自分のメッセージの翻訳を許可」と「受け取ったメッセージを翻訳」の設定だけを、お使いのブラウザ（localStorage）に保存します。",
            "翻訳の許可は、相手を探すときにプロフィールと一緒にサーバーに送り、マッチした相手に渡します（相手に伝わるのは許可しているかどうかだけです）。訳文は会話の画面を開いている間だけ端末のメモリ上に置き、保存しません。",
          ],
          [
            "相手が見つかったときのお知らせ: 音と通知の設定だけを、お使いのブラウザ（localStorage）に保存します。通知はお使いの端末に表示するもので、本サービスのサーバーや外部のサービスには何も送りません。通知には相手の情報を含みません。",
          ],
          [
            "テーマ: 選んだ画面の色（テーマ）だけを、お使いのブラウザ（localStorage）に保存します。どこにも送りません。",
          ],
          [
            "ホーム画面に追加の案内: 案内を閉じたことだけを、お使いのブラウザ（localStorage）に保存します。どこにも送りません。",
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
            "POP Passport（端末内）: 「スタンプを集める」をオンにした場合、集めたスタンプ（国・地域のコード、発行日時、改ざん防止の署名）、Passport 用のニックネーム（任意）、スイッチの設定を、お使いのブラウザ（localStorage）に保存します。",
            "バックアップをオンにしない限り、これらをサーバーに送りません。",
          ],
          [
            "接続元の国・地域（POP Passport）: 「自分の接続元の国を相手に提供する」をオンにした場合だけ、接続に使っているネットワークからインフラ事業者が判定した国・地域を、接続しているあいだだけサーバーのメモリ上に置きます。",
            "会話の相手が「スタンプを集める」をオンにしていて、双方が1回以上メッセージを送ったときに、その国・地域のスタンプを相手に渡します。これにより、相手はあなたの接続元の国・地域を知ることになります。市区町村や位置情報は扱いません。",
            "保存もログへの記録もしません。初期設定はオフで、オフにすると次に相手を探すときから渡しません。",
          ],
          [
            "POP Passport のバックアップ（任意）: オンにした場合だけ、ランダムな内部ID、集めた国・地域の一覧、Passport 用のニックネーム（設定した場合）、作成・更新・最後に使われた日時、",
            "復活の呪文と端末ごとの同期用の値のハッシュ（元の値は保存しません）、同期用の値の有効期限を、サーバーのデータベースに保存します。",
            `バックアップをオンにした端末や引き継いだ端末には、同期用の値を含むCookie（${PASSPORT_COOKIE}）を保存します。Cookieは${PASSPORT_TOKEN_TTL_TEXT}で無効になり（使っているあいだは延長されます）、1つのバックアップにつき最大${PASSPORT.backup.maxDevices}台までです。`,
            "目的は、別の端末への引き継ぎと、端末どうしのスタンプの同期です。バックアップは、チャットの匿名セッション、会話、相手、IPアドレスとは結びつけません。",
            "ニックネームに本名などを入れると、個人を特定できる情報になることがあります。",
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
        p(
          "POP Passport のバックアップも、同じ権限を持つ者だけがデータベースで見ることができます。本サービスの画面とAPIでは、同期用のCookieか復活の呪文を持つ端末だけが、そのバックアップを読み書き・削除できます。",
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
            "Cloudflare Workers / Durable Objects / D1（サーバーとデータの保管。D1 は POP Passport のバックアップにだけ使います）: 通信はCloudflareのネットワークを経由するため、IPアドレスなどの接続情報がCloudflareで処理されます。",
            "本サービスでは、障害対応のためにインフラのログ機能を有効にしています。このログにはアクセス日時、URL、IPアドレスなどのリクエスト情報が含まれることがあります。",
            operatorTodo(
              "platform-logs",
              "インフラのログ機能で記録される項目と保存期間の確認、ログ機能を使い続けるかどうか",
            ),
          ],
          [
            "Cloudflare Workers AI（機械翻訳）: 上記「1. 保存しない情報」の翻訳で、端末の中で翻訳できないときだけ使います。メッセージの本文と言語の情報だけを送り、セッションやIPアドレスなど相手や会話を示す情報は本サービスからは送りません。Cloudflare は、この機能で送られた内容を保存せず、AIの学習にも使わないとしています。",
            operatorTodo(
              "workers-ai",
              "Workers AI の利用を始める前に、入力の扱い（保存・学習に使わないこと）についての Cloudflare の記載の確認と、外国にある第三者への提供（cross-border）の判断に含めるかどうか",
            ),
          ],
          [
            "Cloudflare Turnstile（ロボットでないことの確認）: 「はじめる」を押したとき、POP Passport のバックアップをオンにするときと引き継ぐときに、Cloudflareの確認用スクリプトがブラウザで動作し、確認に必要な情報（ブラウザの情報など）がCloudflareに送られます。",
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
          [
            "POP Passport（端末内）: 設定画面の「この端末の Passport をリセット」か、ブラウザのデータの削除で消えます。",
          ],
          [
            `POP Passport のバックアップ: 利用者が設定画面で削除するまで、または${PASSPORT_RETENTION_TEXT}使われなかったときに自動削除します。削除すると、すべての端末の同期用の値も無効になります。`,
            "自動削除の処理は、バックアップがオンにされたときや引き継がれたときにまとめて行うため、期間を過ぎてから少し遅れることがあります。",
            `同期用のCookieは${PASSPORT_TOKEN_TTL_TEXT}で無効になり、「この端末をバックアップから外す」でもすぐに無効にできます。`,
          ],
        ),
        p(
          "POP Passport のバックアップのデータベースは、障害からの復旧のため、過去の時点の状態に戻せる仕組み（Time Travel）を常に備えています。",
          "このため、削除したバックアップも、その期間のあいだは運営者が復元できる状態で残ります。運営者は障害からの復旧のためにだけ使います。",
          operatorTodo(
            "time-travel-window",
            "利用するプランに応じた Time Travel の期間（Workers Free は7日間、Workers Paid は30日間）の記載",
          ),
        ),
        p(
          "POP Passport のバックアップは、利用者が設定画面からいつでも削除できます。",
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
          "POP Passport の復活の呪文と同期用の値は、ハッシュにしてから保存し、元の値はサーバーに残しません。同期用のCookieもブラウザのスクリプトからは読めない設定にしています。",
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

const CONTACT_JA: LegalDocument = {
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

/*
 * The contact page in the other display languages: guidance, not legal terms, so it is translated (the terms
 * and the privacy policy stay Japanese, docs/i18n.md). Same sections, same placeholders in the same order;
 * only the placeholder descriptions are translated. Not yet reviewed by native speakers (docs/i18n.md).
 */
const contactTodos = (what: {
  operator: string;
  channel: string;
  updated: string;
  response: string;
  security: string;
}) => ({
  operator: operatorTodo("operator-name", what.operator),
  channel: operatorTodo("contact-channel", what.channel),
  updated: operatorTodo("effective-date", what.updated),
  response: operatorTodo("contact-response", what.response),
  security: operatorTodo("security-contact", what.security),
});

const contactEn = contactTodos({
  operator: "operator name (including whether to give a personal name)",
  channel: "contact channel (email address, form or similar)",
  updated: "effective and last-updated dates",
  response: "whether and when replies are sent, and how long messages are kept",
  security:
    "where to report vulnerabilities (SECURITY.md, GitHub private vulnerability reporting or similar)",
});
const contactKo = contactTodos({
  operator: "운영자 명칭(개인 이름 공개 여부 포함)",
  channel: "문의 창구(이메일 주소, 문의 양식 등)",
  updated: "제정일·최종 개정일",
  response: "답변 여부와 시기, 문의 내용 보관 기간",
  security: "취약점 신고처(SECURITY.md, GitHub 비공개 취약점 신고 등)",
});
const contactZhHans = contactTodos({
  operator: "运营方名称（包括是否公开个人姓名）",
  channel: "联系渠道（电子邮件地址、表单等）",
  updated: "制定日期和最后修订日期",
  response: "是否回复及回复时间，以及咨询内容的保存期限",
  security: "漏洞报告渠道（SECURITY.md、GitHub 私密漏洞报告等）",
});
const contactEs = contactTodos({
  operator: "nombre del operador (incluido si se muestra un nombre personal)",
  channel: "canal de contacto (correo electrónico, formulario u otro)",
  updated: "fechas de entrada en vigor y de última actualización",
  response: "si se responde y en qué plazo, y cuánto tiempo se guardan los mensajes",
  security:
    "dónde notificar vulnerabilidades (SECURITY.md, notificación privada de vulnerabilidades de GitHub u otro)",
});
const contactFr = contactTodos({
  operator: "nom de l’opérateur (y compris s’il s’agit d’un nom de personne)",
  channel: "moyen de contact (adresse e-mail, formulaire ou autre)",
  updated: "dates d’entrée en vigueur et de dernière mise à jour",
  response: "si une réponse est donnée et dans quel délai, et durée de conservation des messages",
  security:
    "où signaler les vulnérabilités (SECURITY.md, signalement privé de vulnérabilités GitHub ou autre)",
});
const contactTh = contactTodos({
  operator: "ชื่อผู้ให้บริการ (รวมถึงจะเปิดเผยชื่อบุคคลหรือไม่)",
  channel: "ช่องทางติดต่อ (อีเมล แบบฟอร์ม ฯลฯ)",
  updated: "วันที่มีผลบังคับใช้และวันที่แก้ไขล่าสุด",
  response: "จะตอบกลับหรือไม่และภายในเวลาเท่าใด และระยะเวลาเก็บข้อความที่ติดต่อมา",
  security: "ช่องทางแจ้งช่องโหว่ (SECURITY.md การแจ้งช่องโหว่แบบส่วนตัวของ GitHub ฯลฯ)",
});
const contactZhHant = contactTodos({
  operator: "營運方名稱（包括是否公開個人姓名）",
  channel: "聯絡管道（電子郵件地址、表單等）",
  updated: "制定日期與最後修訂日期",
  response: "是否回覆及回覆時間，以及詢問內容的保存期限",
  security: "漏洞回報管道（SECURITY.md、GitHub 私密漏洞回報等）",
});

export const CONTACT_PAGE: LegalDocument = {
  ...CONTACT_JA,
  translations: {
    en: {
      title: "Contact",
      lead: [`How to reach the operator of “${name}”.`],
      updated: ["Effective / last updated: ", contactEn.updated],
      sections: [
        {
          id: "in-chat",
          heading: "Trouble during a chat",
          blocks: [
            p(
              "During a chat, or right after it ends, you can block or report the other person from the menu on the screen. They are never told that you reported them. ",
              "Messages are not stored, so even if you send us what was said in a report or a message, the operator cannot check it.",
            ),
            p(
              "If someone’s life or safety is in danger, do not wait for us: contact the police (110 in Japan) or the emergency services where you are.",
            ),
          ],
        },
        {
          id: "operator",
          heading: "Contacting the operator",
          blocks: [
            p("Operator: ", contactEn.operator),
            p("Contact: ", contactEn.channel),
            p(
              "Please do not include your name, contact details or other personal information beyond what is needed. ",
              contactEn.response,
            ),
          ],
        },
        {
          id: "security",
          heading: "Security problems",
          blocks: [
            p(
              "If you find a vulnerability in this service, do not post it anywhere public; tell us privately. ",
              contactEn.security,
            ),
          ],
        },
      ],
    },
    ko: {
      title: "문의",
      lead: [`‘${name}’ 운영자에게 연락하는 방법입니다.`],
      updated: ["제정·개정일: ", contactKo.updated],
      sections: [
        {
          id: "in-chat",
          heading: "대화 중 불쾌한 행위",
          blocks: [
            p(
              "대화 중이거나 대화가 끝난 직후라면 화면의 메뉴에서 상대를 차단하거나 신고할 수 있습니다. 신고한 사실은 상대에게 알려지지 않습니다. ",
              "대화 내용은 저장되지 않으므로, 신고나 문의 시 대화 내용을 보내 주셔도 운영자는 사실을 확인할 수 없습니다.",
            ),
            p(
              "생명이나 신체에 위험이 닥쳤을 때는 이 서비스의 연락을 기다리지 말고 경찰(일본에서는 110번)이나 현지 긴급 기관에 연락하세요.",
            ),
          ],
        },
        {
          id: "operator",
          heading: "운영자 연락처",
          blocks: [
            p("운영자: ", contactKo.operator),
            p("창구: ", contactKo.channel),
            p(
              "문의할 때에도 이름이나 연락처 등 필요 이상의 개인정보는 적지 마세요. ",
              contactKo.response,
            ),
          ],
        },
        {
          id: "security",
          heading: "보안 문제",
          blocks: [
            p(
              "이 서비스의 취약점을 발견하면 공개된 곳에 쓰지 말고 비공개 경로로 알려 주세요. ",
              contactKo.security,
            ),
          ],
        },
      ],
    },
    "zh-Hans": {
      title: "联系我们",
      lead: [`联系“${name}”运营方的方法。`],
      updated: ["制定・修订日期：", contactZhHans.updated],
      sections: [
        {
          id: "in-chat",
          heading: "聊天中的骚扰行为",
          blocks: [
            p(
              "在聊天中或聊天刚结束时，可以通过画面上的菜单屏蔽或举报对方。对方不会知道你进行了举报。",
              "聊天内容不会被保存，因此即使在举报或咨询时发送聊天内容，运营方也无法核实。",
            ),
            p(
              "如果生命或身体面临危险，请不要等待本服务的回复，立即联系警方（日本为 110）或当地的紧急机构。",
            ),
          ],
        },
        {
          id: "operator",
          heading: "联系运营方",
          blocks: [
            p("运营方：", contactZhHans.operator),
            p("联系渠道：", contactZhHans.channel),
            p("咨询时，请不要写下姓名、联系方式等不必要的个人信息。", contactZhHans.response),
          ],
        },
        {
          id: "security",
          heading: "安全问题",
          blocks: [
            p(
              "如果发现本服务的漏洞，请不要公开发布，请通过非公开渠道告知我们。",
              contactZhHans.security,
            ),
          ],
        },
      ],
    },
    "zh-Hant": {
      title: "聯絡我們",
      lead: [`聯絡「${name}」營運方的方法。`],
      updated: ["制定・修訂日期：", contactZhHant.updated],
      sections: [
        {
          id: "in-chat",
          heading: "聊天中的騷擾行為",
          blocks: [
            p(
              "在聊天中或聊天剛結束時，可以透過畫面上的選單封鎖或檢舉對方。對方不會知道你進行了檢舉。",
              "聊天內容不會被保存，因此即使在檢舉或詢問時傳送聊天內容，營運方也無法查證。",
            ),
            p(
              "如果生命或身體面臨危險，請不要等待本服務的回覆，立即聯絡警方（日本為 110）或當地的緊急機構。",
            ),
          ],
        },
        {
          id: "operator",
          heading: "聯絡營運方",
          blocks: [
            p("營運方：", contactZhHant.operator),
            p("聯絡管道：", contactZhHant.channel),
            p("詢問時，請不要寫下姓名、聯絡方式等不必要的個人資料。", contactZhHant.response),
          ],
        },
        {
          id: "security",
          heading: "安全問題",
          blocks: [
            p(
              "如果發現本服務的漏洞，請不要公開發布，請透過非公開管道告知我們。",
              contactZhHant.security,
            ),
          ],
        },
      ],
    },
    es: {
      title: "Contacto",
      lead: [`Cómo contactar con el operador de “${name}”.`],
      updated: ["Entrada en vigor / última actualización: ", contactEs.updated],
      sections: [
        {
          id: "in-chat",
          heading: "Problemas durante un chat",
          blocks: [
            p(
              "Durante un chat, o justo después de que termine, puedes bloquear o denunciar a la otra persona desde el menú de la pantalla. Nunca sabrá que la denunciaste. ",
              "Los mensajes no se guardan, así que aunque nos envíes lo que se dijo en una denuncia o un mensaje, el operador no puede comprobarlo.",
            ),
            p(
              "Si la vida o la seguridad de alguien corre peligro, no esperes nuestra respuesta: contacta con la policía (110 en Japón) o con los servicios de emergencia de donde estés.",
            ),
          ],
        },
        {
          id: "operator",
          heading: "Contactar con el operador",
          blocks: [
            p("Operador: ", contactEs.operator),
            p("Contacto: ", contactEs.channel),
            p(
              "No incluyas tu nombre, tus datos de contacto ni otra información personal más allá de lo necesario. ",
              contactEs.response,
            ),
          ],
        },
        {
          id: "security",
          heading: "Problemas de seguridad",
          blocks: [
            p(
              "Si encuentras una vulnerabilidad en este servicio, no la publiques en ningún sitio público; avísanos en privado. ",
              contactEs.security,
            ),
          ],
        },
      ],
    },
    fr: {
      title: "Contact",
      lead: [`Comment joindre l’opérateur de « ${name} ».`],
      updated: ["Entrée en vigueur / dernière mise à jour : ", contactFr.updated],
      sections: [
        {
          id: "in-chat",
          heading: "Un problème pendant une discussion",
          blocks: [
            p(
              "Pendant une discussion, ou juste après sa fin, vous pouvez bloquer ou signaler l’autre personne depuis le menu de l’écran. Elle n’est jamais informée de votre signalement. ",
              "Les messages ne sont pas conservés : même si vous nous envoyez ce qui a été dit dans un signalement ou un message, l’opérateur ne peut pas le vérifier.",
            ),
            p(
              "Si la vie ou la sécurité de quelqu’un est en danger, n’attendez pas notre réponse : contactez la police (110 au Japon) ou les services d’urgence de votre pays.",
            ),
          ],
        },
        {
          id: "operator",
          heading: "Contacter l’opérateur",
          blocks: [
            p("Opérateur : ", contactFr.operator),
            p("Contact : ", contactFr.channel),
            p(
              "N’indiquez ni votre nom, ni vos coordonnées, ni d’autres informations personnelles au-delà du nécessaire. ",
              contactFr.response,
            ),
          ],
        },
        {
          id: "security",
          heading: "Problèmes de sécurité",
          blocks: [
            p(
              "Si vous trouvez une vulnérabilité dans ce service, ne la publiez nulle part ; signalez-la-nous en privé. ",
              contactFr.security,
            ),
          ],
        },
      ],
    },
    th: {
      title: "ติดต่อเรา",
      lead: [`วิธีติดต่อผู้ให้บริการ “${name}”`],
      updated: ["วันที่มีผล / แก้ไขล่าสุด: ", contactTh.updated],
      sections: [
        {
          id: "in-chat",
          heading: "ปัญหาระหว่างการแชต",
          blocks: [
            p(
              "ระหว่างการแชตหรือทันทีหลังจบการสนทนา คุณบล็อกหรือรายงานอีกฝ่ายได้จากเมนูบนหน้าจอ อีกฝ่ายจะไม่รู้ว่าคุณรายงาน ",
              "เราไม่เก็บข้อความในการสนทนา ดังนั้นแม้คุณจะส่งเนื้อหาการสนทนามาพร้อมรายงานหรือข้อความติดต่อ ผู้ให้บริการก็ตรวจสอบข้อเท็จจริงไม่ได้",
            ),
            p(
              "หากชีวิตหรือความปลอดภัยของใครตกอยู่ในอันตราย อย่ารอการตอบกลับจากเรา ให้ติดต่อตำรวจ (110 ในญี่ปุ่น) หรือหน่วยงานฉุกเฉินในพื้นที่ของคุณทันที",
            ),
          ],
        },
        {
          id: "operator",
          heading: "ติดต่อผู้ให้บริการ",
          blocks: [
            p("ผู้ให้บริการ: ", contactTh.operator),
            p("ช่องทางติดต่อ: ", contactTh.channel),
            p("เมื่อติดต่อมา กรุณาอย่าใส่ชื่อ ช่องทางติดต่อ หรือข้อมูลส่วนบุคคลอื่นเกินกว่าที่จำเป็น ", contactTh.response),
          ],
        },
        {
          id: "security",
          heading: "ปัญหาด้านความปลอดภัย",
          blocks: [
            p(
              "หากพบช่องโหว่ในบริการนี้ กรุณาอย่าเผยแพร่ในที่สาธารณะ และแจ้งเราผ่านช่องทางส่วนตัว ",
              contactTh.security,
            ),
          ],
        },
      ],
    },
  },
};

export const LEGAL_DOCUMENTS = [TERMS, PRIVACY, CONTACT_PAGE] as const;
