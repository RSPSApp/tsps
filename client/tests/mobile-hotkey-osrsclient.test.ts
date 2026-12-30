import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { createScriptEvent } from "../rs/cs2/Cs2Vm";
import { ModelHighlightManager } from "../game/highlights/ModelHighlightManager";
import { EntityOverlayManager } from "../game/highlights/EntityOverlayManager";
import { TileHighlightManager } from "../game/highlights/TileHighlightManager";
import { clientOwnedOps } from "../game/menu/ClientOwnedOps";
import { isMobileClient } from "../rs/cs2/ClientType";
import { MINIMENU_BLOCK_WALK } from "../ui/menu/minimenuFilters";
import { GameState } from "../game/login/GameState";
import { ClientState } from "../game/ClientState";
import { chatHistory } from "../rs/cs2/ChatHistory";
import { interactionModes } from "../game/InteractionModes";
import { npcOpsVisibility } from "../game/NpcOpsVisibility";
import { groundObjOpsVisibility } from "../game/GroundObjOpsVisibility";
import { getTransmitCycles, resetTransmitCycles } from "../game/TransmitCycles";
import {
    TRANSMIT_VARPS,
    VARP_DESKTOP_TILE_HIGHLIGHT_SETTINGS,
    VARP_NPC_HIGHLIGHT_SETTINGS,
    VARP_SETTINGS_MOBILE_4,
    VARP_TILE_HIGHLIGHT_SETTINGS,
} from "../common/vars";

// Login script 876 does not hide the tap-to-drop overlay. OsrsClient re-runs 2359,
// 7581, 7587 and 6684 after 876 and when those varps change. The login handshake
// during LOADING_GAME must keep restored highlight bits.

const MOBILE_ROOT = 601;
const INVENTORY = 149;
const OVERLAY_UID = (MOBILE_ROOT << 16) | 112;
const INVENTORY_PANE = (MOBILE_ROOT << 16) | 119;
const INVENTORY_TAB = 3;
const SCRIPT_LOGIN_BOOTSTRAP = 876;
const SCRIPT_MOBILE_TAP_TO_DROP_REFRESH = 2359;
const SCRIPT_NPC_TAGGING_REFRESH = 7581;
const SCRIPT_TILE_HIGHLIGHT_REFRESH = 7587;
const SCRIPT_NPC_HIGHLIGHT_STYLE = 6684;
const MOBILE_ROOT_INTERFACE_ID = 601;

const sourceText = fs.readFileSync(path.resolve(__dirname, "../game/OsrsClient.ts"), "utf8");
const source = ts.createSourceFile("OsrsClient.ts", sourceText, ts.ScriptTarget.Latest, true);
const methods = new Map<string, string>();
let afterLoginBootstrap = "";
let handshakeReset = "";
let varpCallback = "";
const methodNames = new Set([
    "scheduleMobileTapToDropRefresh",
    "scheduleMobileHotkeyFeatureRefresh",
    "runClientScriptWithInts",
    "runClientScriptWhenReady",
    "resetWorld",
]);

function visit(node: ts.Node) {
    if (ts.isMethodDeclaration(node) && methodNames.has(node.name.getText(source))) {
        methods.set(node.name.getText(source), node.getText(source).replace(/^private\s+/, ""));
    }
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === "afterLoginBootstrap") {
        afterLoginBootstrap = node.initializer!.getText(source);
    }
    if (
        ts.isIfStatement(node) &&
        node.expression.getText(source) ===
            "this.controlledPlayerServerId !== -1 && this.controlledPlayerServerId !== (id | 0)"
    ) {
        handshakeReset = node.getText(source);
    }
    if (ts.isBinaryExpression(node) && node.left.getText(source) === "this.varManager.onVarpChange") {
        varpCallback = node.right.getText(source);
    }
    ts.forEachChild(node, visit);
}
visit(source);

assert.equal(methods.size, methodNames.size, "OsrsClient still has the mobile refresh and reset methods");
assert.ok(afterLoginBootstrap, "login script 876 still schedules the mobile refreshes");
assert.ok(handshakeReset, "the handshake still decides whether to keep restored varbits");
assert.ok(varpCallback, "the production varp callback is present");

const compile = (code: string) =>
    ts.transpileModule(code, {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    }).outputText;

const methodProto = new Function(
    "MOBILE_ROOT_INTERFACE_ID",
    "SCRIPT_MOBILE_TAP_TO_DROP_REFRESH",
    "SCRIPT_NPC_TAGGING_REFRESH",
    "SCRIPT_TILE_HIGHLIGHT_REFRESH",
    "SCRIPT_NPC_HIGHLIGHT_STYLE",
    "SCRIPT_MINIMENU_SETTINGS",
    "SCRIPT_DESKTOP_TILE_HIGHLIGHT_REFRESH",
    "isMobileClient",
    "clientOwnedOps",
    "chatHistory",
    "interactionModes",
    "npcOpsVisibility",
    "groundObjOpsVisibility",
    "ClientState",
    "resetTransmitCycles",
    "getTransmitCycles",
    compile(
        "class Methods {" +
            [...methods.values()].join("\n") +
            "}; return Methods.prototype;",
    ),
)(
    MOBILE_ROOT_INTERFACE_ID,
    SCRIPT_MOBILE_TAP_TO_DROP_REFRESH,
    SCRIPT_NPC_TAGGING_REFRESH,
    SCRIPT_TILE_HIGHLIGHT_REFRESH,
    SCRIPT_NPC_HIGHLIGHT_STYLE,
    7468,
    6681,
    isMobileClient,
    clientOwnedOps,
    chatHistory,
    interactionModes,
    npcOpsVisibility,
    groundObjOpsVisibility,
    ClientState,
    resetTransmitCycles,
    getTransmitCycles,
);

const runAfterLoginBootstrap = new Function(
    compile("return function() { return (" + afterLoginBootstrap + ")(); }"),
)() as (this: any) => void;
const applyHandshakeReset = new Function(
    "GameState",
    compile("return function(id) { " + handshakeReset + " }"),
)(GameState) as (this: any, id: number) => void;

const { vm } = createCacheVm();
const manager = vm.context.widgetManager;
const vars = vm.context.varManager;
const tiles = new TileHighlightManager();
const highlights = new ModelHighlightManager();
const overlays = new EntityOverlayManager();

clientOwnedOps.reset();

const client: any = Object.assign(Object.create(methodProto), {
    widgetManager: manager,
    cs2Vm: vm,
    varManager: vars,
    settings: { tapToDrop: false },
    modelHighlightManager: highlights,
    entityOverlayManager: overlays,
    tileHighlightManager: tiles,
    minimenuBlockModes: [] as number[],
    mobileTapToDropRefreshQueued: false,
    mobileHotkeyFeatureRefreshQueued: false,
    clientScripts: { loadWithRetry: async (id: number) => vm.context.loadScript(id) },
    continuousMovement: { reset() {} },
    mobileChatKeyboard: { hide() {} },
    playerEcs: { reset() {} },
    npcEcs: { reset() {} },
    npcUpdateDecoder: { reset() {} },
    npcInstances: { clearLocal() {} },
    customInterfaces: { resetSession() {} },
    serverSubInterfaces: { clear() {} },
    forgetChatboxQuestion() {},
    forgetSentInventories() {},
    burningLogMeshes: { clear() {} },
    groundItems: { clear() {} },
    playerAnimController: { reset() {} },
    replacedWorldEntities: { clear() {} },
    renderer: {
        clearMaps() {},
        getProjectileManager: () => ({ clear() {} }),
        gfxManager: { clear() {} },
        clearSessionCaches() {},
        onVarpChange() {},
    },
    menuState: { reset() {} },
    musicSystem: { stop() {} },
    soundEffectSystem: { stopAllAmbientSounds() {} },
    friendLoginUpdates: { clear() {} },
    applyAudioVarpChange() {},
    scheduleMobilePopoutLayout() {},
    applyControlSettingVars() {},
    _serverVarpSync: true,
});
(manager as any).osrsClient = client;
manager.resize(844, 390);
manager.onLoadListener = (_id: number, widget: any) => {
    if (Array.isArray(widget?.onLoad)) vm.runScriptEvent(createScriptEvent({ args: widget.onLoad, widget }), 200000);
};
manager.onLoadInvoker = (widget: any) => vm.invokeEventHandler(widget, "onLoad");
vm.context.configureTileHighlight = (
    slot: number,
    colorRgb: number | undefined,
    thickness: number,
    alphaPercent: number,
    flags: number,
) => tiles.configure(slot, colorRgb, thickness, alphaPercent, flags);
vm.context.setTileHighlight = (coordPacked: number, slot: number, group: number) => {
    tiles.set(coordPacked, slot, group);
};
vm.context.removeTileHighlight = (coordPacked: number, slot: number, group: number) => {
    tiles.remove(coordPacked, slot, group);
};
vm.context.clearTileHighlights = (slot: number) => tiles.clear(slot);
vm.context.hasTileHighlight = (coordPacked: number, slot: number, group: number) =>
    tiles.has(coordPacked, slot, group);

const overlayHidden = () => manager.getWidgetByUid(OVERLAY_UID)?.isHidden === true;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const run = (scriptId: number, ints: number[] = []) => {
    vm.runScriptEvent(createScriptEvent({ args: [scriptId, ...ints] }), 200000);
    assert.equal(vm.lastError, null, `script ${scriptId} failed: ${vm.lastError}`);
};
const ranScripts: number[] = [];
const runWithInts = client.runClientScriptWithInts.bind(client);
const runWhenReady = client.runClientScriptWhenReady.bind(client);
client.runClientScriptWithInts = (scriptId: number, args: number[]) => {
    ranScripts.push(scriptId);
    runWithInts(scriptId, args);
};
client.runClientScriptWhenReady = (
    scriptId: number,
    args: number[],
    done?: () => void,
    stillValid?: () => boolean,
) => {
    ranScripts.push(scriptId);
    runWhenReady(scriptId, args, done, stillValid);
};

async function main() {
    vars.setVarbit(16111, 1);
    vars.setVarbit(11518, 1);
    vars.setVarbit(16112, 1);
    vars.setVarcInt(171, INVENTORY_TAB);
    manager.setRootInterface(MOBILE_ROOT);
    manager.openSubInterface(INVENTORY_PANE, INVENTORY, 1);
    run(SCRIPT_LOGIN_BOOTSTRAP, [0, 0]);
    assert.equal(overlayHidden(), false, "876 does not hide the overlay that toplevel onLoad showed");

    runAfterLoginBootstrap.call(client);
    await settle();
    await settle();
    assert.equal(overlayHidden(), true, "the login follow-up hides the overlay while the inventory tab is closed");
    assert.deepEqual(ranScripts, [2359, 7581, 7587, 6684], "login script 876 then re-runs tap-to-drop, Tag, Mark tile and highlight style");
    assert.deepEqual(
        clientOwnedOps.list("npc").map((op) => op.label),
        ["Tag", "Tag-All"],
        "the login follow-up installs Tag and Tag-All from the restored tagging bit",
    );
    assert.deepEqual(
        clientOwnedOps.list("tile").map((op) => op.label),
        ["Mark tile"],
        "the login follow-up installs Mark tile from the restored tile bit",
    );

    const exported: any = { exports: null };
    new Function(
        "TRANSMIT_VARPS",
        "sendVarpTransmit",
        "isServerConnected",
        "markVarTransmit",
        "VARP_OPTION_RUN",
        "VARP_OPTION_ATTACK_PRIORITY_PLAYER",
        "VARP_OPTION_ATTACK_PRIORITY_NPC",
        "VARP_POPOUT_PANEL_SETTINGS",
        "VARP_SETTINGS_MOBILE_4",
        "VARP_NPC_HIGHLIGHT_SETTINGS",
        "VARP_TILE_HIGHLIGHT_SETTINGS",
        "VARP_DESKTOP_TILE_HIGHLIGHT_SETTINGS",
        "markStockTransmit",
        "module",
        compile("module.exports = (" + varpCallback + ");"),
    ).call(
        client,
        TRANSMIT_VARPS,
        () => {},
        () => false,
        () => {},
        173,
        1107,
        1306,
        3417,
        VARP_SETTINGS_MOBILE_4,
        VARP_NPC_HIGHLIGHT_SETTINGS,
        VARP_TILE_HIGHLIGHT_SETTINGS,
        VARP_DESKTOP_TILE_HIGHLIGHT_SETTINGS,
        () => {},
        exported,
    );
    vars.onVarpChange = exported.exports;
    ranScripts.length = 0;
    vars.setVarp(VARP_SETTINGS_MOBILE_4, vars.getVarp(VARP_SETTINGS_MOBILE_4) ^ 1);
    await settle();
    assert.deepEqual(ranScripts, [2359], "a varp 4507 change re-runs the tap-to-drop refresh");

    ranScripts.length = 0;
    clientOwnedOps.reset();
    vars.setVarp(VARP_NPC_HIGHLIGHT_SETTINGS, vars.getVarp(VARP_NPC_HIGHLIGHT_SETTINGS) ^ 1);
    await settle();
    await settle();
    assert.deepEqual(ranScripts, [7581, 7587, 6684], "a varp 3416 change re-runs Tag, Mark tile and highlight style");
    assert.deepEqual(
        clientOwnedOps.list("npc").map((op) => op.label),
        ["Tag", "Tag-All"],
        "a varp 3416 change reinstalls Tag and Tag-All",
    );

    ranScripts.length = 0;
    vars.setVarp(VARP_TILE_HIGHLIGHT_SETTINGS, vars.getVarp(VARP_TILE_HIGHLIGHT_SETTINGS) ^ 1);
    await settle();
    await settle();
    assert.deepEqual(ranScripts, [7581, 7587, 6684], "a varp 4660 change re-runs Tag, Mark tile and highlight style");

    // The mobile mode blocks Walk here. Script 7587 does nothing on desktop, so a layout change
    // while it is on would leave the ground without Walk here.
    const tileOps = () => clientOwnedOps.list("tile").map((op) => op.label);
    vars.setVarbit(16112, 1);
    await settle();
    await settle();
    assert.equal(client.minimenuBlockModes[MINIMENU_BLOCK_WALK], 0, "mobile tile highlighting blocks Walk here");
    manager.setRootInterface(161);
    ranScripts.length = 0;
    client.scheduleMobileHotkeyFeatureRefresh();
    await settle();
    await settle();
    assert.deepEqual(ranScripts, [7581, 7468, 6681, 6684], "the desktop layout runs its own tile script");
    assert.equal(client.minimenuBlockModes[MINIMENU_BLOCK_WALK], 1, "the desktop layout has Walk here back");
    assert.equal(client.settings.tapToDrop, false, "and no simulated Shift");
    assert.deepEqual(tileOps(), ["Mark tile"], "desktop tile highlighting is on by default");
    vars.setVarbit(12342, 1);
    await settle();
    await settle();
    assert.deepEqual(tileOps(), [], "All Settings row 112 removes Mark tile at once");
    vars.setVarbit(12342, 0);
    await settle();
    await settle();
    assert.deepEqual(tileOps(), ["Mark tile"], "and brings it back");
    manager.setRootInterface(MOBILE_ROOT);

    vars.setVarbit(14168, 1);
    vars.setVarbit(14169, 1);
    client.controlledPlayerServerId = 7;
    client.gameState = GameState.LOADING_GAME;
    applyHandshakeReset.call(client, 8);
    assert.equal(vars.getVarbit(14168), 1, "the login handshake keeps restored NPC highlight bits");
    assert.equal(vars.getVarbit(14169), 1, "the login handshake keeps restored highlight colour bits");

    vars.setVarbit(14168, 1);
    client.controlledPlayerServerId = 7;
    client.gameState = GameState.LOGGED_IN;
    applyHandshakeReset.call(client, 9);
    assert.equal(vars.getVarbit(14168), 0, "a world hop handshake still clears the previous account's varbits");
}

main()
    .then(() => {
        console.log("OsrsClient mobile login, varp and handshake refresh: ok");
    })
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
