// A left-click on a widget that offers no op sends nothing to the server, as the OSRS client
// sends a widget op only when that op's bit is in the widget's op mask (r241 Client
// widgetDefaultMenuAction). Our client turned such a click into IF_BUTTON1 (sendWidgetAction's
// default op 1): a click on the chatbox's bare container 162:37, under a dialogue box where the
// chat scrollbar sits, reached the server as op 1 and closed the dialogue (a cutscene's line,
// leaving the scene stuck until a relog).
import assert from "node:assert/strict";

import { processWidgetClickInput } from "../game/widgets/input/widgetClickInput";
import { buildWidgetActionPayload } from "../game/widgets/widgetActionPayload";
import { flushPackets, setPacketSocket } from "../network/packet";
import { state } from "../network/serverConnection/state";

const sent: Uint8Array[] = [];
(globalThis as any).WebSocket = { OPEN: 1 };
state.socket = { readyState: 1, send: (packet: Uint8Array) => sent.push(new Uint8Array(packet)) } as any;
setPacketSocket(state.socket);

const handledHere: unknown[] = [];

function click(widget: any, flags: number): number[] {
    sent.length = 0;
    const deps = {
        handleWidgetAction: (event: any) => handledHere.push(event.widget),
        getCustomInterfaces: () => ({
            handleWidgetFocus: () => false,
            handleWidgetClick: () => false,
            rowIdAt: () => undefined,
            handleWidgetOp: () => undefined,
            handleRowOp: () => undefined,
        }),
        getCs2Vm: () => ({ invokeEventHandler: () => true }),
        getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }),
        handleTradeWidgetAction: () => false,
        buildWidgetActionPayload: (event: any) => buildWidgetActionPayload(undefined, event),
        resolveTransmitFlagWidget: (w: any) => w,
        executeScriptListener: () => undefined,
        getTransmitCycles: () => ({ cycleCntr: 0 }),
        getPlayerDesign: () => ({ handleWidgetAction: () => false }),
    } as any;
    const frame = { input: { leftClickX: 10, leftClickY: 10 }, collectFromAllRoots: () => [widget], getWidgetFlags: () => flags } as any;
    const widgetManager = {
        getWidgetByUid: () => undefined,
        getWidgetFlags: () => flags,
        getWidgetOpMask: () => 0,
        invalidateWidgetRender: () => undefined,
        invalidateAll: () => undefined,
    } as any;
    const widgetInteraction = {
        clickedWidget: null,
        clickedWidgetParent: null,
        clickedWidgetHandled: false,
        resolveClickedWidgetParent: () => null,
        handleTradeRequestChatClick: () => false,
        isWidgetDraggable: () => false,
    } as any;
    processWidgetClickInput(
        deps,
        { cachedHoverHits: null } as any,
        frame,
        widgetManager,
        widgetInteraction,
        (w: any) => ({ option: w.actions?.[0] ?? "", target: "" }),
        true,
    );
    flushPackets();
    // Each packet's first byte is its opcode.
    return sent.map((packet) => packet[0]);
}

// 162:37 as the cache defines it: an empty layer, no op text, no events; a script gives it a press handler.
const chatLayer = (extra: any = {}) => ({
    uid: (162 << 16) | 37,
    groupId: 162,
    fileId: 37,
    childIndex: -1,
    type: 0,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    eventHandlers: { onClick: {} },
    ...extra,
});

assert.deepEqual(click(chatLayer(), 0), [], "a click on a widget with no op enabled sends nothing");
// The same click where the server enabled op 1 (IF_SETEVENTS transmit bit 1) goes out as IF_BUTTON1 (23).
assert.deepEqual(click(chatLayer(), 1 << 1), [23], "op 1's transmit bit still sends IF_BUTTON1");

// A legacy close button (buttonType 3) goes to the close handler, which sends IF_CLOSE: never to
// the server as a button click, although its op is enabled.
const closeButton = chatLayer({ isIf3: false, type: 5, buttonType: 3, actions: ["Close"] });
assert.deepEqual(click(closeButton, 1 << 1), [], "a close button sends no IF_BUTTON1");
assert.deepEqual(handledHere, [closeButton]);

console.log("widget click no-op sends nothing passed");
