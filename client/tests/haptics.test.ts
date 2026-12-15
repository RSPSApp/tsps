import assert from "node:assert/strict";
import { test } from "node:test";

import { HAPTIC_PULSE_MS, HapticEvent, haptic, setHapticGameOption, setHapticTouchSource } from "../game/input/Haptics";
import { InputManager } from "../game/InputManager";
import { DEFAULT_TOUCH_CONTROLS } from "../game/input/TouchControlsConfig";
import { DEFAULT_LONG_PRESS_MS, applyTouchGameOption, minimenuLongPressMs } from "../game/settings/allSettingsClient";
import { processWidgetDragInput } from "../game/widgets/input/widgetDragInput";
import { MenuOpcode } from "../ui/menu/MenuState";
import { dispatchMenuAction } from "../ui/menu/menuEvents";

function withNavigator<T>(value: unknown, run: () => T): T {
    const before = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { configurable: true, value });
    try {
        return run();
    } finally {
        if (before) Object.defineProperty(globalThis, "navigator", before);
        else delete (globalThis as any).navigator;
    }
}

test("a pulse needs its setting on and a finger behind it", () => {
    const pulses: number[] = [];
    withNavigator({ vibrate: (ms: number) => (pulses.push(ms), true) }, () => {
        let touch = true;
        setHapticTouchSource(() => touch);
        for (const event of [HapticEvent.OP, HapticEvent.DRAG, HapticEvent.MINIMENU_OPEN, HapticEvent.MINIMENU_ENTRY_HOVER]) {
            setHapticGameOption(event, 0);
        }
        assert.equal(haptic(HapticEvent.OP), false, "off until the cache's settings script turns it on");

        // Script 4618: options 2-4 are 1 - the "disabled" varbit, option 5 is the "enabled" varbit.
        setHapticGameOption(2, 1);
        setHapticGameOption(3, 1);
        setHapticGameOption(4, 1);
        setHapticGameOption(5, 0);
        setHapticGameOption(6, 600); // the long-press option is not a haptic switch
        assert.equal(haptic(HapticEvent.OP), true);
        assert.equal(haptic(HapticEvent.DRAG), true);
        assert.equal(haptic(HapticEvent.MINIMENU_OPEN), true);
        assert.equal(haptic(HapticEvent.MINIMENU_ENTRY_HOVER), false, "entry hover is off by default");
        assert.deepEqual(pulses, [HAPTIC_PULSE_MS, HAPTIC_PULSE_MS, HAPTIC_PULSE_MS]);

        touch = false;
        assert.equal(haptic(HapticEvent.OP), false, "a mouse click does not vibrate the device");
        assert.equal(pulses.length, 3);
    });
});

test("without the Vibration API the pulse is a switch toggled through its label", () => {
    const clicks: string[] = [];
    const made: any[] = [];
    const element = (tag: string) => {
        const node: any = {
            tag, style: {}, attrs: {} as Record<string, string>, children: [] as any[],
            setAttribute(name: string, value: string) { this.attrs[name] = value; },
            appendChild(child: any) { this.children.push(child); },
            click() { clicks.push(tag); },
        };
        made.push(node);
        return node;
    };
    const body = element("body");
    const beforeDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", { configurable: true, value: { body, createElement: element } });
    try {
        withNavigator({}, () => {
            setHapticTouchSource(() => true);
            setHapticGameOption(HapticEvent.OP, 1);
            assert.equal(haptic(HapticEvent.OP), true);
            assert.equal(haptic(HapticEvent.OP), true);
        });
    } finally {
        if (beforeDocument) Object.defineProperty(globalThis, "document", beforeDocument);
        else delete (globalThis as any).document;
    }
    assert.deepEqual(clicks, ["label", "label"]);
    const label = body.children[0];
    assert.equal(body.children.length, 1, "one hidden switch, reused");
    assert.equal(label.style.display, "none");
    assert.equal(label.children[0].type, "checkbox");
    assert.equal(label.children[0].attrs.switch, "");
});

test("a long-press pulses once as it opens the minimenu", () => {
    const pulses: number[] = [];
    withNavigator({ vibrate: (ms: number) => (pulses.push(ms), true) }, () => {
        const input = new InputManager();
        (input as any).isTouch = true;
        setHapticTouchSource(() => input.isTouch);
        setHapticGameOption(HapticEvent.MINIMENU_OPEN, 1);
        input.applyTouchLongPress(100, 100);
        assert.deepEqual(pulses, [HAPTIC_PULSE_MS]);
        setHapticGameOption(HapticEvent.MINIMENU_OPEN, 0);
        input.applyTouchLongPress(100, 100);
        assert.equal(pulses.length, 1, "the setting turns it off");
    });
});

test("the long-press waits 600 ms unless the player set another time", () => {
    assert.equal(DEFAULT_LONG_PRESS_MS, 600);
    assert.equal(DEFAULT_TOUCH_CONTROLS.holdMs, 600);
    assert.equal(minimenuLongPressMs(0), 600);
    assert.equal(minimenuLongPressMs(300), 300);
});

/** Counts navigator.vibrate calls while a finger is the input. */
function countingPulses(run: (pulses: number[]) => void): void {
    const pulses: number[] = [];
    withNavigator({ vibrate: (ms: number) => (pulses.push(ms), true) }, () => {
        setHapticTouchSource(() => true);
        run(pulses);
    });
}

test("the cache's gameoption_set reaches the haptic switches and the long-press", () => {
    countingPulses((pulses) => {
        const held: number[] = [];
        const input = { setMinimenuLongPressMs: (ms: number) => { held.push(ms); } };
        for (const option of [2, 3, 4, 5]) applyTouchGameOption(input, option, 0);
        assert.equal(haptic(HapticEvent.DRAG), false);
        applyTouchGameOption(input, 3, 1);
        applyTouchGameOption(input, 6, 320);
        assert.equal(haptic(HapticEvent.DRAG), true, "option 3 switches the drag pulse on");
        assert.equal(haptic(HapticEvent.OP), false, "and nothing else");
        assert.deepEqual(held, [320], "option 6 is the long-press time");
        assert.equal(pulses.length, 1);
    });
});

test("vibrate on interaction: world ops and examines pulse; interface ops, Walk here and Cancel do not", () => {
    countingPulses((pulses) => {
        applyTouchGameOption({ setMinimenuLongPressMs() {} }, HapticEvent.OP, 1);
        const pulsesFor = (opcode: number) => {
            const before = pulses.length;
            let dispatched = 0;
            dispatchMenuAction({ param0: 0, param1: 0, opcode, identifier: 1, itemId: -1, option: "", target: "", screenX: 0, screenY: 0 },
                () => { dispatched++; });
            assert.equal(dispatched, 1, `opcode ${opcode} is still performed`);
            return pulses.length - before;
        };
        for (const opcode of [MenuOpcode.NpcFirstOption, MenuOpcode.GameObjectFirstOption, MenuOpcode.GameObjectFifthOption,
            MenuOpcode.GroundItemThirdOption, MenuOpcode.PlayerSecondOption, MenuOpcode.ItemUseOnNpc, MenuOpcode.WidgetTargetOnGameObject,
            // Deprioritized entries: Attack on a stronger NPC or player, picked from the minimenu.
            MenuOpcode.NpcSecondOption + 2000, MenuOpcode.PlayerFirstOption + 2000, MenuOpcode.GameObjectFifthOption + 2000,
            MenuOpcode.ExamineObject, MenuOpcode.ExamineNpc, MenuOpcode.ExamineGroundItem]) {
            assert.equal(pulsesFor(opcode), 1, `opcode ${opcode} pulses`);
        }
        for (const opcode of [MenuOpcode.WalkHere, MenuOpcode.CC_OP, MenuOpcode.CC_OP_LowPriority, MenuOpcode.WidgetContinue,
            MenuOpcode.WidgetTarget, MenuOpcode.ItemFirstOption, MenuOpcode.UseItem, MenuOpcode.ExamineInventoryItem, MenuOpcode.Cancel,
            MenuOpcode.WorldMap1, MenuOpcode.WalkHere + 2000, MenuOpcode.CC_OP + 2000]) {
            assert.equal(pulsesFor(opcode), 0, `opcode ${opcode} stays silent`);
        }
    });
});

test("a widget drag pulses once, as it starts", () => {
    countingPulses((pulses) => {
        applyTouchGameOption({ setMinimenuLongPressMs() {} }, HapticEvent.DRAG, 1);
        const track = { uid: 2, width: 16, height: 100, _absX: 200, _absY: 50 };
        const handle = { uid: 1, dragZoneSize: 5, dragThreshold: 0, width: 16, height: 20, _absX: 200, _absY: 90 };
        const interaction: any = {
            clickedWidget: handle, clickedWidgetParent: null,
            clickedWidgetX: 8, clickedWidgetY: 10, dragClickX: 208, dragClickY: 100,
            widgetDragDuration: 0, dragClickCycle: 99, isDraggingWidget: false,
            isWidgetDraggable: () => true, resolveClickedWidgetParent: () => track, getUiRenderScale: () => [1, 1],
        };
        const deps: any = { getTransmitCycles: () => ({ cycleCntr: 100 }), getCs2Vm: () => ({ invokeEventHandler: () => false }) };
        const move = (my: number) => processWidgetDragInput(deps,
            { mx: 208, my, allRoots: [], visibleMap: new Map(), getStaticChildren: () => [], getInterfaceParentRoots: () => [] } as any,
            { getWidgetByUid: () => null } as any, interaction, true);
        move(103);
        assert.equal(pulses.length, 0, "inside the dead zone: no drag, no pulse");
        move(110);
        assert.equal(interaction.isDraggingWidget, true);
        assert.equal(pulses.length, 1, "the drag starts");
        move(120);
        move(130);
        assert.equal(pulses.length, 1, "and does not pulse again while it goes on");
    });
});
