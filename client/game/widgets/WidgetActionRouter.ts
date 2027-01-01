import { sendResumeNameDialog, sendWidgetAction } from "../../network/ServerConnection";
import type { WidgetActionClientPayload } from "../../network/ServerConnection";
import { sendWidgetActionMessage } from "../../network/ServerConnection";
import { spawnSearchPick } from "../../rs/cs2/spawnSearch";
import type { ScriptEvent } from "../../rs/cs2/Cs2Vm";
import type { WidgetManager } from "../../widgets/WidgetManager";
import { shouldTransmitAction } from "../../widgets/WidgetFlags";
import type { InputManager } from "../InputManager";
import type { CustomInterfaceRuntime } from "../../widgets/custom/CustomInterfaceRuntime";
import type { PlayerDesignController } from "./PlayerDesignController";
import type { WidgetInteractionController } from "./WidgetInteractionController";
import {
    handleWidgetActionCloseButton,
    handleWidgetActionPauseButton,
    handleWidgetActionTargeting,
    handleWidgetShortcutTarget,
    type SelectedSpellInfo,
    type SpellSelectionState,
    type WidgetActionHandlersDeps,
} from "./widgetActionHandlers";
import {
    buildWidgetActionPayload,
    inferWidgetOpId,
    isCombatSkillWidgetAction,
    resolveActionWidget,
    resolveTransmitFlagWidget,
    type WidgetActionEvent,
} from "./widgetActionPayload";
import { handleTradeWidgetAction, type WidgetActionTradeDeps } from "./widgetActionTrade";
import { isNpcTagHotkeyWidget, toggleNpcHighlights } from "../menu/ClientOwnedOps";

export type { WidgetActionEvent } from "./widgetActionPayload";

export type WidgetActionRouterDeps = WidgetActionHandlersDeps &
    WidgetActionTradeDeps & {
        getInputManager: () => InputManager | undefined;
        getWidgetInteraction: () => WidgetInteractionController;
        getCustomInterfaces: () => CustomInterfaceRuntime;
        getPlayerDesign: () => PlayerDesignController;
        executeScriptListener: (
            widget: any,
            listener: any[],
            eventContext?: Partial<ScriptEvent>,
        ) => void;
        getPendingInputDialogAction: () => {
            payload: WidgetActionClientPayload;
            option: string;
        } | null;
        setPendingInputDialogAction: (
            action: { payload: WidgetActionClientPayload; option: string } | null,
        ) => void;
    };

function resolveDynamicChildForAction(
    widgetManager: WidgetManager | undefined,
    widget: any,
    slot: unknown,
): any {
    if (!widget || typeof slot !== "number") return widget;
    const idx = slot | 0;
    if (idx < 0) return widget;
    let host = widget as any;
    let children = host?.children;
    if (!Array.isArray(children) && typeof host?.uid === "number") {
        const canonical = widgetManager?.getWidgetByUid?.((host.uid as number) | 0);
        if (canonical) {
            host = canonical as any;
            children = (canonical as any)?.children;
        }
    }
    if (!Array.isArray(children)) return widget;
    const child = children[idx];
    if (!child) return widget;
    if ((child.fileId | 0) !== -1) return widget;
    if (typeof child.childIndex === "number" && (child.childIndex | 0) !== idx) {
        return widget;
    }
    const childParentUid =
        typeof child.parentUid === "number" ? (child.parentUid as number) | 0 : undefined;
    const widgetUid =
        typeof widget.uid === "number" ? (widget.uid as number) | 0 : undefined;
    const widgetId = typeof widget.id === "number" ? (widget.id as number) | 0 : undefined;
    if (
        childParentUid !== undefined &&
        widgetUid !== undefined &&
        childParentUid !== widgetUid &&
        (widgetId === undefined || childParentUid !== widgetId)
    ) {
        return widget;
    }
    return child;
}

/**
 * Routes widget menu/click actions through CS2 handlers and server packets.
 */
export class WidgetActionRouter {
    constructor(private readonly deps: WidgetActionRouterDeps) {}

    handleWidgetAction(event: WidgetActionEvent): void {
        if (event.source === "shortcut") {
            if (event.opIndex === 0) handleWidgetShortcutTarget(this.deps, event.widget);
            else this.dispatchWidgetOperation(event);
            return;
        }
        const widgetManager = this.deps.getWidgetManager();
        let w = resolveDynamicChildForAction(widgetManager, event.widget, event.slot);
        if (w !== event.widget) {
            event = { ...event, widget: w, slot: (w.childIndex ?? event.slot) as any };
        }
        const actionWidget = resolveActionWidget(widgetManager, w);
        if (actionWidget !== w) {
            w = actionWidget;
            event = { ...event, widget: w };
        }
        const groupId = w?.groupId ?? w?.uid >>> 16;
        const childId =
            w?.fileId != null && w?.fileId >= 0
                ? w.fileId
                : typeof w?.childIndex === "number"
                  ? w.childIndex
                  : w?.uid & 0xffff;

        if (this.deps.getCustomInterfaces().handleWidgetClick(groupId | 0, childId | 0,
            event.opIndex ?? inferWidgetOpId(w, event.option) ?? 1)) {
            return;
        }

        // A row of a server-declared list: the slot component is reused while scrolling and
        // filtering, so the row's own id goes back as the slot.
        const customRowId = this.deps.getCustomInterfaces().rowIdAt(groupId | 0, childId | 0);
        if (customRowId !== undefined) {
            if (customRowId === null) return;
            const payload = buildWidgetActionPayload(widgetManager, event);
            const opId = payload?.opId ?? 0;
            const flags = widgetManager?.getWidgetFlags?.(w) ?? w?.flags ?? 0;
            const opMask = widgetManager?.getWidgetOpMask?.(w) ?? 0;
            if (!payload || (opId > 0 && !shouldTransmitAction(flags, opId - 1, opMask))) return;
            payload.slot = customRowId;
            sendWidgetAction(payload);
            this.deps.getCustomInterfaces().handleRowOp(customRowId, opId);
            return;
        }

        const skillPayload = buildWidgetActionPayload(widgetManager, event);
        if (skillPayload && isCombatSkillWidgetAction(skillPayload)) {
            sendWidgetActionMessage(skillPayload);
            return;
        }

        // A spawn search row: the picked amount goes back with the id the row carries,
        // instead of the cache script's plain "Select".
        const spawnPick = spawnSearchPick(
            w,
            event.opIndex ?? inferWidgetOpId(w, event.option) ?? 1,
        );
        if (spawnPick !== null) {
            sendResumeNameDialog(spawnPick);
            return;
        }

        if ((groupId | 0) === 679) {
            if (this.deps.getPlayerDesign().handleWidgetAction(childId | 0)) {
                return;
            }
        }

        if ((groupId | 0) === 219) {
            const payload = buildWidgetActionPayload(widgetManager, event);
            if (payload && typeof payload.slot === "number") {
                sendWidgetActionMessage({ ...payload, slot: payload.slot + 1 });
                return;
            }
        }

        if (handleTradeWidgetAction(this.deps, w, event, groupId | 0, childId | 0)) {
            return;
        }

        if (w) {
            const uid = typeof w.uid === "number" ? w.uid | 0 : undefined;
            const logGroupId = uid !== undefined ? (uid >>> 16) & 0xffff : (groupId as number);
            const logChildId = uid !== undefined ? uid & 0xffff : (childId as number);
            console.log("[widget-click]", {
                uid,
                groupId: logGroupId,
                childId: logChildId,
                fileId: typeof w.fileId === "number" ? w.fileId | 0 : undefined,
                childIndex: typeof w.childIndex === "number" ? w.childIndex | 0 : undefined,
                option: event.option,
                target: event.target,
                source: event.source,
                cursorX: event.cursorX,
                cursorY: event.cursorY,
                slot: typeof event.slot === "number" ? event.slot | 0 : undefined,
                itemId: typeof event.itemId === "number" ? event.itemId | 0 : undefined,
                type: typeof w.type === "number" ? w.type | 0 : undefined,
                contentType: typeof w.contentType === "number" ? w.contentType | 0 : undefined,
            });
        }

        const widgetInteraction = this.deps.getWidgetInteraction();
        if (event.source === "primary" && !event.pressEnded && event.widget && widgetInteraction.isWidgetDraggable(event.widget)) {
            const isMouseDown = this.deps.getInputManager()?.isDragging?.() === true;
            if (isMouseDown) {
                widgetInteraction.deferredWidgetAction = event;
                return;
            }
        }

        if (event.widget) {
            if (handleWidgetActionTargeting(this.deps, event, groupId | 0, childId | 0)) {
                return;
            }
        }

        if (handleWidgetActionCloseButton(this.deps, event)) {
            return;
        }

        if (handleWidgetActionPauseButton(this.deps, event)) {
            return;
        }

        const skipCs2Handlers =
            event.source === "primary" &&
            widgetInteraction.clickedWidgetHandled &&
            event.widget?.uid === widgetInteraction.clickedWidget?.uid;
        this.dispatchWidgetOperation(event, skipCs2Handlers);
    }

    /** Shared onOp/listener and runtime transmit-flag path, without mouse targeting/drag rules. */
    private dispatchWidgetOperation(event: WidgetActionEvent, skipCs2Handlers = false): void {
        const widgetManager = this.deps.getWidgetManager();
        const groupId = event.widget?.groupId ?? event.widget?.uid >>> 16;
        const childId =
            event.widget?.fileId != null && event.widget.fileId >= 0
                ? event.widget.fileId
                : typeof event.widget?.childIndex === "number"
                  ? event.widget.childIndex
                  : event.widget?.uid & 0xffff;
        const meslayerBeforeAction = widgetManager?.meslayerContinueWidget ?? null;

        const cs2Vm = this.deps.getCs2Vm();
        if (event.widget && !skipCs2Handlers && cs2Vm) {
            let handled = false;

            const opIndex =
                event.opIndex ?? inferWidgetOpId(event.widget, event.option) ?? 1;

            let relMouseX = event.cursorX ?? 0;
            let relMouseY = event.cursorY ?? 0;
            try {
                const wAny: any = event.widget as any;
                const wW = (wAny?.width ?? 0) | 0;
                const wH = (wAny?.height ?? 0) | 0;
                const looksRelative =
                    relMouseX >= 0 && relMouseY >= 0 && relMouseX <= wW && relMouseY <= wH;
                if (
                    !looksRelative &&
                    typeof wAny?._absX === "number" &&
                    typeof wAny?._absY === "number"
                ) {
                    relMouseX = (event.cursorX ?? 0) - (wAny._absX | 0);
                    relMouseY = (event.cursorY ?? 0) - (wAny._absY | 0);
                }
            } catch {}

            const eventContext: Partial<ScriptEvent> = {
                mouseX: relMouseX,
                mouseY: relMouseY,
                opIndex,
                opSubIndex: event.opSubIndex ?? 0,
                targetName: event.target ?? "",
            };

            if (event.widget.eventHandlers) {
                const eventType = event.source === "menu" || event.source === "shortcut" ? "onOp" : "onClick";
                handled = cs2Vm.invokeEventHandler(
                    event.widget,
                    eventType as any,
                    eventContext,
                );

                // A plugin's listener for the one doesn't stop the widget's own for the other.
                const { onClick, onOp } = event.widget as { onClick?: unknown[]; onOp?: unknown[] };
                const isPlugins = typeof onClick?.[0] === "function" || typeof onOp?.[0] === "function";
                if (event.source === "primary" && (isPlugins ? onOp : !handled && event.widget.eventHandlers.onOp)) {
                    handled = cs2Vm.invokeEventHandler(
                        event.widget,
                        "onOp" as any,
                        eventContext,
                    ) || handled;
                }
            }

            if (!handled) {
                let handler: any[] | undefined;
                if ((event.source === "menu" || event.source === "shortcut") && event.widget.onOp) {
                    handler = event.widget.onOp;
                } else if (event.source !== "shortcut" && event.widget.onClick) {
                    handler = event.widget.onClick;
                } else if (event.source === "primary" && event.widget.onOp) {
                    handler = event.widget.onOp;
                }

                if (handler) {
                    this.deps.executeScriptListener(event.widget, handler, eventContext);
                }
            }

            // 7423 handles the tagging hotkey's tap, not Show / Hide tagged NPCs.
            if ((opIndex | 0) === 2 && isNpcTagHotkeyWidget(event.widget)) {
                const osrsClient = (widgetManager as any)?.osrsClient;
                if (osrsClient) toggleNpcHighlights({ osrsClient });
            }
        }

        const resumePauseTriggeredByHandler =
            meslayerBeforeAction === null &&
            (widgetManager?.meslayerContinueWidget ?? null) !== null;
        if (resumePauseTriggeredByHandler) {
            return;
        }

        // Bank Withdraw-X/Deposit-X go to the server like any op; it opens the "Enter amount:" prompt.
        try {
            const payload = buildWidgetActionPayload(widgetManager, event);
            if (!payload) return;

            const widget = event.widget;
            if (widget) {
                const transmitFlagWidget = resolveTransmitFlagWidget(
                    widgetManager,
                    widget,
                    payload,
                );
                const flags =
                    widgetManager?.getWidgetFlags?.(transmitFlagWidget) ??
                    transmitFlagWidget?.flags ??
                    0;
                const opMask = widgetManager?.getWidgetOpMask?.(transmitFlagWidget) ?? 0;
                const opId = payload.opId ?? 0;
                const actionIndex = opId > 0 ? opId - 1 : -1;

                if (actionIndex >= 0) {
                    if (!shouldTransmitAction(flags, actionIndex, opMask)) {
                        const wId = (widget as any).id ?? widget.uid;
                        const wChildIndex = (widget as any).childIndex ?? -1;
                        const wGroupId = (wId >> 16) & 0xffff;
                        const wChildId = wId & 0xffff;
                        console.log(
                            `[OsrsClient] Widget action ${event.option} (op${opId}) not transmitted - transmit flag not set. ` +
                                `Widget: uid=${widget.uid}, id=${wId} (group=${wGroupId}, child=${wChildId}), childIndex=${wChildIndex}, flags=${flags}`,
                        );
                        return;
                    }
                }
            }

            sendWidgetAction(payload);
            this.deps.getCustomInterfaces().handleWidgetOp(groupId | 0, childId | 0);
        } catch (err) {
            console.warn("[OsrsClient] widget action dispatch failed", err);
        }
    }

    buildWidgetActionPayload(event: WidgetActionEvent): WidgetActionClientPayload | undefined {
        return buildWidgetActionPayload(this.deps.getWidgetManager(), event);
    }

    resolveTransmitFlagWidget(eventWidget: any, payload: WidgetActionClientPayload): any {
        return resolveTransmitFlagWidget(this.deps.getWidgetManager(), eventWidget, payload);
    }

    inferWidgetOpId(widget: any, option?: string): number | undefined {
        return inferWidgetOpId(widget, option);
    }

    handleTradeWidgetAction(
        widget: any,
        event: { option?: string; slot?: number; itemId?: number },
        groupId: number,
        childId: number,
    ): boolean {
        return handleTradeWidgetAction(this.deps, widget, event, groupId, childId);
    }
}

export type { SelectedSpellInfo, SpellSelectionState };
