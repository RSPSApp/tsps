// The panel around the quest looks and behaves like RuneLite's QuestHelperPanel: a plain "Quest Helper"
// title, the cog swapping the search bar and quest for "Choose Assist Level" (Full, Medium, Minimum), no
// status line or diagnostics while the helper works, a grey message under the search bar while there is
// nothing to list, and requirement links underlined only on hover.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";

const quests = [{ questKey: "cooks_assistant", name: "Cook's Assistant", supported: true }];
const active: any = { protocol: 1, session: "s", sequence: 1, questKey: "cooks_assistant", sourceCommit: "abc", status: "active", activeStep: null, panels: [], diagnostics: [],
    sections: [{ index: 0, title: "Section 0", hidden: false, active: true, lockable: false, requirements: [], recommended: [], steps: [{ text: ["Talk to the cook."], active: true, faded: false }] }] };

test("panel chrome matches QuestHelperPanel", async () => {
    const dom = new JSDOM("<!doctype html><div id='root'></div>", { url: "http://localhost/" });
    Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { QuestHelperPanel } = await import("../game/plugins/questhelper/QuestHelperPanel");

    let state: any = { selected: "cooks_assistant", status: "Guided route active", catalog: { sourceCommit: "abc", quests }, result: active };
    let chosen = true;
    const selected: string[] = [];
    const listeners = new Set<() => void>();
    const applied: string[] = [];
    const plugin: any = { getState: () => state, subscribe: (l: () => void) => { listeners.add(l); return () => listeners.delete(l); }, selectQuest: (key: string) => selected.push(key), retry() {},
        assistanceLevel: () => "medium", assistanceChosen: () => chosen, applyAssistance: (level: string) => { applied.push(level); chosen = true; } };
    const publish = (next: any) => React.act(async () => { state = { ...state, ...next }; listeners.forEach(l => l()); });
    const root = createRoot(document.getElementById("root")!);
    await React.act(async () => root.render(React.createElement(QuestHelperPanel, { plugin })));
    const doc = dom.window.document;
    const text = () => doc.body.textContent!;
    const cog = () => doc.querySelector<HTMLButtonElement>(".rl-qh-title button")!;

    // Working helper: title, search, quest. Nothing else.
    assert.equal(doc.querySelector(".rl-qh-title span")!.textContent, "Quest Helper");
    assert.equal(cog().title, "Change your settings");
    assert.ok(!doc.querySelector("[role='status']") && !text().includes("Guided route active"), "no status line while the helper works");
    assert.ok(!text().includes("Helper diagnostics") && !text().includes("Reconnect helper"), "no diagnostics or reconnect button while the helper works");
    assert.ok(doc.querySelector("input[type='search']") && text().includes("Talk to the cook."));
    assert.ok(!doc.querySelector<HTMLInputElement>("input[type='search']")!.placeholder, "IconTextField has no placeholder");

    // The cog swaps the search bar and the quest for the assist levels, Full first.
    await React.act(async () => cog().click());
    assert.equal(cog().getAttribute("aria-pressed"), "true");
    assert.ok(!doc.querySelector("input[type='search']") && !text().includes("Talk to the cook."), "settings view replaces search and quest");
    assert.ok(text().includes("Choose Assist Level"));
    const buttons = [...doc.querySelectorAll<HTMLButtonElement>(".rl-qh-assist button")];
    assert.deepEqual(buttons.map(b => b.textContent), ["Use full assistance", "Use medium assistance", "Use minimum assistance"]);
    assert.deepEqual(buttons.map(b => b.classList.contains("rl-qh-assist-button-active")), [false, true, false], "the level in use is highlighted");
    await React.act(async () => cog().click());
    assert.ok(doc.querySelector("input[type='search']") && text().includes("Talk to the cook."), "the cog brings the quest back");

    // Picking a level leaves the settings view.
    await React.act(async () => cog().click());
    await React.act(async () => doc.querySelector<HTMLButtonElement>(".rl-qh-assist button")!.click());
    assert.deepEqual(applied, ["full"]);
    assert.ok(text().includes("Talk to the cook."));

    // A quest started before a level was picked shows only the levels, like setSelectedQuest.
    chosen = false;
    await publish({});
    assert.ok(text().includes("Choose Assist Level") && !doc.querySelector("input[type='search']"));
    assert.equal(cog().getAttribute("aria-pressed"), "true");
    await React.act(async () => cog().click());
    assert.deepEqual(selected, [""], "the cog backs out to the quest list without starting the quest");
    chosen = true;
    await publish({});

    // Waiting for the helper's first answer: a grey message under the search bar, no diagnostics flash.
    await publish({ result: null, status: "Waiting for a fresh game snapshot…" });
    assert.equal(doc.querySelector(".rl-qh-search-panel .rl-qh-message")?.textContent, "Waiting for a fresh game snapshot…");
    assert.ok(!text().includes("Reconnect helper") && !text().includes("Helper diagnostics"));

    // A server error frame or failed request is not a wait: the player gets diagnostics and Reconnect.
    await publish({ result: null, status: "Select a quest before evaluating", failed: true });
    assert.equal(doc.querySelector(".rl-qh-search-panel .rl-qh-message")?.textContent, "Select a quest before evaluating");
    assert.ok(text().includes("Reconnect helper"), "a failed session can be restarted from the panel");
    await publish({ failed: false });

    // A route the helper can't guide says so in plain words.
    await publish({ result: { ...active, status: "unsupported" }, status: "This route is unsupported" });
    assert.equal(doc.querySelector(".rl-qh-search-panel .rl-qh-message")?.textContent, "This route is unsupported");

    // A broken helper keeps the diagnostics, but not in the settings view.
    await publish({ result: { ...active, status: "unavailable", diagnostics: [{ code: "MISSING_STATE", message: "Need widget" }] }, status: "Quest Helper is unavailable" });
    assert.equal(doc.querySelector(".rl-qh-search-panel .rl-qh-message")?.textContent, "Quest Helper is unavailable");
    assert.ok(text().includes("Helper diagnostics") && text().includes("Reconnect helper"));
    await React.act(async () => cog().click());
    assert.ok(!text().includes("Reconnect helper"), "the settings view shows only the levels");
    await React.act(async () => cog().click());

    // No quest matches the search: the same grey message spot, under the search bar.
    await publish({ selected: "", result: null, status: "Choose a quest." });
    const input = doc.querySelector<HTMLInputElement>("input[type='search']")!;
    await React.act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, "zzzz");
        input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    assert.equal(doc.querySelector(".rl-qh-search-panel .rl-qh-message")?.textContent, "There are no quests available that match your current filters");
    assert.equal(text().split("match your current filters").length, 2);

    // Logged out: RuneLite's questListMessage, once.
    await publish({ selected: "", result: null, catalog: null, status: "Log in to use Quest Helper." });
    assert.equal(text().split("Please log in to see available quests").length, 2);
    assert.ok(!text().includes("Log in to use Quest Helper."));
    await React.act(async () => root.unmount());
});

test("the session marks errors apart from waits", async () => {
    const { QuestHelperSession } = await import("../game/plugins/questhelper/QuestHelperSession");
    const session = new QuestHelperSession(() => {}, () => "s");
    session.select("cooks_assistant");
    assert.equal(session.getState().failed, false, "selecting is a wait");
    session.fail("Quest Helper engine returned 503");
    assert.equal(session.getState().failed, true, "fail() is an error");
    session.wait("Waiting for server skill state.");
    assert.equal(session.getState().failed, false, "wait() is not");
    session.fail("Quest Helper engine returned 503");
    session.restart("Reconnecting to Quest Helper…");
    assert.equal(session.getState().failed, false, "restarting clears it");
    session.fail("Unknown quest");
    session.select("");
    assert.equal(session.getState().failed, false, "choosing another quest clears it");
});

test("fonts and colours match QuestHelperPanel", () => {
    const css = readFileSync(new URL("../game/sidebar/SidebarPanels.css", import.meta.url), "utf8");
    // Every declaration block whose selector list names this selector.
    const rule = (selector: string) => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
        .filter(([, selectors]) => selectors.replace(/\/\*[\s\S]*?\*\//g, "").split(",").some(s => s.trim() === selector)).map(m => m[2]).join("\n");
    assert.match(rule(".rl-qh-title"), /font-family: var\(--rl-font\);/, "title and quest name are the plain font, not bold");
    assert.match(rule(".rl-sidebar-panel .rl-qh-quest-header h3"), /font-family: inherit/, "the quest name h3 does not pick up the bold heading font");
    assert.match(rule(".rl-qh-quest-header"), /height: 30px;[\s\S]*padding: 5px 5px 5px 10px;[\s\S]*background: var\(--rl-darker-gray\)/, "actionsContainer: 30 tall, inset 5 5 5 10, DARKER_GRAY");
    assert.match(rule(".rl-qh-req-link"), /text-decoration: none/, "requirement links are not underlined until hovered");
    assert.match(rule(".rl-qh-req-link:hover"), /text-decoration: underline/);
    assert.match(rule(".rl-qh-icon-button.rl-qh-settings[aria-pressed=\"true\"]"), /var\(--rl-light-gray\)/, "the open cog is LIGHT_GRAY");
    for (const selector of [".rl-qh-note", ".rl-qh-none", ".rl-sidebar-panel .rl-qh-message"]) assert.match(rule(selector), /color: #808080/, `${selector} is Color.GRAY`);
});
