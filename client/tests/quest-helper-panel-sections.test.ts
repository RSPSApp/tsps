// The open quest's sections behave like RuneLite's QuestStepPanel: only the current one is open,
// a header click toggles, the current section moving opens the new one and closes the old one,
// the lock box collapses and reopens, and a group opens when a child section is current. No directions or current-step boxes above them.
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";

const section = (index: number, active: boolean, extra: any = {}): any => ({ index, title: `Section ${index}`, hidden: false, active, lockable: false,
    requirements: [], recommended: [], steps: [{ text: [`Step ${index}`], active, faded: false }], ...extra });
const result = (sections: any[]): any => ({ protocol: 1, session: "s", sequence: 1, questKey: "cooks_assistant", sourceCommit: "abc", status: "active",
    activeStep: { id: "s", text: ["Talk to the cook."], targets: [], requirements: [{ name: "Egg", met: false }], dialogueChoices: [{ text: "Yes." }], widgets: [], overlays: [], recommended: [], teleports: [] },
    panels: [], diagnostics: [], sections });

test("sections open, close and lock like QuestStepPanel", async () => {
    const dom = new JSDOM("<!doctype html><div id='root'></div>", { url: "http://localhost/" });
    Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { QuestHelperPanel } = await import("../game/plugins/questhelper/QuestHelperPanel");

    let state: any = { selected: "cooks_assistant", status: "Guided route active", catalog: { sourceCommit: "abc", quests: [{ questKey: "cooks_assistant", name: "Cook's Assistant", supported: true }] },
        result: result([section(0, true), section(1, false, { lockable: true, locked: false, unlockable: true }), section(2, false)]) };
    const listeners = new Set<() => void>();
    const locks: any[] = [];
    const plugin: any = { getState: () => state, subscribe: (l: () => void) => { listeners.add(l); return () => listeners.delete(l); }, selectQuest() {}, retry() {},
        lockSection: (...a: any[]) => locks.push(a), getDirection: () => ({ bearing: 90, text: "Target east, 5 tiles away." }) };
    const publish = (next: any) => React.act(async () => { state = { ...state, result: next }; listeners.forEach(l => l()); });

    const root = createRoot(document.getElementById("root")!);
    await React.act(async () => root.render(React.createElement(QuestHelperPanel, { plugin })));
    const doc = dom.window.document;
    const header = (i: number) => [...doc.querySelectorAll<HTMLButtonElement>(".rl-qh-section-toggle")].find(b => b.textContent === `Section ${i}`)!;
    const isOpen = (i: number) => header(i).getAttribute("aria-expanded") === "true";
    const shown = (text: string) => doc.body.textContent!.includes(text);

    assert.ok(!doc.querySelector("[aria-label='Quest directions']") && !doc.querySelector("[aria-label='Current quest step']"), "no boxes above the sections");
    assert.ok(!shown("Target east") && !shown("Dialogue choices"), "directions and dialogue choices are not in the sidebar");
    assert.ok(!doc.querySelector(".rl-qh-section img"), "section headers have no arrow icon");
    assert.ok(isOpen(0) && !isOpen(1) && !isOpen(2), "only the current section is open");
    assert.ok(shown("Step 0") && !shown("Step 1"), "a collapsed section hides its steps");
    assert.ok(header(0).closest(".rl-qh-active"), "the current section is highlighted");
    assert.equal(doc.querySelector(".rl-qh-steps")!.tagName, "UL", "steps are not numbered");

    await React.act(async () => header(1).click());
    assert.ok(isOpen(1) && shown("Step 1"), "a header click opens a section");
    await React.act(async () => header(1).click());
    assert.ok(!isOpen(1), "and closes it again");

    await publish(result([section(0, false), section(1, true, { lockable: true, locked: false, unlockable: true }), section(2, false)]));
    assert.ok(!isOpen(0) && isOpen(1), "the old current section closes, the new one opens");

    const lockBox = () => header(1).closest(".rl-qh-section")!.querySelector<HTMLInputElement>(".rl-qh-lock")!;
    await React.act(async () => lockBox().click());
    assert.deepEqual(locks.at(-1), [1, true]); assert.ok(!isOpen(1), "ticking the lock box collapses the section");
    await publish(result([section(0, false), section(1, true, { lockable: true, locked: true, unlockable: true }), section(2, false)]));
    await React.act(async () => lockBox().click());
    assert.deepEqual(locks.at(-1), [1, false]); assert.ok(isOpen(1), "unticking it opens it again");
    await publish(result([section(0, false), section(1, true, { lockable: true, locked: true, unlockable: false }), section(2, false)]));
    assert.ok(!isOpen(1) && lockBox().disabled, "a lock the game forces collapses it once");
    await React.act(async () => header(1).click());
    assert.ok(isOpen(1), "and the player can still open it");

    // QuestSectionSection: a group is current, open and orange when one of its child sections is.
    await publish(result([section(0, true), section(4, false, { steps: [], children: [section(5, false), section(6, false)] })]));
    assert.ok(!isOpen(4), "a group with no current section is closed");
    await publish(result([section(0, false), section(4, false, { steps: [], children: [section(5, false), section(6, true)] })]));
    assert.ok(isOpen(4) && header(4).closest(".rl-qh-active"), "the group of the current section opens and is highlighted");
    assert.ok(isOpen(6) && !isOpen(5) && shown("Step 6"), "inside it only the current child is open");
    await publish(result([section(0, true), section(4, false, { steps: [], children: [section(5, false), section(6, false)] })]));
    assert.ok(!isOpen(4) && isOpen(0), "the group closes when the current step leaves it");

    await publish(result([section(0, false), section(1, false, { requirements: [{ name: "Bucket", met: true }], recommended: [{ name: "Food", met: true }] }), section(2, true)]));
    await React.act(async () => header(1).click());
    assert.ok(shown("Bring the following items:") && shown("Optionally bring the following items:"), "RuneLite's section item headers");

    // A new step inside the same section re-applies the highlight, undoing what the player opened or closed.
    const step = (id: string, sections: any[]) => ({ ...result(sections), activeStep: { ...result([]).activeStep, id } });
    await publish(step("a", [section(0, true), section(1, false), section(2, false)]));
    await React.act(async () => { header(2).click(); header(0).click(); });
    assert.ok(!isOpen(0) && isOpen(2));
    await publish(step("b", [section(0, true), section(1, false), section(2, false)]));
    assert.ok(isOpen(0) && !isOpen(2), "a new active step reopens the current section and closes the rest");

    // Another quest starts with fresh sections, not the last quest's open ones.
    await React.act(async () => header(2).click());
    assert.ok(isOpen(2));
    await React.act(async () => { state = { ...state, selected: "b", result: { ...step("b", [section(0, false), section(1, true), section(2, false)]), questKey: "b" } }; listeners.forEach(l => l()); });
    assert.ok(isOpen(1) && !isOpen(2) && !isOpen(0), "a new quest's sections start closed except the current one");

    await React.act(async () => root.unmount());
});
