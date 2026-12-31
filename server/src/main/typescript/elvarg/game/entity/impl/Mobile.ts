import { ActorPresentation } from '../../model/ActorPresentation';
import { lazyRequire } from "../../../util/LazyRequire";
import { Entity } from "../Entity";
import { getSequenceForcedPriority } from "../../cache/NpcAnimationScanner";
import { Sound } from "../../Sound";
import type { CombatType } from "../../content/combat/CombatType";
import { HitDamage } from "../../content/combat/hit/HitDamage";
import { HitMask } from "../../content/combat/hit/HitMask";
import type { PendingHit } from "../../content/combat/hit/PendingHit";
import type { NPC } from "./npc/NPC";
import type { Player } from "./player/Player";
import type { Combat } from "../../content/combat/Combat";
import { Animation } from "../../model/Animation";
import { Direction } from "../../model/Direction";
import { Flag } from "../../model/Flag";
import { Graphic } from "../../model/Graphic";
import { Location } from "../../model/Location";
import { UpdateFlag } from "../../model/UpdateFlag";
import type { MovementQueue } from "../../model/movement/MovementQueue";
import { Task } from "../../task/Task";
import { TaskManager } from "../../task/TaskManager";
import { Stopwatch } from "../../../util/Stopwatch";
import { TimerRepository } from "../../../util/timers/TimerRepository";
import { Misc } from "../../../util/Misc";
import type { Area } from "../../model/areas/Area";
import type { Boundary } from "../../model/Boundary";

const getPlayerCtor = lazyRequire(() =>
  require("./player/Player").Player as typeof import("./player/Player").Player);
const getNpcCtor = lazyRequire(() =>
  require("./npc/NPC").NPC as typeof import("./npc/NPC").NPC);
const getCombatCtor = lazyRequire(() =>
  require("../../content/combat/Combat").Combat as typeof import("../../content/combat/Combat").Combat);
const getMovementQueueCtor = lazyRequire(() =>
  require("../../model/movement/MovementQueue").MovementQueue as typeof import("../../model/movement/MovementQueue").MovementQueue);
const getRegionManager = lazyRequire(() =>
  require("../../collision/RegionManager").RegionManager as typeof import("../../collision/RegionManager").RegionManager);
const getWorld = lazyRequire(() =>
  require("../../World").World as typeof import("../../World").World);
const getPlayerRights = lazyRequire(() =>
  require("../../model/rights/PlayerRights").PlayerRights as typeof import("../../model/rights/PlayerRights").PlayerRights);
// Not cached: tests reload PluginManager through require.cache, and this runs once per hit, not per check.
const getPluginManager = () =>
  require("../../../plugins/PluginManager").PluginManager as typeof import("../../../plugins/PluginManager").PluginManager;

class MobileTask extends Task {
    constructor(ticks: number, private readonly execFunc: Function) {
        super(ticks, false);
    }
    execute(): void {
        this.execFunc();
        this.stop()
    }

}

/** An actor tint: cycles from now, HSL (-1 keeps the model's own) and how strongly (0-255). */
/** Set (true) on a developer who takes damage and loses items on death after all; ::mortal toggles it. Not saved. */
export const MORTAL_DEVELOPER_ATTRIBUTE = "dev:mortal";

/** A mobile's own clipping on some tiles (see Mobile.setClipOverlay). */
export interface ClipOverlay {
    hasClip(location: Location): boolean;
    getClip(location: Location): number;
}

export type ActorTint = {
    startCycle: number;
    endCycle: number;
    hue: number;
    saturation: number;
    lightness: number;
    weight: number;
};

export const ACTOR_TINT_NONE: ActorTint = { startCycle: 0, endCycle: 0, hue: -1, saturation: -1, lightness: -1, weight: 0 };

export abstract class Mobile extends Entity {
    private index: number;
    public lastKnownRegion: Location;
    private timers = new TimerRepository();
    private combat: Combat;
    private movementQueue: MovementQueue;
    public forcedChat: string;
    public walkingDirection: Direction = Direction.NONE;
    public runningDirection: Direction = Direction.NONE;
    /**
     * The last compass direction this actor actually faced or stepped in. Unlike
     * walkingDirection/runningDirection this survives resetUpdating(), so a later tick can
     * inspect facing without a face packet being sent. Unknown until a face target or
     * movement supplies one; no Player spawn direction is established by the server.
     */
    private facingDirection: Direction = Direction.NONE;
    private facingAngle = 0;
    private lastCombat = new Stopwatch();
    public updateFlag = new UpdateFlag();
    public positionToFace: Location;
    public animation: Animation;
    /** Retained after sync so delayed cleanup can identify the last accepted animation. */
    private animationGeneration = 0;
    private lastAppliedAnimation: Animation | null = null;
    public graphic: Graphic;
    private following: Mobile;
    /**
     * Increments on every moveTo/smartMove. A follower records the leader's counter when the
     * follow starts, so a teleport (including a change of plane) ends the chase instead of the
     * follower pathing to wherever the leader landed.
     */
    private teleportSerial = 0;
    private followedTeleportSerial = -1;

    private attributes: Map<Object, Object> | null = null;

    public getAttribute(name: Object) {
        return this.attributes?.get(name);
    }
    /** Whether the attribute was ever set, to undefined included. */
    public hasAttribute(name: Object): boolean {
        return this.attributes?.has(name) ?? false;
    }
    setAttribute(name: any, object: any) {
        (this.attributes ??= new Map()).set(name, object);
    }
    /*
     * Fields
     */
    interactingMobile: any;
    /** Bumped by every setMobileInteraction, so a delayed clear can tell it was overtaken. */
    private interactionGeneration = 0;
    /** forceMobileInteraction resends the facing even when the target has not changed this tick. */
    private forceInteractionUpdate = false;
    npcTransformationId = -1;
    poisonDamage: number = 0;
    /**
     * True when the current affliction is venom rather than ordinary
     * poison. Venom uses a different damage curve (see CombatPoisonEffect):
     * it starts low and escalates over time instead of decaying, and
     * doesn't expire on its own.
     */
    private venomed = false;
    private lastVenomDamage: number | undefined;
    private venomGeneration = 0;
    // Allocated on first use: most actors never touch prayers.
    private prayerActive: boolean[] | null = null;
    resetMovementQueue = false;
    needsPlacement = false;
    untargetable = false;
    hasVengeance = false;
    specialPercentage = 100;
    specialActivated = false;
    recoveringSpecialAttack = false;
    isTeleporting = false;
    /** Every hitsplat shown this tick, in the order the hits landed. */
    private readonly tickHits: HitDamage[] = [];

    private registred: boolean

    constructor(position: Location) {
        super(position);
        // Ensure we always have a baseline region; movement/updates rely on this.
        this.lastKnownRegion = position.clone();
        this.combat = new (getCombatCtor())(this);
        this.movementQueue = new (getMovementQueueCtor())(this);
    }

    public abstract onAdd(): void;

    public abstract onRemove(): void;

    public abstract manipulateHit(hit: PendingHit): PendingHit;

    /**
     * Clipping this mobile alone walks by, over its private area's (or the map's) on the tiles the overlay claims: a
     * quest bridge whose repaired rungs only this player may stand on. Only movement and route finding read it;
     * visibility, drops and areas are untouched.
     */
    private clipOverlay: ClipOverlay | null = null;

    public setClipOverlay(overlay: ClipOverlay | null): void {
        this.clipOverlay = overlay;
    }

    public getClipOverlay(): ClipOverlay | null {
        return this.clipOverlay;
    }

    /**
     * What movement and route finding look clipping up in: the private area, with a player's own objects over it (those
     * hidden from or shown to them alone, RegionManager.playerObjectLayer), and the clip overlay over that when there is one.
     * RegionManager.getClipping reads only hasClip/getClip from it.
     */
    public getWalkClipArea(): any {
        const privateArea = this.getPrivateArea();
        const area = getRegionManager().playerObjectLayer(this, privateArea) ?? privateArea;
        const overlay = this.clipOverlay;
        if (!overlay) return area;
        return {
            hasClip: (location: Location) => overlay.hasClip(location) || (area?.hasClip?.(location) ?? false),
            getClip: (location: Location) => overlay.hasClip(location) ? overlay.getClip(location) : area?.getClip?.(location) ?? 0,
        };
    }

    public override setArea(area: Area): void {
        const previousPrivateArea = this.getPrivateArea();
        super.setArea(area);
        if (this.isPlayer() && this.isRegistered() && previousPrivateArea !== this.getPrivateArea()) {
            getWorld().onPlayerAreaChanged(this.getAsPlayer(), previousPrivateArea);
        }
    }

    public override setLocation(location: Location): Mobile {
        const previousLocation = this.getLocation();
        super.setLocation(location);
        if (this.isNpc() && this.isRegistered() && !previousLocation.equals(location)) {
            getWorld().onNpcMoved(this.getAsNpc(), previousLocation, location);
        } else if (this.isPlayer() && this.isRegistered() && !previousLocation.equals(location)) {
            getWorld().onPlayerMoved(this.getAsPlayer(), previousLocation, location);
        }
        return this;
    }

    /**
     * Called before any teleport (moveTo, smartMove, smartMoves) moves an actor, so systems
     * such as sailing can react to every teleport source in one place.
     */
    private static readonly teleportListeners: Array<(mobile: Mobile, target: Location) => void> = [];

    public static onBeforeTeleport(listener: (mobile: Mobile, target: Location) => void): void {
        Mobile.teleportListeners.push(listener);
    }

    private notifyTeleport(target: Location): void {
        this.teleportSerial++;
        const following = this.getFollowing();
        if (this.isPlayer() && following) {
            this.setFollowing(null);
            if (this.getInteractingMobile() === following) this.setMobileInteraction(null);
            if (this.getPositionToFace()?.equals(following.getLocation())) this.setPositionToFace(null);
        }
        for (const listener of Mobile.teleportListeners) listener(this, target);
        if (this.isPlayer()) this.getAsPlayer().getPacketSender?.()?.closeChatboxQuestion?.();
    }

    /**
     * Teleports the character to a target location
     *
     * @param teleportTarget
     * @return
     */
    public moveTo(teleportTarget: Location): Mobile {
        this.notifyTeleport(teleportTarget);
        this.getMovementQueue().reset();
        try {
            this.setLocation(teleportTarget.clone());
        } finally {
            // Also when the move fails after the tile changed: without the placement the client is never told of it.
            this.setNeedsPlacement(true);
            this.setResetMovementQueue(true);
            this.setMobileInteraction(null);
            if (this.isPlayer()) {
                this.getMovementQueue().handleRegionChange();
            }
        }
        return this;
    }

    smartMove(location: Location, radius: number): Mobile {
        let chosen: Location | null = null;
        let requestedX: number = location.x;
        let requestedY: number = location.y;
        let height: number = location.z;

        while (true) {
            let randomX: number = Misc.random(requestedX - radius, requestedX + radius);
            let randomY: number = Misc.random(requestedY - radius, requestedY + radius);
            let randomLocation: Location = new Location(randomX, randomY, height);

            if (!getRegionManager().blocked(randomLocation, null)) {
                chosen = randomLocation;
                break;
            }
        }

        this.notifyTeleport(chosen);
        this.getMovementQueue().reset();
        this.setLocation(chosen.clone());
        this.setNeedsPlacement(true);
        this.setResetMovementQueue(true);
        this.setMobileInteraction(null);
        if (this.isPlayer()) {
            this.movementQueue.handleRegionChange();
        }

        return this;
    }

    public smartMoves(bounds: Boundary): Mobile {
        let chosen: Location | null = null;
        const height = bounds.height;
        while (true) {
            const randomX = Misc.random(bounds.getX(), bounds.getX2());
            const randomY = Misc.random(bounds.getY(), bounds.getY2());
            const randomLocation = new Location(randomX, randomY, height);
            if (!getRegionManager().blocked(randomLocation, null)) {
                chosen = randomLocation;
                break;
            }
        }
        this.notifyTeleport(chosen);
        this.getMovementQueue().reset();
        this.setLocation(chosen.clone());
        this.setNeedsPlacement(true);
        this.setResetMovementQueue(true);
        this.setMobileInteraction(null);
        if (this.isPlayer()) {
            this.getMovementQueue().handleRegionChange();
        }
        return this;
    }

    /**
     * Resets all flags related to updating.
     */
    resetUpdating() {
        this.getUpdateFlag().reset();
        this.tickHits.length = 0;
        this.walkingDirection = Direction.NONE;
        this.runningDirection = Direction.NONE;
        this.needsPlacement = false;
        this.resetMovementQueue = false;
        this.forcedChat = null;
        this.animation = null;
        this.graphic = null;
        this.slotGraphics?.clear();
        this.displayedHealth = null;
        this.healthBarHidden = false;
        this.healthBarShown = false;
        this.tintState = null;
        this.forceInteractionUpdate = false;
    }

    /** This tick's tint (OSRS actor tinting), sent with the update and cleared after it. */
    private tintState: ActorTint | null = null;

    /**
     * Tints the actor's model towards an HSL colour over client cycles (OSRS tinting): `weight`
     * is how strongly, 0-255. `ActorTint.NONE` takes a tint away.
     */
    tint(tint: ActorTint): void {
        this.tintState = tint;
    }

    getTint(): ActorTint | null {
        return this.tintState;
    }

    /** What the health bar shows with this tick's hits, when it is not the actor's hitpoints. */
    private displayedHealth: { current: number; max: number; bar?: { id: number; width: number } } | null = null;
    /** This tick's hits go out without a health bar (`showHitsplat(..., false)`). */
    private healthBarHidden = false;
    /** The health bar goes out this tick even without a hit (`showHealthBar`). */
    private healthBarShown = false;
    /** The actor shows no hitpoints bar at all (`setHealthBarVisible(false)`), whatever hits it. */
    private healthBarVisible = true;

    /**
     * Shows a hitsplat that changes nothing - a meter other than hitpoints, such as the
     * Wintertodt's cold on the warmth meter. `splat` is the cache hitsplat for the target and
     * for everyone else; null uses the normal hitmask, source and max-hit rules. `health`, when
     * given, is what the health bar shows with it, and `false` sends the splat with no health bar.
     */
    showHitsplat(
        damage: number,
        splat: { mine: number; others: number } | null,
        health?: { current: number; max: number; bar?: { id: number; width: number } } | false,
        source?: Mobile | null,
        maxHit?: number,
    ): void {
        const hit = new HitDamage(Math.max(0, Math.trunc(damage)), HitMask.RED);
        if (splat) hit.setSplatTypes(splat.mine, splat.others);
        if (source) hit.setSource(source);
        if (maxHit != null) hit.setRolledMaximum(maxHit);
        this.addTickHit(hit);
        if (health === false) this.healthBarHidden = true;
        else if (health) this.displayedHealth = health;
    }

    isHealthBarHidden(): boolean {
        return this.healthBarHidden;
    }

    /**
     * Sends the health bar with this tick's update though nothing hit the actor: its hitpoints
     * changed some other way (a pool of hitpoints shared with another NPC).
     */
    showHealthBar(): void {
        this.healthBarShown = true;
        this.getUpdateFlag().flag(Flag.HIT);
    }

    isHealthBarShown(): boolean {
        return this.healthBarShown;
    }

    /**
     * Whether this actor shows a hitpoints bar over its head at all, before any hit: a boss whose
     * health is the interface HUD's takes every splat with no bar over its head (the Wardens' core).
     * Bars sent on their own (`setHealthBar`, `showHeadbar`) are drawn separately and keep working;
     * `removeHeadbar` takes one away.
     */
    setHealthBarVisible(visible: boolean): void {
        this.healthBarVisible = visible !== false;
    }

    isHealthBarVisible(): boolean {
        return this.healthBarVisible;
    }

    getDisplayedHealth(): { current: number; max: number; bar?: { id: number; width: number } } | null {
        return this.displayedHealth;
    }

    /**
     * What the health bar shows with this tick's hits instead of the actor's hitpoints (a
     * shield's points on the shield's bar).
     */
    setDisplayedHealth(health: { current: number; max: number; bar?: { id: number; width: number } } | null): Mobile {
        this.displayedHealth = health;
        return this;
    }

    forceChat(message: string): Mobile {
        this.setForcedChat(message);
        this.getUpdateFlag().flag(Flag.FORCED_CHAT);
        return this;
    }

    setMobileInteraction(mobile: Mobile | null): Mobile {
        this.updateFacingDirection(this.interactingMobile?.getLocation());
        this.interactingMobile = mobile;
        this.interactionGeneration++;
        this.updateFacingDirection(mobile?.getLocation());
        this.getUpdateFlag().flag(Flag.ENTITY_INTERACTION);
        return this;
    }

    /**
     * Like setMobileInteraction, but always flags the entity-facing update. The wire block is
     * change-deduped, so setting the same interaction again sends nothing even when the client
     * was last told to face a tile (an NPC special that turns the boss and then returns it to
     * the player, rsprox 243: the Leviathan's lightning barrage).
     */
    forceMobileInteraction(mobile: Mobile | null): Mobile {
        this.setMobileInteraction(mobile);
        this.forceInteractionUpdate = true;
        return this;
    }

    getForcedInteractionUpdate(): boolean {
        return this.forceInteractionUpdate;
    }

    /**
     * Turns to `target` and lets go the next tick, as live answers a click it refuses: a frozen
     * player told "I can't reach that!" faces the NPC or player on the click tick and clears it
     * on the next (rsprox 2238 OpPlayer, 3391 OpNpc). Anything that sets an interaction in
     * between keeps its own.
     */
    faceMobileBriefly(target: Mobile): void {
        this.setMobileInteraction(target);
        const generation = this.interactionGeneration;
        TaskManager.submit(new MobileTask(1, () => {
            if (this.interactionGeneration === generation) this.setMobileInteraction(null);
        }));
    }

    /**
     * Fixes the turn on `target`'s tile one tick from now and lets go of the interaction, as live
     * does once a click on an NPC has done its work (a shop or the bank opened): the face-the-NPC
     * block of the click is followed a tick later by one fixed angle, so the player no longer
     * follows the NPC when it walks off, even after the interface closes (docs/npc-click-facing.md).
     * The gateway has a single facing block per tick, so the angle and the reset travel as one
     * angle. Anything that sets an interaction in between keeps its own.
     */
    settleFacingOn(target: Mobile): void {
        const generation = this.interactionGeneration;
        TaskManager.submit(new MobileTask(1, () => {
            if (this.interactionGeneration !== generation || this.interactingMobile !== target) return;
            const tile = target.getLocation();
            this.setMobileInteraction(null);
            this.forcePositionToFace(new Location(tile.getX(), tile.getY(), tile.getZ()));
        }));
    }

    /**
     * A shop or the bank opening while this actor is turned to an NPC, whether from the NPC's own
     * option (Trade, Bank) or from the end of its Talk-to, settles the turn on that NPC's tile
     * (settleFacingOn). An NPC the actor is fighting keeps the interaction.
     */
    settleFacingOnInteractingNpc(): void {
        const npc = this.interactingMobile;
        if (!npc?.isNpc() || this.getCombat().getTarget() === npc) return;
        this.settleFacingOn(npc);
    }

    performAnimation(animation: Animation | string | number, ignoreCachePriority = false) {
        if (typeof animation === "string" || typeof animation === "number") animation = new Animation(animation);
        if (animation == null) {
            return;
        }
        if (animation.getId() >= 0 && animation.getId() !== Animation.DEFAULT_RESET_ANIMATION.getId()) {
            const replacementId = ActorPresentation.for(this)?.animation;
            if (replacementId !== undefined) {
                const replacement = new Animation(replacementId, animation.getPriority());
                replacement.delay = animation.getDelay();
                animation = replacement;
            }
        }
        if (this.animation != null && animation != null) {
            if (this.animation.getPriority() > animation.getPriority()) {
                return;
            }
            // Two on one tick at the same priority: the cache's interrupt priority decides, as the
            // client does for one already playing, so a block never replaces this tick's swing.
            // The reset marker is not a sequence the cache has a config for, so it has nothing to
            // arbitrate with: content that asks for one (a teleport, a death) means to stop what
            // plays, and the stall measured from the swing it clears ends with it.
            if (!ignoreCachePriority && this.animation.getPriority() === animation.getPriority() && animation.getId() >= 0 &&
                animation.getId() !== Animation.DEFAULT_RESET_ANIMATION.getId() &&
                this.animation.getId() >= 0 &&
                getSequenceForcedPriority(animation.getId()) < getSequenceForcedPriority(this.animation.getId())) {
                return;
            }
        }
        this.animation = animation;
        this.lastAppliedAnimation = animation;
        this.animationGeneration++;
        this.getUpdateFlag().flag(Flag.ANIMATION);
    }

    performGraphic(graphic: Graphic | string | number) {
        if (typeof graphic === "string" || typeof graphic === "number") graphic = new Graphic(graphic);
        if (this.isGraphicHandledByPresentation(graphic, 0)) return;
        if (this.graphic != null && graphic != null) {
            if (this.graphic.getPriority() > graphic.getPriority()) {
                return;
            }
        }

        this.graphic = graphic;
        this.getUpdateFlag().flag(Flag.GRAPHIC);
    }

    /** This tick's graphics in spotanim slots other than 0; null clears a slot. */
    private static readonly NO_SLOT_GRAPHICS: ReadonlyMap<number, Graphic | null> = new Map();
    private slotGraphics: Map<number, Graphic | null> | null = null;

    /**
     * Plays a graphic in one of the actor's spotanim slots, which show at once - a Manticore's
     * three charged orbs, say. Slot 0 is performGraphic's; a null graphic clears the slot.
     */
    performGraphicInSlot(slot: number, graphic: Graphic | null): void {
        const index = Math.trunc(slot) & 0xff;
        if (index === 0) {
            if (graphic) this.performGraphic(graphic);
            return;
        }
        if (this.isGraphicHandledByPresentation(graphic, slot)) return;
        (this.slotGraphics ??= new Map()).set(index, graphic);
        this.getUpdateFlag().flag(Flag.GRAPHIC);
    }

    private isGraphicHandledByPresentation(graphic: Graphic | null, slot: number): boolean {
        const look = ActorPresentation.for(this);
        if (!look || graphic == null || graphic.getId() < 0) return false;
        return Boolean(look.onGraphic?.(graphic, slot) || look.suppressGraphics);
    }

    /**
     * Takes back a graphic queued this tick in a slot other than 0, so none is sent there: a boss's
     * per-tick charge graphic on the tick a hit (processed after plugin tasks) cancels the charge.
     */
    withdrawGraphicInSlot(slot: number): void {
        this.slotGraphics?.delete(Math.trunc(slot) & 0xff);
    }

    getSlotGraphics(): ReadonlyMap<number, Graphic | null> {
        return this.slotGraphics ?? Mobile.NO_SLOT_GRAPHICS;
    }

    delayedAnimation(animation: Animation, ticks: number) {
        TaskManager.submit(new MobileTask(ticks, () => {
            this.performAnimation(animation);
        }));
    }

    delayedGraphic(graphic: Graphic, ticks: number) {
        TaskManager.submit(new MobileTask(ticks, () => { this.performGraphic(graphic) }));
    }

    boundaryTiles(): Location[] {
        const size: number = this.getSize();
        const tiles: Location[] = new Array(size * size);
        let index = 0;
        for (let x = 0; x < size; x++) {
            for (let y = 0; y < size; y++) {
                tiles[index++] = this.getLocation().transform(x, y);
            }
        }
        return tiles;
    }

    outterTiles(): Location[] {
        const size = this.getSize();
        const tiles: Location[] = new Array(size * 4);
        let index = 0;
        for (let x = 0; x < size; x++) {
            tiles[index++] = this.getLocation().transform(x, -1);
            tiles[index++] = this.getLocation().transform(x, size);
        }
        for (let y = 0; y < size; y++) {
            tiles[index++] = this.getLocation().transform(-1, y);
            tiles[index++] = this.getLocation().transform(size, y);
        }
        return tiles;
    }

    tiles(): Location[] {
        const size = this.getSize();
        const tiles: Location[] = new Array(size * size);
        let index = 0;
        for (let x = 0; x < size; x++) {
            for (let y = 0; y < size; y++) {
                tiles[index++] = this.getLocation().transform(x, y);
            }
        }
        return tiles;
    }

    calculateDistance(to: Mobile): number {
        const tiles = this.tiles();
        const otherTiles = to.tiles();
        return Location.calculateDistance(tiles, otherTiles);
    }

    useProjectileClipping(): boolean {
        return true;
    }

    public abstract appendDeath(): void;

    public heal(damage: number): void { };

    public getHitpointsAfterPendingDamage(): number {
        return this.getHitpoints() - this.getCombat().getHitQueue().getAccumulatedDamage();
    }

    public abstract getHitpoints(): number;

    public abstract setHitpoints(hitpoints: number): Mobile;

    public abstract getBaseAttack(type: CombatType): number;

    public abstract getBaseDefence(type: CombatType): number;

    public abstract getBaseAttackSpeed(): number;

    /** The animation for an attack, on `target` where it matters (players animate some attacks on NPCs differently). */
    public abstract getAttackAnim(target?: Mobile): number;

    public abstract getAttackSound(): Sound | null;

    public abstract getBlockAnim(): number;

    /*
     * Getters and setters Also contains methods.
     */

    isTeleportingReturn(): boolean {
        return this.isTeleporting;
    }

    setTeleporting(isTeleporting: boolean) {
        this.isTeleporting = isTeleporting;
    }

    getGraphic(): Graphic {
        return this.graphic;
    }

    getAnimation(): Animation {
        return this.animation;
    }

    /** Sync clears the outgoing update. Match the exact request, even across ticks. */
    isLastAppliedAnimation(request: Animation): boolean {
        return this.lastAppliedAnimation === request;
    }

    getAnimationGeneration(): number {
        return this.animationGeneration;
    }

    /**
     * @return the lastCombat
     */
    getLastCombat(): Stopwatch {
        return this.lastCombat;
    }

    getPoisonDamage(): number {
        return this.poisonDamage;
    }

    setPoisonDamage(poisonDamage: number) {
        if (poisonDamage <= 0 && this.poisonDamage > 0) this.venomGeneration++;
        this.poisonDamage = poisonDamage;
        if (poisonDamage <= 0) this.lastVenomDamage = undefined;
    }
    isPoisoned(): boolean {
        return this.poisonDamage > 0;
    }

    isVenomed(): boolean {
        return this.venomed && this.poisonDamage > 0;
    }

    setVenomed(venomed: boolean) {
        if (this.venomed !== venomed) this.venomGeneration++;
        this.venomed = venomed;
        if (!venomed) this.lastVenomDamage = undefined;
    }

    getLastVenomDamage(): number | undefined {
        return this.lastVenomDamage;
    }

    getVenomGeneration(): number {
        return this.venomGeneration;
    }

    setLastVenomDamage(damage: number | undefined): void {
        this.lastVenomDamage = Number.isFinite(damage) && damage > 0
            ? Math.min(20, Math.floor(damage)) : undefined;
    }

    getPositionToFace(): Location {
        return this.positionToFace;
    }

    /**
     * The current 8-way compass direction; not the client's 0..2047 rotation. An active
     * interaction target overrides the last walk/face heading while it is on another tile.
     */
    getFacingDirection(): Direction {
        const interactionDirection = this.targetFacingDirection(this.interactingMobile);
        return interactionDirection !== Direction.NONE ? interactionDirection : this.facingDirection;
    }

    /** Current client rotation for an observer who did not see the original turn or step. */
    getFacingAngle(): number {
        const target = this.interactingMobile?.getLocation();
        if (target) {
            const from = this.getLocation();
            const dx = target.getX() - from.getX();
            const dy = target.getY() - from.getY();
            if (dx !== 0 || dy !== 0) return Direction.angleFromDeltas(dx, dy);
        }
        return this.facingAngle;
    }

    private directionTo(x: number, y: number): Direction {
        return Direction.fromDeltas(x - this.getLocation().getX(), y - this.getLocation().getY());
    }

    private targetFacingDirection(target: Mobile | null): Direction {
        const targetLocation = target?.getLocation();
        return targetLocation == null
            ? Direction.NONE
            : this.directionTo(targetLocation.getX(), targetLocation.getY());
    }

    private updateFacingDirection(target: Location | null | undefined): void {
        if (target == null) return;
        const from = this.getLocation();
        const dx = target.getX() - from.getX();
        const dy = target.getY() - from.getY();
        if (dx === 0 && dy === 0) return;
        this.facingDirection = Direction.fromDeltas(dx, dy);
        this.facingAngle = Direction.angleFromDeltas(dx, dy);
    }

    setPositionToFace(positionToFace: Location): Mobile {
        const current = this.positionToFace;
        if (current === positionToFace) {
            return this;
        }
        if (
            current != null &&
            positionToFace != null &&
            current.getX() === positionToFace.getX() &&
            current.getY() === positionToFace.getY() &&
            current.getZ() === positionToFace.getZ()
        ) {
            return this;
        }
        if (current == null && positionToFace == null) {
            return this;
        }
        this.updateFacingDirection(positionToFace);
        this.positionToFace = positionToFace;
        this.getUpdateFlag().flag(Flag.FACE_POSITION);
        return this;
    }

    /**
     * Like setPositionToFace, but always flags the face update. The field can already
     * hold the target while the client still shows another direction (walking turned
     * it), so the same-coordinate short-circuit would skip the packet and leave bots
     * facing their last walk direction.
     */
    forcePositionToFace(positionToFace: Location): Mobile {
        this.updateFacingDirection(positionToFace);
        this.positionToFace = positionToFace;
        this.getUpdateFlag().flag(Flag.FACE_POSITION);
        return this;
    }

    setPositionToFaceCoordinates(x: number, y: number, z: number): Mobile {
        const current = this.positionToFace;
        if (
            current != null &&
            current.getX() === x &&
            current.getY() === y &&
            current.getZ() === z
        ) {
            return this;
        }
        const target = new Location(x, y, z);
        this.updateFacingDirection(target);
        this.positionToFace = target;
        this.getUpdateFlag().flag(Flag.FACE_POSITION);
        return this;
    }

    getUpdateFlag(): UpdateFlag {
        return this.updateFlag;
    }

    getMovementQueue(): MovementQueue {
        return this.movementQueue;
    }

    getCombat(): Combat {
        return this.combat;
    }

    getInteractingMobile(): Mobile {
        return this.interactingMobile;
    }

    setDirection(direction: Direction) {
        this.setPositionToFace(this.getLocation().clone().add(direction.getX(), direction.getY()));
    }

    getForcedChat(): string {
        return this.forcedChat;
    }

    setForcedChat(forcedChat: string): Mobile {
        this.forcedChat = forcedChat;
        return this;
    }

    getPrayerActive(): boolean[] {
        return this.prayerActive ??= new Array<boolean>(30);
    }
    setPrayerActives(prayerActive: boolean[]): Mobile {
        this.prayerActive = prayerActive;
        return this;
    }

    setPrayerActive(id: number, prayerActive: boolean): Mobile {
        this.getPrayerActive()[id] = prayerActive;
        return this;
    }

    getNpcTransformationId(): number {
        return this.npcTransformationId;
    }

    setNpcTransformationId(npcTransformationId: number): Mobile {
        this.npcTransformationId = npcTransformationId;
        this.getUpdateFlag().flag(Flag.APPEARANCE);
        return this;
    }

    decrementHealth(hit: HitDamage): HitDamage {
        hit.setHealthLost(0);
        if (this.getHitpoints() <= 0) {
            hit.setDamage(0);
            return hit;
        }
        if (this.isNpc() && this.getAsNpc().isTakingNoDamage?.() && !hit.isCounted?.()) {
            hit.setDamage(0);
            return hit;
        }
        // A boss whose HP is a timer shows every hit but keeps its HP. "combat:locked-damage" { target, hit } is for
        // one whose health is kept elsewhere (the Moons of Peril): damage that is no attack passes no other hook.
        if (this.isNpc() && this.getAsNpc().isHitpointsLocked?.()) {
            if (hit.getDamage() < 0) hit.setDamage(0);
            getPluginManager().emitCustomEvent("combat:locked-damage", { target: this, hit });
            return hit;
        }
        // Final damage includes direct hits (poison, recoil, scripted hazards) as well as
        // ordinary combat impacts. Plugins mutate the HitDamage before the HP cap.
        getPluginManager().emitCustomEvent("combat:damage-apply", { target: this, hit });
        const PlayerRights = getPlayerRights();
        // Developers take no damage unless they turned it on (::mortal, for this session).
        const protectedDeveloper =
          this.isPlayer() &&
          this.getAsPlayer()?.getRights?.() === PlayerRights.DEVELOPER &&
          this.getAttribute?.(MORTAL_DEVELOPER_ATTRIBUTE) !== true;
        if (hit.getDamage() > this.getHitpoints())
            // Clamp overkill to an integer: HitDamage floors its damage, so passing a legacy
            // fractional HP (0.5) here turned the killing hit into 0 and left the target alive.
            hit.setDamage(Math.max(1, Math.ceil(this.getHitpoints())));
        if (hit.getDamage() < 0)
            hit.setDamage(0);
        if (protectedDeveloper) {
            return hit;
        }
        let outcome = this.getHitpoints() - hit.getDamage();
        if (outcome < 0)
            outcome = 0;
        hit.setHealthLost(this.getHitpoints() - outcome);
        const source = hit.getSource();
        if (this.isNpc() && hit.getHealthLost() > 0 && source && source !== this) this.getCombat().getLastDamage().reset();
        // Reflections land separately from the attack, sometimes after their source died.
        if (hit.isReflected() && source && source !== this && hit.getHealthLost() > 0) {
            if (this.isNpc()) {
                // Such a hit never takes a single-way NPC from the player fighting it, and a
                // dead or logged-out source tags nobody. While another attacker is held its
                // PJ clock is left alone: restarting it would keep an absent fighter's tag alive.
                const combat = this.getCombat();
                const attacker = combat.getAttacker();
                const sourceLive = source.isRegistered() && source.getHitpoints() > 0;
                if (sourceLive && (attacker == null || attacker === source)) combat.setUnderAttack(source);
                else if (attacker == null) combat.getLastAttack().reset();
            }
            // A reflection credits its source against another player (PvP kill credit). Against
            // an NPC it credits nobody unless the hit says it counts — a monster killed by a
            // ring of recoil alone drops nothing (Wiki: Ring of recoil), while a League's Thorns
            // damage does count as the wearer's damage. Without that, a thorns kill left the
            // NPC with no damage-map entry and went to nobody: no kill, no Slayer count or XP,
            // no loot. `addDamage` ignores a non-player source, so an NPC's reflection credits
            // nothing either way.
            if (source.isPlayer() && (this.isPlayer() || hit.creditsItsSource()))
                this.getCombat().addDamage(source, hit.getHealthLost());
        } else if (hit.creditsItsSource() && source?.isPlayer() && source !== this && hit.getHealthLost() > 0) {
            // Damage queued by itself that says it counts (HitDamage.markCreditsSource). Here and not in the hit's
            // onApplied, since a player who dies of it has their killer read in setHitpoints below.
            this.getCombat().addDamage(source, hit.getHealthLost());
        }
        this.setHitpoints(outcome);
        if (hit.getHealthLost() > 0) {
            getPluginManager().emitCustomEvent("combat:damage-applied", { target: this, hit });
        }
        // Every hit that reached the target, a 0 too, once what reacts to lost health has run.
        getPluginManager().emitCustomEvent("combat:hit-landed", { target: this, hit });
        return hit;
    }
    /**
     * Queues a hitsplat for this tick's update. Every hit is sent; the client keeps
     * four on screen and its hitsplat definitions decide which one a fifth replaces.
     */
    addTickHit(hit: HitDamage): void {
        this.tickHits.push(hit);
        this.getUpdateFlag().flag(Flag.HIT);
    }

    getTickHits(): readonly HitDamage[] {
        return this.tickHits;
    }

    getWalkingDirection(): Direction {
        return this.walkingDirection;
    }

    setWalkingDirection(walkDirection: Direction): void {
        this.walkingDirection = walkDirection;
        if (walkDirection != null && walkDirection.getId() >= 0) {
            this.facingDirection = walkDirection;
            this.facingAngle = walkDirection.clientAngle;
        }
    }

    getRunningDirection(): Direction {
        return this.runningDirection;
    }

    setRunningDirection(runDirection: Direction): void {
        this.runningDirection = runDirection;
        if (runDirection != null && runDirection.getId() >= 0) {
            this.facingDirection = runDirection;
            this.facingAngle = runDirection.clientAngle;
        }
    }
    isResetMovementQueue(): boolean {
        return this.resetMovementQueue;
    }

    setResetMovementQueue(resetMovementQueue: boolean): void {
        this.resetMovementQueue = resetMovementQueue;
    }

    isRegistered(): boolean {
        return this.registred;
    }

    setRegistered(registered: boolean): void {
        this.registred = registered;
    }

    isNeedsPlacement(): boolean {
        return this.needsPlacement;
    }

    setNeedsPlacement(needsPlacement: boolean): void {
        this.needsPlacement = needsPlacement;
        if (needsPlacement) {
            // The client drops its own destination flag when the local player is
            // placed, so the cached "already sent" value must not suppress a resend.
            this.getMovementQueue().invalidateDestinationFlagCache();
        }
    }

    public hasVengeanceReturn(): boolean {
        return this.hasVengeance;
    }
    setHasVengeance(hasVengeance: boolean): void {
        this.hasVengeance = hasVengeance;
    }

    isSpecialActivated(): boolean {
        return this.specialActivated;
    }

    setSpecialActivated(specialActivated: boolean): void {
        this.specialActivated = specialActivated;
    }

    getSpecialPercentage(): number {
        return this.specialPercentage;
    }

    setSpecialPercentage(specialPercentage: number): void {
        this.specialPercentage = specialPercentage;
    }

    decrementSpecialPercentage(drainAmount: number): void {
        this.specialPercentage -= drainAmount;

        if (this.specialPercentage < 0) {
            this.specialPercentage = 0;
        }
    }

    incrementSpecialPercentage(gainAmount: number): void {
        this.specialPercentage += gainAmount;

        if (this.specialPercentage > 100) {
            this.specialPercentage = 100;
        }
    }

    isRecoveringSpecialAttack(): boolean {
        return this.recoveringSpecialAttack;
    }

    setRecoveringSpecialAttack(recoveringSpecialAttack: boolean): void {
        this.recoveringSpecialAttack = recoveringSpecialAttack;
    }

    isUntargetable(): boolean {
        return this.untargetable;
    }

    setUntargetable(untargetable: boolean): void {
        this.untargetable = untargetable;
    }

    inDungeon(): boolean {
        return false;
    }

    getFollowing(): Mobile | null {
        return this.following;
    }

    setFollowing(following: Mobile | null): void {
        if (this.following === following) {
            return;
        }
        this.following = following;
        this.followedTeleportSerial = following?.getTeleportSerial?.() ?? -1;
    }

    getTeleportSerial(): number {
        return this.teleportSerial;
    }

    /** The leader's teleport counter when this actor started following it. */
    getFollowedTeleportSerial(): number {
        return this.followedTeleportSerial;
    }

    /** Updates the recorded leader teleport counter after a follower teleports with its leader. */
    syncFollowedTeleportSerial(following: Mobile): void {
        this.followedTeleportSerial = following.getTeleportSerial();
    }

    getCombatFollowing(): Mobile | null {
        return this.getCombat().getTarget();
    }

    setCombatFollowing(target: Mobile | null): void {
        const combat = this.getCombat();
        if (target == null) {
            if (combat.getTarget() != null) combat.reset();
        } else if (combat.getTarget() !== target) {
            combat.attack(target);
        }
    }

    getIndex(): number {
        return this.index;
    }

    setIndex(index: number): Mobile {
        this.index = index;
        return this;
    }

    getLastKnownRegion(): Location {
        return this.lastKnownRegion;
    }

    setLastKnownRegion(lastKnownRegion: Location): Mobile {
        this.lastKnownRegion = lastKnownRegion;
        return this;
    }

    getTimers(): TimerRepository {
        return this.timers;
    }

    isPlayer(): boolean {
        const PlayerCtor = getPlayerCtor();
        return typeof PlayerCtor === "function" && this instanceof PlayerCtor;
    }

    isPlayerBot(): boolean {
        return false;
    }

    isNpc(): boolean {
        const NpcCtor = getNpcCtor();
        return typeof NpcCtor === "function" && this instanceof NpcCtor;
    }

    getAsPlayer(): Player | null {
        if (!this.isPlayer()) {
            return null;
        }
        return (this as unknown as Player);
    }

    getAsPlayerBot(): any | null {
        return null;
    }

    getAsNpc(): NPC | null {
        if (!this.isNpc()) {
            return null;
        }
        return (this as unknown as NPC);
    }

    sendMessage(message: string): void {
        // A bot an administrator drives (::botcontrol) has their client, so it is told what a player is told.
        if (!this.isPlayer() || (this.getAsPlayer()?.isUnwatchedBot?.() ?? this.isPlayerBot())) {
            return;
        }

        this.getAsPlayer()?.getPacketSender()?.sendMessage(message);
    }
}
