import type { ObjTypeLoader } from "../../../rs/config/objtype/ObjTypeLoader";
import type { VarManager } from "../../../rs/config/vartype/VarManager";
import type { Cs2Vm, ScriptEvent } from "../../../rs/cs2/Cs2Vm";
import type { Inventory } from "../../../rs/inventory/Inventory";
import type { WidgetManager } from "../../../widgets/WidgetManager";
import type { GameRenderer } from "../../GameRenderer";
import type { InputManager } from "../../InputManager";
import type { TransmitCycles } from "../../TransmitCycles";
import type { WorldMapController } from "../../worldMap/WorldMapController";
import type { PlayerDesignController } from "../PlayerDesignController";
import type { SpellSelectionController } from "../SpellSelectionController";
import type { WidgetInteractionController } from "../WidgetInteractionController";
import type { CustomInterfaceRuntime } from "../../../widgets/custom/CustomInterfaceRuntime";
import type { WidgetActionEvent } from "../widgetActionPayload";

export type WidgetInputState = {
    hoveredWidgetUids: Set<number>;
    hoveredWidgetsByUid: Map<number, any>;
    if1ScrollbarDragging: boolean;
    if1AlternativeScrollbarWidth: number;
    lastHoverHitX: number;
    lastHoverHitY: number;
    lastHoverHitRebuild?: number;
    /** WidgetManager.scrollCount when the cached hits were taken. */
    lastHoverHitScroll?: number;
    cachedHoverHits: any[] | null;
    lastHoverListenerCycle: number;
    /** The client cycle the held-widget handlers last ran in. */
    lastHeldInputCycle: number;
};

export type WidgetInputFrame = {
    input: InputManager;
    mx: number;
    my: number;
    allRoots: any[];
    visibleMap: Map<number, boolean>;
    hits: any[];
    getStaticChildren: (uid: number) => any[];
    getInterfaceParentRoots: (containerUid: number) => any[];
    isInputCaptureWidget: (uid: number) => boolean;
    getWidgetFlags: (w: any) => number;
    collectFromAllRoots: (px: number, py: number) => any[];
    invalidateHoverCache: () => void;
    /**
     * Client cycles (20 ms) since input was last handled. Natively a held widget's scripts and
     * the old scrollbar arrows run once per cycle; frames are drawn more or less often than that.
     * Absent is one.
     */
    cyclesDue?: number;
};

/** The most cycles one frame makes up for after a stall. */
export const MAX_CYCLES_DUE = 10;

/** Cycles passed since `lastCycle` (one the first time), for work the native client does per cycle. */
export function cyclesSince(lastCycle: number, cycle: number): number {
    if (lastCycle < 0) return 1;
    const passed = (cycle | 0) - (lastCycle | 0);
    return passed <= 0 ? 0 : Math.min(passed, MAX_CYCLES_DUE);
}

export type WidgetInputControllerDeps = {
    getInputManager: () => InputManager;
    getWidgetManager: () => WidgetManager;
    getWidgetInteraction: () => WidgetInteractionController;
    getTransmitCycles: () => TransmitCycles;
    getRenderer: () => GameRenderer | undefined;
    getCs2Vm: () => Cs2Vm;
    getItemDragDelay?: (keys: readonly number[]) => number;
    getVarManager: () => VarManager;
    getWorldMap: () => WorldMapController;
    /** Soft keyboard for chat (the hidden input the mobile layout's keyboard button uses). */
    getChatKeyboard: () => { show(): void; hide(): void };
    getCustomInterfaces: () => CustomInterfaceRuntime;
    getPlayerDesign: () => PlayerDesignController;
    getObjTypeLoader: () => ObjTypeLoader | undefined;
    /** "Mouse buttons: one" (varp 170): a left click opens the menu when it has a choice to offer. */
    getLeftClickOpensMenu?: () => boolean;
    /** Opens the Choose Option menu at a canvas point, as a right click there does. */
    openWidgetMenuAt?: (canvasX: number, canvasY: number) => void;
    getInventory: () => Inventory;
    getMinimapZoomEnabled: () => boolean;
    getMenuOpen: () => boolean;
    getMenuJustClosed: () => boolean;
    setMenuJustClosed: (value: boolean) => void;
    applyMinimapWheelZoom: (notches: number) => void;
    executeScriptListener: (
        widget: any,
        listener: any[],
        eventContext?: Partial<ScriptEvent>,
    ) => void;
    handleWidgetAction: (event: WidgetActionEvent) => void;
    handlePluginWidgetAction?: (event: WidgetActionEvent) => boolean;
    handleTradeWidgetAction: (
        widget: any,
        event: { option?: string; slot?: number; itemId?: number },
        groupId: number,
        childId: number,
    ) => boolean;
    handleInventorySlotMove: (
        fromSlot: number,
        toSlot: number,
    ) => void;
    /** Client plugins see a widget dropped on another; true keeps it from the server. */
    handlePluginWidgetDrag?: (source: any, target: any) => boolean;
    buildWidgetActionPayload: (
        event: Parameters<
            import("../WidgetActionRouter").WidgetActionRouter["buildWidgetActionPayload"]
        >[0],
    ) => import("../../../network/ServerConnection").WidgetActionClientPayload | null;
    resolveTransmitFlagWidget: (
        eventWidget: any,
        payload: import("../../../network/ServerConnection").WidgetActionClientPayload,
    ) => any;
    getSpellSelection: () => SpellSelectionController;
    getPendingInputDialogAction: () => { payload: any; option: string } | null;
    setPendingInputDialogAction: (action: { payload: any; option: string } | null) => void;
    getPendingTradeQuantityAction: () => {
        action: "offer" | "remove";
        slot: number;
        itemId: number;
        maximum: number;
    } | null;
    setPendingTradeQuantityAction: (
        action: {
            action: "offer" | "remove";
            slot: number;
            itemId: number;
            maximum: number;
        } | null,
    ) => void;
};

export function createWidgetInputState(): WidgetInputState {
    return {
        hoveredWidgetUids: new Set(),
        hoveredWidgetsByUid: new Map(),
        if1ScrollbarDragging: false,
        if1AlternativeScrollbarWidth: 0,
        lastHoverHitX: -1,
        lastHoverHitY: -1,
        cachedHoverHits: null,
        lastHoverListenerCycle: -1,
        lastHeldInputCycle: -1,
    };
}
