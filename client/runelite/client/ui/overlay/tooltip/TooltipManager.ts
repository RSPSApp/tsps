/** A tooltip's text: `<br>` or `</br>` breaks lines, `<col=rrggbb>` and `</col>` colour them. */
export class Tooltip {
    maxWidth?: number;

    constructor(public text: string) {}
}

/** Asked every frame for the tooltip to show now, if any (RuneLite's per-frame `add`). */
export type TooltipSource = () => Tooltip | undefined;

/**
 * RuneLite's TooltipManager. RuneLite overlays add tooltips while they render and the manager is
 * cleared every frame; here an overlay registers a source once and TooltipOverlay asks every
 * source each frame, which gives the same per-frame list. `addFront` sources come first, the
 * latest added on top, as RuneLite's `addFront` inserts at the head of the list.
 *
 * `add(new Tooltip(text))` works as in RuneLite too: for one frame, so an overlay adds it in `render()`.
 */
export class TooltipManager {
    private readonly front: TooltipSource[] = [];
    private readonly back: TooltipSource[] = [];
    /** Those for one frame: what overlays have added so far in this one, and what the last finished one shows. */
    private adding: Tooltip[] = [];
    private showing: Tooltip[] = [];
    private ignored = false;

    add(tooltip: TooltipSource | Tooltip): void {
        if (typeof tooltip !== "function") {
            if (!this.ignored) this.adding.push(tooltip);
            return;
        }
        this.remove(tooltip);
        this.back.push(tooltip);
    }

    addFront(tooltip: TooltipSource | Tooltip): void {
        if (typeof tooltip !== "function") {
            if (!this.ignored) this.adding.unshift(tooltip);
            return;
        }
        this.remove(tooltip);
        this.front.unshift(tooltip);
    }

    remove(source: TooltipSource): void {
        for (const list of [this.front, this.back]) {
            const index = list.indexOf(source);
            if (index >= 0) list.splice(index, 1);
        }
    }

    /** Runs something that renders an overlay a second time in a frame: its tooltips don't count. */
    ignoring<T>(render: () => T): T {
        const before = this.ignored;
        this.ignored = true;
        try {
            return render();
        } finally {
            this.ignored = before;
        }
    }

    /** Every overlay has rendered: what they added is this frame's. */
    endFrame(): void {
        this.showing = this.adding;
        this.adding = [];
    }

    /** Drops what was added for a frame that didn't draw the interface. */
    clear(): void {
        this.adding = [];
    }

    /** This frame's tooltips, in drawing order (top first). */
    getTooltips(): Tooltip[] {
        return [...this.sourced(), ...this.showing];
    }

    private sourced(): Tooltip[] {
        const tooltips: Tooltip[] = [];
        for (const source of [...this.front, ...this.back]) {
            try {
                const tooltip = source();
                if (tooltip && tooltip.text) tooltips.push(tooltip);
            } catch (error) {
                console.error("[tooltips] tooltip source failed", error);
            }
        }
        return tooltips;
    }
}

/** The client's one TooltipManager, bound in the plugin injector. */
export const tooltipManager = new TooltipManager();
