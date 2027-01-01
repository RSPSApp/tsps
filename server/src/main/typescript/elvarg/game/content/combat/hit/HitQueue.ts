import { CombatFactory } from "../CombatFactory";
import { CombatType } from "../CombatType";
import { PluginManager } from "../../../../plugins/PluginManager";
import type { Mobile } from "../../../entity/impl/Mobile";
import { World } from "../../../World";
import { HitDamage } from "./HitDamage";
import { HitMask } from "./HitMask";
import { PendingHit } from "./PendingHit";

type ScheduledHit = { hit: PendingHit; revealCycle: number };

/** Schedules combat impacts against an absolute world tick. */
export class HitQueue {
    private static readonly active = new Set<HitQueue>();
    private readonly pendingHits: ScheduledHit[] = [];
    private readonly pendingDamage: HitDamage[] = [];
    private lastProcessedCycle = -1;
    private lastAppliedHit: HitDamage | null = null;
    private poisonSplats = 0;
    private incomingGeneration = 0;
    /** Until this world cycle, hits coming in wait rather than land (holdIncomingFor). */
    private heldUntil = -1;
    /** Until this world cycle, the owner's own damage waits too (holdIncomingFor). */
    private ownHeldUntil = -1;

    constructor(private readonly character: Mobile) {}

    /**
     * Holds the hits coming in to the owner for `ticks` ticks from now, then lands them together,
     * as an animation stall does for a player. For content where a target briefly can't be hit but
     * what is already on its way still lands later (Zulrah diving: rsprox, they land 6 ticks after).
     * `ownDamage` holds the owner's own damage as well, as a delay holds a player's
     * queues (osrs-docs: Queues).
     */
    holdIncomingFor(ticks: number, { ownDamage = false }: { ownDamage?: boolean } = {}): void {
        const until = World.getProcessCycle() + Math.max(0, ticks | 0);
        this.heldUntil = Math.max(this.heldUntil, until);
        if (ownDamage) this.ownHeldUntil = Math.max(this.ownHeldUntil, until);
        if (this.hasPendingWork()) HitQueue.active.add(this);
    }

    /** Ends a hold from holdIncomingFor early. */
    releaseIncomingHold(): void {
        this.heldUntil = -1;
        this.ownHeldUntil = -1;
    }

    /**
     * Catch-all for entities that did not take a turn this cycle - inactive NPCs and
     * bots skipped by the process stride. Anything that did take a turn has already
     * drained at the top of it and is filtered out by the cycle guard.
     */
    static processAll(currentCycle: number): void {
        for (const queue of this.active) queue.process(currentCycle);
    }

    /**
     * Applies every impact due on or before `currentCycle`. Called at the start of the
     * owner's own turn, so a lethal hit lands before that entity gets to act - this is
     * how LostCity orders it (processQueues runs ahead of processInteraction) and it is
     * what stops a mob that is already dead from getting one last swing in.
     */
    process(currentCycle: number): void {
        if (this.lastProcessedCycle === currentCycle) {
            return;
        }
        this.lastProcessedCycle = currentCycle;
        const character = this.character;
        if (!character.isRegistered() || character.getHitpoints() <= 0) {
            this.pendingHits.length = 0;
            this.pendingDamage.length = 0;
            HitQueue.active.delete(this);
            return;
        }

        // NPC attacks queued before this turn read the protection prayer now, after this tick's
        // clicks (CombatFactory.addPendingHit), whenever they land; held or not.
        for (const { hit } of this.pendingHits) CombatFactory.applyProtectionPrayer(hit);

        // Wiki: Animation stall. A full stall queues hits up on the player and delivers them only
        // once the action completes. The hold is read here, at impact, rather than when the hit was
        // queued: a shot already in the air when the swing starts must still wait for it, and
        // content that stops the animation early has to release the hits it was holding on that
        // tick rather than on the deadline the stall once had. Only players stall, so an NPC's hits
        // keep landing on the dot - and an NPC's Combat has nothing to ask.
        const hold = Math.max(
            this.heldUntil,
            this.character.isPlayer() ? this.character.getCombat().getIncomingHitCycle() : -1,
        );
        const stalled = hold > currentCycle;
        if (stalled) {
            // A held hit still keeps its target from logging out (Combat.markHeldHit), as a landed one would.
            for (const { hit, revealCycle } of this.pendingHits) {
                if (revealCycle > currentCycle) break;
                const attacker = hit.getAttacker();
                if (hit.getTarget() === character && attacker != null && attacker !== character &&
                    attacker.hasFlag?.(CombatFactory.BYSTANDER_FLAG) !== true) {
                    character.getCombat().markHeldHit(attacker);
                }
            }
            // So does a player's explosion or lightning bolt (HitDamage.markAttack).
            for (const damage of this.pendingDamage) {
                if (HitQueue.incomingFromOther(damage, character) && damage.getSource()!.isPlayer?.() === true && damage.countsAsAttack()) {
                    character.getCombat().markHeldHit(damage.getSource(), true);
                }
            }
        }
        while (
            !stalled &&
            this.pendingHits.length > 0 &&
            this.pendingHits[0].revealCycle <= currentCycle
        ) {
            const { hit } = this.pendingHits.shift()!;
            if (
                hit.getTarget() === character &&
                hit.getAttacker()?.isRegistered() &&
                hit.getAttacker()?.getHitpoints() > 0 &&
                !character.isUntargetable()
            ) {
                CombatFactory.executeHit(hit);
            }
        }

        // Every hit due this tick lands this tick. Once the owner is dead the rest
        // still show, as 0s - decrementHealth never takes hitpoints below zero.
        //
        // A multi-hit special's later splats never reach pendingHits at all: CombatFactory
        // .applyResolvedHitDamage schedules each one past its hit's own delay straight into this
        // list (dragon claws' Slice and Dice lands two, then two more a tick later), so the stall
        // holds them too - Wiki: Animation stall queues the hits coming in to the player.
        //
        // Only what is coming in waits, unless the hold covers the owner's own damage too
        // (holdIncomingFor's ownDamage). Damage the owner took on itself - a recoil ring, a bolt's
        // cost, its poison - is not an incoming hit, so it still lands on its own tick wherever it
        // sits in the list; breaking the drain at the first held splat would hand the owner a free
        // tick of self-damage every time a proc queued up behind a delayed special. The held
        // entries are put back as a block, so the chain keeps the order the client shows it in.
        this.drainDamage(currentCycle, stalled);
    }

    /** Damage another combatant landed on the owner, not damage the owner took on itself. */
    private static incomingFromOther(damage: HitDamage, owner: Mobile): boolean {
        const source = damage.getSource();
        return source != null && source !== owner;
    }

    /** Whether the owner's queue has already been drained this cycle (its turn has passed). */
    hasProcessed(cycle: number): boolean {
        return this.lastProcessedCycle === cycle;
    }

    /**
     * Drains `pendingDamage` queued after this entity's turn already processed `currentCycle`
     * (e.g. an area-scheduled projectile landing in `AreaManager.process`), so the splat lands
     * on the impact tick rather than waiting for the next cycle.
     */
    landDueNow(currentCycle: number): void {
        if (this.lastProcessedCycle !== currentCycle || this.pendingDamage.length === 0) {
            return;
        }
        const character = this.character;
        if (!character.isRegistered() || character.getHitpoints() <= 0) {
            this.pendingDamage.length = 0;
            if (!this.hasPendingWork()) HitQueue.active.delete(this);
            return;
        }
        const hold = Math.max(
            this.heldUntil,
            character.isPlayer() ? character.getCombat().getIncomingHitCycle() : -1
        );
        this.drainDamage(currentCycle, hold > currentCycle);
    }

    /**
     * The ordinary attacks due with the hit now landing no longer land: for a hit that puts its target out of reach,
     * as `process` skips an attack whose target already is. Damage queued by itself still lands, and so does the rest
     * of an attack that began earlier (dragon claws' last two splats).
     */
    dropDueAttacks(): void {
        for (const damage of this.pendingDamage) {
            if (!damage.hasAttackBegun()) damage.dropAttack();
        }
    }

    private drainDamage(currentCycle: number, stalled: boolean): void {
        const character = this.character;
        const held: HitDamage[] = [];
        const generation = this.incomingGeneration;
        const ownHeld = this.ownHeldUntil > currentCycle;
        while (this.pendingDamage.length > 0) {
            const damage = this.pendingDamage.shift()!;
            // Something it set off ended its attack (HitDamage.dropAttack, dropDueAttacks).
            if (damage.isDropped()) continue;
            if (ownHeld || (stalled && HitQueue.incomingFromOther(damage, character))) {
                held.push(damage);
                continue;
            }
            damage.markLanded();
            const applied = this.applyDamage(damage);
            if (!damage.isUnseen()) character.addTickHit(applied);
        }
        // clearIncoming ran while the drain was going (a phoenix necklace fired): the held hits were
        // incoming too, so they go with it.
        if (held.length > 0 && generation === this.incomingGeneration) {
            this.pendingDamage.unshift(...held);
        }
        if (!this.hasPendingWork()) HitQueue.active.delete(this);
    }

    /** Takes a hit off the owner's hitpoints, then runs effects that react to the result. */
    private applyDamage(hit: HitDamage): HitDamage {
        const applied = this.character.decrementHealth(hit);
        if (applied.getDamage() > 0 || this.character.getHitpoints() > 0) {
            this.lastAppliedHit = applied;
            // A player who dealt it is recorded like a damage-map entry, so that leaving the world clears it (a miss or a
            // rebound is not in the damage map).
            const source = applied.getSource();
            if (source && source !== this.character && source.isPlayer()) {
                source.getCombat().noteRecordedIn(this.character.getCombat());
                // The player personally landed this hit: their thrall fights this target while the
                // hit is fresh (`ArceuusThralls.noteOwnerHit` ignores a player with no thrall). A
                // thrall's own hit carries the owner as its source but is not the owner's, and must
                // not re-arm the owner's engagement; nor is a rebound the owner's attack, though
                // it carries them as its source.
                if (hit.getOrigin() !== "thrall" && !hit.isReflected() && this.character.isNpc())
                    require("../magic/ArceuusThralls").ArceuusThralls.noteOwnerHit(source, this.character.getAsNpc());
            }
        }
        if (applied.getHitmask() === HitMask.GREEN && applied.getDamage() > 0) this.poisonSplats++;
        // An ordinary attack marked its target as it resolved (CombatFactory.executeHit); this is the rest of an NPC's hits.
        if (this.character.isPlayer() && hit.countsAsAttack() && hit.getSource()?.hasFlag?.(CombatFactory.BYSTANDER_FLAG) !== true) {
            this.character.getCombat().markHeldHit(hit.getSource(), true);
        }
        hit.notifyApplied(applied.getHealthLost());
        if (hit.isReflected() && applied.getHealthLost() > 0) {
            // "combat:reflected-damage" { target, source, hit, taken }: a rebound that cost its target
            // health. Reflections skip the resolved-hit hooks, so this is where they land.
            PluginManager.emitCustomEvent("combat:reflected-damage",
                { target: this.character, source: hit.getSource(), hit: applied, taken: applied.getHealthLost() });
        }
        CombatFactory.handleRedemption(this.character);
        return applied;
    }

    /** How many poison-type (green) splats with damage have landed; it only grows. */
    getPoisonSplatCount(): number {
        return this.poisonSplats;
    }

    /** The last hit taken; after a death it is the killing blow. */
    getLastAppliedHit(): HitDamage | null {
        return this.lastAppliedHit;
    }

    /**
     * `source` left the world: the last hit taken stops naming it, so it is not kept in memory. The hit
     * itself stays (damage, hitmask, reflected): a death read a few ticks later still sees the killing blow.
     */
    forgetSource(source: Mobile): void {
        if (this.lastAppliedHit?.getSource() === source) this.lastAppliedHit = this.lastAppliedHit.withoutSource();
    }

    /** Queues a hit for the cycle it comes due on; process() is what decides whether it waits. */
    addPendingHit(hit: PendingHit, revealCycle: number): void {
        const scheduled = { hit, revealCycle: Math.max(0, revealCycle | 0) };
        let index = this.pendingHits.length;
        while (index > 0 && this.pendingHits[index - 1].revealCycle > scheduled.revealCycle) index--;
        this.pendingHits.splice(index, 0, scheduled);
        HitQueue.active.add(this);
    }

    addPendingDamage(hits: HitDamage[]): void {
        for (const hit of hits) if (hit != null) this.pendingDamage.push(hit);
        if (hits.length > 0) HitQueue.active.add(this);
    }

    clear(): void {
        this.incomingGeneration++;
        this.pendingHits.length = 0;
        this.pendingDamage.length = 0;
        HitQueue.active.delete(this);
    }

    /**
     * Drops what is still on its way in from other combatants - delayed hits, the rest of a
     * multi-hit special - and keeps the owner's own pending damage (poison, recoil).
     */
    clearIncoming(): void {
        this.incomingGeneration++;
        this.pendingHits.length = 0;
        for (let i = this.pendingDamage.length - 1; i >= 0; i--) {
            if (HitQueue.incomingFromOther(this.pendingDamage[i], this.character)) this.pendingDamage.splice(i, 1);
        }
        if (!this.hasPendingWork()) HitQueue.active.delete(this);
    }

    /** Changes every time clear or clearIncoming runs; deferred hits compare it to know they were cancelled. */
    getIncomingGeneration(): number {
        return this.incomingGeneration;
    }

    /**
     * Drops the hits `attacker` still has on their way to anyone. Called when it dies: process()
     * already drops them while it is dead, so this keeps a hit launched before the death from
     * landing - and crediting - after a respawn of the same object.
     */
    static dropHitsFrom(attacker: Mobile): void {
        for (const queue of [...this.active]) {
            const hits = queue.pendingHits;
            for (let i = hits.length - 1; i >= 0; i--) {
                if (hits[i].hit.getAttacker() === attacker) hits.splice(i, 1);
            }
            if (!queue.hasPendingWork()) this.active.delete(queue);
        }
    }

    hasPendingWork(): boolean {
        return this.pendingHits.length > 0 || this.pendingDamage.length > 0;
    }

    /** Whether another player's hit is on its way to the owner: queued, not landed yet. */
    hasIncomingPlayerHit(): boolean {
        return this.pendingHits.some(({ hit }) => hit.getAttacker()?.isPlayer?.() === true && hit.getAttacker() !== this.character);
    }

    /** Whether this exact hit is still queued, independent of other hits from its attacker. */
    hasPendingHit(hit: PendingHit): boolean {
        return this.pendingHits.some((entry) => entry.hit === hit);
    }

    hasPendingHitFrom(attacker: Mobile): boolean {
        return this.pendingHits.some(({ hit }) => hit.getAttacker() === attacker);
    }

    /** The hits from `attacker` still on their way to this character (rolled when they were cast or swung). */
    getPendingHitsFrom(attacker: Mobile): PendingHit[] {
        return this.pendingHits.filter(({ hit }) => hit.getAttacker() === attacker).map(({ hit }) => hit);
    }

    getQueuedDamage(): number {
        return this.pendingDamage.reduce((total, hit) => total + hit.getDamage(), 0);
    }

    /**
     * The queued damage that lands before `hit`'s own, all of it for a hit not queued yet: at the hitpoints left or
     * more, `hit` lands on a dead owner.
     */
    getDamageAheadOf(hit: PendingHit): number {
        const own = hit.getHits();
        let damage = 0;
        for (const queued of this.pendingDamage) {
            if (own.includes(queued)) break;
            damage += queued.getDamage();
        }
        return damage;
    }

    /**
     * Currently resolved damage eligible to drain this cycle, before impact-time defences and
     * target manipulation. This is a scheduling query, not a prediction of final HP: those hooks
     * still run in process()/executeHit() and may reduce or replace the damage. Future, dropped,
     * held and ineligible hits, and splats revealed by a later task, are excluded.
     */
    getDueDamage(currentCycle = World.getProcessCycle()): number {
        const character = this.character;
        if (!character.isRegistered() || character.getHitpoints() <= 0) return 0;
        const hold = Math.max(
            this.heldUntil,
            character.isPlayer() ? character.getCombat().getIncomingHitCycle() : -1,
        );
        const stalled = hold > currentCycle;
        const ownHeld = this.ownHeldUntil > currentCycle;
        let damage = 0;
        if (!stalled && !character.isUntargetable()) {
            for (const { hit, revealCycle } of this.pendingHits) {
                if (revealCycle > currentCycle) break;
                const attacker = hit.getAttacker();
                if (hit.getTarget() !== character || !attacker?.isRegistered() || attacker.getHitpoints() <= 0) continue;
                // A player's magic splash never resolves its damage into the target's queue.
                if (attacker.isPlayer() && hit.getCombatType() === CombatType.MAGIC && !hit.isAccurate()) continue;
                const hits = hit.getHits();
                const delays = hit.getHitDelays();
                const split = delays && delays.length > 1 && delays.length === hits.length;
                const first = split ? Math.min(...delays) : 0;
                for (let i = 0; i < hits.length; i++) {
                    if (!split || delays[i] === first) {
                        if (!hits[i].isDropped()) damage += hits[i].getDamage();
                    }
                }
            }
        }
        for (const hit of this.pendingDamage) {
            if (hit.isDropped() || ownHeld || (stalled && HitQueue.incomingFromOther(hit, character))) continue;
            damage += hit.getDamage();
        }
        return damage;
    }

    getAccumulatedDamage(): number {
        let damage = 0;
        const imminentCycle = World.getProcessCycle() + 2;
        for (const { hit, revealCycle } of this.pendingHits) {
            if (revealCycle <= imminentCycle) damage += hit.getTotalDamage();
        }
        for (const hit of this.pendingDamage) damage += hit.getDamage();
        return damage;
    }

    isEmpty(exception: Mobile): boolean {
        return this.pendingHits.every(({ hit }) => hit.getAttacker() === exception);
    }

    /** Whether every hit on its way comes from `exception` or from an attacker `ignored` accepts. */
    isEmptyBut(exception: Mobile, ignored: (attacker: Mobile) => boolean): boolean {
        return this.pendingHits.every(({ hit }) => hit.getAttacker() === exception || ignored(hit.getAttacker()));
    }

    /** Like isEmpty, but hits on their way from NPCs nobody owns don't count either. */
    isEmptyButFreeNpcs(exception: Mobile): boolean {
        return this.pendingHits.every(({ hit }) => {
            const attacker = hit.getAttacker();
            return attacker === exception || (attacker.isNpc() && attacker.getAsNpc().getOwner() == null);
        });
    }
}
