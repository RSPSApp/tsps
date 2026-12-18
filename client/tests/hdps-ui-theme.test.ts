import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import type { WidgetNode } from "../widgets/WidgetNode";
import { HdpsConfig, migrateHdpsInterfaceChoice } from "../game/plugins/hdps/src/HdpsConfig";
import { HdpsWidgetAppearance, selectHdpsUiTheme } from "../game/plugins/hdps/src/HdpsUiTheme";
import type { HdpsUiThemeData, HdpsUiWidgetRule } from "../game/plugins/hdps/src/HdpsUiThemeData";

const theme = (id: string, widgets: HdpsUiWidgetRule[] = []): HdpsUiThemeData => ({ id, name: id, sprites: [], widgets });
const group = 12;
const widget = (fileId: number, type = 3): WidgetNode => ({
    groupId: group, fileId, uid: (group << 16) | fileId, type, parentUid: -1,
    width: 20, height: 20, x: 0, y: 0, scrollX: 0, scrollY: 0, scrollWidth: 0, scrollHeight: 0,
    isHidden: false, textColor: 0x445566,
});

test("appearance uses the historical asset only for 2010", () => {
    const themes = ["default", "2008", "osrs", "2009", "2010", "dark"].map(id => theme(id));
    assert.deepEqual(Object.values(HdpsConfig.items.appearance.enum!), ["osrs", "2010"]);
    assert.equal(selectHdpsUiTheme({ uiThemes: themes }, "2010")?.id, "2010");
    assert.equal(selectHdpsUiTheme({ uiThemes: themes }, "osrs"), undefined);
    assert.equal(selectHdpsUiTheme({ uiThemes: [themes[0]] }, "2010"), undefined);
});

test("cache import defaults enable the HDPS presentation and restore render distance", () => {
    const manager = new ConfigManager(undefined);
    const config = manager.getConfig(HdpsConfig);
    manager.setConfiguration("hdps", "loginScreen", false);
    manager.setConfiguration("hdps", "renderDistance", 120);
    manager.setDefaultConfiguration(HdpsConfig, true);
    for (const key of ["loginScreen", "itemIcons", "playerModels", "npcModels", "worldModels", "smoothAnimations",
        "replacementAnimations", "textures", "terrain", "water", "smoothScenery", "lighting", "fog", "sky", "customRenderDistance"] as const) {
        assert.equal(config[key](), true, key);
    }
    assert.equal(config.appearance(), "2010");
    assert.equal(config.renderDistance(), 64);
    assert.equal(HdpsConfig.resetOnAssetImport, true);
});

test("retired appearance values migrate without changing explicit OSRS and 2010 choices", () => {
    for (const [previous, custom, expected] of [
        ["Off", undefined, "2010"], ["Custom", "Dark", "2010"], ["Custom", "OSRS", "osrs"],
        ["Year2009", undefined, "2010"], ["Year2010", undefined, "2010"], ["OSRS", undefined, "osrs"],
    ] as const) {
        const manager = new ConfigManager(undefined);
        const selection = manager.getConfig(HdpsConfig);
        assert.equal(selection.appearance(), "2010");
        manager.setConfiguration("hdps", "appearance", previous);
        if (custom) manager.setConfiguration("hdps", "activeUiTheme", custom);
        migrateHdpsInterfaceChoice(manager);
        migrateHdpsInterfaceChoice(manager);
        assert.equal(selection.appearance(), expected);
        assert.equal(manager.getConfiguration("hdps", "activeUiTheme"), undefined);
    }
    const manager = new ConfigManager(undefined);
    manager.setConfiguration("hdps", "interfaceTheme", true);
    migrateHdpsInterfaceChoice(manager);
    assert.equal(manager.getConfig(HdpsConfig).appearance(), "2010");
    assert.equal(manager.getConfiguration("hdps", "interfaceTheme"), undefined);
});

test("widget paint follows script, static parent and dynamic slot while preserving source properties", () => {
    const parent = widget(11, 0);
    const first = { ...widget(0x8000, 5), childIndex: 0, fileId: -1, parentUid: parent.uid };
    const last = { ...widget(0x8001, 5), childIndex: 1, fileId: -1, parentUid: parent.uid };
    parent.children = [first, last];
    const lookup = (uid: number) => uid === parent.uid ? parent : undefined;
    const rule = { group, children: [11], scripts: [274], dynamicChildren: [-1], type: 5, newType: 3, opacity: 72,
        color: 0x123456, varbits: [{ id: 4608, value: 1 }] };
    let varbit = 0;
    const appearance = new HdpsWidgetAppearance(theme("custom", [rule]), () => varbit);
    assert.equal(appearance.onScriptFinished(274, lookup), false);
    varbit = 1;
    assert.equal(appearance.onScriptFinished(275, lookup), false);
    assert.equal(appearance.onScriptFinished(274, lookup), true);
    assert.deepEqual(appearance.paint(last, parent), { color: 0x123456, transparency: 72, type: 3, fill: true });
    assert.equal(appearance.paint(first, parent), undefined);
    assert.equal(last.type, 5);
    assert.equal(last.textColor, 0x445566);
    const added = { ...widget(0x8002, 5), childIndex: 2, fileId: -1, parentUid: parent.uid };
    parent.children.push(added);
    assert.equal(appearance.paint(last, parent), undefined);
    assert.equal(appearance.paint(added, parent)?.color, 0x123456);
    varbit = 0;
    assert.equal(appearance.paint(added, parent), undefined);
});

test("ambiguous script paints are inferred only after the matching script runs", () => {
    const target = widget(34);
    const rule = { group, children: [34], scripts: [85], baseColor: 0x445566, color: 0x33ffaa,
        activeWidget: true, type: 3 };
    const paint = new HdpsWidgetAppearance(theme("custom", [rule,
        { ...rule, scripts: [86], color: 0xaaff33 },
    ]), () => 0);
    const lookup = (uid: number) => uid === target.uid ? target : undefined;
    assert.equal(paint.paint(target), undefined);
    assert.equal(paint.onScriptFinished(85, lookup, widget(33)), false);
    assert.equal(paint.onScriptFinished(85, lookup, target), true);
    assert.equal(paint.paint(target)?.color, 0x33ffaa);
    assert.equal(paint.onScriptFinished(86, lookup, target), true);
    assert.equal(paint.paint(target)?.color, 0xaaff33);
});
