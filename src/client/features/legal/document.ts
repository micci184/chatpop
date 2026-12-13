/**
 * Structure of the service policies (I-31): the terms of use, the privacy policy and the contact page.
 *
 * Every text is plain text and is rendered as text (never as HTML). Anything that is a legal judgment or
 * specific to the operator (name, contact, governing law, age limit, which laws apply, dates) is not
 * written here but marked with `operatorTodo(...)`: it renders visibly as "【運営者が決定: …】", every
 * page that still has one shows a draft notice, and `docs/legal-review.md` lists them all. The texts are
 * DRAFTS for the operator's legal review; they do not state that the service complies with any law.
 */

/** A decision or fact only the operator can supply (legal review, identity, contact, dates). */
export interface OperatorTodo {
  readonly kind: "operator-todo";
  /** Stable key, listed in docs/legal-review.md. */
  readonly key: string;
  /** What the operator has to decide or fill in (shown on the page while unresolved). */
  readonly what: string;
}

export function operatorTodo(key: string, what: string): OperatorTodo {
  return { kind: "operator-todo", key, what };
}

/** A run of text: plain strings and operator placeholders, rendered in order. */
export type Inline = string | OperatorTodo;
export type Text = readonly Inline[];

export type Block =
  | { readonly kind: "paragraph"; readonly text: Text }
  | { readonly kind: "list"; readonly items: readonly Text[] };

export interface LegalSection {
  /** Fragment id, e.g. `/privacy#retention`. */
  readonly id: string;
  readonly heading: string;
  readonly blocks: readonly Block[];
}

/** The readable part of a document: what a translation replaces. */
export interface LegalText {
  readonly title: string;
  readonly lead: Text;
  /** Effective / last-updated date: always set by the operator. */
  readonly updated: Text;
  readonly sections: readonly LegalSection[];
}

/** Display languages other than Japanese, the authoritative language of every document. */
export type TranslatedLocale = "en" | "ko" | "zh-Hans" | "zh-Hant" | "es" | "fr" | "th";

export interface LegalDocument extends LegalText {
  readonly path: "/terms" | "/privacy" | "/contact";
  /**
   * Translations shown in the other display languages. Only for texts that are guidance rather than
   * legal terms (the contact page): the terms and the privacy policy stay Japanese until the operator
   * approves reviewed translations (docs/i18n.md). Every translation keeps the Japanese placeholders, in
   * the same order, with the same keys.
   */
  readonly translations?: Readonly<Record<TranslatedLocale, LegalText>>;
}

export const p = (...text: Inline[]): Block => ({ kind: "paragraph", text });
export const ul = (...items: Text[]): Block => ({ kind: "list", items });

/** Every operator placeholder in a document, in reading order (duplicates kept). */
export function operatorTodos(doc: LegalText): OperatorTodo[] {
  const texts: Text[] = [doc.lead, doc.updated];
  for (const section of doc.sections) {
    for (const block of section.blocks) {
      if (block.kind === "paragraph") texts.push(block.text);
      else texts.push(...block.items);
    }
  }
  return texts.flat().filter((inline): inline is OperatorTodo => typeof inline !== "string");
}

/** The document as plain text (placeholders as "【運営者が決定: …】"), for tests and reviews. */
export function plainText(doc: LegalText): string {
  const render = (text: Text) =>
    text
      .map((inline) => (typeof inline === "string" ? inline : `【運営者が決定: ${inline.what}】`))
      .join("");
  const lines = [doc.title, render(doc.lead), render(doc.updated)];
  for (const section of doc.sections) {
    lines.push(section.heading);
    for (const block of section.blocks) {
      if (block.kind === "paragraph") lines.push(render(block.text));
      else lines.push(...block.items.map((item) => `・${render(item)}`));
    }
  }
  return lines.join("\n");
}
