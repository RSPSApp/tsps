// What the files in this folder use of the rest of the client, in one place.

import { sampleActorHeightForWorldTile, sampleActorStandingHeightForWorldTile } from "../game/scene/BridgeHeightSampler";
import { getTileRenderFlagAt } from "../game/scene/TileRenderFlags";
import { projectDeckToWorld } from "../render/render/worldEntityMotion";

// ---- What draws and listens ----
export type { CameraInputContext, ClientPlugin, OverlayMenuEntry, WidgetOverlay, WidgetOverlayDrawContext } from "../game/plugins/ClientPluginManager";
export type { WidgetActionEvent } from "../game/widgets/widgetActionPayload";
export type { SimpleMenuEntry } from "../ui/menu/MenuEngine";
export type { MenuTransformContext } from "../ui/menu/menuTransforms";
export type { WidgetManager } from "../widgets/WidgetManager";
export type { WidgetNode } from "../widgets/WidgetNode";
export { MenuTargetType } from "../rs/MenuEntry";
export { ClientState } from "../game/ClientState";
/** Says something to the server, such as "::familiar details". */
export { sendChat } from "../network/serverConnection/outgoing/inventoryChat";

// ---- Windows ----
export { collectInputWidgetsAtPoint } from "../game/widgets/interaction/widgetClickProbe";

/** The running client, or nothing while it starts. */
export const client = (): any => (globalThis as any).__osrsClient;
/** The cross of a click, where the mouse is: yellow for a walk, red for something that is done to somebody or something. */
export const showCross = (colour: "red" | "yellow"): void => {
    const view = client()?.renderer;
    view?.spawnClickCross?.(undefined, view.toGLClickXY(), colour);
};

// ---- The land. Heights are in tiles, up from the sea; `host` is the renderer ----

const UNDER_ROOF = 4;
/** A roof is about this much higher than the floor it stands on. */
const ROOF = 2;

export const groundAt = (host: any, x: number, z: number): number => -sampleActorHeightForWorldTile(host.mapManager, x, z, 0).height;
/** The same where somebody stands on it: a bridge counts. */
export const standingAt = (host: any, x: number, z: number): number => -sampleActorStandingHeightForWorldTile(host.mapManager, x, z, 0, 0).height;

/** The top of what is on a tile: the ground, or the roof of the house. */
export function roofAt(host: any, x: number, z: number): number {
    let top = groundAt(host, x, z);
    for (let plane = 0; plane < 3; plane++) {
        if ((getTileRenderFlagAt(host.mapManager, plane, Math.floor(x), Math.floor(z)) & UNDER_ROOF) === 0) continue;
        top = Math.max(top, ROOF - host.sampleHeightAtExactPlane(x, z, plane + 1));
    }
    return top;
}

// ---- Decks: the world entities of Sailing, and what flies ----

/** Where a deck brings something that stands on it, in 1/128 tile: `view` is the deck's number, or below 0 ashore. */
export const onDeck = (host: any, view: number, x: number, y: number): { x: number; y: number } | undefined => (view < 0 ? { x, y } : projectDeckToWorld(host, view, x, y) ?? undefined);

/** Every world entity that is one of the flyers (`owns`): its number, where it is in tiles, and the south-west tile of its deck's scene. */
export function* decksOf(host: any, owns: (configId: number) => boolean): Generator<{ entity: number; x: number; z: number; deckX: number; deckY: number }> {
    for (const [entity, overlay] of host.worldEntityOverlays) {
        const found = owns(overlay.configId) ? host.osrsClient.worldViewManager.getWorldEntity(entity) : undefined;
        if (found?.hasPosition) yield { entity, x: found.position.x / 128, z: found.position.z / 128, deckX: (overlay.regionX - 6) * 8, deckY: (overlay.regionY - 6) * 8 };
    }
}
/** The configuration number of a world entity, or 0. */
export const configOf = (host: any, entity: number): number => host.worldEntityOverlays.get(entity)?.configId ?? 0;

// ---- The screen ----

/** A place in the world, in tiles, on a floor. */
export type Spot = { x: number; y: number; level: number };
export type Screen = { x: number; y: number };

/** Where a place in the world is on the canvas, in its own pixels. Nothing: behind the camera. */
export function onScreen(game: any, { x, y, level }: Spot, height?: number): Screen | undefined {
    const { renderer } = game, m = game.camera.viewProjMatrix, up = height ?? renderer.sampleHeightAtExactPlane(x, y, level), { width, height: high } = renderer.canvas;
    const w = m[3] * x + m[7] * up + m[11] * y + m[15];
    if (!(w > 0.01)) return undefined;
    return { x: ((m[0] * x + m[4] * up + m[8] * y + m[12]) / w + 1) / 2 * width, y: (1 - (m[1] * x + m[5] * up + m[9] * y + m[13]) / w) / 2 * high };
}

/** Where the player of this client is, also on a deck. */
export function playerSpot(game: any): Spot | undefined {
    const players = game.playerEcs, index = players.getIndexForServerId(game.controlledPlayerServerId);
    if (index === undefined) return undefined;
    const view = players.getWorldViewId(index), x = players.getX(index), y = players.getY(index), at = onDeck(game.renderer, view, x, y) ?? { x, y };
    return { x: at.x / 128, y: at.y / 128, level: view >= 0 ? 0 : players.getLevel(index) | 0 };
}
/** Where the NPC with this number of the server is, in its middle, and how many tiles wide it is. */
export function npcSpot(game: any, serverId: number): (Spot & { size: number }) | undefined {
    const npcs = game.npcEcs, npc = npcs.getEcsIdForServer(serverId);
    if (npc === undefined) return undefined;
    // Its own position counts from the corner of its map square.
    const square = npcs.getMapId(npc), size = Math.max(1, game.npcTypeLoader?.load(npcs.getNpcTypeId(npc) | 0)?.size ?? 1), x = (square >> 8) * 8192 + npcs.getX(npc), y = (square & 255) * 8192 + npcs.getY(npc);
    const at = onDeck(game.renderer, npcs.getWorldViewId(npc), x, y) ?? { x, y };
    return { x: at.x / 128, y: at.y / 128, level: npcs.getLevel(npc) | 0, size };
}
/** What `lookAt` looks at now, and the ground under it as the camera has it: the camera glides over slopes and walls of rock instead of jumping. */
let looked: { target: object; x: number; y: number; ground: number; when: number } | undefined;
/** How fast that ground follows the real one, per second, and the tiles from which it is another place and not a slope. */
const SETTLES = 5, ELSEWHERE = 12;

/** The camera looks here instead of at the player, or at the player again. Views.ts loads the world there. Call it every frame to move it. */
export const lookAt = (game: any, spot: Spot | undefined): void => {
    game.cameraTarget = spot && { x: spot.x - 0.5, y: spot.y - 0.5, level: spot.level };
    looked = spot && { ground: NaN, when: 0, ...looked, target: game.cameraTarget, x: spot.x, y: spot.y };
};

/**
 * The camera, exactly where `lookAt` looks. The client lets it trail behind and jumps after it from four tiles on: at more than a run that is a
 * jump every few frames.
 */
export function followLooked(host: any, main: () => void): void {
    const game = host.osrsClient;
    if (!looked || looked.target !== game.cameraTarget) return main();
    const x = looked.x * 128, z = looked.y * 128, now = performance.now();
    const far = Math.hypot(x - host.followCamFocalXSub, z - host.followCamFocalZSub) > ELSEWHERE * 128;
    host.followCamFocalXSub = x;
    host.followCamFocalZSub = z;
    const sample = sampleActorStandingHeightForWorldTile(host.mapManager, looked.x, looked.y, game.cameraTarget.level, 0);
    if (!sample.valid) return main();
    const { ground, when } = looked, part = 1 - Math.exp(-SETTLES * Math.min(0.1, (now - when) / 1000));
    looked.ground = far || Number.isNaN(ground) ? sample.height : ground + (sample.height - ground) * part;
    looked.when = now;
    const before = game.camFollowHeight;
    game.camFollowHeight = before + Math.round((sample.height - looked.ground) * 128);
    try {
        main();
    } finally {
        game.camFollowHeight = before;
    }
}
