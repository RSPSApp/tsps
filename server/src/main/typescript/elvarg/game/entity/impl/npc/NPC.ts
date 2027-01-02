import { Skill } from "../../../model/Skill";
import { CacheDefinitions } from "../../../cache/CacheDefinitions";
import { Mobile } from "../Mobile";
import { Sound } from "../../../Sound";
import { World } from "../../../World";
import { CombatFactory } from "../../../content/combat/CombatFactory";
import { HitQueue } from "../../../content/combat/hit/HitQueue";
import { CombatType } from "../../../content/combat/CombatType";
import { PendingHit } from "../../../content/combat/hit/PendingHit";
import { CombatMethod } from "../../../content/combat/method/CombatMethod";
import { NpcDefinition } from "../../../definition/NpcDefinition";
import { CoordinateState, NPCMovementCoordinator } from "./NPCMovementCoordinator";
import type { Player } from "../player/Player";
import { FacingDirection } from "../../../model/FacingDirection";
import { Direction } from "../../../model/Direction";
import { Ids } from "../../../model/Ids";
import { Location } from "../../../model/Location";
import { AreaManager } from "../../../model/areas/AreaManager";
import { TaskManager } from "../../../task/TaskManager";
import { NPCDeathTask } from "../../../task/impl/NPCDeathTask"
import { Wilderness } from "../../../content/wilderness/Wilderness";
import { MovementQueue } from "../../../model/movement/MovementQueue";
import { GameConstants } from "../../../GameConstants";
import { Animation } from "../../../model/Animation";
import { PluginManager } from "../../../../plugins/PluginManager";
import type { NpcSpawnLineage } from "./NpcSpawnLineage";
import { measuredRegenTicks } from "./NpcRegenRates";
import type { NpcTypeCustomisationView } from "../../../../net/protocol/ClientProtocol";

/**
 * A headbar besides the hitpoints one, for this tick's update: `fill` to `endFill` (in the
 * bar definition's width) over `duration` client cycles from `delay` cycles on, or `remove`.
 */
export type NpcHeadbar = { id: number; fill?: number; endFill?: number; duration?: number; delay?: number; remove?: boolean };

/**
 * A glide the client plays between two tiles (OSRS npc exact_move): from the tile the NPC left
 * to where it now stands, from `startCycles` to `endCycles` client cycles into the tick, facing
 * `angle` (0 south, 512 west, 1024 north, 1536 east). `endOffsetX`/`endOffsetY` move the tile the
 * glide ends on, from where the NPC stands: an NPC added on a tick glides one tile out as it
 * appears while its own tile stays put.
 */
export type NpcExactMove = {
    fromX: number;
    fromY: number;
    endOffsetX: number;
    endOffsetY: number;
    startCycles: number;
    endCycles: number;
    angle: number;
};


/**
 * A fade (OSRS npc transparency): the NPC's model goes from `from` to `to` (0 opaque, 255
 * invisible) between `startCycles` and `endCycles` client cycles into the tick, and stays at `to`.
 */
export type NpcTransparency = { startCycles: number; endCycles: number; from: number; to: number };

/** The base animation slots the npc update block carries (the client maps them to its movement set). */
export const BASE_ANIMATION_SLOT = { IDLE: 0, WALK: 1, TURN_LEFT: 2, TURN_RIGHT: 3 } as const;

export class NPC extends Mobile {
    private static sameLocation(a: Location | null | undefined, b: Location | null | undefined): boolean {
        if (a == null && b == null) {
            return true;
        }
        if (a == null || b == null) {
            return false;
        }
        return a.equals(b);
    }

    private static formatLocation(location: Location | null | undefined): string {
        if (location == null) {
            return "null";
        }
        return `${location.getX()},${location.getY()},${location.getZ()}`;
    }

    private interactingMobileForLog(): string {
        const interactingMobile = this.getInteractingMobile();
        if (interactingMobile == null) {
            return "none";
        }
        if (typeof interactingMobile.isPlayer === "function" && interactingMobile.isPlayer()) {
            const username = interactingMobile.getAsPlayer?.()?.getUsername?.() ?? "unknown";
            return `player:${username}#${interactingMobile.getIndex?.() ?? "?"}`;
        }
        if (typeof interactingMobile.isNpc === "function" && interactingMobile.isNpc()) {
            const npcId = interactingMobile.getAsNpc?.()?.getId?.() ?? "?";
            return `npc:${npcId}#${interactingMobile.getIndex?.() ?? "?"}`;
        }
        return "unknown";
    }

    private resolveFaceChangeReason(reason?: string): string {
        if (reason) {
            return reason;
        }
        const stack = new Error().stack;
        if (!stack) {
            return "unspecified";
        }
        const frames = stack
            .split("\n")
            .slice(1)
            .map((line) => line.trim())
            .filter((line) => !line.includes(".setPositionToFace") && !line.includes("resolveFaceChangeReason"));
        return frames[0] ?? "unspecified";
    }

    public setPositionToFace(positionToFace: Location, reason?: string): NPC {
        const previousFaceTarget = this.getPositionToFace?.() ?? null;
        super.setPositionToFace(positionToFace);
        if (!GameConstants.DEBUG_NPC_FACE_POSITION_CHANGES) {
            return this;
        }
        if (NPC.sameLocation(previousFaceTarget, positionToFace)) {
            return this;
        }
        const npcName = this.getCurrentDefinition()?.getName?.() ?? "unknown";
        const activeTarget = this.interactingMobileForLog();
        console.info(
            `[npc.face] idx=${this.getIndex()} id=${this.getId()} name=${npcName} npcLoc=${NPC.formatLocation(this.getLocation())} old=${NPC.formatLocation(previousFaceTarget)} new=${NPC.formatLocation(positionToFace)} target=${activeTarget} reason=${this.resolveFaceChangeReason(reason)}`
        );
        return this;
    }

    getSize(): number {
        return this.size();
    }
    private id: number;
    private movementCoordinator: NPCMovementCoordinator = new NPCMovementCoordinator(this);
    private hitpoints: number;
    private maxHitpointsOverride = -1;
    private combatOverride: { stats?: number[]; maxHit?: number; attackSpeed?: number } | null = null;
    private combatOverrideViews: Map<NpcDefinition, NpcDefinition> | null = null;
    /** Multiplies this NPC's attack and defence rolls (raid scaling); 1 leaves them alone. */
    private rollFactor = 1;
    private defenceRollFactor: number | null = null;
    private spawnPosition: Location;
    private headIcon = -1;
    private defenceBonusOverrides: Array<number | null> | null = null;
    /** This tick's glide, sent with the NPC's update and cleared after it. */
    private exactMoveState: NpcExactMove | null = null;
    private telejumped = false;
    /** This tick's in-view move was a plain teleport (no jump flag), which clients walk over. */
    private teleportedInView = false;
    /** This tick's telejump leaves the NPC in its fight (telejumpInFight). */
    private telejumpedInFight = false;
    /** This tick's headbars besides the hitpoints one, sent with the NPC's update and cleared after it. */
    private headbars: NpcHeadbar[] = [];
    /** This tick's fade, sent with the NPC's update and cleared after it. */
    private transparencyState: NpcTransparency | null = null;
    /** Its steps are sent as crawls (half walking speed on the client) rather than walks. */
    private crawling = false;
    /** A tile to turn to this tick (OSRS npc face coord), sent with the NPC's update and cleared after it. */
    private faceTileState: { x: number; y: number } | null = null;
    /**
     * A tile it keeps facing (OSRS npc face coord), sent again to each client that adds it, as
     * live does: a viewer who comes into range sees it turned too. Kept until cleared.
     */
    private heldFaceTileState: { x: number; y: number } | null = null;
    /**
     * A held facing (OSRS npc face angle), sent with every update while set so a viewer who
     * comes into range gets it too. The only way to turn an NPC whose turn speed is 0: the client
     * draws one at angle 0 when it is added.
     */
    private faceAngleState: { angle: number; instant: boolean } | null = null;
    /**
     * Body-model overrides (OSRS npc model customisation): slot -> replacement model id. Sent
     * with every update while set, so late viewers see it too; an empty list is a reset and
     * keeps being sent for a few ticks before the field clears.
     */
    private modelCustomisation: { slot: number; modelId: number }[] | undefined = undefined;
    private baseAnimations: { slot: number; seqId: number }[] | undefined = undefined;
    private baseAnimationsResetUntil = 0;
    private modelCustomisationResetUntil = 0;
    /**
     * This NPC's type as every viewer sees it (OSRS npc body customisation, name change and level
     * change): its whole model list, recolours, name and combat level. Sent like the model
     * customisation: with every update while set, then a reset ({}) for a few ticks.
     */
    private typeCustomisation: NpcTypeCustomisationView | undefined = undefined;
    private typeCustomisationResetUntil = 0;
    /** This one NPC's enabled menu options (live's `enabled_ops`); undefined: the type's own. */
    private enabledOps: number | undefined = undefined;
    private isDying: boolean;
    private owner: Player;
    private ownerOnly: boolean = false;
    /** What spawned this NPC; its respawn clones keep it. */
    private spawnLineage: NpcSpawnLineage | null = null;
    /** Held while this NPC is live, so no second one with the key can spawn. */
    private uniqueKey: string | null = null;
    private multiCombat: boolean = false;
    private visible: boolean = true;
    private face: FacingDirection = FacingDirection.SOUTH;
    private pet: boolean;
    private movementSteps = 1;
    private scriptedMovement: boolean = false;
    /** Held still by a player's dialogue: set by its first NPC line, as live's chatnpc does. */
    private heldByDialogue: Player | null = null;
    /** Hits show their damage but never lower this NPC's hitpoints (a boss whose HP is a timer). */
    private hitpointsLocked: boolean = false;
    /** Nothing hurts this NPC: what is rolled now is a 0 (a Jewelled Crab, Vasa Nistirio at a crystal). */
    private takesNoDamage: boolean = false;
    /** The headbar (healthbar config id and its width) shown over this NPC, when not the default. */
    private healthBarOverride: { id: number; width: number } | null = null;
    /** A plugin's own combat XP multiplier for this NPC, in place of getCombatXpMultiplier's default; null for none. */
    private combatXpMultiplier: number | null = null;
    private readonly drainedLevels = new Map<Skill, { level: number; cycle: number }>();
    private statDrainImmune = false;
    /** Optional encounter-owned minimum combat levels; the default remains zero. */
    private statMinimumLevels = new Map<Skill, number>();
    /** Encounter-owned raises to this NPC's base combat levels (a boss's enrage); the definition is untouched. */
    private maxLevelBoosts: Map<Skill, number> | null = null;
    private static readonly STAT_RESTORE_TICKS = 100;
    /** NPC turns since the last hitpoint regenerated (process()). */
    private hitpointRegenClock = 0;
    /** Ticks per level a drained stat, or a hitpoint, comes back; a boss can restore faster (the Corporeal Beast). */
    private statRestoreTicks = NPC.STAT_RESTORE_TICKS;
    /** The cycle regeneration was paused at (pauseRegeneration), or null while it runs. */
    private regenerationPausedAt: number | null = null;

    constructor(id: number, position: Location) {
        super(position)
        this.id = id;
        this.spawnPosition = position.clone();

        if (this.getDefinition() == null) {
            this.setHitpoints(this.hitpoints = 10);
        } else {
            this.setHitpoints(this.getDefinition().getHitpoints());
            // A monster with a measured regen interval (Greater Nechryael 5, lesser demon 20...);
            // an encounter plugin may still set its own after spawn.
            const measured = measuredRegenTicks(this.getDefinition().getName());
            if (measured !== undefined) this.statRestoreTicks = measured;
        }
    }
    private static NPC_IMPLEMENTATION_MAP: Map<number, any>;

    /**
     * Creates a new {@link NPC}.
     * @param id
     * @param location
     * @return
     */
    public static create(id: number, location: Location) {
        let implementationClass = NPC.NPC_IMPLEMENTATION_MAP?.get(id);
        if (implementationClass != null) {
            // If this NPC has been implemented by its own class, instantiate that first
            try {
                return new implementationClass(id, location);
            } catch (e) {
                console.log(e);
            }
        }

        return new NPC(id, location);
    }

    /**
     * Flag for an NPC outside entity collision (osrs-docs: Entity Collision, "excluded NPCs"): it
     * holds no NPC flag on the tiles it stands on, so other NPCs walk onto it, lowers none by
     * leaving, and neither another NPC nor a player stops it, nor the full flag
     * (docs/entity-collision.md).
     */
    public static readonly WALK_THROUGH_ENTITIES_FLAG = "movement:walk-through-entities";
    /**
     * Flag for an NPC that steps onto other NPCs but is otherwise ordinary: it still holds the NPC
     * flag on its own tiles and lowers it by leaving, and players still stop it (Scurrius over his
     * giant rats, docs/entity-collision.md).
     */
    public static readonly WALK_THROUGH_NPCS_FLAG = "movement:walk-through-npcs";
    /**
     * OSRS's "full" entity collision: players wait instead of stepping onto this NPC, and it stops
     * ordinary NPCs even once its NPC flag is lowered (barricades, the Agility Pyramid's blocks).
     */
    public static readonly BLOCKS_PLAYERS_FLAG = "movement:blocks-players";
    public static readonly BLOCKS_PROJECTILES_FLAG = "combat:blocks-projectiles";
    /**
     * An NPC that carries on with what it was doing while spoken to: it neither stops walking nor
     * turns to the player (live's drunk Skippy keeps wandering his beach mid-conversation).
     */
    public static readonly IGNORES_CONVERSATION_FLAG = "interaction:ignores-conversation";
    /**
     * An NPC held as soon as a talk with it opens, not only from its first line: a wandering quest
     * NPC would walk off while the player speaks first.
     */
    public static readonly HELD_WHEN_SPOKEN_TO_FLAG = "interaction:held-when-spoken-to";

    /** Outside entity collision by its flag or its definition (npc-combat-defs.json `blockWalk: "none"`). */
    private isOutsideEntityCollision(): boolean {
        return this.hasFlag(NPC.WALK_THROUGH_ENTITIES_FLAG) || this.getCurrentDefinition()?.getBlockWalk?.() === "none";
    }

    /**
     * Whether this NPC holds the NPC flag on the tiles it stands on, stopping other NPCs there. A
     * follower holds none, though NPCs and players stop it like any other
     * (docs/entity-collision.md, "Followers").
     */
    public holdsNpcFlag(): boolean {
        return !this.pet && !this.isOutsideEntityCollision();
    }

    /** Whether another NPC's NPC flag leaves this one free to step. */
    public canWalkThroughNPCs(): boolean {
        return this.isOutsideEntityCollision() || this.hasFlag(NPC.WALK_THROUGH_NPCS_FLAG);
    }

    /**
     * Whether a player standing on a tile leaves this NPC free to step onto it. Ours: never one
     * that holds the full flag, which would settle on a player and then refuse their steps.
     */
    public canWalkThroughPlayers(): boolean {
        return !this.blocksPlayers() && this.isOutsideEntityCollision();
    }

    /** OSRS's "full" entity collision, from its flag or its definition (npc-combat-defs.json `blockWalk`). */
    public blocksPlayers(): boolean {
        return this.hasFlag(NPC.BLOCKS_PLAYERS_FLAG) || this.getCurrentDefinition()?.getBlockWalk?.() === "all";
    }

    /** Whether shots and line of sight stop at this NPC: the same NPCs that hold the full flag by definition. */
    public blocksProjectiles(): boolean {
        return this.hasFlag(NPC.BLOCKS_PROJECTILES_FLAG) || this.getCurrentDefinition()?.getBlockWalk?.() === "all";
    }

    public NPC(id: number, position: Location) {
        this.id = id;
        this.spawnPosition = position.clone();

        if (this.getDefinition() == null) {
            this.setHitpoints(10);
        } else {
            this.setHitpoints(this.getDefinition().getHitpoints());
        }
    }

    public onAdd() {
        PluginManager.emitCustomEvent("npc:added", { npc: this });
        const spawnAnim = this.getCurrentDefinition().getSpawnAnim();
        if (Number.isInteger(spawnAnim) && spawnAnim >= 0) {
            this.performAnimation(new Animation(spawnAnim));
        }
    }

    public onRemove() {

    }

    public isAggressiveTo(player: Player): boolean {
        return player.getSkillManager().getCombatLevel() <= (this.getCurrentDefinition().getCombatLevel() * 2)
            || (Wilderness.isIn(player)
                && Wilderness.levelAt(player.getLocation().getX(), player.getLocation().getY()) > 0);
    }

    /**
     * An NPC talking to a player stands still while the conversation lasts (live, and LostCity's
     * chatnpc setting npc mode playerfaceclose): from its first line of the chat it takes no step,
     * pausing any walk it had queued, until the dialogue closes or the player is more than a tile
     * away. The player's own opening line does not hold it, so it may finish a step first, unless
     * it has HELD_WHEN_SPOKEN_TO_FLAG.
     */
    private updateDialogueHold(): boolean {
        const target = this.getInteractingMobile();
        const player = target?.isPlayer?.() ? target.getAsPlayer() : null;
        const dialogue = player?.getDialogueManager?.();
        if (!player || !dialogue?.isActive() || this.hasFlag(NPC.IGNORES_CONVERSATION_FLAG)) {
            this.heldByDialogue = null;
            return false;
        }
        const here = this.getLocation();
        const there = player.getLocation();
        if (here.getZ() !== there.getZ()
            || Math.max(Math.abs(here.getX() - there.getX()), Math.abs(here.getY() - there.getY())) > 1) {
            this.heldByDialogue = null;
            return false;
        }
        if (this.heldByDialogue !== player) {
            // Only the NPC speaking is held (live's chatnpc sets the mode on that NPC alone), not
            // a monster or pet that happens to face a player reading someone else's line.
            const current: any = dialogue.getCurrent();
            const speaker = typeof current?.getNpcId === "function" ? current.getNpcId() : null;
            const addressed = player.getInteractingMobile?.() === this;
            const speaking = speaker !== null && (
                addressed
                || speaker === this.getId()
                || speaker === this.getNpcTransformationId()
                || speaker === this.getContentId(player));
            const held = speaking || (addressed && this.hasFlag(NPC.HELD_WHEN_SPOKEN_TO_FLAG));
            this.heldByDialogue = held ? player : null;
        }
        return this.heldByDialogue !== null;
    }

    public process() {
        if (this.getDefinition() != null) {
            // Queued impacts land before this NPC acts - see HitQueue.process.
            this.getCombat().getHitQueue().process(World.getProcessCycle());
            this.getTimers().process();
            const movement = this.getMovementQueue();
            const combat = this.getCombat();
            movement.beginCycle();
            const heldByDialogue = this.updateDialogueHold();
            // A plugin driving this NPC's walk owns its movement: no wandering or walking home.
            if (!this.scriptedMovement && !heldByDialogue) this.movementCoordinator.process();
            const processCombat = combat.hasPendingWork();
            if (processCombat) {
                combat.preMovementProcess();
            }
            // A held NPC keeps its walk queued and finishes it once the conversation ends.
            if (movement.hasPendingWork() && !heldByDialogue) {
                movement.process();
            }
            if (processCombat) {
                combat.postMovementProcess();
            }

            const interactingMobile = this.getInteractingMobile();
            if (interactingMobile != null) {
                const interactionLocation = interactingMobile.getLocation?.();
                const outOfRange =
                    interactionLocation != null
                    && this.getLocation().getDistance(interactionLocation) > MovementQueue.NPC_INTERACT_RADIUS;
                // Keep interaction/facing active when this NPC is intentionally tracking
                // the same target via follow/combat. Without this guard, pets can oscillate:
                // follow sets face-to-player, then NPC.process clears interaction for range
                // and resets face back to spawn direction in the same cycle.
                // "interaction:keep": a scripted NPC (a boss whose attacks a plugin drives) keeps
                // facing its target at any range.
                const trackingInteractionTarget =
                    this.getFollowing() === interactingMobile
                    || this.getCombatFollowing() === interactingMobile
                    || this.getCombat().getTarget() === interactingMobile
                    // A retreat faces the player it steps away from (rsprox 241/1001421 t7250-7262).
                    || this.movementCoordinator.getRetreatTarget() === interactingMobile
                    || this.hasFlag("interaction:keep")
                    || heldByDialogue;
                const targetUnregistered =
                    typeof interactingMobile.isRegistered === "function"
                    && !interactingMobile.isRegistered();
                const clearInteraction =
                    targetUnregistered
                    || interactionLocation == null
                    || (outOfRange && !trackingInteractionTarget);

                if (clearInteraction) {
                    const clearReason =
                        targetUnregistered
                            ? "target_unregistered"
                            : interactionLocation == null
                                ? "missing_target_location"
                                : "out_of_range";
                    this.setMobileInteraction(null);
                    if (this.movementCoordinator.getRadius() === 0) {
                        // OSRS-like behavior for stationary NPCs: after an interaction ends,
                        // they return to their spawn-facing idle direction instead of
                        // keeping the last player-facing orientation.
                        // Ref: https://oldschool.runescape.wiki/w/Wander_radius
                        const facingDirection = this.getFace().getDirection();
                        this.setPositionToFace(
                            this.getLocation().clone().add(facingDirection.getX(), facingDirection.getY()),
                            `clear_interaction_stationary_reset_to_spawn_facing:${clearReason}`
                        );
                    } else {
                        this.setPositionToFace(null, `clear_interaction_mobile_clear_face_target:${clearReason}`);
                    }
                }
            }

            AreaManager.process(this);
            // Hitpoints come back 1 per regen interval on a clock that runs whatever the NPC is
            // doing - fighting, walking home or idle - so a reset monster keeps its damage. The
            // interval is the stat one: measured NPC regen rates list the same hitpoint and stat
            // rate for every NPC that regenerates both, 100 ticks unless listed (Wiki,
            // User:Orion/Regen; Monster: "All monsters will recover hitpoints fairly slowly"); the
            // listed ordinary monsters are in data/definitions/npc-regen-rates.json, encounter
            // rates in their plugins.
            // "combat:no-regen": an NPC that doesn't regenerate hitpoints (Nex, Vet'ion's hounds).
            // A paused NPC (pauseRegeneration: Zulrah under the swamp) keeps its clock where it stopped.
            if (this.regenerationPausedAt === null && ++this.hitpointRegenClock >= this.statRestoreTicks) {
                this.hitpointRegenClock = 0;
                if (this.hitpoints > 0 && !this.hitpointsLocked && !this.hasFlag("combat:no-regen")
                    && this.hitpoints < this.getMaxHitpoints()) {
                    this.setHitpoints(Math.floor(this.hitpoints) + 1);
                }
            }
        }
    }

    public getPlayersWithinDistance(distance: number): Player[] {
        let list: Player[] = [];
        for (let player of World.getPlayers()) {
            if (player == null) {
                continue;
            }
            if (player.getPrivateArea() != this.getPrivateArea()) {
                continue;
            }
            if (player.getLocation().getDistance(this.getLocation()) <= distance) {
                list.push(player);
            }
        }
        return list;
    }

    public appendDeath() {
        if (!this.isDying) {
            const beforeDeath = { npc: this, preventDeath: false, animateAtOnce: false, animateNow: false };
            if (PluginManager.emitNpcBeforeDeath(beforeDeath)) {
                return;
            }
            // A transformed or respawned NPC must not reuse rolls cached for its old state.
            CombatFactory.clearHitRollCache(this);
            // Hits still in the air belong to the life that launched them.
            HitQueue.dropHitsFrom(this);
            // Wiki (PJ timer): the 8-tick protection a monster holds on the player ends the
            // moment it dies, so another aggressive NPC can engage on the same tick.
            for (const player of World.getPlayers()) {
                player.getCombat().noteDyingOpponent(this);
                player.getCombat().clearAttackerIf(this);
            }
            const death = new NPCDeathTask(this, beforeDeath.animateAtOnce);
            TaskManager.submit(death);
            this.isDying = true;
            if (beforeDeath.animateNow) death.startNow();
        }
    }

    public getHitpoints(): number {
        return this.hitpoints;
    }

    public setHitpoints(hitpoints: number): NPC {
        this.hitpoints = hitpoints;
        if (this.hitpoints <= 0)
            this.appendDeath();
        return this;
    }

    /** Full health of the current form (transforms resolve first): the definition's
     * hitpoints unless this NPC was scaled (raids). */
    public getMaxHitpoints(): number {
        if (this.maxHitpointsOverride >= 0) return this.maxHitpointsOverride;
        return this.getCurrentDefinition()?.getHitpoints() ?? this.getDefinition().getHitpoints();
    }

    /** Scales this one NPC's full health, e.g. by raid level or party size; -1 restores the definition's. */
    public getRollFactor(): number {
        return this.rollFactor;
    }

    public setRollFactor(factor: number): NPC {
        this.rollFactor = Number.isFinite(factor) && factor > 0 ? factor : 1;
        return this;
    }

    /** The defence roll's own factor, where it differs from the attack's. */
    public getDefenceRollFactor(): number {
        return this.defenceRollFactor ?? this.rollFactor;
    }

    public setDefenceRollFactor(factor: number): NPC {
        this.defenceRollFactor = factor;
        return this;
    }

    public setMaxHitpoints(maxHitpoints: number): NPC {
        this.maxHitpointsOverride = Math.trunc(maxHitpoints);
        return this;
    }

    /**
     * Gives this one NPC its own combat stats (NpcDefinition.getStats layout), max hit and/or
     * attack speed, e.g. a raid scaling its monsters by party; null restores the definition's.
     */
    public setCombatOverride(override: { stats?: number[]; maxHit?: number; attackSpeed?: number } | null): NPC {
        this.combatOverride = override
            ? { stats: override.stats ? [...override.stats] : undefined, maxHit: override.maxHit, attackSpeed: override.attackSpeed }
            : null;
        this.combatOverrideViews = null;
        return this;
    }

    /** The definition as this NPC sees it: a view with its combat override, if it has one. */
    private withCombatOverride(definition: NpcDefinition): NpcDefinition {
        if (!this.combatOverride || !definition) return definition;
        let view = this.combatOverrideViews?.get(definition);
        if (!view) {
            const { stats, maxHit, attackSpeed } = this.combatOverride;
            view = Object.create(definition) as NpcDefinition;
            if (stats) view.getStats = () => stats;
            if (maxHit != null) view.getMaxHit = () => maxHit;
            if (attackSpeed != null) view.getAttackSpeed = () => attackSpeed;
            (this.combatOverrideViews ??= new Map()).set(definition, view);
        }
        return view;
    }

    public heal(heal: number) {
        if ((this.hitpoints + heal) > this.getMaxHitpoints()) {
            this.setHitpoints(this.getMaxHitpoints());
            return;
        }
        this.setHitpoints(this.hitpoints + heal);
    }

    public isNpc(): boolean {
        return true;
    }

    public isPlayer(): boolean {
        return false;
    }

    public equals(other: Object): boolean {
        return other instanceof NPC && (other as NPC).getIndex() == this.getIndex() && (other as NPC).getId() == this.getId();
    }

    public size(): number {
        return this.getCurrentDefinition() == null ? 1 : this.getCurrentDefinition().getSize();
    }

    public getBaseAttack(type: CombatType): number {
        if (type === CombatType.RANGED) {
            return this.getCurrentDefinition().getStats()[3];
        } else if (type === CombatType.MAGIC) {
            return this.getCurrentDefinition().getStats()[4];
        }

        return this.getCurrentDefinition().getStats()[1];
        // 0 = attack
        // 1 = strength
        // 2 = defence
        // 3 = range
        // 4 = magic
    }

    /**
     * A defence bonus (BonusManager.DEFENCE_STAB..DEFENCE_RANGE) as this NPC has it now: the
     * definition's, unless a fight has changed it for this NPC (setDefenceBonusOverrides).
     */
    public getDefenceBonus(index: number, rangedType: "light" | "standard" | "heavy" = "standard"): number {
        const override = this.defenceBonusOverrides?.[index];
        if (typeof override === "number") return override;
        if (index === 4) return this.getCurrentDefinition().getRangedDefenceBonus(rangedType);
        return this.getCurrentDefinition().getStats()[10 + index] ?? 0;
    }

    /** Per-NPC defence bonuses by index (null entries keep the definition's); null clears them. */
    public setDefenceBonusOverrides(bonuses: Array<number | null> | null): void {
        this.defenceBonusOverrides = bonuses ? [...bonuses] : null;
    }

    public getBaseDefence(type: CombatType): number {
        let base = 0;
        switch (type) {
            case CombatType.MAGIC:
                base = this.getDefenceBonus(3);
                break;
            case CombatType.MELEE:
                base = this.getDefenceBonus(0);
                break;
            case CombatType.RANGED:
                base = this.getDefenceBonus(4);
                break;
        }
        // 10,11,12 = melee
        // 13 = magic
        // 14 = range
        return base;
    }

    /** Temporary combat stats belong to this NPC, never its shared definition. */
    public getMaxLevel(skill: Skill): number {
        const slot = [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC].indexOf(skill);
        if (slot < 0) throw new RangeError("Unsupported NPC combat skill");
        return this.getCurrentDefinition().getStats()[slot] + (this.maxLevelBoosts?.get(skill) ?? 0);
    }

    /**
     * Raise this NPC's base level for `skill` by `amount` (drains then clamp to, and restore up to, the raised
     * level), or clear it with null. Only this NPC changes; its shared definition and other NPCs do not.
     */
    public setMaxLevelBoost(skill: Skill, amount: number | null): void {
        this.getMaxLevel(skill); // validate the skill
        if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
            throw new RangeError("Invalid NPC max level boost");
        }
        this.maxLevelBoosts ??= new Map<Skill, number>();
        if (amount === null || Math.floor(amount) === 0) this.maxLevelBoosts.delete(skill);
        else this.maxLevelBoosts.set(skill, Math.floor(amount));
    }

    public getCurrentLevel(skill: Skill): number {
        const base = this.getMaxLevel(skill);
        const drained = this.drainedLevels.get(skill);
        if (!drained) return base;
        const restored = Math.max(0, Math.floor((this.regenerationCycle() - drained.cycle) / this.statRestoreTicks));
        drained.level = Math.min(base, drained.level + restored);
        drained.cycle += restored * this.statRestoreTicks;
        if (drained.level === base) this.drainedLevels.delete(skill);
        return drained.level;
    }

    /**
     * The level setCurrentLevels would leave for `skill`, without changing this NPC: the same
     * stat-drain immunity; otherwise floors the level and clamps it to [min(base, configured
     * minimum), base], where the minimum defaults to 0. Content that predicts a pending drain
     * (a second ranged hit's defence roll) can use it without draining the NPC early.
     */
    public previewCurrentLevel(skill: Skill, level: number): number {
        if (!Number.isFinite(level)) throw new RangeError("Invalid NPC combat level");
        const base = this.getMaxLevel(skill);
        if (this.statDrainImmune && level < base) return base;
        const minimum = Math.min(base, this.statMinimumLevels?.get(skill) ?? 0);
        return Math.max(minimum, Math.min(base, Math.floor(level)));
    }

    public setCurrentLevels(skill: Skill, level: number): void {
        if (!Number.isFinite(level)) throw new RangeError("Invalid NPC combat level");
        const base = this.getMaxLevel(skill);
        if (this.statDrainImmune && level < base) return;
        this.getCurrentLevel(skill);
        const cycle = this.drainedLevels.get(skill)?.cycle ?? this.regenerationCycle();
        level = this.previewCurrentLevel(skill, level);
        if (level === base) this.drainedLevels.delete(skill);
        else this.drainedLevels.set(skill, { level, cycle });
    }

    /** Set a floor for future writes and previews on this NPC, or clear it with null. */
    public setStatMinimumLevel(skill: Skill, minimum: number | null): void {
        this.getMaxLevel(skill); // validate the skill
        if (minimum !== null && (!Number.isFinite(minimum) || minimum < 0)) {
            throw new RangeError("Invalid NPC minimum combat level");
        }
        this.statMinimumLevels ??= new Map<Skill, number>();
        if (minimum === null) this.statMinimumLevels.delete(skill);
        else this.statMinimumLevels.set(skill, Math.floor(minimum));
    }

    /** Encounter-owned immunity; never changes another NPC or its shared definition. */
    public setStatDrainImmune(immune: boolean): void {
        this.statDrainImmune = immune;
        if (immune) this.drainedLevels.clear();
    }

    public getDefenceLevel(): number {
        return this.getCurrentLevel(Skill.DEFENCE);
    }

    public setDefenceLevel(level: number): void {
        this.setCurrentLevels(Skill.DEFENCE, level);
    }

    public setStatRestoreTicks(ticks: number): void {
        this.statRestoreTicks = Math.max(1, Math.trunc(ticks));
    }

    /**
     * Stops hitpoint and drained-stat regeneration where it stands until resumeRegeneration,
     * which carries on from the same point (Wiki, User:Orion/Regen: Zulrah's regen pauses
     * during its phase transitions). Pausing twice keeps the first pause.
     */
    public pauseRegeneration(): void {
        if (this.regenerationPausedAt === null) this.regenerationPausedAt = World.getProcessCycle();
    }

    /** Resumes regeneration: drained stats owe nothing for the paused cycles. */
    public resumeRegeneration(): void {
        if (this.regenerationPausedAt === null) return;
        const paused = Math.max(0, World.getProcessCycle() - this.regenerationPausedAt);
        for (const drained of this.drainedLevels.values()) drained.cycle += paused;
        this.regenerationPausedAt = null;
    }

    public isRegenerationPaused(): boolean {
        return this.regenerationPausedAt !== null;
    }

    /** The cycle drained stats restore against: the pause's own while regeneration is paused. */
    private regenerationCycle(): number {
        return this.regenerationPausedAt ?? World.getProcessCycle();
    }

    /** Wiki NPC damage formula; configured caps still bound scripted attacks. */
    public getCurrentMaxHit(type: CombatType): number {
        const definition = this.getCurrentDefinition();
        const maximum = definition.getMaxHit();
        if (type === CombatType.MAGIC) return maximum;
        const skill = type === CombatType.MELEE ? Skill.STRENGTH : Skill.RANGED;
        const current = this.getCurrentLevel(skill);
        if (current === this.getMaxLevel(skill)) return maximum;
        const bonus = definition.getStats()[type === CombatType.MELEE ? 6 : 8] ?? 0;
        return Math.min(maximum, Math.floor(0.5 + (current + 9) * (bonus + 64) / 640));
    }

    public getBaseAttackSpeed(): number {
        return this.getCurrentDefinition().getAttackSpeed();
    }

    public getMovementSteps(): number {
        return this.movementSteps;
    }

    public setMovementSteps(steps: number): NPC {
        this.movementSteps = Math.max(1, Math.min(2, steps | 0));
        return this;
    }

    public getAttackAnim(target?: Mobile): number {
        const definition = this.getCurrentDefinition();
        return (target?.isNpc() ? definition.getAgainstNpcs?.()?.attack : undefined) ?? definition.getAttackAnim();
    }

    public getAttackSound(): Sound {
        return Sound.NPC_ATTACKING;
    }

    public getBlockAnim(): number {
        return this.getCurrentDefinition().getDefenceAnim();
    }

    /*
     * Getters and setters
     */

    public getId(): number {
        if (this.getNpcTransformationId() !== -1) {
            return this.getNpcTransformationId();
        }
        return this.id;
    }

    public getRealId(): number {
        return this.id;
    }

    public isVisible(): boolean {
        return this.visible;
    }

    public setVisible(visible: boolean): void {
        this.visible = visible;
    }

    public isDyingFunction(): boolean {
        return this.isDying;
    }

    public setDying(isDying: boolean): void {
        this.isDying = isDying;
    }

    public getOwner(): Player {
        return this.owner;
    }

    public setOwner(owner: Player): NPC {
        if (this.owner !== owner) {
            if (this.owner) NPC.ownedNpcs.get(this.owner)?.delete(this);
            this.owner = owner;
            // Only NPCs in the world are indexed (World's NPC list adds and drops them), so the
            // index never holds an NPC that was removed, or that never entered the world.
            if (this.isRegistered()) NPC.indexOwner(this);
        }
        return this;
    }

    /**
     * NPCs by owner, so content can find a player's own NPCs without scanning every NPC in the
     * world (quests did, on each login and logout: seconds per minute with hundreds of players).
     * It holds exactly the owned NPCs in the world: World's NPC list indexes one as it is added
     * and drops it as it is removed, by any route, and setOwner moves a registered one.
     */
    private static readonly ownedNpcs = new WeakMap<object, Set<NPC>>();

    /** The registered NPCs `owner` owns: what a scan of World.getNpcs() for getOwner() === owner finds. */
    public static ownedBy(owner: Player | null | undefined): NPC[] {
        const owned = owner ? NPC.ownedNpcs.get(owner) : undefined;
        if (!owned) return [];
        const found: NPC[] = [];
        for (const npc of owned) {
            if (npc.owner === owner && npc.isRegistered()) found.push(npc);
        }
        return found;
    }

    /** Indexes an NPC under its owner (when it is added to the world, or given an owner there). */
    public static indexOwner(npc: NPC): void {
        const owner = npc.owner;
        if (!owner) return;
        let owned = NPC.ownedNpcs.get(owner);
        if (!owned) NPC.ownedNpcs.set(owner, owned = new Set());
        owned.add(npc);
    }

    /** Drops an NPC from its owner's index (when it is removed from the world). */
    public static forgetOwner(npc: NPC): void {
        if (npc.owner) NPC.ownedNpcs.get(npc.owner)?.delete(npc);
    }

    public getSpawnLineage(): NpcSpawnLineage | null {
        return this.spawnLineage;
    }

    public setSpawnLineage(lineage: NpcSpawnLineage | null): NPC {
        this.spawnLineage = lineage;
        return this;
    }

    public getUniqueKey(): string | null {
        return this.uniqueKey;
    }

    public setUniqueKey(key: string | null): NPC {
        this.uniqueKey = key;
        return this;
    }

    /** Owner-scoped spawns (quest instances) are only visible to their owner. */
    private additionalObservers: ((player: Player) => boolean) | null = null;

    /** Extra visual observers only; ownership still controls interactions and aggression. */
    public setAdditionalObservers(predicate: ((player: Player) => boolean) | null): this {
        this.additionalObservers = predicate;
        return this;
    }

    /** Restrict a shared spawn while a viewer sees a personal scene actor in its place. */
    private observerFilter?: (player: Player) => boolean;

    public setObserverFilter(filter: (player: Player) => boolean): void {
        this.observerFilter = filter;
    }

    public canBeObservedBy(player: Player): boolean {
        if (this.observerFilter && !this.observerFilter(player)) return false;
        return !this.ownerOnly || this.owner === player || this.additionalObservers?.(player) === true;
    }

    public isOwnerOnly(): boolean {
        return this.ownerOnly;
    }

    public setOwnerOnly(ownerOnly: boolean): NPC {
        this.ownerOnly = ownerOnly;
        return this;
    }

    /**
     * Fights with this NPC follow multi-combat rules wherever it stands: any number of players
     * may attack it, and it may attack them all (the Revenant maledictus in the singles-plus
     * Revenant Caves).
     */
    public isMultiCombat(): boolean {
        return this.multiCombat;
    }

    public setMultiCombat(multiCombat: boolean): NPC {
        this.multiCombat = multiCombat;
        return this;
    }

    /**
     * Replaces body-model slots on every viewer's client (OSRS npc model customisation), e.g.
     * Araxxor's venom-coated legs on enrage. Null resets to the cache's models.
     */
    public setModelCustomisation(models: { slot: number; modelId: number }[] | null): NPC {
        if (models && models.length > 0) {
            this.modelCustomisation = models.map((entry) => ({ slot: entry.slot | 0, modelId: entry.modelId | 0 }));
            this.modelCustomisationResetUntil = 0;
        } else {
            this.modelCustomisation = [];
            this.modelCustomisationResetUntil = World.getProcessCycle() + 5;
        }
        return this;
    }

    /**
     * Overrides the stand / walk sequences every viewer's client uses for this NPC (OSRS npc base
     * animation set change), e.g. the Archive Guardian's ground idle once it lands: without it the
     * client goes back to the cache's stand pose whenever an animation ends. Null resets them.
     */
    public setBaseAnimations(sequences: { idle?: number; walk?: number; turnLeft?: number; turnRight?: number } | null): NPC {
        const entries: { slot: number; seqId: number }[] = [];
        if (sequences?.idle !== undefined) entries.push({ slot: BASE_ANIMATION_SLOT.IDLE, seqId: sequences.idle | 0 });
        if (sequences?.walk !== undefined) entries.push({ slot: BASE_ANIMATION_SLOT.WALK, seqId: sequences.walk | 0 });
        if (sequences?.turnLeft !== undefined) entries.push({ slot: BASE_ANIMATION_SLOT.TURN_LEFT, seqId: sequences.turnLeft | 0 });
        if (sequences?.turnRight !== undefined) entries.push({ slot: BASE_ANIMATION_SLOT.TURN_RIGHT, seqId: sequences.turnRight | 0 });
        this.baseAnimations = entries;
        this.baseAnimationsResetUntil = entries.length > 0 ? 0 : World.getProcessCycle() + 5;
        return this;
    }

    /** The base animations to send this update, or undefined when there are none (or a reset expired). */
    public getBaseAnimationsForUpdate(): { slot: number; seqId: number }[] | undefined {
        if (this.baseAnimations === undefined) return undefined;
        if (this.baseAnimations.length === 0 && World.getProcessCycle() > this.baseAnimationsResetUntil) {
            this.baseAnimations = undefined;
            return undefined;
        }
        return this.baseAnimations;
    }

    /**
     * Changes this NPC's type for every viewer, e.g. a Leagues Echo boss: the normal boss with
     * another model list, no recolours, its own name and combat level, or no options at all
     * (`noOps`, as live's enabled ops 0). `size` draws it bigger or smaller, and `like` gives it the
     * models and colours of another NPC that moves on the same skeleton. Omitted fields keep the type's; null resets everything.
     */
    public setTypeCustomisation(customisation: NpcTypeCustomisationView | null): NPC {
        if (!customisation || !Object.values(customisation).some((value) => value !== undefined)) {
            this.typeCustomisation = {};
            this.typeCustomisationResetUntil = World.getProcessCycle() + 5;
            return this;
        }
        const { models, recolours, name, combatLevel, noOps, size, like } = customisation;
        if (size !== undefined && !(size >= 0.1 && size <= 10)) throw new Error(`setTypeCustomisation: size ${size} isn't from 0.1 to 10`);
        this.typeCustomisation = {
            ...(models ? { models: models.map((model) => model | 0) } : {}),
            ...(recolours ? { recolours: recolours.map(({ from, to }) => ({ from: from | 0, to: to | 0 })) } : {}),
            ...(name !== undefined ? { name: String(name) } : {}),
            ...(combatLevel !== undefined ? { combatLevel: combatLevel | 0 } : {}),
            ...(noOps ? { noOps: true } : {}),
            ...(size !== undefined ? { size } : {}),
            ...(like !== undefined ? { like: like | 0 } : {}),
        };
        this.typeCustomisationResetUntil = 0;
        return this;
    }

    /** The type customisation to send this update, or undefined when there is none (or a reset expired). */
    public getTypeCustomisationForUpdate(): NpcTypeCustomisationView | undefined {
        if (this.typeCustomisation === undefined) return undefined;
        if (Object.keys(this.typeCustomisation).length === 0 && World.getProcessCycle() > this.typeCustomisationResetUntil) {
            this.typeCustomisation = undefined;
            return undefined;
        }
        return this.typeCustomisation;
    }

    /**
     * Which of this type's five menu options are enabled for this one NPC (live's per-NPC
     * `enabled_ops`): bit i set means option i+1, 0x1f all of them. Undefined: the type's own.
     */
    public setEnabledOps(mask: number): NPC {
        this.enabledOps = mask & 0x1f;
        return this;
    }

    public getEnabledOps(): number | undefined {
        return this.enabledOps;
    }

    /** Whether menu option `option` (1 to 5) is on for this NPC: one switched off can't be clicked. */
    public isOptionEnabled(option: number): boolean {
        return this.enabledOps === undefined || (this.enabledOps & (1 << (option - 1))) !== 0;
    }

    /** The customisation to send this update, or undefined when there is none (or a reset expired). */
    public getModelCustomisationForUpdate(): { slot: number; modelId: number }[] | undefined {
        if (this.modelCustomisation === undefined) {
            return undefined;
        }
        if (this.modelCustomisation.length === 0 && World.getProcessCycle() > this.modelCustomisationResetUntil) {
            this.modelCustomisation = undefined;
            return undefined;
        }
        return this.modelCustomisation;
    }

    public getMovementCoordinator(): NPCMovementCoordinator {
        return this.movementCoordinator;
    }

    /**
     * Gets the current Definition, subject to current NPC transformation.
     *
     * @return
     */
    public getCurrentDefinition(player?: Player): NpcDefinition {
        const id = this.getNpcTransformationId() !== -1 ? this.getNpcTransformationId() : this.id;
        if (!player) return this.withCombatOverride(NpcDefinition.forId(id));
        const resolved = CacheDefinitions.resolveNpc(id, player.getPacketSender());
        return resolved ? this.withCombatOverride(NpcDefinition.forId(resolved.id)) : undefined;
    }

    /**
     * The id content keys on: the cache variant this NPC's transform resolves to for
     * `player`. Revision 241 moved many display names into NPC transforms, leaving the
     * spawned id as a nameless parent, while quest plugins and npc-dialogue-index.json
     * list the resolved variant ids. Interaction events pass this id so both sides meet.
     */
    public getContentId(player?: Player): number {
        return this.getCurrentDefinition(player)?.getId?.() ?? this.getId();
    }

    /**
     * Gets the base definition for this NPC, regardless of NPC transformation etc.
     *
     * @return
     */
    public getDefinition(): NpcDefinition {
        return this.withCombatOverride(NpcDefinition.forId(this.id));
    }

    public getSpawnPosition(): Location {
        return this.spawnPosition;
    }

    /**
     * Moves the NPC's home: where its movement coordinator keeps it (wander radius) and walks it
     * back to. Content that walks an NPC around (a crewmate on a boat deck) sets it to where it
     * sends the NPC, or the coordinator walks it straight back.
     */
    public setSpawnPosition(position: Location): NPC {
        this.spawnPosition = position.clone();
        return this;
    }

    public getHeadIcon(): number {
        return this.headIcon;
    }

    public setHeadIcon(headIcon: number): void {
        this.headIcon = headIcon;
        // getUpdateFlag().flag(Flag.NPC_APPEARANCE);
    }

    /**
     * Moves the NPC to `destination` at once and has clients glide it there from where it
     * stood, as OSRS does with a teleport and an exact_move in the same tick. By default the
     * glide takes the whole tick (cycles 0 to 30) and faces the way it travels.
     *
     * `endOffsetX`/`endOffsetY` end the glide that many tiles past `destination`, which the NPC's
     * own tile does not follow: an NPC added on a tick glides one tile out as it appears, while
     * the tile it stands on (and every packet after the glide) stays where it was.
     */
    public exactMove(
        destination: Location,
        options: { startCycles?: number; endCycles?: number; angle?: number; endOffsetX?: number; endOffsetY?: number } = {}
    ): NPC {
        const from = this.getLocation();
        const dx = destination.getX() - from.getX();
        const dy = destination.getY() - from.getY();
        const endOffsetX = Math.trunc(options.endOffsetX ?? 0);
        const endOffsetY = Math.trunc(options.endOffsetY ?? 0);
        this.moveTo(destination);
        this.exactMoveState = {
            fromX: from.getX(),
            fromY: from.getY(),
            endOffsetX,
            endOffsetY,
            startCycles: Math.max(0, Math.trunc(options.startCycles ?? 0)),
            endCycles: Math.max(0, Math.trunc(options.endCycles ?? 30)),
            angle: (options.angle ?? NPC.travelAngle(dx + endOffsetX, dy + endOffsetY)) & 2047,
        };
        return this;
    }

    public getExactMove(): NpcExactMove | null {
        return this.exactMoveState;
    }

    /**
     * Moves the NPC to `destination` at once, staying in view, as OSRS's NPC telejump does: clients
     * see it snap there in place, its animation carrying on, rather than vanish for a tick and
     * come back (a plain moveTo) or glide (exactMove).
     *
     * A step it took earlier in the tick is dropped: the sync encodes a walk or run direction ahead
     * of a changed tile, so it would send a one-tile step and leave clients showing it where it was.
     */
    public telejump(destination: Location): NPC {
        this.moveTo(destination);
        this.setWalkingDirection(Direction.NONE);
        this.setRunningDirection(Direction.NONE);
        this.telejumped = true;
        return this;
    }

    /**
     * Moves the NPC to `destination` at once, staying in view, with the teleport's jump flag clear
     * (rsprox prints it as `teleport`, a telejump as `telejump`): clients within 8 tiles walk it
     * there over the tick rather than snapping it. Live moves Motherlode Mine pay-dirt this way.
     */
    public teleportInView(destination: Location): NPC {
        this.telejump(destination);
        this.teleportedInView = true;
        return this;
    }

    /**
     * A telejump that leaves the NPC in its fight: it keeps its target and goes on facing it, and hits due this tick
     * land. Players attacking it stop, until they click it again or retaliate; the NPC stays in reach for the tick, so
     * one it hits on that tick can. Any other telejump puts the NPC out of reach for the tick, which ends both sides'
     * combat (CombatFactory.validTarget). For the NPCs recorded doing so: Abyssal demons.
     */
    public telejumpInFight(destination: Location): NPC {
        World.getPlayers().forEach((player) => {
            if (player?.getCombat().getTarget() === this) player.getCombat().reset();
        });
        this.telejump(destination);
        this.telejumpedInFight = true;
        const target = this.getCombat().getTarget();
        if (target) this.setMobileInteraction(target);
        return this;
    }

    /** Whether this tick's telejump leaves the NPC in its fight (telejumpInFight). */
    public isTelejumpingInFight(): boolean {
        return this.telejumpedInFight;
    }

    /** Whether the NPC telejumped (or teleported in view) this tick (cleared with the tick's update). */
    public isTelejumping(): boolean {
        return this.telejumped;
    }

    /** Whether this tick's in-view move goes out without the jump flag (teleportInView). */
    public isTeleportingWithoutJump(): boolean {
        return this.teleportedInView;
    }

    /** The orientation facing along (dx, dy): 0 south, 512 west, 1024 north, 1536 east. */
    public static travelAngle(dx: number, dy: number): number {
        if (dx === 0 && dy === 0) return 0;
        return Math.round((Math.atan2(-dx, -dy) * 1024) / Math.PI) & 2047;
    }

    /**
     * Shows a headbar over the NPC besides its hitpoints bar (a charge bar, a shield): at `fill`,
     * moving to `endFill` over `duration` client cycles (20ms each) from `delay` cycles on. Fills
     * are in the bar definition's width (headbar 20 is 120 wide, 81 is 100).
     */
    public showHeadbar(
        id: number,
        options: { fill: number; endFill?: number; duration?: number; delay?: number }
    ): NPC {
        this.headbars = this.headbars.filter((bar) => bar.id !== id);
        this.headbars.push({
            id,
            fill: Math.max(0, Math.trunc(options.fill)),
            endFill: Math.max(0, Math.trunc(options.endFill ?? options.fill)),
            duration: Math.max(0, Math.trunc(options.duration ?? 0)),
            delay: Math.max(0, Math.trunc(options.delay ?? 0)),
        });
        return this;
    }

    /**
     * Fades the NPC's model to `to` (0 opaque, 255 invisible) over client cycles `startCycles` to
     * `endCycles` of this tick, from `from` (its current look when left out), as OSRS's npc
     * transparency: a boss teleporting out (`fade(255, { from: 0, startCycles: 30, endCycles: 45 })`),
     * a spawn fading in (`fade(0, { from: 255, endCycles: 30 })`).
     */
    public fade(to: number, options: { from?: number; startCycles?: number; endCycles?: number } = {}): NPC {
        const clamp = (value: number) => Math.max(0, Math.min(255, Math.trunc(value)));
        this.transparencyState = {
            startCycles: Math.max(0, Math.trunc(options.startCycles ?? 0)),
            endCycles: Math.max(0, Math.trunc(options.endCycles ?? 30)),
            from: options.from === undefined ? -1 : clamp(options.from),
            to: clamp(to),
        };
        return this;
    }

    public getTransparency(): NpcTransparency | null {
        return this.transparencyState;
    }

    /** Takes a headbar shown with showHeadbar away. */
    public removeHeadbar(id: number): NPC {
        this.headbars = this.headbars.filter((bar) => bar.id !== id);
        this.headbars.push({ id, remove: true });
        return this;
    }

    public getHeadbars(): NpcHeadbar[] {
        return this.headbars;
    }

    /**
     * Sends this NPC's steps as crawls: clients move it at half walking speed, so a step every
     * two ticks looks continuous (a boss's larvae).
     */
    public setCrawling(crawling: boolean): NPC {
        this.crawling = crawling;
        return this;
    }

    public isCrawling(): boolean {
        return this.crawling;
    }

    /**
     * Turns the NPC to face a tile once (OSRS npc face coord), as opposed to following an entity
     * with setMobileInteraction. Clients turn it at its turn speed and it keeps that facing.
     */
    public faceTile(location: Location): NPC {
        this.faceTileState = { x: location.getX(), y: location.getY() };
        return this;
    }

    public getFaceTile(): { x: number; y: number } | null {
        return this.faceTileState;
    }

    /** Turns it to `location` now and for every client that adds it later; null stops that. */
    public holdFaceTile(location: Location | null): NPC {
        this.heldFaceTileState = location ? { x: location.getX(), y: location.getY() } : null;
        if (location) this.faceTile(location);
        return this;
    }

    public getHeldFaceTile(): { x: number; y: number } | null {
        return this.heldFaceTileState;
    }

    /**
     * Holds the NPC at an angle (0 south, 512 west, 1024 north, 1536 east) on every viewer's
     * client (OSRS npc face angle); instant snaps to it instead of turning. Null stops sending it.
     * It is resent every tick while held, so it is for NPCs that stand still (it would override
     * walking and interaction facing).
     */
    public setFaceAngle(angle: number | null, instant = true): NPC {
        this.faceAngleState = angle === null ? null : { angle: angle & 2047, instant };
        return this;
    }

    public getFaceAngle(): { angle: number; instant: boolean } | null {
        return this.faceAngleState;
    }

    public resetUpdating() {
        super.resetUpdating();
        this.exactMoveState = null;
        this.telejumped = false;
        this.teleportedInView = false;
        this.telejumpedInFight = false;
        this.headbars = [];
        this.faceTileState = null;
        this.transparencyState = null;
    }

    public getCombatMethod(): CombatMethod {
        // Style comes from the monster dump's attack_type. Per-NPC behaviour is still
        // overridable by a class in entity.impl.npc.impl or a plugin combat-method
        // provider - CombatFactory.getMethod() consults those first.
        switch (this.getCurrentDefinition().getAttackType()) {
            case CombatType.RANGED:
                return CombatFactory.RANGED_COMBAT;
            case CombatType.MAGIC:
                return CombatFactory.MAGIC_COMBAT;
            default:
                return CombatFactory.MELEE_COMBAT;
        }
    }

    public clone(): NPC {
        // Its own form, not a transformation it wears now (a corpse still lying where it died).
        const npc = NPC.create(this.id, this.getSpawnPosition());
        npc.setFace(this.getFace());
        npc.getMovementCoordinator().setRadius(this.getMovementCoordinator().getRadius());
        npc.getMovementCoordinator().setLeashRadius(this.getMovementCoordinator().getLeashRadius());
        // A respawn clone must keep its scope, or it leaks to every player.
        if (this.getOwner?.()) npc.setOwner(this.getOwner());
        if (this.isOwnerOnly?.()) npc.setOwnerOnly(true);
        npc.setSpawnLineage(this.spawnLineage);
        npc.setUniqueKey(this.uniqueKey);
        return npc;
    }

    public getFace(): FacingDirection {
        return this.face;
    }

    private static toFacingDirection(face: FacingDirection | Direction | number): FacingDirection {
        if (face instanceof FacingDirection) {
            return face;
        }
        const direction =
            face instanceof Direction
                ? face
                : Direction.valueOf(Number.isInteger(face) ? face : Direction.SOUTH.getId());
        switch (direction.getId()) {
            case 0:
                return FacingDirection.NORTH_WEST;
            case 1:
                return FacingDirection.NORTH;
            case 2:
                return FacingDirection.NORTH_EAST;
            case 3:
                return FacingDirection.WEST;
            case 4:
                return FacingDirection.EAST;
            case 5:
                return FacingDirection.SOUTH_WEST;
            case 6:
                return FacingDirection.SOUTH;
            case 7:
                return FacingDirection.SOUTH_EAST;
            default:
                return FacingDirection.SOUTH;
        }
    }

    public setFace(face: FacingDirection | Direction | number): void {
        this.face = NPC.toFacingDirection(face);
    }

    public isPet(): boolean {
        return this.pet;
    }

    public setPet(pet: boolean): void {
        this.pet = pet;
    }

    public manipulateHit(hit: PendingHit): PendingHit {
        return PluginManager.emitNpcHitModify(this, hit);
    }

    /**
     * While true, Combat leaves this NPC's movement queue alone (no pursuit route,
     * no in-range reset) and does not attack, and it neither wanders nor walks home. Plugins driving a scripted walk set
     * this, path the NPC themselves, then clear it on arrival to resume combat.
     */
    public setScriptedMovement(scripted: boolean): void {
        this.scriptedMovement = scripted;
    }

    public isScriptedMovement(): boolean {
        return this.scriptedMovement;
    }

    public setHitpointsLocked(locked: boolean): void {
        this.hitpointsLocked = locked;
    }

    public isHitpointsLocked(): boolean {
        return this.hitpointsLocked;
    }

    /**
     * For an NPC that nothing hurts, for good or for part of a fight. Its attackers' hits are 0s from the roll, so
     * they pay no XP for damage, and direct damage (recoil, vengeance, a thrall, poison) lands as a 0. A hit rolled
     * before it was set still lands in full (HitDamage.markCounted). setHitpointsLocked shows the damage instead.
     */
    public setTakesNoDamage(takesNoDamage: boolean): void {
        this.takesNoDamage = takesNoDamage;
    }

    public isTakingNoDamage(): boolean {
        return this.takesNoDamage;
    }

    public setHealthBar(bar: { id: number; width: number } | null): void {
        this.healthBarOverride = bar;
    }

    public getHealthBar(): { id: number; width: number } | null {
        return this.healthBarOverride;
    }

    /** Replaces this NPC's default combat XP multiplier (never multiplies it); null goes back to the default. */
    public setCombatXpMultiplier(multiplier: number | null): void {
        this.combatXpMultiplier = multiplier;
    }

    /**
     * What the per-damage combat and Hitpoints XP a player gets for damaging this NPC is multiplied
     * by (docs/combat-xp-bonus.md): a plugin's own value, else its current form's hand-set bonus
     * (npc-combat-xp-bonuses.json), else the Wiki's formula on the stats of that form
     * (Combat, revision 15419318, "PvM bonus experience", Mod Ash's
     * correction of 19 April 2025). A result below 1 becomes 1: the Wiki gives 0% to the weak
     * monsters whose result is negative, Cow (Nightmare Zone) Hard Mode (-2.5% if truncated) too.
     * Levels and bonuses are the form's own, or its combat override's; drains do not change them.
     * `player` resolves the form a multi-NPC shows that player (a nameless parent spawned in the world).
     * osrsreboxed-db's scripts/monsters/combat_xp_bonuses.py picks the hand-set rows with the same
     * formula, so a change to it needs the same change there.
     */
    public getCombatXpMultiplier(player?: Player): number {
        if (this.combatXpMultiplier !== null) return this.combatXpMultiplier;
        const definition = (player && this.getCurrentDefinition(player)) || this.getCurrentDefinition();
        const handSet = definition?.getCombatXpBonus?.();
        if (handSet != null) return (100 + handSet) / 100;
        const stats = definition?.getStats();
        if (!stats) return 1;
        const level = (slot: number) => stats[slot] ?? 0;
        const averageLevel = Math.floor((level(0) + level(1) + level(2) + Math.min(this.getMaxHitpoints(), 2000)) / 4);
        const averageDefenceBonus = Math.floor((level(10) + level(11) + level(12)) / 3);
        const steps = Math.floor((39 * averageLevel * (averageDefenceBonus + level(6) + level(5))) / 200000);
        return steps > 0 ? 1 + steps / 40 : 1;
    }

    /**
     * Initializes all the NPC implementation classes.
     *
     * @param implementationClasses
     */
    public static initImplementations(implementationClasses: any[]): void {
        // Add all the implemented NPCs to NPC_IMPLEMENTATION_MAP
        this.NPC_IMPLEMENTATION_MAP = new Map<number, any[]>();
        for (const clazz of implementationClasses) {
            for (const id of clazz.getAnnotation(Ids).value()) {
                this.NPC_IMPLEMENTATION_MAP.set(id, clazz);
            }
        }
    }

}
