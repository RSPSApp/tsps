import { strict as assert } from "node:assert";
import { JSDOM } from "jsdom";
import * as React from "react";

// QuestSelectPanel's start button: setSelectedQuest then emptyBar(), so a quest started from a
// searched list opens instead of leaving the filtered list on screen.
(async () => {
    const dom = new JSDOM('<!doctype html><div id="root"></div>');
    Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
    const { createRoot } = await import("react-dom/client");
    const { QuestHelperPanel } = await import("../game/plugins/questhelper/QuestHelperPanel");
    const quests = [{ questKey: "cooks_assistant", name: "Cook's Assistant", supported: true, status: "NOT_STARTED" }, { questKey: "rune_mysteries", name: "Rune Mysteries", supported: true, status: "NOT_STARTED" }];
    let state: any = { selected: "", status: "Choose a quest.", catalog: { quests, sourceCommit: "abc" }, result: null };
    const listeners = new Set<() => void>();
    const plugin: any = {
        getState: () => state,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
        selectQuest: (questKey: string) => { state = { ...state, selected: questKey }; listeners.forEach((l) => l()); },
        retry() {},
    };
    const root = createRoot(document.getElementById("root")!);
    await React.act(async () => root.render(React.createElement(QuestHelperPanel, { plugin })));
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Search quests"]')!;
    await React.act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, "cook");
        input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    assert.equal(document.querySelectorAll(".rl-qh-quest").length, 1, "the search narrows the list");
    await React.act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Start Cook\'s Assistant"]')!.click());
    assert.equal(state.selected, "cooks_assistant");
    assert.equal(!!document.querySelector('[aria-label="Quest catalog"]'), false, "starting a quest from a search opens it");
    assert.equal(!!document.querySelector('[aria-label="Selected quest"]'), true, "the quest overview is shown");
    assert.equal(document.querySelector<HTMLInputElement>('input[aria-label="Search quests"]')!.value, "", "and empties the search bar");
    await React.act(async () => root.unmount());
    console.log("Quest Helper list start button passed");
})().catch((error) => { console.error(error); process.exit(1); });
