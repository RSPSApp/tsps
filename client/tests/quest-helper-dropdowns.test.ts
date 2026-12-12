import { strict as assert } from "node:assert";
import { JSDOM } from "jsdom";
import * as React from "react";

// QuestHelperPanel.makeNewDropdown: a RuneLite (FlatLaf) JComboBox, not the browser's native menu.
// Its popup lists every value through DropdownRenderer: the row under the mouse is the selected
// one (light grey text on the list background), the others white on dark grey.
(async () => {
    const dom = new JSDOM('<!doctype html><div id="root"></div><div id="outside"></div>');
    Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
    const { createRoot } = await import("react-dom/client");
    const { QuestHelperPanel, defaultSettings } = await import("../game/plugins/questhelper/QuestHelperPanel");
    const quests = [{ questKey: "cooks_assistant", name: "Cook's Assistant", supported: true, status: "NOT_STARTED" }];
    let state: any = { selected: "", status: "Choose a quest.", catalog: { quests, sourceCommit: "abc" }, result: null };
    let settings: any = { ...defaultSettings(), filterListBy: "SHOW_ALL" };
    const listeners = new Set<() => void>();
    const writes: [string, unknown][] = [];
    const plugin: any = {
        getState: () => state,
        getConfig: () => settings,
        setConfig: (key: string, value: unknown) => { writes.push([key, value]); settings = { ...settings, [key]: value }; state = { ...state }; listeners.forEach((l) => l()); },
        subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
        selectQuest() {},
        retry() {},
    };
    const root = createRoot(document.getElementById("root")!);
    await React.act(async () => root.render(React.createElement(QuestHelperPanel, { plugin })));
    const rows = [...document.querySelectorAll(".rl-qh-dropdown")];
    assert.equal(rows.length, 3);
    assert.equal(!!document.querySelector(".rl-qh-dropdown select"), false, "no native select: its menu is the browser's, not RuneLite's");
    const combo = () => document.querySelector<HTMLButtonElement>('.rl-qh-dropdown [aria-label="Filters"]')!;
    assert.equal(combo().textContent, "Show All");
    assert.equal(combo().getAttribute("aria-expanded"), "false");
    assert.equal(!!document.querySelector('[role="listbox"]'), false, "closed until clicked");

    await React.act(async () => combo().click());
    const options = () => [...document.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')];
    assert.deepEqual(options().map((o) => o.textContent), ["Show All", "Show Meets Reqs", "Free To Play", "Members", "Quest", "Miniquest", "Achievement Diary", "Generic Helper", "Skill Helper", "Skill Free To Play", "Skill Members", "Player Made Quests"], "QuestFilter.displayFilters, titleCased");
    const selected = () => options().filter((o) => o.getAttribute("aria-selected") === "true").map((o) => o.textContent);
    assert.deepEqual(selected(), ["Show All"], "opens on the current value");
    await React.act(async () => { options()[3].dispatchEvent(new dom.window.MouseEvent("mouseover", { bubbles: true })); });
    assert.deepEqual(selected(), ["Members"], "the row under the mouse is the selected one");
    await React.act(async () => { options()[3].dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); });
    assert.deepEqual(writes, [["filterListBy", "MEMBERS"]], "picking writes the config key");
    assert.equal(!!document.querySelector('[role="listbox"]'), false, "and closes the popup");
    assert.equal(combo().textContent, "Members");

    await React.act(async () => combo().click());
    assert.equal(!!document.querySelector('[role="listbox"]'), true);
    await React.act(async () => { document.getElementById("outside")!.dispatchEvent(new dom.window.MouseEvent("mousedown", { bubbles: true })); });
    assert.equal(!!document.querySelector('[role="listbox"]'), false, "a click elsewhere closes it");
    const key = (k: string) => React.act(async () => { combo().dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: k, bubbles: true })); });
    await React.act(async () => combo().click());
    await key("Escape");
    assert.equal(!!document.querySelector('[role="listbox"]'), false, "Escape closes it");
    assert.equal(writes.length, 1, "closing without picking writes nothing");

    // The list's keys: Down opens it on the current value, Down/Up move, Enter takes the row.
    await key("ArrowDown");
    assert.deepEqual(selected(), ["Members"], "Down opens on the current value");
    await key("ArrowDown"); await key("ArrowDown"); await key("ArrowUp");
    assert.deepEqual(selected(), ["Quest"]);
    await key("Enter");
    assert.deepEqual(writes.at(-1), ["filterListBy", "QUEST"]);
    assert.equal(!!document.querySelector('[role="listbox"]'), false, "Enter closes it");

    // Focus leaving the box closes the popup, as Swing's does.
    await React.act(async () => combo().click());
    const search = document.querySelector<HTMLInputElement>('input[aria-label="Search quests"]')!;
    await React.act(async () => { combo().dispatchEvent(new dom.window.FocusEvent("focusout", { bubbles: true, relatedTarget: search })); });
    assert.equal(!!document.querySelector('[role="listbox"]'), false, "Tab away closes it");
    await React.act(async () => root.unmount());
    console.log("Quest Helper dropdowns passed");
})().catch((error) => { console.error(error); process.exit(1); });
