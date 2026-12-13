import { ArrowLeft } from "lucide-react";
import { Fragment } from "react";
import { documentTitle } from "../../config/branding";
import { Logo } from "../components";
import { LEGAL_DOCUMENTS } from "../features/legal/content";
import { type LegalDocument, operatorTodos, type Text } from "../features/legal/document";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { type Localized, useLocale } from "../i18n/locale";
import { cx } from "../lib/cx";

export interface LegalPageProps {
  document: LegalDocument;
}

/** Shown while any part of the document still waits for the operator (docs/legal-review.md). */
export const DRAFT_NOTICE =
  "この文書は草案です。【運営者が決定】の部分は、運営者が法務の確認をしたうえで決めます。確定するまで、内容は変わることがあります。";

interface LegalChromeCopy {
  /** For a Japanese document: explains the Japanese marker “運営者が決定”. */
  draftNotice: string;
  /** For a translated document (the contact page): the marker in this language. */
  todoLabel: string;
  /** The draft notice for a translated document, naming `todoLabel`. */
  draftNoticeTranslated: string;
  /** Outside Japanese, for documents without a translation: they are Japanese only. */
  japaneseOnly: string | null;
  backToTop: string;
  footerNav: string;
  /** English document titles for the chrome; null keeps the documents' own titles. */
  titles: Record<LegalDocument["path"], string> | null;
}

/** The page chrome around a legal document. The terms and privacy policy stay Japanese (docs/i18n.md). */
export const LEGAL_CHROME_COPY: Localized<LegalChromeCopy> = {
  ja: {
    draftNotice: DRAFT_NOTICE,
    todoLabel: "運営者が決定",
    draftNoticeTranslated: DRAFT_NOTICE,
    japaneseOnly: null,
    backToTop: "トップページへ戻る",
    footerNav: "サイト情報",
    titles: null,
  },
  en: {
    todoLabel: "To be decided by the operator",
    draftNoticeTranslated:
      "This document is a draft. Parts marked “To be decided by the operator” will be settled after legal review. The content may change until then.",
    draftNotice:
      "This document is a draft. Parts marked “運営者が決定” (to be decided by the operator) will be settled after legal review. The content may change until then.",
    japaneseOnly: "This document is available in Japanese only.",
    backToTop: "Back to home",
    footerNav: "Site information",
    titles: { "/terms": "Terms of Use", "/privacy": "Privacy Policy", "/contact": "Contact" },
  },
  ko: {
    todoLabel: "운영자가 결정",
    draftNoticeTranslated:
      "이 문서는 초안입니다. ‘운영자가 결정’으로 표시된 부분은 법률 검토 후 확정됩니다. 그때까지 내용이 바뀔 수 있습니다.",
    draftNotice:
      "이 문서는 초안입니다. ‘運営者が決定’(운영자가 결정)으로 표시된 부분은 법률 검토 후 확정됩니다. 그때까지 내용이 바뀔 수 있습니다.",
    japaneseOnly: "이 문서는 일본어로만 제공됩니다. 일본어판이 정본입니다.",
    backToTop: "홈으로 돌아가기",
    footerNav: "사이트 정보",
    titles: { "/terms": "이용약관", "/privacy": "개인정보 처리방침", "/contact": "문의" },
  },
  "zh-Hans": {
    todoLabel: "由运营方决定",
    draftNoticeTranslated:
      "本文件为草案。标有“由运营方决定”的部分将在法律审查后确定，在此之前内容可能会有变动。",
    draftNotice:
      "本文件为草案。标有“運営者が決定”（由运营方决定）的部分将在法律审查后确定，在此之前内容可能会有变动。",
    japaneseOnly: "本文件仅提供日文版本，以日文版本为准。",
    backToTop: "返回首页",
    footerNav: "网站信息",
    titles: { "/terms": "使用条款", "/privacy": "隐私政策", "/contact": "联系我们" },
  },
  "zh-Hant": {
    todoLabel: "由營運方決定",
    draftNoticeTranslated:
      "本文件為草案。標有「由營運方決定」的部分將在法律審查後確定，在此之前內容可能會有變動。",
    draftNotice:
      "本文件為草案。標有「運営者が決定」（由營運方決定）的部分將在法律審查後確定，在此之前內容可能會有變動。",
    japaneseOnly: "本文件僅提供日文版本，以日文版本為準。",
    backToTop: "回到首頁",
    footerNav: "網站資訊",
    titles: { "/terms": "使用條款", "/privacy": "隱私權政策", "/contact": "聯絡我們" },
  },
  es: {
    todoLabel: "Lo decide el operador",
    draftNoticeTranslated:
      "Este documento es un borrador. Las partes marcadas “Lo decide el operador” se fijarán tras la revisión legal. Hasta entonces, el contenido puede cambiar.",
    draftNotice:
      "Este documento es un borrador. Las partes marcadas “運営者が決定” (lo decide el operador) se fijarán tras la revisión legal. Hasta entonces, el contenido puede cambiar.",
    japaneseOnly:
      "Este documento solo está disponible en japonés. La versión japonesa es la que prevalece.",
    backToTop: "Volver al inicio",
    footerNav: "Información del sitio",
    titles: {
      "/terms": "Términos de uso",
      "/privacy": "Política de privacidad",
      "/contact": "Contacto",
    },
  },
  fr: {
    todoLabel: "À décider par l’opérateur",
    draftNoticeTranslated:
      "Ce document est un brouillon. Les parties marquées « À décider par l’opérateur » seront arrêtées après examen juridique. D’ici là, le contenu peut changer.",
    draftNotice:
      "Ce document est un brouillon. Les parties marquées « 運営者が決定 » (à décider par l’opérateur) seront arrêtées après examen juridique. D’ici là, le contenu peut changer.",
    japaneseOnly: "Ce document n’existe qu’en japonais. La version japonaise fait foi.",
    backToTop: "Retour à l’accueil",
    footerNav: "Informations du site",
    titles: {
      "/terms": "Conditions d’utilisation",
      "/privacy": "Politique de confidentialité",
      "/contact": "Contact",
    },
  },
  th: {
    todoLabel: "ผู้ให้บริการเป็นผู้กำหนด",
    draftNoticeTranslated:
      "เอกสารนี้เป็นฉบับร่าง ส่วนที่มีเครื่องหมาย “ผู้ให้บริการเป็นผู้กำหนด” จะสรุปหลังการตรวจสอบทางกฎหมาย จนกว่าจะถึงตอนนั้น เนื้อหาอาจเปลี่ยนแปลงได้",
    draftNotice:
      "เอกสารนี้เป็นฉบับร่าง ส่วนที่มีเครื่องหมาย “運営者が決定” (ผู้ให้บริการเป็นผู้กำหนด) จะสรุปหลังการตรวจสอบทางกฎหมาย จนกว่าจะถึงตอนนั้น เนื้อหาอาจเปลี่ยนแปลงได้",
    japaneseOnly: "เอกสารนี้มีเฉพาะภาษาญี่ปุ่น โดยถือฉบับภาษาญี่ปุ่นเป็นหลัก",
    backToTop: "กลับไปหน้าแรก",
    footerNav: "ข้อมูลเว็บไซต์",
    titles: {
      "/terms": "ข้อกำหนดการใช้งาน",
      "/privacy": "นโยบายความเป็นส่วนตัว",
      "/contact": "ติดต่อเรา",
    },
  },
};

const linkClass = cx(
  "tap-target inline-flex items-center rounded-control px-2",
  "font-bold text-primary underline underline-offset-4",
  "transition-colors ease-standard duration-fast hover:bg-accent",
);

/** Plain text only: strings become text nodes, never HTML. */
function Inline({ text, todoLabel }: { text: Text; todoLabel: string }) {
  return (
    <>
      {text.map((inline, index) =>
        typeof inline === "string" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
          <Fragment key={index}>{inline}</Fragment>
        ) : (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
            key={index}
            className="rounded-[4px] bg-brand px-1 font-bold text-on-brand"
            data-operator-todo={inline.key}
          >
            【{todoLabel}: {inline.what}】
          </span>
        ),
      )}
    </>
  );
}

/**
 * Terms of use, privacy policy and contact page (I-31). The texts live in `features/legal/content.ts`
 * and are DRAFTS until the operator resolves every placeholder after legal review.
 */
export function LegalPage({ document: doc }: LegalPageProps) {
  const { locale } = useLocale();
  const copy = LEGAL_CHROME_COPY[locale];
  const titleOf = (d: LegalDocument) => copy.titles?.[d.path] ?? d.title;
  useDocumentTitle(documentTitle(titleOf(doc)));
  const draft = operatorTodos(doc).length > 0;
  // A translated document is shown in the display language; otherwise the Japanese text, said so.
  const translated = locale === "ja" ? undefined : doc.translations?.[locale];
  const text = translated ?? doc;
  // The placeholder marker follows the text: Japanese documents keep “運営者が決定”.
  const todoLabel = translated ? copy.todoLabel : LEGAL_CHROME_COPY.ja.todoLabel;
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-content flex-col gap-8 pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))]">
      {/* A visible way back at the top; the logo is not a link, so there is one link home up here. */}
      <header className="flex flex-col items-start gap-4">
        <a href="/" className={cx(linkClass, "-ml-2 gap-1")}>
          <ArrowLeft aria-hidden="true" className="size-5" />
          {copy.backToTop}
        </a>
        <Logo width={128} className="w-32" />
      </header>
      <main className="w-full">
        {/* A plain article on the page: no card, hierarchy from type size and spacing. */}
        <article
          lang={translated ? locale : "ja"}
          className="flex flex-col gap-4 text-body text-text [overflow-wrap:anywhere]"
        >
          {copy.japaneseOnly && !translated && (
            <p lang={locale} className="text-muted">
              {copy.japaneseOnly}
            </p>
          )}
          <h1 className="font-display text-[1.625rem] leading-tight font-extrabold text-balance sm:text-display text-text [word-break:auto-phrase]">
            {text.title}
          </h1>
          {draft && (
            <p
              className="rounded-control bg-accent px-4 py-3 font-bold text-text"
              data-testid="legal-draft-notice"
              lang={locale}
            >
              {translated ? copy.draftNoticeTranslated : copy.draftNotice}
            </p>
          )}
          <p>
            <Inline text={text.lead} todoLabel={todoLabel} />
          </p>
          <p className="text-muted">
            <Inline text={text.updated} todoLabel={todoLabel} />
          </p>
          {text.sections.map((section) => (
            <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`}>
              <h2
                id={`${section.id}-heading`}
                className="mt-4 mb-2 font-display text-lead font-extrabold text-text"
              >
                {section.heading}
              </h2>
              <div className="flex flex-col gap-2">
                {section.blocks.map((block, index) =>
                  block.kind === "paragraph" ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
                    <p key={index} className="[word-break:auto-phrase]">
                      <Inline text={block.text} todoLabel={todoLabel} />
                    </p>
                  ) : (
                    // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
                    <ul key={index} className="flex list-disc flex-col gap-1 pl-6">
                      {block.items.map((item, itemIndex) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
                        <li key={itemIndex}>
                          <Inline text={item} todoLabel={todoLabel} />
                        </li>
                      ))}
                    </ul>
                  ),
                )}
              </div>
            </section>
          ))}
        </article>
      </main>
      <footer>
        <nav aria-label={copy.footerNav}>
          <ul className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            {LEGAL_DOCUMENTS.filter((other) => other.path !== doc.path).map((other) => (
              <li key={other.path}>
                <a href={other.path} className={linkClass}>
                  {titleOf(other)}
                </a>
              </li>
            ))}
            <li>
              <a href="/" className={linkClass}>
                {copy.backToTop}
              </a>
            </li>
          </ul>
        </nav>
      </footer>
    </div>
  );
}
