import { type ReactNode, useState } from "react";
import { Bubble, Button, Card, Dialog, Input, Logo, TextArea } from "../components";
import { PassportCheck, Switch, SyncBadge, type SyncState } from "../features/passport/ui";
import { ChatPreview } from "./ChatPreview";
import { EndedPreview } from "./EndedPreview";
import { ErrorPreview } from "./ErrorPreview";
import { WaitingPreview } from "./WaitingPreview";

/**
 * Dev-only component gallery for reviewing the Acid Green foundations.
 * Open `/?gallery` while running `pnpm dev`; production builds never include this module.
 */
export function Gallery() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [switchOn, setSwitchOn] = useState(true);
  if (new URLSearchParams(window.location.search).get("gallery") === "waiting")
    return <WaitingPreview />;
  if (new URLSearchParams(window.location.search).get("gallery") === "chat") return <ChatPreview />;
  if (new URLSearchParams(window.location.search).get("gallery") === "ended")
    return <EndedPreview />;
  if (new URLSearchParams(window.location.search).get("gallery") === "error")
    return <ErrorPreview />;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-content flex-col gap-8 px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))]">
      <header className="flex flex-col items-center gap-3 text-center">
        <Logo width={200} />
        <p className="font-display text-lead font-extrabold text-primary">No names. Just vibes.</p>
        <p className="text-body text-text">知らない誰かと、気ままにおしゃべり。</p>
        <p className="rounded-pill bg-surface px-4 py-1 text-body text-text">
          Component gallery (dev only)
        </p>
      </header>

      <Section title="Colors">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ["primary", "bg-primary text-on-primary"],
              ["background", "bg-background text-primary"],
              ["accent", "bg-accent text-text"],
              ["surface", "bg-surface text-text"],
              ["text", "bg-text text-surface"],
              ["muted", "bg-muted text-surface"],
              ["danger", "bg-danger text-on-primary"],
            ] as const
          ).map(([name, className]) => (
            <div
              key={name}
              className={`rounded-control px-3 py-4 text-body font-bold shadow-soft ${className}`}
            >
              {name}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-col gap-3">
          <Button size="lg" block>
            はじめる
          </Button>
          <div className="flex flex-wrap gap-3">
            <Button>Primary</Button>
            <Button variant="inverse">Inverse</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">通報する</Button>
            <Button shape="rounded" variant="secondary">
              Rounded
            </Button>
            <Button disabled>Disabled</Button>
          </div>
        </div>
      </Section>

      <Section title="Card">
        <Card as="section" aria-labelledby="gallery-card-title">
          <h3
            id="gallery-card-title"
            className="font-display text-title font-extrabold text-primary"
          >
            会話が終了しました
          </h3>
          <p className="mt-2 text-body text-text">
            相手が会話を終了しました。また新しい誰かと話してみませんか？
          </p>
          <p className="mt-2 text-body text-muted">
            補助テキストは surface 上でのみ muted を使います。
          </p>
        </Card>
      </Section>

      <Section title="Chat bubbles">
        <div className="flex flex-col gap-3 rounded-card bg-surface p-4">
          <Bubble author="partner" text="こんにちは！今日なにしてた？" />
          <Bubble author="own" text="散歩してたよ〜 天気よかった" />
          <Bubble
            author="partner"
            text={
              "長い URL も折り返します: https://example.com/a/very/long/path/that/should/wrap/nicely/in/the/bubble\n改行もそのまま <b>HTMLは解釈しない</b>"
            }
          />
        </div>
      </Section>

      <Section title="Inputs">
        <Card className="flex flex-col gap-4">
          <Input
            label="ニックネーム（例）"
            placeholder="入力してください"
            hint="ここに補足を表示します。"
          />
          <Input label="エラー表示" defaultValue="!!!" error="使えない文字が含まれています。" />
          <TextArea label="メッセージ" placeholder="メッセージを入力" />
        </Card>
      </Section>

      <Section title="POP Passport">
        <p className="text-body text-text">
          Screens:{" "}
          <a className="font-bold underline" href="/passport">
            /passport
          </a>
          ,{" "}
          <a className="font-bold underline" href="/passport/settings">
            /passport/settings
          </a>
          . The new-stamp notice: send <code>/stamp JP</code> in{" "}
          <a className="font-bold underline" href="/?gallery=chat">
            the chat preview
          </a>
          .
        </p>
        <div className="flex flex-wrap gap-2">
          {(["off", "synced", "pending", "unavailable"] as SyncState[]).map((state) => (
            <SyncBadge key={state} state={state} />
          ))}
        </div>
        <Switch
          checked={switchOn}
          label="スタンプを集める"
          hint="Switch: the state is also written as text."
          onChange={setSwitchOn}
        />
        <PassportCheck siteKey={null} onToken={() => {}} />
      </Section>

      <Section title="Dialog">
        <Button variant="secondary" className="self-start" onClick={() => setDialogOpen(true)}>
          ダイアログを開く
        </Button>
        <Dialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          title="会話を終了しますか？"
          description="終了すると、この会話には戻れません。"
          actions={
            <>
              <Button variant="ghost" onClick={() => setDialogOpen(false)}>
                キャンセル
              </Button>
              <Button onClick={() => setDialogOpen(false)}>終了する</Button>
            </>
          }
        />
      </Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-title font-extrabold text-primary">{title}</h2>
      {children}
    </section>
  );
}
