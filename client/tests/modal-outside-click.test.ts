import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { setCustomInterface } from "../common/gamemode/GamemodeContentStore";
import { getWorldClickBlockingWidgetAtPoint } from "../game/widgets/interaction/widgetClickProbe";
import { isCloseOnOutsideClickModalTarget } from "../game/widgets/gameframePanes";
import { WidgetManager } from "../widgets/WidgetManager";
import { createCacheVm } from "../scripts/cache/cs2-sweep";

// OSRS mounts the bank (and other main modals) into the gameframe's mainmodal
// pane, which in the standard layout is the whole 512x334 viewport. The pane is
// larger than the mounted interface. A click on the world outside the interface
// content must not be swallowed by the pane: the client closes the modal and the
// click still walks/interacts. A click on the interface itself still blocks, and
// a chatbox modal (dialogue) keeps blocking without the close-on-outside rule.

const ROOT = 161;
const MAIN_MODAL = (ROOT << 16) | 16;
const CHAT_MODAL = (162 << 16) | 566;
const BANK = 12;

function widget(uid: number, x: number, y: number, width: number, height: number, extra = {}): any {
    return {
        uid,
        groupId: (uid >>> 16) & 0xffff,
        fileId: uid & 0xffff,
        type: 0,
        x,
        y,
        width,
        height,
        hidden: false,
        isHidden: false,
        ...extra,
    };
}

function managerFor(hostUid: number, group: number, closeOnOutsideClick: boolean): any {
    const root = widget(ROOT << 16, 0, 0, 765, 503);
    const host = widget(hostUid, 0, 0, 512, 334);
    const mounted = widget(group << 16, 0, 0, 488, 330);
    const frame = widget((group << 16) | 1, 0, 0, 488, 330);
    const groups = new Map<number, any[]>([
        [ROOT, [root]],
        [group, [mounted, frame]],
    ]);
    return {
        rootInterface: ROOT,
        interfaceParents: new Map<number, any>([
            [hostUid, { group, type: 0, closeOnOutsideClick }],
        ]),
        getInputRoots: () => [root, mounted],
        getAllGroupRoots: (id: number) => groups.get(id) ?? [],
        getStaticChildrenByParentUid: (uid: number) => {
            if (uid === root.uid) return [host];
            if (uid === mounted.uid) return [frame];
            return [];
        },
        getWidgetByUid: (uid: number) => {
            for (const list of groups.values()) {
                const found = list.find((candidate) => candidate.uid === uid);
                if (found) return found;
            }
            return uid === host.uid ? host : undefined;
        },
        getWidgetFlags: (w: any) => w?.flags ?? 0,
    };
}

// The whole viewport is the bank pane, but the bank content is 488x330. A click
// beyond that content is a world click, so no widget blocks it.
const mainModal = managerFor(MAIN_MODAL, BANK, true);
assert.equal(
    getWorldClickBlockingWidgetAtPoint(mainModal, null, 500, 332),
    null,
    "a world click outside the main modal content is not blocked by its pane",
);
assert.ok(
    getWorldClickBlockingWidgetAtPoint(mainModal, null, 100, 100),
    "a click on the main modal content is still captured",
);

// A chatbox modal keeps blocking, even where its pane has no child: dialogues
// are not closed by clicking the world.
const chatModal = managerFor(CHAT_MODAL, 217, false);
assert.ok(
    getWorldClickBlockingWidgetAtPoint(chatModal, null, 100, 332),
    "a chatbox modal keeps blocking input",
);

// A pane with the close-on-outside flag but content under the click is still the
// interface's own surface, not the world behind it.
assert.ok(
    getWorldClickBlockingWidgetAtPoint(mainModal, null, 487, 329),
    "the last pixel of the mounted interface still captures the click",
);

// Cannon repair is IF1: component 0 is the painted background, not a stretch container.
const cached = createCacheVm().vm.context.widgetManager;
cached.getGroup(409);
const cannon = managerFor(MAIN_MODAL, 409, true);
const rootWidget = cannon.getInputRoots()[0];
const baseChildren = cannon.getStaticChildrenByParentUid;
const baseWidget = cannon.getWidgetByUid;
cannon.getInputRoots = () => [rootWidget];
cannon.getAllGroupRoots = (group: number) => cached.getAllGroupRoots(group);
cannon.getStaticChildrenByParentUid = (uid: number) => (uid >>> 16) === 409
    ? cached.getStaticChildrenByParentUid(uid) : baseChildren(uid);
cannon.getWidgetByUid = (uid: number) => (uid >>> 16) === 409
    ? cached.getWidgetByUid(uid) : baseWidget(uid);
assert.equal(cached.getWidgetByUid(409 << 16)?.type, 3);
assert.ok(getWorldClickBlockingWidgetAtPoint(cannon, null, 250, 40),
    "the native repair background blocks world walking even between its buttons");
for (const [child, x, y] of [[1, 30, 120], [2, 90, 120], [3, 160, 120], [7, 380, 270], [8, 350, 150], [9, 300, 260]]) {
    assert.equal(getWorldClickBlockingWidgetAtPoint(cannon, null, x, y)?.uid, (409 << 16) | child,
        `native repair component ${child} receives its click`);
}
assert.equal(getWorldClickBlockingWidgetAtPoint(cannon, null, 520, 340), null,
    "clicks outside the repair interface still reach the world");

// A side modal mounted as a modal (trade's 336 and the shop's 301 inventories, type 0) cuts the
// widgets drawn before its pane out of the hit stack, the resizable side panel's background
// (161:38, no-click-through) among them. A click on the panel that misses the modal's items
// still lands on that background and must not walk (or close the trade).
{
    const { vm } = createCacheVm();
    const manager = vm.context.widgetManager;
    manager.resize(998, 768);
    manager.onLoadListener = (_: number, w: any) => vm.runScriptEvent({ args: w.onLoad, widget: w });
    manager.setRootInterface(ROOT);
    manager.openSubInterface((ROOT << 16) | 79, 149, 1);
    const panelPoints = [[745, 475], [925, 725], [745, 725], [925, 475], [836, 472]];
    for (const [x, y] of panelPoints) {
        assert.ok(getWorldClickBlockingWidgetAtPoint(manager, null, x, y), `inventory side panel ${x},${y} blocks`);
    }
    for (const side of [336, 301]) {
        manager.openSubInterface((ROOT << 16) | 74, side, 0, true);
        for (const [x, y] of panelPoints) {
            assert.equal(getWorldClickBlockingWidgetAtPoint(manager, null, x, y)?.uid, (ROOT << 16) | 38,
                `side modal ${side}: the panel background at ${x},${y} takes the click`);
        }
        assert.equal(getWorldClickBlockingWidgetAtPoint(manager, null, 400, 300), null,
            `side modal ${side}: the world beside the panel still takes the click`);
        manager.closeSubInterface((ROOT << 16) | 74);
    }
}

// The fixed frame's gravestone pane (toplevel:gravestone, 548:40) sits over the game view with its
// cache op1 flag. With no grave its script hides the icon and clears the "Grave info" op, and the
// spot is world again; with a grave the op is back and the pane takes the click.
{
    const { vm } = createCacheVm();
    const manager = vm.context.widgetManager;
    manager.resize(765, 503);
    manager.onLoadListener = (_: number, w: any) => vm.runScriptEvent({ args: w.onLoad, widget: w });
    manager.setRootInterface(548);
    const pane = manager.getWidgetByUid((548 << 16) | 40);
    const refresh = () => vm.runScriptEvent({ args: pane.onVarTransmit, widget: pane });
    const [x, y] = [pane.x + 15, pane.y + 12];
    assert.ok(manager.getWidgetFlags(pane) & 2, "the pane keeps its cache op1 flag");
    refresh();
    assert.equal(getWorldClickBlockingWidgetAtPoint(manager, null, x, y), null,
        "no grave: the empty gravestone pane does not stop a walk");
    vm.context.varManager.setVarbit(10465, 900); // gravestone_duration
    refresh();
    assert.equal(getWorldClickBlockingWidgetAtPoint(manager, null, x, y)?.uid, pane.uid,
        "a grave: the gravestone timer takes the click (Grave info)");
}

// Only the gameframe's main and side modal panes close on an outside click. The
// chatbox (dialogue) and display modal panes do not, and neither does an overlay
// mounted in the mainmodal pane.
assert.equal(isCloseOnOutsideClickModalTarget((ROOT << 16) | 16, 0), true, "main modal");
assert.equal(isCloseOnOutsideClickModalTarget((ROOT << 16) | 74, 3), true, "side modal");
assert.equal(isCloseOnOutsideClickModalTarget(CHAT_MODAL, 0), false, "chatbox modal");
assert.equal(isCloseOnOutsideClickModalTarget((165 << 16) | 39, 0), false, "display modal");
assert.equal(isCloseOnOutsideClickModalTarget((ROOT << 16) | 16, 1), false, "overlay");

// The mount records the pane's close-on-outside rule so the client can send
// IF_CLOSE from the world click path.
const real = new WidgetManager({} as never, {
    loadWidgetGroup(groupId: number) {
        const root = { ...widget(groupId << 16, 0, 0, 512, 334), parentUid: -1, rawWidth: 512, rawHeight: 334 };
        const widgets = [root];
        if (groupId === ROOT) {
            for (const childId of [16, 74]) {
                widgets.push({
                    ...widget((ROOT << 16) | childId, 0, 0, 512, 334),
                    parentUid: root.uid,
                    rawWidth: 512,
                    rawHeight: 334,
                });
            }
        } else {
            widgets.push({
                ...widget((groupId << 16) | 1, 0, 0, 488, 330),
                parentUid: root.uid,
                rawWidth: 488,
                rawHeight: 330,
            });
        }
        return { root, widgets: new Map(widgets.map((node) => [node.uid, node])) };
    },
    unloadGroup() {},
    getAvailableGroups: () => [ROOT, BANK],
    clearCache() {},
} as never);
real.setRootInterface(ROOT);
real.openSubInterface(MAIN_MODAL, BANK, 0, true);
assert.equal(real.interfaceParents.get(MAIN_MODAL)?.closeOnOutsideClick, true);
real.openSubInterface((ROOT << 16) | 74, BANK, 3, true);
assert.equal(real.interfaceParents.get((ROOT << 16) | 74)?.closeOnOutsideClick, true);

async function checkPersistentPanel(): Promise<void> {
    (globalThis as any).self = globalThis;
    require.extensions[".glsl"] = (module, file) => { module.exports = readFileSync(file, "utf8"); };
    for (const extension of [".png", ".jpg", ".webp"]) {
        require.extensions[extension] = (module, file) => { module.exports = file; };
    }
    const { OsrsClient } = await import("../game/OsrsClient");
    const group = 30132;
    setCustomInterface({ groupId: group, widgets: [widget(group << 16, 0, 0, 488, 330)],
        lifecycle: { persistOnWorldInteraction: true, blocksGameplay: false } });
    const widgetManager = managerFor(MAIN_MODAL, group, true);
    const host = Object.assign(Object.create(OsrsClient.prototype), { widgetManager });
    const sideUid = (ROOT << 16) | 74;
    widgetManager.interfaceParents.set(sideUid, { group: BANK, type: 3, closeOnOutsideClick: true });

    assert.equal(getWorldClickBlockingWidgetAtPoint(widgetManager, null, 500, 332), null);
    assert.equal(host.hasCloseOnOutsideClickModal(), false,
        "an outside click over the world sends no global IF_CLOSE while the persistent panel is mounted");
    widgetManager.interfaceParents.delete(MAIN_MODAL);
    assert.equal(host.hasCloseOnOutsideClickModal(), true, "ordinary modals still close on an outside click");
}

void checkPersistentPanel().then(() => console.log("modal outside click tests passed"));
