import { RegionManager } from "../../collision/RegionManager";
import type { Mobile } from "../../entity/impl/Mobile";
import { World } from "../../World";
import { Dueling, DuelRule } from "../../content/Duelling";
import { ObjectDefinition } from "../../definition/ObjectDefinition";
import type { NPC } from "../../entity/impl/npc/NPC";
import { GameObject } from "../../entity/impl/object/GameObject";
import { MapObjects } from "../../entity/impl/object/MapObjects";
import type { Player } from "../../entity/impl/player/Player";
import { Direction, Directions } from "../Direction";
import { Location } from "../Location";
import { Skill } from "../Skill";
import { isNoclip } from "./Noclip";
import { PathFinder } from "./path/PathFinder";
import { Task } from "../../task/Task";
import { TaskManager } from "../../task/TaskManager";
import { TaskType } from "../../task/TaskType";
import { Misc } from "../../../util/Misc";
import { RandomGen } from "../../../util/RandomGen";
import { TimerKey } from "../../../util/timers/TimerKey";
import { Action } from "../Action";
import { GameConstants } from "../../GameConstants";
import { FastDeque } from "../../../util/FastDeque";
import { ServerPerf } from "../../../util/ServerPerf";
import { Wilderness } from "../../content/wilderness/Wilderness";
import { applyRunEnergyDrainModifiers, applyRunEnergyRestoreModifiers } from "../../content/combat/EquipmentEffects";
import { PluginManager } from "../../../plugins/PluginManager";
import { ChatType } from "../../../net/protocol/ClientProtocol";
import type { PluginObjectRouteEvent } from "../../../plugins/PluginTypes";
import * as fs from "fs";
import * as path from "path";
const getBoatManager = () =>
    require("../../content/sailing/BoatManager").BoatManager as typeof import("../../content/sailing/BoatManager").BoatManager;

export class MovementQueue {
    private static readonly BOT_FOLLOW_REPATH_COOLDOWN_MS = 500;

    private static RANDOM: RandomGen = new RandomGen();
    private static LOG_DIR = path.join(process.cwd(), "logs");
    private static LOG_FILE = path.join(MovementQueue.LOG_DIR, "movement.log");
    private static LOG_READY = true;
    private static LOG_ENABLED = false;

    private static log(line: string) {
        if (!MovementQueue.LOG_ENABLED) {
            return;
        }

        const msg = `${new Date().toISOString()} ${line}`;
        console.log(msg);
        try {
            if (!MovementQueue.LOG_READY) {
                fs.mkdirSync(MovementQueue.LOG_DIR, { recursive: true });
                MovementQueue.LOG_READY = true;
            }
            fs.appendFileSync(MovementQueue.LOG_FILE, msg + "\n", { encoding: "utf8" });
        } catch (e) {
            // Ignore file logging errors to avoid cascading issues.
        }
    }

    /**
     * NPC interactions can begin when the player is within this radius of the NPC.
     */
    public static NPC_INTERACT_RADIUS: number = 2;

    /**
     * An enum to represent a Player's Mobility
     */

    /**
         * The maximum size of the queue. If any additional steps are added, they are
         * discarded.
         */
    private static MAXIMUM_SIZE = 100;
    /** An entity flag: steps go straight on, whatever the map's clipping. */
    public static readonly IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";

    /**
     * The character whose walking queue this is.
     */
    private character: Mobile;

    /**
     * The player who owns this MovementQueue (if if applicable)
     */
    private player: Player;

    /**
     * The queue of directions.
     */
    private points: FastDeque<Point> = new FastDeque<Point>();

    /**
     * Whether movement is currently blocked for this Mobile.
     */
    private blockMovement = false;

    /** Bumped by every setBlockMovement, so a delayed owner can tell whether the hold is still its own. */
    private blockMovementGeneration = 0;

    /**
     * Are we currently moving?
     */
    private isMoving = false;
    private movedThisCycle = false;
    /** True when the current cycle was spent running, so energy must not restore on it. */
    private ranThisCycle = false;
    private externalMovementUntil = 0;
    /** The last world cycle a step hold (holdStepsFor) keeps this mobile in place; -1 for none. */
    private stepHoldUntilCycle = -1;
    private lastMoveCycle = -2;
    private blockedByDynamicOccupancy = false;
    private routeEvaluated = false;
    private alternativeRoute = false;
    /** The next queued step may ignore a spell freeze, but no other movement lock. */
    private forceOneStepThroughFreeze = false;
    /** A scripted step taken while held (stepWhileHeld), from wherever the player then stands; a reset does not drop it. */
    private heldStep: { dx: number; dy: number } | null = null;
    /** Pre-step check of the current walk-to (re-pathing to an NPC, re-validating a loc). */
    private entityPursuit: (() => void) | null = null;
    /**
     * Set when a step toward the head checkpoint was rejected, plus whether an
     * entity was the reason. Both survive beginCycle() so the next cycle's
     * pursuit can decide whether rebuilding the route would achieve anything.
     */
    private stepBlocked = false;
    private stepBlockedByEntity = false;
    /** Ticks in a row a follower's step was refused by who stands ahead (MovementQueue.FOLLOW_HELD_TICKS). */
    private followHeldTicks = 0;
    /**
     * Ours: how long a follower pet stands held behind an NPC or player before it is reported as
     * blocked (`movement:follow-blocked`), which Pets answers by bringing it beside its owner
     * (Wiki Pet: a stuck pet teleports close to the player). No recording times it.
     */
    private static readonly FOLLOW_HELD_TICKS = 5;
    private lastSentDestX = Number.MIN_SAFE_INTEGER;
    private lastSentDestY = Number.MIN_SAFE_INTEGER;
    /** The client has put its destination on a tile the player clicked, and nothing was sent since (answerWorldClick). */
    private worldClickUnanswered = false;
    /** Ctrl-click run choice for the current path only; null follows the run setting. */
    private runOverride: boolean | null = null;
    /**
     * A Ctrl-clicked interaction's run choice (an NPC, object, ground item or player); null
     * follows the run setting. It holds through the interaction's re-paths (a walking NPC, a
     * followed player, a fight's chase) and ends once the player is idle, or at the next click.
     */
    private clickRunOverride: boolean | null = null;
    /** This turn's interaction click's run choice, until its walk starts; undefined when none. */
    private pendingClickRunOverride: boolean | null | undefined = undefined;
    /** Scripted cutscene/forced run: steps at run speed without draining energy or reading the run toggle. */
    private scriptedRun = false;

    /**
     * Creates a walking queue for the specified character.
     *
     * @param character The character.
     */
    constructor(character: Mobile) {
        this.character = character;

        if (this.character.isPlayer()) {
            this.player = this.character.getAsPlayer();
        }
    }

    /**
         * Checks if we can walk from one position to another.
         *
         * @param deltaX
         * @param deltaY
         * @return
         */
    public canWalk(deltaX: number, deltaY: number): boolean {
        if (!this.getMobility().canMove()) {
            return false;
        }
        if (this.character.getLocation().getZ() == -1) {
            return true;
        }
        // Owner noclip (#5630): a flagged player's own step ignores collision; everyone else is checked below.
        if (isNoclip(this.character)) return true;
        return RegionManager.canMovestart(this.character.getLocation(), this.character.getLocation().transform(deltaX, deltaY), this.character.getSize(), this.character.getSize(), this.character.getWalkClipArea());
    }

    /**
         * Steps away from a Gamecharacter
         *
         * @param character The gamecharacter to step away from
         */
    public static clippedStep(character: Mobile) {
        let size = character.getSize();
        if (character.getMovementQueue().canWalk(-size, 0))
            character.getMovementQueue().walkStep(-size, 0);
        else if (character.getMovementQueue().canWalk(size, 0))
            character.getMovementQueue().walkStep(size, 0);
        else if (character.getMovementQueue().canWalk(0, -size))
            character.getMovementQueue().walkStep(0, -size);
        else if (character.getMovementQueue().canWalk(0, size))
            character.getMovementQueue().walkStep(0, size);
    }

    public static randomClippedStep(character: Mobile, size: number) {
        let rng = this.RANDOM.getInclusive(1, 4);
        if (rng == 1 && character.getMovementQueue().canWalk(-size, 0))
            character.getMovementQueue().walkStep(-size, 0);
        else if (rng == 2 && character.getMovementQueue().canWalk(size, 0))
            character.getMovementQueue().walkStep(size, 0);
        else if (rng == 3 && character.getMovementQueue().canWalk(0, -size))
            character.getMovementQueue().walkStep(0, -size);
        else if (rng == 4 && character.getMovementQueue().canWalk(0, size))
            character.getMovementQueue().walkStep(0, size);
    }

    public static randomClippedStepNotSouth(character: Mobile, size: number) {
        let rng = this.RANDOM.getInclusive(1, 3);
        if (rng == 1 && character.getMovementQueue().canWalk(-size, 0))
            character.getMovementQueue().walkStep(-size, 0);
        else if (rng == 2 && character.getMovementQueue().canWalk(size, 0))
            character.getMovementQueue().walkStep(size, 0);
        else if (rng == 3 && character.getMovementQueue().canWalk(0, size))
            character.getMovementQueue().walkStep(0, size);
    }

    /**
         * Adds the first step to the queue, attempting to connect the server and client
         * position by looking at the previous queue.
         *
         * @param clientConnectionPosition The first step.
         * @return {@code true} if the queues could be connected correctly,
         * {@code false} if not.
         */
    public addFirstStep(clientConnectionPosition: Location): boolean {
        this.reset();
        this.addSteps(clientConnectionPosition);
        return true;
    }

    /**
         * Adds a step to walk to the queue.
         *
         * @param x       X to walk to
         * @param y       Y to walk to
         */
    public walkStep(x: number, y: number) {
        let position = this.character.getLocation().clone();
        position.setX(position.getX() + x);
        position.setY(position.getY() + y);
        this.addSteps(position);
    }

    /**
     * Queues one collision-checked step through a spell freeze. Mithril seeds use this in OSRS
     * PvP; stun, duel restrictions, placement and other movement locks still prevent the step.
     */
    public walkStepIgnoringFreeze(x: number, y: number): boolean {
        if (!this.character.isPlayer() || Math.max(Math.abs(x), Math.abs(y)) !== 1
            || (x !== 0 && y !== 0) || !this.getMobilityIgnoringFreeze().canMove()) {
            return false;
        }

        const source = this.character.getLocation();
        const destination = source.transform(x, y);
        if (!this.checkDestination(destination) || !this.canWalkTo(destination, source)) {
            return false;
        }

        this.reset();
        this.forceOneStepThroughFreeze = true;
        this.points.push(new Point(destination, Direction.fromDeltas(x, y)));
        return true;
    }

    /**
     * One walked tile a script takes for a player it holds still (a quest's walk round a mast): the
     * next movement pass takes this tile alone, as a walk, whatever blocks ordinary movement, and
     * drops whatever a click queued in the meantime. The hold stays on, so no click moves the
     * player between steps. Collision still applies.
     */
    public stepWhileHeld(x: number, y: number): boolean {
        if (Math.max(Math.abs(x), Math.abs(y)) !== 1) return false;
        this.heldStep = { dx: x, dy: y };
        return true;
    }

    /** Drops a queued stepWhileHeld step when its owner cancels, without touching the hold. */
    public clearHeldStep(): MovementQueue {
        this.heldStep = null;
        return this;
    }

    /**
         * Adds a step to this MovementQueue.
         *
         * @param x           The x coordinate of this step.
         * @param y           The y coordinate of this step.
         * @param heightLevel
         */
    private addStep(x: number, y: number, heightLevel: number) {
        if (!this.getMobility().canMove()) {
            return;
        }

        if (this.points.length >= MovementQueue.MAXIMUM_SIZE)
            return;

        const last = this.getLast();
        const deltaX = x - last.position.getX();
        const deltaY = y - last.position.getY();
        const direction = Direction.fromDeltas(deltaX, deltaY);
        if (direction != Direction.NONE) {
            const z = heightLevel ?? this.character.getLocation().getZ() ?? 0;
            this.points.push(new Point(new Location(x, y, z), direction));
        }
        MovementQueue.log(`[movement.addStep] ${this.ownerLabel()} step=${x},${y},${heightLevel} dir=${direction} queueSize=${this.points.length}`);
    }

    /**
         * Adds a step to the queue.
         *
         * @param step The step to add.
         */
    public addSteps(step: Location) {
        if (!this.getMobility().canMove()) {
            return;
        }

        const last = this.getLast();
        const x = step.getX();
        const y = step.getY();
        const z = step.getZ() ?? this.character.getLocation().getZ() ?? 0;
        let deltaX = x - last.position.getX();
        let deltaY = y - last.position.getY();
        const max = Math.max(Math.abs(deltaX), Math.abs(deltaY));
        for (let i = 0; i < max; i++) {
            if (deltaX < 0)
                deltaX++;
            else if (deltaX > 0)
                deltaX--;
            if (deltaY < 0)
                deltaY++;
            else if (deltaY > 0)
                deltaY--;
            this.addStep(x - deltaX, y - deltaY, z);
        }
    }

    /** Stores a routefinder turning point without expanding the segment into tiles. */
    public addCheckpoint(position: Location): void {
        if (!this.getMobility().canMove() || this.points.length >= MovementQueue.MAXIMUM_SIZE) {
            return;
        }
        this.points.push(new Point(position.clone(), Direction.NONE));
        if (this.character.isNpc()) World.markNpcCombatActive(this.character.getAsNpc(), true);
    }

    /** Replaces ordinary NPC combat pursuit with one live footprint destination. */
    public setPursuitCheckpoint(position: Location): void {
        this.reset(false);
        this.lastDestX = position.getX();
        this.lastDestY = position.getY();
        this.setRoute(true, false);
        if (!position.equals(this.character.getLocation())) {
            this.addCheckpoint(position);
        }
        this.syncDestinationFlagToRoute();
    }

    /**
         * Determines the Player's Mobility status
         *
         * @return {Mobility} mobility
         */
    public getMobility(): Mobility {
        if (this.character.getTimers().has(TimerKey.FREEZE)) {
            return Mobility.FROZEN_SPELL;
        }
        return this.getMobilityIgnoringFreeze();
    }

    /** Every lock besides a freeze: a stun, a pending placement, a busy trade or duel still stops a frozen player's interactions. */
    private getMobilityIgnoringFreeze(): Mobility {
        if (this.character.getTimers().has(TimerKey.STUN)) {
            return Mobility.STUNNED;
        }

        if (this.character.isNeedsPlacement() || this.isMovementBlocked() || this.player?.getForceMovement() != null) {
            return Mobility.INVALID;
        }

        if (this.player != null) {
            // Player related checks

            // Wiki: Animation stall. Only a full stall holds the player still; a partial one is
            // visual, so the server keeps walking their true tile underneath it. Deliberately
            // silent: their click was not rejected, it is queued for the tick the stall releases
            // (NetworkBuilder's stalled input).
            if (this.player.getCombat().isAnimationStalled()) {
                return Mobility.ANIMATION_STALL;
            }

            let playerDueling = this.player.getDueling();
            if (!this.player.getTrading().getButtonDelay().finished() || !playerDueling.getButtonDelay().finished()) {
                return Mobility.BUSY;
            }

            if (playerDueling.inDuel() && playerDueling.getRules()[DuelRule.NO_MOVEMENT.getButtonId()]) {
                return Mobility.DUEL_MOVEMENT_DISABLED;
            }
        }

        return Mobility.MOBILE;
    }

    /**
         * Validates a destination for a given player movement.
         *
         * @param destination The intended/potential destination.
         * @return {boolean} destinationValid
         */
    public checkDestination(destination: Location): boolean {
        if (destination.getZ() < 0) {
            return false;
        }

        if (this.character.getLocation().getZ() !== destination.getZ()) {
            return false;
        }

        if (destination.getX() > 32767 || destination.getX() < 0 || destination.getY() > 32767 || destination.getY() < 0) {
            return false;
        }

        return true;
    }

    public requestWalk(destination: Location, runOverride: boolean | null = null): void {
        if (!this.player || this.player.getHitpoints() <= 0) {
            return;
        }
        const mobility = this.getMobility();
        if (!mobility.canMove()) {
            // Mid forced move (a roll) or being placed after one: a plugin may chain another
            // straight away (Ezekiel's dodges), where a normal walk has to wait.
            if ((this.player.getForceMovement() != null || this.character.isNeedsPlacement())
                && !this.isMovementBlocked()
                && this.player.getArea?.()?.handleForcedWalk?.(this.player,
                    { x: destination.getX(), y: destination.getY(), z: destination.getZ() })) {
                return;
            }
            mobility.sendMessage(this.player);
            return;
        }
        if (!this.checkDestination(destination)) {
            return;
        }
        this.reset();
        this.walkToReset();
        // A walk click replaces an interaction's run choice.
        this.clickRunOverride = null;
        if (this.player && require("../../../plugins/PluginManager").PluginManager.emitWalkRoute({
            player: this.player,
            destination: { x: destination.getX(), y: destination.getY(), z: destination.getZ() },
            handled: false,
        })) return;
        PathFinder.calculateWalkRoute(this.player, destination.getX(), destination.getY());
        // Set after routing: the route calculation resets the queue.
        this.runOverride = this.points.length > 0 ? runOverride : null;
    }

    /** Where the queued walk ends, or null when nothing is queued. */
    public getDestination(): Location | null {
        return this.points.peekLast()?.position ?? null;
    }

    private getLast(): Point {
        let last = this.points.peekLast();
        if (!last)
            return new Point(this.character.getLocation(), Direction.NONE);
        return last;
    }

    public syncDestinationFlagToRoute(): void {
        if (!this.player || (this.player.isUnwatchedBot?.() ?? this.player.isPlayerBot?.()) === true) {
            return;
        }
        const destination = this.points.peekLast()?.position;
        const x = destination?.getX() ?? 0;
        const y = destination?.getY() ?? 0;
        // Combat re-affirms the route every cycle; only tell the client when the
        // flag actually moves, otherwise this is two packets per fighter per tick.
        if (this.lastSentDestX === x && this.lastSentDestY === y) {
            return;
        }
        this.lastSentDestX = x;
        this.lastSentDestY = y;
        this.worldClickUnanswered = false;
        this.player.getPacketSender().sendDestination(x, y);
    }

    /** A click on the world has come in: the client marks the clicked tile as the walk's destination by itself. */
    public worldClicked(): void {
        this.worldClickUnanswered = true;
    }

    /**
     * At the turn's end: a click that changed no destination, as on an NPC beside the player or while frozen, still gets the
     * one the player has, or none. Live sends the empty map flag again after such a click (docs/settings.md).
     */
    public answerWorldClick(): void {
        if (!this.worldClickUnanswered) return;
        this.invalidateDestinationFlagCache();
        this.syncDestinationFlagToRoute();
    }

    public followX = -1;
    public followY = -1;
    /** Where this player stood and trailed before this cycle's steps: what a follower reads. */
    private beforeStep: { cycle: number; at: Location; followX: number; followY: number; moving: boolean } | null = null;

    /**
     * @return true if the character is moving.
     */
    public isMovings(): boolean {
        return this.isMoving;
    }

    public beginCycle(): void {
        this.movedThisCycle = false;
        this.ranThisCycle = false;
        this.blockedByDynamicOccupancy = false;
        this.ignoredOccupant = null;
    }

    /**
     * For this cycle only, one player doesn't block this NPC's steps: a large NPC stepping off the
     * target standing under it still covers that player's tile mid-step (Combat.processNpcUnderTarget).
     * Everyone else still blocks it. Cleared by the next beginCycle.
     */
    private ignoredOccupant: Mobile | null = null;
    public ignoreOccupantThisCycle(occupant: Mobile | null): void {
        this.ignoredOccupant = occupant;
    }

    /** The cycle just processed was spent running (a running tick spends energy). */
    public didRunThisCycle(): boolean {
        return this.ranThisCycle;
    }

    public didMoveThisCycle(): boolean {
        return this.movedThisCycle;
    }

    /**
     * Keeps the mobile in place for `ticks` world cycles from this one, without the freeze's side effects: the
     * queued route is kept, walk clicks are still taken and walked once the hold ends, and no freeze timer,
     * immunity or message is set. For a hold briefer than a freeze (the Chaos druid's cast, docs/chaos-druids.md).
     */
    public holdStepsFor(ticks: number): void {
        if (!(ticks > 0)) return;
        this.stepHoldUntilCycle = Math.max(this.stepHoldUntilCycle, World.getProcessCycle() + Math.floor(ticks) - 1);
    }

    /** Whether a step hold keeps the mobile in place this world cycle. */
    public isStepHeld(): boolean {
        return World.getProcessCycle() <= this.stepHoldUntilCycle;
    }

    /** Stepped during the current world cycle (unlike didMoveThisCycle, never stale before this actor's turn). */
    public steppedThisWorldCycle(): boolean {
        return this.lastMoveCycle === World.getProcessCycle();
    }

    public didMovePreviousCycle(): boolean {
        return this.lastMoveCycle === World.getProcessCycle() - 1;
    }

    /** The world cycle of this mobile's last step; negative before its first. */
    public getLastMoveCycle(): number {
        return this.lastMoveCycle;
    }

    public wasBlockedByDynamicOccupancy(): boolean {
        return this.blockedByDynamicOccupancy;
    }

    /**
     * True when the last processed cycle could not advance for a reason the route
     * finder can actually see - a shut door, a new wall.
     *
     * Deliberately false when an entity was in the way. Entity-occupancy flags are
     * invisible to both pathfinders and are only tested when the actor is about to
     * step, so rerouting around a blocker would return the identical route and burn
     * a search every cycle. The queue is kept instead, and the actor resumes its
     * original path once the blocker moves.
     */
    public isStepBlocked(): boolean {
        return this.stepBlocked;
    }

    public wasRouteInvalidated(): boolean {
        return this.stepBlocked && !this.stepBlockedByEntity;
    }

    public invalidateDestinationFlagCache(): void {
        this.lastSentDestX = Number.MIN_SAFE_INTEGER;
        this.lastSentDestY = Number.MIN_SAFE_INTEGER;
    }

    public setExternalMovement(moving: boolean, tileChanged = false): void {
        this.externalMovementUntil = moving ? Date.now() + 250 : 0;
        if (tileChanged && this.player) {
            this.handleRegionChange();
            this.syncWildernessStateForMovedPlayer();
        }
    }

    public hasPendingWork(): boolean {
        if (this.externalMovementUntil > Date.now()) return true;
        if (this.heldStep || this.points.length > 0 || this.isMoving) {
            return true;
        }
        if (this.character.getFollowing() != null) {
            return true;
        }
        return false;
    }

    public process() {
        this.movedThisCycle = false;
        // Before anything below: processFollowing() resets the trail tile of a leader who is following too.
        if (this.player) {
            this.beforeStep = { cycle: World.getProcessCycle(), at: this.character.getLocation(),
                followX: this.followX, followY: this.followY, moving: this.isMoving };
        }
        if (this.externalMovementUntil > Date.now()) {
            // A stepWhileHeld step waits here and is taken once the external movement ends.
            this.isMoving = this.getMobility().canMove();
            this.movedThisCycle = this.isMoving;
            if (this.isMoving) this.lastMoveCycle = World.getProcessCycle();
            return;
        }
        const heldStep = this.heldStep;
        this.heldStep = null;
        if (heldStep) {
            this.points.clear();
            this.points.push(new Point(this.character.getLocation().transform(heldStep.dx, heldStep.dy),
                Direction.fromDeltas(heldStep.dx, heldStep.dy)));
        }
        const ownerLabel = this.ownerLabel();
        if (
            !heldStep &&
            this.points.length === 0 &&
            !this.isMoving &&
            this.character.getFollowing() == null
        ) {
            return;
        }

        const forceOneStepThroughFreeze = this.forceOneStepThroughFreeze;
        this.forceOneStepThroughFreeze = false;
        if (!heldStep && this.isStepHeld()) {
            // The route stays queued and is walked once the hold ends.
            this.isMoving = false;
            return;
        }
        if (!heldStep && !(forceOneStepThroughFreeze
            ? this.getMobilityIgnoringFreeze()
            : this.getMobility()).canMove()) {
            this.isMoving = false;
            return;
        }

        if (!heldStep && this.character.getFollowing() != null) {
            ServerPerf.measurePhase(
                "movement.process.follow",
                () => this.processFollowing()
            );
        }

        if (this.points.length > 0) {
            MovementQueue.log(`[movement.process] ${ownerLabel} processing ${this.points.length} steps; run=${this.isRunToggled()}`);
        }

        const start = this.character.getLocation();
        let current = start;
        let previous = start;
        let steps = heldStep || forceOneStepThroughFreeze ? 1 : this.isRunToggled() ? 2 : 1;
        let moved = false;
        let stepsMoved = 0;
        this.stepBlocked = false;
        this.stepBlockedByEntity = false;

        while (steps-- > 0) {
            while (this.points.peekFirst()?.position.equals(current)) {
                this.points.shift();
            }
            const checkpoint = this.points.peekFirst();
            if (!checkpoint) {
                break;
            }
            if (this.character.isNpc()) World.raiseNpcFlags(this.character as NPC);
            const next = ServerPerf.measurePhase(
                "movement.process.step_check",
                () => this.validatedStep(current, checkpoint.position)
            );
            if (!next) {
                MovementQueue.log(`[movement.process] ${ownerLabel} blocked toward ${checkpoint.position.toString()} (checkpoint retained)`);
                this.stepBlocked = true;
                this.stepBlockedByEntity = this.blockedByDynamicOccupancy;
                this.reportHeldFollower();
                break;
            }
            this.followHeldTicks = 0;

            // An area may veto the resolved NPC step, including an explicitly
            // clipping-ignoring walk. It never permits a candidate that failed
            // the existing clipping/occupancy checks. Keep this checkpoint and
            // stop before changing location, direction or following history.
            if (this.character.isNpc()) {
                const area = this.character.getArea();
                if (typeof area?.canNpcStep === "function"
                    && require("../../../plugins/PluginManager").PluginManager.callArea(
                        area, "canNpcStep", this.character.getAsNpc(), current, next
                    ) === false) {
                    this.stepBlocked = true;
                    this.stepBlockedByEntity = false;
                    break;
                }
            }

            const direction = Direction.fromDeltas(
                next.getX() - current.getX(),
                next.getY() - current.getY()
            );
            this.followX = current.getX();
            this.followY = current.getY();
            previous = current;
            current = next;
            const teleportSerial = this.character.getTeleportSerial();
            this.character.setLocation(next);
            if (!this.character.getLocation().equals(next)
                || this.character.getTeleportSerial() !== teleportSerial) {
                // A synchronous location/map-square hook redirected this step. Encode the actual
                // destination as placement, not the stale queued walk/run. A rollback to the
                // previous tile preserves earlier legal steps' energy, never the denied step.
                current = this.character.getLocation();
                stepsMoved = current.equals(previous) ? stepsMoved : 0;
                moved = !current.equals(start);
                this.reset();
                this.character.setWalkingDirection(Direction.NONE);
                this.character.setRunningDirection(Direction.NONE);
                this.character.setNeedsPlacement(true);
                this.character.setResetMovementQueue(true);
                break;
            }
            if (!moved) {
                this.character.setWalkingDirection(direction);
            } else {
                this.character.setRunningDirection(direction);
            }
            moved = true;
            stepsMoved++;

            if (checkpoint.position.equals(current)) {
                this.points.shift();
            }
        }

        if (this.character.isPlayer()) {
            if (moved) {
                this.handleRegionChange();
                this.syncWildernessStateForMovedPlayer();
                // Live OSRS: only a tick that covered two tiles is a run tick; a lone step is a walk.
                this.drainRunEnergy(stepsMoved);
                // Not a step a scene takes for them (stepWhileHeld, setScriptedRun).
                if (!heldStep && !this.scriptedRun) this.player?.endHeldPose();
            }
        }

        this.isMoving = moved;
        this.movedThisCycle = moved;
        if (moved) this.lastMoveCycle = World.getProcessCycle();

        if (this.points.length === 0) {
            this.runOverride = null;
            this.syncDestinationFlagToRoute();
        }

        if (!moved && this.points.length > 0) {
            MovementQueue.log(`[movement.process] ${ownerLabel} did not move; remaining checkpoints ${this.points.length}`);
        }
    }

    private ownerLabel(): string {
        return this.character.isPlayer()
            ? `player:${this.character.getAsPlayer().getUsername()}`
            : `npc:${(this.character as any).getId ? (this.character as any).getId() : "unknown"}`;
    }

    public canWalkTo(next: Location, source: Location = this.character.getLocation()) {
        if (
            next.getZ() !== source.getZ() ||
            // Owner noclip (#5630): a flagged player's own step ignores collision; everyone else is checked.
            (!isNoclip(this.character) &&
                !RegionManager.canMovestart(
                    source,
                    next,
                    this.character.getSize(),
                    this.character.getSize(),
                    this.character.getWalkClipArea()
                ))
        ) {
            return false;
        }
        if (this.isDynamicallyOccupied(next, source)) {
            return false;
        }
        // A wander step stays on the tiles the coordinator allows. A path route is left alone,
        // so a guide or a follow can still use the route finder.
        if (this.character.isNpc() && !this.wasRouteEvaluated()) {
            const coordinator = this.character.getAsNpc()?.getMovementCoordinator?.();
            if (coordinator && !coordinator.allowsWanderTile(next.getX(), next.getY(), next.getZ())) {
                return false;
            }
        }
        // The "full" flag is collision like a wall's: a diagonal step needs both tiles it
        // cuts past free as well, so a player can't slip between two Castle Wars barricades
        // (issue 1929).
        const dx = next.getX() - source.getX();
        const dy = next.getY() - source.getY();
        if (this.character.isPlayer() && dx !== 0 && dy !== 0) {
            const size = this.character.getSize();
            const privateArea = this.character.getPrivateArea();
            if (World.isPlayerBlockingNpcOnTile(source.transform(dx, 0), size, privateArea)
                || World.isPlayerBlockingNpcOnTile(source.transform(0, dy), size, privateArea)) {
                return false;
            }
        }
        return !this.isCornerHeld(source, dx, dy);
    }

    /**
     * An NPC or player holding a tile a diagonal step cuts past stops a size-1 NPC, as a wall there would: it goes
     * round (rsprox 243/923272 ticks 990-996). A larger NPC's step reads no tile outside its next footprint, and pets
     * cut past both. Counts in docs/entity-collision.md, "Corners".
     */
    private isCornerHeld(source: Location, dx: number, dy: number): boolean {
        if (dx === 0 || dy === 0 || !this.character.isNpc() || this.character.getSize() !== 1
            || this.character.getAsNpc().isPet()) {
            return false;
        }
        return this.isDynamicallyOccupied(source.transform(dx, 0), source)
            || this.isDynamicallyOccupied(source.transform(0, dy), source);
    }

    /**
     * Occupancy the static clipping map cannot know about. The NPC flag is set and
     * checked by NPCs only; players pass over it and clear it, as does an NPC stepping
     * off a tile another still stands on (World.clearedNpcFlags: the entity-stacking
     * mechanic) - osrs-docs: Entity Collision, NPC flag
     * "Checked by: all NPCs but the excluded NPCs". Only the separate "full" flag
     * (NPC.BLOCKS_PLAYERS_FLAG: the Agility Pyramid's blocks) blocks players; they keep
     * their path and step on once it moves.
     *
     * An NPC outside entity collision passes other NPCs and players (NPC.canWalkThroughNPCs,
     * NPC.canWalkThroughPlayers); one with NPC.WALK_THROUGH_NPCS_FLAG passes NPCs only; a
     * follower pet holds no flag but passes neither (docs/entity-collision.md).
     */
    private isDynamicallyOccupied(next: Location, source: Location | null = null): boolean {
        const size = this.character.getSize();
        const privateArea = this.character.getPrivateArea();
        if (this.character.isNpc()) {
            const npc = this.character as NPC;
            // Only the tiles the step enters: a large NPC's next footprint overlaps its current one,
            // and whatever stands under that overlap doesn't stop it (World.coversTile, issue 6116).
            // An NPC outside entity collision reads neither the NPC flag nor the full one.
            if (!npc.canWalkThroughNPCs() && World.isNpcOccupyingTile(next, npc, size, privateArea, true, source)) {
                return true;
            }
            if (npc.canWalkThroughPlayers()) return false;
            const ignored = this.ignoredOccupant?.isPlayer() ? this.ignoredOccupant.getAsPlayer() : null;
            if (World.isPlayerOccupyingTile(next, ignored, size, privateArea, true, source, npc.isOwnerOnly?.() ? npc : null)) {
                return true;
            }
        } else if (this.character.isPlayer() && World.isPlayerBlockingNpcOnTile(next, size, privateArea)) {
            return true;
        }
        return false;
    }

    /**
     * Diagonal first, then east/west, then north/south, for any size: OSRS's larger NPCs step
     * diagonally too when their whole footprint can (captured: Ocellus and Ezekiel at 3x3, Bork
     * at 4x4, Dreadnoth at 5x5, 260 diagonal steps), and only square the corner when the
     * diagonal is blocked.
     */
    private validatedStep(source: Location, destination: Location): Location | null {
        const signX = Math.sign(destination.getX() - source.getX());
        const signY = Math.sign(destination.getY() - source.getY());
        // An NPC that moves over what the map blocks (the Inferno's Ancestral Glyph, over the
        // pit before TzKal-Zuk) steps straight on, as OSRS's walk steps without collision.
        if (this.character.hasFlag?.(MovementQueue.IGNORE_CLIPPING_FLAG)) {
            return source.transform(signX, signY);
        }
        const candidates: number[][] = [];
        if (signX !== 0 && signY !== 0) {
            candidates.push([signX, signY]);
        }
        if (signX !== 0) candidates.push([signX, 0]);
        if (signY !== 0) candidates.push([0, signY]);
        for (const [offsetX, offsetY] of candidates) {
            const next = source.transform(offsetX, offsetY);
            if (this.canWalkTo(next, source)) {
                return next;
            }
            if (next.getZ() === source.getZ() && RegionManager.canMovestart(
                source,
                next,
                this.character.getSize(),
                this.character.getSize(),
                this.character.getWalkClipArea()
            ) && this.isDynamicallyOccupied(next, source)) {
                this.blockedByDynamicOccupancy = true;
            }
        }
        return null;
    }


    public handleRegionChange() {
        const player = (this.character as Player);
        // Make sure lastKnownRegion is always populated to avoid null access during early ticks.
        if (!this.character.getLastKnownRegion()) {
            this.character.setLastKnownRegion(this.character.getLocation().clone());
        }
        const diffX = this.character.getLocation().getX() - this.character.getLastKnownRegion().getRegionX() * 8;
        const diffY = this.character.getLocation().getY() - this.character.getLastKnownRegion().getRegionY() * 8;
        // A plane change keeps the same x/y region, but it swaps the whole set of
        // NPCs/objects visible to the player, so it must refresh the active regions
        // too (otherwise the new floor's NPCs are never sent until a relog).
        let regionChanged = this.character.getLocation().getZ() !== this.character.getLastKnownRegion().getZ();
        if (diffX < 16)
            regionChanged = true;
        else if (diffX >= 88)
            regionChanged = true;
        if (diffY < 16)
            regionChanged = true;
        else if (diffY >= 88)
            regionChanged = true;
        if (regionChanged) {
            this.character.setLastKnownRegion(player.getLocation().clone());
            if ((player.isUnwatchedBot?.() ?? player.isPlayerBot?.()) !== true) {
                World.markActiveRegionsDirty();
            }
        }
    }

    /**
     * Energy units one running tick costs (Wiki: Energy). Weight is clamped to 0-64 kg and the
     * Agility level is the boosted one; a tick with less energy left only spends what remains.
     */
    public static runEnergyDrainUnits(p: Player): number {
        const weight = Math.max(0, Math.min(64, p.getWeightKg()));
        const agility = p.getSkillManager().getCurrentLevel(Skill.AGILITY);
        const base = Math.floor((60 + Math.floor((67 * weight) / 64)) * (1 - agility / 300));
        // The step's own cost, before any modifier (stamina, the endurance ring, a league): Ruinous Grace pays prayer for it.
        PluginManager.emitCustomEvent("movement:run-step", { player: p, units: base });
        return Math.max(0, Math.floor(applyRunEnergyDrainModifiers(p, base)));
    }

    /** Energy units regained per tick not spent running, before the graceful set bonus. */
    public static runEnergyRestoreUnits(p: Player): number {
        const agility = p.getSkillManager().getCurrentLevel(Skill.AGILITY);
        const base = Math.floor(agility / 10) + 15;
        return Math.max(0, Math.floor(applyRunEnergyRestoreModifiers(p, base)));
    }

    private drainRunEnergy(stepsMoved: number) {
        const player = (this.character as Player);
        // A bot runs out of energy as a player does: running is a player's choice with a player's cost.
        if (this.isRunToggled() && stepsMoved >= 2) {
            this.ranThisCycle = true;
            if (this.scriptedRun) return;
            player.setRunEnergyUnits(player.getRunEnergyUnits() - MovementQueue.runEnergyDrainUnits(player));
            if (player.getRunEnergyUnits() <= 0) {
                player.setRunEnergyUnits(0);
                this.runOverride = null;
                this.clickRunOverride = null;
                player.setRunning(false);
                player.getPacketSender().sendRunStatus();
            }
            player.getPacketSender().sendRunEnergy();
        }
    }

    /**
     * The multi-combat icon is not set here: AreaManager.process owns it, later this cycle. Clearing
     * it on every step outside the Wilderness flipped varbit 4605 off and on each tick in any
     * multi-combat area, and its varp (1021) makes the client redraw the whole gameframe (script 902).
     */
    private syncWildernessStateForMovedPlayer() {
        const player = this.character as Player;
        const location = player.getLocation();
        const inWilderness = Wilderness.isInLocation(location);
        // The level is the game's rule (who may attack whom), for every player; only the menu option is the client's.
        player.setWildernessLevel(inWilderness ? Wilderness.levelAt(location.getX(), location.getY()) : 0);
        if ((player.isUnwatchedBot?.() ?? player.isPlayerBot?.()) === true) return;
        // The pvp_icons overlay (and its level text) is owned by the Wilderness plugin.
        player.getPacketSender().sendInteractionOption(inWilderness ? "Attack" : "null", 2, true);
    }

    public reset(clearDestination = true): MovementQueue {
        this.forceOneStepThroughFreeze = false;
        this.externalMovementUntil = 0;
        this.runOverride = null;
        // clickRunOverride and scriptedRun outlive a reset: interactions reset the queue on every
        // re-path, and scripted runs reset between legs until cleared with setScriptedRun(false).
        // A click's walk starts with a reset, which is where its run choice takes over.
        if (this.pendingClickRunOverride !== undefined) {
            this.clickRunOverride = this.pendingClickRunOverride;
            this.pendingClickRunOverride = undefined;
        }
        this.points.clear();
        this.followX = -1;
        this.followY = -1;
        this.isMoving = false;
        this.foundRoute = false;
        this.routeEvaluated = false;
        this.alternativeRoute = false;
        this.stepBlocked = false;
        this.stepBlockedByEntity = false;
        if (clearDestination) {
            this.syncDestinationFlagToRoute();
        }
        return this;
    }

    public resetFollow() {
        this.character.setCombatFollowing(null);
        this.character.setFollowing(null);
        this.character.setMobileInteraction?.(null);
        this.character.setPositionToFace(null);
    }

    public processFollowing() {
        const following = this.character.getFollowing();
        if (!following) {
            return;
        }
        const nowMs = Date.now();

        // A pet waits out its owner's death and catches up once they respawn.
        const npcCharacter = this.character.isNpc() ? this.character.getAsNpc() : null;
        const ownedPet = npcCharacter?.isPet() === true && npcCharacter.getOwner() === following;
        if (ownedPet && following.isRegistered()
            && (following.getHitpoints() <= 0 || following.getAsPlayer()?.isDyingReturn?.() === true)) {
            this.reset();
            return;
        }

        if (
            following === this.character ||
            !following.isRegistered() ||
            following.getHitpoints() <= 0 ||
            (following.isPlayer?.() && following.getAsPlayer()?.isDyingReturn?.() === true) ||
            (following.isNpc?.() && following.getAsNpc?.()?.isDyingFunction?.() === true)
        ) {
            this.character.setFollowing(null);
            this.character.setMobileInteraction(null);
            this.character.setPositionToFace(null);
            this.character.setCombatFollowing(null);
            this.reset();
            return;
        }

        const playerFollowingPlayer = this.character.isPlayer() && following.isPlayer();

        // A pet does not follow its owner into an area that bars followers (a canoe ride): it waits where it
        // is, still following, and catches up once the owner is somewhere it may go. An area that only
        // refuses dropping a pet (allowSummonPet) still takes a pet already following in: Wiki (Pet), the
        // Chambers of Xeric "with a pet already following you" and the Gauntlet's visible followers.
        if (this.petBarredFrom(following)) {
            this.reset();
            return;
        }

        // Some places hide a follower instead (Pets, Hidden.Pets): it stays where it is until its owner leaves them.
        if (ownedPet) {
            const event = { entity: this.character, following, held: false };
            PluginManager.emitCustomEvent("movement:pet-follow", event);
            if (event.held) {
                this.reset();
                return;
            }
        }

        // A pet waits out its owner's teleport windup without dropping follow, so it teleports
        // beside its owner once they land (OSRS 14 Oct 2026: pets follow through teleports).
        if (ownedPet && following.isTeleportingReturn()) {
            this.reset();
            return;
        }

        if (following.getPrivateArea() != this.character.getPrivateArea()) {
            if (this.tryTeleportPetToFollower(following)) {
                return;
            }
            this.character.setFollowing(null);
            this.character.setMobileInteraction(null);
            this.character.setPositionToFace(null);
            this.reset();
            return;
        }

        // A leader who teleports (including going up or down a level) is gone: OSRS ends
        // the follow there, rather than walking the follower to wherever the leader landed.
        if (
            playerFollowingPlayer &&
            (following.getLocation().getZ() != this.character.getLocation().getZ() ||
                following.getTeleportSerial() != this.character.getFollowedTeleportSerial())
        ) {
            this.character.setFollowing(null);
            this.character.setMobileInteraction(null);
            this.character.setPositionToFace(null);
            this.reset();
            return;
        }

        // Pets snap back to their owner when they fall behind or after their owner teleports
        // (including short teleports, Fairy Rings, and PoH exits). Every other follower keeps
        // chasing: OSRS follow is a persistent interaction, so a player can follow another
        // across the whole map and a leader outrunning the 15-tile view does not end it.
        const ownerTeleported = ownedPet &&
            following.getTeleportSerial() !== this.character.getFollowedTeleportSerial();
        const tooFarAway = !following
            .getLocation()
            .isWithinDistance(this.character.getLocation(), GameConstants.PET_FOLLOW_AUTO_TELEPORT_DISTANCE);
        if ((tooFarAway || ownerTeleported) && this.tryTeleportPetToFollower(following)) {
            return;
        }

        if (!playerFollowingPlayer && (following.isTeleportingReturn() || tooFarAway)) {
            this.character.setFollowing(null);
            this.character.setMobileInteraction(null);
            this.character.setPositionToFace(null);
            this.reset();
            return;
        }

        this.character.setMobileInteraction(following);
        this.character.setPositionToFace(following.getLocation());
        if (!this.getMobility().canMove()) {
            return;
        }

        const leaderQueue = following.getMovementQueue();
        const trails = playerFollowingPlayer && this.character.getCombatFollowing() == null;
        // OSRS follow is a tick behind whoever is processed first: rsprox recordings 1596, 1710 and 1837
        // keep a running follower three tiles back (one tile, plus the leader's tick).
        const before = trails && leaderQueue.beforeStep?.cycle === World.getProcessCycle()
            ? leaderQueue.beforeStep : null;
        const leaderAt = before?.at ?? following.getLocation();
        const followerDistance = before
            ? this.character.getLocation().getDistance(leaderAt)
            : this.character.calculateDistance(following);
        const leaderMoving = before?.moving ?? leaderQueue.isMovings();
        const destX = before?.followX ?? leaderQueue.followX;
        const destY = before?.followY ?? leaderQueue.followY;

        // When not overlapping and already adjacent to a stationary leader,
        // do not re-route; this avoids jittering too close/too far while idle.
        if (followerDistance <= 1 && !leaderMoving && followerDistance !== 0) {
            if (!RegionManager.canMovestart(this.character.getLocation(), leaderAt,
                this.character.getSize(), this.character.getSize(), this.character.getWalkClipArea())) {
                this.notifyFollowBlocked(following, "blocked-adjacent");
            }
            return;
        }

        let destination: Location | null = null;
        if (destX !== -1 && destY !== -1) {
            destination = new Location(destX, destY, this.character.getLocation().getZ());
        }

        // OSRS: a player following a player (not a combat chase) walks onto the tile the
        // leader just left, so it trails directly behind instead of stepping to its side.
        const trailsLeader = trails && destination != null && destination.getDistance(leaderAt) === 1;
        if (trailsLeader && destination.equals(this.character.getLocation())) {
            return;
        }

        if (
            destination == null ||
            destination.equals(this.character.getLocation()) ||
            (followerDistance > 1 && !trailsLeader)
        ) {
            destination = this.getClosestFollowTile(following, leaderAt) ?? destination;
        }

        if (
            destination == null ||
            destination.equals(this.character.getLocation())
        ) {
            if (followerDistance > 1) this.notifyFollowBlocked(following, "no-destination");
            return;
        }

        // Avoid resetting and rebuilding identical routes each tick for bots.
        if (this.shouldThrottleBotRepath(destination, nowMs)) {
            return;
        }

        this.reset();
        this.markBotRepathScheduled(destination, nowMs);
        const checkpoints = PathFinder.calculateWalkRoute(this.character, destination.getX(), destination.getY());
        // An alternative route can succeed with zero checkpoints while the
        // follower is still separated. It will never reach emitPathBlocked.
        if (checkpoints === 0 && followerDistance > 1) this.notifyFollowBlocked(following, "empty-route");
    }

    /** A follower pet held by who stands ahead of it for FOLLOW_HELD_TICKS is reported as blocked. */
    private reportHeldFollower(): void {
        const following = this.character.getFollowing?.();
        const pet = following != null && this.character.isNpc()
            && this.character.getAsNpc().isPet() && this.character.getAsNpc().getOwner() === following;
        if (!pet || !this.stepBlockedByEntity) {
            this.followHeldTicks = 0;
            return;
        }
        if (++this.followHeldTicks < MovementQueue.FOLLOW_HELD_TICKS) return;
        this.followHeldTicks = 0;
        if (this.character.getLocation().getDistance(following.getLocation()) > 1) {
            this.notifyFollowBlocked(following, "held-by-entity");
        }
    }

    private notifyFollowBlocked(following: Mobile, reason: string): void {
        PluginManager.emitCustomEvent("movement:follow-blocked", { entity: this.character, following, reason });
    }

    /** The free tile closest to the follower round the leader as it stood at `at` (this tick's start for a trailing follower). */
    private getClosestFollowTile(leader: Mobile, at: Location = leader.getLocation()): Location | null {
        const privateArea = this.character.getPrivateArea();
        const current = this.character.getLocation();
        let bestTile: Location | null = null;
        let bestDistance = Number.POSITIVE_INFINITY;
        const size = leader.getSize();
        const ring: Location[] = [];
        for (let i = 0; i < size; i++) {
            ring.push(at.transform(i, -1), at.transform(i, size), at.transform(-1, i), at.transform(size, i));
        }
        for (const tile of ring) {
            if (RegionManager.blocked(tile, privateArea)) {
                continue;
            }
            const distance = tile.getDistance(current);
            if (distance < bestDistance) {
                bestDistance = distance;
                bestTile = tile;
            }
        }

        return bestTile;
    }

    private petBarredFrom(following: Mobile): boolean {
        if (!this.character.isNpc() || !this.character.getAsNpc().isPet()) {
            return false;
        }
        const area: any = following.getArea();
        return typeof area?.barsFollowers === "function" && area.barsFollowers(following) === true;
    }

    private tryTeleportPetToFollower(following: Mobile): boolean {
        if (!this.character.isNpc()) {
            return false;
        }

        const npc = this.character.getAsNpc();
        if (!npc.isPet()) {
            return false;
        }

        const targetPrivateArea = following.getPrivateArea();
        const targetLocation = following.getLocation();
        const preferredTiles: Location[] = [];
        const fallbackTiles: Location[] = [];
        for (const tile of following.outterTiles()) {
            if (RegionManager.blocked(tile, targetPrivateArea)) {
                continue;
            }
            if (RegionManager.canMovestart(tile, targetLocation, npc.getSize(), npc.getSize(), targetPrivateArea)) {
                preferredTiles.push(tile);
            } else {
                fallbackTiles.push(tile);
            }
        }

        const tiles = preferredTiles.length > 0 ? preferredTiles : fallbackTiles;
        const destination =
            tiles.length > 0
                ? tiles[Misc.getRandom(tiles.length - 1)]
                : targetLocation.clone();

        npc.setVisible(false);
        npc.moveTo(destination);
        npc.setVisible(true);
        npc.setArea(targetPrivateArea ?? following.getArea());
        npc.syncFollowedTeleportSerial(following);
        npc.setPositionToFace(targetLocation);
        npc.setMobileInteraction(following);
        return true;
    }

    // Gets the size of the queue.
    public size(): number {
        return this.points.length;
    }

    /**
     * Sets the run choice of an interaction click (see clickRunOverride); null follows the run setting.
     * It takes effect when the click starts its walk (every walk to a target resets the queue
     * first), so a click that walks nowhere leaves a walk in progress as it is.
     */
    public setClickRunOverride(run: boolean | null): void {
        this.pendingClickRunOverride = run;
    }

    /** Drops a click's run choice that no walk took up this turn. */
    public dropPendingClickRunOverride(): void {
        this.pendingClickRunOverride = undefined;
    }

    /** Ends an interaction click's run choice, for a walk the click didn't start (a retaliation chase). */
    public endClickRunOverride(): void {
        this.clickRunOverride = null;
        this.pendingClickRunOverride = undefined;
    }

    /**
     * Ends an interaction click's run choice once the player is idle: no route, follow, fight
     * or walk-to interaction left. Checked at the end of every turn, moving or not.
     */
    public endClickRunOverrideWhenIdle(): void {
        if (this.clickRunOverride === null || this.points.length > 0) return;
        if (this.character.getFollowing() != null || this.character.getCombat().getTarget() != null) return;
        if (this.character.isPlayer() && TaskManager.hasWalkToTask(this.character.getIndex())) return;
        this.clickRunOverride = null;
    }

    /**
     * Forces 2-tile run stepping for a scripted movement sequence without draining run energy,
     * sending run-energy packets, or being affected by the player's run toggle or 0 run energy.
     * Survives reset() until cleared with setScriptedRun(false).
     */
    public setScriptedRun(enabled: boolean): MovementQueue {
        this.scriptedRun = enabled;
        return this;
    }

    public isScriptedRun(): boolean {
        return this.scriptedRun;
    }

    public isRunToggled(): boolean {
        if (this.scriptedRun) return true;
        if (this.character.isPlayer() && (this.character as Player).isWalkOnly?.()) return false;
        return this.character.isPlayer()
            ? this.runOverride ?? this.clickRunOverride ?? (this.character as Player).isRunningReturn()
            : this.character.getAsNpc().getMovementSteps() > 1;
    }

    public setBlockMovement(blockMovement: boolean): MovementQueue {
        this.blockMovement = blockMovement;
        this.blockMovementGeneration++;
        return this;
    }

    /**
     * Changes on every setBlockMovement call. A delayed owner that saved it right after taking the
     * hold releases only while it is unchanged, never a hold another system took (or gave back) since.
     */
    public getBlockMovementGeneration(): number {
        return this.blockMovementGeneration;
    }

    public isMovementBlocked(): boolean {
        return this.blockMovement;
    }

    /** Placement or exactmove, with no other movement lock. */
    private waitingOnForcedMove(): boolean {
        if (this.isMovementBlocked()) return false;
        return this.character.isNeedsPlacement?.() === true || this.player?.getForceMovement?.() != null;
    }

    /** The placement or exactmove this click's own route hook started, or null when it started none. */
    private ownForcedMove(): { force: unknown; cycle: number } | null {
        if (!this.waitingOnForcedMove()) return null;
        return { force: this.player?.getForceMovement?.() ?? null, cycle: World.getProcessCycle() };
    }

    /** True while that placement or exactmove (and no later one) still holds this click's walk or operation. */
    private ownForcedMoveHolds(own: { force: unknown; cycle: number } | null | undefined): boolean {
        if (!own) return false;
        if (own.force != null && this.player?.getForceMovement?.() === own.force) return true;
        return this.player?.isNeedsPlacement?.() === true && World.getProcessCycle() === own.cycle;
    }

    public lastDestX: number;
    public lastDestY: number;
    public pathX: number;
    public pathY: number;
    private nextBotFollowRepathAt = 0;

    public setPathX(x: number): MovementQueue {
        this.pathX = (this.character.getLocation().getRegionX() * 8) + x;
        return this;
    }

    public setPathY(y: number): MovementQueue {
        this.pathY = (this.character.getLocation().getRegionY() * 8) + y;
        return this;
    }

    private foundRoute: boolean;

    public setRoute(route: boolean, alternative = false) {
        this.routeEvaluated = true;
        this.foundRoute = route;
        this.alternativeRoute = alternative;
    }

    public hasRoute(): boolean {
        return this.foundRoute;
    }

    public wasRouteEvaluated(): boolean {
        return this.routeEvaluated;
    }

    public usedAlternativeRoute(): boolean {
        return this.alternativeRoute;
    }

    public pointsReturn() {
        return this.points.toArray();
    }

    private isBotPlayer(): boolean {
        return this.character.isPlayer() && this.character.getAsPlayer().isPlayerBot();
    }

    private shouldThrottleBotRepath(destination: Location, nowMs: number): boolean {
        if (!this.isBotPlayer() || !destination) {
            return false;
        }
        if (this.lastDestX !== destination.getX() || this.lastDestY !== destination.getY()) {
            return false;
        }
        if (this.points.length > 0) {
            return true;
        }
        return nowMs < this.nextBotFollowRepathAt;
    }

    private markBotRepathScheduled(destination: Location, nowMs: number): void {
        if (!this.isBotPlayer() || !destination) {
            return;
        }
        this.lastDestX = destination.getX();
        this.lastDestY = destination.getY();
        this.nextBotFollowRepathAt =
            nowMs + MovementQueue.BOT_FOLLOW_REPATH_COOLDOWN_MS;
    }

    public walkToGroundItem(pos: Location, action: () => void) {
        // On the item already, the op runs now (walkToTile), and it still replaces the player's
        // interaction as a walk to it does: an attack ends with it (live, a Take spammed on the tile
        // under the player after one Attack: no swing after the first Take).
        if (PathFinder.reachedTile(this.player, pos)) this.walkToReset();
        this.walkToTile(pos, action, MovementQueue.reachedGroundItem, { failWhenUnreachable: true });
    }

    /**
     * Operable distance for a ground item. Standing on the tile always counts.
     * An adjacent tile only counts when this cycle produced no step, which is
     * upstream's `stepsTaken === 0` gate: a click from one tile away still routes
     * onto the item and picks it up on arrival, but a player who cannot close the
     * last square (frozen, blocked) still gets to take it.
     */
    private static reachedGroundItem(entity: Mobile, destination: Location): boolean {
        if (PathFinder.reachedTile(entity, destination)) {
            return true;
        }
        return !entity.getMovementQueue().didMoveThisCycle() &&
            PathFinder.reachedObj(entity, destination);
    }

    /**
     * @param reached decides when the destination counts as arrived at. Defaults to
     *   standing exactly on the tile, which is what a plugin-supplied route
     *   destination wants.
     * @param options.failWhenUnreachable ends the walk with "I can't reach that!" once a
     *   closest-tile route is used up without reaching the destination (live: a jug on the
     *   Lumbridge kitchen table, clicked from the corridor behind the wall). Ground items
     *   and a tile a route hook chose for a loc click both ask for it; without it the walk
     *   keeps re-routing.
     */
    public walkToTile(
        pos: Location,
        action: () => void,
        reached: (entity: Mobile, destination: Location) => boolean = PathFinder.reachedTile,
        options: { failWhenUnreachable?: boolean; approach?: () => boolean; ownForcedMove?: { force: unknown; cycle: number } | null } = {}
    ) {
        // Call time, not tick time: only an exact tile match may skip the walk.
        // Anything looser would let an adjacent click resolve without stepping.
        if (PathFinder.reachedTile(this.player, pos)) {
            action();
            return;
        }

        let mobility = this.getMobility();
        if (!mobility.canMove()) {
            // A route hook may have just stood the player up with a placement and exactmove.
            // Queue the walk; process() waits until that forced move finishes.
            if (!(options.ownForcedMove && this.waitingOnForcedMove())) {
                mobility.sendMessage(this.player);
                this.reset();
                return;
            }
        }

        if (!this.checkDestination(pos)) {
            this.reset();
            return;
        }

        this.reset();

        this.walkToReset();

        // Already in approach range: no step, the action runs as it would on arrival.
        const inRange = options.approach?.() === true;
        if (!inRange) PathFinder.calculateGroundItemRoute(this.player, pos);
        let lastRouteCycle = World.getProcessCycle();
        let reachedDestination = false;

        TaskManager.submit(new MovementTask(this.player.getIndex(), (task: MovementTask) => {
            if (reachedDestination) {
                // Stop first, then act, as walkToObject does: an action that moves the player on
                // (a Barrows door's walk through its doorway) keeps its step.
                if (this.ownForcedMoveHolds(options.ownForcedMove)) return;
                task.stop();
                this.player.getMovementQueue().reset();
                action?.();
                return;
            }

            if (reached(this.player, pos)) {
                // The interaction resolves on the cycle after arrival.
                reachedDestination = true;
                return;
            }
            if (options.approach?.() === true) {
                // In range: the walk stops here, and the action follows as on arrival.
                this.player.getMovementQueue().reset();
                reachedDestination = true;
                return;
            }

            const queue = this.player.getMovementQueue();
            // Out of steps, not stepping this cycle and still not there: live says so and stops
            // (upstream's `stepsTaken === 0` with no waypoints left). A blocked step keeps its
            // checkpoint, and a route cut at the checkpoint cap is not a closest-tile route, so
            // both still re-route below.
            if (options.failWhenUnreachable && queue.points.length === 0 && !queue.didMoveThisCycle() &&
                queue.wasRouteEvaluated() && (queue.usedAlternativeRoute() || !queue.hasRoute())) {
                this.player.sendMessage("I can't reach that!");
                queue.reset();
                task.stop();
                return;
            }

            const cycle = World.getProcessCycle();
            const hasPath = this.player.getMovementQueue().points.length > 0;
            if ((hasPath && cycle - lastRouteCycle < 2) || (!hasPath && cycle === lastRouteCycle)) {
                return;
            }

            this.player.getMovementQueue().reset();
            lastRouteCycle = cycle;
            PathFinder.calculateGroundItemRoute(this.player, pos);
        }, false));
    }

    public walkToReset() {
        if (this.player == null) {
            return;
        }

        TaskManager.cancelTasks(this.player.getIndex());
        this.player.getCombat().setCastSpell(null);
        this.player.getCombat().reset();
        this.player.getSkillManager().stopSkillable();
        this.resetFollow();
    }

    private buildObjectRouteSpec(object: GameObject, blockAccessFlags = 0) {
        const objectX = object.getLocation().getX();
        const objectY = object.getLocation().getY();
        const type = object.getType();
        const id = object.getId();
        const direction = object.getFace();

        if (type === 10 || type === 11 || type === 22) {
            // The MORPH child supplies the displayed actions. Collision builds solid
            // rectangular locs (types 10/11) from the placed map object's definition
            // (RegionManager.addObjectClipping), so the route must use that same base
            // footprint; a smaller child (Ancient Grave 34602 is 4x2, child 33578 is 1x1)
            // would put the reach rectangle inside the blocked footprint. Type 22 clips only
            // its origin tile, so it keeps the resolved child size. The side-access mask is
            // the placed loc's too: Jagex sets it on the multiloc and leaves the children at
            // 0 (the Elven Crystal Chest 37342 has 27, its 36581/36582 none), and live
            // approaches only from the side it leaves open (rsprox 1149: west of the chest).
            const def = ObjectDefinition.forPlayer(id, this.player) ?? ObjectDefinition.forId(id);
            const base = ObjectDefinition.forId(id) ?? def;
            const footprint = type === 22 ? def : base;
            const xLength = footprint.getSizeX();
            const yLength = footprint.getSizeY();
            const blockingMask = base.getBlockingMask() | blockAccessFlags;

            return {
                objectX,
                objectY,
                type,
                id,
                direction,
                routeSize: 0,
                routeXLength: xLength,
                routeYLength: yLength,
                routeDirection: direction,
                routeBlockingMask: blockingMask,
                reachWidth: xLength,
                reachLength: yLength,
                reachAngle: direction,
                reachShape: 10,
                reachBlockAccessFlags: blockingMask,
            };
        }

        return {
            objectX,
            objectY,
            type,
            id,
            direction,
            routeSize: type + 1,
            routeXLength: 0,
            routeYLength: 0,
            routeDirection: direction,
            routeBlockingMask: blockAccessFlags,
            reachWidth: 1,
            reachLength: 1,
            reachAngle: direction,
            reachShape: type,
            reachBlockAccessFlags: blockAccessFlags,
        };
    }

    /**
     * Faces the middle of the loc's rotated footprint, as live does (a fine coord of
     * x * 128 + width * 64): half-tile coords give the same angle from the player's tile.
     * Forced, since live re-sends the angle on each click even when it has not changed.
     */
    private faceObjectCentre(routeSpec: ReturnType<MovementQueue["buildObjectRouteSpec"]>): void {
        const rotated = (routeSpec.reachAngle & 1) === 1;
        const width = Math.max(1, rotated ? routeSpec.reachLength : routeSpec.reachWidth);
        const length = Math.max(1, rotated ? routeSpec.reachWidth : routeSpec.reachLength);
        this.player.forcePositionToFace(new Location(
            routeSpec.objectX + (width - 1) / 2,
            routeSpec.objectY + (length - 1) / 2,
            this.player.getLocation().getZ()
        ));
    }

    /** Within `range` tiles of the loc's rotated footprint, on its plane, with a clear line to it. */
    private withinApproachRange(routeSpec: ReturnType<MovementQueue["buildObjectRouteSpec"]>, range: number): boolean {
        const at = this.player.getLocation();
        const z = at.getZ();
        const rotated = (routeSpec.reachAngle & 1) === 1;
        const width = Math.max(1, rotated ? routeSpec.reachLength : routeSpec.reachWidth);
        const length = Math.max(1, rotated ? routeSpec.reachWidth : routeSpec.reachLength);
        const dx = Math.max(routeSpec.objectX - at.getX(), 0, at.getX() - (routeSpec.objectX + width - 1));
        const dy = Math.max(routeSpec.objectY - at.getY(), 0, at.getY() - (routeSpec.objectY + length - 1));
        if (Math.max(dx, dy) > range) return false;
        return RegionManager.canProjectileAttackBounds(at, new Location(routeSpec.objectX, routeSpec.objectY, z),
            1, 1, width, length, this.player.getPrivateArea?.() ?? null);
    }

    /** The reach check respects shape, rotation and access flags, from the player's own tile. */
    private reachesObject(object: GameObject, routeSpec: ReturnType<MovementQueue["buildObjectRouteSpec"]>): boolean {
        return PathFinder.reachedObject(
            this.player,
            routeSpec.objectX,
            routeSpec.objectY,
            routeSpec.reachWidth,
            routeSpec.reachLength,
            routeSpec.reachAngle,
            routeSpec.reachShape,
            routeSpec.reachBlockAccessFlags
        ) || this.isMountedDecorationReachable(object, routeSpec.reachBlockAccessFlags, routeSpec.reachAngle);
    }

    /**
     * A wall-mounted decoration is operable through the wall it is mounted on only when the
     * resolved access mask declares exactly one front edge, the player is on that edge, and a
     * wall with the matching orientation occupies that same edge tile on the same plane.
     */
    private isMountedDecorationReachable(object: GameObject, blockAccessFlags: number, angle: number): boolean {
        const type = object.getType();
        if (type !== 10 && type !== 11 && type !== 22) return false;
        const location = object.getLocation();
        if (this.player.getLocation().getZ() !== location.getZ()) return false;
        const def = ObjectDefinition.forPlayer(object.getId(), this.player) ?? ObjectDefinition.forId(object.getId());
        if (!def) return false;
        const rotated = angle === 0 ? (blockAccessFlags & 0xf)
            : (((blockAccessFlags << angle) & 0xf) | (blockAccessFlags >> (4 - angle))) & 0xf;
        // Exactly one allowed front: 1 north, 2 east, 4 south, 8 west.
        const allowed = (~rotated) & 0xf;
        if (allowed !== 0x1 && allowed !== 0x2 && allowed !== 0x4 && allowed !== 0x8) return false;
        const player = this.player.getLocation();
        const x = location.getX(), y = location.getY(), z = location.getZ();
        const swapped = (angle & 1) === 1;
        const width = swapped ? def.getSizeY() : def.getSizeX();
        const height = swapped ? def.getSizeX() : def.getSizeY();
        const source = { x: player.getX(), y: player.getY() };
        let sourceWall = 0, destWall = 0, destX = 0, destY = 0;
        if (source.x === x - 1 && source.y >= y && source.y < y + height && allowed === 0x8) {
            sourceWall = 0x8; destWall = 0x80; destX = x; destY = source.y; // west
        } else if (source.x === x + width && source.y >= y && source.y < y + height && allowed === 0x2) {
            sourceWall = 0x80; destWall = 0x8; destX = x + width - 1; destY = source.y; // east
        } else if (source.y === y - 1 && source.x >= x && source.x < x + width && allowed === 0x1) {
            sourceWall = 0x20; destWall = 0x2; destX = source.x; destY = y; // north
        } else if (source.y === y + height && source.x >= x && source.x < x + width && allowed === 0x4) {
            sourceWall = 0x2; destWall = 0x20; destX = source.x; destY = y + height - 1; // south
        } else {
            return false;
        }
        const edge = MapObjects.mapObjects.get(MapObjects.getHash(destX, destY, z)) ?? [];
        const wallFaces = allowed === 0x8 || allowed === 0x2 ? [0, 2] : [1, 3];
        if (!edge.some((entry) => entry !== object && entry.getType() >= 0 && entry.getType() <= 3
            && wallFaces.includes(entry.getFace()))) return false;
        const area = this.player.getPrivateArea();
        return (RegionManager.getClipping(source.x, source.y, z, area) & sourceWall) !== 0
            && (RegionManager.getClipping(destX, destY, z, area) & destWall) !== 0;
    }

    public walkToEntity(
        entity: Mobile,
        runnable?: () => void,
        range = 1,
        ignoreProjectileClip = false,
        allowOverlappingTiles = false,
        // How close the route aims. An approach-distance op (a spell, Check on a grave) routes toward
        // the target itself and stops once `range` and sight allow it: the edge of `range` can lie
        // behind a wall. Without a sight check any tile within `range` will do.
        routeRange = ignoreProjectileClip ? range : 1,
        // A one-tile reach with the corners in it (PluginNpcRouteEvent.reachDiagonal). The route
        // still aims at a side tile; only what counts as arrived changes.
        reachDiagonal = false,
        // The sight check of a longer range, for a caller whose own differs: the walk stops where the op will work.
        sees = () => RegionManager.canProjectileAttack(this.player, this.player.getLocation(), entity.getLocation(), entity)
    ) {
        let mobility = this.getMobility();
        // Frozen players still interact with what they reach from their tile (see below),
        // unless another lock (a stun) holds them too.
        const frozen = mobility === Mobility.FROZEN_SPELL;
        const blocking = frozen ? this.getMobilityIgnoringFreeze() : mobility;
        if (!blocking.canMove()) {
            blocking.sendMessage(this.player);
            this.reset();
            return;
        }

        if (!this.checkDestination(entity.getLocation())) {
            this.reset();
            return;
        }

        // A main-world NPC seen from a boat deck lives in the world's coordinate space while
        // the player stands in the deck scene. Resolve that interaction from the boat's root
        // tile instead of trying to path the deck scene across the map and timing out.
        if (this.isProjectedMainWorldNpc(entity)) {
            this.walkToProjectedNpc(entity, range, runnable);
            return;
        }

        if (!this.isInteractionTargetValid(entity)) {
            this.reset();
            return;
        }

        this.reset();

        this.walkToReset();

        // An NPC that changes type on the way (a sheep sheared by someone else) is no longer
        // what was clicked: live drops the interaction and stops the walk on that tick, with no
        // message (upstream's validateTarget compares the type it clicked).
        const clickedType = MovementQueue.npcType(entity);
        const targetValid = () => this.isInteractionTargetValid(entity) && MovementQueue.npcType(entity) === clickedType;

        // With a longer range, standing beside the entity still counts: sight is measured to its own
        // tile, the corner of a large NPC, which the tile beside its far end may not see.
        const reached = () => (allowOverlappingTiles && this.overlapsEntity(entity)) || (
            range <= 1
                ? (reachDiagonal
                    ? PathFinder.reachedEntityWithinTile(this.player, entity)
                    : PathFinder.reachedEntity(this.player, entity))
                : targetValid() && (PathFinder.reachedEntity(this.player, entity) ||
                  (this.player.getLocation().isWithinDistance(entity.getLocation(), range) &&
                  (ignoreProjectileClip || sees())))
        );
        if (reached()) {
            this.player.setMobileInteraction(entity);
            runnable?.();
            return;
        }
        if (frozen) {
            // An NPC across a counter that this tile is already the nearest one to needs no step,
            // so a freeze, which only stops movement (Wiki: Freeze), doesn't stop it either.
            if (PathFinder.isOnEntityRouteEnd(this.player, entity, routeRange) && this.canInteractWithUnreachableNpc(entity)) {
                this.player.setMobileInteraction(entity);
                runnable?.();
                return;
            }
            this.player.faceMobileBriefly(entity);
            this.player.sendMessage("I can't reach that!");
            return;
        }

        PathFinder.calculateEntityRoute(this.player, entity, routeRange);
        if (this.canInteractWithUnreachableNpc(entity)) {
            this.reset();
            this.player.setMobileInteraction(entity);
            runnable?.();
            return;
        }

        // OSRS order (LostCity Player.processInteraction): before stepping, try the
        // op, then re-path to where the target stands now if on the last waypoint;
        // step; try the op again. Re-pathing after the step instead leaves the
        // player a tick behind a walking NPC, trailing it before the op fires.
        const task = new MovementTask(this.player.getIndex(), (task: MovementTask) => {
            if (!targetValid()) {
                this.reset();
                task.stop();
                return;
            }
            this.player.setMobileInteraction(entity);

            if (reached()) {
                this.reset();
                runnable?.();
                task.stop();
                return;
            }

            if (this.canInteractWithUnreachableNpc(entity)) {
                this.reset();
                task.stop();
                runnable?.();
                return;
            }
            if (this.points.length || this.isMovings()) {
                return;
            }
            this.reset();
            task.stop();
            this.player.sendMessage("I can't reach that!");
        });
        this.entityPursuit = () => {
            if (!task.isRunning()) {
                this.entityPursuit = null;
                return;
            }
            if (!targetValid()) {
                // Stop where we stand; the post-step check ends the interaction.
                this.reset();
                return;
            }
            if (reached()) {
                this.entityPursuit = null;
                this.reset();
                this.player.setMobileInteraction(entity);
                runnable?.();
                task.stop();
                return;
            }
            // A step the clipping map rejected invalidates the corridor wherever we stand.
            if (this.points.length <= 1 || this.wasRouteInvalidated()) {
                PathFinder.calculateEntityRoute(this.player, entity, routeRange);
            }
        };
        TaskManager.submit(task);
    }

    /**
     * A main-world NPC from a boat's deck: done at once when in reach of the boat's root tile;
     * otherwise the player walks along the deck towards it (BoatManager.deckTileToward) and acts
     * as soon as they're in reach. "I can't reach that!" once the deck takes them no nearer.
     */
    private walkToProjectedNpc(entity: Mobile, range: number, runnable?: () => void): void {
        if (this.reachedProjectedNpc(entity, range)) {
            this.player.setMobileInteraction(entity);
            runnable?.();
            return;
        }
        const tile = getBoatManager().deckTileToward(this.player, entity);
        this.reset();
        if (!tile) {
            this.player.sendMessage("I can't reach that!");
            return;
        }
        this.walkToReset();
        PathFinder.calculateWalkRoute(this.player, tile.getX(), tile.getY());
        const task = new MovementTask(this.player.getIndex(), (task: MovementTask) => {
            if (!entity.isRegistered() || !this.isProjectedMainWorldNpc(entity)) {
                this.reset();
                task.stop();
                return;
            }
            this.player.setMobileInteraction(entity);
            if (this.reachedProjectedNpc(entity, range)) {
                this.reset();
                task.stop();
                runnable?.();
                return;
            }
            if (this.points.length || this.isMovings()) return;
            this.reset();
            task.stop();
            this.player.sendMessage("I can't reach that!");
        });
        TaskManager.submit(task);
    }

    /** Pre-step half of an NPC walk-to; called from the player's turn before movement. */
    public processEntityPursuit(): void {
        this.entityPursuit?.();
    }

    /**
     * Re-checks an interaction target mid-walk. A target can despawn, change plane,
     * leave the private area, or change type (an npc or loc transform) while the
     * player is still walking to it; resolving against the stale capture would fire
     * the interaction on something that is no longer there.
     */
    /**
     * Re-checks a loc mid-walk. A loc can be removed or transformed into a different
     * type while the player walks to it (a door opening, a stump replacing a tree),
     * and the captured reference would otherwise still resolve the original action.
     */
    private isInteractionObjectValid(object: GameObject, id: number, type: number, stoodAtClick = false): boolean {
        if (!object) return false;
        const location = object.getLocation();
        if (!location || location.getZ() !== this.player.getLocation().getZ()) return false;
        // A map loc (no private area of its own) is shared by the private areas laid over the
        // map, as the click lookup (MapObjects.getPrivateArea) treats it: the Inferno's exit.
        const area = object.getPrivateArea?.() ?? null;
        if (area !== null && area !== this.player.getPrivateArea()) return false;
        if (object.getId() !== id || object.getType() !== type) return false;
        // Removed or replaced on the way (a tree felled into a stump): live drops the
        // interaction and stops the walk on that tick (upstream's validateTarget). The same
        // check the arrival makes, run every tick for a loc that stood when it was clicked.
        return !stoodAtClick || MapObjects.stillStands(this.player, id, location, object, true);
    }

    /**
     * A target that can no longer be interacted with. An NPC counts only while it is dying: some
     * are held at 0 hitpoints on purpose until the player finishes them with an item (a gargoyle's
     * rock hammer, a rockslug's bag of salt, Dusk and Dawn), so 0 hitpoints alone must not refuse
     * the click. Combat still refuses to attack a 0-hitpoint target on its own checks.
     */
    private static isDeadTarget(entity: Mobile): boolean {
        if (entity.isNpc?.()) return (entity as NPC).isDyingFunction?.() === true;
        return entity.getHitpoints() <= 0;
    }

    /** The type an NPC shows now (its transform, else its own id); -1 for players. */
    private static npcType(entity: Mobile): number {
        if (!entity?.isNpc?.()) return -1;
        const transform = entity.getNpcTransformationId?.() ?? -1;
        return transform !== -1 ? transform : (entity as NPC).getId?.() ?? -1;
    }

    private isInteractionTargetValid(entity: Mobile): boolean {
        if (!entity || !entity.isRegistered() || MovementQueue.isDeadTarget(entity) ||
            entity.getPrivateArea() !== this.player.getPrivateArea() ||
            entity.getLocation().getZ() !== this.player.getLocation().getZ()) return false;
        const owner = entity.isNpc?.() ? (entity as NPC).getOwner?.() : null;
        return !owner || owner === this.player;
    }

    private overlapsEntity(entity: Mobile): boolean {
        const player = this.player.getLocation();
        const target = entity.getLocation();
        const playerSize = Math.max(1, this.player.getSize());
        const targetSize = Math.max(1, entity.getSize());
        return player.getX() < target.getX() + targetSize && player.getX() + playerSize > target.getX() &&
            player.getY() < target.getY() + targetSize && player.getY() + playerSize > target.getY();
    }

    /** An NPC in the main world that a player aboard a boat can see and talk to from its root. */
    private isProjectedMainWorldNpc(entity: Mobile): boolean {
        const boatManager = getBoatManager();
        if (!entity?.isNpc?.() || !boatManager.getBoatAboard(this.player)) return false;
        // Same-deck and other-boat NPCs keep local deck routing; only main-world actors project.
        if (boatManager.getBoatAboard(entity)) return false;
        if (entity.getPrivateArea()) return false;
        const owner = (entity as NPC).getOwner?.();
        return !owner || owner === this.player;
    }

    private reachedProjectedNpc(entity: Mobile, range: number): boolean {
        const root = getBoatManager().rootLocation(this.player);
        const target = entity.getLocation();
        const reach = Math.max(1, range) + Math.max(0, entity.getSize() - 1);
        if (!root.isWithinDistance(target, reach)) return false;
        // Main-world clipping, not the deck's private area: the boat is only a viewpoint here.
        return RegionManager.canProjectileMove(
            root.getX(),
            root.getY(),
            target.getX(),
            target.getY(),
            root.getZ(),
            Math.max(1, this.player.getSize()),
            Math.max(1, this.player.getSize()),
            null
        );
    }

    public walkToObject(object: GameObject, action: Action, clickType = 0, itemId?: number) {
        const location = this.player.getLocation();
        const routeEvent: PluginObjectRouteEvent = {
            player: this.player,
            object,
            objectId: object.getId(),
            definition: ObjectDefinition.forPlayer(object.getId(), this.player) ?? undefined,
            clickType,
            sourceLocation: { x: location.getX(), y: location.getY(), z: location.getZ() },
            destination: null,
            action,
            ...(itemId === undefined ? {} : { itemId }),
        };
        const mobilityBeforeRoute = this.getMobility();
        const couldMoveBeforeRoute = (mobilityBeforeRoute === Mobility.FROZEN_SPELL
            ? this.getMobilityIgnoringFreeze() : mobilityBeforeRoute).canMove();
        // All object users share route overrides and reach restrictions, including items and bots.
        PluginManager.emitObjectRoute(routeEvent);
        // Only a move this click's own hook started holds it; a later one cancels it as any other input.
        const standUp = couldMoveBeforeRoute ? this.ownForcedMove() : null;
        const approachRange = Math.max(0, routeEvent.approachRange ?? 0);
        if (routeEvent.destination) {
            const { x, y, z } = routeEvent.destination;
            // With an approach range too, the op also runs once the loc is within it and in sight,
            // checked at the click and after each step, short of the destination (the Ghosts Ahoy
            // rocks: rsprox captures 20261112T092603-5ab63b4 ticks 937-1005).
            const spec = approachRange > 0 ? this.buildObjectRouteSpec(object, routeEvent.blockAccessFlags) : null;
            const approach = spec ? () => this.withinApproachRange(spec, approachRange) : undefined;
            this.walkToTile(new Location(x, y, z), () => action.execute(), PathFinder.reachedTile, {
                approach, ownForcedMove: standUp, failWhenUnreachable: true,
            });
            return;
        }

        const routeSpec = this.buildObjectRouteSpec(object, routeEvent.blockAccessFlags);
        const operateBeforeMovement = routeEvent.operateBeforeMovement === true && approachRange === 0;
        const operateBeforeMovementApproachDelay = operateBeforeMovement
            ? Math.max(0, Math.floor(routeEvent.operateBeforeMovementApproachDelay ?? 0)) : 0;
        const deferInitialFace = operateBeforeMovementApproachDelay > 0 &&
            routeEvent.deferInitialFaceUntilApproachDelay === true;
        // Live answers a click made from a distance on the tick the player comes into the loc's
        // reach (a Scabaras matching plate turns as they step beside it); an operation that does
        // not ask for it still waits for the following cycle.
        const operateOnArrival = routeEvent.operateOnArrival === true && !operateBeforeMovement;
        // A frozen player still operates what they reach from where they stand (a ladder, a
        // cave entrance: Wiki, Freeze); anything further is "I can't reach that!" as live.
        // Another lock (a stun) still stops a frozen player.
        let mobility = this.getMobility();
        const frozen = mobility === Mobility.FROZEN_SPELL;
        const blocking = frozen ? this.getMobilityIgnoringFreeze() : mobility;
        if (!blocking.canMove() || (frozen && !this.reachesObject(object, routeSpec))) {
            // A seated click stands the player up in the route hook, which places them and
            // starts the get-up exactmove. Keep this click; the walk starts once that ends.
            const queuedAfterStandUp = standUp !== null
                && !(frozen && !this.reachesObject(object, routeSpec));
            if (!queuedAfterStandUp) {
                if (blocking.canMove()) {
                    // The click replaces what the player was doing (a fight), as any loc click does,
                    // and live still turns them to the loc's centre on every one (rsprox 2238: a
                    // frozen player's clicks on a 4x2 portal each send FaceAngle 1989).
                    this.walkToReset();
                    this.faceObjectCentre(routeSpec);
                    this.player.sendMessage("I can't reach that!");
                } else {
                    blocking.sendMessage(this.player);
                }
                this.reset();
                return;
            }
        }

        if (!this.checkDestination(object.getLocation())) {
            this.reset();
            return;
        }

        this.reset();

        this.walkToReset();

        const objectX = routeSpec.objectX;
        const objectY = routeSpec.objectY;
        const type = routeSpec.type;
        const id = routeSpec.id;
        const direction = routeSpec.direction;

        // An approach op clicked from within its range, with a clear line, runs where the player
        // stands on the click's own turn, with no step first (rsprox local 1003245: Ranging Guild
        // Fire-at from 7-9 tiles, ticks 157-197; the destination branch above checks at the click too).
        if (approachRange > 0 && this.withinApproachRange(routeSpec, approachRange)) {
            this.pathX = this.player.getLocation().getX();
            this.pathY = this.player.getLocation().getY();
            this.player.setPositionToFace(new Location(objectX, objectY, this.player.getLocation().getZ()));
            action.execute();
            return;
        }

        const queueObjectRoute = () => PathFinder.calculateObjectRoute(
            this.player,
            routeSpec.routeSize,
            objectX,
            objectY,
            routeSpec.routeXLength,
            routeSpec.routeYLength,
            routeSpec.routeDirection,
            routeSpec.routeBlockingMask
        );

        if (!frozen) {
            queueObjectRoute();
        }
        // A few captured doors resolve an approached click an extra pre-movement pass after arrival.
        // An in-reach click has no approach and remains on its input pass.
        let approachDelayRemaining = this.reachesObject(object, routeSpec) ? 0 : operateBeforeMovementApproachDelay;

        const finalDestinationX = this.player.getMovementQueue().pathX;
        const finalDestinationY = this.player.getMovementQueue().pathY;
        MovementQueue.log(
            `[walkToObject] ${this.ownerLabel()} obj=${id}@${objectX},${objectY},${this.player.getLocation().getZ()} type=${type} face=${direction} route=${this.player.getMovementQueue().hasRoute()} path=${finalDestinationX},${finalDestinationY} queuedSteps=${this.points.length}`
        );

        //System.err.println("RequestedX=" + objectX + " requestedY=" + objectY + " givenX=" + finalDestinationX + " givenY=" + finalDestinationY);

        if (deferInitialFace) this.player.setPositionToFace(null);
        else this.player.setPositionToFace(new Location(objectX, objectY));
        const interactionArea = this.player.getPrivateArea();
        const interactionTeleportSerial = this.player.getTeleportSerial();
        const stoodAtClick = this.character.isPlayer() && MapObjects.stillStands(this.player, id, object.getLocation(), object, true);
        let repathAttempts = 0;
        const operateReachedObject = (task: MovementTask) => {
            // Consume the old operation first. Its action may replace this pursuit or queue new movement.
            this.entityPursuit = null;
            task.stop();
            TaskManager.cancelTasks(this.player.getIndex());
            if (objectX === this.player.getLocation().getX() && objectY === this.player.getLocation().getY()) {
                this.player.setDirection([Direction.WEST, Direction.NORTH, Direction.EAST, Direction.SOUTH][direction]);
            }
            this.pathX = this.player.getLocation().getX();
            this.pathY = this.player.getLocation().getY();
            this.player.setPositionToFace(objectX === this.player.getLocation().getX() && objectY === this.player.getLocation().getY()
                ? null : new Location(objectX, objectY, this.player.getLocation().getZ()));
            action.execute();
        };
        const task = new MovementTask(this.player.getIndex(), (task) => {
            if (this.player.getPrivateArea() !== interactionArea || !this.isInteractionObjectValid(object, id, type, stoodAtClick)) {
                this.reset();
                task.stop();
                return;
            }
            // Get-up placement and exactmove finish on the next tick; operate after that.
            if (this.ownForcedMoveHolds(standUp)) return;
            // An approach op runs on the step that brings the player within range (rsprox
            // 223/01318: a signpost read opens on the walk's tick at five tiles, and they stop).
            if (approachRange > 0 && this.withinApproachRange(routeSpec, approachRange)) {
                this.reset();
                this.pathX = this.player.getLocation().getX();
                this.pathY = this.player.getLocation().getY();
                task.stop();
                TaskManager.cancelTasks(this.player.getIndex());
                action.execute();
                return;
            }
            // The reach check already respects shape, rotation and access flags.
            // Accept either reachable side, even if the original route ended elsewhere.
            if (this.points.length === 0 && this.reachesObject(object, routeSpec)) {
                // Arrival is not a failed route: operate on the following cycle.
                // No extra arriveDelay here: in OSRS that delay only applies to actions that
                // move you. Banks, tables, shops and NPCs fire the tick after you arrive, which
                // this already does. A global delay would make every one of those a tick slower
                // than OSRS and break tick-based skilling. Ops that move the player get it from
                // the shared climb (Ladders.plugin.js ladders:climbUp/climbDown) or ObstacleRunner.
                // An operation that set `operateOnArrival` is instead answered on this tick, the
                // step into reach (a Scabaras matching plate, as live).
                if (!operateOnArrival && (operateBeforeMovement || this.didMoveThisCycle())) return;
                operateReachedObject(task);
                return;
            }
            if (this.points.length || this.player.getMovementQueue().isMovings()) {
                return;
            }

            // A closest-tile route that ran out is final: route it again and the same tile comes
            // back. Only a path that was lost (reset, cut short) or invalidated by new collision
            // (a shut door) is worth another search; live answers the rest on this tick.
            const routeLost = this.wasRouteInvalidated() || !this.wasRouteEvaluated() ||
                (this.hasRoute() && !this.usedAlternativeRoute());
            if (routeLost && repathAttempts < 2) {
                repathAttempts++;
                queueObjectRoute();
                if (this.points.length || this.player.getMovementQueue().hasRoute()) {
                    MovementQueue.log(
                        `[walkToObject] ${this.ownerLabel()} repath=${repathAttempts} obj=${id}@${objectX},${objectY} current=${this.player.getLocation().getX()},${this.player.getLocation().getY()}`
                    );
                    return;
                }
            }

            MovementQueue.log(
                `[walkToObject] ${this.ownerLabel()} failed route=${this.player.getMovementQueue().hasRoute()} current=${this.player.getLocation().getX()},${this.player.getLocation().getY()} expected=${finalDestinationX},${finalDestinationY}`
            );
            // Bots record unreachable objects themselves (once per object), so
            // only warn for real players instead of once per bot click.
            if (!this.player.isPlayerBot()) {
                console.warn("[object-route] unreachable", {
                    objectId: id,
                    shape: type,
                    rotation: direction,
                    target: [objectX, objectY],
                    player: [this.player.getLocation().getX(), this.player.getLocation().getY(), this.player.getLocation().getZ()],
                    routeEnd: [this.pathX, this.pathY],
                    accessMask: routeSpec.reachBlockAccessFlags,
                    routeInvalidated: this.wasRouteInvalidated(),
                    blockedByEntity: this.wasBlockedByDynamicOccupancy(),
                });
            }
            this.player.sendMessage("I can't reach that!");
            task.stop();
            TaskManager.cancelTasks(this.player.getIndex());
        }, false);
        // Checked again before this cycle's step, as upstream validates its target before moving:
        // a loc felled mid-walk stops the player where they stand, not a step further on.
        this.entityPursuit = () => {
            if (!task.isRunning()) {
                this.entityPursuit = null;
                return;
            }
            const invalidTarget = this.player.getPrivateArea() !== interactionArea ||
                !this.isInteractionObjectValid(object, id, type, stoodAtClick);
            if (operateBeforeMovement && (invalidTarget || !this.player.isRegistered()
                || this.player.getTeleportSerial() !== interactionTeleportSerial)) {
                // A later placement/modal/death must cancel this input, not revive it after that state clears.
                this.entityPursuit = null;
                task.stop();
                this.reset();
                return;
            }
            if (operateBeforeMovement && this.player.busy()) {
                // The click that stood the player up is still this interaction; wait out the exactmove.
                if (this.ownForcedMoveHolds(standUp)) return;
                this.entityPursuit = null;
                task.stop();
                this.reset();
                return;
            }
            if (invalidTarget) {
                this.reset(); // the task's own check ends the interaction after this cycle
                return;
            }
            if (operateBeforeMovement && approachDelayRemaining > 0 && this.reachesObject(object, routeSpec)) {
                approachDelayRemaining--;
                this.player.forcePositionToFace(new Location(objectX, objectY, this.player.getLocation().getZ()));
                return;
            }
            if (operateBeforeMovement && this.points.length === 0 && this.reachesObject(object, routeSpec)) {
                operateReachedObject(task);
            }
        };
        TaskManager.submit(task);
    }

    private isAtPointOfFocus(destX: number, destY: number): boolean {
        return this.character.getLocation().getX() === destX && this.character.getLocation().getY() === destY;
    }

    public isAtDestination(): boolean {
        return this.points.length === 0;
    }

    public isWithinEntityInteractionDistance(entityLocation: Location): boolean {
        return this.points.length <= MovementQueue.NPC_INTERACT_RADIUS &&
            this.player.getLocation().getDistance(entityLocation) <= MovementQueue.NPC_INTERACT_RADIUS;
    }

    private canInteractWithUnreachableNpc(entity: Mobile): boolean {
        // Prefer adjacent reach. Counters (or water, for fishing spots) may leave an NPC
        // visible but no adjacent tile reachable: interact once the nearest-tile route
        // has been walked, on the arrival tick like a normal reach.
        return entity.isNpc() && this.points.length === 0 &&
            this.isWithinEntityInteractionDistance(entity.getLocation()) &&
            RegionManager.canProjectileAttack(this.player, this.player.getLocation(), entity.getLocation(), entity);
    }

    canMove(): boolean {
        return this == Mobility.MOBILE;
    }

    /**
     * Sends the appropriate message to the player about their (lack of) mobility.
     *
     * @param player The player to send the message to.
     */
    sendMessage(player: Player) {
        if (player == null) {
            return;
        }

        let message: string;

        switch (this) {
            // FROZEN_SPELL: live sends nothing when a frozen player clicks to walk.
            // DUEL_MOVEMENT_DISABLED: nor in a No Movement duel (20 clicks in rsprox 1591, 1592 and 1604).
            case Mobility.STUNNED:
                // Live sends the stun refusal as a filterable spam line.
                player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You're stunned!");
                return;
            case Mobility.BUSY:
                message = "You cannot do that right now.";
                break;
            default:
                // No message associated with this Mobility
                return;
        }

        player.sendMessage(message);
    }
}

class Mobility {
    public static readonly INVALID = new Mobility();
    public static readonly BUSY = new Mobility();
    public static readonly FROZEN_SPELL = new Mobility();
    public static readonly STUNNED = new Mobility();
    public static readonly DUEL_MOVEMENT_DISABLED = new Mobility();
    /**
     * An attack animation is still playing (Wiki: Animation stall). No message: OSRS shows none
     * when a click lands during the animation, because the click is queued rather than refused.
     */
    public static readonly ANIMATION_STALL = new Mobility();
    public static readonly MOBILE = new Mobility();

    /**
     * Determines whether the player is able to move.
     *
     * @return {boolean} canMove
     */

    constructor() { }
    public canMove(): boolean {
        return this === Mobility.MOBILE;
    }

    /**
     * Sends the appropriate message to the player about their (lack of) mobility.
     *
     * @param player The player to send the message to.
     */
    public sendMessage(player: Player): void {
        if (!player) {
            return;
        }

        let message: string;

        switch (this) {
            // FROZEN_SPELL: live sends nothing when a frozen player clicks to walk.
            // DUEL_MOVEMENT_DISABLED: nor in a No Movement duel (20 clicks in rsprox 1591, 1592 and 1604).
            case Mobility.STUNNED:
                // Live sends the stun refusal as a filterable spam line.
                player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You're stunned!");
                return;
            case Mobility.BUSY:
                message = "You cannot do that right now.";
                break;
            default:
                // No message associated with this Mobility
                return;
        }

        player.sendMessage(message);
    }
}


class Point {
    position: Location;
    direction: Direction;

    constructor(position: Location, direction: Direction) {
        this.position = position;
        this.direction = direction;
    }

    toString() {
        return `Point [direction=${this.direction}, position=${this.position}]`;
    }
}


class MovementTask extends Task {
    /**
     * @param immediate run the first reach check at submit time, before this cycle's
     *   movement. True for entity targets, which upstream lets you operate before
     *   moving; false for scenery and ground items, whose op is gated on having
     *   taken no step, so they must never resolve on the click cycle itself.
     */
    constructor(n1: number, private readonly execFunc: (task: MovementTask) => void, immediate = true) {
        super(0, n1, immediate);
        // Ticked from the owner's turn after movement, not from the global task pass.
        this.type = TaskType.WALK_TO;
    }
    execute(): void {
        this.execFunc(this);
    }

}
