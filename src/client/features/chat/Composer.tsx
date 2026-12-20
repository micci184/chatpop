import { type KeyboardEvent, useCallback, useId, useRef, useState } from "react";
import { LIMITS } from "../../../config/limits";
import { type Localized, useLocale } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { TopicIdeas } from "../icebreakers/TopicIdeas";
import { checkDraft, normalizeDraft } from "./draft";
import { SendIcon } from "./icons";

export interface ComposerProps {
  /** Called with normalized text that passed the shared rules. */
  onSend: (text: string) => void;
  /** Local typing state (true while a non-blank draft is being edited). */
  onTyping: (typing: boolean) => void;
}

export const COMPOSER_COPY: Localized<{
  label: string;
  placeholder: string;
  send: string;
  hintEnterSends: string;
  hintButtonSends: string;
}> = {
  ja: {
    label: "メッセージ",
    placeholder: "メッセージを入力",
    send: "送信",
    hintEnterSends: "Enterで送信、Shift+Enterで改行します。",
    hintButtonSends: "改行キーで改行、送信ボタンで送信します。",
  },
  en: {
    label: "Message",
    placeholder: "Type a message",
    send: "Send",
    hintEnterSends: "Enter sends; Shift+Enter adds a line break.",
    hintButtonSends: "The return key adds a line break; the send button sends.",
  },
  ko: {
    label: "메시지",
    placeholder: "메시지 입력",
    send: "보내기",
    hintEnterSends: "Enter로 보내고, Shift+Enter로 줄을 바꿉니다.",
    hintButtonSends: "줄바꿈 키로 줄을 바꾸고, 보내기 버튼으로 보냅니다.",
  },
  "zh-Hans": {
    label: "消息",
    placeholder: "输入消息",
    send: "发送",
    hintEnterSends: "按 Enter 发送，Shift+Enter 换行。",
    hintButtonSends: "换行键换行，点发送按钮发送。",
  },
  "zh-Hant": {
    label: "訊息",
    placeholder: "輸入訊息",
    send: "傳送",
    hintEnterSends: "按 Enter 傳送，Shift+Enter 換行。",
    hintButtonSends: "換行鍵換行，按傳送按鈕傳送。",
  },
  es: {
    label: "Mensaje",
    placeholder: "Escribe un mensaje",
    send: "Enviar",
    hintEnterSends: "Intro envía; Mayús+Intro añade un salto de línea.",
    hintButtonSends: "La tecla de retorno añade un salto de línea; el botón de enviar envía.",
  },
  fr: {
    label: "Message",
    placeholder: "Écrire un message",
    send: "Envoyer",
    hintEnterSends: "Entrée envoie ; Maj+Entrée ajoute un saut de ligne.",
    hintButtonSends: "La touche retour ajoute un saut de ligne ; le bouton d’envoi envoie.",
  },
  th: {
    label: "ข้อความ",
    placeholder: "พิมพ์ข้อความ",
    send: "ส่ง",
    hintEnterSends: "กด Enter เพื่อส่ง กด Shift+Enter เพื่อขึ้นบรรทัดใหม่",
    hintButtonSends: "ปุ่ม Return ใช้ขึ้นบรรทัดใหม่ ปุ่มส่งใช้ส่งข้อความ",
  },
};

/** The counter appears once a draft uses this share of the length limit. */
const COUNTER_FROM = Math.floor(LIMITS.messageMaxCodePoints * 0.8);

function isCoarsePointer(): boolean {
  return window.matchMedia?.("(pointer: coarse)").matches ?? false;
}

/**
 * Whether this Enter keydown belongs to an IME (Japanese input confirming a conversion).
 * `isComposing` covers Chrome / Firefox; Safari fires the confirming keydown *after*
 * `compositionend` with `isComposing === false` but `keyCode === 229`; the ref covers
 * browsers that report neither while a composition session is open.
 */
function isImeEnter(event: KeyboardEvent<HTMLTextAreaElement>, composing: boolean): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229 || composing;
}

/**
 * Bottom composer. Keys (also in docs/chat-ui.md):
 * - Enter sends; Shift+Enter inserts a line break.
 * - On touch devices (coarse pointer) Enter inserts a line break and the send button sends.
 * - Ctrl/Cmd+Enter always sends.
 * - Enter never sends while an IME composition is active.
 */
export function Composer({ onSend, onTyping }: ComposerProps) {
  const [value, setValue] = useState("");
  const [enterSends] = useState(() => !isCoarsePointer());
  const composing = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const counterId = `${id}-counter`;

  const { locale } = useLocale();
  const copy = COMPOSER_COPY[locale];
  const check = checkDraft(value, locale);
  const showCounter = check.length >= COUNTER_FROM;
  // ICEBREAK-01: topic ideas only while the draft is empty, so the field keeps its full width while typing
  // and "Use" never overwrites a draft.
  const showIdeas = value === "";
  // After "Use" the new value renders first; then the caret goes to its end.
  const focusInput = useCallback(() => {
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }, []);

  const submit = () => {
    if (!check.sendable) return;
    onSend(check.text);
    setValue("");
    inputRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || isImeEnter(event, composing.current)) return;
    const modifierSend = event.ctrlKey || event.metaKey;
    if (event.shiftKey || (!enterSends && !modifierSend)) return; // line break
    event.preventDefault();
    submit();
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="relative flex flex-col gap-2 bg-surface px-5 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      {/* Always mounted, so screen readers register the live region before an error appears. */}
      <p
        id={errorId}
        aria-live="polite"
        className={cx("font-bold text-danger", !check.error && "sr-only")}
      >
        {check.error}
      </p>
      {/* One pill holds the field and the send button, as in the reference. */}
      <div
        className={cx(
          "flex items-end gap-1 rounded-[1.5rem] border bg-surface py-1 pr-1 shadow-raised",
          showIdeas ? "pl-1" : "pl-5",
          "transition-colors ease-standard duration-fast focus-within:border-primary focus-within:ring-1 focus-within:ring-primary",
          check.error ? "border-danger" : "border-border",
        )}
      >
        {showIdeas && (
          <TopicIdeas
            onUse={(text) => {
              setValue(text);
              onTyping(true);
            }}
            returnFocus={focusInput}
          />
        )}
        <label htmlFor={id} className="sr-only">
          {copy.label}
        </label>
        <textarea
          id={id}
          ref={inputRef}
          rows={1}
          value={value}
          placeholder={copy.placeholder}
          enterKeyHint={enterSends ? "send" : "enter"}
          autoComplete="off"
          aria-invalid={check.error ? true : undefined}
          aria-describedby={cx(hintId, check.error && errorId, showCounter && counterId)}
          onChange={(event) => {
            setValue(event.target.value);
            onTyping(normalizeDraft(event.target.value) !== "");
          }}
          onBlur={() => onTyping(false)}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={onKeyDown}
          className={cx(
            "max-h-40 min-h-(--tap-target) min-w-0 flex-1 resize-none [field-sizing:content]",
            "bg-transparent py-2.5 text-body text-text placeholder:text-muted",
            // The pill's border shows focus (focus-within); no second ring inside it.
            "focus-visible:outline-none",
          )}
        />
        <button
          type="submit"
          aria-label={copy.send}
          disabled={!check.sendable}
          className={cx(
            "tap-target grid shrink-0 cursor-pointer place-items-center rounded-pill",
            "bg-brand text-on-brand transition-colors ease-standard duration-fast hover:brightness-95",
            "disabled:cursor-not-allowed disabled:bg-transparent disabled:text-muted disabled:hover:brightness-100",
          )}
          // Keep focus (and the soft keyboard) in the textarea: no blur, so no extra
          // `typing: false` before `chat.send`, and no keyboard flicker on iOS.
          onPointerDown={(event) => event.preventDefault()}
        >
          <SendIcon className="size-6" />
        </button>
      </div>
      <p id={hintId} className="sr-only">
        {enterSends ? copy.hintEnterSends : copy.hintButtonSends}
      </p>
      {showCounter && (
        <p
          id={counterId}
          className={cx(
            "self-end text-body",
            check.length > LIMITS.messageMaxCodePoints ? "font-bold text-danger" : "text-muted",
          )}
        >
          {check.length}/{LIMITS.messageMaxCodePoints}
        </p>
      )}
    </form>
  );
}
