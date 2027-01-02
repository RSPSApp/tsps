import type { Graphics2D } from "@runelite/awt/Graphics2D";
import type { Polygon } from "@runelite/awt/Shapes";
import type { Actor, ActorSpotAnim, NPC, NPCComposition, Player, Point, WorldView } from "@runelite/api/Client";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { WorldArea } from "@runelite/api/coords/WorldArea";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { HeadIcon } from "@runelite/api/HeadIcon";
import type { KitType } from "@runelite/api/kit/KitType";
import type { Model } from "@runelite/api/Model";
import { Perspective, type PerspectiveClient } from "@runelite/api/Perspective";
import type { PlayerComposition } from "@runelite/api/PlayerComposition";
import type { NpcRef } from "@runelite/api/events";
import { baseNpcTypeId } from "../../custom/npcs/NpcModelOverrideRegistry";
import type { OsrsClient } from "../../game/OsrsClient";
import { npcFootprint, playerFootprint } from "../../game/scene/ActorFootprint";
import { playerHeightOffset } from "../../game/scene/ActorHeight";
import { shownNpcHeadIcons } from "../../game/sync/NpcHeadIcons";
import type { PlayerAppearance } from "../../rs/config/player/PlayerAppearance";
import type { NpcType } from "../../rs/config/npctype/NpcType";
import { listHasPlayer } from "../../rs/cs2/SocialSort";
import { encodeInteractionIndex } from "../../rs/interaction/InteractionIndex";
import { typeParams } from "./Params";
import type { Actors } from "./Actors";
import { projectedHull } from "./convexHull";
import { copiedColors, ModelImpl } from "./ModelImpl";

/** An actor's height before its model is known (the game's default). */
const DEFAULT_HEIGHT = 200;

/** What a wrapper keeps when its actor despawns. */
const KEPT = [
    "getName", "getCombatLevel", "getInteractionKey", "getWorldView", "getWorldLocation", "getLocalLocation", "getOrientation",
    "getCurrentOrientation", "getInteracting", "isInteracting", "getAnimation", "getAnimationFrame", "getAnimationHeightOffset",
    "getFootprintSize", "getGraphic", "getSpotAnims", "getHealthRatio",
    "getHealthScale", "getOverheadText", "getOverheadCycle", "getLogicalHeight", "getSize", "getId", "getIndex", "getComposition",
    "getTeam", "getPlayerComposition", "isFriend", "isFriendsChatMember", "isClanMember",
    "getOverheadIcon", "getOverheadArchiveIds", "getOverheadSpriteIds",
] as const;

/** The store methods NPCs and players share. */
interface ActorStore {
    getLevel(slot: number): number;
    getRotation(slot: number): number;
    getInteractionIndex(slot: number): number;
    getOverheadTextRaw(slot: number): string | undefined;
    setOverheadTextRaw(slot: number, text: string): void;
    getOverheadCycle(slot: number): number;
    setOverheadCycle(slot: number, cycles: number): void;
}

/** One spawned actor. Every getter reads the store live until `despawn()`. */
export abstract class ActorImpl implements Actor {
    protected abstract readonly type: "npc" | "player";
    private dead = false;
    private gone = false;

    constructor(
        protected readonly client: OsrsClient,
        protected readonly actors: Actors,
        /** Its slot in the store: the same from spawn to despawn. */
        readonly slot: number,
    ) {}

    protected abstract store(): ActorStore;
    protected abstract serverId(): number;
    protected abstract viewId(): number;
    /** Where its centre is drawn, in world units of 128 a tile. */
    protected abstract drawnAt(): { x: number; y: number };
    protected abstract getSize(): number;
    abstract getName(): string | null;
    abstract getCombatLevel(): number;
    abstract getWorldLocation(): WorldPoint;
    abstract getOrientation(): number;
    abstract getAnimation(): number;
    abstract getAnimationFrame(): number;
    abstract getLogicalHeight(): number;
    abstract getAnimationHeightOffset(): number;
    abstract getFootprintSize(): number;
    /** Its model as triangles in the main scene. */
    protected abstract modelPoints(): ReadonlyArray<readonly [number, number, number]> | undefined;
    protected abstract model(): Model | null;
    protected abstract play(animation: number): void;
    protected abstract playFrom(frame: number): void;

    /** Freezes the getters at their last values: the slot is about to be another actor's. */
    despawn(): void {
        if (this.gone) return;
        const self = this as unknown as Record<string, (() => unknown) | undefined>;
        const values = KEPT.filter((name) => self[name]).map((name) => [name, self[name]!()] as const);
        for (const [name, value] of values) self[name] = () => value;
        this.gone = true;
    }

    isDespawned(): boolean {
        return this.gone;
    }

    getModel(): Model | null {
        return this.gone ? null : this.model();
    }

    getConvexHull(): Polygon | null {
        // A boat's deck has no place in the main scene.
        return this.gone || this.viewId() >= 0 ? null : projectedHull(this.client, this.modelPoints() ?? []);
    }

    setAnimation(animation: number): void {
        if (!this.gone) this.actors.quietly(() => this.play(Math.max(-1, animation)));
    }

    setAnimationFrame(frame: number): void {
        if (!this.gone) this.playFrom(frame);
    }

    setDead(dead: boolean): void {
        this.dead = dead;
    }

    isDead(): boolean {
        return this.dead;
    }

    getInteractionKey(): number {
        return encodeInteractionIndex(this.type, this.serverId());
    }

    getWorldView(): WorldView {
        return this.actors.worldView(this.viewId());
    }

    getWorldArea(): WorldArea {
        return new WorldArea(this.getWorldLocation(), this.getSize(), this.getSize());
    }

    getLocalLocation(): LocalPoint {
        const { x, y } = this.drawnAt();
        const view = this.getWorldView();
        return new LocalPoint(x - view.getBaseX() * 128, y - view.getBaseY() * 128, view.getId());
    }

    getCurrentOrientation(): number {
        return this.store().getRotation(this.slot) & 2047;
    }

    getInteracting(): Actor | null {
        return this.actors.interacting(this.store().getInteractionIndex(this.slot));
    }

    isInteracting(): boolean {
        return this.store().getInteractionIndex(this.slot) >= 0;
    }

    getGraphic(): number {
        return this.getSpotAnims()[0]?.getId() ?? -1;
    }

    getSpotAnims(): ActorSpotAnim[] {
        return [...(this.client.sceneGeometry?.actorGraphics?.(this.type, this.serverId()) ?? [])]
            .filter((graphic) => !graphic.visualToken)
            .sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0))
            .map(({ spotId, startCycle }) => ({ getId: () => spotId, getStartCycle: () => startCycle }));
    }

    hasSpotAnim(spotAnimId: number): boolean {
        return this.getSpotAnims().some((graphic) => graphic.getId() === spotAnimId);
    }

    clearSpotAnims(): void {
        if (!this.gone) this.client.sceneGeometry?.clearActorGraphics?.(this.type, this.serverId());
    }

    getHealthRatio(): number {
        return this.client.sceneGeometry?.actorHealth?.(this.type, this.serverId())?.ratio ?? -1;
    }

    getHealthScale(): number {
        return this.client.sceneGeometry?.actorHealth?.(this.type, this.serverId())?.scale ?? -1;
    }

    getOverheadText(): string | null {
        return this.store().getOverheadTextRaw(this.slot) || null;
    }

    setOverheadText(text: string): void {
        if (!this.gone) this.actors.quietly(() => this.store().setOverheadTextRaw(this.slot, text));
    }

    getOverheadCycle(): number {
        return this.store().getOverheadCycle(this.slot);
    }

    setOverheadCycle(cycles: number): void {
        if (!this.gone) this.store().setOverheadCycle(this.slot, cycles);
    }

    getCanvasTilePoly(): Polygon | null {
        return Perspective.getCanvasTileAreaPoly(this.perspective(), this.getLocalLocation(), this.getSize());
    }

    getCanvasTextLocation(graphics: Graphics2D, text: string, zOffset: number): Point | null {
        return Perspective.getCanvasTextLocation(this.perspective(), graphics, this.getLocalLocation(), text, zOffset);
    }

    getCanvasImageLocation(image: { width: number; height: number }, zOffset: number): Point | null {
        return Perspective.getCanvasImageLocation(this.perspective(), this.getLocalLocation(), image, zOffset);
    }

    getMinimapLocation(): Point | null {
        return Perspective.localToMinimap(this.perspective(), this.getLocalLocation());
    }

    private perspective(): PerspectiveClient {
        return this.client;
    }
}

export function npcComposition(client: OsrsClient, type: NpcType): NPCComposition {
    return {
        ...typeParams(client, type),
        getId: () => type.id,
        getName: () => type.name,
        getActions: () => type.actions ?? [],
        getSize: () => type.size,
        getCombatLevel: () => type.combatLevel,
        isFollower: () => type.isFollower,
        isInteractible: () => type.isInteractable,
        isMinimapVisible: () => type.drawMapDot,
        getFootprintSize: () => type.footprintSize,
    };
}

export class NpcImpl extends ActorImpl implements NPC, NpcRef {
    protected readonly type = "npc";

    get ecsId(): number {
        return this.slot;
    }

    get index(): number {
        return this.getIndex();
    }

    /** Older plugins read this one: the id before the player's varbits change it. */
    get id(): number {
        return baseNpcTypeId(this.store().getNpcTypeId(this.slot));
    }

    protected store() {
        return this.client.npcEcs;
    }

    protected serverId(): number {
        return this.store().getServerId(this.slot);
    }

    protected viewId(): number {
        return this.store().getWorldViewId(this.slot);
    }

    protected drawnAt(): { x: number; y: number } {
        return { x: this.store().getWorldX(this.slot), y: this.store().getWorldY(this.slot) };
    }

    protected getSize(): number {
        return Math.max(1, this.store().getSize(this.slot));
    }

    getIndex(): number {
        return this.serverId();
    }

    getId(): number {
        return this.baseType()?.transforms ? this.shownType()?.id ?? -1 : this.id;
    }

    getName(): string | null {
        return this.npcType()?.name ?? null;
    }

    getCombatLevel(): number {
        return this.npcType()?.combatLevel ?? 0;
    }

    getComposition(): NPCComposition | null {
        const type = this.npcType();
        return type ? npcComposition(this.client, type) : null;
    }

    getTransformedComposition(): NPCComposition | null {
        const type = this.shownType();
        return type ? npcComposition(this.client, type) : null;
    }

    getWorldLocation(): WorldPoint {
        const store = this.store();
        const plane = store.getLevel(this.slot);
        const tile = store.getServerState(this.slot);
        if (tile) return new WorldPoint(tile.tileX, tile.tileY, plane);
        // A large NPC is drawn at its middle, but stands on its south-west tile.
        const { x, y } = this.drawnAt(), half = this.getSize() * 64;
        return new WorldPoint((x - half) >> 7, (y - half) >> 7, plane);
    }

    getOrientation(): number {
        return this.store().getTargetRot(this.slot) & 2047;
    }

    getAnimation(): number {
        return this.store().getSeqId(this.slot);
    }

    getAnimationFrame(): number {
        return this.store().getFrameIndex(this.slot);
    }

    getLogicalHeight(): number {
        return this.client.sceneGeometry?.npcHeight(this.store().getNpcTypeId(this.slot)) ?? DEFAULT_HEIGHT;
    }

    getAnimationHeightOffset(): number {
        return this.client.sceneGeometry?.npcHeightOffset?.(this.slot) ?? 0;
    }

    getFootprintSize(): number {
        return npcFootprint(this.store(), this.client.npcTypeLoader, this.slot);
    }

    protected modelPoints() {
        return this.client.sceneGeometry?.npcModelPoints(this.slot, this.serverId());
    }

    protected model(): Model | null {
        const shown = this.client.sceneGeometry?.npcModel?.(this.slot, this.serverId());
        return shown ? new ModelImpl(shown.model, this.getSize() === 1, shown.flat, copiedColors(shown.model)) : null;
    }

    protected play(animation: number): void {
        if (animation < 0) this.store().clearSeq(this.slot);
        else this.store().setSequenceId(this.slot, animation);
    }

    protected playFrom(frame: number): void {
        this.store().setFrameIndex(this.slot, frame);
    }

    private baseType(): NpcType | undefined {
        return this.client.npcTypeLoader?.load(this.store().getNpcTypeId(this.slot));
    }

    getOverheadArchiveIds(): number[] | null {
        return this.overheadIcons()?.map((icon) => icon.archiveId) ?? null;
    }

    getOverheadSpriteIds(): number[] | null {
        return this.overheadIcons()?.map((icon) => icon.spriteId) ?? null;
    }

    private overheadIcons() {
        return shownNpcHeadIcons(this.client.npcHeadIcons?.get(this.serverId()), this.shownType());
    }

    /** The form the player's varbits give it. None while they hide it. */
    private shownType(): NpcType | undefined {
        const type = this.baseType();
        return type?.transforms ? type.transform(this.client.varManager, this.client.npcTypeLoader) : type;
    }

    private npcType(): NpcType | undefined {
        return this.shownType() ?? this.baseType();
    }
}

/** For each KitType, where our appearance keeps the item (`equip`) and the body part (`kits`) shown there. */
const LOOK_SLOTS: ReadonlyArray<{ item?: number; kit?: number }> = [
    { item: 0 }, { item: 1 }, { item: 2 }, { item: 3 }, { item: 4, kit: 2 }, { item: 5 },
    { kit: 3 }, { item: 6, kit: 5 }, { kit: 0 }, { item: 7, kit: 4 }, { item: 8, kit: 6 }, { kit: 1 },
];
const KIT_OFFSET = 256;
const ITEM_OFFSET = 2048;

export function playerComposition(look: PlayerAppearance): PlayerComposition {
    const item = (slot: KitType): number => {
        const at = LOOK_SLOTS[slot]?.item;
        const id = (at === undefined ? undefined : look.equip[at]) ?? look.compositionItems.get(slot) ?? -1;
        return id > 0 ? id : look.compositionItems.get(slot) ?? -1;
    };
    const kit = (slot: KitType): number => {
        const at = LOOK_SLOTS[slot]?.kit;
        return item(slot) >= 0 || at === undefined ? -1 : look.kits[at] ?? -1;
    };
    return {
        getGender: () => look.gender,
        getColors: () => [...look.colors],
        getEquipmentIds: () => LOOK_SLOTS.map((_, slot) => {
            const itemId = item(slot), kitId = kit(slot);
            return itemId >= 0 ? itemId + ITEM_OFFSET : kitId >= 0 ? kitId + KIT_OFFSET : 0;
        }),
        getEquipmentId: item,
        getKitId: kit,
        getTransformedNpcId: () => look.npcTransformationId,
    };
}

const entries = new WeakMap<readonly string[], { name: string }[]>();
/** A list of names as the friend list has them, one array per list: `listHasPlayer` remembers by array. */
function entriesOf(names: readonly string[]): { name: string }[] {
    let list = entries.get(names);
    if (list?.length !== names.length) entries.set(names, list = names.map((name) => ({ name })));
    return list;
}

export class PlayerImpl extends ActorImpl implements Player {
    protected readonly type = "player";

    protected store() {
        return this.client.playerEcs;
    }

    protected serverId(): number {
        return this.store().getServerIdForIndex(this.slot) ?? -1;
    }

    protected viewId(): number {
        return this.store().getWorldViewId(this.slot);
    }

    protected drawnAt(): { x: number; y: number } {
        return { x: this.store().getX(this.slot), y: this.store().getY(this.slot) };
    }

    protected getSize(): number {
        return 1;
    }

    getId(): number {
        return this.serverId();
    }

    getName(): string {
        const local = this.serverId() === this.client.controlledPlayerServerId ? this.client.localPlayerName : "";
        return (local || this.store().getName(this.slot) || "").replace(/\u00a0/g, " ");
    }

    getCombatLevel(): number {
        return this.store().getCombatLevel(this.slot);
    }

    getWorldLocation(): WorldPoint {
        const plane = this.store().getLevel(this.slot);
        const tile = this.client.getPlayerServerTile?.(this.serverId());
        if (tile) return new WorldPoint(tile.tileX, tile.tileY, plane);
        const { x, y } = this.drawnAt();
        return new WorldPoint(x >> 7, y >> 7, plane);
    }

    getOrientation(): number {
        return this.store().getTargetRotation(this.slot) & 2047;
    }

    getAnimation(): number {
        return Math.max(-1, this.store().getAnimActionSeqId(this.slot));
    }

    getAnimationFrame(): number {
        return this.store().getAnimSeqFrame(this.slot);
    }

    getLogicalHeight(): number {
        const tiles = this.store().getDefaultHeightTiles(this.slot);
        return tiles ? Math.round(tiles * 128) : DEFAULT_HEIGHT;
    }

    getOverheadIcon(): HeadIcon | null {
        const icon = this.store().getHeadIconPrayer(this.slot);
        return HeadIcon[icon] === undefined ? null : icon;
    }

    getAnimationHeightOffset(): number {
        return playerHeightOffset(this.store(), this.client.seqTypeLoader, this.slot);
    }

    getFootprintSize(): number {
        return playerFootprint(this.store(), this.slot);
    }

    protected modelPoints() {
        return this.client.sceneGeometry?.playerModelPoints?.(this.slot);
    }

    protected model(): Model | null {
        const model = this.client.sceneGeometry?.playerModel?.(this.slot);
        return model ? new ModelImpl(model, true, false, copiedColors(model)) : null;
    }

    protected play(animation: number): void {
        this.client.playerAnimController.setAnimation(this.serverId(), animation);
    }

    protected playFrom(frame: number): void {
        this.client.playerAnimController.setActionFrame(this.serverId(), frame);
    }

    getPlayerComposition(): PlayerComposition | null {
        const look = this.store().getAppearance(this.slot);
        return look ? playerComposition(look) : null;
    }

    getTeam(): number {
        return this.store().getTeam(this.slot);
    }

    isFriend(): boolean {
        return listHasPlayer(this.client.cs2Vm?.context.friendList, this.getName());
    }

    isFriendsChatMember(): boolean {
        return listHasPlayer(this.client.cs2Vm?.context.clanMembers, this.getName());
    }

    isClanMember(): boolean {
        const context = this.client.cs2Vm?.context;
        return [context?.clanSettings?.memberNames, context?.clanChannel?.userNames]
            .some((names) => names && listHasPlayer(entriesOf(names), this.getName()));
    }
}
