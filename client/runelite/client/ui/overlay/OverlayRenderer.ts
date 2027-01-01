import { STAT_BOOSTS_HUD, TOPLEVEL, TOPLEVEL_OSM, TOPLEVEL_OSRS_STRETCH, TOPLEVEL_PRE_EOC } from "@runelite/api/gameval/InterfaceID";
import type { OsrsClient } from "../../../../game/OsrsClient";
import { getMousePos } from "../../../../game/InputManager";
import { combatStatusAnchor } from "../../../../game/widgets/MobileHudLayout";
import type {
    ClientPlugin,
    OverlayPlacement,
    WidgetOverlay,
    WidgetOverlayDrawContext,
} from "../../../../game/plugins/ClientPluginManager";
import type { ConfigManager } from "../../config/ConfigManager";
import { MenuTargetType } from "../../../../rs/MenuEntry";
import type { SimpleMenuEntry } from "../../../../ui/menu/MenuEngine";
import type { MenuTransformContext } from "../../../../ui/menu/menuTransforms";
import { Overlay } from "./Overlay";
import { type OverlayPlace, OverlayPlaces } from "./OverlayPlaces";
import { OverlayPosition } from "./OverlayPosition";
import {
    type HudFrame,
    type Rect,
    PADDING,
    clampToArea,
    computeOrigins,
    contains,
    correctedPosition,
    createSnapCorners,
    fromOrigin,
    toOrigin,
} from "./SnapCorners";

/**
 * Port of RuneLite's OverlayRenderer overlay management: hold Alt and drag a movable overlay to
 * move it, drop it on a snap corner to lock it there or on an overlay that takes it, drag the edge
 * of a resizable one, and Alt + right-click it to reset it. Places are saved like RuneLite's.
 *
 * Not ported: a configurable drag hotkey.
 */

type Rgba = [number, number, number, number];
const rgba = (r: number, g: number, b: number, a = 255): Rgba => [r / 255, g / 255, b / 255, a / 255];

const MOVING_OVERLAY_COLOR = rgba(255, 255, 0, 100);
const MOVING_OVERLAY_ACTIVE_COLOR = rgba(255, 255, 0, 200);
const MOVING_OVERLAY_TARGET_COLOR = rgba(255, 0, 0);
const MOVING_OVERLAY_RESIZING_COLOR = rgba(255, 0, 255, 200);
const SNAP_CORNER_COLOR = rgba(0, 255, 255, 50);
const SNAP_CORNER_ACTIVE_COLOR = rgba(0, 255, 0, 100);

/** How near an edge the mouse drags that edge, in layout units. */
const RESIZE_TOLERANCE = 5;
/** -1 is the left or top edge, 1 the right or bottom one. */
type Edges = { x: -1 | 0 | 1; y: -1 | 0 | 1 };

const uid = (group: number, child: number) => (group << 16) | child;

/** Per top level: the game view, RuneLite's HUD container and chat container. */
const LAYOUTS: Record<number, { viewport: number; hud: number; chat: number }> = {
    [TOPLEVEL]: { viewport: uid(TOPLEVEL, 26), hud: uid(TOPLEVEL, 33), chat: uid(TOPLEVEL, 11) },
    [TOPLEVEL_OSRS_STRETCH]: {
        viewport: uid(TOPLEVEL_OSRS_STRETCH, 91),
        hud: uid(TOPLEVEL_OSRS_STRETCH, 15),
        chat: uid(TOPLEVEL_OSRS_STRETCH, 96),
    },
    [TOPLEVEL_PRE_EOC]: {
        viewport: uid(TOPLEVEL_PRE_EOC, 88),
        hud: uid(TOPLEVEL_PRE_EOC, 15),
        chat: uid(TOPLEVEL_PRE_EOC, 93),
    },
    [TOPLEVEL_OSM]: {
        viewport: uid(TOPLEVEL_OSM, 1),
        hud: uid(TOPLEVEL_OSM, 26),
        chat: uid(TOPLEVEL_OSM, 49),
    },
};
/** chatbox:chatarea, hidden when the chat is collapsed. */
const CHATAREA = uid(162, 34);
/** The fixed layout's gameframe and where its game view sits in it, in layout units. */
const FIXED_GAMEFRAME = { w: 765, h: 503 };
const FIXED_VIEWPORT_AT = { x: 4, y: 4 };

type MovableOverlay = Pick<WidgetOverlay, "movable" | "menuEntries">;
const modifiedStats = { movable: { name: "ModifiedStatsOverlay", position: OverlayPosition.BOTTOM_LEFT } };

/** With the device pixels per unit of its size. */
type Placed = { overlay: MovableOverlay; bounds: Rect; scaleX: number; scaleY: number };

type Drag = { overlay: MovableOverlay; offsetX: number; offsetY: number; x: number; y: number; w: number; h: number };
/** `mouse` is where the button went down; nothing changes until it moves from there. */
type Resize = { overlay: Overlay; edges: Edges; from: Placed; location: OverlayPlace["location"]; mouse: { x: number; y: number }; moved: boolean };

/** A plugin's Overlay keeps its own place; of the client's own overlays it is kept here. */
const ownOf = (overlay: MovableOverlay): Overlay | undefined => (overlay instanceof Overlay ? overlay : undefined);
const canMove = (overlay: MovableOverlay): boolean => ownOf(overlay)?.isMovable() ?? true;

export class OverlayRenderer implements ClientPlugin {
    private readonly corners = createSnapCorners();
    private readonly places: OverlayPlaces;
    private readonly saved = new Map<string, OverlayPlace>();
    private frame?: HudFrame;
    /** This draw pass: placed overlays, in draw order. */
    private placed: Placed[] = [];
    private passStarted = false;
    /** The last finished pass, for hit tests. */
    private drawn: Placed[] = [];
    private managing = false;
    private drag?: Drag;
    private resize?: Resize;
    /** The element's cursor from before it showed that an edge can be dragged. */
    private oldCursor?: string;
    private mouseX = -1;
    private mouseY = -1;
    private revision = 0;
    private removeInputFilter?: () => void;

    readonly widgetOverlay: WidgetOverlay = {
        signature: () => {
            // Asked before each frame. A partial redraw can place an overlay without drawing this one.
            this.passStarted = false;
            const drag = this.drag;
            const hover = drag ? this.cornerAt(this.mouseX, this.mouseY)?.position ?? "" : "";
            const row = this.modifiedStatsRow();
            return `${this.managing ? 1 : 0},${this.revision},${this.resize ? "resize" : ""},${drag ? `${drag.x},${drag.y},${hover}` : ""},${row ? `${row.width},${row.height},${row.x},${row.y}` : ""}`;
        },
        draw: (context) => this.draw(context),
    };

    constructor(
        private readonly client: OsrsClient,
        configManager: ConfigManager,
    ) {
        this.places = new OverlayPlaces(configManager);
    }

    start(): void {
        this.removeInputFilter = this.client.inputManager.addInputFilter(this.onInput);
        if (typeof window !== "undefined") window.addEventListener("blur", this.onBlur);
    }

    stop(): void {
        this.removeInputFilter?.();
        this.removeInputFilter = undefined;
        this.endDrag();
        this.showCursor(undefined);
        if (typeof window !== "undefined") window.removeEventListener("blur", this.onBlur);
    }

    /** Where a movable overlay of this size (layout units) draws this frame. */
    placeOverlay(overlay: MovableOverlay, width: number, height: number, canvas: { w: number; h: number }, clip?: Rect): OverlayPlacement | undefined {
        const movable = overlay.movable;
        if (!movable) return undefined;
        const frame = this.beginPass(canvas);
        if (!frame) return undefined;
        const status = frame.combatStatus;
        // A DYNAMIC overlay draws in canvas pixels.
        const free = movable.position === OverlayPosition.DYNAMIC;
        const scale = free ? { scaleX: 1, scaleY: 1 } : movable.position === OverlayPosition.BELOW_MINIMAP && status ? status : frame;
        const { scaleX, scaleY } = scale;
        const w = width * scaleX;
        const h = height * scaleY;
        const saved = this.load(overlay);
        const own = this.drag?.overlay === overlay || saved.location || saved.position ? undefined : movable.place?.();
        if (own) {
            this.placed.push({ overlay, bounds: { x: own.x, y: own.y, w: width * own.scaleX, h: height * own.scaleY }, scaleX: own.scaleX, scaleY: own.scaleY });
            return own;
        }
        if (free && this.drag?.overlay !== overlay && !saved.location && !saved.position) {
            this.placed.push({ overlay, bounds: { x: 0, y: 0, w, h }, scaleX, scaleY });
            return { x: 0, y: 0, scaleX, scaleY };
        }

        let x: number;
        let y: number;
        let corner;
        if (this.drag?.overlay === overlay) {
            x = this.drag.x;
            y = this.drag.y;
        } else if (saved.location) {
            [x, y] = saved.originX && saved.originY ? fromOrigin(saved.location, saved.originX, saved.originY, frame) : [saved.location.x, saved.location.y];
        } else {
            const position = correctedPosition(saved.position ?? movable.position, frame.resized);
            corner = this.corners.find((c) => c.position === position);
            [x, y] = corner ? corner.nextDrawPosition(w, h) : [0, 0];
            if (position === OverlayPosition.BELOW_MINIMAP && status) {
                if (status.mobile) x += w;
                const { area } = frame;
                if (x < area.x || x + w > area.x + area.w) {
                    x = status.mobile ? area.x + 8 * scaleX : area.x + area.w - 8 * scaleX - w;
                }
            }
        }
        [x, y] = clampToArea(Math.round(x), Math.round(y), w, h, clip ?? frame.area);

        const bounds = { x, y, w, h };
        corner?.shift(bounds, PADDING * frame.scaleY);
        this.placed.push({ overlay, bounds, scaleX, scaleY });
        return { x, y, scaleX, scaleY };
    }

    /** The first placement of a pass reads the HUD and restarts the snap corners. */
    private beginPass(canvas: { w: number; h: number }): HudFrame | undefined {
        if (!this.passStarted) {
            this.passStarted = true;
            this.placed = [];
            this.frame = this.readFrame(canvas);
            if (this.frame) for (const corner of this.corners) corner.begin(this.frame);
        }
        return this.frame;
    }

    private readFrame(canvas: { w: number; h: number }): HudFrame | undefined {
        const manager = this.client.widgetManager;
        if (!manager) return undefined;
        const layout = LAYOUTS[manager.rootInterface];
        if (!layout) return undefined;
        const viewport: any = manager.getWidgetByUid(layout.viewport);
        if (!viewport || manager.isEffectivelyHidden(layout.viewport) || !(viewport._absWidth > 0)) return undefined;
        const scaleX = viewport._absWidth / Math.max(1, viewport.width);
        const scaleY = viewport._absHeight / Math.max(1, viewport.height);
        const hud = rectOf(manager.getWidgetByUid(layout.hud)) ?? rectOf(viewport)!;
        const chat = rectOf(manager.getWidgetByUid(layout.chat)) ?? { x: hud.x, y: hud.y + hud.h, w: 0, h: 0 };
        const chatArea: any = manager.getWidgetByUid(CHATAREA);
        if (chatArea?.isHidden) chat.y += chatArea._absHeight ?? 0;
        const status = combatStatusAnchor(this.client);
        const combatStatus = status && { ...status,
            right: status.mobile ? 8 * canvas.w / manager.canvasWidth
                : manager.minimapWidget!._absX! + manager.minimapWidget!._absWidth!,
            top: status.top + status.rowHeight,
        };
        const resized = manager.rootInterface !== TOPLEVEL;
        const area = resized ? { x: 0, y: 0, w: canvas.w, h: canvas.h } : fixedGameframe(viewport, scaleX, scaleY, canvas);
        return { canvas, area, hud, chat, scaleX, scaleY, combatStatus, resized };
    }

    private modifiedStatsRow() {
        const manager = this.client.widgetManager;
        const icons = manager?.getWidgetByUid(uid(STAT_BOOSTS_HUD, 6));
        if (!icons?.children?.length || manager.isEffectivelyHidden(icons.uid) ||
            manager.getInterfaceParentContainerUid(STAT_BOOSTS_HUD) === undefined) return;
        if (!LAYOUTS[manager.rootInterface]) return;
        return manager.getWidgetByUid(icons.parentUid);
    }

    /** Move the native pane with its icons so cache layout, clipping and mouse hits travel together. */
    private placeModifiedStats(context: WidgetOverlayDrawContext): void {
        const manager = this.client.widgetManager;
        const row = this.modifiedStatsRow();
        const pane = row && manager.getWidgetByUid(row.parentUid);
        const root = pane && manager.getWidgetByUid(pane.parentUid);
        const bounds = rectOf(row);
        const area = rectOf(root);
        if (!row || !pane || !root || !bounds || !area || !root.width || !root.height) return;
        const canvas = { w: context.renderer.width, h: context.renderer.height };
        const frame = this.beginPass(canvas);
        if (!frame) return;
        const saved = this.load(modifiedStats);
        if (!saved.location && !saved.position && this.drag?.overlay !== modifiedStats) {
            if (pane.overlayPosition) {
                delete pane.overlayPosition;
                this.revision++;
                manager.invalidateWidget(pane);
            }
            this.placed.push({ overlay: modifiedStats, bounds, scaleX: 1, scaleY: 1 });
            return;
        }

        const at = this.placeOverlay(modifiedStats, bounds.w / frame.scaleX, bounds.h / frame.scaleY, canvas, area);
        if (!at) return;
        const paneX = Math.round((at.x - area.x) * root.width / area.w) - row.x + pane.scrollX;
        const paneY = Math.round((at.y - area.y) * root.height / area.h) - row.y + pane.scrollY;
        if (pane.overlayPosition?.x !== paneX || pane.overlayPosition?.y !== paneY) {
            pane.overlayPosition = { x: paneX, y: paneY };
            this.revision++;
            manager.invalidateWidget(pane);
        }
    }

    private draw(context: WidgetOverlayDrawContext): Rect[] {
        this.placeModifiedStats(context);
        // Drawn after every other overlay: this pass is complete.
        this.drawn = this.passStarted ? this.placed : [];
        this.passStarted = false;
        if (!this.managing) return [];

        const glr = context.renderer;
        const covered: Rect[] = [];
        const frame = this.frame;
        if (this.drag && frame) {
            for (const corner of this.corners) {
                const r = corner.corner();
                glr.drawRect(r.x, r.y, r.w, r.h, contains(r, this.mouseX, this.mouseY) ? SNAP_CORNER_ACTIVE_COLOR : SNAP_CORNER_COLOR);
                covered.push(r);
            }
        }
        const sx = Math.max(1, Math.round(frame?.scaleX ?? 1));
        const sy = Math.max(1, Math.round(frame?.scaleY ?? 1));
        const target = this.dropTarget();
        for (const { overlay, bounds: r } of this.drawn) {
            if (!canMove(overlay)) continue;
            const color = this.resize?.overlay === overlay ? MOVING_OVERLAY_RESIZING_COLOR
                : this.drag?.overlay === overlay ? MOVING_OVERLAY_ACTIVE_COLOR
                : target === overlay ? MOVING_OVERLAY_TARGET_COLOR : MOVING_OVERLAY_COLOR;
            glr.drawRect(r.x, r.y, r.w, sy, color);
            glr.drawRect(r.x, r.y + r.h - sy, r.w, sy, color);
            glr.drawRect(r.x, r.y + sy, sx, r.h - 2 * sy, color);
            glr.drawRect(r.x + r.w - sx, r.y + sy, sx, r.h - 2 * sy, color);
            covered.push(r);
        }
        return covered;
    }

    private readonly onInput = (type: string, event: MouseEvent | KeyboardEvent): boolean => {
        if (type === "keyPressed" || type === "keyReleased") {
            if ((event as KeyboardEvent).key === "Alt") this.setManaging(type === "keyPressed");
            return false;
        }
        if (type === "mouseWheelMoved") return false;
        const mouse = event as MouseEvent;
        this.trackMouse(mouse);
        // Alt can be let go outside the window; the mouse says whether it is still held.
        if (mouse.altKey !== this.managing) this.setManaging(mouse.altKey);

        if (this.drag || this.resize) return true;
        const hit = this.managing ? this.overlayAt(this.mouseX, this.mouseY) : undefined;
        const edges = hit && edgesAt(hit, this.mouseX, this.mouseY);
        this.showCursor(edges);
        if (type !== "mousePressed" || !hit || !canMove(hit.overlay)) return false;
        if (mouse.button === 2) {
            this.reset(hit.overlay);
            return true;
        }
        if (mouse.button !== 0) return false;
        const own = ownOf(hit.overlay);
        if (own && edges) this.startResize({ overlay: own, edges, from: hit, location: own.savedPlace.location, mouse: { x: this.mouseX, y: this.mouseY }, moved: false });
        else this.startDrag(hit);
        return true;
    };

    private readonly onBlur = () => this.setManaging(false);

    private readonly onDragMove = (event: MouseEvent) => {
        const drag = this.drag;
        if (this.resize) {
            this.trackMouse(event);
            this.resizeTo(this.resize);
        }
        if (!drag) return;
        this.trackMouse(event);
        [drag.x, drag.y] = clampToArea(
            this.mouseX - drag.offsetX, this.mouseY - drag.offsetY, drag.w, drag.h,
            this.frame?.area ?? { x: 0, y: 0, w: Infinity, h: Infinity },
        );
    };

    private readonly onDragEnd = (event: MouseEvent) => {
        if (!this.drag && !this.resize) return;
        this.onDragMove(event);
        this.finishDrag(true);
    };

    private trackMouse(event: MouseEvent): void {
        const element = this.client.inputManager.element;
        if (!element) return;
        [this.mouseX, this.mouseY] = getMousePos(element, event);
    }

    private setManaging(managing: boolean): void {
        if (managing === this.managing) return;
        this.managing = managing;
        if (!managing && (this.drag || this.resize)) this.finishDrag();
        if (!managing) this.showCursor(undefined);
    }

    /**
     * RuneLite's overlay menu entries: right-clicking over a movable overlay that has some puts
     * them at the top of the menu (deprioritised, so a left click still reaches the scene).
     */
    transformMenuEntries(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
        if (context.surface !== "world" || !context.menu) return entries;
        const hit = this.overlayAt(this.mouseX, this.mouseY);
        const extra = hit?.overlay.menuEntries?.() ?? [];
        if (extra.length === 0) return entries;
        return [
            ...extra.map((e) => ({
                option: e.option,
                target: `<col=ff9040>${e.target}</col>`,
                targetType: MenuTargetType.NONE,
                opcode: e.type,
                deprioritized: true,
                onClick: () => e.onClick(),
            })),
            ...entries,
        ];
    }

    /** The smallest movable overlay under the mouse, as RuneLite picks it. */
    private overlayAt(x: number, y: number): Placed | undefined {
        // A native stat change can draw new icons before the next overlay pass.
        const bounds = this.managing ? rectOf(this.modifiedStatsRow()) : undefined;
        let hit: Placed | undefined = bounds && contains(bounds, x, y) ? { overlay: modifiedStats, bounds, scaleX: 1, scaleY: 1 } : undefined;
        for (const placed of this.drawn) {
            if (placed.overlay === modifiedStats) continue;
            if (!contains(placed.bounds, x, y)) continue;
            if (!hit || placed.bounds.w * placed.bounds.h <= hit.bounds.w * hit.bounds.h) hit = placed;
        }
        return hit;
    }

    private cornerAt(x: number, y: number) {
        return this.corners.find((corner) => contains(corner.corner(), x, y));
    }

    private startDrag({ overlay, bounds }: Placed): void {
        this.drag = {
            overlay,
            offsetX: this.mouseX - bounds.x,
            offsetY: this.mouseY - bounds.y,
            x: bounds.x,
            y: bounds.y,
            w: bounds.w,
            h: bounds.h,
        };
        this.followMouse();
    }

    private startResize(resize: Resize): void {
        this.resize = resize;
        this.followMouse();
    }

    /** Gives the overlay the size that moves the dragged edges along with the mouse. */
    private resizeTo(resize: Resize): void {
        const { overlay, edges, from: { bounds, scaleX, scaleY }, location, mouse: from } = resize;
        resize.moved ||= this.mouseX !== from.x || this.mouseY !== from.y;
        if (!resize.moved) return;
        const { area } = this.frame ?? { area: { x: 0, y: 0, w: Infinity, h: Infinity } };
        const mouseX = Math.min(Math.max(this.mouseX, area.x), area.x + area.w);
        const mouseY = Math.min(Math.max(this.mouseY, area.y), area.y + area.h);
        const along = (edge: -1 | 0 | 1, length: number, by: number, scale: number): number =>
            edge ? Math.max(overlay.getMinimumSize(), (length + edge * by) / scale) : length / scale;
        const width = Math.round(along(edges.x, bounds.w, mouseX - from.x, scaleX));
        const height = Math.round(along(edges.y, bounds.h, mouseY - from.y, scaleY));
        const place: OverlayPlace = { ...overlay.savedPlace, size: { width, height } };
        if (location) {
            // The other edge stays where it is.
            const fixed = { x: edges.x < 0 ? bounds.w - width * scaleX : 0, y: edges.y < 0 ? bounds.h - height * scaleY : 0 };
            const unit = place.originX && place.originY && this.frame ? this.frame : { scaleX: 1, scaleY: 1 };
            place.location = { x: Math.round(location.x + fixed.x / unit.scaleX), y: Math.round(location.y + fixed.y / unit.scaleY) };
        }
        overlay.setPlace(place);
    }

    /** Off the canvas too, as the game's own drags do. */
    private followMouse(): void {
        if (typeof window === "undefined") return;
        window.addEventListener("mousemove", this.onDragMove);
        window.addEventListener("mouseup", this.onDragEnd);
    }

    private endDrag(): Drag | undefined {
        const drag = this.drag;
        this.drag = this.resize = undefined;
        if (typeof window !== "undefined") {
            window.removeEventListener("mousemove", this.onDragMove);
            window.removeEventListener("mouseup", this.onDragEnd);
        }
        return drag;
    }

    /** The overlay that takes the dragged one when it is dropped now. */
    private dropTarget(): Overlay | undefined {
        const { drag } = this;
        if (!drag || !ownOf(drag.overlay)?.isDragTargetable()) return undefined;
        const over = this.drawn.filter(({ overlay, bounds }) =>
            overlay !== drag.overlay && ownOf(overlay)?.isMovable() && ownOf(overlay)?.isDragTargetable() && intersects(bounds, drag));
        return over.length ? ownOf(over[over.length - 1].overlay) : undefined;
    }

    /** Dropped on a snap corner it locks there (its own default corner clears it); anywhere else it stays put. */
    private finishDrag(dropped = false): void {
        // Letting go of Alt, or of the window, leaves it where it is.
        const target = dropped ? this.dropTarget() : undefined, { resize } = this;
        const drag = this.endDrag();
        if (resize?.moved) this.save(resize.overlay, resize.overlay.savedPlace);
        const frame = this.frame;
        const movable = drag?.overlay.movable;
        if (!drag || !frame || !movable) return;
        const own = ownOf(drag.overlay);
        if (own && target?.onDrag(own)) return;
        const { size } = this.load(drag.overlay);
        const corner = own && !own.isSnappable() ? undefined : this.cornerAt(this.mouseX, this.mouseY);
        if (corner) {
            const isDefault = corner.position === correctedPosition(movable.position, frame.resized);
            own?.setPlace({ size, position: isDefault ? undefined : corner.position });
            own?.revalidate();
            this.save(drag.overlay, own?.savedPlace ?? (isDefault ? {} : { position: corner.position }));
        } else {
            const bounds = { x: drag.x, y: drag.y, w: drag.w, h: drag.h };
            const { originX, originY } = computeOrigins(bounds, frame.area);
            this.save(drag.overlay, { size, location: toOrigin(drag.x, drag.y, originX, originY, frame), originX, originY });
        }
    }

    private reset(overlay: MovableOverlay): void {
        const own = ownOf(overlay);
        if (own && !own.isResettable()) return;
        this.save(overlay, {});
        own?.revalidate();
    }

    private showCursor(edges: Edges | undefined): void {
        const style = this.client.inputManager.element?.style;
        if (!style) return;
        if (edges) {
            this.oldCursor ??= style.cursor;
            style.cursor = `${["n", "", "s"][edges.y + 1]}${["w", "", "e"][edges.x + 1]}-resize`;
        } else if (this.oldCursor !== undefined) {
            style.cursor = this.oldCursor;
            this.oldCursor = undefined;
        }
    }

    /** Another profile has other places. */
    reload(): void {
        // A drag goes on in the old one's places.
        this.endDrag();
        this.saved.clear();
        this.revision++;
    }

    private load(overlay: MovableOverlay): OverlayPlace {
        const own = ownOf(overlay);
        if (own) return own.savedPlace;
        const { name } = overlay.movable!;
        let saved = this.saved.get(name);
        if (!saved) this.saved.set(name, (saved = this.places.read(name)));
        return saved;
    }

    private save(overlay: MovableOverlay, place: OverlayPlace): void {
        const own = ownOf(overlay), name = own?.getName() ?? overlay.movable?.name;
        if (name === undefined) return;
        this.places.write(name, place);
        if (own) own.setPlace({ ...place });
        else this.saved.set(name, place);
        this.revision++;
    }
}

/** The edges of a resizable overlay that the mouse is at. */
function edgesAt({ overlay, bounds: r, scaleX, scaleY }: Placed, x: number, y: number): Edges | undefined {
    const own = ownOf(overlay);
    if (!own?.isMovable() || !own.isResizable()) return undefined;
    const nearX = RESIZE_TOLERANCE * scaleX, nearY = RESIZE_TOLERANCE * scaleY;
    const edges: Edges = {
        x: x < r.x + nearX ? -1 : x >= r.x + r.w - nearX ? 1 : 0,
        y: y < r.y + nearY ? -1 : y >= r.y + r.h - nearY ? 1 : 0,
    };
    return edges.x || edges.y ? edges : undefined;
}

const intersects = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The fixed layout's 765x503 gameframe on the canvas, found from its game view (static cache
 * geometry), and kept on the canvas. Overlays stay in it rather than in the pillarboxes.
 */
function fixedGameframe(viewport: any, scaleX: number, scaleY: number, canvas: { w: number; h: number }): Rect {
    const x0 = Math.max(0, viewport._absX - FIXED_VIEWPORT_AT.x * scaleX);
    const y0 = Math.max(0, viewport._absY - FIXED_VIEWPORT_AT.y * scaleY);
    const x1 = Math.min(canvas.w, x0 + FIXED_GAMEFRAME.w * scaleX);
    const y1 = Math.min(canvas.h, y0 + FIXED_GAMEFRAME.h * scaleY);
    return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

function rectOf(widget: any): Rect | undefined {
    if (!widget || !(widget._absWidth > 0) || !(widget._absHeight > 0)) return undefined;
    return { x: widget._absX, y: widget._absY, w: widget._absWidth, h: widget._absHeight };
}
