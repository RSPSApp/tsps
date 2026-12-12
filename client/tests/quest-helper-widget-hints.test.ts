import { strict as assert } from "node:assert";
import { QuestHelperWidgetHintOverlay, widgetHintRects } from "../game/plugins/questhelper/QuestHelperOverlays";
import { parseHelperResponse, type WidgetHighlightRule } from "../game/plugins/questhelper/QuestHelperProtocol";

// A live widget tree: uid is the packed id; dynamic children have childIndex >= 0.
let nextUid = 1 << 30;
const widgets = new Map<number, any>();
const hiddenUids = new Set<number>();
const node = (packed: number | undefined, x: number, y: number, extra: any = {}) => {
    const uid = packed ?? nextUid++;
    const w = { uid, _absX: x, _absY: y, _absWidth: 10, _absHeight: 10, ...extra };
    if (packed !== undefined) widgets.set(packed, w);
    return w;
};
const dyn = (parent: any, ...kids: any[]) => {
    parent.children = kids.map((k, i) => (k ? Object.assign(k, { parentUid: parent.uid, childIndex: i }) : null));
    return parent;
};
const statics = new Map<number, any[]>();
const manager: any = {
    findLoadedWidget: (g: number, c: number) => widgets.get((g << 16) | c),
    isEffectivelyHidden: (uid: number) => hiddenUids.has(uid),
    getStaticChildrenByParentUid: (uid: number) => statics.get(uid) ?? [],
};
const rect = (w: any) => ({ x: w._absX, y: w._absY, w: 10, h: 10 });

// WidgetStep: the widget, or its dynamic child; nothing while hidden.
const piano = node((554 << 16) | 20, 5, 5);
const pianoParent = dyn(node((554 << 16) | 21, 0, 0), node(undefined, 1, 1), node(undefined, 2, 2));
assert.deepEqual(widgetHintRects(manager, [{ kind: "step", id: (554 << 16) | 20 }]), [rect(piano)]);
assert.deepEqual(widgetHintRects(manager, [{ kind: "step", id: (554 << 16) | 21, child: 1 }]), [rect(pianoParent.children[1])]);
hiddenUids.add(piano.uid);
assert.deepEqual(widgetHintRects(manager, [{ kind: "step", id: (554 << 16) | 20 }]), []);
// PuzzleStep's buttons have no hidden check upstream.
assert.deepEqual(widgetHintRects(manager, [{ kind: "button", id: (554 << 16) | 20 }]), [rect(piano)]);
// Closed interfaces draw nothing.
assert.deepEqual(widgetHintRects(manager, [{ kind: "step", id: (555 << 16) | 1 }]), []);

// WidgetHighlight with checkChildren and an item check: the shop slot with the knife, visited
// through getChildren and getDynamicChildren alike, so it is filled twice as upstream fills it.
const knife = node(undefined, 40, 0, { itemId: 946 });
const shop = dyn(node((300 << 16) | 16, 30, 0), node(undefined, 30, 0, { itemId: 1931 }), knife);
assert.deepEqual(widgetHintRects(manager, [{ kind: "widget", id: (300 << 16) | 16, children: true, itemId: 946 }]), [rect(knife), rect(knife)]);
// Without checkChildren only the widget itself, and only if it passes the checks.
assert.deepEqual(widgetHintRects(manager, [{ kind: "widget", id: (300 << 16) | 16 }]), [rect(shop)]);
assert.deepEqual(widgetHintRects(manager, [{ kind: "widget", id: (300 << 16) | 16, itemId: 946 }]), []);
// childChildId: that child of getChildren.
assert.deepEqual(widgetHintRects(manager, [{ kind: "widget", id: (300 << 16) | 16, child: 1 }]), [rect(knife)]);
// Text and rough-name checks.
const make = node((270 << 16) | 13, 60, 0, { opBase: "<col=ff9040>Bronze bar</col>", text: "Smelt" });
assert.deepEqual(widgetHintRects(manager, [{ kind: "widget", id: (270 << 16) | 13, name: "Bronze" }]), [rect(make)]);
assert.deepEqual(widgetHintRects(manager, [{ kind: "widget", id: (270 << 16) | 13, text: "Cook" }]), []);
// Widget.getText / getName give non-breaking spaces as plain spaces.
const smelt = node((270 << 16) | 14, 120, 0, { opBase: "Iron\u00a0bar", text: "Smelt\u00a0all" });
assert.deepEqual(widgetHintRects(manager, [{ kind: "widget", id: (270 << 16) | 14, name: "Iron bar", text: "Smelt all" }]), [rect(smelt)]);

// SpellWidgetHighlight: the static child whose untagged name is the spell's.
const spellList = node((218 << 16) | 3, 0, 100);
const varrock = node((218 << 16) | 30, 80, 100, { opBase: "<col=00ff00>Varrock Teleport</col>" });
statics.set(spellList.uid, [node((218 << 16) | 29, 70, 100, { opBase: "Lumbridge Home Teleport" }), varrock]);
assert.deepEqual(widgetHintRects(manager, [{ kind: "spell", id: (218 << 16) | 3, name: "Varrock Teleport" }]), [rect(varrock)]);
hiddenUids.add(spellList.uid);
assert.deepEqual(widgetHintRects(manager, [{ kind: "spell", id: (218 << 16) | 3, name: "Varrock Teleport" }]), []);

// EmoteStep: the emote with the step's sprite, while the emote window exists.
const clap = node(undefined, 90, 200, { spriteId: 711 });
dyn(node((216 << 16) | 2, 80, 200), node(undefined, 80, 200, { spriteId: 700 }), clap);
const emote: WidgetHighlightRule = { kind: "emote", id: (216 << 16) | 2, window: 216 << 16, spriteId: 711 };
assert.deepEqual(widgetHintRects(manager, [emote]), []);
node(216 << 16, 0, 0);
assert.deepEqual(widgetHintRects(manager, [emote]), [rect(clap)]);

// QuestSyncStep: the quest's row, only while it is inside the list's view.
node((399 << 16) | 6, 0, 300, { _absHeight: 50 });
const row = node(undefined, 0, 320, { text: "Cook's Assistant" });
const rows = dyn(node((399 << 16) | 7, 0, 300), node(undefined, 0, 310, { text: "Black Knights' Fortress" }), row);
const quest: WidgetHighlightRule = { kind: "quest", id: (399 << 16) | 7, list: (399 << 16) | 6, name: "Cook's Assistant" };
assert.deepEqual(widgetHintRects(manager, [quest]), [rect(row)]);
row._absY = 360;
assert.deepEqual(widgetHintRects(manager, [quest]), []);
assert.equal(rows.children.length, 2);

// The overlay follows "Display widget hints" and fills at alpha 65 with a 1 px outline.
const drawn: any[] = [];
const renderer = { drawRect: (...a: any[]) => drawn.push(["fill", ...a]), drawPolyline: (...a: any[]) => drawn.push(["line", ...a]) };
let showWidgetHints = true;
const overlay = new QuestHelperWidgetHintOverlay({
    active: () => true,
    step: () => ({ widgetHighlights: [{ kind: "button", id: (554 << 16) | 20 }] }) as any,
    snapshot: () => undefined,
    settings: () => ({ showWidgetHints, targetOverlayColor: 0xff00ffff }) as any,
    client: () => ({ widgetManager: manager }),
    overlayPanel: () => undefined,
});
assert.deepEqual(overlay.draw({ renderer } as any), [rect(piano)]);
assert.deepEqual(drawn[0], ["fill", 5, 5, 10, 10, [0, 1, 1, 65 / 255]]);
assert.deepEqual(drawn[1], ["line", [[5, 5], [15, 5], [15, 15], [5, 15]], 1, [0, 1, 1, 1], true]);
showWidgetHints = false;
assert.equal(overlay.signature(), "");
assert.deepEqual(overlay.draw({ renderer } as any), []);

// The protocol carries the rules and rejects malformed ones.
const response = (widgetHighlights: unknown) => ({ protocol: 1, session: "s", sequence: 1, questKey: "q", sourceCommit: "c", status: "active", panels: [], diagnostics: [],
    activeStep: { id: "a", text: [], targets: [], requirements: [], dialogueChoices: [], widgets: [], overlays: [], widgetHighlights } });
assert.deepEqual((parseHelperResponse(response([emote, quest])) as any).activeStep.widgetHighlights, [emote, quest]);
assert.equal(parseHelperResponse(response([{ kind: "nope", id: 1 }])), null);
assert.equal(parseHelperResponse(response([{ kind: "step", id: "1" }])), null);

console.log("quest helper widget hints passed");
