// The places where a client plugin can take part in how the game is drawn and played, without changing the client. A plugin asks for what it needs
// with `addContentHooks` and gives it back with the function that it gets, in its `shutDown`. The renderers, the camera, clicks and shots ask this file.
// It loads nothing else of the client, so all of those can use it. (docs/custom-content.md, "Client hooks")

/** A player or an NPC, by its number in `playerEcs` or `npcEcs`. */
export interface ActorRef {
    kind: "player" | "npc";
    index: number;
}

/** A deck above the ground, in tiles: how far up from the sea and from the ground right under it, where it is, and the south-west tile of its scene. */
export interface RaisedDeck {
    up: number;
    over: number;
    x: number;
    z: number;
    deckX: number;
    deckY: number;
}

/** A move in space of 16 numbers, as gl-matrix has them, in tiles; up is negative and the front of a deck is -z. */
export type Move = ArrayLike<number>;

/** The points of an actor that something can be fixed to. */
export type ActorPoint = "body" | "feet";

/**
 * How an actor aboard a deck is drawn, seen from who stands at their place on it. `body`: the move of their model. `feet`: where that puts them, as if they
 * stand there; it is for what is drawn at and shot from their feet.
 */
export type ActorTransform = Record<ActorPoint, Move>;

/** A place in the world, in tiles: `up` is up from the sea. */
export interface Place {
    x: number;
    z: number;
    up: number;
}

/**
 * World entities (decks, as Sailing's boats are) that aren't at the height of the sea. What stands on them, what hits them and what is clicked goes to where
 * they are, and the NPCs on them are drawn. Such a deck turns round the middle of a tile.
 */
export interface RaisedDecks {
    /** Whether a world entity with this configuration number (as the server sends it) is one of these. */
    owns(configId: number): boolean;
    /** Once for each picture, when every world entity has moved: works out where these are. */
    update(host: any): void;
    /** Where the world entity with this number is, when it is one of these. */
    at(entityIndex: number): RaisedDeck | undefined;
    all(): Iterable<RaisedDeck>;
    /** The size in tiles of the white arrow for the way it goes, that is then always around it for who is aboard. */
    arrow?: number;
    /** Clicks of who is aboard go past objects, to the ground under them. */
    clicksPastObjects?: boolean;
}

/** Animations of somebody who sits: what they do or hold moves their arms, and their legs stay as they are. */
export interface SeatedPoses {
    /** Whether this is the pose (the idle animation) of somebody who sits. */
    is(sequence: number): boolean;
    /** Whether an action moves the whole body, such as getting up. */
    whole?(action: number): boolean;
}

/**
 * Changes a shot before it is drawn. `manager` is the ProjectileManager, and `shot.source.actor` who fires it, when the server names them. A shot comes in some
 * time before it leaves, and by then whoever shoots has moved: with `start` in it, a function, it leaves from the place that this gives at that moment.
 * `straight` in that place: it goes the shortest way from there, without a curve. Shots by and at somebody aboard leave and end where they are without this.
 */
export type ShotStart = () => (Place & { straight?: boolean }) | undefined;
export type ShotChange = (manager: any, shot: any) => any;

/**
 * What the camera follows instead of the player, in 1/128 tile. `up`: how many tiles higher than usual above the ground there. `exact`: it doesn't trail behind.
 * `away`: the player isn't there, so roofs, sounds and the weather are those of this place too.
 */
export interface CameraTarget {
    x: number;
    y: number;
    level: number;
    up?: number;
    exact?: boolean;
    away?: boolean;
}
/** Asked for each picture, with the player that the camera follows and the deck they are on, or -1. Nothing: the camera follows them as always. */
export type CameraFollow = (host: any, player: number | undefined, view: number) => CameraTarget | undefined;

/** A dot on the minimap, in tiles. One that lies outside it is drawn at its edge, so it says which way to look. Colours go from 0 to 1. */
export type MapMark = { x: number; y: number; colour: [number, number, number, number] };
/** What somebody sees who looks at another part of the world. On the server, `core.RemoteView` sends the NPCs and players there. */
export interface RemoteView {
    /** The tile that the world is loaded around, instead of around the player. */
    at?: { x: number; y: number };
    /** From high up: more of the world is drawn than on a slow machine otherwise. */
    high?: boolean;
    /** What the minimap shows then. `at` is its middle (nothing: the player), and `press` gets a click on it instead of a walk. */
    minimap?: { at?: { x: number; y: number }; marks: MapMark[]; press(tileX: number, tileY: number): void };
}

/** All of it, each part by itself. */
export interface ContentHooks {
    decks?: RaisedDecks;
    /** How this actor aboard a deck is drawn now. Nothing: it stands there. */
    transform?: (host: any, actor: ActorRef) => ActorTransform | undefined;
    seated?: SeatedPoses;
    shot?: ShotChange;
    /** The plugin that answers first has the camera, and so it is with the view: two plugins never both change it. */
    camera?: CameraFollow;
    view?: () => RemoteView | undefined;
}

const added = new Set<ContentHooks>();
/** Takes part from now on, until the function that this gives is called. */
export function addContentHooks(hooks: ContentHooks): () => void {
    // Its own object, so the same hooks can be added twice and each goes by itself.
    const own = { ...hooks };
    added.add(own);
    return () => { added.delete(own); };
}
/** Everyone's part of this kind, in the order in which they came. */
export function hooksOf<K extends keyof ContentHooks>(kind: K): NonNullable<ContentHooks[K]>[] {
    const found: NonNullable<ContentHooks[K]>[] = [];
    for (const hooks of added) if (hooks[kind]) found.push(hooks[kind]!);
    return found;
}
/** What the first one says that has an answer. */
export function firstOf<K extends keyof ContentHooks, T>(kind: K, ask: (hook: NonNullable<ContentHooks[K]>) => T | undefined): T | undefined {
    for (const hooks of added) {
        const hook = hooks[kind], answer = hook && attempt(() => ask(hook));
        if (answer) return answer;
    }
    return undefined;
}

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

// ---- Decks ----

export const isRaised = (configId: number): boolean => firstOf("decks", (row) => row.owns(configId)) ?? false;

/** Where the raised deck with this number is, with what its plugin says of it. */
export const raisedDeck = (entityIndex: number | undefined): { row: RaisedDecks; at: RaisedDeck } | undefined =>
    entityIndex === undefined || entityIndex < 0 ? undefined : firstOf("decks", (row) => { const at = row.at(entityIndex); return at && { row, at }; });

/** The one whose scene has this tile. */
export const raisedDeckAt = (tileX: number, tileY: number): RaisedDeck | undefined => firstOf("decks", (row) => {
    for (const at of row.all()) if (tileX >= at.deckX && tileX < at.deckX + 104 && tileY >= at.deckY && tileY < at.deckY + 104) return at;
    return undefined;
});

// ---- Actors ----

/** The deck that somebody is on, or -1. */
export const deckOf = (client: any, { kind, index }: ActorRef): number => (kind === "player" ? client.playerEcs : client.npcEcs).getWorldViewId?.(index) ?? -1;

/** How an actor aboard is drawn: the one place where the renderers, shots, clicks and the bars over heads get it. */
export const transformOf = (host: any, actor: ActorRef): ActorTransform | undefined => firstOf("transform", (transform) => transform(host, actor));

const STILL: Move = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** Who is on a raised deck: where that is, how they are drawn, and how far that lifts them. Nothing for everybody else. */
export function aboardRaised(host: any, actor: ActorRef | undefined): { row: RaisedDecks; at: RaisedDeck; feet: Move; lift: number } | undefined {
    const deck = actor && raisedDeck(deckOf(host.osrsClient, actor));
    if (!deck) return undefined;
    const feet = transformOf(host, actor)?.feet ?? STILL;
    return { ...deck, feet, lift: -feet[13] };
}

/** The player of this client. */
export function ownActor(client: any): ActorRef | undefined {
    const index = client.playerEcs?.getIndexForServerId(client.controlledPlayerServerId);
    return index === undefined || index < 0 ? undefined : { kind: "player", index };
}

/** Where in the world an actor on a raised deck is now: their feet, or so many tiles up their body. */
export function placeOf(host: any, actor: ActorRef | undefined, height = 0): Place | undefined {
    const aboard = aboardRaised(host, actor);
    if (!aboard || !actor) return undefined;
    const { feet } = aboard, move = host.worldEntityAnimator?.getMovement(deckOf(host.osrsClient, actor)), at = tileOf(host.osrsClient, actor);
    if (!move) return undefined;
    const x = at.x + feet[12] - feet[4] * height, z = at.z + feet[14] - feet[6] * height;
    return { x: move[0] * x + move[8] * z + move[12], z: move[2] * x + move[10] * z + move[14], up: aboard.at.up + aboard.lift + feet[5] * height };
}

/** Where their feet are, in tiles, in the scene that they are in. */
function tileOf(client: any, { kind, index }: ActorRef): { x: number; z: number } {
    if (kind === "player") return { x: client.playerEcs.getX(index) / 128, z: client.playerEcs.getY(index) / 128 };
    const npcs = client.npcEcs, map = npcs.getMapId(index);
    return { x: (map >> 8) * 64 + npcs.getX(index) / 128, z: (map & 255) * 64 + npcs.getY(index) / 128 };
}

/** Where in the world a place on an NPC is now, also ashore: `at` is seen from its feet, in tiles, as in its model (up is negative, ahead is negative z). */
export function pointOf(host: any, npc: number, at: ArrayLike<number>): Place | undefined {
    const client = host.osrsClient, actor: ActorRef = { kind: "npc", index: npc }, way = client.npcEcs.getRotation(npc) * Math.PI / 1024, feet = tileOf(client, actor), deck = deckOf(client, actor);
    const x = feet.x + at[0] * Math.cos(way) + at[2] * Math.sin(way), z = feet.z + at[2] * Math.cos(way) - at[0] * Math.sin(way);
    if (deck < 0) return { x, z, up: -host.sampleHeightAtExactPlane(feet.x, feet.z, client.npcEcs.getLevel(npc)) - at[1] };
    const move = host.worldEntityAnimator?.getMovement(deck), raised = raisedDeck(deck);
    return move && raised ? { x: move[0] * x + move[8] * z + move[12], z: move[2] * x + move[10] * z + move[14], up: raised.at.up - at[1] } : undefined;
}

/** The numbers of the NPCs on a deck. */
export function npcsOn(client: any, view: number): number[] {
    const npcs = client.npcEcs, found: number[] = [];
    npcs.forEachActive((npc: number) => { if (npcs.getWorldViewId(npc) === view) found.push(npc); });
    return found;
}

// ---- The camera ----

let followed: CameraTarget | undefined;
/** What the camera follows for a plugin, for who asks where the camera is. */
export const followedPlace = (): CameraTarget | undefined => followed;

/** Runs `main`, the camera of this renderer, for what a plugin lets it follow. A target that the game itself gave the camera goes first. */
export function follow(host: any, player: number | undefined, view: number, main: () => void): void {
    const client = host.osrsClient, target = client.cameraTarget ? undefined : firstOf("camera", (camera) => camera(host, player, view));
    followed = target;
    if (!target) return main();
    const height = client.camFollowHeight;
    client.camFollowHeight = height + Math.round((target.up ?? 0) * 128);
    if (target.exact) {
        // Otherwise it jumps after its target from four tiles on: at more than a run that is a jump every few frames.
        host.followCamFocalXSub = target.x;
        host.followCamFocalZSub = target.y;
    }
    try {
        main();
    } finally {
        client.camFollowHeight = height;
        if (!target.away) followed = undefined;
    }
}
