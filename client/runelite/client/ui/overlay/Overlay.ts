/*
 * Copyright (c) 2016-2017, Adam <Adam@sigterm.info>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
import { type FontHandle, type Graphics2D, RecordingGraphics2D } from "@runelite/awt/Graphics2D";
import { type Dimension, Rectangle } from "@runelite/awt/Shapes";
import type { MenuAction } from "@runelite/api/MenuAction";
import { Point, type PointLike } from "@runelite/api/Point";
import type { OverlayMenuEntry as OverlayMenuRow, WidgetOverlay, WidgetOverlayDrawContext } from "../../../../game/plugins/ClientPluginManager";
import { type DrawnRect, GLGraphics2D } from "./GLGraphics2D";
import { overlayFont, overlayFontsVersion } from "./OverlayFonts";
import { OverlayLayer } from "./OverlayLayer";
import { OverlayMenuEntry } from "./OverlayMenuEntry";
import type { OverlayPlace, OverlayPlaces } from "./OverlayPlaces";
import { OverlayPosition } from "./OverlayPosition";
import { sceneScale } from "./SceneOverlayText";
import { tooltipManager } from "./tooltip/TooltipManager";

export type { OverlayMenuRow };

export const menuRow = (entry: OverlayMenuEntry, onClick: () => void): OverlayMenuRow =>
    ({ option: entry.getOption(), target: entry.getTarget(), type: entry.getMenuAction(), onClick });

/** Until the first draw brings the fonts, widths are a guess; that draw records again. */
const GUESSED_METRICS = { stringWidth: (text: string) => text.length * 6, getHeight: () => 16 };

/** What a recording's text was measured with: the last draw's fonts and scene scale. */
export type Measure = { context: WidgetOverlayDrawContext; fontLoader: unknown; scaleX: number; scaleY: number; fonts: number };
let measure: Measure | undefined;

export function sameMeasure(a: Measure | undefined, b: Measure | undefined): boolean {
    return !!a && !!b && a.fontLoader === b.fontLoader && a.scaleX === b.scaleX && a.scaleY === b.scaleY && a.fonts === b.fonts;
}

/** What the last draw measured text with. */
export const lastMeasure = (): Measure | undefined => measure;

/** What this draw measures text with, for the recordings of the next frame too. */
export function measureOf(context: WidgetOverlayDrawContext): Measure {
    const { x: scaleX, y: scaleY } = sceneScale(context);
    return (measure = { context, fontLoader: context.fontLoader, scaleX, scaleY, fonts: overlayFontsVersion() });
}

export type Recorded = {
    graphics: RecordingGraphics2D;
    size: Dimension | null;
    measure: Measure | undefined;
    signature: string;
    coverage: DrawnRect[];
};

/**
 * RuneLite's Overlay: subclasses set a position and layer and draw in `render(graphics)`.
 * `inject(OverlayManager).add(overlay)` puts it on screen.
 *
 * A DYNAMIC overlay draws straight onto the canvas, in the pixels `Perspective` returns, and a
 * null size is fine. Any other overlay draws from (0, 0) and returns its size; it is placed at
 * its snap corner, or where the player dragged it.
 *
 * `render` runs once a frame, whether or not anything has changed: what it draws is recorded,
 * and the UI repaints only when the recording differs.
 */
export abstract class Overlay implements WidgetOverlay {
    static readonly PRIORITY_LOW = 0;
    static readonly PRIORITY_DEFAULT = 0.25;
    static readonly PRIORITY_MED = 0.5;
    static readonly PRIORITY_HIGH = 0.75;
    static readonly PRIORITY_HIGHEST = 1;

    /** For the client's overlay renderer: set by `setLayer` and `setPosition`. */
    drawBelowWidgets = false;
    drawBeforeMenu = false;

    private readonly name: string;
    private position: OverlayPosition;
    private layer: OverlayLayer = OverlayLayer.UNDER_WIDGETS;
    private priority: number = Overlay.PRIORITY_DEFAULT;
    private readonly bounds = new Rectangle(0, 0, 0, 0);
    private readonly entries: OverlayMenuEntry[] = [];
    private readonly drawHooks = new Set<number>();
    /** For OverlayManager: posts the click on an entry without a callback. */
    postMenuClicked?: (entry: OverlayMenuEntry) => void;
    private preferredSize: Dimension | null = null;
    /** For the client's overlay renderer: where the player, or a plugin with `setPreferredLocation`, put it. */
    readonly savedPlace: OverlayPlace = {};
    /** For OverlayManager: another place can mean another turn to draw. */
    placeChanged?: () => void;
    private canMove = true;
    private canSnap = true;
    private canResize = false;
    private canReset = true;
    private canMerge = false;
    private minimumSize = 32;
    private recorded?: Recorded;
    private failed = false;

    /**
     * `name` keys the saved position, so it must be unique and never change. RuneLite uses the
     * class name; published plugins are minified, so here it is given.
     */
    protected constructor(name: string, position: OverlayPosition = OverlayPosition.TOP_LEFT) {
        this.name = name;
        this.position = position;
        this.applyPosition();
    }

    /** Draws this frame; returns the size drawn, or null for nothing (or, when DYNAMIC, for no size). */
    abstract render(graphics: Graphics2D): Dimension | null;

    getName(): string {
        return this.name;
    }

    getPosition(): OverlayPosition {
        return this.position;
    }

    /** This also sets what the player may do: move it and drop it in a corner, but neither when DYNAMIC. */
    setPosition(position: OverlayPosition): void {
        this.position = position;
        this.applyPosition();
    }

    getLayer(): OverlayLayer {
        return this.layer;
    }

    setLayer(layer: OverlayLayer): void {
        this.layer = layer;
        this.applyPlacement();
    }

    getPriority(): number {
        return this.priority;
    }

    setPriority(priority: number): void {
        this.priority = priority;
    }

    /** Where it last drew, in canvas pixels. A DYNAMIC overlay's is at (0, 0) until it is moved, with the size it returned. */
    getBounds(): Rectangle {
        return this.bounds;
    }

    /** The size the player gave it, or else the plugin. */
    getPreferredSize(): Dimension | null {
        return this.savedPlace.size ?? this.preferredSize;
    }

    setPreferredSize(size: Dimension | null): void {
        this.preferredSize = size;
        delete this.savedPlace.size;
    }

    /**
     * Where the player or the plugin put it, or null while it is in its corner. What a plugin set
     * comes back as it was; what the player chose counts from the side of the screen it is at.
     */
    getPreferredLocation(): Point | null {
        const { location } = this.savedPlace;
        return location ? new Point(location.x, location.y) : null;
    }

    /** In canvas pixels. Call it after the overlay is added, which reads what was saved. */
    setPreferredLocation(location: PointLike | null): void {
        this.savedPlace.location = location ? { x: location.x, y: location.y } : undefined;
        delete this.savedPlace.originX;
        delete this.savedPlace.originY;
        this.applyPlacement();
    }

    /** The corner the player or the plugin put it in, or null for `getPosition()`. */
    getPreferredPosition(): OverlayPosition | null {
        return this.savedPlace.position ?? null;
    }

    /** Call it after the overlay is added, which reads what was saved. */
    setPreferredPosition(position: OverlayPosition | null): void {
        this.savedPlace.position = position ?? undefined;
        this.applyPlacement();
    }

    isMovable(): boolean {
        return this.canMove;
    }

    /** Whether the player can move it, with Alt held. Call it after `setPosition`. */
    protected setMovable(movable: boolean): void {
        this.canMove = movable;
    }

    isSnappable(): boolean {
        return this.canSnap;
    }

    /** Whether it can be dropped in a corner of the screen. Call it after `setPosition`. */
    protected setSnappable(snappable: boolean): void {
        this.canSnap = snappable;
    }

    isResizable(): boolean {
        return this.canResize;
    }

    /** Whether the player can drag its edges, with Alt held, for another `getPreferredSize()`. */
    setResizable(resizable: boolean): void {
        this.canResize = resizable;
    }

    getMinimumSize(): number {
        return this.minimumSize;
    }

    /** As narrow and as low as the player can make it. */
    setMinimumSize(size: number): void {
        this.minimumSize = size;
    }

    isResettable(): boolean {
        return this.canReset;
    }

    /** Whether a right-click with Alt held puts it back. */
    setResettable(resettable: boolean): void {
        this.canReset = resettable;
    }

    isDragTargetable(): boolean {
        return this.canMerge;
    }

    /** Whether another such overlay can be dropped on it: see `onDrag`. */
    protected setDragTargetable(dragTargetable: boolean): void {
        this.canMerge = dragTargetable;
    }

    /** `other` was dropped on this one. True when that is dealt with, so that it isn't moved. */
    onDrag(_other: Overlay): boolean {
        return false;
    }

    /** Called when it has lost the place it had: after a reset, in another corner, with another profile. */
    revalidate(): void {}

    /** For the client: takes another place, all of it. */
    setPlace(place: OverlayPlace): void {
        const own = this.savedPlace;
        for (const key of Object.keys(own) as (keyof OverlayPlace)[]) delete own[key];
        Object.assign(own, place);
        this.applyPlacement();
        this.placeChanged?.();
    }

    /** For OverlayManager: the saved place, except what this overlay doesn't allow (any more). */
    loadPlace(places: OverlayPlaces): void {
        const { location, originX, originY, position, size } = places.read(this.name);
        const place: OverlayPlace = { size };
        if (location && this.canMove) Object.assign(place, { location, originX, originY });
        if (position && this.canSnap) place.position = position;
        this.setPlace(place);
        if ((location && !this.canMove) || (position && !this.canSnap)) places.write(this.name, place);
    }

    /** The right-click entries, live: plugins add to and clear this list. */
    getMenuEntries(): OverlayMenuEntry[] {
        return this.entries;
    }

    /** With `callback` a click runs it. Without, it is an `OverlayMenuClicked`. */
    addMenuEntry(menuAction: MenuAction, option: string, target: string, callback?: () => void): OverlayMenuEntry {
        const entry = new OverlayMenuEntry(menuAction, option, target, callback);
        this.entries.push(entry);
        return entry;
    }

    removeMenuEntry(menuAction: MenuAction, option: string, target: string): void {
        const removed = new OverlayMenuEntry(menuAction, option, target);
        const index = this.entries.findIndex((entry) => entry.equals(removed));
        if (index >= 0) this.entries.splice(index, 1);
    }

    /**
     * Draws the overlay right after this interface, so that what opens over the interface covers
     * the overlay too. Only for DYNAMIC overlays, and with the layer MANUAL, or it is drawn in
     * its layer as well. Call it before the overlay is added.
     */
    protected drawAfterInterface(interfaceId: number): void {
        this.drawHooks.add((interfaceId << 16) | 0xffff);
    }

    /** The same after one layer of an interface: a component, or a group and a child. */
    protected drawAfterLayer(component: number, childId?: number): void {
        this.drawHooks.add(childId === undefined ? component : (component << 16) | childId);
    }

    /** For OverlayManager. */
    getDrawHooks(): ReadonlySet<number> {
        return this.drawHooks;
    }

    private applyPosition(): void {
        this.canMove = this.canSnap = this.position !== OverlayPosition.DYNAMIC;
        this.applyPlacement();
    }

    /**
     * Panels draw above the interfaces unless they ask for ABOVE_SCENE, as every panel in this
     * client does; RuneLite's default layer has the interfaces cover them.
     */
    private applyPlacement(): void {
        // As in RuneLite, one with a location of its own goes over the interfaces.
        const under = this.position === OverlayPosition.DYNAMIC && !(this.savedPlace.location && !this.savedPlace.position);
        this.drawBelowWidgets = this.layer === OverlayLayer.ABOVE_SCENE || (under && this.layer === OverlayLayer.UNDER_WIDGETS);
        // As in RuneLite, the right-click menu and the tooltips cover every overlay.
        this.drawBeforeMenu = !this.drawBelowWidgets;
    }

    // ------------------------------------------------------------------ WidgetOverlay

    /** For the client's overlay renderer. A DYNAMIC overlay takes part when it returns a size. */
    get movable(): { name: string; position: OverlayPosition } | undefined {
        const size = this.recorded?.size;
        const placed = this.position !== OverlayPosition.DYNAMIC || (!!size && size.width > 0 && size.height > 0);
        return placed ? { name: this.name, position: this.position } : undefined;
    }

    private isMoved(): boolean {
        return !!(this.savedPlace.location ?? this.savedPlace.position);
    }

    menuEntries(): OverlayMenuRow[] {
        return this.getMenuEntries().map((entry) => menuRow(entry, () => {
            if (entry.callback) entry.callback();
            else this.postMenuClicked?.(entry);
        }));
    }

    signature(): string {
        // Before `render`, which can move it: this pass has it in the list of this layer.
        const below = this.drawBelowWidgets;
        const { graphics, size, signature } = (this.recorded = this.record(measure));
        const empty = this.position === OverlayPosition.DYNAMIC ? graphics.isEmpty() : !size;
        return empty ? "" : `${this.name}:${this.position}:${this.layer}:${below}:${JSON.stringify(this.savedPlace)}:${signature}`;
    }

    /** A DYNAMIC overlay knows where it will draw, unless it is moved or has just been put back; a placed one depends on the panels before it. */
    coverage(): DrawnRect[] | undefined {
        const moved = this.isMoved() || this.bounds.x !== 0 || this.bounds.y !== 0;
        return this.position === OverlayPosition.DYNAMIC && this.recorded && !moved ? this.recorded.coverage : undefined;
    }

    draw(context: WidgetOverlayDrawContext): DrawnRect[] {
        const now = measureOf(context);
        // The recording the signature came from, unless its text was measured with other fonts. It
        // is kept: a partial repaint draws once per rect.
        let recorded = this.recorded;
        if (!recorded || !sameMeasure(recorded.measure, now)) {
            // This frame has its tooltips already.
            recorded = tooltipManager.ignoring(() => this.record(now));
            if (this.recorded) this.recorded = recorded;
        }
        const { graphics, size } = recorded;

        if (this.position === OverlayPosition.DYNAMIC) {
            const at = this.movable && context.place(this, size!.width, size!.height);
            const { x, y } = at ?? { x: 0, y: 0 };
            this.bounds.setLocation(x, y);
            this.bounds.setSize(size?.width ?? 0, size?.height ?? 0);
            // Without the game's interfaces there is no screen to place it on.
            if (graphics.isEmpty() || (!at && this.isMoved())) return [];
            graphics.replay(new GLGraphics2D(context, { x, y, scaleX: 1, scaleY: 1 }, "dynamic"));
            return recorded.coverage.map((rect) => ({ ...rect, x: rect.x + x, y: rect.y + y }));
        }

        this.bounds.setSize(0, 0);
        if (!size || size.width <= 0 || size.height <= 0) return [];
        const at = context.place(this, size.width, size.height);
        if (!at) return [];
        const rect = { x: at.x, y: at.y, w: size.width * at.scaleX, h: size.height * at.scaleY };
        this.bounds.setLocation(rect.x, rect.y);
        this.bounds.setSize(rect.w, rect.h);
        graphics.replay(new GLGraphics2D(context, at, "interface"));
        return [rect];
    }

    /** For the client: runs `render` into a recording. One that throws draws nothing, and is reported once. */
    record(using: Measure | undefined): Recorded {
        const graphics = this.recorder(using);
        // As in RuneLite, such an overlay can draw itself as big as `getBounds()`.
        const wanted = this.position === OverlayPosition.DYNAMIC && this.getPreferredSize();
        if (wanted) this.bounds.setSize(wanted.width, wanted.height);
        try {
            const size = this.render(graphics);
            const coverage = this.position === OverlayPosition.DYNAMIC ? graphics.coverage() : [];
            return { graphics, size, measure: using, signature: graphics.signature(), coverage };
        } catch (error) {
            if (!this.failed) console.error(`[overlay] ${this.name} failed to render`, error);
            this.failed = true;
            return { graphics: this.recorder(using), size: null, measure: using, signature: "", coverage: [] };
        }
    }

    private recorder(using: Measure | undefined): RecordingGraphics2D {
        if (!using) return new RecordingGraphics2D(GUESSED_METRICS);
        const fonts = new GLGraphics2D(using.context);
        const graphics = new RecordingGraphics2D(fonts.getFontMetrics(), (font: FontHandle) => fonts.getFontMetrics(font));
        // The scene is projected to device pixels, so text over it takes the interface's scale.
        const font = overlayFont(this.position === OverlayPosition.DYNAMIC ? "dynamic" : "interface");
        graphics.setFont(this.position === OverlayPosition.DYNAMIC ? { id: font.id, scale: font.scale * using.scaleY } : font);
        return graphics;
    }
}
