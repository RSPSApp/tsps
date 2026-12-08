import type { WidgetOverlay, WidgetOverlayDrawContext } from "../../game/plugins/ClientPluginManager";
import { VARC_ACTIVE_TAB } from "../../common/vars";
import { send } from "../../network/serverConnection/connection/send";
import { subscribePluginMessages } from "../../network/serverConnection/domain/pluginMessages";
import { showClickCross, type ClickCrossColour } from "../ClickCross";
import { mousePath, pathPosition, type PathPoint } from "./MousePath";

/**
 * The server pointer: a mouse cursor the server moves, for a character the server is playing
 * (a plugin that clicks for the player shows where). The server names what it clicks on the
 * "pointer" plugin channel; the cursor travels there along a recorded human mouse path
 * (MousePath) and the usual click cross plays where it lands. The clicks themselves are the
 * server's, and the player's real mouse is untouched. One thing it does for real: to click an
 * inventory slot while another side tab is open, it goes to the Inventory tab and opens it first.
 *
 *   { op: "move", target, colour?: "red" | "yellow", within?: ms, idle?: boolean, id?: number }   a click
 *   { op: "hover", target }   go and wait over something (what will be clicked next), no click
 *   { op: "hide" }
 *
 * A tile that is not in the game view is clicked where a player would: on the minimap.
 * `idle` lets the cursor shift a little now and then while nothing is clicked, as a waiting hand does.
 * A move with an `id` is answered with { op: "arrived", id } when the cursor gets there (or cannot
 * go), so the server can make the click then: the move keeps the recorded hand's own speed.
 *
 *   target: { kind: "tile", x, y, plane, up? }   a point in the world, tiles; `up` tiles above the ground
 *           { kind: "npc", index, up? }          an NPC, where it is drawn now
 *           { kind: "widget", uid, child? }      an interface component, or its dynamic child (an item slot)
 */
export const POINTER_CHANNEL = "pointer";

export type PointerTarget =
    | { kind: "tile"; x: number; y: number; plane: number; up?: number }
    | { kind: "npc"; index: number; up?: number }
    | { kind: "widget"; uid: number; child?: number };
/** `opened`: the Inventory tab was opened for it; it starts at `at`, once the tab is drawn. */
type Move = { target: PointerTarget; colour?: ClickCrossColour; within?: number; id?: number; opened?: boolean; at?: number };
type Point = { x: number; y: number };
type Scale = { x: number; y: number };

/** What the pointer reads from the client: the scene, the NPCs, the interfaces and the real mouse. */
export type PointerHost = {
    client?: any;
    widgets?: any;
};

/** Moves still to make; older ones are dropped, so the cursor never runs behind the clicks. */
const MAX_WAITING = 2;
/**
 * After a click a hand often lets the mouse wander off a little: this often, after a short
 * pause, the cursor moves somewhere near by (no click).
 */
const DRIFT_CHANCE = 0.4;
const DRIFT_PAUSE_MS: readonly [number, number] = [180, 700];
const DRIFT_DISTANCE: readonly [number, number] = [18, 110];
/** While waiting (`idle`): a small shift every so often. */
const IDLE_EVERY_MS: readonly [number, number] = [5000, 15000];
const IDLE_DISTANCE: readonly [number, number] = [8, 70];
const INVENTORY_GROUP = 149;
const INVENTORY_TAB = 3;
/** From the click on the Inventory tab to setting off for the slot. */
const TAB_PAUSE_MS = 120;
/** A point this close to the game view's edge is not clicked in the world. */
const VIEW_MARGIN = 6;
/** The arrow, tip first, in interface pixels. */
const ARROW: ReadonlyArray<readonly [number, number]> = [[0, 0], [0, 15], [4, 11], [7, 17], [9, 16], [6, 10], [11, 10]];
const WHITE: [number, number, number, number] = [1, 1, 1, 1];
const BLACK: [number, number, number, number] = [0, 0, 0, 1];
const ONE: Scale = { x: 1, y: 1 };

let host: PointerHost = {};
let scales: { input: Scale; ui: Scale } = { input: ONE, ui: ONE };
/** Where the cursor is, in input coordinates (the mouse's); nothing while hidden. */
let position: Point | undefined;
let active: { from: Point; points: PathPoint[]; start: number; colour?: ClickCrossColour; id?: number; opensInventory?: boolean } | undefined;
let announce: (data: Record<string, unknown>) => void = (data) => send({ type: "plugin_message", payload: { channel: POINTER_CHANNEL, data } } as any);
const arrived = (id: number | undefined): void => { if (id !== undefined) announce({ op: "arrived", id }); };
/** A wander to make at `at`, unless another click comes first. */
let drift: { at: number; to: Point } | undefined;
/** Whether the cursor shifts about while it waits, and when it next does. */
let idle = false;
let idleAt = Infinity;
const waiting: Move[] = [];
let random: () => number = Math.random;

const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

export function setPointerHost(next: PointerHost): void {
    host = next;
}

/** Tests: a fixed source of randomness, where "arrived" goes, and a clean slate. */
export function resetServerPointer(source: () => number = Math.random, sink?: (data: Record<string, unknown>) => void): void {
    if (sink) announce = sink;
    position = undefined;
    active = undefined;
    drift = undefined;
    idle = false;
    idleAt = Infinity;
    waiting.length = 0;
    random = source;
    scales = { input: ONE, ui: ONE };
}

/** A point of the scene (device pixels) as an input coordinate. */
function fromDevice(point: readonly [number, number] | undefined): Point | undefined {
    return point ? { x: point[0] / scales.input.x, y: point[1] / scales.input.y } : undefined;
}

/** A scene point (device pixels) when it is inside the game view; nothing when it is outside. */
function visible(point: readonly [number, number] | undefined): readonly [number, number] | undefined {
    if (!point) return undefined;
    const camera = host.client?.camera;
    const width = Number(camera?.viewportWidth), height = Number(camera?.viewportHeight);
    // No camera to ask (tests, a renderer without one): the projection's own answer stands.
    if (!(width > 0) || !(height > 0)) return point;
    const x = point[0] - (Number(camera.viewportXOffset) || 0), y = point[1] - (Number(camera.viewportYOffset) || 0);
    return x >= VIEW_MARGIN && y >= VIEW_MARGIN && x < width - VIEW_MARGIN && y < height - VIEW_MARGIN ? point : undefined;
}

/** An interface component's box on the UI canvas (device pixels). */
function widgetBox(widget: any, parent: any): { x: number; y: number; w: number; h: number } | undefined {
    if (widget._absWidth > 0 && widget._absHeight > 0) return { x: widget._absX, y: widget._absY, w: widget._absWidth, h: widget._absHeight };
    // A slot not drawn yet (it was empty, or emptied by the click before its tab was opened): its place in its parent.
    if (widget === parent || !(parent._absWidth > 0)) return undefined;
    host.widgets?.ensureLayout?.(widget);
    const sx = Number(parent._absScaleX) || 1, sy = Number(parent._absScaleY) || 1;
    return { x: parent._absX + widget.x * sx, y: parent._absY + widget.y * sy, w: widget.width * sx, h: widget.height * sy };
}

/** The Inventory tab's button in the layout in use. */
function inventoryButton(): any {
    const manager = host.widgets;
    for (let child = 0; child < 200; child++) {
        const uid = (manager.rootInterface << 16) | child;
        const widget = manager.getWidgetByUid?.(uid);
        if (widget?.actions?.[0] === "Inventory" && widget._absWidth > 0 && !manager.isEffectivelyHidden?.(uid)) return widget;
    }
    return undefined;
}

/** Whether a target is an inventory slot out of sight behind another side tab. */
function behindTab(target: PointerTarget): boolean {
    return target.kind === "widget" && target.uid >>> 16 === INVENTORY_GROUP && host.widgets?.isEffectivelyHidden?.(target.uid) === true
        && typeof host.client?.switchToTab === "function" && host.client.varManager?.getVarcInt?.(VARC_ACTIVE_TAB) !== INVENTORY_TAB;
}

/** Where a target is on screen now, in input coordinates; nothing when it is not on screen. */
export function resolvePointerTarget(target: PointerTarget, worldOnly = false): Point | undefined {
    const client = host.client;
    if (target.kind === "widget") {
        const manager = host.widgets;
        const parent = manager?.getWidgetByUid?.(target.uid);
        const child = target.child !== undefined && target.child >= 0 ? parent?.children?.[target.child] : undefined;
        const widget = child ?? parent;
        if (!widget || manager?.isEffectivelyHidden?.(parent.uid)) return undefined;
        const box = widgetBox(widget, parent);
        if (!box || !(box.w > 0) || !(box.h > 0)) return undefined;
        // Somewhere in the middle of it, not the same pixel every time.
        return fromDevice([box.x + box.w * (0.3 + random() * 0.4), box.y + box.h * (0.3 + random() * 0.4)]);
    }
    const scene = client?.sceneGeometry;
    if (!scene) return undefined;
    if (target.kind === "tile") {
        const height = scene.tileHeight(target.x, target.y, target.plane) - (target.up ?? 0);
        const inView = visible(scene.worldToScreen(target.x, height, target.y));
        if (inView || worldOnly) return fromDevice(inView);
        // Out of the game view: where a player clicks to walk there, on the minimap.
        // Farther than the minimap shows, it is the minimap's edge on the way there.
        const minimap = client?.minimapGeometry;
        const marker = minimap?.worldToMinimap?.(target.x, target.y) ? undefined : minimap?.projectMarker?.(target.x, target.y);
        return fromDevice(minimap?.worldToMinimap?.(target.x, target.y) ?? (marker ? [marker.x, marker.y] : undefined));
    }
    const npcs = client?.npcEcs;
    const id = npcs?.getEcsIdForServer?.(target.index);
    if (id === undefined || id < 0) return undefined;
    const map = npcs.getMapId(id) | 0;
    const x = ((map >> 8) & 0xff) * 64 + (npcs.getX(id) | 0) / 128;
    const y = (map & 0xff) * 64 + (npcs.getY(id) | 0) / 128;
    const height = scene.tileHeight(x, y, npcs.getLevel(id) | 0) - (target.up ?? 0.5);
    return fromDevice(visible(scene.worldToScreen(x, height, y)));
}

/** Where a cursor that was not showing starts from: the player's own mouse, else mid-screen. */
function startPoint(): Point {
    const input = host.client?.inputManager;
    const x = Number(input?.mouseX), y = Number(input?.mouseY);
    if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0) return { x, y };
    const canvas = host.client?.renderer?.canvas ?? host.client?.canvas;
    return { x: (Number(canvas?.width) || 765) / 2 / scales.input.x, y: (Number(canvas?.height) || 503) / 2 / scales.input.y };
}

function begin(move: Move, time: number): void {
    if (!move.opened && move.colour && behindTab(move.target)) {
        waiting.unshift({ ...move, opened: true });
        const button = inventoryButton();
        const to = button && resolvePointerTarget({ kind: "widget", uid: button.uid });
        // A layout without the button: the tab just opens.
        if (!to) return openInventory(time);
        const from = position ?? startPoint();
        position = from;
        active = { from, points: mousePath(from, to, { within: move.within, random }), start: time, opensInventory: true };
        return;
    }
    // Something to wait over is only worth the trip when it is in view.
    const to = resolvePointerTarget(move.target, move.colour === undefined);
    // Not on screen (behind the camera, an interface that is not open): the cursor stays put.
    if (!to) return arrived(move.id);
    const from = position ?? startPoint();
    position = from;
    active = { from, points: mousePath(from, to, { within: move.within, random }), start: time, colour: move.colour, id: move.id };
}

function openInventory(time: number): void {
    host.client?.switchToTab?.(INVENTORY_TAB, true);
    if (waiting[0]?.opened) waiting[0].at = time + TAB_PAUSE_MS;
}

const between = ([low, high]: readonly [number, number]): number => low + random() * (high - low);

function planDrift(from: Point, time: number): { at: number; to: Point } | undefined {
    if (random() >= DRIFT_CHANCE) return undefined;
    const angle = random() * Math.PI * 2, distance = between(DRIFT_DISTANCE);
    return { at: time + between(DRIFT_PAUSE_MS), to: { x: Math.max(0, from.x + Math.cos(angle) * distance), y: Math.max(0, from.y + Math.sin(angle) * distance) } };
}

/** Moves the cursor on to `time`; returns where it is, or nothing while hidden. */
export function advanceServerPointer(time: number = now()): Point | undefined {
    for (;;) {
        if (active) {
            const at = pathPosition(active.points, active.from, time - active.start);
            position = { x: at.x, y: at.y };
            if (!at.done) return position;
            arrived(active.id);
            if (active.opensInventory) openInventory(time);
            if (active.colour) {
                showClickCross(Math.round(at.x), Math.round(at.y), active.colour, time);
                drift = waiting.length === 0 ? planDrift(position, time) : undefined;
            }
            active = undefined;
        }
        if (waiting[0]?.at !== undefined && time < waiting[0].at) return position;
        const next = waiting.shift();
        if (next) {
            drift = undefined;
            idleAt = idle ? time + between(IDLE_EVERY_MS) : Infinity;
            begin(next, time);
            continue;
        }
        if (!position) return position;
        if (drift && time >= drift.at) {
            active = { from: position, points: mousePath(position, drift.to, { random }), start: drift.at };
            drift = undefined;
            continue;
        }
        if (drift || time < idleAt) return position;
        // Waiting: a small shift, then the next one some seconds on.
        const angle = random() * Math.PI * 2, distance = between(IDLE_DISTANCE);
        const to = { x: Math.max(0, position.x + Math.cos(angle) * distance), y: Math.max(0, position.y + Math.sin(angle) * distance) };
        active = { from: position, points: mousePath(position, to, { random }), start: time };
        idleAt = time + between(IDLE_EVERY_MS);
    }
}

/** A message on the pointer channel. */
export function handlePointerMessage(data: any, time: number = now()): void {
    if (data?.op === "hide") {
        position = undefined;
        active = undefined;
        drift = undefined;
        idle = false;
        idleAt = Infinity;
        waiting.length = 0;
        return;
    }
    if ((data?.op !== "move" && data?.op !== "hover") || !data.target || typeof data.target.kind !== "string") return;
    const within = Number(data.within);
    if (data.op === "move") {
        idle = data.idle === true;
        waiting.push({
            target: data.target, colour: data.colour === "yellow" ? "yellow" : "red", within: within > 0 ? within : undefined,
            id: Number.isSafeInteger(data.id) ? data.id : undefined,
        });
    } else {
        waiting.push({ target: data.target });
    }
    // A move dropped for being behind still lets its click go.
    while (waiting.length > MAX_WAITING) arrived(waiting.shift()!.id);
    advanceServerPointer(time);
}

subscribePluginMessages(({ channel, data }) => {
    if (channel === POINTER_CHANNEL) handlePointerMessage(data);
});

/** The arrow's outline on the UI canvas, in device pixels. */
export function pointerShape(at: Point, input: Scale, ui: Scale): Array<[number, number]> {
    const x = Math.round(at.x * input.x), y = Math.round(at.y * input.y);
    return ARROW.map(([dx, dy]) => [x + dx * ui.x, y + dy * ui.y]);
}

function bounds(at: Point): { x: number; y: number; w: number; h: number } {
    const shape = pointerShape(at, scales.input, scales.ui);
    return { x: shape[0][0] - 2, y: shape[0][1] - 2, w: 11 * scales.ui.x + 4, h: 17 * scales.ui.y + 4 };
}

/** Drawn with the click cross: over the interfaces, under the menu. */
export const serverPointerOverlay: WidgetOverlay = {
    drawBeforeMenu: true,
    signature: () => {
        const at = advanceServerPointer();
        return at ? `${Math.round(at.x)}:${Math.round(at.y)}` : "";
    },
    coverage: () => (position ? [bounds(position)] : []),
    draw(context: WidgetOverlayDrawContext) {
        scales = { input: context.inputScale?.() ?? ONE, ui: context.overlayTextScale?.() ?? ONE };
        const at = advanceServerPointer();
        if (!at) return [];
        const shape = pointerShape(at, scales.input, scales.ui);
        const renderer = context.renderer as any;
        renderer.drawPolygon?.(shape, WHITE);
        renderer.drawPolyline?.(shape, Math.max(1, Math.round(scales.ui.x)), BLACK, true);
        return [bounds(at)];
    },
};
