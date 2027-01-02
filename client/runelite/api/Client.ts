import type { HeadIcon } from "./HeadIcon";
import type { CollisionData } from "./CollisionData";
import type { OAuthApi } from "./OAuthApi";
import type { World } from "./World";
import type { WorldType } from "./WorldType";
import type { CacheIndex } from "../../rs/cache/CacheIndex";
import type { SkillId } from "../../rs/skill/skills";
import type { Dimension } from "../awt/Shapes";
import type { Inventory } from "../../rs/inventory/Inventory";
import type { Deque } from "./Deque";
import type { ChatMessageType } from "./ChatMessageType";
import type { EnumComposition } from "./EnumComposition";
import type { GameState } from "./GameState";
import type { GraphicsObject } from "./GraphicsObject";
import type { HashTable } from "./HashTable";
import type { IterableHashTable } from "./IterableHashTable";
import type { ItemContainer } from "./Item";
import type { ItemComposition } from "./ItemComposition";
import type { Menu, MenuEntry } from "./Menu";
import type { MessageNode } from "./MessageNode";
import type { ObjectComposition } from "./ObjectComposition";
import type { ParamHolder } from "./ParamHolder";
import type { PlayerComposition } from "./PlayerComposition";
import type { ModelData } from "./ModelData";
import type { Prayer } from "./Prayer";
import type { Point } from "./Point";
import type { Preferences } from "./Preferences";
import type { Projectile } from "./Projectile";
import type { Renderable } from "./Renderable";
import type { RuneLiteObject } from "./RuneLiteObject";
import type { Scene } from "./Scene";
import type { ScriptEventBuilder } from "./ScriptEventBuilder";
import type { SpritePixels } from "./SpritePixels";
import type { IndexedSprite } from "./IndexedSprite";
import type { StructComposition } from "./StructComposition";
import type { Tile } from "./Tile";
import type { WidgetNode } from "./WidgetNode";
import type { WorldView } from "./WorldView";
import type { WorldMap } from "./worldmap/WorldMap";
import type { Widget } from "./widgets/Widget";
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import type { Polygon } from "@runelite/awt/Shapes";
import type { LocalPoint } from "./coords/LocalPoint";
import type { WorldArea } from "./coords/WorldArea";
import { WorldPoint } from "./coords/WorldPoint";

export { WorldPoint };
export type { Point, WorldView };

/** An NPC type, as far as ported plugins read it (RuneLite's `NPCComposition`). */
export interface NPCComposition extends ParamHolder {
    getId(): number;
    getName(): string;
    getActions(): ReadonlyArray<string | null | undefined>;
    /** Tiles a side. */
    getSize(): number;
    getCombatLevel(): number;
    /** A pet or another follower. */
    isFollower(): boolean;
    isInteractible(): boolean;
    isMinimapVisible(): boolean;
    /** As `Actor.getFootprintSize()`, standing still or walking. */
    getFootprintSize(): number;
}

/** A graphic on an actor (RuneLite's `ActorSpotAnim`). */
export interface ActorSpotAnim {
    getId(): number;
    /** The client cycle it starts or started. */
    getStartCycle(): number;
}

/**
 * An NPC or player (RuneLite's `Actor`). It is one object from spawn to despawn, so it can be
 * compared by reference and kept in a Set. After the despawn it keeps its last values.
 */
export interface Actor extends Renderable {
    getName(): string | null;
    getCombatLevel(): number;
    /** Equal for the same actor slot (the encoded interaction index). */
    getInteractionKey(): number;
    getWorldView(): WorldView;
    /** The tile the server has it on: the south-west one of a large NPC. */
    getWorldLocation(): WorldPoint;
    /** The tiles it stands on. */
    getWorldArea(): WorldArea;
    /** The point its centre is drawn at. */
    getLocalLocation(): LocalPoint;
    /** The way it is turning to, 0-2047 from south, clockwise. */
    getOrientation(): number;
    /** The way it is drawn. */
    getCurrentOrientation(): number;
    /** The NPC or player it faces, or null when that is nobody or somebody out of view. */
    getInteracting(): Actor | null;
    /** Whether it faces an NPC or player, in view or not. */
    isInteracting(): boolean;
    /** The action animation, -1 when none. */
    getAnimation(): number;
    /** Plays it from the frame the one before was at, or stops with -1. Posts no AnimationChanged. */
    setAnimation(animation: number): void;
    /** The frame that is at, from 0. */
    getAnimationFrame(): number;
    setAnimationFrame(frame: number): void;
    /** How far the animation it shows lifts it off the ground, in local units. */
    getAnimationHeightOffset(): number;
    /** How wide the ground is that it stands on the highest point of (`Perspective.getFootprintTileHeight`), in local units. */
    getFootprintSize(): number;
    /** The graphic in the lowest slot, or -1. */
    getGraphic(): number;
    getSpotAnims(): ActorSpotAnim[];
    hasSpotAnim(spotAnimId: number): boolean;
    /** Takes all its graphics off. */
    clearSpotAnims(): void;
    /** How full the health bar is, out of `getHealthScale()`; -1 while none is shown. */
    getHealthRatio(): number;
    getHealthScale(): number;
    /** Whether its health bar reached zero. */
    isDead(): boolean;
    /** Until its health bar says otherwise. */
    setDead(dead: boolean): void;
    getOverheadText(): string | null;
    /** Changes the text only: `setOverheadCycle` sets how long it shows. Posts no OverheadTextChanged. */
    setOverheadText(text: string): void;
    /** Client cycles the overhead text is still shown. */
    getOverheadCycle(): number;
    setOverheadCycle(cycles: number): void;
    /** Its height in local units. */
    getLogicalHeight(): number;
    /**
     * The smallest convex shape around its model on the canvas. Null while it has no model, once it
     * has despawned, and on a boat's deck.
     */
    getConvexHull(): Polygon | null;
    getCanvasTilePoly(): Polygon | null;
    /** Where text goes so it is centred above it. */
    getCanvasTextLocation(graphics: Graphics2D, text: string, zOffset: number): Point | null;
    getCanvasImageLocation(image: { width: number; height: number }, zOffset: number): Point | null;
    getMinimapLocation(): Point | null;
}

/** An NPC (RuneLite's `NPC`). */
export interface NPC extends Actor {
    /** The id of the form the player's varbits give it, or -1 while they hide it. */
    getId(): number;
    /** The server's NPC index (RuneLite's getIndex). */
    getIndex(): number;
    /** As `getTransformedComposition()`, but the base type for a hidden one. */
    getComposition(): NPCComposition | null;
    /** Null while the player's varbits hide it. */
    getTransformedComposition(): NPCComposition | null;
    /** The icons over its head: the sprites' archives, -1 for a slot without one. Null for an NPC that has no icons. */
    getOverheadArchiveIds(): number[] | null;
    /** The same icons' places in those archives. */
    getOverheadSpriteIds(): number[] | null;
}

/** A player (RuneLite's `Player`). */
export interface Player extends Actor {
    /** Empty until the server has sent their look. */
    getName(): string;
    /** The server's player index. */
    getId(): number;
    getPlayerComposition(): PlayerComposition | null;
    getTeam(): number;
    isFriend(): boolean;
    isFriendsChatMember(): boolean;
    isClanMember(): boolean;
    /** The prayer shown over their head, or null. */
    getOverheadIcon(): HeadIcon | null;
}

/**
 * RuneLite's `net.runelite.api.Client`, cut down to the methods ported plugins call. Methods we
 * don't implement are absent, so a port that needs one fails to compile
 * (docs/RuneLite_API_shape_implementation.md, §4.4).
 */
export interface Client extends OAuthApi {
    getGameState(): GameState;
    /**
     * Only for `GameState.LOADING`, which has the scene loaded again: what plugins hid is back, and
     * all of it spawns once more before `LOGGED_IN` comes. Does nothing outside the world.
     */
    setGameState(state: GameState): void;
    /**
     * The world's number in the world list. A server that the list lacks gets the first free one, as
     * it does before the list is loaded.
     */
    getWorld(): number;
    /** From what the server says about itself; for a WebRTC world that is only whether it is a members one. */
    getWorldType(): Set<WorldType>;
    /** An empty world to fill in, for the two below. It goes by the number, and by the address when that is given. A plugin can't send the client to a world that isn't listed. */
    createWorld(): World;
    /** Choose the world to log in to. Only on the login screen, and only one the list has. */
    changeWorld(world: World): void;
    /** Open the World Switcher in the logout tab. */
    openWorldHopper(): void;
    /** Hop, as pressing the world's row does: the switcher must be open, and the player may be asked first. */
    hopToWorld(world: World): void;
    /** Always true: a page has one thread. */
    isClientThread(): boolean;
    /** Always true: the scene is drawn by the graphics card. */
    isGpu(): boolean;
    getLocalPlayer(): Player | null;
    getVarpValue(varpId: number): number;
    /** All of them, by id, as they are now. Copy them to keep them. */
    getVarps(): ArrayLike<number>;
    getVarbitValue(varbitId: number): number;
    /** As the server last sent it, before anything a client script predicted. */
    getServerVarpValue(varpId: number): number;
    getServerVarbitValue(varbitId: number): number;
    getVarcIntValue(varcId: number): number;
    getVarcStrValue(varcId: number): string;
    setVarcIntValue(varcId: number, value: number): void;
    setVarcStrValue(varcId: number, value: string): void;
    getRealSkillLevel(skill: SkillId): number;
    getBoostedSkillLevel(skill: SkillId): number;
    getSkillExperience(skill: SkillId): number;
    /** By skill id. */
    getSkillExperiences(): number[];
    /** Whether the game is in a resizable layout (not the fixed 765x503 one). */
    isResized(): boolean;
    /** The interface everything else is mounted on, or -1 on the login screen. */
    getTopLevelInterfaceId(): number;
    /** The canvas, in the pixels `Point` and `getCanvasLocation()` count in. */
    getCanvasWidth(): number;
    getCanvasHeight(): number;
    /** The canvas before it is stretched: its width and height as above. */
    getRealDimensions(): Dimension;
    /** Where the scene is drawn on the canvas. */
    getViewportXOffset(): number;
    getViewportYOffset(): number;
    getViewportWidth(): number;
    getViewportHeight(): number;
    /** How large the scene is drawn: the pixels a local unit takes, times its distance in local units. */
    get3dZoom(): number;
    getScale(): number;
    getPreferences(): Preferences;
    /** Plays a sound at the player, as loud as the player set sound effects. */
    playSoundEffect(id: number): void;
    /** The same, but at `volume` (0-127) when the player muted sound effects. Posts no SoundEffectPlayed. */
    playSoundEffect(id: number, volume: number): void;
    /** Plays a sound on a tile of the scene, heard up to `range` tiles away, after `delay` client cycles. */
    playSoundEffect(id: number, sceneX: number, sceneY: number, range: number, delay?: number): void;
    /** Adds a line to the chatbox. It posts a ChatMessage unless `postEvent` is false. */
    addChatMessage(type: ChatMessageType, name: string, message: string, sender: string | null, postEvent?: boolean): MessageNode;
    /** The chatbox's messages by id, oldest first. */
    getMessages(): IterableHashTable<MessageNode>;
    /** Draws the chatbox again, after a message in it changed. */
    refreshChat(): void;
    /** Run energy in hundredths of a percent, 0-10000. */
    getEnergy(): number;
    /** What the player carries and wears, in kilograms. Below 0 with weight-reducing clothes. */
    getWeight(): number;
    /** The options on other players' menus that the server or a plugin set, each in its place of the eight. */
    getPlayerOptions(): (string | null)[];
    /** Game ticks since the client started. It goes up right after each `GameTick`. */
    getTickCount(): number;
    /** The client cycle (20 ms), which spot animations and projectiles start and end on. */
    getGameCycle(): number;
    /** Wall-clock time of the last mouse press or tap. */
    getMouseLastPressedMillis(): number;
    /** Client ticks (20 ms) since the last key press. */
    getKeyboardIdleTicks(): number;
    /** Runs a cache client script; its return values are left on the int stack. */
    runScript(scriptId: number, ...args: (number | string)[]): void;
    /** The script stacks, live. Only the first `get...StackSize()` entries mean anything. */
    getIntStack(): Int32Array;
    getIntStackSize(): number;
    setIntStackSize(size: number): void;
    getObjectStack(): unknown[];
    getObjectStackSize(): number;
    setObjectStackSize(size: number): void;
    /** An event that runs a script, or a widget's listener, with a source component and an op. */
    createScriptEventBuilder(...args: unknown[]): ScriptEventBuilder;
    /** The loaded component `(group << 16) | child`, or null. */
    getWidget(componentId: number): Widget | null;
    getWidget(groupId: number, childId: number): Widget | null;
    /** The top components of the interface everything else is mounted on. */
    getWidgetRoots(): Widget[];
    /** The open interfaces, by the component each is mounted on. */
    getComponentTable(): HashTable<WidgetNode>;
    /** Whether a spell or an item ("Use") waits for its target. */
    isWidgetSelected(): boolean;
    /** That spell or item. */
    getSelectedWidget(): Widget | null;
    getDraggedWidget(): Widget | null;
    /** What the dragged widget would be dropped on now. */
    getDraggedOnWidget(): Widget | null;
    /** Changes that; null cancels the drop. */
    setDraggedOnWidget(widget: Widget | null): void;
    /** The backpack (93), worn equipment (94) or bank (95), or null for any other id. */
    getItemContainer(id: number): ItemContainer | null;
    /** The ones the client has now: the backpack, what is worn, and others such as the bank while it is open. */
    getItemContainers(): ItemContainer[];
    getWorldMap(): WorldMap;
    getItemDefinition(id: number): ItemComposition | null;
    /** How many item ids there are: one more than the highest. */
    getItemCount(): number;
    /** The next result the item search gives its script; 0 for a new list. */
    setGeSearchResultIndex(index: number): void;
    /** How many results the item search has. Above 250 the game asks for a longer search. */
    setGeSearchResultCount(count: number): void;
    /** The ids the item search found, as shorts, as RuneLite has them, or as plain numbers. Null for none. */
    setGeSearchResultIds(ids: ArrayLike<number> | null): void;
    getEnum(id: number): EnumComposition | null;
    getStructComposition(id: number): StructComposition;
    /**
     * What a column of a database row holds, such as `getDBTableField(row, DBTableID.Quest.COL_DISPLAYNAME, 0)[0]`.
     * A column can hold several values, and each can have parts: `tupleIndex` picks the part. Empty when there is none.
     */
    getDBTableField(rowId: number, column: number, tupleIndex: number): (number | string)[];
    /** The rows whose column holds a value, by its part `tupleIndex`. */
    getDBRowsByValue(table: number, column: number, tupleIndex: number, value: number | string): number[];
    getDBTableRows(table: number): number[];
    /** Whether a prayer is on. With Deadeye or Mystic Vigour on, so is the Eagle Eye or Mystic Might it replaced, as in the game. */
    isPrayerActive(prayer: Prayer): boolean;
    getObjectDefinition(id: number): ObjectComposition | null;
    /** An NPC type by id, after the player's var transforms (RuneLite's getNpcDefinition + transform). */
    getNpcDefinition(id: number): NPCComposition | null;
    /** Every server NPC in the scene, one wrapper each, in store order. */
    getNpcs(): NPC[];
    /** The NPC with a server index (RuneLite's getCachedNPCs()[index]), or null when none is in the scene. */
    getNpcByIndex(index: number): NPC | null;
    /** The players in the main world, the local player included. */
    getPlayers(): Player[];
    /** The main world's scene (not a boat's). */
    getTopLevelWorldView(): WorldView;
    /** The main world (0) or a boat's view, or null when that boat is not in the scene. */
    getWorldView(id: number): WorldView | null;
    /** The main world's, as its WorldView has them. */
    getScene(): Scene;
    /** The main world's, by plane. */
    getCollisionMaps(): CollisionData[];
    getBaseX(): number;
    getBaseY(): number;
    getMapRegions(): number[];
    getInstanceTemplateChunks(): number[][][];
    isInInstancedRegion(): boolean;
    getSelectedSceneTile(): Tile | null;
    getGraphicsObjects(): Iterable<GraphicsObject>;
    /** The projectiles that haven't landed, also those that still have to leave. */
    getProjectiles(): Deque<Projectile>;
    /** An empty one, to give a model and a place and then `setActive(true)`. */
    createRuneLiteObject(): RuneLiteObject;
    /** One of the game's models, to change and light. Null while it is still being downloaded, or when there is none. */
    loadModelData(id: number): ModelData | null;
    /** Fires a projectile only this client sees, and which `getProjectiles()` then has. */
    createProjectile(
        spotanimId: number, source: WorldPoint, sourceHeightOffset: number, sourceActor: Actor | null,
        target: WorldPoint, targetHeightOffset: number, targetActor: Actor | null,
        startCycle: number, endCycle: number, slope: number, startPos: number,
    ): Projectile;
    /** The older form, from and to local points of the main scene. `startZ` is not used: `startHeight` says the same. */
    createProjectile(
        id: number, plane: number, startX: number, startY: number, startZ: number, startCycle: number, endCycle: number,
        slope: number, startHeight: number, endHeight: number, target: Actor | null, targetX: number, targetY: number,
    ): Projectile;
    /** The plane the player is on, 0-3. */
    getPlane(): number;
    /** The mouse on the canvas in pixels, or (-1, -1) when unknown. */
    getMouseCanvasPosition(): Point;
    /** The mouse button held down: 1 left, 2 right, 4 middle, or 0 for none. */
    getMouseCurrentButton(): number;
    /** Whether the game has the key down: a `KeyCode`. Delete, Insert and the punctuation keys always say no. */
    isKeyPressed(keyCode: number): boolean;
    /** The menu being built or open, else the one under the mouse. See `Menu` for when it can be changed. */
    getMenu(): Menu;
    /** `getMenu()`'s entries, bottom first. */
    getMenuEntries(): MenuEntry[];
    setMenuEntries(entries: readonly MenuEntry[]): void;
    createMenuEntry(idx: number): MenuEntry;
    isMenuOpen(): boolean;
    /** The game's pictures, for `getSprites`. Null while the cache loads. */
    getIndexSprites(): SpriteIndex | null;
    /** A `SpriteID`'s pictures, or null when there are none. Each call makes them again. */
    getSprites(source: SpriteIndex | null, archiveId: number, fileId: number): SpritePixels[] | null;
    /**
     * The icons in chat and menu text: `<img=N>` shows the one at N. To add yours, set a copy with them at
     * the end. Call it then, as the list can have grown. A change to this list itself does nothing.
     */
    getModIcons(): IndexedSprite[];
    setModIcons(modIcons: readonly (IndexedSprite | null)[]): void;
    /** An empty one to fill in. `ImageUtil.getImageIndexedSprite` makes one from an image. */
    createIndexedSprite(): IndexedSprite;
    /** Pictures to draw in place of the game's, by `SpriteID`. A change shows at once. Take yours out in `shutDown()`. */
    getSpriteOverrides(): Map<number, SpritePixels>;
    /** RuneLite's plugins reset it after changing an override. Here that isn't needed, and only redraws the interfaces. */
    getWidgetSpriteCache(): NodeCache;
    /** Points at the middle of the tile, for a point. */
    setHintArrow(target: NPC | Player | WorldPoint | LocalPoint): void;
    clearHintArrow(): void;
    /** The NPC the hint arrow points at, or null when the hint is not on an NPC. */
    getHintArrowNpc(): NPC | null;
    getHintArrowPlayer(): Player | null;
    /** The tile it points at, or null when it isn't on a tile. */
    getHintArrowPoint(): WorldPoint | null;
    hasHintArrow(): boolean;
    /** A `HintArrowType`. */
    getHintArrowType(): number;
    /** The tile the player is walking to (the red flag), or null. */
    getLocalDestinationLocation(): LocalPoint | null;
    /** The player's pet, or who follows them on a quest, or null when it isn't in view. */
    getFollower(): NPC | null;
    /** Where the camera is, in local units: x east, y north and z the height, negative up. */
    getCameraX(): number;
    getCameraY(): number;
    getCameraZ(): number;
    getCameraFpX(): number;
    getCameraFpY(): number;
    getCameraFpZ(): number;
    /** Which way the camera looks, 16384 to a full turn. */
    getCameraYaw(): number;
    /** How far it looks down, 16384 to a full turn. */
    getCameraPitch(): number;
    /** Those in radians. */
    getCameraFpYaw(): number;
    getCameraFpPitch(): number;
    /** That, as the minimap is turned. */
    getCameraYawTarget(): number;
    /** 0: the camera follows the player. 1: the free camera, that the player moves with W, A, S, D, R and F until Escape. */
    getCameraMode(): number;
    setCameraMode(mode: number): void;
    /** How fast the free camera goes; the game's own is 12. */
    setFreeCameraSpeed(speed: number): void;
    /**
     * The point the camera turns around, in local units. Here y is the height and z goes north, unlike
     * `getCameraX()` and its kin. Only the free camera's can be set.
     */
    getCameraFocalPointX(): number;
    getCameraFocalPointY(): number;
    getCameraFocalPointZ(): number;
    setCameraFocalPointX(x: number): void;
    setCameraFocalPointY(y: number): void;
    setCameraFocalPointZ(z: number): void;
    /** @deprecated `getCameraMode()` and its kin, by their older names. */
    getOculusOrbState(): number;
    /** @deprecated */
    setOculusOrbState(state: number): void;
    /** @deprecated */
    setOculusOrbNormalSpeed(speed: number): void;
    isCameraShakeDisabled(): boolean;
    setCameraShakeDisabled(disabled: boolean): void;
    /** Pixels per tile on the minimap: 4 unless the player zoomed. */
    getMinimapZoom(): number;
    /** In a script event: the widget the script's `cc_` instructions act on. */
    getScriptActiveWidget(): Widget | null;
    /** And those with a dot (`.cc_`). */
    getScriptDotWidget(): Widget | null;
}

/** One of the game's caches. */
export interface NodeCache {
    reset(): void;
}

/** RuneLite's IndexDataBase for the sprites. Only `getSprites` takes it. */
export type SpriteIndex = CacheIndex;

/** The engine stores a container id maps to (used by `getItemContainer`). */
export type ContainerStores = { inventory?: Inventory; equipment?: Inventory; bankInventory?: Inventory };
