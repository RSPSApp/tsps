/**
 * The minimap's moving markers, drawn over the ground and icons in the live client's order: ground
 * items, NPCs, each boat with what stands on its deck, players, the hint arrow, the destination
 * flag, the helm's headings and the local player.
 *
 * Ported from Python_RS (web/widgets/gl/minimapWorlds.js and renderWidgetTree.js), Copyright (c)
 * 2026, MouldyToast. BSD 2-Clause; the licence text is in minimapRaster.ts.
 */
import { ClientState } from "../../game/ClientState";
import { hintArrow, hintArrowTileOffset, isHintArrowBlinkOn } from "../../game/HintArrow";
import { INTERACTION_WORLD_ROOT, TileInteractionMode, interactionModes } from "../../game/InteractionModes";
import { headingIndicator } from "../../game/sailing/HeadingIndicator";
import type { WorldEntity } from "../../game/worldview/WorldEntity";
import type { WorldView } from "../../game/worldview/WorldView";
import type { WorldEntityType } from "../../rs/config/worldentitytype/WorldEntityType";
import type { MarkerPoint, MinimapRenderer, MinimapTexture } from "./MinimapRenderer";

/** A hint further than this many minimap pixels away becomes an arrow at the rim. */
const HINT_EDGE = 65;
/** The furthest hint the client marks, in minimap pixels. */
const HINT_REACH = 300;
/** The heading just set stays on the minimap for 30 client cycles. */
const SENT_HEADING_MS = 600;

/** World position in 1/128 tiles. */
type Fine = { x: number; y: number };

export interface MinimapMarkerView {
    decks: ReadonlyMap<number, MinimapDeck>;
    /** The middle of the minimap, in 1/128 tiles. */
    fineX: number;
    fineY: number;
    /** Where the local player is; at the helm the boat is in the middle instead. */
    player: Fine;
    /** The floor the minimap shows. */
    level: number;
    now: number;
}

export interface MinimapMarkerTextures {
    getByNameToken(token: string): MinimapTexture | undefined;
    peekSpriteById?(id: number): MinimapTexture | undefined;
}

export interface MinimapDeck {
    entity: WorldEntity;
    type: WorldEntityType;
    /** The deck's own floor. */
    level: number;
    /** Where a point of the deck's scene is in the world. */
    project(fineX: number, fineY: number): Fine;
}

const f = Math.fround;

/**
 * Places a boat's deck scene in the world as the client's minimap does: single-precision sums from
 * the scene's base, then whole 1/128 tiles.
 */
export function minimapDeck(
    view: Pick<WorldView, "regionX" | "regionY" | "sizeXEntity" | "sizeZEntity">,
    entity: WorldEntity,
    type: WorldEntityType,
    level: number,
    rootX: number,
    rootY: number,
): MinimapDeck {
    const { x, z, orientation } = entity.position;
    const half = f(((orientation & 2047) * Math.PI) / 1024) / 2;
    const s = f(Math.sin(half));
    const c = f(Math.cos(half));
    const cos = f(f(c * c) - f(s * s));
    const sin = f(2 * f(s * c));
    const centreX = view.regionX * 1024 + view.sizeXEntity * 64 + type.baseXOffset;
    const centreY = view.regionY * 1024 + view.sizeZEntity * 64 + type.baseYOffset;
    const baseX = rootX * 128;
    const baseY = rootY * 128;
    return {
        entity, type, level,
        project(fineX, fineY) {
            const dx = Math.floor(fineX) - centreX;
            const dy = Math.floor(fineY) - centreY;
            return {
                x: baseX + Math.trunc(f(f(x - baseX + f(sin * dy)) + f(cos * dx))),
                y: baseY + Math.trunc(f(f(z - baseY - f(sin * dx)) + f(cos * dy))),
            };
        },
    };
}

/** The boats in the server's current list, in its order. A replaced boat's old deck is not in it. */
export function minimapDecks(client: any): Map<number, MinimapDeck> {
    const decks = new Map<number, MinimapDeck>();
    const worlds = client.worldViewManager;
    const players = client.playerEcs;
    const localIndex = players?.getIndexForServerId?.(client.controlledPlayerServerId);
    const aboard = localIndex === undefined ? -1 : (players.getWorldViewId?.(localIndex) ?? -1);
    for (const id of client.activeWorldEntityIds ?? []) {
        const view = worlds?.getWorldView(id);
        const entity = worlds?.getWorldEntity(id);
        if (!view || !entity?.hasPosition || view.configId < 0) continue;
        const type = client.worldEntityTypeLoader?.load(view.configId);
        if (!type) continue;
        const level = id === aboard ? players.getLevel(localIndex) | 0 : type.basePlane;
        decks.set(id, minimapDeck(view, entity, type, level, ClientState.baseX | 0, ClientState.baseY | 0));
    }
    return decks;
}

/** Where the boat the local player steers is, while the camera follows it (live's cam_target at the helm). */
export function steeredBoat(
    client: any, decks: ReadonlyMap<number, MinimapDeck>, aboard: number,
): { x: number; z: number } | undefined {
    const target = client.cameraTarget?.worldEntityIndex;
    return aboard >= 0 && target === aboard ? decks.get(aboard)?.entity.position : undefined;
}

/** The boat whose deck scene a tile is in, or -1. */
const deckAt = (client: any, tileX: number, tileY: number): number =>
    client.worldViewManager?.findWorldViewAt?.(tileX, tileY)?.id ?? -1;

function playerDeck(client: any, index: number): number {
    const id = client.playerEcs.getWorldViewId?.(index) ?? -1;
    return id >= 0 ? id : deckAt(client, client.playerEcs.getX(index) >> 7, client.playerEcs.getY(index) >> 7);
}

/** Which mapdots frame a player gets: friend, team, friends chat, clan, then anyone else. */
function playerDotFrames(client: any): (index: number) => number {
    const plain = (name: unknown): string =>
        typeof name === "string" ? name.replace(/<[^>]*>/g, "").trim().toLowerCase() : "";
    const names = (list: unknown, read: (entry: any) => unknown): Set<string> => {
        const set = new Set(Array.isArray(list) ? list.map((entry) => plain(read(entry))) : []);
        set.delete("");
        return set;
    };
    const context = client.cs2Vm?.context;
    const friends = names(context?.friendList, (entry) => entry?.name);
    const friendsChat = names(context?.clanMembers, (entry) => entry?.name);
    const clan = names(
        [...(context?.clanSettings?.memberNames ?? []), ...(context?.clanChannel?.userNames ?? [])],
        (entry) => entry,
    );
    const players = client.playerEcs;
    const team = (index: number | undefined): number =>
        index === undefined ? 0 : (players.getTeam?.(index) ?? 0) | 0;
    const localTeam = team(players?.getIndexForServerId?.(client.controlledPlayerServerId));
    return (index) => {
        const name = plain(players.getName?.(index));
        if (friends.has(name)) return 3;
        if (localTeam !== 0 && localTeam === team(index)) return 4;
        if (friendsChat.has(name)) return 5;
        return clan.has(name) ? 6 : 2;
    };
}

function hasMapDot(client: any, ecsId: number): boolean {
    const typeId = (client.npcEcs.getNpcTypeId?.(ecsId) ?? -1) | 0;
    let type = typeId >= 0 ? client.npcTypeLoader?.load?.(typeId) : undefined;
    if (type?.transforms) type = type.transform?.(client.varManager, client.npcTypeLoader);
    return !!type?.drawMapDot && !!type.isInteractable;
}

/** Where the hint arrow's target is in the world, or undefined while it is not in view. */
function hintTarget(client: any, view: MinimapMarkerView): Fine | undefined {
    const place = (deck: number, x: number, y: number): Fine | undefined =>
        deck < 0 ? { x, y } : view.decks.get(deck)?.project(x, y);
    switch (hintArrow.type) {
        case 1: {
            const npcs = client.npcEcs;
            const id = npcs?.getEcsIdForServer?.(hintArrow.npcId);
            if (id === undefined || id < 0) return undefined;
            return place(npcs.getWorldViewId?.(id) ?? -1, npcs.getWorldX(id), npcs.getWorldY(id));
        }
        case 2: {
            // The minimap marks the target on every floor; only the arrow in the world is
            // limited to the viewer's.
            const [subX, subY] = hintArrowTileOffset(hintArrow.position);
            return place(deckAt(client, hintArrow.x, hintArrow.y), (hintArrow.x << 7) + subX, (hintArrow.y << 7) + subY);
        }
        case 3: {
            if (hintArrow.playerId === client.controlledPlayerServerId) return view.player;
            const players = client.playerEcs;
            const index = players?.getIndexForServerId?.(hintArrow.playerId);
            if (index === undefined || index < 0) return undefined;
            return place(playerDeck(client, index), players.getX(index), players.getY(index));
        }
        case 4: {
            const entity = view.decks.get(hintArrow.worldEntityIndex)?.entity;
            return entity && { x: entity.position.x, y: entity.position.z };
        }
    }
    return undefined;
}

export function drawMinimapMarkers(
    minimap: MinimapRenderer,
    textures: MinimapMarkerTextures,
    client: any,
    view: MinimapMarkerView,
): void {
    const { level, decks } = view;
    const point = (at: Fine, reach?: number): MarkerPoint | undefined =>
        minimap.projectMarker(Math.floor(at.x) - view.fineX, Math.floor(at.y) - view.fineY, reach);
    const dot = (frame: number, at: Fine): void => {
        const place = point(at);
        const texture = place && textures.getByNameToken(`mapdots,${frame}`);
        if (texture) minimap.queueDot(texture, place);
    };
    // What stands on each deck waits until its boat is drawn: [mapdots frame, position].
    const onDeck = new Map<number, [number, Fine][]>();
    const deckDot = (id: number, frame: number, x: number, y: number, floor: number): void => {
        const deck = decks.get(id);
        if (!deck || deck.level !== floor) return;
        const dots = onDeck.get(id);
        if (dots) dots.push([frame, deck.project(x, y)]);
        else onDeck.set(id, [[frame, deck.project(x, y)]]);
    };

    // One dot per tile, however many items lie on it.
    const itemTiles = new Set<string>();
    for (const { tile } of client.groundItems?.getAllStacks?.() ?? []) {
        if (!tile) continue;
        const floor = (tile.level ?? 0) | 0;
        const key = `${tile.x},${tile.y},${floor}`;
        if (itemTiles.has(key)) continue;
        itemTiles.add(key);
        const deck = deckAt(client, tile.x, tile.y);
        // On a deck the client marks the tile's south-west corner, not its middle.
        if (deck >= 0) deckDot(deck, 0, tile.x << 7, tile.y << 7, floor);
        else if (floor === level) dot(0, { x: (tile.x << 7) + 64, y: (tile.y << 7) + 64 });
    }

    const npcs = client.npcEcs;
    for (const id of npcs?.getAllActiveIds?.() ?? []) {
        if (!npcs.isActive?.(id) || !hasMapDot(client, id)) continue;
        const floor = (npcs.getLevel?.(id) ?? level) | 0;
        const deck = npcs.getWorldViewId?.(id) ?? -1;
        const at = { x: npcs.getWorldX(id), y: npcs.getWorldY(id) };
        if (deck >= 0) deckDot(deck, 1, at.x, at.y, floor);
        else if (floor === level) dot(1, at);
    }

    const players = client.playerEcs;
    const frameOf = playerDotFrames(client);
    const ashore: [number, Fine][] = [];
    for (const serverId of players?.getAllServerIds?.() ?? []) {
        if (serverId === client.controlledPlayerServerId) continue;
        const index = players.getIndexForServerId?.(serverId);
        if (index === undefined || index < 0 || players.getIsHidden?.(index)) continue;
        const floor = (players.getLevel?.(index) ?? level) | 0;
        const at = { x: players.getX(index) | 0, y: players.getY(index) | 0 };
        const deck = playerDeck(client, index);
        if (deck >= 0) deckDot(deck, frameOf(index), at.x, at.y, floor);
        else if (floor === level) ashore.push([frameOf(index), at]);
    }

    for (const [id, { entity, type }] of decks) {
        const place = point({ x: entity.position.x, y: entity.position.z });
        const sprite = place && type.spriteId >= 0 ? textures.peekSpriteById?.(type.spriteId) : undefined;
        if (sprite) {
            // The next hull covers the dots of the one before.
            minimap.flushDots();
            minimap.drawShip(sprite, place!, entity.position.orientation);
        }
        for (const [frame, at] of onDeck.get(id) ?? []) dot(frame, at);
    }
    for (const [frame, at] of ashore) dot(frame, at);
    minimap.flushDots();

    if (hintArrow.type !== 0 && isHintArrowBlinkOn()) {
        const target = hintTarget(client, view);
        const place = target && point(target, HINT_REACH);
        if (place) {
            const edge = place.distanceSquared > HINT_EDGE * HINT_EDGE;
            const texture = textures.getByNameToken(edge ? "mapedge,0" : "mapmarker,1");
            if (texture && edge) minimap.drawEdgeArrow(texture, place);
            else if (texture) minimap.drawMarker(texture, place);
        }
    }

    drawDestination(minimap, textures, client, view, point);
    drawHelm(minimap, textures, client, view.now);

    const local = players?.getIndexForServerId?.(client.controlledPlayerServerId);
    if (local === undefined || !players.getIsHidden?.(local)) minimap.drawLocalPlayer(point(view.player, Infinity));
}

function drawDestination(
    minimap: MinimapRenderer,
    textures: MinimapMarkerTextures,
    client: any,
    view: MinimapMarkerView,
    point: (at: Fine) => MarkerPoint | undefined,
): void {
    const x = ClientState.destinationWorldX;
    const y = ClientState.destinationWorldY;
    if (x === 0 && y === 0) return;
    // Aboard, the player and a flag on the deck are both in the deck's own scene.
    const players = client.playerEcs;
    const index = players?.getIndexForServerId?.(client.controlledPlayerServerId);
    const onDeck = deckAt(client, x, y) >= 0;
    const standingX = onDeck && index !== undefined ? players.getX(index) : view.fineX;
    const standingY = onDeck && index !== undefined ? players.getY(index) : view.fineY;
    if (standingX >> 7 === x && standingY >> 7 === y) {
        ClientState.destinationX = 0;
        ClientState.destinationY = 0;
        ClientState.destinationWorldX = 0;
        ClientState.destinationWorldY = 0;
        return;
    }
    // A flag on the deck is in the deck's scene, far off the minimap, as in the client.
    const place = point({ x: (x << 7) + 64, y: (y << 7) + 64 });
    const texture = place && textures.getByNameToken("mapmarker,0");
    if (texture) minimap.drawMarker(texture, place);
}

/** At the helm: the heading under the pointer, and for a moment the one just set. */
function drawHelm(minimap: MinimapRenderer, textures: MinimapMarkerTextures, client: any, now: number): void {
    if (interactionModes.tileMode(INTERACTION_WORLD_ROOT) !== TileInteractionMode.Heading) return;
    const input = client.inputManager;
    const preview = input ? minimap.headingAt(input.mouseX, input.mouseY) : undefined;
    const previewTexture = preview === undefined ? undefined : textures.getByNameToken("mapmarker,2");
    if (previewTexture) minimap.drawHeading(previewTexture, preview!);
    const sent = headingIndicator.sentHeading(now, SENT_HEADING_MS);
    const sentTexture = sent === undefined ? undefined : textures.getByNameToken("mapmarker,3");
    if (sentTexture) minimap.drawHeading(sentTexture, sent!);
}
