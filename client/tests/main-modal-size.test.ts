import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { MAIN_MODAL_CHILD, loadGameframePaneRedirect, setRootKeepingModalSize } from "../game/widgets/gameframePanes";
import { decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
const { createCacheVm } = require("../scripts/cache/cs2-sweep");

// The size of the main window's slot belongs to the window in it. The server's own PacketSender opens
// windows on the cache's real gameframes, and their toplevel scripts size the slot (issue 11336).
const clientRoot = process.cwd();
process.chdir(path.resolve(__dirname, "../../server")); // the server reads its data relative to its folder
const { PacketSender } = require("../../server/dist/net/packet/PacketSender");
process.chdir(clientRoot);

const MAIN_MODAL = (161 << 16) | MAIN_MODAL_CHILD;
const MENU = 187, WORKBENCH = 397, LEAGUE_RELICS = 655, LEAGUE_AREAS = 512;
const ORDINARY = [512, 334];

function openGameframe(root: number, width = 1200, height = 800) {
    const { vm } = createCacheVm();
    const wm = vm.context.widgetManager, vars = vm.context.varManager;
    const errors: unknown[] = [];
    vm.logError = (error: unknown) => errors.push(error);
    wm.osrsClient = { camera: { computeViewportMetricsForSize: (w: number, h: number) => ({ viewportWidth: w, viewportHeight: h }) } };
    wm.onLoadListener = (_: number, widget: any) => vm.runScriptEvent({ args: widget.onLoad, widget });
    wm.onSubChangeInvoker = (widget: any) => vm.invokeEventHandler(widget, "onSubChange");
    wm.onSubChangeListener = (_: number, widget: any) => vm.runScriptEvent({ args: widget.onSubChange, widget });
    const paneOn = (gameframe: number) => gameframe === 161 ? MAIN_MODAL
        : (gameframe << 16) | loadGameframePaneRedirect(vm.context.enumTypeLoader, gameframe)!.get(MAIN_MODAL_CHILD)!;
    const run = (scriptId: number, args: any[]) => vm.run(vm.context.loadScript(scriptId),
        args.filter((arg) => typeof arg === "number"), args.filter((arg) => typeof arg === "string"));
    let shown = root;
    const scripts: any[] = [];
    const receive = (packet: Buffer) => {
        const { payload } = decodeServerPacket(packet) as any;
        if (payload.action === "open_sub") {
            assert.equal(payload.targetUid, MAIN_MODAL);
            wm.openSubInterface(paneOn(shown), payload.groupId, payload.type);
            for (const { scriptId, args } of payload.postScripts ?? []) run(scriptId, args);
        } else if (payload.action === "close_sub") {
            wm.closeSubInterface(paneOn(shown));
        } else if (payload.action === "set_root") {
            const moved = wm.getSubInterface(paneOn(shown)) !== undefined;
            const transfers = new Map<number, number>(moved ? [[paneOn(shown), paneOn(payload.groupId)]] : []);
            shown = payload.groupId;
            setRootKeepingModalSize(wm, vars, shown, transfers, new Set(moved ? [MAIN_MODAL] : []));
        } else if (payload.scriptId > 0) {
            scripts.push([payload.scriptId, ...payload.args]);
            run(payload.scriptId, payload.args);
        }
    };
    let interfaceId = -1;
    const sender = new PacketSender({
        getInterfaceId: () => interfaceId, setInterfaceId: (id: number) => { interfaceId = id; },
        isPlayerBot: () => false, getAttribute: () => undefined, setAttribute() {},
        getFrameUpdater: () => ({ clearGroup() {} }),
        getSession: () => ({ sendClientPacket: receive, write() {} }),
    });
    wm.resize(width, height);
    wm.setRootInterface(root);
    const box = (widget: any) => [widget.x, widget.y, widget.width, widget.height];
    return {
        sender, scripts, errors,
        slot: () => {
            const pane = wm.getWidgetByUid(paneOn(shown));
            wm.ensureLayout(pane);
            return [pane.width, pane.height];
        },
        /** Every widget of the open window, so a stretched header or a moved scrollbar shows. */
        layout: (group: number) => [...wm.getGroup(group).widgetsByUid.values()].map((widget: any) => {
            wm.ensureLayout(widget);
            return box(widget);
        }),
        close: () => sender.closeSubInterface(MAIN_MODAL),
        expanded: (group: number) => sender.sendInterfaceScript(917, [-1, -3]).sendSubInterface(MAIN_MODAL, group, 0),
    };
}
type Frame = ReturnType<typeof openGameframe>;
const expand: Array<[string, (frame: Frame) => void]> = [
    ["917 before the open", (f) => f.expanded(LEAGUE_RELICS)],
    ["2524 as a client script", (f) => f.sender.sendClientScript(2524, -1, -3).sendSubInterface(MAIN_MODAL, LEAGUE_RELICS, 0)],
    ["917 as a post script", (f) => f.sender.sendSubInterface(MAIN_MODAL, LEAGUE_RELICS, 0,
        { postScripts: [{ scriptId: 917, args: [-1, -3] }] })],
];

for (const root of [161, 164]) {
    test(`gameframe ${root}: menus after an expanded window open as they do on their own`, () => {
        const fresh = openGameframe(root);
        const own = new Map([MENU, WORKBENCH].map((group) => {
            fresh.sender.sendInterface(group);
            assert.deepEqual(fresh.slot(), ORDINARY);
            const layout = fresh.layout(group);
            fresh.close();
            return [group, layout];
        }));
        assert.deepEqual(fresh.scripts, [], "ordinary windows need no reset");
        for (const [name, open] of expand) {
            for (const closeFirst of [true, false]) {
                const frame = openGameframe(root);
                open(frame);
                if (closeFirst) frame.close();
                for (const group of [WORKBENCH, MENU, MENU]) {
                    frame.sender.sendInterface(group);
                    assert.deepEqual(frame.slot(), ORDINARY, `${group} after ${name}, closed first: ${closeFirst}`);
                    assert.deepEqual(frame.layout(group), own.get(group), `${group} after ${name}`);
                    frame.close();
                }
                assert.deepEqual(frame.errors, []);
            }
        }
    });

    test(`gameframe ${root}: an expanded window keeps its size`, () => {
        const frame = openGameframe(root);
        frame.expanded(LEAGUE_RELICS);
        const size = frame.slot();
        assert.ok(size[0] > 800 && size[1] > 500, `the whole view, not ${size}`);
        frame.sender.sendSubInterface(MAIN_MODAL, LEAGUE_RELICS, 0);
        assert.deepEqual(frame.slot(), size, "opened again in place");
        frame.expanded(LEAGUE_AREAS);
        assert.deepEqual(frame.slot(), size, "another expanded window");
        assert.deepEqual(frame.scripts, [[917, -1, -3], [917, -1, -3]], "no reset between them");

        const other = root === 161 ? 164 : 161;
        frame.sender.sendRootInterface(other);
        const direct = openGameframe(other);
        direct.expanded(LEAGUE_AREAS);
        assert.deepEqual(frame.slot(), direct.slot(), "moved to the other layout");
        frame.close();
        frame.sender.sendInterface(MENU);
        assert.deepEqual(frame.slot(), ORDINARY, "and the next menu is ordinary there");
    });
}

test("fixed mode and mobile keep their one size, and a black backdrop does not stay", () => {
    for (const [root, width, height] of [[548, 765, 503], [601, 900, 480]]) {
        const frame = openGameframe(root, width, height);
        frame.expanded(LEAGUE_RELICS);
        frame.close();
        frame.sender.sendInterface(MENU);
        assert.deepEqual(frame.slot(), ORDINARY, `gameframe ${root}`);
        assert.deepEqual(frame.scripts.at(-1), [917, -1, -1], "not 2524, which may close a phone's side panel");
    }
    const frame = openGameframe(161);
    frame.sender.sendInterfaceScript(2524, [0, 0]).sendInterface(LEAGUE_RELICS);
    frame.close();
    frame.sender.sendInterface(MENU);
    assert.deepEqual(frame.scripts, [[2524, 0, 0], [917, -1, -1]]);
});
