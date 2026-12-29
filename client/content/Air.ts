// What flies, and who sits on it. The renderer, the camera, clicks and shots ask this file where they are. Plugins.ts fills the lists when the
// client starts. This file loads nothing else of the client, so all of those can use it.

/** Something in the air, in tiles: its feet up from the sea and up from the ground right under it, where it is, and the south-west tile of its deck's scene. */
export interface InAir {
    up: number;
    over: number;
    x: number;
    z: number;
    deckX: number;
    deckY: number;
}

/** A move in space of 16 numbers, as gl-matrix has them, in tiles; up is negative and the front of a deck is -z. */
export type Move = ArrayLike<number>;

/**
 * How somebody aboard sits at this moment, both seen from who stands in the middle of the deck. `body`: what the seat does to their body as
 * their pose draws it. `feet`: where that puts them, as if they stand up in the seat; it is for what is drawn at and shot from their feet.
 * `seatedOn` of Saddle.ts gives both.
 */
export interface Seated {
    body: Move;
    feet: Move;
}

/** A place in the world, in tiles: `up` is up from the sea. */
export interface Place {
    x: number;
    z: number;
    up: number;
}

/**
 * World entities (decks, as Sailing's boats are) that fly. Every other deck is at the height of the sea; what stands on these, what hits
 * them and what is clicked goes to where they are. Whoever is aboard flies over the land: they can't click trees and houses.
 */
export interface Flyers {
    /** Whether a world entity with this configuration number (as the server sends it) is one of these. */
    owns(configId: number): boolean;
    /** Once for each picture, when every world entity has moved: works out where these are. */
    update(host: any): void;
    /** Where the world entity with this number is, when it is one of these and in the air. */
    at(entityIndex: number): InAir | undefined;
    /** All of them. */
    all(): Iterable<InAir>;
    /**
     * How somebody aboard sits at this moment, with every movement of what carries them. It is asked for each picture, so they and what is
     * drawn on them (names, hits, the glow of a spell, an arrow on the string) and what they shoot go along. Without it they stand in the
     * middle. `host` is the renderer.
     */
    rider?(host: any, player: number): Seated | undefined;
    /** Sailing's white arrow is drawn half of this many tiles from the middle. Without it there is no arrow. */
    arrow?: number;
}

/** A pose of somebody who sits, that the server gives with setSeatedPose: their legs stay in it, also when they shoot or cast. */
export interface Seat {
    /** Whether the animation is such a pose. */
    is(sequence: number): boolean;
    /** Whether an action moves the whole body, such as climbing on. */
    whole?(action: number): boolean;
}

/**
 * Changes a shot before it is drawn. `manager` is the ProjectileManager. A shot comes in some time before it leaves, and by then whoever
 * shoots has moved: with `start` in it, a function, it leaves from the place that this gives at that moment. `straight` in that place: it
 * goes the shortest way from there, without a curve. Shots at somebody aboard end where they sit, without this.
 */
export type ShotStart = () => (Place & { straight?: boolean }) | undefined;
export type ShotChange = (manager: any, shot: any) => any;
/** Runs `follow`, the camera for the player with this number, with a change around it. `view`: the deck they are on, or -1. */
export type CameraWrap = (host: any, player: number | undefined, view: number, follow: () => void) => void;

export const flyers: Flyers[] = [], seats: Seat[] = [], shots: ShotChange[] = [], cameras: CameraWrap[] = [];

const reported = new Set<string>();
/** When this fails, the client goes on as if it wasn't there. Said once for each mistake. */
export function attempt<T>(run: () => T): T | undefined {
    try {
        return run();
    } catch (error: any) {
        const key = String(error?.message);
        if (!reported.has(key)) {
            reported.add(key);
            console.error("[content]", error);
        }
        return undefined;
    }
}

const ownerOf = (configId: number) => flyers.find((row) => attempt(() => row.owns(configId)));
export const isFlyer = (configId: number) => ownerOf(configId) !== undefined;

/** The one that flies and is this world entity, with its row. */
export function flyerOf(entityIndex: number | undefined): { row: Flyers; at: InAir } | undefined {
    if (entityIndex === undefined || entityIndex < 0) return undefined;
    for (const row of flyers) {
        const at = attempt(() => row.at(entityIndex));
        if (at) return { row, at };
    }
    return undefined;
}

/** The one whose deck scene has this tile. */
export function flyerAt(tileX: number, tileY: number): InAir | undefined {
    for (const row of flyers) for (const at of attempt(() => row.all()) ?? []) {
        if (tileX >= at.deckX && tileX < at.deckX + 104 && tileY >= at.deckY && tileY < at.deckY + 104) return at;
    }
    return undefined;
}

const STILL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** Who is aboard what flies: where that is, how they sit, and how far up that is. Nothing for everybody else. */
export function riderOf(client: any, player: number | undefined, host: any = client.renderer): ({ at: InAir; up: number } & Seated) | undefined {
    if (player === undefined || player < 0 || !flyers.length) return undefined;
    const flyer = flyerOf(client.playerEcs.getWorldViewId(player));
    if (!flyer) return undefined;
    const seated = attempt(() => flyer.row.rider?.(host, player)) ?? { body: STILL, feet: STILL };
    return { at: flyer.at, ...seated, up: -seated.feet[13] };
}

/** Where in the world a player aboard is now: their feet, if they stood up in their seat, or so many tiles up their body. */
export function placeOf(host: any, player: number | undefined, height = 0): Place | undefined {
    const ride = riderOf(host.osrsClient, player, host);
    if (!ride) return undefined;
    const players = host.osrsClient.playerEcs, { feet } = ride;
    const move = host.worldEntityAnimator?.getMovement(players.getWorldViewId(player));
    if (!move) return undefined;
    const x = players.getX(player) / 128 + feet[12] - feet[4] * height, z = players.getY(player) / 128 + feet[14] - feet[6] * height;
    return { x: move[0] * x + move[8] * z + move[12], z: move[2] * x + move[10] * z + move[14], up: ride.at.up + ride.up + feet[5] * height };
}

/** Where in the world a place on an NPC is now: `at` is seen from its feet, in tiles, as in its model (up is negative, ahead is negative z). */
export function pointOf(host: any, npc: number, at: ArrayLike<number>): Place | undefined {
    const npcs = host.osrsClient.npcEcs, way = npcs.getRotation(npc) * Math.PI / 1024, map = npcs.getMapId(npc), deck = npcs.getWorldViewId(npc);
    const feetX = (map >> 8) * 64 + npcs.getX(npc) / 128, feetZ = (map & 255) * 64 + npcs.getY(npc) / 128;
    const x = feetX + at[0] * Math.cos(way) + at[2] * Math.sin(way), z = feetZ + at[2] * Math.cos(way) - at[0] * Math.sin(way);
    if (deck < 0) return { x, z, up: -host.sampleHeightAtExactPlane(feetX, feetZ, npcs.getLevel(npc)) - at[1] };
    const move = host.worldEntityAnimator?.getMovement(deck), flyer = flyerOf(deck);
    return move && flyer ? { x: move[0] * x + move[8] * z + move[12], z: move[2] * x + move[10] * z + move[14], up: flyer.at.up - at[1] } : undefined;
}

/** `riderOf` for the player of this client. */
export const ownRide = (client: any) => riderOf(client, client.playerEcs.getIndexForServerId(client.controlledPlayerServerId));

/** The camera with every change around it; one that fails, or forgets to go on, is left out. */
export function follow(host: any, player: number | undefined, view: number, main: () => void): void {
    cameras.reduceRight<() => void>((inner, wrap) => () => {
        let went = false;
        const next = () => {
            if (went) return;
            went = true;
            inner();
        };
        attempt(() => wrap(host, player, view, next));
        next();
    }, main)();
}

/** The numbers of the NPCs on a deck. */
export function aboard(client: any, view: number): number[] {
    const npcs = client.npcEcs, found: number[] = [];
    npcs.forEachActive((npc: number) => { if (npcs.getWorldViewId(npc) === view) found.push(npc); });
    return found;
}
