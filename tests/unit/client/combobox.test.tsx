import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Combobox } from "../../../src/client/features/profile/Combobox";
import { Flag } from "../../../src/client/features/profile/Flag";
import { countrySearchItems } from "../../../src/client/features/profile/search";
import type { Region } from "../../../src/shared/schemas";
import { expectNoAxeViolations } from "./axe";

// UI-09: the editable combobox with list autocomplete (WAI-ARIA APG) used for country and subdivision.

const COPY = { clear: "選択を解除", resultCount: "{count}件の候補", noResults: "候補はありません" };

function Country({
  onChange = () => {},
  initial = "",
}: {
  onChange?: (value: Region | "") => void;
  initial?: Region | "";
}) {
  const [value, setValue] = useState<Region | "">(initial);
  return (
    <main>
      <h1>chatpop</h1>
      <form onSubmit={(event) => event.preventDefault()}>
        <Combobox
          label="国・地域"
          value={value}
          items={countrySearchItems("ja")}
          icon={(code) => <Flag region={code} locale="ja" decorative />}
          unsetLabel="選ばない"
          copy={COPY}
          onChange={(next) => {
            setValue(next);
            onChange(next);
          }}
        />
      </form>
    </main>
  );
}

const field = () => screen.getByRole("combobox", { name: "国・地域" }) as HTMLInputElement;
const listbox = () => screen.getByRole("listbox", { name: "国・地域" });
const activeOption = () => {
  const id = field().getAttribute("aria-activedescendant");
  return id ? document.getElementById(id) : null;
};

beforeEach(() => {
  // As index.html, for axe.
  document.documentElement.lang = "ja";
  document.title = "chatpop";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Combobox (UI-09)", () => {
  it("is a combobox with list autocomplete that controls its listbox only while open", async () => {
    const user = userEvent.setup();
    render(<Country />);
    expect(field().getAttribute("aria-autocomplete")).toBe("list");
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(field().hasAttribute("aria-controls")).toBe(false);
    expect(screen.queryByRole("listbox")).toBeNull();
    await expectNoAxeViolations();

    await user.click(field());
    expect(field().getAttribute("aria-expanded")).toBe("true");
    expect(field().getAttribute("aria-controls")).toBe(listbox().id);
    const options = within(listbox()).getAllByRole("option");
    // "Not set" first, every region, "Other" last.
    expect(options[0]?.textContent).toBe("選ばない");
    expect(options.at(-1)?.textContent).toBe("その他");
    await expectNoAxeViolations();
  });

  it("opens and moves with the arrow keys, chooses with Enter and keeps focus in the field", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Country onChange={onChange} />);
    field().focus();
    await user.keyboard("{ArrowDown}");
    expect(activeOption()?.textContent).toBe("選ばない");
    expect(activeOption()?.getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{ArrowDown}");
    const second = activeOption()?.textContent;
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenLastCalledWith(expect.stringMatching(/^[A-Z]{2}$/));
    expect(field().value).toBe(second);
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(field());

    // ↑ on a closed field opens it at the chosen option; Alt+↓ opens without moving.
    await user.keyboard("{ArrowUp}");
    expect(activeOption()?.textContent).toBe(second);
    await user.keyboard("{Escape}");
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(field().getAttribute("aria-expanded")).toBe("true");
    expect(activeOption()).toBeNull();
  });

  it("filters while typing without moving the active option, and Enter takes the first match", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Country onChange={onChange} />);
    await user.type(field(), "kor");
    // Both Koreas, by their English names (shown as a hint next to the Japanese name).
    const found = within(listbox()).getAllByRole("option");
    expect(found).toHaveLength(2);
    expect(within(listbox()).getByRole("option", { name: "韓国" })).toBeTruthy();
    expect(within(listbox()).getByRole("option", { name: "北朝鮮" })).toBeTruthy();
    expect(activeOption()).toBeNull();
    await user.keyboard("{ArrowDown}");
    const first = activeOption()?.id;
    expect(first).toBe(found[0]?.id);
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenLastCalledWith(
      within(found[1] as HTMLElement).queryByText("韓国") ? "KR" : "KP",
    );

    await user.clear(field());
    await user.type(field(), "USA{Enter}");
    expect(onChange).toHaveBeenLastCalledWith("US");
    expect(field().value).toBe("アメリカ合衆国");
  });

  it("Escape closes the list, a second Escape clears the field; Tab and blur never choose", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Country initial="JP" onChange={onChange} />);
    expect(field().value).toBe("日本");
    await user.click(field());
    await user.keyboard("{Escape}");
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(field().value).toBe("");

    // Typed text that was not chosen is dropped when focus leaves: no free text.
    await user.type(field(), "fra");
    await user.tab();
    expect(field().value).toBe("");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("clears with a visible, named button and keeps focus in the field", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Country initial="KR" onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "選択を解除" }));
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(field().value).toBe("");
    expect(document.activeElement).toBe(field());
    expect(screen.queryByRole("button", { name: "選択を解除" })).toBeNull();
  });

  it("never chooses with an IME's Enter (isComposing, keyCode 229, composition events)", () => {
    const onChange = vi.fn();
    render(<Country onChange={onChange} />);
    fireEvent.change(field(), { target: { value: "かんこく" } });
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(field(), { key: "Enter", keyCode: 229 });
    fireEvent.compositionStart(field());
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    // The list filters while composing.
    fireEvent.change(field(), { target: { value: "韓国" } });
    expect(
      within(listbox())
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["韓国"]);
    fireEvent.compositionEnd(field());
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith("KR");
  });

  it("announces the number of matches once typing settles, and the choice", () => {
    vi.useFakeTimers();
    render(<Country />);
    const live = document.querySelector('[aria-live="polite"]') as HTMLElement;
    fireEvent.change(field(), { target: { value: "k" } });
    fireEvent.change(field(), { target: { value: "ko" } });
    act(() => vi.advanceTimersByTime(300));
    fireEvent.change(field(), { target: { value: "kor" } });
    act(() => vi.advanceTimersByTime(300));
    expect(live.textContent).toBe("");
    act(() => vi.advanceTimersByTime(500));
    expect(live.textContent).toBe("2件の候補");
    fireEvent.change(field(), { target: { value: "zzz" } });
    act(() => vi.advanceTimersByTime(800));
    expect(live.textContent).toBe("候補はありません");
    fireEvent.change(field(), { target: { value: "韓国" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(live.textContent).toBe("韓国");
  });

  it("shows decorative, same-origin flags; an option is named by the country only", async () => {
    const user = userEvent.setup();
    render(<Country />);
    await user.type(field(), "한국");
    const [korea] = within(listbox()).getAllByRole("option");
    // The matching Korean name is a visual hint, hidden from the accessible name.
    expect(korea?.textContent).toContain("한국");
    const hint = korea?.querySelector("[lang='ko']");
    expect(hint?.getAttribute("aria-hidden")).toBe("true");
    const flag = korea?.querySelector("img") as HTMLImageElement;
    expect(flag.getAttribute("alt")).toBe("");
    expect(flag.getAttribute("loading")).toBe("lazy");
    // From this site's own bundle (a file, or inlined in tests), never another host.
    expect(flag.getAttribute("src")).not.toMatch(/^(https?:)?\/\//);
    await expectNoAxeViolations();
  });

  it("renders typed markup as text and never offers it as an option", async () => {
    const user = userEvent.setup();
    render(<Country />);
    await user.type(field(), "<img src=x>");
    expect(document.querySelector("img[src='x']")).toBeNull();
    // No empty listbox: the field is collapsed and says so in plain text.
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("候補はありません")).toBeTruthy();
    await expectNoAxeViolations();
  });
});
