import assert from "node:assert/strict";

import * as releaseInput from "../game/widgets/input/widgetReleaseInput";

/**
 * A picked-up widget released before it drags runs the left-click action it offered when it was
 * pressed. Natively the top menu entry is saved at the pickup; here the action was worked out
 * again at the release, so pressing or letting go of Shift in between changed Use into Drop.
 */
function scenario(passThrough?: object) {
    const sent: any[] = [];
    let shift = false;
    const item: any = { uid: (149 << 16) | 0, _absX: 0, _absY: 0 };
    const interaction: any = {
        clickedWidget: item, isDraggingWidget: false, clickedWidgetX: 1, clickedWidgetY: 1,
        pressedWidget: null, dragPassThroughWidget: passThrough ?? null, pickupAction: null,
        isWidgetDraggable: () => true, resolveClickedWidgetParent: () => ({ uid: 1 }),
        clearWidgetInteractionState() { this.clickedWidget = null; },
    };
    const deps: any = {
        getCs2Vm: () => ({ invokeEventHandler: () => true }),
        handleWidgetAction: (event: any) => sent.push([event.option, event.widget]), executeScriptListener: () => undefined,
    };
    const primary = () => ({ option: shift ? "Drop" : "Use", target: "" });
    return {
        item, sent, interaction,
        press: () => releaseInput.storePickupAction?.(interaction, primary),
        setShift: (down: boolean) => (shift = down),
        release: () => releaseInput.processWidgetReleaseInput(deps, { mx: 2, my: 2 } as any, {} as any, interaction, primary, false),
    };
}

// Shift goes down between the press and the release: still the press-time action.
{
    const s = scenario();
    s.press();
    s.setShift(true);
    s.release();
    assert.deepEqual(s.sent, [["Use", s.item]]);
    assert.equal(s.interaction.pickupAction, null, "the saved action is used once");
}

// Shift held at the press and let go before the release: Drop.
{
    const s = scenario();
    s.setShift(true);
    s.press();
    s.setShift(false);
    s.release();
    assert.deepEqual(s.sent, [["Drop", s.item]]);
}

// The saved action belongs to the widget that offers the op (the slot beneath a bolt).
{
    const slot = { uid: 99 };
    const s = scenario(slot);
    s.press();
    assert.equal(s.interaction.pickupAction.widget, slot);
    s.setShift(true);
    s.release();
    assert.deepEqual(s.sent, [["Use", slot]]);
}

// Nothing saved (a press this client did not see): the release works it out as before.
{
    const s = scenario();
    s.setShift(true);
    s.release();
    assert.deepEqual(s.sent, [["Drop", s.item]]);
}

// A widget that is not picked up saves nothing.
{
    const s = scenario();
    s.interaction.isWidgetDraggable = () => false;
    s.press();
    assert.equal(s.interaction.pickupAction, null);
}

console.log("widget-pickup-action: ok");
