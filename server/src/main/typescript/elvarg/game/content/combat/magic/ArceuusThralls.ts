import { World } from "../../../World";
import { NPC } from "../../../entity/impl/npc/NPC";
import { Player } from "../../../entity/impl/player/Player";
import { Skill } from "../../../model/Skill";
import { HitDamage } from "../hit/HitDamage";
import { HitMask } from "../hit/HitMask";
import { CombatType } from "../CombatType";
import { Animation } from "../../../model/Animation";
import { Graphic } from "../../../model/Graphic";
import { CombatRange } from "../CombatRange";
import { PathFinder } from "../../../model/movement/path/PathFinder";
import { Task } from "../../../task/Task";
import { TaskManager } from "../../../task/TaskManager";
import { Location } from "../../../model/Location";
import { Misc } from "../../../../util/Misc";
import { PluginManager } from "../../../../plugins/PluginManager";
import { CacheDefinitions } from "../../../cache/CacheDefinitions";
import { Projectile } from "../../../model/Projectile";
import { RegionManager } from "../../../collision/RegionManager";
import { PrivateArea } from "../../../model/areas/impl/PrivateArea";
import { resolveChatHighlights } from "../../../../net/protocol/ClientProtocol";

const THRALL_KEY = "arceuus:thrall";
const THRALL_PURSUIT_KEY = "arceuus:thrall-pursuit";
/** The last NPC its owner personally landed a hit on, and the cycle that hit landed. */
const THRALL_OWNER_HIT_KEY = "arceuus:thrall-owner-hit";
/**
 * Live: a thrall fights the last target its owner personally hit, and only while that hit is
 * fresh. The owner clicking a far target does nothing until the owner's first hit lands - the
 * thrall does not even face the target before then - and clicking away does nothing either:
 * the thrall kept attacking long after (its facing updates stop at owner-last-hit+15 across
 * three measured stops, its 4-tick attack cadence landing through +12/+13 and skipping its
 * first due tick past +15). A fresh owner hit re-engages it at once, the resumed attack in the
 * tick that hit landed. A thrall's own hit is credited to the owner but does not re-arm this
 * window, or it would never stand down.
 */
const THRALL_ENGAGE_TICKS = 15;
const THRALL_TIERS: Record<number, string> = { 2: "lesser", 4: "superior", 6: "greater" };
/**
 * Live: "You resurrect a greater ghostly thrall." five ticks after the cast every time, and
 * "Your greater ghostly thrall returns to the grave." (skeletal and zombified the same) the tick
 * after a thrall that ran out is removed (three expiries), or in the cast tick when a recast
 * replaces a live one.
 */
const THRALL_RESURRECT_MESSAGE_TICKS = 5;
/**
 * Live counts the Wiki's "1 tick per current Magic level" from three ticks after the cast, so the
 * thrall is removed at cast + level + 3: Magic 99 gives t437->t539 with its grave line at t540,
 * Magic 104 t845->t952 and Magic 106 t1782->t1891 (public recordings 227/1000456 and
 * 227/1000586). The Wiki pages state a flat "1 tick per level" and say nothing about a rise, so
 * this is a recorded difference and docs/arceuus-thralls.md records it as one. It applies to the
 * level's ticks only: the summon stays 5 ticks from its resurrect line at every level.
 */
const THRALL_RISE_TICKS = 3;
/**
 * Live's spellbook state: arceuus_resurrection_cooldown (12290) goes up with the cast and down
 * at cast+17 (10.2 s), arceuus_resurrection_active (12413) goes up with the resurrect message
 * and down wherever the thrall's grave line lands - at a natural expiry and at the cast that
 * replaces it alike. BuffTimers owns both varbits and needs nothing sent from here: the cooldown
 * it reads off the spell's own `arceuus:thrall-until` (Spell), which already ends at cast+17, and
 * the active state off THRALL_RISEN_KEY, which this module sets and clears at those two moments.
 * Sending them from here as well would give each varbit two writers, and the panel would then
 * take whichever arrived first - the cast tick rather than the +5 resurrect line.
 * arceuus_resurrection_used (12412) is left alone: its value went 6, 7, 8 and down to 7 on a
 * recast, so no capture pins its meaning yet.
 */
const THRALL_RISEN_KEY = "arceuus:thrall-risen";
/** Live's end sound with every grave line, expiry and recast alike. */
const THRALL_END_SOUND = 5054;
/**
 * Live's travel projectiles land 10 client cycles per tile out (the ghost's magic endtime ran
 * 25-75 at footprint distance 1-6, the skeleton's ranged 72-112 at 0-5), so the hitsplat lands a
 * tick or two after the attack for the ghost and a tick or two later still for the skeleton. The
 * starts and heights are each spell's own (ArceuusSpells). Live's endtimes step in fives, not
 * tens, so a flight to a given tile can be up to 5 cycles shorter or longer than this model.
 */
const THRALL_TRAVEL_END_HEIGHT = 124;
const THRALL_TRAVEL_CYCLES_PER_TILE = 10;
/** Live's attack interval, every 4 ticks, holding through a whole fight. */
const THRALL_ATTACK_COOLDOWN = 4;
/** Each live thrall's display name ("greater ghostly thrall"), for its grave line when it is replaced. */
const THRALL_NAMES = new WeakMap<NPC, string>();

function sendThrallMessage(player: Player, text: string): void {
    const varbit = CacheDefinitions.getVarbitId("chatbox_transparency");
    const transparent = varbit != null && player.getPacketSender().getVarbit(varbit) === 1;
    player.sendMessage(resolveChatHighlights(`@mes_hl_mag@${text}</col>`, transparent));
}

/**
 * Ticks after the attack at which the travel hit's splat lands: the projectile's endtime
 * rounded to the tick boundary it lands on, calibrated on the measured offsets - magic (start
 * 15) +1 at footprint 1-2 and +2 farther out, ranged (start 57) +2/+3. Rounded, not ceil'd as
 * `Projectile.arrivalTicks` does: ceil puts the ghost's splat 2 ticks out where live lands it in
 * 1, and a floor lands it in the attack's own tick at close range.
 */
function thrallTravelLandingTicks(thrall: NPC, target: NPC, start: number): number {
    const flight = Projectile.flightDistance(
        Projectile.centreOf(thrall),
        target.getLocation(),
        target,
    );
    return Math.max(1, Math.round((start + flight * THRALL_TRAVEL_CYCLES_PER_TILE) / 30));
}

/** The largest NPC footprint's base can sit this far from a tile it still covers. */
const THRALL_FOOTPRINT_SCAN = 6;

/**
 * Whether a thrall can rise on `tile`: no collision blocks it and no mobile already stands on it
 * (a body covers its own footprint). Live raises the thrall on one of the eight tiles beside the
 * caster and never on a tile something else occupies.
 */
function isFreeTile(tile: Location, area: PrivateArea | null): boolean {
    if (RegionManager.blocked(tile, area)) return false;
    const x = tile.getX();
    const y = tile.getY();
    for (const npc of World.getNpcsNear(tile, THRALL_FOOTPRINT_SCAN, area)) {
        const at = npc.getLocation();
        const size = Math.max(1, npc.getSize());
        if (x >= at.getX() && x < at.getX() + size && y >= at.getY() && y < at.getY() + size) return false;
    }
    for (const other of World.getPlayers()) {
        const at = other.getLocation();
        if (at.getZ() === tile.getZ() && at.getX() === x && at.getY() === y) return false;
    }
    return true;
}

export class ArceuusThralls {
    /**
     * Removes the owner's thrall with no grave line: on a death live deletes it in the respawn tick and never
     * says it returned to the grave (rsprox 227/910489.txt t6508, thrall 10880 summoned at t6505).
     */
    public static dismiss(player: Player): void {
        const thrall = player.getAttribute(THRALL_KEY) as NPC | null;
        if (!thrall) return;
        player.setAttribute(THRALL_KEY, null);
        // No capture covers a death, but the thrall is gone and its spellbook state with it: leaving
        // the active varbit up would light the spell until the next login.
        player.setAttribute(THRALL_RISEN_KEY, null);
        if (thrall.isRegistered?.()) World.getRemoveNPCQueue().push(thrall);
    }

    /**
     * Content may refuse a thrall where none can rise (`magic:can-resurrect-thrall`: the Prifddinas rabbit's
     * cave, "You can't resurrect a thrall here."). Asked before the cast, so a refusal costs nothing and
     * starts no cooldown (as captured: repeated casts there each gave only the message).
     */
    public static refusal(player: Player): string | null {
        const request = { player, refusal: null as string | null };
        PluginManager.emitCustomEvent("magic:can-resurrect-thrall", request);
        return request.refusal;
    }

    /** An NPC no thrall turns to: its owner's hits on it do not change the thrall's target. */
    public static readonly IGNORED_TARGET_FLAG = "combat:thralls-ignore";

    /**
     * `player` personally landed a hit on `target` (a thrall's own hit is credited to the
     * owner but is not the owner's, so HitQueue does not call this for one). The owner's
     * thrall fights this target for as long as that hit stays fresh: see THRALL_ENGAGE_TICKS.
     * A player with no thrall has nothing to arm, so their hits cost only this check.
     */
    public static noteOwnerHit(player: Player, target: NPC): void {
        if (player.getAttribute(THRALL_KEY) == null) return;
        // A hit on one of these leaves the thrall with the target it had: it never turns to them.
        if (target.hasFlag?.(ArceuusThralls.IGNORED_TARGET_FLAG)) return;
        player.setAttribute(THRALL_OWNER_HIT_KEY, { npc: target, cycle: World.getProcessCycle() });
    }

    /** `spawn` is the thrall's rising and attacking: its rise animation, the graphic it appears with, its
     * per-kind attack animation, style and travel projectile, and its name's kind word. */
    public static summon(player: Player, npcId: number, prayerCost: number, maxHit: number, attackDistance: number,
        spawn?: { rise: number; impact: number; kind?: string; attack?: number; style?: CombatType; travel?: { id: number; start: number; startHeight: number } },
        castSound?: number): void {
        PluginManager.emitCustomEvent("magic:thrall-summoned", { player, npcId, prayerCost });
        const previous = player.getAttribute(THRALL_KEY) as NPC | null;
        if (previous?.isRegistered()) {
            const previousName = THRALL_NAMES.get(previous);
            if (previousName) {
                sendThrallMessage(player, `Your ${previousName} returns to the grave.`);
                player.getPacketSender().sendSoundEffect(THRALL_END_SOUND, 1, 0, 255);
            }
            // Live clears the spellbook's active state with the replaced thrall's grave line, in this
            // cast's own tick (the new summon lights it again at its resurrect message).
            player.setAttribute(THRALL_RISEN_KEY, null);
            World.getRemoveNPCQueue().push(previous);
        }

        player.getSkillManager().decreaseCurrentLevel(
            Skill.PRAYER,
            prayerCost,
            0,
        );
        if (castSound != null) player.getPacketSender().sendSoundEffect(castSound, 1, 0, 255);
        // Live raises the thrall on a free tile beside the caster, any of the eight (24 summons
        // across two recordings spread over N, S, E, W and all four diagonals, never the caster's
        // own tile); the caster's tile only when none is free.
        const casterTile = player.getLocation();
        const area = player.getPrivateArea?.() ?? null;
        const free = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]
            .map(([x, y]) => casterTile.transform(x, y))
            .filter(tile => isFreeTile(tile, area));
        const thrall = NPC.create(npcId, free.length > 0 ? free[Misc.getRandom(free.length - 1)] : casterTile.clone());
        thrall.setOwner(player);
        // Ours: no recording shows what stops a thrall, so it keeps passing NPCs and players.
        thrall.setFlag(NPC.WALK_THROUGH_ENTITIES_FLAG);
        // The thrall keeps facing its target at any range, as an NPC whose attacks a task
        // drives: without this, NPC.process resets a stationary thrall's interaction (its
        // target sits outside NPC_INTERACT_RADIUS 2) and it falls back to its spawn facing.
        thrall.setFlag("interaction:keep");
        thrall.setUntargetable(true);
        (thrall as any).__skipDefaultRespawn = true;
        // A thrall raised inside an instance joins it, like every NPC an instance spawns
        // (Yama's own Domain.Yama spawn): sync only shows a player the NPCs of their
        // private area, and the instance sweeps only the entities it owns at teardown.
        if (area) area.add(thrall);
        player.setAttribute(THRALL_KEY, thrall);
        // A fresh thrall starts stood down: only a hit landed after the summon engages it, so a
        // monster the owner was fighting before the cast does not pull it in on arrival.
        player.setAttribute(THRALL_OWNER_HIT_KEY, null);
        World.getAddNPCQueue().push(thrall);

        // The event carries the level-derived ticks alone: the Master Combat Achievement reward
        // doubles those, and the rise offset below is not part of the Wiki's "1 tick per level".
        const duration = { player, ticks: player.getSkillManager().getCurrentLevel(Skill.MAGIC) };
        PluginManager.emitCustomEvent("magic:thrall-duration", duration);
        let ticks = duration.ticks + THRALL_RISE_TICKS;
        // The summon tick itself: the first attack is due four ticks out (live: add+4/5).
        let lastAttackCycle = World.getProcessCycle();
        let elapsed = 0;
        let risen = false;
        const tier = THRALL_TIERS[prayerCost];
        // Ours: the lesser and superior names follow the captured greater ones.
        const name = tier && spawn?.kind ? `${tier} ${spawn.kind} thrall` : null;
        if (name) THRALL_NAMES.set(thrall, name);
        let graveDue = false;
        TaskManager.submit(new class extends Task {
            constructor() { super(1); }
            execute(): void {
                if (graveDue) {
                    if (player.isRegistered()) {
                        sendThrallMessage(player, `Your ${name} returns to the grave.`);
                        player.getPacketSender().sendSoundEffect(THRALL_END_SOUND, 1, 0, 255);
                        player.setAttribute(THRALL_RISEN_KEY, null);
                    }
                    this.stop();
                    return;
                }
                const expired = player.getAttribute(THRALL_KEY) === thrall && player.isRegistered() && --ticks <= 0;
                if (player.getAttribute(THRALL_KEY) !== thrall || !player.isRegistered() || expired) {
                    if (thrall.isRegistered() && !World.getRemoveNPCQueue().includes(thrall)) World.getRemoveNPCQueue().push(thrall);
                    if (player.getAttribute(THRALL_KEY) === thrall) player.setAttribute(THRALL_KEY, null);
                    // Live's grave line for a thrall that ran out comes the tick after its removal.
                    if (expired && name) { graveDue = true; return; }
                    this.stop();
                    return;
                }
                if (++elapsed === THRALL_RESURRECT_MESSAGE_TICKS) {
                    if (name) sendThrallMessage(player, `You resurrect a ${name}.`);
                    player.setAttribute(THRALL_RISEN_KEY, true);
                }
                if (!thrall.isRegistered()) return;
                if (!risen) {
                    // The rise animation and impact graphic ride the first update after the add
                    // (performed before registration, the add packet drops them), while the
                    // thrall already fights: live's first attack is add+4/5, rise still playing.
                    risen = true;
                    if (spawn) {
                        thrall.performAnimation(new Animation(spawn.rise));
                        thrall.performGraphic(new Graphic(spawn.impact));
                    }
                }
                // Live's thrall only ever moves to reach its target: it does not follow its
                // owner at all, and it fights only while the owner's own hits on that target
                // are fresh (THRALL_ENGAGE_TICKS). Before the owner's first hit it does
                // nothing - not even facing the target - and once the window closes it
                // stands down where it is, facing and all, until the owner hits again.
                const ownerHit = player.getAttribute(THRALL_OWNER_HIT_KEY) as { npc: NPC; cycle: number } | null;
                const target = ownerHit?.npc ?? null;
                const engaged = ownerHit != null && World.getProcessCycle() - ownerHit.cycle <= THRALL_ENGAGE_TICKS
                    && target != null && target.isNpc() && target.isRegistered()
                    && !target.isUntargetable() && target.getHitpoints() > 0;
                if (!engaged) {
                    thrall.setMobileInteraction(null);
                    if (thrall.getAttribute(THRALL_PURSUIT_KEY) != null) {
                        thrall.getMovementQueue().reset();
                        thrall.setAttribute(THRALL_PURSUIT_KEY, null);
                    }
                    return;
                }
                if (thrall.getInteractingMobile() !== target) thrall.setMobileInteraction(target);

                if (thrall.calculateDistance(target) > attackDistance) {
                    const destination = CombatRange.rangedDestination(thrall, target, attackDistance);
                    const previousDestination = thrall.getAttribute(THRALL_PURSUIT_KEY) as Location | null;
                    if (!previousDestination?.equals(destination)) {
                        PathFinder.calculateGroundItemRoute(thrall, destination);
                        thrall.setAttribute(THRALL_PURSUIT_KEY, destination);
                    }
                    return;
                }
                if (thrall.getAttribute(THRALL_PURSUIT_KEY) != null) {
                    thrall.getMovementQueue().reset();
                    thrall.setAttribute(THRALL_PURSUIT_KEY, null);
                }

                // Live's cadence is "four ticks since the last attack", not a phase: the
                // first attack of a summon comes at add+4/5, and one disengaged for a while
                // attacks at once on the owner's next hit instead of waiting for a cadence slot.
                if (World.getProcessCycle() - lastAttackCycle >= THRALL_ATTACK_COOLDOWN) {
                    lastAttackCycle = World.getProcessCycle();
                    thrall.performAnimation(new Animation(spawn?.attack ?? thrall.getAttackAnim()));
                    // Content may cancel the attack's damage (a monster thralls can't hurt): the thrall still attacks,
                    // but no hit is queued. Its hit skips the hit-modify hooks, so this is where such immunity goes.
                    const attack = { player, thrall, target, cancelled: false };
                    PluginManager.emitCustomEvent("magic:thrall-attack", attack);
                    if (attack.cancelled === true) return;
                    // Content may raise each attack's max hit (a league fragment), as for the duration.
                    const max = { player, thrall, target, maxHit };
                    PluginManager.emitCustomEvent("magic:thrall-max-hit", max);
                    const hit = new HitDamage(Misc.getRandom(Math.max(0, Math.floor(Number(max.maxHit) || 0))), HitMask.RED).setSource(player).setOrigin("thrall").setAttackStyle(spawn?.style)
                        .onApplied(damage => target.getCombat().addDamage(player, damage));
                    if (!(target.isNpc() && target.getAsNpc().isTakingNoDamage?.())) hit.markCounted();
                    const travel = spawn?.travel;
                    // Live's hitsplat lands with the shot (the ghost's magic +1 close / +2
                    // farther, the skeleton's ranged +2/+3), and a melee swing's lands the
                    // tick after it (+1). A floor here put the ghost's splat in the attack's
                    // own tick: its 15-cycle start reads as one tick, not zero.
                    const landing = travel == null ? 1 : thrallTravelLandingTicks(thrall, target, travel.start);
                    if (travel != null) {
                        Projectile.createProjectile(thrall, target, travel.id, travel.start,
                            travel.start + Projectile.flightDistance(Projectile.centreOf(thrall), target.getLocation(), target) * THRALL_TRAVEL_CYCLES_PER_TILE,
                            travel.startHeight, THRALL_TRAVEL_END_HEIGHT).sendProjectile();
                    }
                    const sameFight = target.getCombat().sameFight();
                    TaskManager.submit(new class extends Task {
                        constructor() { super(landing, false); }
                        execute(): void {
                            this.stop();
                            // The validity `HitQueue.process` applies when it lands a pending hit, because
                            // this one was queued before those checks could see it: the target may have
                            // died or turned untargetable while the shot flew (a burrow, a phase change),
                            // and a thrall does not outlive its caster - a dead or logged-out owner lands
                            // nothing, as their own pending hits stop landing. `dropHitsFrom` cannot reach
                            // a hit that has not been queued yet, so it is checked here instead.
                            if (!sameFight() || target.getHitpoints() <= 0 || target.isUntargetable()) return;
                            if (!player.isRegistered() || player.getHitpoints() <= 0) return;
                            target.getCombat().getHitQueue().addPendingDamage([hit]);
                        }
                    });
                }
            }
        });
    }
}
