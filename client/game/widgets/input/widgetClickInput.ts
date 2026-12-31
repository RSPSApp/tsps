import { postMenuEntryClick, withPostedClick } from "../../../ui/menu/menuEvents";
import { sendResumeNameDialog, sendWidgetAction, sendWidgetActionMessage } from "../../../network/ServerConnection";
import { ClientPacketId, createPacket, queuePacket } from "../../../network/packet";
import type { ScriptEvent } from "../../../rs/cs2/Cs2Vm";
import { spawnSearchPick } from "../../../rs/cs2/spawnSearch";
import { shouldShowMenuOption, shouldTransmitAction } from "../../../widgets/WidgetFlags";
import {
    getSelectionTargetEntries,
    isPauseButtonWidget as isPauseButtonWidgetUtil,
    isSelectionActive,
    sanitizeText,
} from "../../../widgets/menu/utils";
import { runWidgetJsOp } from "../../../widgets/custom/dynamicWidgets";
import { ClientState } from "../../ClientState";
import { ClickMode } from "../../InputManager";
import type { WidgetInteractionController } from "../WidgetInteractionController";
import { spellClickNeedsTarget, spellWidgetChildSlot } from "../SpellSelectionController";
import type { WidgetManager } from "../../../widgets/WidgetManager";
import type { WidgetInputControllerDeps, WidgetInputFrame, WidgetInputState } from "./widgetInputTypes";
import type { PrimaryWidgetAction } from "./widgetPrimaryAction";
import { applyIf1ButtonVarp } from "./if1ButtonVarp";
import { isCombatSkillWidgetAction, resolveActionWidget } from "../widgetActionPayload";
import { isChatMessageAreaWidget, isChatboxClickThroughActive } from "../interaction/chatboxClickThrough";

/** Whether a widget offers a menu op of its own: an op with text, shown by its flags or onOp. */
export function offersMenuOp(w: any, getWidgetFlags: (w: any) => number, getWidgetOpMask: (w: any) => number): boolean {
    if (!Array.isArray(w?.actions)) return false;
    const flags = getWidgetFlags(w) | 0;
    const opMask = getWidgetOpMask(w) | 0;
    const hasOnOpHandler = !!(w.eventHandlers?.onOp || w.onOp || w.jsListeners?.onOp);
    return w.actions.some(
        (action: any, index: number) =>
            !!sanitizeText(action) && shouldShowMenuOption(flags, index, hasOnOpHandler, opMask),
    );
}

/** Runs the onClick script, if it has one, of a widget under the press. */
function runPressScript(deps: WidgetInputControllerDeps, widgetInteraction: WidgetInteractionController, w: any): void {
    if (!w.eventHandlers?.onClick && !w.onClick) return;
    // Where the press was: input.leftClickX/Y read -1 once a widget has taken it.
    const { dragClickX, dragClickY } = widgetInteraction;
    const pressCtx: Partial<ScriptEvent> = {
        mouseX: ((dragClickX - (w._absX ?? w.x ?? 0)) / (w._absScaleX ?? 1)) | 0,
        mouseY: ((dragClickY - (w._absY ?? w.y ?? 0)) / (w._absScaleY ?? 1)) | 0,
        opIndex: 1,
    };
    if (w.eventHandlers?.onClick) deps.getCs2Vm().invokeEventHandler(w, "onClick", pressCtx);
    else deps.executeScriptListener(w, w.onClick, pressCtx);
}

/**
 * A press on a handle that a script made draggable also reaches the widgets under it, bottom first, as in
 * OSRS: an All Settings slider's track (134) lays out the area its handle is dragged in, 0x0 until then,
 * from its onClick.
 */
function pressBeneathHandle(
    deps: WidgetInputControllerDeps,
    widgetManager: WidgetManager,
    widgetInteraction: WidgetInteractionController,
    beneath: any[],
): void {
    const area = widgetInteraction.clickedWidgetParent;
    const from = { x: area?.x ?? 0, y: area?.y ?? 0 };
    for (const w of beneath) runPressScript(deps, widgetInteraction, w);
    if (area?._absX === undefined || area._absY === undefined) return;
    // The drag can start before the interface is drawn again, so the area's place on the canvas follows now.
    widgetManager.ensureLayout(area);
    const [scaleX, scaleY] = widgetInteraction.getUiRenderScale();
    area._absX += Math.round((area.x - from.x) * scaleX);
    area._absY += Math.round((area.y - from.y) * scaleY);
}

export function processWidgetClickInput(
    deps: WidgetInputControllerDeps,
    state: WidgetInputState,
    frame: WidgetInputFrame,
    widgetManager: WidgetManager,
    widgetInteraction: WidgetInteractionController,
    getPrimaryWidgetAction: (w: any) => PrimaryWidgetAction,
    isNewClick: boolean,
): void {
    const { input, collectFromAllRoots, getWidgetFlags } = frame;
    const getWidgetOpMask = (w: any): number => widgetManager?.getWidgetOpMask?.(w) ?? 0;
    if (isNewClick) {
        // New click - reset drag state
        widgetInteraction.widgetDragDuration = 0;
        widgetInteraction.dragClickCycle = deps.getTransmitCycles().cycleCntr | 0;
        widgetInteraction.isDraggingWidget = false;
        widgetInteraction.dragClickX = input.leftClickX;
        widgetInteraction.dragClickY = input.leftClickY;
        widgetInteraction.clickedWidgetParent = null;
        widgetInteraction.draggedOnWidget = null;
        // PERF: Reset drag hit cache
        widgetInteraction.lastDragHitX = -1;
        widgetInteraction.lastDragHitY = -1;
        // PERF: Invalidate hover cache - click may change widget visibility
        state.cachedHoverHits = null;
        input.pressWidgetHits = undefined;

        if (!widgetInteraction.clickedWidget) {
            widgetInteraction.dragPassThroughWidget = null;
            // A tap arrives with no hover before it: name what the press is over first,
            // so a layer that only shows under the pointer can be pressed.
            if (input.leftClickX >= 0) {
                widgetManager.if1MouseOver?.update({ x: input.leftClickX, y: input.leftClickY }, widgetManager);
            }
            // Find widget with click handlers
            const clickHits = collectFromAllRoots(input.leftClickX, input.leftClickY);
            input.pressWidgetHits = clickHits;
            if (widgetInteraction.handleTradeRequestChatClick(clickHits)) {
                return;
            }
            // A click-through chatbox's message area leaves the press to the world.
            const chatClickThrough = isChatboxClickThroughActive(
                (id) => deps.getVarManager?.()?.getVarbit(id) ?? 0,
                (uid) => widgetManager?.getWidgetByUid(uid),
            );
            // A custom window's search box: a left-click on it focuses it and a click anywhere
            // else blurs it, as the right-click menu path does (WidgetActionRouter). What was
            // clicked is the top widget offering an op, as the click below decides: the top hit
            // itself can be an empty layer over the whole screen (the resizable frame's 161:98),
            // which would make every click, the search box's own, a click elsewhere.
            const topHit = [...clickHits].reverse().find((w: any) => offersMenuOp(w, getWidgetFlags, getWidgetOpMask))
                ?? clickHits[clickHits.length - 1];
            deps.getCustomInterfaces?.()?.handleWidgetFocus?.(
                topHit ? ((topHit.groupId ?? topHit.uid >>> 16) | 0) : -1,
                !topHit ? -1
                    : topHit.fileId != null && topHit.fileId >= 0 ? topHit.fileId | 0
                    : typeof topHit.childIndex === "number" ? topHit.childIndex | 0
                    : topHit.uid & 0xffff,
            );
            for (let i = clickHits.length - 1; i >= 0; i--) {
                const w = clickHits[i];
                if (chatClickThrough && isChatMessageAreaWidget(w)) continue;
                const hitWidgetGroupId =
                    (w.groupId ?? (typeof w.uid === "number" ? w.uid >>> 16 : 0)) | 0;
                const hasInventoryItem =
                    hitWidgetGroupId === 149 &&
                    typeof (w as any).itemId === "number" &&
                    (w as any).itemId >= 0;
                // Check for actual handlers, not just empty arrays
                // Empty arrays are truthy but shouldn't count as having handlers.
                // OSRS lists an op only when it has text, and a left-click is the top menu
                // entry: a component whose ops are all empty (or the cache's "*" placeholder)
                // offers nothing, so the click falls through to what lies under it - e.g. the
                // bolt pouch slot (387:30), emptied by script 4039, over Dizana's quiver slot.
                // An op is offered only with its transmit flag or an onOp handler (as the
                // right-click menu does): a layer given an op by script but no flag for its own
                // slot - the Slayer Rewards Tasks tab's view_tasks (426:36), which lies over the
                // Cancel/Block/Store buttons - mustn't take their clicks.
                const actionWidget = resolveActionWidget(widgetManager, w);
                const opFlags = getWidgetFlags(actionWidget) | 0;
                const opMask = getWidgetOpMask(actionWidget);
                const hasOnOpHandler = !!(actionWidget.eventHandlers?.onOp || actionWidget.onOp || actionWidget.jsListeners?.onOp);
                const hasActionList = Array.isArray(actionWidget.actions) && actionWidget.actions.length > 0;
                const hasActions =
                    hasActionList &&
                    actionWidget.actions.some(
                        (action: any, index: number) =>
                            !!sanitizeText(action) &&
                            shouldShowMenuOption(opFlags, index, hasOnOpHandler, opMask),
                    );
                const opsCleared = hasActionList && !hasActions;
                const getWidgetByUid = (uid: number) => widgetManager?.getWidgetByUid(uid);
                const isPauseButtonWidget = isPauseButtonWidgetUtil(
                    w,
                    getWidgetFlags,
                    getWidgetByUid,
                );
                // widgets can be clickable purely via IF_SETEVENTS transmit flags
                // (bits 1-10 for op1..op10), even if they have no actions[] or scripts attached.
                // This is required for interfaces like PlayerDesign (679) where button widgets
                // are often empty containers with only transmit flags set.
                const flags = getWidgetFlags(w) | 0;
                const hasTransmitOps = (flags & 0x7fe) !== 0;
                // spell widgets are actionable when target mask is non-zero
                // and spellActionName exists (Widget_getSpellActionName).
                const targetMask = (flags >>> 11) & 0x3f;
                const hasSpellAction =
                    targetMask > 0 &&
                    !!sanitizeText((w as any).spellActionName || (w as any).targetVerb);
                const isDynamicWidget = ((w as any).fileId | 0) === -1;
                const canDrag = widgetInteraction.isWidgetDraggable(w);
                const hasHandlers = !!(
                    w.eventHandlers?.onClick ||
                    w.eventHandlers?.onClickRepeat ||
                    w.eventHandlers?.onHold ||
                    w.eventHandlers?.onRelease ||
                    w.eventHandlers?.onOp ||
                    w.onClick ||
                    w.onClickRepeat ||
                    w.onHold ||
                    w.onRelease ||
                    w.onOp ||
                    hasActions ||
                    hasInventoryItem ||
                    // OSRS: any widget can be a drag source if it has drag listener or implicit drag
                    canDrag ||
                    isPauseButtonWidget ||
                    // IF_SETEVENTS transmit bits can make otherwise-empty STATIC widgets
                    // clickable (e.g., server-authoritative tab controls). For dynamic children,
                    // transmit-only hit targets can incorrectly steal clicks from scripted row widgets.
                    (!isDynamicWidget && hasTransmitOps && !opsCleared) ||
                    hasSpellAction
                );
                // A widget that is only draggable (an interface's invisible resize handles) offers
                // no menu op, so a left-click runs the top menu entry beneath it, as OSRS does:
                // the gravestone window's corner handle lies over its Close button.
                const dragOnly =
                    hasHandlers &&
                    canDrag &&
                    !hasActions &&
                    !hasOnOpHandler &&
                    !hasInventoryItem &&
                    !isPauseButtonWidget &&
                    !hasSpellAction &&
                    !(!isDynamicWidget && hasTransmitOps && !opsCleared) &&
                    !(w.eventHandlers?.onClick || w.eventHandlers?.onClickRepeat || w.eventHandlers?.onHold ||
                        w.eventHandlers?.onRelease || w.onClick || w.onClickRepeat || w.onHold || w.onRelease);
                const opBeneath = dragOnly
                    ? clickHits.slice(0, i).reverse().find((below: any) => offersMenuOp(below, getWidgetFlags, getWidgetOpMask))
                    : undefined;
                // An item a cache script made draggable (cc_setdraggable with cc_setobject: the bolt
                // pouch's bolts over their slot's Remove) keeps the press, so it can be dragged; a
                // release without a drag runs the op beneath, as a draggable widget's action waits
                // for the release. A draggable area with no item (a resize handle) lets it through.
                if (opBeneath && w.isDraggable === true && (w.itemId ?? -1) >= 0) {
                    widgetInteraction.dragPassThroughWidget = opBeneath;
                } else if (opBeneath) {
                    continue;
                }
                // OSRS fires onClick on the widgets under the mouse and runs the top menu entry,
                // so a widget with a press script but no op of its own (a button's face graphic:
                // the Demonic Pacts tree's Apply Changes buttons, script 8190's onClick 9125 over
                // the container whose op is Apply Changes) runs its onClick and lets the click
                // reach the widget beneath that offers the op. "No op" is no op offered in the
                // menu (no op text): the face also carries an onOp script, 9126, for ops it has none of.
                // OSRS Client.clickedWidget is only a drag source: clickWidget keeps a widget
                // only when it has a drag parent (flag depth or cc_setdraggable). A press-only
                // layer with noClickThrough unset therefore cannot take the drag from a
                // draggable row underneath, even though that layer is the top hit.
                const clickOnly =
                    hasHandlers &&
                    !!(w.eventHandlers?.onClick || w.onClick) &&
                    !hasActions &&
                    !hasInventoryItem &&
                    !isPauseButtonWidget &&
                    !hasSpellAction &&
                    !(!isDynamicWidget && hasTransmitOps && !opsCleared);
                const pressReachesBeneath = (below: any) =>
                    offersMenuOp(below, getWidgetFlags, getWidgetOpMask) ||
                    widgetInteraction.isWidgetDraggable(below);
                if (clickOnly && clickHits.slice(0, i).some(pressReachesBeneath)) {
                    runPressScript(deps, widgetInteraction, w);
                    widgetInteraction.pressedWidget = w;
                    widgetManager?.invalidateAll?.();
                    continue;
                }
                // With an item or spell selected, a component that is not its target runs none of
                // its ops: OSRS still fires its press script, and the click only ends the selection.
                if (hasHandlers && isSelectionActive() && !getSelectionTargetEntries(w)) {
                    runPressScript(deps, widgetInteraction, w);
                    input.clickMode3 = ClickMode.NONE;
                    if (postMenuEntryClick(getPrimaryWidgetAction(w).entry)) break;
                    deps.getSpellSelection().clearSelectedSpell();
                    ClientState.clearItemSelection();
                    widgetManager?.invalidateAll?.();
                    break;
                }
                if (hasHandlers) {
                    widgetInteraction.clickedWidget = w;
                    widgetInteraction.clickedWidgetParent = widgetInteraction.resolveClickedWidgetParent(w);
                    // Use absolute position (from hit detection) for event_mousey calculation
                    widgetInteraction.clickedWidgetX = input.leftClickX - (w._absX ?? w.x ?? 0);
                    widgetInteraction.clickedWidgetY = input.leftClickY - (w._absY ?? w.y ?? 0);
                    // Scripts can close/unload this widget before the later world
                    // input pass. Consume this frame's press now; keep the held
                    // button and saved coordinates for widget drag/release.
                    input.clickMode3 = ClickMode.NONE;
                    // Mark the clicked widget dirty immediately so the held-click
                    // translucency is visible on the same frame.
                    widgetManager.invalidateWidgetRender(w);

                    /** Shows plugins the click before the game acts on it. True when there is nothing left to do. */
                    const isTaken = (action: PrimaryWidgetAction): boolean => {
                        if (!postMenuEntryClick(action.entry) && !action.removed) return false;
                        // The press script is the widget's own, not the menu entry's.
                        runPressScript(deps, widgetInteraction, actionWidget);
                        widgetInteraction.clickedWidgetHandled = true;
                        return true;
                    };

                    // Check for spell targeting BEFORE CS2 handlers run
                    // Spellbook widgets (group 218) with targetMask should enter targeting mode
                    const clickGroupId = (w.groupId ?? w.uid >>> 16) | 0;
                    const clickChildId = (w.fileId ?? w.uid & 0xffff) | 0;
                    const isSpellbookWidget = clickGroupId === 218 && clickChildId > 0;
                    // Any other static button with a verb and targets, such as clan creation's Invite.
                    // One with an op1 keeps that as its left-click, as OSRS does.
                    const isTargetButton =
                        (w.childIndex ?? -1) < 0 &&
                        !w.actions?.[0] &&
                        !!w.targetVerb &&
                        deps.getSpellSelection().getWidgetTargetMask(w) > 0;

                    // A plugin may have put another of the spell's ops on top.
                    const spellAction = isSpellbookWidget || isTargetButton ? getPrimaryWidgetAction(w) : undefined;
                    if (spellAction && !(spellAction.entry?.swapPinned && (spellAction.opIndex ?? 0) > 0)) {
                        // Get targetVerb from widget or use "Cast" as fallback for spell widgets
                        let targetVerb = w.targetVerb || w.spellActionName;

                        // Only enter targeting mode if targetMask > 0 (spell needs a target)
                        // Teleport spells have targetMask === 0 and should cast immediately.
                        const targetMask = deps.getSpellSelection().getWidgetTargetMask(w);
                        const needsTarget = spellClickNeedsTarget(w, targetMask);

                        if (
                            !needsTarget &&
                            targetVerb &&
                            (w.name || w.opBase || w.spriteId >= 0)
                        ) {
                            if (isTaken(spellAction)) break;
                            // No-target spell (e.g., teleport) - send directly to server
                            console.log(
                                `[OsrsClient] No-target spell clicked: widget=${w.uid}, name="${
                                    w.name || w.opBase
                                }", group=${clickGroupId}, child=${clickChildId}`,
                            );

                            // Send widget action to server for teleport handling
                            sendWidgetAction({
                                widgetId: w.uid,
                                groupId: clickGroupId,
                                childId: clickChildId,
                                option: "Cast",
                                target: w.name || w.opBase || "",
                                opId: 1,
                            });
                            break;
                        }

                        if (!targetVerb && needsTarget) {
                            targetVerb = "null";
                        }

                        if (targetVerb && needsTarget) {
                            if (isTaken(spellAction)) break;
                            // A static spell component has no child slot (-1), as the menu's
                            // target entry passes it. Its component id is not a slot: as one,
                            // High Level Alchemy (218:47) read slot 47 of another list and
                            // selected Wind Wave.
                            const spellSelection = deps.getSpellSelection().resolveSpellSelectionFromWidget(
                                w,
                                w.uid,
                                spellWidgetChildSlot(w),
                                -1,
                            );
                            // Clicking the currently selected spell deselects it.
                            if (
                                ClientState.isSpellSelected &&
                                ClientState.selectedSpellWidget === spellSelection.widgetId
                            ) {
                                console.log(
                                    `[OsrsClient] Spell widget re-clicked while active, clearing selection: widget=${spellSelection.widgetId}`,
                                );
                                deps.getSpellSelection().clearSelectedSpell();
                                break;
                            }

                            // Enter spell targeting mode (for combat spells that need a target)
                            ClientState.clearItemSelection();
                            ClientState.isSpellSelected = true;
                            ClientState.selectedSpellWidget = spellSelection.widgetId;
                            ClientState.selectedSpellChildIndex = spellSelection.childIndex;
                            ClientState.selectedSpellItemId = spellSelection.itemId;
                            ClientState.selectedSpellActionName = targetVerb;
                            ClientState.selectedSpellName =
                                w.opBase || w.dataText || w.name || "";
                            // Track when spell targeting was entered to prevent casting on same click
                            ClientState.spellTargetEnteredFrame = Date.now();
                            // Store the spell's target mask
                            ClientState.selectedSpellTargetMask = targetMask;

                            const clickGroupId = (spellSelection.widgetId >> 16) & 0xffff;
                            console.log(
                                `[OsrsClient] Spell targeting mode entered: widget=${
                                    spellSelection.widgetId
                                }, verb="${targetVerb}", name="${
                                    ClientState.selectedSpellName
                                }", group=${clickGroupId}, child=${
                                    spellSelection.childIndex
                                }, targetMask=0x${ClientState.selectedSpellTargetMask.toString(
                                    16,
                                )}`,
                            );

                            // Fire onTargetEnter on the source widget ( - use widget child ID, not hardcoded spell ID)
                            deps.getSpellSelection().setSelectedSpell(
                                {
                                    spellId: spellSelection.childIndex,
                                    spellName: ClientState.selectedSpellName,
                                    spellLevel: 1,
                                },
                                w,
                            );

                            // IMPORTANT: Stop processing this click after entering spell targeting mode
                            // Don't continue to onClick/onOp handlers which may switch tabs and trigger other actions
                            break;
                        }
                    }

                    // Pause button widgets send RESUME_PAUSEBUTTON and do not go through
                    // generic widget action dispatch.
                    // Pause button widgets send RESUME_PAUSEBUTTON - menu shows "Continue" with empty target
                    if (isPauseButtonWidget) {
                        // Only send if not already waiting for response
                        if (widgetManager?.canSendResumePauseButton(w) ?? true) {
                            if (isTaken(spellAction ?? getPrimaryWidgetAction(w))) break;
                            const widgetUid =
                                (typeof (w as any).id === "number"
                                    ? (w as any).id
                                    : (w.uid ?? 0)) | 0;
                            const childIndex =
                                (typeof w.childIndex === "number" && (w.childIndex | 0) >= 0
                                    ? w.childIndex | 0
                                    : typeof w.fileId === "number" && w.fileId >= 0
                                      ? w.fileId | 0
                                      : widgetUid & 0xffff) | 0;
                            // Send RESUME_PAUSEBUTTON packet to server
                            const pkt = createPacket(ClientPacketId.RESUME_PAUSEBUTTON);
                            pkt.packetBuffer.writeShortAddLE(childIndex);
                            pkt.packetBuffer.writeInt(widgetUid);
                            queuePacket(pkt);
                            // Set meslayerContinueWidget to show "Please wait..."
                            if (widgetManager) {
                                widgetManager.meslayerContinueWidget = w;
                                widgetManager.invalidateWidgetRender(w);
                            }
                        }
                        widgetInteraction.clickedWidgetHandled = true;
                        break;
                    }

                    // For draggable widgets, DON'T fire onClick on mousedown
                    // Wait until mouseup to determine if it was a click or a drag
                    // onClick only fires on release if not dragging
                    if (widgetInteraction.isWidgetDraggable(w)) {
                        // Don't fire onClick yet - wait for mouseup to see if it's a drag
                        // The onClick will be fired in the release handler if no drag occurred
                        if (w.isDraggable) pressBeneathHandle(deps, widgetManager, widgetInteraction, clickHits.slice(0, i));
                        break;
                    }

                    // resolve the primary menu action before any onClick/onOp handlers run.
                    // Handlers can mutate widget ops (e.g., Mute -> Unmute), but the transmitted action
                    // should reflect what was clicked pre-mutation.
                    const primaryAction = spellAction ?? getPrimaryWidgetAction(w);
                    // OSRS opens the menu instead of running the top entry when that entry is a
                    // low-priority op, or in one-button mode when there is a choice to make.
                    if (primaryAction.opensMenu && deps.openWidgetMenuAt) {
                        // The press was consumed above, so input.leftClickX/Y already read -1.
                        const menuX = widgetInteraction.dragClickX;
                        const menuY = widgetInteraction.dragClickY;
                        widgetInteraction.clickedWidget = null;
                        widgetInteraction.clickedWidgetParent = null;
                        input.clickMode3 = ClickMode.NONE;
                        deps.openWidgetMenuAt(menuX, menuY);
                        break;
                    }
                    if (isTaken(primaryAction)) break;
                    // A legacy toggle or select button shows its new state at once.
                    const varManager = deps.getVarManager?.();
                    if (varManager) applyIf1ButtonVarp(w, varManager);
                    // A widget a plugin built (RuneLite's JavaScriptCallback op listener).
                    if (runWidgetJsOp({ widget: actionWidget, ...primaryAction })) {
                        widgetInteraction.clickedWidgetHandled = true;
                        break;
                    }
                    if (deps.handlePluginWidgetAction?.({
                        widget: w,
                        ...primaryAction,
                        source: "primary",
                        cursorX: widgetInteraction.clickedWidgetX,
                        cursorY: widgetInteraction.clickedWidgetY,
                    })) {
                        widgetInteraction.clickedWidgetHandled = true;
                        break;
                    }

                    // Local custom-interface controls must use the same path as menu
                    // actions. Transmitting their op directly bypasses search, details
                    // and tree toggles, so a working right-click would have no left-click.
                    if (deps.getCustomInterfaces?.()?.handleWidgetClick?.(
                        (w.groupId ?? w.uid >>> 16) | 0,
                        (w.fileId >= 0 ? w.fileId : w.uid & 0xffff) | 0,
                        primaryAction.opIndex ?? 1,
                    )) {
                        widgetInteraction.clickedWidgetHandled = true;
                        break;
                    }

                    // A ::items / ::npcs result row: send the pick ourselves and skip the
                    // cache search's select script, which resumes the dialog and closes the
                    // search. Keeps the results open for repeat spawns.
                    const spawnPick = spawnSearchPick(w, primaryAction.opIndex ?? 1);
                    if (spawnPick !== null) {
                        sendResumeNameDialog(spawnPick);
                        widgetInteraction.clickedWidgetHandled = true;
                        break;
                    }

                    // Trade item slots are draggable and reach handleWidgetAction on mouse-up,
                    // but the native Accept/Decline buttons are not. Route these primary button
                    // clicks through the same authoritative trade protocol before their cache
                    // onOp handlers can consume the click as a generic widget action.
                    const primaryWidgetGroupId =
                        (typeof w.groupId === "number" ? w.groupId : w.uid >>> 16) | 0;
                    const primaryWidgetChildId =
                        (typeof w.fileId === "number" && w.fileId >= 0
                            ? w.fileId
                            : typeof w.childIndex === "number"
                              ? w.childIndex
                              : w.uid & 0xffff) | 0;
                    if (primaryWidgetGroupId === 219) {
                        const payload = deps.buildWidgetActionPayload({
                            widget: w,
                            option: primaryAction.option,
                            target: primaryAction.target,
                            source: "primary",
                            cursorX: widgetInteraction.clickedWidgetX,
                            cursorY: widgetInteraction.clickedWidgetY,
                            slot: primaryAction.slot,
                            itemId: primaryAction.itemId,
                            opIndex: primaryAction.opIndex,
                        });
                        if (payload && typeof payload.slot === "number") {
                            sendWidgetActionMessage({ ...payload, slot: payload.slot + 1 });
                            widgetInteraction.clickedWidgetHandled = true;
                            break;
                        }
                    }
                    const skillPayload = deps.buildWidgetActionPayload({
                        widget: w,
                        option: primaryAction.option,
                        target: primaryAction.target,
                        source: "primary",
                        cursorX: widgetInteraction.clickedWidgetX,
                        cursorY: widgetInteraction.clickedWidgetY,
                        slot: primaryAction.slot,
                        itemId: primaryAction.itemId,
                        opIndex: primaryAction.opIndex,
                    });
                    if (skillPayload && isCombatSkillWidgetAction(skillPayload)) {
                        sendWidgetActionMessage(skillPayload);
                        widgetInteraction.clickedWidgetHandled = true;
                        break;
                    }
                    if (
                        deps.handleTradeWidgetAction(
                            w,
                            primaryAction,
                            primaryWidgetGroupId,
                            primaryWidgetChildId,
                        )
                    ) {
                        widgetInteraction.clickedWidgetHandled = true;
                        break;
                    }

                    // If the GL widgets layer is active, defer primary click handling to it.
                    // Primary left-click handling is driven by the game loop
                    // (clickedWidget + menuAction semantics), not by the GL widget click registry.

                    // Non-draggable widgets: Fire onClick immediately on press
                    const meslayerBeforePrimaryClick =
                        widgetManager?.meslayerContinueWidget ?? null;
                    const eventScaleX = w._absScaleX ?? 1;
                    const eventScaleY = w._absScaleY ?? 1;
                    const clickCtx: Partial<ScriptEvent> = {
                        mouseX: (widgetInteraction.clickedWidgetX / eventScaleX) | 0,
                        mouseY: (widgetInteraction.clickedWidgetY / eventScaleY) | 0,
                        opIndex: primaryAction.opIndex ?? 1,
                        opSubIndex: primaryAction.opSubIndex ?? 0,
                        targetName: primaryAction.target,
                    };
                    let handled = false;
                    let invokedAnyHandler = false;

                    // Try onClick first
                    if (actionWidget.eventHandlers?.onClick) {
                        invokedAnyHandler = true;
                        handled = deps.getCs2Vm().invokeEventHandler(actionWidget, "onClick", clickCtx);
                    }

                    // OSRS: a left-click fires the widget's onClick and also runs the top menu
                    // entry, so a widget that offers an op runs its onOp as well (the Demonic Pacts
                    // tree's Apply Changes buttons, script 8190: onClick for the press, onOp for
                    // the action). Without an op of its own, onOp is only the fallback (tabs).
                    if ((!handled || hasActions) && actionWidget.eventHandlers?.onOp) {
                        invokedAnyHandler = true;
                        handled = deps.getCs2Vm().invokeEventHandler(actionWidget, "onOp", clickCtx) || handled;
                    }

                    // Try legacy handlers
                    let ranCacheClick = false;
                    if (!handled && actionWidget.onClick) {
                        invokedAnyHandler = true;
                        deps.executeScriptListener(actionWidget, actionWidget.onClick, clickCtx);
                        handled = true;
                        ranCacheClick = true;
                    }

                    // The same rule for listeners from the cache: a widget that offers an op runs
                    // its op script as well as its press script.
                    if ((!handled || (ranCacheClick && hasActions)) && actionWidget.onOp) {
                        invokedAnyHandler = true;
                        deps.executeScriptListener(actionWidget, actionWidget.onOp, clickCtx);
                        handled = true;
                    }

                    // CS2 handlers can mutate widgets (hide/text/position/etc). Ensure a repaint.
                    // This matches the behavior we already do for server-driven run_script events.
                    if (invokedAnyHandler && widgetManager) {
                        widgetManager.invalidateAll();
                    }

                    // If click handlers resumed a pause button, skip generic IF_BUTTON send.
                    const resumePauseTriggeredByHandler =
                        meslayerBeforePrimaryClick === null &&
                        (widgetManager?.meslayerContinueWidget ?? null) !== null;
                    if (resumePauseTriggeredByHandler) {
                        widgetInteraction.clickedWidgetHandled = true;
                        break;
                    }

                    // Mark that we already fired CS2 handlers for this widget click
                    // This prevents handleWidgetAction from firing them again on mouseup
                    if (handled) {
                        widgetInteraction.clickedWidgetHandled = true;
                    }

                    // Only transmit widget ops to the server when the transmit flag is set
                    // for the action (IF_SETEVENTS / Client.widgetFlags).
                    // Avoid double-send when the GL widget system already dispatches onWidgetAction.
                    const { option, target, slot, itemId, opIndex, opSubIndex } = primaryAction;
                    try {
                        const payload = deps.buildWidgetActionPayload({
                            widget: w,
                            option,
                            target,
                            source: "primary",
                            cursorX: widgetInteraction.clickedWidgetX,
                            cursorY: widgetInteraction.clickedWidgetY,
                            slot,
                            itemId,
                            opIndex,
                            opSubIndex,
                        });
                        if (payload) {
                            // PlayerDesign (679): handle locally and do not transmit arrow/button ops.
                            // Confirm sends the OSRS appearance packet separately.
                            const groupId = (payload.widgetId >>> 16) & 0xffff;
                            const childId = payload.widgetId & 0xffff;
                            // A legacy close button closes the modal (IF_CLOSE); it is
                            // never sent as a button click.
                            const legacyClose = w.isIf3 === false && w.buttonType === 3;
                            if (legacyClose || (groupId === 182 && childId === 3)) {
                                withPostedClick(() => deps.handleWidgetAction({
                                    widget: w,
                                    option,
                                    target,
                                    source: "primary",
                                    cursorX: widgetInteraction.clickedWidgetX,
                                    cursorY: widgetInteraction.clickedWidgetY,
                                    slot,
                                    itemId,
                                    opIndex,
                                }));
                                break;
                            }
                            if ((groupId | 0) === 679) {
                                if (deps.getPlayerDesign().handleWidgetAction(childId | 0)) {
                                    break;
                                }
                            }

                            const transmitFlagWidget = deps.resolveTransmitFlagWidget(
                                w,
                                payload,
                            );
                            const flags =
                                widgetManager?.getWidgetFlags?.(transmitFlagWidget) ??
                                transmitFlagWidget?.flags ??
                                0;
                            const opMask = getWidgetOpMask(transmitFlagWidget);
                            // A click with no op of its own goes out as op 1 (sendWidgetAction), so it
                            // needs op 1's transmit bit like any other op. The OSRS client sends a
                            // widget op only when its bit is in the op mask (r241 Client
                            // widgetDefaultMenuAction); without this a click on a bare chatbox
                            // container (162:37, under the dialogue box) sent IF_BUTTON1.
                            const opId = payload.opId ?? 1;
                            const actionIndex = opId > 0 ? opId - 1 : -1;
                            if (
                                actionIndex >= 0 &&
                                !shouldTransmitAction(flags, actionIndex, opMask)
                            ) {
                                break;
                            }
                            // A row of a server-declared clickable list sends the row it
                            // shows, as the menu path does (WidgetActionRouter).
                            const customRowId = deps.getCustomInterfaces().rowIdAt(groupId, childId);
                            if (customRowId === null) break;
                            if (customRowId !== undefined) payload.slot = customRowId;
                            sendWidgetAction(payload);
                            if (customRowId !== undefined) {
                                deps.getCustomInterfaces().handleRowOp(customRowId, opId);
                            } else {
                                deps.getCustomInterfaces().handleWidgetOp(groupId, childId);
                            }
                        }
                    } catch (err) {
                        console.warn("[OsrsClient] widget action send failed", err);
                    }
                    break;
                }
            }
        }
    }
}
