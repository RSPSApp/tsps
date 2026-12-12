import type { WidgetOverlay, WidgetOverlayDrawContext } from "../../ClientPluginManager";
import type { PathStep } from "../pathfinder/NodeGraph";
import type { Transport } from "../transport/Transport";
import { TransportType } from "../transport/TransportType";
import { distanceBetween, UNDEFINED } from "../WorldPointUtil";

/** Interface group / child constants matching OSRS & RuneLite InterfaceID. */
export const INVENTORY_GROUP = 149;
export const INVENTORY_ITEMS_CHILD = 0;
export const EQUIPMENT_GROUP = 387;
export const BANK_GROUP = 12;
export const BANK_ITEMS_CHILD = 13;
export const SPELLBOOK_GROUP = 218;

/** Extra grace tiles past recalculateDistance before dropping player-to-path matching. */
const REPLANNING_MARGIN_TILES = 5;
const INT_MAX = 2147483647;
const DEFAULT_PULSE_PERIOD_MS = 1200;
const MIN_PULSE_FACTOR = 0.35;
const SPELLBOOK_SWAP_PREFIX = "Spellbook Swap (";
const SPELLBOOK_SWAP_NAME = "Spellbook Swap";

/**
 * Upstream RuneLite `spell-widget-ids.tsv` mapping: spell display name -> packed widget UID
 * (`(218 << 16) | childId`).
 */
export const SPELL_WIDGET_IDS: ReadonlyMap<string, number> = new Map<string, number>([
    ["Lumbridge Home Teleport", 14286854],
    ["Varrock Teleport", 14286874],
    ["Varrock Teleport: Grand Exchange", 14286874],
    ["Lumbridge Teleport", 14286877],
    ["Falador Teleport", 14286880],
    ["Teleport to House", 14286882],
    ["Teleport to House (Inside)", 14286882],
    ["Teleport to House (Outside)", 14286882],
    ["Camelot Teleport", 14286885],
    ["Camelot Teleport: Seers'", 14286885],
    ["Kourend Castle Teleport", 14286887],
    ["Ardougne Teleport", 14286892],
    ["Civitas illa Fortis Teleport", 14286894],
    ["Watchtower Teleport", 14286898],
    ["Watchtower Teleport: Yanille", 14286898],
    ["Trollheim Teleport", 14286905],
    ["Ape Atoll Teleport", 14286908],
    ["Edgeville Home Teleport", 14286956],
    ["Paddewwa Teleport", 14286948],
    ["Senntisten Teleport", 14286949],
    ["Kharyrll Teleport", 14286950],
    ["Lassar Teleport", 14286951],
    ["Dareeyak Teleport", 14286952],
    ["Carrallanger Teleport", 14286953],
    ["Annakarl Teleport", 14286954],
    ["Ghorrock Teleport", 14286955],
    ["Lunar Home Teleport", 14286957],
    ["Moonclan Teleport", 14286964],
    ["Ourania Teleport", 14287000],
    ["Waterbirth Teleport", 14286968],
    ["Barbarian Teleport", 14286972],
    ["Khazard Teleport", 14286976],
    ["Fishing Guild Teleport", 14286984],
    ["Catherby Teleport", 14286987],
    ["Ice Plateau Teleport", 14286990],
    ["Spellbook Swap", 14286997],
    ["Arceuus Home Teleport", 14287001],
    ["Arceuus Library Teleport", 14287003],
    ["Draynor Manor Teleport", 14287007],
    ["Battlefront Teleport", 14287019],
    ["Mind Altar Teleport", 14287009],
    ["Respawn Teleport: Lumbridge", 14287010],
    ["Respawn Teleport: Falador", 14287010],
    ["Respawn Teleport: Camelot", 14287010],
    ["Respawn Teleport: Edgeville", 14287010],
    ["Respawn Teleport: Prifddinas", 14287010],
    ["Respawn Teleport: Ferox Enclave", 14287010],
    ["Respawn Teleport: Kourend Castle", 14287010],
    ["Respawn Teleport: Civitas illa Fortis", 14287010],
    ["Salve Graveyard Teleport", 14287011],
    ["Fenkenstrain's Castle Teleport", 14287012],
    ["West Ardougne Teleport", 14287013],
    ["Harmony Island Teleport", 14287014],
    ["Cemetery Teleport", 14287015],
    ["Barrows Teleport", 14287017],
]);

const ITEM_TELEPORT_TYPE_NAMES = new Set<string>([
    TransportType.TELEPORTATION_ITEM.name,
    TransportType.TELEPORTATION_TABLET.name,
    TransportType.QUETZAL_WHISTLE.name,
]);

const SPELL_TELEPORT_TYPE_NAMES = new Set<string>([
    TransportType.TELEPORTATION_SPELL.name,
    TransportType.TELEPORTATION_SPELL_HOME.name,
]);

export type Rect = { x: number; y: number; w: number; h: number };
type HighlightTarget = { rect: Rect; bank: boolean };

export type HighlightOptions = {
    /** Master toggle; when false, no highlights are drawn. */
    readonly enabled: boolean;
    /** Highlight colour as 0xAARRGGBB (or 0xRRGGBB, treated as full alpha). */
    readonly color: number;
    /** Optional bank highlight colour (0xAARRGGBB); defaults to `color` when omitted. */
    readonly bankColor?: number;
    /** When true, smoothly pulses the highlight alpha over time. */
    readonly pulse: boolean;
    /** Optional per-surface toggles (all default to true). */
    readonly highlightInventory?: boolean;
    readonly highlightEquipment?: boolean;
    readonly highlightBank?: boolean;
    readonly highlightSpellbook?: boolean;
    /** Pulse cycle duration in milliseconds (default 1200). */
    readonly pulsePeriodMs?: number;
};

/** Minimal widget node shape read from `WidgetManager` (compatible with `WidgetNode` & test mocks). */
export type HighlightWidgetNode = {
    readonly uid?: number;
    readonly groupId?: number;
    readonly fileId?: number;
    readonly hidden?: boolean;
    readonly isHidden?: boolean;
    readonly itemId?: number;
    readonly itemQuantity?: number;
    readonly opBase?: string;
    readonly name?: string;
    readonly text?: string;
    readonly _absX?: number;
    readonly _absY?: number;
    readonly _absWidth?: number;
    readonly _absHeight?: number;
    readonly children?: readonly (HighlightWidgetNode | null | undefined)[] | null;
};

/** Minimal `WidgetManager` surface needed to find inventory, equipment, bank and spell widgets. */
export type HighlightWidgetManager = {
    findWidget?(groupId: number, fileId: number): HighlightWidgetNode | undefined;
    getWidgetByUid?(uid: number): HighlightWidgetNode | undefined;
    getWidgetsForGroup?(groupId: number): readonly HighlightWidgetNode[];
    isEffectivelyHidden?(uid: number): boolean;
};

/** Data source wired by `ShortestPathPlugin` (or a test double) into `TeleportHighlightOverlay`. */
export type TeleportHighlightSource = {
    getClient(): { widgetManager?: HighlightWidgetManager } | null | undefined;
    getPath(): readonly PathStep[] | null | undefined;
    getTransports(): readonly Transport[];
    getPlayerPacked(): number;
    getOptions(): HighlightOptions;
    /** Recalculation distance in tiles used for nearest-step fallback (default 10). */
    getRecalculateDistance?(): number;
    /** Clock in ms for pulse animation (default `performance.now()`). */
    now?(): number;
};

export function isItemTeleportTransport(transport: Transport): boolean {
    return ITEM_TELEPORT_TYPE_NAMES.has(transport.type.name);
}

export function isSpellTeleportTransport(transport: Transport): boolean {
    return SPELL_TELEPORT_TYPE_NAMES.has(transport.type.name);
}

export function isHighlightableTeleport(transport: Transport): boolean {
    return isItemTeleportTransport(transport) || isSpellTeleportTransport(transport);
}

/**
 * Matches upstream `AbstractHighlightOverlay.playerPathIndex`: finds the exact step index
 * of `playerPacked`, or the closest step on the same plane within `recalculateDistance + 5`.
 */
export function playerPathIndex(
    path: readonly PathStep[],
    playerPacked: number,
    recalculateDistance: number = 10,
): number {
    if (path.length === 0 || playerPacked === UNDEFINED) return -1;

    for (let i = 0; i < path.length; i++) {
        if (path[i].packed === playerPacked) return i;
    }

    const maxDistance =
        recalculateDistance < 0 ? -1 : recalculateDistance + REPLANNING_MARGIN_TILES;
    let bestIndex = -1;
    let bestDistance = INT_MAX;
    for (let i = 0; i < path.length; i++) {
        const distance = distanceBetween(playerPacked, path[i].packed);
        if (distance === INT_MAX || (maxDistance >= 0 && distance >= maxDistance)) {
            continue;
        }
        if (distance < bestDistance) {
            bestDistance = distance;
            bestIndex = i;
        }
    }
    return bestIndex;
}

/**
 * Finds the first upcoming highlightable teleport transport (item, tablet, quetzal whistle,
 * or spell) after the player's current position on `path`.
 *
 * Steps at or before the player's current index are treated as already passed and ignored.
 * Returns `null` for empty/walk-only paths or when the player is not near the path.
 */
export function findNextTeleportTransport(
    path: readonly PathStep[] | null | undefined,
    transports: readonly Transport[] | null | undefined,
    playerPacked: number,
    recalculateDistance: number = 10,
): Transport | null {
    if (!path || path.length === 0 || !transports || transports.length === 0) {
        return null;
    }
    const index = playerPathIndex(path, playerPacked, recalculateDistance);
    if (index < 0 || index + 1 >= path.length) {
        return null;
    }
    for (let i = index + 1; i < path.length; i++) {
        const transportIndex = path[i].transport;
        if (transportIndex < 0 || transportIndex >= transports.length) continue;
        const transport = transports[transportIndex];
        if (transport && isHighlightableTeleport(transport)) {
            return transport;
        }
    }
    return null;
}

/**
 * Collects every item ID (including variation items, staves and offhands) referenced by a
 * transport's `itemRequirements`.
 */
export function collectTransportItemIds(transport: Transport): Set<number> {
    const ids = new Set<number>();
    const requirements = transport.itemRequirements?.requirements;
    if (!requirements) return ids;
    for (const requirement of requirements) {
        for (const branch of requirement.branches) {
            if (branch.itemIds) {
                for (const id of branch.itemIds) if (id >= 0) ids.add(id);
            }
            if (branch.staffIds) {
                for (const id of branch.staffIds) if (id >= 0) ids.add(id);
            }
            if (branch.offhandIds) {
                for (const id of branch.offhandIds) if (id >= 0) ids.add(id);
            }
        }
    }
    return ids;
}

/**
 * Computes the animated highlight alpha in `[0, 1]`. When `pulse` is true, smoothly oscillates
 * between `35%` and `100%` of `baseAlpha` on a sine curve.
 */
export function computePulseAlpha(
    nowMs: number,
    baseAlpha: number,
    pulse: boolean,
    periodMs: number = DEFAULT_PULSE_PERIOD_MS,
): number {
    const clamped = Math.max(0, Math.min(1, baseAlpha));
    if (!pulse || !(periodMs > 0)) return clamped;
    const wave = 0.5 + 0.5 * Math.sin((nowMs / periodMs) * Math.PI * 2);
    return clamped * (MIN_PULSE_FACTOR + (1 - MIN_PULSE_FACTOR) * wave);
}

/** Unpacks `0xAARRGGBB` (or `0xRRGGBB`, treated as opaque) into normalized `[r, g, b, a]`. */
function unpackColor(color: number): [number, number, number, number] {
    const u = color >>> 0;
    const aByte = (u >>> 24) & 0xff;
    const alpha = aByte === 0 ? 1 : aByte / 255;
    return [((u >>> 16) & 0xff) / 255, ((u >>> 8) & 0xff) / 255, (u & 0xff) / 255, alpha];
}

function stripTags(value: string): string {
    return value.replace(/<[^>]*>/g, "").trim();
}

function widgetRect(widget: HighlightWidgetNode): Rect | null {
    const { _absX: x, _absY: y, _absWidth: w, _absHeight: h } = widget;
    if (
        typeof x !== "number" ||
        typeof y !== "number" ||
        typeof w !== "number" ||
        typeof h !== "number" ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(w) ||
        !Number.isFinite(h) ||
        w <= 0 ||
        h <= 0
    ) {
        return null;
    }
    return { x, y, w, h };
}

function isWidgetHidden(
    widget: HighlightWidgetNode,
    manager: HighlightWidgetManager,
): boolean {
    if (widget.hidden === true || widget.isHidden === true) return true;
    if (typeof widget.uid === "number" && manager.isEffectivelyHidden?.(widget.uid)) {
        return true;
    }
    return false;
}

function rectsOverlap(a: Rect, b: Rect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function collectMatchingItemRects(
    roots: readonly HighlightWidgetNode[],
    manager: HighlightWidgetManager,
    itemIds: ReadonlySet<number>,
    clipBounds: Rect | null,
    out: Rect[],
): void {
    const seen = new Set<HighlightWidgetNode>();
    const visit = (widget: HighlightWidgetNode | null | undefined): void => {
        if (!widget || seen.has(widget)) return;
        seen.add(widget);
        if (isWidgetHidden(widget, manager)) return;
        if (typeof widget.itemId === "number" && widget.itemId >= 0 && itemIds.has(widget.itemId)) {
            const rect = widgetRect(widget);
            if (rect && (!clipBounds || rectsOverlap(rect, clipBounds))) {
                out.push(rect);
            }
        }
        if (widget.children) {
            for (const child of widget.children) visit(child);
        }
    };
    for (const root of roots) visit(root);
}

function lookupContainer(
    manager: HighlightWidgetManager,
    groupId: number,
    childId: number,
): HighlightWidgetNode | undefined {
    const uid = (groupId << 16) | childId;
    return manager.findWidget?.(groupId, childId) ?? manager.getWidgetByUid?.(uid);
}

function normalizeSpellName(displayInfo: string): string {
    if (displayInfo.startsWith(SPELLBOOK_SWAP_PREFIX)) {
        return SPELLBOOK_SWAP_NAME;
    }
    return displayInfo.trim();
}

function findSpellWidgetRects(
    manager: HighlightWidgetManager,
    displayInfo: string | null,
    out: Rect[],
): void {
    if (!displayInfo) return;
    const spellName = normalizeSpellName(displayInfo);

    // 1. Fast path: exact upstream Spellbook widget UID lookup.
    const mappedUid = SPELL_WIDGET_IDS.get(spellName);
    if (mappedUid !== undefined) {
        const widget =
            manager.getWidgetByUid?.(mappedUid) ??
            manager.findWidget?.(mappedUid >>> 16, mappedUid & 0xffff);
        if (widget && !isWidgetHidden(widget, manager)) {
            const rect = widgetRect(widget);
            if (rect) {
                out.push(rect);
                return;
            }
        }
    }

    // 2. Fallback: scan visible widgets in Spellbook group 218 by opBase/name/text.
    const needle = spellName.toLowerCase();
    const baseNeedle = needle.includes(":") ? needle.split(":")[0].trim() : needle;
    const seen = new Set<HighlightWidgetNode>();
    const visit = (widget: HighlightWidgetNode | null | undefined): void => {
        if (!widget || seen.has(widget)) return;
        seen.add(widget);
        if (isWidgetHidden(widget, manager)) return;
        const label = stripTags(widget.opBase ?? widget.name ?? widget.text ?? "").toLowerCase();
        if (label && (label === needle || label === baseNeedle)) {
            const rect = widgetRect(widget);
            if (rect) out.push(rect);
        }
        if (widget.children) {
            for (const child of widget.children) visit(child);
        }
    };
    for (const widget of manager.getWidgetsForGroup?.(SPELLBOOK_GROUP) ?? []) {
        visit(widget);
    }
}

/**
 * WidgetOverlay that highlights the next teleport item (in Inventory, Equipment, and Bank)
 * or teleport spell (in the Spellbook) required by the active Shortest Path route, with
 * an optional smooth pulse animation.
 */
export class TeleportHighlightOverlay implements WidgetOverlay {
    constructor(private readonly source: TeleportHighlightSource) {}

    private nowMs(): number {
        if (this.source.now) return this.source.now();
        return typeof performance !== "undefined" ? performance.now() : Date.now();
    }

    /** Resolves all currently visible widget rects to highlight for the active path. */
    resolveTargets(): Rect[] {
        return this.resolveHighlightTargets().map((t) => t.rect);
    }

    private resolveHighlightTargets(): HighlightTarget[] {
        const options = this.source.getOptions();
        if (!options.enabled) return [];

        const manager = this.source.getClient()?.widgetManager;
        if (!manager) return [];

        const transport = findNextTeleportTransport(
            this.source.getPath(),
            this.source.getTransports(),
            this.source.getPlayerPacked(),
            this.source.getRecalculateDistance?.() ?? 10,
        );
        if (!transport) return [];

        const regular: Rect[] = [];
        const bank: Rect[] = [];

        if (isSpellTeleportTransport(transport)) {
            if (options.highlightSpellbook !== false) {
                findSpellWidgetRects(manager, transport.displayInfo, regular);
            }
            // If the bank is open, also highlight required runes/staves for the spell.
            if (options.highlightBank !== false) {
                const runeIds = collectTransportItemIds(transport);
                if (runeIds.size > 0) {
                    this.collectBankRects(manager, runeIds, bank);
                }
            }
            return [
                ...regular.map((rect) => ({ rect, bank: false })),
                ...bank.map((rect) => ({ rect, bank: true })),
            ];
        }

        if (isItemTeleportTransport(transport)) {
            const itemIds = collectTransportItemIds(transport);
            if (itemIds.size === 0) return [];

            if (options.highlightInventory !== false) {
                const invContainer = lookupContainer(manager, INVENTORY_GROUP, INVENTORY_ITEMS_CHILD);
                if (invContainer) {
                    collectMatchingItemRects([invContainer], manager, itemIds, null, regular);
                } else {
                    const invGroup = manager.getWidgetsForGroup?.(INVENTORY_GROUP) ?? [];
                    collectMatchingItemRects(invGroup, manager, itemIds, null, regular);
                }
            }

            if (options.highlightEquipment !== false) {
                const equipGroup = manager.getWidgetsForGroup?.(EQUIPMENT_GROUP) ?? [];
                collectMatchingItemRects(equipGroup, manager, itemIds, null, regular);
            }

            if (options.highlightBank !== false) {
                this.collectBankRects(manager, itemIds, bank);
            }
        }

        return [
            ...regular.map((rect) => ({ rect, bank: false })),
            ...bank.map((rect) => ({ rect, bank: true })),
        ];
    }

    private collectBankRects(
        manager: HighlightWidgetManager,
        itemIds: ReadonlySet<number>,
        out: Rect[],
    ): void {
        const bankContainer = lookupContainer(manager, BANK_GROUP, BANK_ITEMS_CHILD);
        if (bankContainer) {
            if (isWidgetHidden(bankContainer, manager)) return;
            const clip = widgetRect(bankContainer);
            collectMatchingItemRects([bankContainer], manager, itemIds, clip, out);
            return;
        }
        const bankGroup = manager.getWidgetsForGroup?.(BANK_GROUP) ?? [];
        collectMatchingItemRects(bankGroup, manager, itemIds, null, out);
    }

    signature(): string {
        const options = this.source.getOptions();
        if (!options.enabled) return "";
        const targets = this.resolveHighlightTargets();
        if (targets.length === 0) return "";
        const now = this.nowMs();
        const [, , , baseAlpha] = unpackColor(options.color);
        const alpha = computePulseAlpha(now, baseAlpha, options.pulse, options.pulsePeriodMs);
        const alphaBucket = Math.round(alpha * 50);
        const bankColor = options.bankColor ?? options.color;
        const [, , , bankBaseAlpha] = unpackColor(bankColor);
        const bankAlpha = computePulseAlpha(now, bankBaseAlpha, options.pulse, options.pulsePeriodMs);
        const bankAlphaBucket = Math.round(bankAlpha * 50);
        return JSON.stringify([options.color >>> 0, alphaBucket, bankColor >>> 0, bankAlphaBucket, targets]);
    }

    draw(context: WidgetOverlayDrawContext): Rect[] {
        const options = this.source.getOptions();
        if (!options.enabled) return [];
        const targets = this.resolveHighlightTargets();
        if (targets.length === 0) return [];

        const now = this.nowMs();
        const makeColors = (argb: number): {
            fill: [number, number, number, number];
            stroke: [number, number, number, number];
        } => {
            const [r, g, b, baseAlpha] = unpackColor(argb);
            const alpha = computePulseAlpha(now, baseAlpha, options.pulse, options.pulsePeriodMs);
            return {
                fill: [r, g, b, alpha * 0.25],
                stroke: [r, g, b, alpha],
            };
        };
        const defaultColors = makeColors(options.color);
        const bankColors =
            options.bankColor !== undefined && options.bankColor !== options.color
                ? makeColors(options.bankColor)
                : defaultColors;
        const renderer = context.renderer as {
            drawRect?(x: number, y: number, w: number, h: number, color: [number, number, number, number]): void;
            drawPolyline?(
                points: ReadonlyArray<readonly [number, number]>,
                width: number,
                color: [number, number, number, number],
                closed?: boolean,
            ): void;
        };

        for (const { rect, bank } of targets) {
            const { fill: fillColor, stroke: strokeColor } = bank ? bankColors : defaultColors;
            renderer.drawRect?.(rect.x, rect.y, rect.w, rect.h, fillColor);
            if (renderer.drawPolyline) {
                renderer.drawPolyline(
                    [
                        [rect.x, rect.y],
                        [rect.x + rect.w, rect.y],
                        [rect.x + rect.w, rect.y + rect.h],
                        [rect.x, rect.y + rect.h],
                    ],
                    2,
                    strokeColor,
                    true,
                );
            } else if (renderer.drawRect) {
                const t = 2;
                renderer.drawRect(rect.x, rect.y, rect.w, t, strokeColor);
                renderer.drawRect(rect.x, rect.y + rect.h - t, rect.w, t, strokeColor);
                renderer.drawRect(rect.x, rect.y, t, rect.h, strokeColor);
                renderer.drawRect(rect.x + rect.w - t, rect.y, t, rect.h, strokeColor);
            }
        }

        return targets.map((t) => t.rect);
    }
}
