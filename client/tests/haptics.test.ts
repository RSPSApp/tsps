import assert from "node:assert/strict";
import { test } from "node:test";

import { HAPTIC_PULSE_MS, HapticEvent, haptic, setHapticGameOption, setHapticTouchSource } from "../game/input/Haptics";
import { InputManager } from "../game/InputManager";
import { DEFAULT_TOUCH_CONTROLS } from "../game/input/TouchControlsConfig";
import { DEFAULT_LONG_PRESS_MS, minimenuLongPressMs } from "../game/settings/allSettingsClient";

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
