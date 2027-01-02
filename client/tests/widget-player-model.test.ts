import assert from "node:assert/strict";
import { test } from "node:test";

import { Opcodes } from "../rs/cs2/Opcodes";
import type { HandlerMap } from "../rs/cs2/handlers/HandlerTypes";
import { registerWidgetOps } from "../rs/cs2/handlers/WidgetOps";

// A model widget shows the last model that was set, and its item before the player.

const noop = () => {};
const canvas: any = { width: 800, height: 600, style: {}, addEventListener: noop, getContext: () => ({}) };
(globalThis as any).window ??= { addEventListener: noop, devicePixelRatio: 1 };
(globalThis as any).document ??= { createElement: () => ({ ...canvas }), addEventListener: noop };

const handlers: HandlerMap = new Map();
registerWidgetOps(handlers);

test("a script's new model takes the place of the player or head before it", () => {
    const setters: [name: keyof typeof Opcodes, flag?: string][] = [
        ["CC_SETMODEL"], ["IF_SETMODEL"], ["CC_SETMODEL_LOC"], ["IF_SETMODEL_LOC"], ["IF_SETNPCMODEL"],
        ["CC_SETNPCHEAD", "isNpcChathead"], ["CC_SETPLAYERHEAD_SELF", "isPlayerChathead"], ["CC_SETPLAYERMODEL_SELF", "isPlayerModel"],
    ];
    for (const [name, flag] of setters) {
        const widget: any = { uid: 7, isNpcChathead: true, npcTypeId: 1, isPlayerChathead: true, isPlayerModel: true, playerAppearance: { equip: [-1] } };
        handlers.get(Opcodes[name] as number)!({
            intStack: Int32Array.from([50, 50, 0, 0]), intStackSize: 2, activeWidget: widget, dotWidget: null,
            widgetManager: { getWidgetByUid: () => widget, invalidateWidgetRender: noop },
        } as any, 0, null);
        const set = ["isNpcChathead", "isPlayerChathead", "isPlayerModel"].filter((key) => widget[key]);
        assert.deepEqual([set, widget.npcTypeId], [flag ? [flag] : [], flag === "isNpcChathead" ? 50 : undefined], name);
        assert.equal(widget.playerAppearance, undefined, `${name} keeps no earlier look of the player`);
    }
});

test("an item is drawn before the player", async () => {
    const { createWidgetsOverlay } = await import("../widgets/gl/widgetsOverlayFactory");
    const drawn: string[] = [];
    const overlay: any = createWidgetsOverlay({
        app: { gl: { canvas } },
        osrsClient: {
            controlledPlayerServerId: 1,
            playerEcs: { getIndexForServerId: () => 0, getAppearance: () => ({ gender: 0, colors: [], kits: [], equip: [] }) },
        },
        playerModelLoader2D: { buildStaticModelFromEquipment: () => ({}) },
        model2DRenderer: {
            renderModelInstanceToCanvasExtents: () => drawn.push("player"),
            renderItemToCanvasExtents: (id: number) => drawn.push(`item ${id}`),
        },
    } as any);
    const draw = (widget: object) => overlay.ctx.getRenderModelCanvas()(-1, { widget }, 32, 32);
    for (const player of [{ isPlayerModel: true, modelType: 5 }, { modelType: 7 }, { contentType: 328 }]) {
        draw({ ...player, itemId: -1 });
        draw({ ...player, itemId: 4151 });
        assert.deepEqual(drawn.splice(0), ["player", "item 4151"]);
    }
});
