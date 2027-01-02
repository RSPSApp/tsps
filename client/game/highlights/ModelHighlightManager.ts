/** `feather` 0 is a hard edge; a soft glow when unset. */
export type ModelHighlightStyle = { color: number; width: number; alpha: number; flags: number; feather?: number; fillGaps?: boolean };
type Target = number | string;
type Slot = { style?: ModelHighlightStyle; targets: Map<Target, Set<number>> };

/** Cache script 6687: bit 0 outline, bit 1 tile, bit 3 tile fill, bit 6 always set while on. */
export const HIGHLIGHT_FLAG_OUTLINE = 1;
export const HIGHLIGHT_FLAG_TILE = 2;
export const HIGHLIGHT_FLAG_TILE_FILL = 8;
/**
 * Only cache script 5949 (the tapped entity) sets it. How the live mobile client draws it is measured in
 * a recording of two taps on an NPC, on a phone with 3 pixels to a point: solid throughout, though
 * the script's opacity goes from 128 to 0 and back; a hard edge about 4, 5.5 and 7 pixels wide for
 * the script's 2, 3 and 4; and 220 bright where the script's colour has 192.
 * A screenshot of a tapped tree has the gaps between its leaves filled with the same colour.
 */
export const HIGHLIGHT_FLAG_TAPPED = 512;
const TAPPED_BRIGHTNESS = 220 / 192;

function tappedColour(color: number): number {
    const bright = (shift: number) => Math.min(255, Math.round(((color >> shift) & 0xff) * TAPPED_BRIGHTNESS)) << shift;
    return bright(16) | bright(8) | bright(0);
}

/** How wide an outline is drawn, in canvas pixels; `pixelRatio` is the canvas pixels per point. */
export function highlightOutlineWidth(style: ModelHighlightStyle, pixelRatio: number): number {
    if ((style.flags & HIGHLIGHT_FLAG_TAPPED) === 0) return style.width;
    return (style.width * 1.5 + 1) * (Math.max(1, pixelRatio) / 3);
}

export class ModelHighlightSlots {
    private readonly slots = new Map<number, Slot>();
    /** Changes with what is drawn, not with how: a tap's outline takes a new style every cycle. */
    revision = 0;

    private getSlot(slot: number): Slot {
        let entry = this.slots.get(slot);
        if (!entry) {
            entry = { targets: new Map() };
            this.slots.set(slot, entry);
        }
        return entry;
    }

    configure(slot: number, color: number, width: number, opacity: number, flags: number): void {
        const tapped = (flags & HIGHLIGHT_FLAG_TAPPED) !== 0;
        const entry = this.getSlot(slot);
        const wasDrawn = entry.style !== undefined;
        entry.style = color >= 0 && flags !== 0
            ? {
                color: tapped ? tappedColour(color) : color & 0xffffff,
                width,
                alpha: tapped ? 1 : Math.max(0, Math.min(100, opacity)) / 100,
                flags: flags | 0,
                ...(tapped ? { feather: 0, fillGaps: true } : undefined),
            }
            : undefined;
        if (wasDrawn !== (entry.style !== undefined)) this.revision++;
    }

    set(slot: number, key: Target, group: number, enabled: boolean): void {
        const targets = this.getSlot(slot).targets;
        const groups = targets.get(key);
        if (enabled) {
            if (groups?.has(group)) return;
            if (groups) groups.add(group);
            else targets.set(key, new Set([group]));
        } else {
            if (!groups?.delete(group)) return;
            if (!groups.size) targets.delete(key);
        }
        this.revision++;
    }

    has(slot: number, key: Target, group: number): boolean {
        return this.slots.get(slot)?.targets.get(key)?.has(group) ?? false;
    }

    clear(slot: number): void {
        this.slots.get(slot)?.targets.clear();
        this.revision++;
    }

    /** Drop one NPC index from every slot. Tag-All lives on the type and group stores. */
    removeTarget(key: Target): void {
        let changed = false;
        for (const slot of this.slots.values()) {
            if (slot.targets.delete(key)) changed = true;
        }
        if (changed) this.revision++;
    }

    reset(): void {
        this.slots.clear();
        this.revision++;
    }

    get active(): boolean {
        for (const { style, targets } of this.slots.values()) {
            if (style && targets.size) return true;
        }
        return false;
    }

    get hasTargets(): boolean {
        for (const { targets } of this.slots.values()) {
            if (targets.size) return true;
        }
        return false;
    }

    slotStyle(slot: number): ModelHighlightStyle | undefined {
        return this.slots.get(slot)?.style;
    }

    /** Every target that is drawn, with its style. */
    styled(): [Target, ModelHighlightStyle][] {
        const out: [Target, ModelHighlightStyle][] = [];
        for (const { style, targets } of this.slots.values()) {
            if (style) for (const key of targets.keys()) out.push([key, style]);
        }
        return out;
    }

    styleFor(key: Target): ModelHighlightStyle | undefined {
        for (const { style, targets } of this.slots.values()) {
            if (style && targets.has(key)) return style;
        }
        return undefined;
    }
}

export function locHighlightKey(id: number, coord: number): string {
    return `${id}:${coord}`;
}

export class ModelHighlightManager {
    readonly loc = new ModelHighlightSlots();
    readonly locType = new ModelHighlightSlots();
    readonly npcType = new ModelHighlightSlots();
    readonly npc = new ModelHighlightSlots();
    readonly group = new ModelHighlightSlots();
    /** Ground items, by `locHighlightKey`. */
    readonly obj = new ModelHighlightSlots();
    /** Players, by name. */
    readonly player = new ModelHighlightSlots();

    reset(): void {
        this.loc.reset();
        this.locType.reset();
        this.npcType.reset();
        this.npc.reset();
        this.group.reset();
        this.obj.reset();
        this.player.reset();
    }
}
