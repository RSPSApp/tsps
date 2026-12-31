import { BoatManager } from "../sailing/BoatManager";
import { ChatType } from "../../../net/protocol/ClientProtocol";
import { CombatPosition } from "./CombatPosition";
import { PluginManager } from "../../../plugins/PluginManager";
import { HitDamageCache } from "../../content/combat/hit/HitDamageCache";
import { HitQueue } from "../../content/combat/hit/HitQueue";
import type { PendingHit } from "../../content/combat/hit/PendingHit";
import type { Mobile } from "../../entity/impl/Mobile";
import type { Player } from "../../entity/impl/player/Player";
import type { NPC } from "../../entity/impl/npc/NPC";
import { CoordinateState } from "../../entity/impl/npc/NPCMovementCoordinator";
import { SecondsTimer } from "../../model/SecondsTimer";
import { PoisonClock } from "./PoisonClock";
import { NpcCombatSounds } from "../../definition/NpcCombatSounds";
import { TickStopwatch } from "../../../util/TickStopwatch";
import { ServerPerf } from "../../../util/ServerPerf";
import { World } from "../../World";
import { Wilderness } from "../wilderness/Wilderness";
import { hasGlobalWorldTag } from "../../definition/WorldDefinition";
import { CombatConstants } from "./CombatConstants";
import { GameConstants } from "../../GameConstants";
import { CombatFactory, CanAttackResponse } from "./CombatFactory";
import { CombatRange } from "./CombatRange";
import { CrossFloor } from "../../CrossFloor";
import { CombatSpecial } from "./CombatSpecial";
import { SpecialAttackTargetingResolver } from "./SpecialAttackTargeting";
import { AccuracyFormulasDpsCalc } from "./formula/AccuracyFormulasDpsCalc";
import { CombatType } from "./CombatType";
import type { CombatSpell } from "./magic/CombatSpell";
import type { CombatMethod } from "./method/CombatMethod";
import { Ammunition, RangedData, RangedWeapon } from "./ranged/RangedData";
import { Animation } from "../../model/Animation";
import type { AnimationStallKind } from "../../model/Animation";
import type { PluginAnimationStallEvent } from "../../../plugins/PluginTypes";
import { getSequenceStall } from "../../cache/NpcAnimationScanner";
import { PathFinder } from "../../model/movement/path/PathFinder";
import type { MovementQueue } from "../../model/movement/MovementQueue";
import type { Location } from "../../model/Location";
import { Misc } from "../../../util/Misc";
import { TaskManager } from "../../task/TaskManager";
import { TimerKey } from "../../../util/timers/TimerKey";

type CombatCycleState = {
    cycle: number;
    generation: number;
    target: Mobile;
    method: CombatMethod;
    targetX: number;
    targetY: number;
    targetZ: number;
    routeRequested: boolean;
    attackBlocked: boolean;
    mobilityBlocked: boolean;
    skipPost: boolean;
    /** An NPC whose attack is ready and whose method swings from where it stands (canAttackInPlace): no step, it attacks. */
    inPlaceAttack: boolean;
    /** ...and its method keeps the NPC moving while it does (canMoveWhileAttackingInPlace). */
    inPlaceMoves: boolean;
};

const COMBAT_TARGET_PLAYER_VARP = 1075;

/** No attack animation may hold a player longer than this; guards a bad seq decode. */
const MAX_ANIMATION_STALL_TICKS = 5;
const MAX_CONTENT_ANIMATION_STALL_TICKS = 100;

// Past this many recorded fights, those of characters gone from the world are dropped.
const RECORDED_IN_PRUNE_AT = 64;

/** Owns one character's target, attack deadline, approach route, and delayed hits. */
export class Combat {
    private readonly hitQueue = new HitQueue(this.character);
    private damageMap: Map<Player, HitDamageCache> | null = null;
    /** The player whose damage `addDamage` recorded last. */
    private lastDamager: Player | null = null;
    /** When `addDamage` last recorded any. */
    private readonly lastRecorded = new TickStopwatch();
    /** On a monster, the players who attacked it and when, the last to attack at the end (noteAttackMadeBy). */
    private attackedBy: Map<Player, TickStopwatch> | null = null;
    /** Set by keepDamageCredit: the records age no further than the last damage. */
    private creditKept = false;
    /** The other fights that recorded this player (its damage, or it as their last target), so that leaving
     * the world takes it out of them instead of it being kept in memory by every NPC it fought. */
    private recordedIn: Set<Combat> | null = null;
    /** The players whose `recordedIn` holds this fight (the mirror of `recordedIn`), so that leaving the world
     * also takes this character out of theirs: a player it fought doesn't keep it in memory either. */
    private records: Set<Combat> | null = null;
    /** Set when this character leaves the world (forgetFights); damage it still deals is no longer recorded. */
    private leftWorld = false;
    /** Which of this character's fights this is: endFight starts the next. */
    private fight = 0;
    private readonly lastAttack = new TickStopwatch();
    /** Damage can delay healing without renewing another fighter\'s single-way tag. */
    private readonly lastDamage = new TickStopwatch();
    // Most NPCs never use these; each SecondsTimer also holds a Stopwatch, so allocate on first use.
    private poisonImmunityTimer: SecondsTimer | null = null;
    private poisonClock: PoisonClock | null = null;
    private fireImmunityTimer: SecondsTimer | null = null;
    private teleblockTimer: SecondsTimer | null = null;
    private prayerBlockTimer: SecondsTimer | null = null;
    private nextAttackCycle = 0;
    private target: Mobile | null = null;
    private autoRetaliating = false;
    private attacker: Mobile | null = null;
    private dyingOpponent: Mobile | null = null;
    /**
     * The player this one last attacked where the PJ timer holds both, or a monster since (endHoldFor), and the cycle; -1
     * when not held (holdWith).
     */
    private heldWith: Mobile | null = null;
    private heldCycle = -1;
    /** Cycle a monster's PJ hold on this character last ran out by itself, -1 when never. */
    private monsterHoldExpiredCycle = -1;
    /** Cycle of the last hit an attacker landed on this character, -1 when combat was cleared. */
    private lastAttackedCycle = -1;
    /** Cycle of the last hit a player landed on this character (any damage, splashes included), -1 when never. */
    private lastAttackedByPlayerCycle = -1;
    /** On a player, whose hit that was: they go on while the PJ timer holds others off (holdsOffPvp). Null once the fight is over. */
    private lastPlayerToHit: Player | null = null;
    private lastPlayerToHitCycle = -1;
    private specialAttackQueued = false;
    // A second bar click in the same turn can cancel a target acquired by the first.
    private homingPending = false;
    private method: CombatMethod | null = null;
    private castSpell: CombatSpell | null = null;
    /** Whom the player clicked `castSpell` on; null for a spell that came another way (an autocast). */
    private castTarget: Mobile | null = null;
    private autoCastSpell: CombatSpell | null = null;
    private autoCastDefensive = false;
    private previousCast: CombatSpell | null = null;
    private generation = 0;
    private deniedNoticeGeneration = -1;
    private foughtNpcNoticeGeneration = -1;
    private foughtNpcNoticeCycle = -1;
    private static combatDebugCache?: boolean;
    /** COMBAT_DEBUG=1. Read lazily so argv/env parsing order cannot defeat it. */
    private static get DEBUG(): boolean {
        return (Combat.combatDebugCache ??= process.env.COMBAT_DEBUG === "1");
    }

    public static debugLog(line: string): void {
        if (!Combat.DEBUG) return;
        Combat.writeTrace(line);
    }

    private static traceFile?: any;
    private static writeTrace(line: string): void {
        console.info(line);
        try {
            const fs = require("fs");
            const path = require("path");
            if (!Combat.traceFile) {
                const dir = path.join(process.cwd(), "logs");
                fs.mkdirSync(dir, { recursive: true });
                Combat.traceFile = path.join(dir, "combat-debug.log");
            }
            fs.appendFileSync(Combat.traceFile, line + "\n");
        } catch {
            // console output is enough if the file cannot be written
        }
    }

    private trace(reason: string, target: Mobile): void {
        if (!Combat.DEBUG || !this.character.isPlayer()) return;
        // Bots generate thousands of PvP lines a second and drown out the real player.
        if (this.character.getAsPlayer().isPlayerBot?.() === true) return;
        const me = this.character.getLocation();
        const it = target?.getLocation?.();
        const attacker = this.attacker;
        Combat.writeTrace(
            `[combat] ${this.character.getAsPlayer().getUsername?.()} cycle=${World.getProcessCycle()} ${reason}` +
            ` me=${me?.getX()},${me?.getY()} target=${it?.getX()},${it?.getY()}` +
            ` targetHp=${target?.getHitpoints?.()}` +
            ` myAttacker=${attacker ? (attacker.isNpc?.() ? "npc:" + attacker.getAsNpc?.().getId?.() : "player") : "none"}` +
            ` attackerHp=${attacker?.getHitpoints?.() ?? "-"}` +
            ` attackerReg=${attacker?.isRegistered?.() ?? "-"}` +
            ` pendingIn=${this.hitQueue.hasPendingWork()}` +
            ` queue=${this.character.getMovementQueue().size()}`
        );
    }
    /** Target tile the live route was built for; see shouldRouteToward(). */
    private routedTargetX = Number.MIN_SAFE_INTEGER;
    private routedTargetY = Number.MIN_SAFE_INTEGER;
    private routedTargetZ = Number.MIN_SAFE_INTEGER;
    private lastPreMovementCycle = -1;
    private lastPostMovementCycle = -1;
    private manualMovementUntilCycle = -1;
    /** Cycles spent out of reach with no distance closed and no step taken. */
    private unreachableCycles = 0;
    /** The gap last cycle, or -1 before the first cycle measured against a new target. */
    private unreachableDistance = -1;
    /** 20 cycles (10 s) of no progress: an actor is not held in combat with a target it can never hit. */
    private static readonly UNREACHABLE_GIVE_UP_CYCLES = 20;
    /**
     * OSRS PJ timer: 8 ticks (4.8 s) of single-way protection while a monster is attacking
     * the player, refreshed by each attack and ended early when the monster dies
     * (https://oldschool.runescape.wiki/w/PJ_timer).
     */
    private static readonly PJ_TIMER_MS = 8 * 600;
    /** Other player-versus-player holds keep the old 10-tick window. */
    private static readonly PVP_TIMER_MS = 10 * 600;
    /** Wiki (PJ timer): 20 ticks in Wilderness single-way and singles-plus combat. */
    private static readonly WILDERNESS_PVP_TIMER_MS = 20 * 600;
    /** Wiki (PJ timer): 16 ticks in single-way combat on a PvP world. */
    private static readonly PVP_WORLD_TIMER_MS = 16 * 600;

    /**
     * The player-versus-player PJ window for the character being attacked. The timer only
     * exists in single-way/singles-plus combat: Wilderness fights use 20 ticks and PvP worlds
     * 16, while every other PvP context keeps the old 10-tick hold.
     */
    public static pvpPjTimerMs(character: Mobile, pvpWorld: boolean = hasGlobalWorldTag("pvp")): number {
        return this.pvpPjTimer(character, pvpWorld).ms;
    }

    /**
     * The window, and whether it holds `both` players of a fight: the one who attacks as well, hit back or not
     * (holdsOffPvp). Wiki (PJ timer): so in Wilderness single-way and singles-plus combat and on PvP worlds. Other
     * places hold only the player who was attacked.
     */
    private static pvpPjTimer(character: Mobile, pvpWorld: boolean): { ms: number; both: boolean } {
        const location = character.getLocation();
        if (!location) return { ms: this.PVP_TIMER_MS, both: false };
        // Multi-combat has no PJ lock; leave its existing retarget hold alone.
        if (Wilderness.isMulti(location.getX(), location.getY(), location.getZ())) return { ms: this.PVP_TIMER_MS, both: false };
        const geographic = Wilderness.isGeographicPvp(location);
        const window = geographic ? this.WILDERNESS_PVP_TIMER_MS
            : pvpWorld ? this.PVP_WORLD_TIMER_MS : this.PVP_TIMER_MS;
        // `pvp:pj-timer` { character, ms, both }: a game mode's own single-way window (Deadman, Bounty Hunter). Loaded
        // lazily: PluginManager imports Player, which imports Combat.
        const query = { character, ms: window, both: geographic || pvpWorld };
        require("../../../plugins/PluginManager").PluginManager.emitCustomEvent("pvp:pj-timer", query);
        return query;
    }

    /**
     * This player attacks another where the PJ timer holds both (CombatFactory.holdAggressor). A hit that lands after
     * they have turned on somebody else doesn't take the hold back to its target.
     */
    public holdWith(opponent: Mobile, landing = false): void {
        if (landing && this.heldWith && this.heldWith !== opponent) return;
        this.heldWith = opponent;
        this.heldCycle = World.getProcessCycle();
    }

    /** This player swings at a monster: the hold ends, and a hit still on its way to a player doesn't start it again. */
    public endHoldFor(monster: Mobile): void {
        this.heldWith = monster;
        this.heldCycle = -1;
    }

    /**
     * Whether the PJ timer keeps `other` off this player for having attacked somebody else. Those they attacked may
     * hit back, and whoever is already fighting this player goes on: their attacker, or the last player to hit them,
     * for as long as the timer runs from that hit, a monster's hit since or not. It counts from the swing and starts
     * again as each hit lands, as the attacked player's does.
     */
    public holdsOffPvp(other: Mobile): boolean {
        if (this.heldCycle < 0 || this.heldWith === other || this.attacker === other || other.getCombat().getAttacker() === this.character) return false;
        const timer = Combat.pvpPjTimer(this.character, hasGlobalWorldTag("pvp"));
        const runsFrom = (cycle: number) => (World.getProcessCycle() - cycle) * GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE < timer.ms;
        if (this.lastPlayerToHit === other && runsFrom(this.lastPlayerToHitCycle)) return false;
        return timer.both && runsFrom(this.heldCycle);
    }

    public preserveMovementForTicks(ticks = 1): void {
        this.manualMovementUntilCycle = World.getProcessCycle() + Math.max(0, ticks) - 1;
    }

    /**
     * Wiki: Animation stall. The cycle this character's swing animation releases them. A
     * `partial` stall only keeps a click from cutting the animation away - the server still
     * processes movement, and the client withholds the actor's steps until the animation ends,
     * then catches up (the rubber band). A `full` stall also holds their clicks, their movement
     * and, when requested by content, incoming hits until the animation finishes.
     * Only content declares one; seq config cannot.
     */
    private animationStall: {
        untilCycle: number;
        kind: AnimationStallKind;
        holdsHits: boolean;
    } | null = null;
    /**
     * The cycle a swing was armed on, or -1. Armed so only the animations of an actual attack are
     * measured; bounded by cycle so a throw between arming and disarming cannot leak the arm into
     * some later animation.
     */
    private measureAnimationCycle = -1;

    public expectAttackAnimation(): void {
        this.measureAnimationCycle = World.getProcessCycle();
    }

    /**
     * Measures the animation a character just started, from Player.performAnimation — the one
     * place every source of one (styles, specials, spells) arrives. Only an animation an armed
     * swing performed is measured, so a block flinch or a hit effect never stalls anybody, and only
     * one that actually took the place of the previous seq: Player.performAnimation asks here, and
     * not at all for a seq the cache's interrupt priority turned away.
     */
    public onAnimationStarted(animationId: number): void {
        if (animationId === Animation.DEFAULT_RESET_ANIMATION.getId()) {
            // Content cut the animation, so the stall measured from it goes with it.
            this.animationStall = null;
            return;
        }
        if (this.measureAnimationCycle !== World.getProcessCycle()) return;
        // The arm is deliberately not spent here. A special plays its swing through super.start()
        // and then replaces it (Dragon2hSword.SpecialAttack.start), so measuring the first seq held
        // the player for an animation the client had already covered, and the next click cut the
        // special off mid-play. Every seq accepted inside the armed window re-measures, the last
        // one wins, and the caller that armed it disarms as soon as start() returns.
        if (!this.character.isPlayer()) return;

        const sequence = getSequenceStall(animationId);
        const event: PluginAnimationStallEvent = {
            player: this.character.getAsPlayer(),
            animationId,
            ticks: Math.min(Math.max(0, sequence.ticks), MAX_ANIMATION_STALL_TICKS),
            // Every swing animation the client starts is a partial stall: it plays out even when
            // a click drops the target. The seq's step withholding only decides what the client
            // does visually; the server keeps walking the true tile underneath it. A full stall
            // is content, and AnimationStalls.plugin.js rows declare it.
            kind: "partial",
            holdsHits: true,
        };
        PluginManager.emitAnimationStall(event);
        this.animationStall = event.kind === "none" || event.ticks <= 0 ? null : {
            untilCycle: World.getProcessCycle() + event.ticks,
            kind: event.kind,
            holdsHits: event.kind === "full" && event.holdsHits,
        };
    }

    /** Content can hold actions and movement without delaying incoming damage. */
    public setAnimationStall(ticks: number): void {
        if (!Number.isFinite(ticks) || ticks <= 0) return;
        const now = World.getProcessCycle();
        const existing = this.animationStall;
        const activeFull = existing?.kind === "full" && existing.untilCycle > now;
        this.animationStall = {
            untilCycle: Math.max(now + Math.min(MAX_CONTENT_ANIMATION_STALL_TICKS, Math.trunc(ticks)), activeFull ? existing.untilCycle : now),
            kind: "full",
            holdsHits: activeFull && existing.holdsHits,
        };
    }

    /**
     * A full stall content holds open until it lets go, for actions whose length isn't known up
     * front (an agility obstacle: Wiki, Animation stall, "most agility actions, such as the log
     * balance in the Wilderness agility course"). Unlike a timed stall's, the clicks made during it
     * are dropped, not held for its end (rsprox 241/1001438 ticks 19815-19828: the next tightrope,
     * clicked four times during the first, waits for a fresh click after the landing). With
     * `holdsHits` the hits coming in wait until `releaseFullStall`.
     */
    private heldStall: { holdsHits: boolean } | null = null;

    public holdFullStall(holdsHits: boolean): void {
        this.heldStall = { holdsHits };
    }

    public releaseFullStall(): void {
        this.heldStall = null;
    }

    /** Whether a content-held full stall is on, so a click made now is dropped (see `holdFullStall`). */
    public isHeldStall(): boolean {
        return this.heldStall != null;
    }

    /** Ticks before this character may act again; only a full stall holds them at all. */
    public getAnimationStallTicks(): number {
        if (this.heldStall != null) return Number.MAX_SAFE_INTEGER;
        const stall = this.animationStall;
        if (stall == null || stall.kind !== "full" || stall.untilCycle <= World.getProcessCycle()) return 0;
        return stall.untilCycle - World.getProcessCycle();
    }

    public isAnimationStalled(): boolean {
        return this.getAnimationStallTicks() > 0;
    }

    /**
     * The last cycle a hit on this character is held to, or -1 when nothing holds it. HitQueue
     * consults it as each hit comes due rather than when the hit is queued, so a shot already in
     * the air when the swing starts waits with the ones loosed after it - and a stall stopped short
     * stops holding anything from that tick.
     */
    public getIncomingHitCycle(): number {
        if (this.heldStall?.holdsHits) return Number.MAX_SAFE_INTEGER;
        const stall = this.animationStall;
        if (stall == null || !stall.holdsHits || stall.untilCycle <= World.getProcessCycle()) return -1;
        return stall.untilCycle;
    }

    /**
     * True while the swing's animation is still meant to be on screen, whatever has been played
     * over it since: OSRS answers a click that drops the target with no animation at all.
     */
    private animationStillPlaying(): boolean {
        const stall = this.animationStall;
        return stall != null && World.getProcessCycle() < stall.untilCycle;
    }

    private cycleState: CombatCycleState | null = null;
    public rangedWeapon: RangedWeapon | null = null;
    public ammunition: Ammunition | null = null;

    constructor(private readonly character: Mobile) {}

    public attack(target: Mobile, autoRetaliation = false): void {
        if (!target || (this.character.isNpc() && !this.character.getAsNpc().getDefinition().doesFightBack())) {
            return;
        }
        this.homingPending = false;
        // A cast still waiting for the cooldown is for its own target, not for whoever the player fights back at next.
        if (this.castTarget !== null && this.castTarget !== target) this.setCastSpell(null);
        const previousTarget = this.target;
        if (previousTarget !== target) {
            this.manualMovementUntilCycle = -1;
            this.resetUnreachableTracking();
        }
        if (previousTarget && previousTarget !== target && this.method) {
            this.method.onCombatEnded(this.character, previousTarget);
        }
        this.generation++;
        this.target = target;
        this.autoRetaliating = autoRetaliation;
        this.method = null;
        this.cycleState = null;
        if (this.character.isPlayer()) {
            // An attack replaces the player's interaction, clicked or auto-retaliate alike, so a
            // chop, a fire or a make-X ends even with the target adjacent and no step to take.
            TaskManager.cancelTasks(this.character.getIndex());
            this.character.getAsPlayer().interactionCleared("attack");
            // An auto-retaliate tags the NPC as a click does (Combat.holdsRedX).
            if (target.isNpc()) this.character.getAsPlayer().setLastInteractedNpc(target.getAsNpc());
        }
        this.character.getMovementQueue().reset();
        // A retaliation chase isn't the player's click: it follows the run setting.
        if (autoRetaliation) this.character.getMovementQueue().endClickRunOverride();
        this.character.setFollowing(null);
        this.faceTarget(target, true);
        if (this.character.isPlayer()) {
            this.character.getAsPlayer().getPacketSender().sendConfig(COMBAT_TARGET_PLAYER_VARP, target.isPlayer() ? target.getIndex() : -1);
        }
        this.trace("attack() target set", target);
        if (this.character.isNpc()) World.markNpcCombatActive(this.character.getAsNpc(), true);
    }

    public castSpellOn(target: Mobile, spell: CombatSpell): void {
        if (!target || !spell) return;
        this.setCastSpell(spell);
        this.castTarget = target;
        this.attack(target);
    }

    public preMovementProcess(): void {
        const cycle = World.getProcessCycle();
        if (this.lastPreMovementCycle === cycle) return;
        this.lastPreMovementCycle = cycle;
        this.homingPending = false;

        if (this.attacker) {
            // Wiki (PJ timer): 8 ticks of protection while a monster is attacking; a kill ends
            // it early (NPC.appendDeath). PvP uses 20 ticks in the Wilderness and 16 on PvP
            // worlds (single-way only). Only the attacker expires here: the logout timer runs
            // on to its own 16 ticks. Before the scripted-walk return, so a long plugin walk
            // still lets it expire.
            const timerMs = this.attacker.isNpc() || this.character.isNpc()
                ? Combat.PJ_TIMER_MS
                : Combat.pvpPjTimerMs(this.character);
            if (this.lastAttack.elapsedTime(timerMs)) {
                if (this.attacker.isNpc()) this.monsterHoldExpiredCycle = cycle;
                this.clearAttacker();
            }
        }

        // A plugin scripted this NPC's walk; it owns the movement queue and the
        // attack pauses until the walk finishes (scriptedMovement cleared).
        if (this.character.isNpc() && this.character.getAsNpc().isScriptedMovement()) {
            this.cycleState = null;
            return;
        }

        const target = this.target;
        if (!target) {
            this.cycleState = null;
            return;
        }
        const generation = this.generation;
        const location = target.getLocation();
        const method = this.resolveMethodForCurrentCycle();
        const state: CombatCycleState = {
            cycle,
            generation,
            target,
            method,
            targetX: location.getX(),
            targetY: location.getY(),
            targetZ: location.getZ(),
            routeRequested: false,
            attackBlocked: false,
            mobilityBlocked: false,
            skipPost: false,
            inPlaceAttack: false,
            inPlaceMoves: false,
        };
        this.cycleState = state;
        this.method = method;

        // A dying NPC attacks no more but still takes the chase step of the tick it was killed on: its
        // death animation waits for that step (NPCDeathTask, which stops it and ends the fight next tick).
        if (this.character.isNpc() && this.character.getAsNpc().isDyingFunction()) {
            state.skipPost = true;
            if (!CombatRange.canReach(this.character, method, target)) {
                if (this.character.hasFlag?.(Combat.SMART_PATHING_FLAG) === true) {
                    PathFinder.calculateSmartPursuit(this.character, target);
                } else {
                    this.character.getMovementQueue().setPursuitCheckpoint(PathFinder.naiveEntityDestination(this.character, target));
                }
            } else {
                const closeIn = Combat.closeInDistance(this.character);
                if (closeIn === null || CombatRange.within(this.character, target, closeIn)) {
                    this.character.getMovementQueue().reset();
                }
            }
            return;
        }

        if (!CombatFactory.validTarget(this.character, target)) {
            this.trace("bail=invalidTarget", target);
            this.cancelIfCurrent(target, generation);
            return;
        }
        if (this.shouldRetreat(method)) {
            this.cancelIfCurrent(target, generation);
            return;
        }

        const permission = CombatFactory.canAttackPermission(this.character, target, true, method);
        if (permission !== CanAttackResponse.CAN_ATTACK && this.walksInOnFoughtNpc(permission, target, method)) {
            this.trace(`approach=permission:${CanAttackResponse[permission]}`, target);
            state.attackBlocked = true;
        } else if (permission !== CanAttackResponse.CAN_ATTACK) {
            this.trace(`bail=permission:${CanAttackResponse[permission]}`, target);
            this.handleAttackDenied(permission, target, generation);
            if (!this.isTransientDenial(permission) ||
                this.target !== target || this.generation !== generation) {
                return;
            }
            // Keep walking in; postMovementProcess re-checks before landing a hit.
            state.attackBlocked = true;
        }

        if (this.manualMovementUntilCycle >= cycle) {
            // Walking where content sent them (a step between hits): they face where they walk,
            // as a player who clicks a tile does, and turn back to the target once it ends.
            if (this.character.hasFlag?.("combat:keep-facing") !== true) this.character.setMobileInteraction(null);
            return;
        }

        this.faceTarget(target);

        const reachable = CombatRange.canReach(this.character, method, target);
        if (!reachable && CombatPosition.acrossDeck(this.character, target)) {
            // Across a boat's deck the attacker can only close in along the deck: they walk to
            // the deck tile nearest the target, and attack once it's in reach. When the deck
            // takes them no nearer, the attack ends there (rsprox: Attack on a sea creature
            // beyond range from a deck: "I can't reach that!").
            const movement = this.character.getMovementQueue();
            const tile = BoatManager.deckTileToward(this.character, target);
            if (tile && movement.getMobility().canMove()) {
                if (!movement.hasRoute() || this.routedTargetX !== tile.getX() || this.routedTargetY !== tile.getY()) {
                    this.routedTargetX = tile.getX();
                    this.routedTargetY = tile.getY();
                    this.routedTargetZ = tile.getZ();
                    PathFinder.calculateWalkRoute(this.character, tile.getX(), tile.getY());
                }
                state.routeRequested = true;
                return;
            }
            if (movement.size() > 0) return;
            if (this.character.isPlayer()) this.character.getAsPlayer().sendMessage("I can't reach that!");
            this.cancelIfCurrent(target, generation);
            return;
        }
        if (reachable) {
            this.resetUnreachableTracking();
        } else if (this.giveUpUnreachableTarget(target, generation)) {
            return;
        }

        // An NPC whose method swings from where it stands (Sol Heredit's area attacks, which live swings from
        // under the player and from a corner) attacks as soon as its attack is ready, neither stepping off nor in.
        if (!reachable && this.character.isNpc() && cycle >= this.nextAttackCycle
            && method.canAttackInPlace(this.character, target)) {
            state.inPlaceAttack = true;
            if (!method.canMoveWhileAttackingInPlace(this.character)) {
                this.character.getMovementQueue().reset();
                return;
            }
            state.inPlaceMoves = true;
        }

        // An NPC over its target can't reach it (CombatRange.canReach): it steps off below.
        if (this.character.isNpc() && CombatRange.overlapsEntities(this.character, target)
            && !reachable) {
            this.processNpcUnderTarget(state);
            // An attack that doesn't hold the NPC still goes out on the tick it steps off as well.
            if (state.inPlaceAttack) state.skipPost = false;
            return;
        }

        if (reachable) {
            this.trace("inRange", target);
            // An NPC flagged combat:close-in (ToA's Akkha) keeps walking in while it attacks
            // from range, until it stands beside its target; one with a numeric
            // "combat:close-in-distance" attribute (the Alchemical Hydra's 4) until it is that
            // many tiles from it, footprint to footprint.
            const closeIn = this.character.isNpc() ? Combat.closeInDistance(this.character) : null;
            const closesIn = closeIn !== null && !CombatRange.within(this.character, target, closeIn);
            if (!closesIn) {
                this.character.getMovementQueue().reset();
                return;
            }
        }

        const movement = this.character.getMovementQueue();
        if (!movement.getMobility().canMove()) {
            this.trace(`bail=immobile:${movement.getMobility().constructor.name}`, target);
            state.mobilityBlocked = true;
            // A frozen player's attack on a target out of reach ends there, as live answers it,
            // still turned to the target for that tick (rsprox 2238 OpPlayer, 3391 OpNpc).
            if (this.character.isPlayer() && this.character.getTimers().has(TimerKey.FREEZE)) {
                this.character.getAsPlayer().sendMessage("I can't reach that!");
                const current = this.target === target && this.generation === state.generation;
                this.cancelIfCurrent(target, state.generation);
                if (current) this.character.faceMobileBriefly(target);
            }
            return;
        }

        if (this.character.isNpc()) {
            if (this.character.hasFlag?.(Combat.SMART_PATHING_FLAG) === true) {
                // A smart-pathing NPC chases through the route finder, rebuilt every tick: it walks
                // around obstacles the naive one-checkpoint chase sticks on, and stops wherever the
                // finder's reach check says the two footprints are adjacent.
                ServerPerf.measurePhase("combat.route", () =>
                    PathFinder.calculateSmartPursuit(this.character, target));
            } else {
                movement.setPursuitCheckpoint(PathFinder.naiveEntityDestination(this.character, target));
            }
            state.routeRequested = true;
        } else if (this.shouldRouteToward(movement, location, target)) {
            this.trace("route", target);
            state.routeRequested = true;
            this.routedTargetX = location.getX();
            this.routedTargetY = location.getY();
            this.routedTargetZ = location.getZ();
            ServerPerf.measurePhase("combat.route", () => CombatRange.route(this.character, method, target));
        }
    }

    /**
     * A path is only recalculated near its final checkpoint. Same-floor targets may
     * trigger a refresh when they move; cross-floor targets keep the chosen clear-shot
     * route until it finishes, so a wandering target cannot make the player reverse course.
     *
     * Two cases sit outside that rule. An empty queue has no path to preserve, so it
     * always routes. A step the clipping map rejected (a door shut across the
     * corridor) invalidates the cached route wherever the actor is standing; a step
     * an entity rejected does not, since the pathfinder cannot see entities and would
     * hand back the identical corridor.
     */
    private shouldRouteToward(movement: MovementQueue, targetLocation: Location, target: Mobile): boolean {
        if (movement.size() === 0 || movement.wasRouteInvalidated()) {
            return true;
        }
        const attackerLocation = CombatPosition.location(this.character, target);
        const routedTargetLocation = CombatPosition.location(target, this.character);
        const crossFloorTarget = CrossFloor.canCross(attackerLocation, routedTargetLocation) &&
            attackerLocation.getZ() !== routedTargetLocation.getZ();
        // Cross-floor routes end at a carefully selected clear-shot tile. Replacing the final
        // checkpoint whenever a wandering target moves can make the player turn back and forth
        // forever. Finish this route, then select a fresh firing tile when the queue empties.
        if (crossFloorTarget) return false;
        if (movement.size() > 1) {
            return false;
        }
        return this.routedTargetX !== targetLocation.getX() ||
            this.routedTargetY !== targetLocation.getY() ||
            this.routedTargetZ !== targetLocation.getZ();
    }

    public postMovementProcess(): void {
        const cycle = World.getProcessCycle();
        if (this.lastPostMovementCycle === cycle) return;
        this.lastPostMovementCycle = cycle;

        const state = this.cycleState;
        if (!state || state.cycle !== cycle || state.skipPost ||
            this.target !== state.target || this.generation !== state.generation) {
            return;
        }

        const { target, method, generation } = state;
        if (!CombatFactory.validTarget(this.character, target)) {
            this.cancelIfCurrent(target, generation);
            return;
        }

        const permission = CombatFactory.canAttackPermission(this.character, target, true, method);
        if (permission !== CanAttackResponse.CAN_ATTACK) {
            // Walking in on an NPC someone else is fighting: out of reach, it is an approach like
            // any other, so a route that runs out still ends in "I can't reach that!" below. A step
            // that arrived this cycle is answered on the next (live: the third line comes the
            // tick after arrival, rsprox 83 t18213, 1098 t4926).
            const stepped = this.character.getMovementQueue().didMoveThisCycle();
            if (!this.walksInOnFoughtNpc(permission, target, method, stepped, true)) {
                this.handleAttackDenied(permission, target, generation);
                return;
            }
            if (CombatRange.canReach(this.character, method, target)) return;
        }
        if (state.attackBlocked && CombatRange.canReach(this.character, method, target)) {
            // Denied before movement but in range now; the next cycle re-evaluates.
            return;
        }

        if (!state.inPlaceAttack && !CombatRange.canReach(this.character, method, target)) {
            const location = target.getLocation();
            const targetMoved =
                state.targetX !== location.getX() ||
                state.targetY !== location.getY() ||
                state.targetZ !== location.getZ();
            const movement = this.character.getMovementQueue();
            if (targetMoved || state.mobilityBlocked || movement.didMoveThisCycle()) {
                return;
            }
            // An NPC whose step the map refuses keeps its target and tries again next cycle, as
            // live's do behind a safespot: only the aggression range (shouldRetreat) lets go.
            if (this.character.isNpc()) return;
            if (movement.size() > 0) return;
            if (this.character.isPlayer() && (state.routeRequested || movement.wasRouteEvaluated())) {
                this.character.getAsPlayer().sendMessage("I can't reach that!");
                this.cancelIfCurrent(target, generation);
            }
            return;
        }

        if (this.character.isNpc() && !method.canAttackAfterStepping(this.character) && !state.inPlaceMoves
            && this.character.getMovementQueue().didMoveThisCycle()) {
            this.renewInteraction(target, generation);
            return;
        }

        this.character.getMovementQueue().reset();
        // A bypassing special must reach executeAttack while the old cooldown is still active.
        // Check the selected method too: an explicit spell can override an armed special.
        const special = this.character.isPlayer() ? this.character.getAsPlayer().getCombatSpecial() : null;
        const bypass = special?.getCombatMethod() === method &&
            CombatSpecial.activeTraitsFor(this.character)?.bypassAttackDelay === true;
        if (cycle < this.nextAttackCycle && !bypass && !this.attackTiming(method, target).ignoreDelay) {
            this.trace(`cooldown next=${this.nextAttackCycle} in=${this.nextAttackCycle - cycle}`, target);
            this.renewInteraction(target, generation);
            return;
        }
        this.trace(`attacking speed=${method.attackSpeed(this.character)}`, target);
        this.executeAttack(method, target, false, generation, true);
    }

    public hasPendingWork(): boolean {
        return this.target != null || this.attacker != null || this.hitQueue.hasPendingWork();
    }

    public performNewAttack(instant: boolean): boolean {
        const target = this.target;
        if (!target) return false;
        const generation = this.generation;
        const method = this.resolveMethodForCurrentCycle();
        if (!CombatFactory.validTarget(this.character, target)) {
            this.cancelIfCurrent(target, generation);
            return false;
        }
        const permission = CombatFactory.canAttackPermission(this.character, target, true, method);
        if (permission !== CanAttackResponse.CAN_ATTACK) {
            this.handleAttackDenied(permission, target, generation);
            return false;
        }
        if (!CombatRange.canReach(this.character, method, target)) return false;
        this.method = method;
        return this.executeAttack(method, target, instant, generation, false);
    }

    public resolveMethodForCurrentCycle(): CombatMethod {
        return CombatFactory.getMethod(this.character);
    }

    public resolveValidTargetForCurrentCycle(target: Mobile): boolean {
        return CombatFactory.validTarget(this.character, target);
    }

    public resolveCanReachForCurrentCycle(method: CombatMethod, target: Mobile, _skipTargetValidation = false): boolean {
        return CombatRange.canReach(this.character, method, target);
    }

    /** Who the last attack went at (PluginAttackTimingEvent.newTarget). */
    private lastAttackTarget: Mobile | null = null;
    private lastSwingCycle = -Infinity;
    private lastPlayerSwingCycle = -Infinity;

    /** Ticks since this character last swung at a player, or Infinity when it never has. */
    public ticksSinceSwingAtPlayer(): number {
        return World.getProcessCycle() - this.lastPlayerSwingCycle;
    }

    /** Ticks since this character last swung at someone, or Infinity when it never has. */
    public ticksSinceSwing(): number {
        return World.getProcessCycle() - this.lastSwingCycle;
    }

    /** Queue a special against the last opponent actually struck at, within ordinary melee reach. */
    public tryHomeSpecial(ticks: number): boolean {
        const target = this.lastAttackTarget;
        if (!target || World.getProcessCycle() - this.lastSwingCycle > ticks) return false;
        const method = this.resolveMethodForCurrentCycle();
        if (CombatFactory.canAttackPermission(this.character, target, false, method) !== CanAttackResponse.CAN_ATTACK ||
            !CombatRange.canReach(this.character, method, target)) return false;
        this.attack(target);
        this.homingPending = true;
        return true;
    }

    public cancelPendingHoming(): void {
        if (this.homingPending) this.clearInteraction();
    }

    /** What plugins say about the attack timer for an attack on `target` (PluginAttackTimingEvent). */
    private attackTiming(method: CombatMethod, target: Mobile): { ignoreDelay: boolean; keepDelay: boolean; minimumDelay: number } {
        const event = {
            attacker: this.character, target, method, ignoreDelay: false, keepDelay: false, minimumDelay: 0,
            newTarget: target !== this.lastAttackTarget,
        };
        PluginManager.emitAttackTiming(event);
        return event;
    }

    public setAttackDelay(ticks: number): void {
        this.nextAttackCycle = World.getProcessCycle() + Math.max(0, ticks | 0);
        this.sendAttackTimer();
    }

    public extendAttackDelay(ticks: number): void {
        this.nextAttackCycle = Math.max(this.nextAttackCycle, World.getProcessCycle() + Math.max(0, ticks | 0));
        this.sendAttackTimer();
    }

    /** The next-attack tick last sent to the player's client (its attack timer). */
    private sentAttackCycle = 0;

    /**
     * Tells the player's client how many ticks remain until their next attack, whenever that
     * changes and lies ahead (an attack, eating, a special). The client counts it down.
     */
    private sendAttackTimer(): void {
        if (!this.character.isPlayer() || this.nextAttackCycle === this.sentAttackCycle) return;
        const remaining = this.getAttackDelay();
        if (remaining <= 0 && this.sentAttackCycle <= World.getProcessCycle()) return;
        this.sentAttackCycle = this.nextAttackCycle;
        this.character.getAsPlayer?.()?.getPacketSender?.()?.sendAttackTimer?.(remaining);
    }

    /**
     * Adds ticks to the attack timer as OSRS does when eating. The timer keeps
     * counting down past zero while idle, so a delay only blocks an attack when
     * it outlasts the time already waited (Wiki: Food).
     */
    public delayAttack(ticks: number): void {
        this.nextAttackCycle += Math.max(0, ticks | 0);
        this.sendAttackTimer();
    }

    public getAttackDelay(): number {
        return Math.max(0, this.nextAttackCycle - World.getProcessCycle());
    }

    /**
     * Ticks since this character could next have attacked (its last attack plus its speed, or a flinch);
     * negative while that still lies ahead. One that never attacked has been ready all along.
     */
    public ticksSinceAttackReady(): number {
        return World.getProcessCycle() - this.nextAttackCycle;
    }

    public willAttackBeReadyIn(ticks: number): boolean {
        return this.getAttackDelay() <= Math.max(0, ticks | 0);
    }

    /** `resetAnimation` false keeps this tick's animation (a manual spell's cast after it resolves). */
    public reset(resetAnimation = true): void {
        this.clearInteraction(resetAnimation);
        this.character.getMovementQueue().reset();
    }

    /**
     * Clears the current interaction but leaves the walk queue intact, matching the
     * OSRS rule that an inventory item action is a hard interruption which does not
     * stop queued movement (osrs-docs: Entity Interactions).
     */
    public clearInteraction(resetAnimation = true): void {
        this.manualMovementUntilCycle = -1;
        this.resetUnreachableTracking();
        const previousTarget = this.target;
        this.generation++;
        this.target = null;
        this.homingPending = false;
        this.autoRetaliating = false;
        this.cycleState = null;
        if (previousTarget && this.method) this.method.onCombatEnded(this.character, previousTarget);
        this.method = null;
        this.character.setMobileInteraction(null);
        this.character.setPositionToFace(null);
        if (this.character.isPlayer()) {
            // OSRS never answers a click that drops the target by cutting the attack
            // animation: the client plays it out, which is what an animation stall is.
            if (previousTarget && resetAnimation && !this.animationStillPlaying()) {
                this.character.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
            }
            this.character.getAsPlayer().getPacketSender().sendConfig(COMBAT_TARGET_PLAYER_VARP, -1);
        }
        this.specialAttackQueued = false;
        if (this.character.isNpc()) World.markNpcCombatActive(this.character.getAsNpc(), this.attacker != null);
    }

    public isSpecialAttackQueued(): boolean { return this.specialAttackQueued; }
    public setSpecialAttackQueued(queued: boolean): void { this.specialAttackQueued = queued; }

    public addDamage(entity: Mobile, amount: number): void {
        if (amount <= 0 || entity.isNpc()) return;
        const player = entity as Player;
        const damagerCombat = Combat.of(player);
        // A player that left the world earns nothing more (a burn or a delayed hit landing after logout),
        // and recording it again would keep it in memory.
        if (damagerCombat?.leftWorld && !player.isRegistered()) return;
        this.lastDamager = player;
        this.lastRecorded.reset();
        damagerCombat?.noteRecordedIn(this);
        const cached = this.damageMap?.get(player);
        if (cached) cached.incrementDamage(amount);
        else (this.damageMap ??= new Map()).set(player, new HitDamageCache(amount));
    }

    /** An attack of `attacker`'s landed on this character; a splash or a 0 counts. Kept for those whose damage counts. */
    public noteAttackBy(attacker: Mobile): void {
        if (attacker.isPlayer()) this.damageMap?.get(attacker as Player)?.noteAttack();
    }

    /**
     * `attacker` attacked this monster: noted as the attack is made, not as it lands, and whatever it deals. A burn,
     * recoil or thrall is no attack.
     */
    public noteAttackMadeBy(attacker: Mobile): void {
        if (!attacker.isPlayer() || !this.character.isNpc()) return;
        const player = attacker as Player;
        const attackerCombat = Combat.of(player);
        if (attackerCombat?.leftWorld && !player.isRegistered()) return;
        attackerCombat?.noteRecordedIn(this);
        // Taken out first: a map keeps insertion order, which has to be the order of each player's last attack.
        this.attackedBy?.delete(player);
        (this.attackedBy ??= new Map()).set(player, new TickStopwatch().reset());
    }

    /** A character's own fight state; null for stand-ins without one. */
    private static of(character: Mobile): Combat | null {
        const combat = character.getCombat?.();
        return combat instanceof Combat ? combat : null;
    }

    /** `other` now refers to this character (its damage map, last damager or last attack target). */
    public noteRecordedIn(other: Combat): void {
        if (other === this) return;
        // A character that left the world is not recorded again (an attack still landing on it after logout).
        if (this.leftWorld && !this.character.isRegistered()) {
            this.forgetIn(other);
            return;
        }
        const recordedIn = (this.recordedIn ??= new Set());
        // A long session fights many NPCs: the ones gone from the world are dropped, and forget this character
        // first, so another player still holding a dead NPC's fight doesn't keep this one through it.
        if (recordedIn.size >= RECORDED_IN_PRUNE_AT && !recordedIn.has(other)) {
            for (const gone of recordedIn) if (!gone.character.isRegistered()) this.forgetIn(gone);
        }
        recordedIn.add(other);
        (other.records ??= new Set()).add(this);
    }

    /** `other` no longer refers to this character, and the two sets that link them drop each other.
     * Every path that drops a fight from `recordedIn` goes through here. */
    private forgetIn(other: Combat): void {
        const character = this.character;
        if (other.damageMap?.delete(character as Player) && other.damageMap.size === 0) other.damageMap = null;
        other.attackedBy?.delete(character as Player);
        if (other.lastDamager === character) other.lastDamager = null;
        if (other.lastAttackTarget === character) other.lastAttackTarget = null;
        if (other.heldWith === character) other.heldWith = null; // the hold itself runs on
        if (other.lastPlayerToHit === character) other.lastPlayerToHit = null;
        other.hitQueue.forgetSource(character);
        // Its accuracy rolls may have been built against this character, and name it.
        AccuracyFormulasDpsCalc.clearRollCache(other.character);
        this.recordedIn?.delete(other);
        other.records?.delete(this);
    }

    /** This character leaves the world: every fight that recorded it forgets it. */
    public forgetFights(): void {
        for (const other of this.recordedIn ?? []) this.forgetIn(other);
        // The players this character recorded (hit, or last attacked) let go of it too.
        for (const fighter of this.records ?? []) fighter.forgetIn(this);
        this.records = null;
        this.recordedIn = null;
        this.leftWorld = true;
    }

    /**
     * For an effect that lands later than the hit or click it comes from (a Blood Sacrifice, a thrall's shot): taken
     * from its target as it starts and asked before it does anything. False once the target has left the world or its
     * fight has ended (endFight).
     */
    public sameFight(): () => boolean {
        const fight = this.fight;
        return () => this.fight === fight && this.character.isRegistered();
    }

    /**
     * This character's fight ends while it stays in the world (a Canifis werewolf turning human): what is on its way
     * to it is dropped, sameFight says no, and the damage done to it is forgotten. Not for a boss that changes phase,
     * whose fight goes on.
     */
    public endFight(): void {
        this.fight++;
        this.reset();
        this.setUnderAttack(null);
        this.clearDamageMap();
        this.hitQueue.clear();
    }

    /**
     * Who gets the kill is who would have had it at the last damage, however long ago that was: for a monster
     * finished by an item after waiting at 0 hitpoints, where no more damage can renew the records.
     */
    public keepDamageCredit(): void {
        this.creditKept = true;
    }

    /** The age of a player's damage that DAMAGE_CACHE_TIMEOUT is held against, in milliseconds. */
    private creditAge(cached: HitDamageCache): number {
        return this.agedSinceDamage(cached.getStopwatch());
    }

    /** `elapsed` milliseconds, less those since the last damage when credit is kept (keepDamageCredit). */
    private agedSinceDamage(elapsed: number): number {
        return elapsed - (this.creditKept ? this.lastRecorded.elapsed() : 0);
    }

    /** The player who damaged this character most recently, while that damage still counts. */
    public getLastDamager(): Player | null {
        const player = this.lastDamager;
        return player && player.isRegistered() && this.damageMapContains(player) ? player : null;
    }

    public getKiller(clearMap: boolean): Player | null {
        let damage = 0;
        let killer: Player | null = null;
        for (const [player, cached] of this.damageMap ?? []) {
            if (!player.isRegistered() || this.creditAge(cached) > CombatConstants.DAMAGE_CACHE_TIMEOUT) continue;
            if (cached.getDamage() > damage) {
                damage = cached.getDamage();
                killer = player;
            }
        }
        if (clearMap) this.clearDamageMap();
        return killer;
    }

    /** Forgets recorded player damage; a fight that disengaged must not win a later kill. */
    public clearDamageMap(): void {
        this.damageMap = null;
        this.attackedBy = null;
        this.creditKept = false;
    }

    /** Forgets one player's damage, so the dead do not win a later kill. */
    public removeDamager(player: Player): void {
        this.damageMap?.delete(player);
        this.attackedBy?.delete(player);
    }

    public damageMapContains(player: Player): boolean {
        const cached = this.damageMap?.get(player);
        return cached != null && this.creditAge(cached) < CombatConstants.DAMAGE_CACHE_TIMEOUT;
    }

    public getRecentDamagers(): Player[] {
        return [...(this.damageMap ?? [])].flatMap(([player, cached]) =>
            player.isRegistered() && cached.getDamage() > 0 && this.creditAge(cached) < CombatConstants.DAMAGE_CACHE_TIMEOUT
                ? [player] : []
        );
    }

    /** Ticks since an attack of `player`'s last landed on this character (HitDamageCache); Infinity when none counts. */
    public ticksSinceAttackBy(player: Player): number {
        return this.damageMap?.get(player)?.ticksSinceAttack() ?? Infinity;
    }

    /** Of the players whose damage counts, the one whose attack landed last; a burn, recoil or thrall is no attack. */
    public getLastAttacker(): Player | null {
        let last: Player | null = null;
        let order = 0;
        for (const [player, cached] of this.damageMap ?? []) {
            if (cached.getAttackOrder() <= order || !player.isRegistered() || !this.damageMapContains(player)) continue;
            order = cached.getAttackOrder();
            last = player;
        }
        return last;
    }

    /**
     * The player who attacked this monster last, for as long as damage would count: the last to make an attack, even
     * one that dealt 0 while another player's arrow was still in the air (Wiki, Slayer/Experience table).
     */
    public getLastToAttack(): Player | null {
        let last: Player | null = null;
        for (const [player, made] of this.attackedBy ?? []) {
            if (player.isRegistered() && this.agedSinceDamage(made.elapsed()) < CombatConstants.DAMAGE_CACHE_TIMEOUT) last = player;
        }
        return last;
    }

    public getRecentDamagerEntries(): Array<{ player: Player; damage: number }> {
        return [...(this.damageMap ?? [])].flatMap(([player, cached]) =>
            player.isRegistered() && cached.getDamage() > 0 && this.creditAge(cached) < CombatConstants.DAMAGE_CACHE_TIMEOUT
                ? [{ player, damage: cached.getDamage() }] : []
        );
    }

    public getCharacter(): Mobile { return this.character; }
    public getTarget(): Mobile | null { return this.target; }
    public setTarget(target: Mobile | null): void {
        if (target == null) this.reset();
        else this.attack(target);
    }
    /** Whether the current fight began as a reply to an attack (auto-retaliate), not a click. */
    public isAutoRetaliating(): boolean { return this.autoRetaliating; }
    public stopAutoRetaliation(): void {
        // A target equal to the current attacker is retaliation, including
        // combat that began before the server started tagging its source.
        if (this.autoRetaliating || this.target === this.attacker) this.reset();
    }
    public getHitQueue(): HitQueue { return this.hitQueue; }
    public getAttacker(): Mobile | null { return this.attacker; }
    public setUnderAttack(attacker: Mobile | null): void {
        this.lastAttackedCycle = attacker ? World.getProcessCycle() : -1;
        if (attacker?.isPlayer()) this.noteHitByPlayer(attacker as Player);
        if (!attacker) {
            this.heldWith = null;
            this.heldCycle = -1;
            this.lastPlayerToHit = null;
        }
        this.applyAttacker(attacker);
    }
    private noteHitByPlayer(player: Player): void {
        this.lastAttackedByPlayerCycle = World.getProcessCycle();
        if (!this.character.isPlayer?.()) return;
        this.lastPlayerToHit = player;
        this.lastPlayerToHitCycle = World.getProcessCycle();
        Combat.of(player)?.noteRecordedIn(this); // for forgetFights: a splash or a held hit is not linked elsewhere
    }
    /**
     * A hit from `attacker` came due but a full stall is holding it (HitQueue). It still counts as
     * being in combat for the logout timer, or an obstacle would let the target log out before
     * the hit lands; the attacker, retaliation and the rest wait for the hit itself. Bare damage that is
     * a monster's attack or a player's explosion or lightning bolt on another player (HitDamage.countsAsAttack) marks it
     * as it lands, with a null `attacker` when it names none, and a player's while a stall holds it too. Such a `bare` hit
     * leaves alone who may attack this character (holdsOffPvp).
     */
    public markHeldHit(attacker: Mobile | null, bare = false): void {
        this.lastAttackedCycle = World.getProcessCycle();
        if (!attacker?.isPlayer()) return;
        if (bare) this.lastAttackedByPlayerCycle = World.getProcessCycle();
        else this.noteHitByPlayer(attacker as Player);
    }
    /** Ticks since a player last hit this character, or Infinity when none has. */
    public ticksSinceAttackedByPlayer(): number {
        return this.lastAttackedByPlayerCycle < 0 ? Infinity : World.getProcessCycle() - this.lastAttackedByPlayerCycle;
    }
    /** Ticks since a player's damage last hurt this character, an attack's or not (a recoil's), or Infinity when none has. */
    public ticksSinceHurtByPlayer(): number {
        return this.lastRecorded.elapsed() / GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE;
    }
    /** Ticks since an attacker last hit this character, or Infinity when it was never hit or combat was cleared. */
    public ticksSinceAttacked(): number {
        return this.lastAttackedCycle < 0 ? Infinity : World.getProcessCycle() - this.lastAttackedCycle;
    }
    /** Ticks since a monster's PJ hold ran out by itself (its death or a combat reset is no expiry), or Infinity. */
    public ticksSinceMonsterHoldExpired(): number {
        return this.monsterHoldExpiredCycle < 0 ? Infinity : World.getProcessCycle() - this.monsterHoldExpiredCycle;
    }
    private clearAttacker(): void {
        // PJ expiry releases the attacker; it is not another hit or an explicit
        // combat reset, so the attack and damage timers are left alone.
        this.applyAttacker(null, false);
    }

    /**
     * An opponent (target or attacker) that has started dying: live still counts the fight until
     * it is removed (rsprox 240/1001355 t1962-1969; 227/01885 t20818-20821 is Leagues V, corroboration only). NPC.appendDeath notes it.
     */
    public noteDyingOpponent(opponent: Mobile): void {
        if (this.target === opponent || this.attacker === opponent) this.dyingOpponent = opponent;
    }
    public getDyingOpponent(): Mobile | null { return this.dyingOpponent; }
    /**
     * A monster's death ends the PJ timer it held on this character, so the next aggressive
     * monster can engage on the kill tick. The 16-tick logout timer is separate and keeps
     * running from `lastAttackedCycle`.
     */
    public clearAttackerIf(attacker: Mobile): void {
        if (this.attacker === attacker) this.applyAttacker(null);
    }
    private applyAttacker(attacker: Mobile | null, resetTimer = true): void {
        this.attacker = attacker;
        if (resetTimer) {
            this.lastAttack.reset();
            this.lastDamage.reset();
        }
        if (this.character.isNpc()) {
            World.markNpcCombatActive(this.character.getAsNpc(), attacker != null || this.target != null);
        }
    }
    public getCastSpell(): CombatSpell | null { return this.castSpell; }
    public setCastSpell(spell: CombatSpell | null): void {
        this.castSpell = spell;
        this.castTarget = null;
    }
    public getAutocastSpell(): CombatSpell | null { return this.autoCastSpell; }
    public setAutocastSpell(spell: CombatSpell | null): void {
        this.autoCastSpell = spell;
        // The variant belongs to the setting: nothing autocasts, so nothing casts defensively either. Cleared
        // here rather than in Autocasting, because the minigame loadouts clear the spell on Combat directly.
        if (spell == null) this.autoCastDefensive = false;
    }
    /** Whether the autocast was set with the shield button: defensive casting, which pays Defence XP. */
    public isAutocastDefensive(): boolean { return this.autoCastDefensive; }
    public setAutocastDefensive(defensive: boolean): void { this.autoCastDefensive = defensive; }
    public getSelectedSpell(): CombatSpell | null { return this.castSpell ?? this.autoCastSpell; }
    public getPreviousCast(): CombatSpell | null { return this.previousCast; }
    public setPreviousCast(spell: CombatSpell | null): void { this.previousCast = spell; }
    public getRangedWeapon(): RangedWeapon | null { return this.rangedWeapon; }
    public setRangedWeapon(weapon: RangedWeapon | null): void { this.rangedWeapon = weapon; }
    public getAmmunition(): Ammunition | null { return this.ammunition; }
    public setAmmunition(ammunition: Ammunition | null): void { this.ammunition = ammunition; }
    public getRangeAmmoData(): RangedData { return this.ammunition as unknown as RangedData; }
    public setRangeAmmoData(data: RangedData): void { this.ammunition = data as unknown as Ammunition; }
    public getPoisonImmunityTimer(): SecondsTimer {
        return this.character.isPlayer() ? this.getPoisonClock() : (this.poisonImmunityTimer ??= new SecondsTimer());
    }
    public getPoisonClock(): PoisonClock {
        return this.poisonClock ??= new PoisonClock(() => {
            const { CombatPoisonEffect } = require("../../task/impl/CombatPoisonEffect") as typeof import("../../task/impl/CombatPoisonEffect");
            CombatPoisonEffect.resume(this.character);
        });
    }
    public getFireImmunityTimer(): SecondsTimer { return this.fireImmunityTimer ??= new SecondsTimer(); }
    public getTeleblockTimer(): SecondsTimer { return this.teleblockTimer ??= new SecondsTimer(); }
    public getPrayerBlockTimer(): SecondsTimer { return this.prayerBlockTimer ??= new SecondsTimer(); }
    public getLastAttack(): TickStopwatch { return this.lastAttack; }
    public getLastDamage(): TickStopwatch { return this.lastDamage; }

    /**
     * A player's magic attack on this NPC that splashed, on the tick it is cast. A splash never lands, and
     * live reacts to it the tick after the cast (rsprox 241/1001421: a giant spider faces the caster at
     * t7250 after the t7249 splash, and turns on them at t7263 after the t7262 one, cast from inside its
     * range). Every other attack is reacted to when it lands (CombatFactory.handleRetaliation).
     * docs/npc-retreat.md.
     */
    public onPlayerSplash(player: Mobile): void {
        if (!this.character.isNpc() || !player.isPlayer()) return;
        const npc = this.character.getAsNpc();
        const coordinator = npc.getMovementCoordinator();
        const wasRetreating = coordinator.isPlayerRetreat();
        if (this.retreatReaction(player) && wasRetreating) CombatFactory.handleRetaliation(player, npc);
    }

    /**
     * Tells each NPC this cast splashed on, every one of its hits inaccurate (a barrage's victims each on
     * their own), on the cast tick: a splash never lands (onPlayerSplash).
     */
    private noteSplashes(castHits: PendingHit[]): void {
        const splashed = new Map<Mobile, boolean>();
        for (const hit of castHits) {
            const victim = hit.getTarget();
            if (victim == null || !victim.isNpc()) continue;
            splashed.set(victim, (splashed.get(victim) ?? true) && !hit.isAccurate());
        }
        for (const [victim, all] of splashed) if (all) victim.getCombat().onPlayerSplash(this.character);
    }

    /**
     * The retreat rules for an attack from `player` reaching this NPC: a hit landing (handleRetaliation,
     * through NPCMovementCoordinator.resolveRetreatOnHit) or a splash (onPlayerSplash). From outside the
     * aggression range it starts a retreat from them, or renews one, also turning a walk home for range
     * into one (Wiki Retreat: "Retreat mode is initiated by attacking an NPC from outside the aggression
     * range"). From inside it, it ends a retreat from a player and the NPC fights back. A wolf shot from
     * out of range walks its own way until the arrow lands, then steps away (235/03888 t290 -> 294); a
     * tortured soul retreating from an archer turns on them when the arrow shot from inside its range
     * lands (231/00377 t2282 -> 2286). Any other retreat (low hitpoints, a leash) ignores hits, as before.
     * @return whether the NPC may fight back.
     */
    public retreatReaction(player: Mobile): boolean {
        const npc = this.character.getAsNpc();
        const coordinator = npc.getMovementCoordinator();
        const retreating = coordinator.getCoordinateState() === CoordinateState.RETREATING;
        if (!this.retreatApplies(player)) return !retreating;
        if (retreating && !coordinator.isPlayerRetreat()) return false;
        if (this.isOutsideAggressionRange(player)) {
            // One already fighting someone else keeps that fight.
            if (!retreating && this.target != null && this.target !== player) return true;
            coordinator.retreatFrom(player);
            return false;
        }
        if (retreating) coordinator.endRetreat();
        return true;
    }

    /**
     * Whether retreat mode applies to this NPC attacked by `player`: not dark-lured or "combat:no-retreat",
     * not "combat:no-retaliate" (a Castle Wars barricade never moves), not "combat:keep-target", not in a
     * private area, and alive.
     */
    private retreatApplies(player: Mobile): boolean {
        if (!this.character.isNpc() || !player.isPlayer()) return false;
        const npc = this.character.getAsNpc();
        if (this.retreatExempt() || npc.hasFlag("combat:no-retaliate") || npc.hasFlag("combat:keep-target")) return false;
        if (npc.getPrivateArea() != null) return false;
        return !npc.isDyingFunction() && npc.getHitpoints() > 0;
    }

    /**
     * An NPC that never retreats for range: one dark-lured, or "combat:no-retreat" (an NPC content moves
     * about its arena, a raid boss teleported by its own specials).
     */
    private retreatExempt(): boolean {
        const npc = this.character.getAsNpc();
        return Number(npc.getAttribute("arceuus:dark-lure-until") ?? 0) > World.getProcessCycle()
            || npc.hasFlag("combat:no-retreat");
    }

    private shouldRetreat(method: CombatMethod): boolean {
        if (!this.character.isNpc()) return false;
        const npc = this.character.getAsNpc();
        if (this.retreatExempt()) return false;
        const coordinator = npc.getMovementCoordinator();
        if (coordinator.getCoordinateState() === CoordinateState.RETREATING) return true;

        const definition = npc.getCurrentDefinition();
        const spawn = npc.getSpawnPosition();
        const spawnDistance = npc.getLocation().getDistance(spawn);
        // A low-health retreat (chickens, unicorns) is confined to the max range.
        if (definition.doesRetreat() && spawnDistance >= definition.getCombatFollowDistance()) {
            coordinator.setCoordinateState(CoordinateState.RETREATING);
            return true;
        }

        const target = this.target;
        if (target == null) return false;
        // "combat:keep-target": content whose monsters never give up on their target (the Fight
        // Cave's waves).
        if (npc.hasFlag("combat:keep-target")) return false;
        // Instanced content owns its arena and its reset rules (Zulrah's phase moves, the raid
        // rooms): the open-world aggression range must not cut a scripted fight short.
        if (npc.getPrivateArea() != null) return false;

        // The leash is where the target stands, nothing else. The Wiki's aggression range (max
        // range + attack range, from the static spawn) "defines the outer limit of where the
        // player can stand and still be attacked by the NPC", the NPC itself may stand outside
        // it while the player is inside, and "Retreat mode is initiated by attacking an NPC from
        // outside the aggression range" (Aggressiveness, Retreat). Whether the target is still
        // fighting it, or can be reached at all (a safespot), does not matter: a safespotted NPC
        // keeps its target for as long as the target stands in range (#6297). The footprint
        // already extends `size - 1` north and east.
        // A target that walked out of range lets the NPC go home. Being attacked from out of range,
        // on the way or before, is a retreat away from the player instead (retreatReaction, #8831):
        // every recording of the step-away starts with such an attack, none with a target running off.
        if (this.isOutsideAggressionRange(target, method)) {
            coordinator.walkHomeOutOfRange();
            return true;
        }
        return false;
    }

    /**
     * Whether `target` stands outside this NPC's aggression range (max range + attack range, from the
     * spawn footprint; see shouldRetreat), measured for `method` (by default the NPC's own).
     */
    public isOutsideAggressionRange(target: Mobile, method: CombatMethod = CombatFactory.getMethod(this.character)): boolean {
        if (!this.character.isNpc()) return false;
        const npc = this.character.getAsNpc();
        const definition = npc.getCurrentDefinition();
        const aggressionRange = definition.getAggressionRange(method.aggressionReach?.(npc) ?? method.attackDistance(npc));
        const crossFloorRangedFight = method.type() !== CombatType.MELEE &&
            CrossFloor.canCross(npc.getLocation(), target.getLocation());
        const targetDistance = CombatRange.footprintDistance(
            npc.getSpawnPosition(),
            definition.getSize(),
            target.getLocation(),
            crossFloorRangedFight,
        );
        return targetDistance > aggressionRange;
    }

    /** An NPC that chases through the route finder instead of the naive one-checkpoint pursuit. */
    public static readonly SMART_PATHING_FLAG = "combat:smart-pathing";
    /** Attribute naming how close (footprint to footprint) an NPC walks in while attacking from range. */
    public static readonly CLOSE_IN_DISTANCE_ATTRIBUTE = "combat:close-in-distance";

    /** How near an NPC keeps walking in while it attacks from range, or null when it stands its ground. */
    private static closeInDistance(npc: Mobile): number | null {
        const distance = Number(npc.getAttribute?.(Combat.CLOSE_IN_DISTANCE_ATTRIBUTE));
        if (Number.isInteger(distance) && distance >= 1) return distance;
        return npc.hasFlag?.("combat:close-in") === true ? 1 : null;
    }

    /** The four steps an NPC over its target picks from, one at random each tick. */
    private static readonly STEP_OFF_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
        [-1, 0], [1, 0], [0, -1], [0, 1],
    ];

    /** The step an NPC over its target tries this tick: one of the four cardinal steps, at random. */
    public static pickStepOffDirection(): readonly [number, number] {
        return Combat.STEP_OFF_DIRECTIONS[Misc.getRandom(Combat.STEP_OFF_DIRECTIONS.length - 1)];
    }

    /**
     * An NPC over its target, whatever its size, picks one of the four cardinal directions at random each
     * tick and steps a tile that way if it can; if that step is blocked it stays put that tick. It doesn't
     * head for the nearest way out, so it can wander over the target for a while, and the target walking
     * doesn't stop it. rsprox, a live capture (revision 243) of a Jad (5x5) with the player under it: 106
     * steps over 118 ticks, all cardinal (W 33, N 27, S 24, E 22), 94 still over the player afterwards, 33
     * on ticks the player walked too, and the 12 ticks without a step all against the arena's edge. The same
     * in public captures: a gargoyle, 237/01143 t4058-4063 (E S W S N S over a player standing still), and a
     * moss giant, 227/00569 t50 (N, with W and S the nearer ways out). Methods that keep the NPC in place
     * (canStepOffOverlappingTarget) are bosses with their own rules.
     */
    private processNpcUnderTarget(state: CombatCycleState): void {
        state.skipPost = true;
        const movement = this.character.getMovementQueue();
        movement.reset();
        if (state.method.canStepOffOverlappingTarget(this.character) === false) return;
        // One that can't move (blocked, scripted, built into scenery) stays put and can't attack.
        if (!movement.getMobility().canMove() || movement.isMovementBlocked()) return;
        if (this.character.getAsNpc().isScriptedMovement() === true) return;
        if (this.character.hasFlag?.(CombatRange.BUILT_INTO_SCENERY_FLAG)) return;
        const direction = this.stepOffDirection(state.target);
        if (!direction) return;
        const [offsetX, offsetY] = direction;
        const step = this.character.getLocation().transform(offsetX, offsetY);
        // A large NPC's own footprint still covers the target mid-step, so the target alone doesn't block it.
        movement.ignoreOccupantThisCycle(state.target);
        if (!movement.canWalkTo(step)) {
            movement.ignoreOccupantThisCycle(null);
            return;
        }
        movement.setPursuitCheckpoint(step);
    }

    /**
     * The step this NPC tries off `target`, which stands under it, or null while that player holds it (red X).
     * Public for content that walks its own boss without an engine combat target (the Abyssal Sire).
     */
    public stepOffDirection(target: Mobile): readonly [number, number] | null {
        if (target.isPlayer() && Combat.holdsRedX(this.character.getAsNpc(), target.getAsPlayer())) return null;
        return Combat.pickStepOffDirection();
    }

    /**
     * Red X: an NPC over the player it fights stays put, instead of stepping off, while that player is
     * attempting an interaction and it is the NPC they last interacted with (Player.getLastInteractedNpc).
     * The interaction need not be with this NPC: a Take, an object, a walk to either, an attack. Wiki,
     * Red-X: "the monster in question will not attempt to pathfind to the player"; Jagex (Mod Kieren,
     * October 2022): only for "the NPC the player last interacted with", and "the code checks for any
     * interaction". Live captures (revision 243, size-3 black demons): the NPC last clicked stood on 461
     * of 465 such ticks where random steps against walls and other NPCs explain 136; another NPC last
     * clicked, 13 of 33 (chance 14); a walk click releases it on its tick, 8 of 66 (chance 10), and a
     * Take that has run on the next (with every way open it stepped off 10 times of 10). It holds while
     * walking to the item or object, 64 of 64 (chance 7). A click on another NPC, from afar and never
     * hit, moves the hold to it on its tick; an auto-retaliate tags the NPC too; the tag outlasts a
     * teleport.
     *
     * NPCs take their turns before players, and the players' clicks of the tick are acted on at their
     * own turns; live has the NPC see them already (it stands on the tick a Take is acted on, and steps
     * off on the next one). So the clicks still queued for the player decide first (the last NPC click
     * tags its NPC, the last click says walk or interaction), and failing any, what the player's earlier
     * turns left: a walk-to interaction, an attack or a follow.
     */
    private static holdsRedX(npc: NPC, player: Player): boolean {
        const queued = player.getSession()?.getQueuedWorldClick?.() ?? null;
        // As the dispatch tags it: an NPC click that doesn't get to its NPC keeps the last one.
        const tagged = queued?.npc ?? player.getLastInteractedNpc();
        if (tagged !== npc) return false;
        if (queued) return queued.kind === "interaction";
        return TaskManager.hasWalkToTask(player.getIndex())
            || player.getCombat().getTarget() != null
            || player.getFollowing() != null;
    }

    /**
     * Ends a player's combat with a target they have stopped trying to get to (NPCs are bounded by
     * their aggression range instead, see shouldRetreat). The player's give-up path in
     * postMovementProcess is skipped by an actor that cannot move (a stun, a placement, a
     * teleport in transit - `setBlockMovement`) and by a route whose step the mover rejects,
     * which keeps its checkpoint (`MovementQueue.process`), so the queue never empties; without
     * this deadline either side stays in combat with an unreachable target indefinitely.
     *
     * Progress is the gap closing - whoever is closing it - or a step the mover actually accepted
     * last cycle, which out of reach is the pursuit itself. A step counts because the mover is the
     * only one that knows whether the pursuit is still going: a target walked away at the same
     * speed holds the gap open forever on an open route, and live keeps chasing. What spends the
     * budget is the actor getting nowhere - frozen in place, or its step refused - which is how an
     * engagement stuck behind a wall or a crowd finally ends.
     *
     * @return true when the interaction was dropped, so this cycle does nothing else.
     */
    private giveUpUnreachableTarget(target: Mobile, generation: number): boolean {
        // NPCs have no deadline: one out of reach keeps trying for as long as its target stands in
        // its aggression range (shouldRetreat), however long it is stuck (#6297).
        if (this.character.isNpc()) {
            this.resetUnreachableTracking();
            return false;
        }
        const distance = this.character.getLocation().getDistance(target.getLocation());
        // The first cycle measured only records the starting gap; it is not progress.
        const closing = this.unreachableDistance >= 0 && distance < this.unreachableDistance;
        // Read before this cycle's movement: preMovementProcess runs after beginCycle() has
        // cleared didMoveThisCycle(), so the last cycle's step is the one in question.
        const stepping = this.character.getMovementQueue().didMovePreviousCycle();
        this.unreachableDistance = distance;
        this.unreachableCycles = closing || stepping ? 0 : this.unreachableCycles + 1;
        if (this.unreachableCycles < Combat.UNREACHABLE_GIVE_UP_CYCLES) {
            return false;
        }
        this.trace("bail=unreachableDeadline", target);
        if (this.character.isPlayer()) this.character.getAsPlayer().sendMessage("I can't reach that!");
        this.resetUnreachableTracking();
        this.cancelIfCurrent(target, generation);
        return true;
    }

    /** Every new engagement, and every actor with no engagement, starts with full patience. */
    private resetUnreachableTracking(): void {
        this.unreachableCycles = 0;
        this.unreachableDistance = -1;
    }

    private executeAttack(
        method: CombatMethod,
        target: Mobile,
        bypassDelay: boolean,
        generation: number,
        renew: boolean
    ): boolean {
        const cycle = World.getProcessCycle();
        const specialTraits = this.character && this.character.isPlayer()
            ? CombatSpecial.activeTraitsFor(this.character)
            : null;
        const specialMethod = this.character.isPlayer()
            ? this.character.getAsPlayer().getCombatSpecial()?.getCombatMethod()
            : null;
        const bypass = bypassDelay || (specialMethod === method && specialTraits?.bypassAttackDelay === true);
        const timing = this.attackTiming(method, target);
        if (!bypass && !timing.ignoreDelay && cycle < this.nextAttackCycle) {
            if (renew) this.renewInteraction(target, generation);
            return false;
        }

        const response = CombatFactory.canAttack(this.character, method, target, true, true);
        if (response !== CanAttackResponse.CAN_ATTACK) {
            this.trace(`attackDenied=${CanAttackResponse[response]}`, target);
            this.handleAttackDenied(response, target, generation);
            return false;
        }

        if (this.attacker == null) method.onCombatBegan(this.character, target);
        if (target.getCombat().getAttacker() == null) {
            CombatFactory.getMethod(target).onCombatBegan(target, this.character);
        }
        // The first real swing at an own superior in single-way combat (the cycle already accepted the permission and
        // the attack delay has elapsed): the monster attacking this player stops. Idempotent; nothing for any other target.
        if (this.character.isPlayer()) CombatFactory.releaseStandardAttackers(this.character, target);
        CombatFactory.interruptMonsterFight(this.character, target);
        CombatFactory.holdAggressor(this.character, target);
        if (!bypass && !timing.keepDelay) {
            const speed = PluginManager.emitAttackSpeed(this.character, target, method.type(),
                specialTraits?.attackSpeedTicks ?? method.attackSpeed(this.character));
            this.nextAttackCycle = cycle + Math.max(1, speed | 0);
            this.sendAttackTimer();
        } else if (!bypass && timing.minimumDelay > 0) {
            this.nextAttackCycle = Math.max(this.nextAttackCycle, cycle + (timing.minimumDelay | 0));
            this.sendAttackTimer();
        } else if (specialMethod === method && specialTraits?.bypassAttackDelay === true) {
            if (specialTraits.attackSpeedTicks != null) {
                // Quick Smash keeps a cooldown already running and leaves its own minimum delay.
                this.extendAttackDelay(PluginManager.emitAttackSpeed(this.character, target, method.type(),
                    specialTraits.attackSpeedTicks));
            } else {
                // Momentum Throw bypasses the old deadline but starts a full weapon cooldown.
                const speed = PluginManager.emitAttackSpeed(this.character, target, method.type(),
                    method.attackSpeed(this.character));
                this.nextAttackCycle = cycle + Math.max(1, speed | 0);
                this.sendAttackTimer();
            }
        }
        this.lastAttackTarget = target;
        this.lastSwingCycle = cycle;
        if (target.isPlayer?.()) this.lastPlayerSwingCycle = cycle;
        if (target.isPlayer?.()) Combat.of(target)?.noteRecordedIn(this);

        // The swing's own animation is what may stall the character; specials override start() and
        // perform it themselves - many through super.start() first - so the arm stays open across
        // the whole call, and the seq left standing when it returns is the one that is measured.
        this.expectAttackAnimation();
        PluginManager.emitCustomEvent("combat:attack-started", { attacker: this.character, target, method });
        method.start(this.character, target);
        if (this.character.isNpc() && target.isPlayer() && method.playsOwnAttackSound?.() !== true) {
            NpcCombatSounds.attack(this.character.getAsNpc(), target.getAsPlayer());
        }
        this.measureAnimationCycle = -1;
        const hits = method.hits(this.character, target);
        if (hits == null) {
            this.trace("hits=null", target);
            PluginManager.emitCustomEvent("combat:attack-finished", { attacker: this.character, target, method });
            return false;
        }
        this.trace(`hits=${hits.length} dmg=[${hits.map((h: any) => h?.getTotalDamage?.()).join(",")}]`, target);
        // A block animation of -1 means the target doesn't block (e.g. the Gemstone Crab). A target in
        // a content-held full stall (an agility obstacle, see `holdFullStall`) keeps its pose: the
        // block would replace the jump or crossing animation mid-run; the hit itself is unaffected.
        if (hits.length > 0 && method.type() === CombatType.MELEE && target.getBlockAnim() >= 0 && method.playsBlockAnimation?.() !== false &&
            !target.getCombat().isHeldStall()) {
            target.performAnimation(new Animation(target.getBlockAnim()));
        }
        for (const hit of hits) CombatFactory.addPendingHit(hit);
        if (hits.length === 0) this.holdTargetWithoutHit(target);
        const castHits: PendingHit[] = [...hits];

        // Area/footprint specials strike additional targets with the same method.
        const targeting = CombatSpecial.activeTargetingFor(this.character);
        if (targeting) {
            const resolved = SpecialAttackTargetingResolver.resolve(this.character, target, targeting);
            if (resolved.largeTargetExtraHit) {
                // Wiki: the large-target second hit has 25% reduced accuracy.
                const scale = targeting.largeTargetExtraHit?.accuracyMultiplier ?? 1;
                const extra = AccuracyFormulasDpsCalc.withAccuracyScale(scale, () => method.hits(this.character, target));
                if (extra) for (const hit of extra) { CombatFactory.addPendingHit(hit); castHits.push(hit); }
            } else {
                for (const secondary of resolved.secondaryTargets) {
                    const secondaryHits = method.hits(this.character, secondary);
                    if (secondaryHits) for (const hit of secondaryHits) { CombatFactory.addPendingHit(hit); castHits.push(hit); }
                }
            }
        }

        if (this.character.isPlayer() && method.type() === CombatType.MAGIC) this.noteSplashes(castHits);

        method.finished(this.character, target);
        // The swing has used the weapon, style and special it started with (animation, rolls,
        // xp): what it spent may now change the equipment (a weapon degrading on its last charge).
        PluginManager.emitCustomEvent("combat:attack-finished", { attacker: this.character, target, method });

        this.specialAttackQueued = false;
        if (this.character.isSpecialActivated()) {
            this.character.setSpecialActivated(false);
            if (this.character.isPlayer()) CombatSpecial.updateBar(this.character.getAsPlayer());
        }
        if (renew && this.target === target && this.generation === generation) {
            if (method.shouldRenew(this.character)) this.renewInteraction(target, generation);
            else this.cancelIfCurrent(target, generation);
        }
        return true;
    }

    /**
     * A monster's attack that strikes nothing itself (a Sulphur Nagua raising its weapon for the
     * prayer drain) is still an attack: Wiki (PJ timer) has the 8-tick single-way hold refreshed
     * by each one, so the player stays this monster's and another can't take them over while the
     * hit-less attack plays out (issue 6811). It only renews a hold this monster has or a free
     * target, or one an always-multi NPC holds (which never ties a player up, as the single-way
     * check says); a bystander never engages, as with its hits.
     */
    private holdTargetWithoutHit(target: Mobile): void {
        if (!this.character.isNpc() || !target.isPlayer()) return;
        if (this.character.hasFlag?.(CombatFactory.BYSTANDER_FLAG) === true) return;
        const holder = target.getCombat().getAttacker();
        const holds = holder != null && holder !== this.character && !(holder.isNpc() && holder.getAsNpc().isMultiCombat());
        if (holds) return;
        target.getCombat().setUnderAttack(this.character);
    }

    private renewInteraction(target: Mobile, generation: number): void {
        if (this.target !== target || this.generation !== generation) return;
        this.generation++;
        this.cycleState = null;
        this.faceTarget(target);
    }

    /**
     * Turns the fighter to its target, unless content holds its facing elsewhere with the
     * "combat:keep-facing" flag (Scurrius keeps facing the food pile he eats from).
     */
    private faceTarget(target: Mobile, clearFacePosition = false): void {
        if (this.character.hasFlag?.("combat:keep-facing") === true) return;
        if (clearFacePosition) this.character.setPositionToFace(null);
        this.character.setMobileInteraction(target);
    }

    /**
     * Denials that clear on their own: the single-combat gate stays closed only while
     * a delayed hit from the previous fight is still in flight. Pursuit continues and
     * the attack resumes once it lands - cancelling here throws the click away, which
     * is what made attacking a new npc feel unresponsive after a kill.
     *
     * A taken target (TARGET_IN_COMBAT) is not one, for an NPC either: it walks in and gives the
     * target up on arrival (walksInOnFoughtNpc) rather than waiting the other fight out.
     */
    private isTransientDenial(response: CanAttackResponse): boolean {
        return response === CanAttackResponse.ALREADY_UNDER_ATTACK ||
            response === CanAttackResponse.COMBAT_METHOD_NOT_ALLOWED;
    }

    /**
     * Single combat for a player attacking in melee an NPC someone else is fighting (live, and
     * LostCity player_combat.rs2): the player still walks in. The refusal is said by both
     * checks of the click tick (before and after its step), and again the tick after arrival, where the
     * attack ends. Ranged and magic are refused on the spot, as before (rsprox 2745 t4982).
     * An NPC whose player target another is fighting walks in the same way, untold, and gives the target
     * up the tick after it arrives, whatever its style: in reach at once it gives up at once (rsprox
     * capture rev 243, Edgeville Dungeon chaos druids, #6922: the druid the player switched from at tick
     * 192 kept walking after them, was beside them at 198 and gave up at 199). One that stops short without
     * reaching them gives up then.
     * True while the attacker keeps walking in.
     */
    private walksInOnFoughtNpc(
        permission: CanAttackResponse,
        target: Mobile,
        method: CombatMethod,
        steppedThisCycle = false,
        afterMovement = false
    ): boolean {
        const npcOnPlayer = this.character.isNpc() && target.isPlayer();
        const playerOnNpc = this.character.isPlayer() && target.isNpc() && method.type() === CombatType.MELEE;
        if (permission !== CanAttackResponse.TARGET_IN_COMBAT || !(npcOnPlayer || playerOnNpc)) {
            return false;
        }
        // In reach without having stepped there this cycle: the refusal ends it here.
        if (!steppedThisCycle && CombatRange.canReach(this.character, method, target)) return false;
        // An NPC that took no step this cycle and still can't reach (held back by its range from its spawn, or
        // blocked) is not walking in: it gives the target up too.
        if (npcOnPlayer) return !(afterMovement && !steppedThisCycle);
        const cycle = World.getProcessCycle();
        if (this.foughtNpcNoticeGeneration !== this.generation || this.foughtNpcNoticeCycle === cycle) {
            this.foughtNpcNoticeGeneration = this.generation;
            this.foughtNpcNoticeCycle = cycle;
            this.character.getAsPlayer().sendMessage("Someone else is fighting that.");
        }
        return true;
    }

    private cancelIfCurrent(target: Mobile, generation: number): void {
        if (this.target === target && this.generation === generation) this.reset();
    }

    private handleAttackDenied(
        response: CanAttackResponse,
        target: Mobile,
        generation: number
    ): void {
        const pluginMessage = CombatFactory.takePluginDenialMessage(this.character);
        if (this.target !== target || this.generation !== generation) return;
        const player = this.character.isPlayer() ? this.character.getAsPlayer() : null;
        switch (response) {
            case CanAttackResponse.CANT_ATTACK_IN_AREA:
                // A plugin's own refusal line (PluginCanAttackEvent.message), only on this attack.
                if (pluginMessage) player?.sendMessage(pluginMessage);
                break;
            case CanAttackResponse.COMBAT_METHOD_NOT_ALLOWED:
                // The weapon/spell is momentarily unusable (no ammo loaded, blowpipe
                // empty, spell unselected). Keep the target so re-equipping resumes;
                // the method itself owns any message and any hard reset.
                return;
            case CanAttackResponse.ALREADY_UNDER_ATTACK:
                // Once per interaction: this is re-checked twice a cycle while pursuing.
                if (this.deniedNoticeGeneration !== generation) {
                    this.deniedNoticeGeneration = generation;
                    // Spam in 1,108 of 1,115 recordings (e.g. 224/01445.txt:12961).
                    player?.getPacketSender().sendTypedMessage(ChatType.SPAM, "I'm already under attack.");
                }
                return;
            case CanAttackResponse.TARGET_IN_COMBAT:
                // An NPC is told nothing, but gives the taken target up too (isTransientDenial).
                if (!player) break;
                player.sendMessage(target.isPlayer()
                    ? `Someone else is already fighting ${target.getAsPlayer().getDisplayName()}.`
                    : "Someone else is fighting that.");
                break;
            case CanAttackResponse.LEVEL_DIFFERENCE_TOO_GREAT:
                // One game message on live (rsprox_transcripts/229/02787.txt).
                player?.sendMessage("Your level difference is too great!<br>You need to move deeper into the Wilderness.");
                break;
            case CanAttackResponse.NOT_ENOUGH_SPECIAL_ENERGY:
                if (player) {
                    player.sendMessage("You don't have enough power left.");
                    player.setSpecialActivated(false);
                    CombatSpecial.updateBar(player);
                }
                break;
            case CanAttackResponse.STUNNED:
                player?.sendMessage("You're currently stunned and cannot attack.");
                break;
            case CanAttackResponse.DUEL_NOT_STARTED_YET:
                player?.sendMessage("The fight has not yet begun.");
                break;
            case CanAttackResponse.DUEL_WRONG_OPPONENT:
                player?.sendMessage("This is not your opponent!");
                break;
            case CanAttackResponse.DUEL_MELEE_DISABLED:
                // The magic line is captured (rsprox 1591-1604); the other two are worded after it.
                player?.sendMessage("Melee has been turned off for this duel.");
                break;
            case CanAttackResponse.DUEL_RANGED_DISABLED:
                player?.sendMessage("Ranged has been turned off for this duel.");
                break;
            case CanAttackResponse.DUEL_MAGIC_DISABLED:
                player?.sendMessage("Magic has been turned off for this duel.");
                break;
            case CanAttackResponse.TARGET_IS_IMMUNE:
                player?.sendMessage("This npc is currently immune to attacks.");
                break;
        }
        // The refused cast ends with the attack; kept, it would turn the next Attack click into the same spell.
        this.setCastSpell(null);
        this.cancelIfCurrent(target, generation);
    }
}
