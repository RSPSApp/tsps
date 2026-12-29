import { Task } from "../Task";
import { World } from "../../World";
import { NPC } from "../../entity/impl/npc/NPC";
import { Player } from "../../entity/impl/player/Player";
import { Animation } from "../../model/Animation";
import { Priority } from "../../model/Priority";
import { TaskManager } from "../TaskManager";
import { NPCRespawnTask } from '../impl/NPCRespawnTask'
import { PluginManager } from "../../../plugins/PluginManager";
import type { PluginNpcDeathEvent } from "../../../plugins/PluginTypes";
import { NpcCombatSounds } from "../../definition/NpcCombatSounds";
import { ArceuusSpells } from "../../content/combat/magic/ArceuusSpells";
import { CombatSpecial } from "../../content/combat/CombatSpecial";
import { Equipment } from "../../model/container/impl/Equipment";
import { HitMask } from "../../content/combat/hit/HitMask";


export class NPCDeathTask extends Task {
    /**
     * Ticks a dead NPC must have gone without a step before its death animation starts. Wiki (Fight Caves
     * Speed-Runner): "Mobs die 2 ticks slower if they are moving compared to if they are stationary."
     * Live (rsprox, 511 deaths): the animation starts on the later of the tick after the killing hit and
     * 3 ticks after the NPC's last step: +3 when it stepped on the killing tick, +2 the tick before, +1 otherwise.
     */
    private static readonly STILL_TICKS_BEFORE_ANIMATION = 3;

    private npc: NPC
    /** A plugin plays the death itself: no wait for the NPC to stand still (onNpcBeforeDeath's animateAtOnce). */
    private animateAtOnce: boolean;
    /** The death animation and sound have played already (startNow), on the killing hit's own tick. */
    private animated = false;
    private ticks: number;
    private killer: Player | null;
    private damagers: Player[] = [];
    private lastDamager: Player | null = null;
    private lastDamagerWeaponId = -1;
    /** Who damaged it last, however long ago: for a death that leaves no killer. */
    private lastHurtBy: Player | null = null;
    private lastToAttack: Player | null = null;
    /** Whether the first run has settled who gets the kill. */
    private credited = false;
    private remains: { ticks: number; respawnTicks?: number } | null = null;
    
    /**
     * The NPCDeathTask constructor.
     *
     * @param npc The npc being killed.
     * @param animateAtOnce Whether the death animation starts on the first run even if the npc was walking.
     */
    constructor(npc: NPC, animateAtOnce = false) {
        super(1);
        this.npc = npc;
        this.animateAtOnce = animateAtOnce;
        this.ticks = 2;
    }

    /** Stops the NPC and settles who gets the kill, before getKiller clears the record. */
    private settle(): void {
        this.npc.getMovementQueue().setBlockMovement(true).reset();
        // Every player who damaged it, before getKiller clears the record.
        this.damagers = this.npc.getCombat().getRecentDamagers();
        // Wiki (Death Charge): the last player to hit it, not the top damager, gets the restore.
        this.lastDamager = this.npc.getCombat().getLastDamager();
        this.lastDamagerWeaponId = this.lastDamager?.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId() ?? -1;
        this.lastHurtBy = this.npc.getCombat().getLastRecordedDamager();
        this.lastToAttack = this.npc.getCombat().getLastToAttack();
        this.killer = this.npc.getCombat().getKiller(true);
        this.credited = true;
        this.npc.getCombat().reset();
        this.npc.getCombat().setUnderAttack(null);
        this.npc.setMobileInteraction(null);
    }

    /**
     * A death by recoil, Vengeance, poison or venom that nobody is credited with is still told, as
     * "npc:uncredited-death", for what waits for the NPC to die (quest steps). It is no kill: onNpcDeath, and so
     * drops, Slayer and kill counts, hear nothing. It goes to the NPC's owner, else to whose rebound killed it,
     * else to who damaged it last.
     */
    private tellUncredited(): void {
        const blow = this.npc.getCombat().getHitQueue().getLastAppliedHit();
        if (!blow || blow.getDamage() <= 0) return;
        const reflector = blow.isReflected() && blow.getSource()?.isPlayer() ? blow.getSource() as Player : null;
        if (!reflector && blow.getHitmask() !== HitMask.GREEN) return;
        const player = [this.npc.getOwner(), reflector, this.lastHurtBy].find((candidate) => candidate?.isRegistered());
        if (!player) return;
        const event: PluginNpcDeathEvent = {
            killer: player,
            damagers: [],
            lastDamager: null,
            lastDamagerWeaponId: -1,
            lastToAttack: this.lastToAttack,
            npc: this.npc,
            npcId: this.npc.getContentId(player),
            location: {
                x: this.npc.getLocation().getX(),
                y: this.npc.getLocation().getY(),
                z: this.npc.getLocation().getZ(),
            },
            remains: null,
            uncredited: true,
        };
        PluginManager.emitCustomEvent("npc:uncredited-death", event);
        if (event.remains && event.remains.ticks > 0) this.remains = event.remains;
    }

    private playDeath(): void {
        this.npc.performAnimation(new Animation(this.npc.getCurrentDefinition().getDeathAnim()));
        NpcCombatSounds.death(this.npc, this.damagers.length > 0 ? this.damagers : this.killer ? [this.killer] : []);
        PluginManager.emitNpcDeathAnimation({
            npc: this.npc,
            npcId: this.npc.getId(),
            location: {
                x: this.npc.getLocation().getX(),
                y: this.npc.getLocation().getY(),
                z: this.npc.getLocation().getZ(),
            },
        });
    }

    /**
     * Plays the death animation and its sound now, on the killing hit's own tick (onNpcBeforeDeath's
     * animateNow), instead of on this task's first run the tick after. The death itself follows
     * `deathTicks` after the animation, as it does when the task plays it.
     */
    public startNow(): void {
        this.settle();
        this.playDeath();
        this.animated = true;
        this.ticks = 1;
    }

    public execute(): void {
        switch (this.ticks) {
            case 2: {
                this.settle();
                const wait = this.animateAtOnce ? 0 : NPCDeathTask.ticksUntilAnimation(this.npc);
                if (wait > 0) {
                    this.setDelay(wait);
                    break;
                }
                this.ticks--;
            }
            // falls through: it has stood still long enough, so the animation starts on this tick
            case 1:
                if (this.animated) {
                    // Played with the killing hit (startNow): the death follows deathTicks after it.
                    this.setDelay(Math.max(1, this.npc.getCurrentDefinition().getDeathTicks() - 1));
                    break;
                }
                this.playDeath();
                this.setDelay(Math.max(1, this.npc.getCurrentDefinition().getDeathTicks()));
                break;
            case 0:
                if (this.killer != null) {
                    const event: PluginNpcDeathEvent = {
                        killer: this.killer,
                        damagers: this.damagers,
                        lastDamager: this.lastDamager,
                        lastDamagerWeaponId: this.lastDamagerWeaponId,
                        lastToAttack: this.lastToAttack,
                        npc: this.npc,
                        npcId: this.npc.getContentId(this.killer),
                        location: {
                            x: this.npc.getLocation().getX(),
                            y: this.npc.getLocation().getY(),
                            z: this.npc.getLocation().getZ(),
                        },
                        remains: null,
                    };
                    PluginManager.emitNpcDeath(event);
                    if (event.remains && event.remains.ticks > 0) this.remains = event.remains;
                    NPCDeathTask.payDeathCharge(this.npc, this.lastDamager);
                } else {
                    this.tellUncredited();
                }
                this.stop();
                break;
        }
        this.ticks--;
    }

    /**
     * The special attack energy of the last hitter's Death Charge, if one is up. Content that beats an NPC without this
     * task (one that stays as rubble, say) calls it itself. "death-charge:kill" lets content refuse; the charge then stays.
     */
    public static payDeathCharge(npc: NPC, lastDamager: Player | null): void {
        if (!lastDamager?.isRegistered()) return;
        const spark = { player: lastDamager, npc, allowed: true };
        PluginManager.emitCustomEvent("death-charge:kill", spark);
        if (!spark.allowed || !ArceuusSpells.useDeathCharge(lastDamager, npc)) return;
        lastDamager.setSpecialPercentage(Math.min(100, lastDamager.getSpecialPercentage() + 15));
        CombatSpecial.updateBar(lastDamager);
    }

    /** Everyone whose damage counts for the kill, and everyone in the NPC's own instance (a raid's team). */
    public owes(player: Player): boolean {
        if (this.credited && this.killer == null) return false;
        const area = this.npc.getPrivateArea();
        if (area != null && player.getPrivateArea() === area) return true;
        const combat = this.npc.getCombat();
        if (!this.credited) return combat.damageMapContains(player) || combat.getLastToAttack() === player;
        return this.killer === player || this.lastDamager === player || this.lastToAttack === player || this.damagers.includes(player);
    }

    /**
     * On the tick after the killing hit, when this task first runs: the ticks until the death animation, 0 when it
     * starts on that tick (the NPC has gone STILL_TICKS_BEFORE_ANIMATION without a step, or never stepped). For
     * plugins that time something from the animation.
     */
    public static ticksUntilAnimation(npc: NPC): number {
        const lastStep = npc.getMovementQueue().getLastMoveCycle();
        const sinceStep = World.getProcessCycle() - lastStep;
        if (lastStep < 0 || sinceStep < 0) return 0;
        return Math.max(0, NPCDeathTask.STILL_TICKS_BEFORE_ANIMATION - sinceStep);
    }
    
    public stop(): void {
        super.stop();
        if (this.remains) {
            // Left in the world for a while (a plugin's remains); removed and respawned after.
            const remains = this.remains;
            this.remains = null;
            this.npc.setDying(false);
            TaskManager.submit(new NPCRemainsTask(this, remains.ticks, remains.respawnTicks));
            return;
        }
        this.remove();
    }

    /** Whether the npc is still in the world (its remains can be taken out early by a plugin). */
    public isNpcRegistered(): boolean {
        return this.npc.isRegistered();
    }

    /** Takes the npc out of the world and queues its respawn. */
    public remove(respawnTicks?: number): void {
        const skipDefaultRespawn = (this.npc as any).__skipDefaultRespawn === true;
        (this.npc as any).__skipDefaultRespawn = false;

        if (this.npc.getArea() !== null) {
            const area = this.npc.getArea();
            // Through callArea like every other leave: the area's plugin context, and a throw is logged, not fatal.
            PluginManager.callArea(area, "leave", this.npc, false);
            if (this.npc.getArea() === area) {
                this.npc.setArea(null);
            }
        }
        this.npc.setDying(false);
        this.npc.setNpcTransformationId(-1);
        let respawn = respawnTicks ?? this.npc.getDefinition().getRespawn();
        // `npc:respawn-ticks` { npc, ticks }: content may shorten the wait (a league world's faster respawns).
        const timing = { npc: this.npc, ticks: respawn };
        PluginManager.emitCustomEvent("npc:respawn-ticks", timing);
        if (Number.isFinite(timing.ticks) && respawn > 0) respawn = Math.max(1, timing.ticks);
        if (!skipDefaultRespawn && respawn > 0) {
            TaskManager.submit(new NPCRespawnTask(this.npc, respawn));
        }
        World.getRemoveNPCQueue().push(this.npc);
    }
}

/** An npc's remains: removed (and its respawn queued) once their time is up. */
class NPCRemainsTask extends Task {
    constructor(private readonly death: NPCDeathTask, ticks: number, private readonly respawnTicks?: number) {
        super(Math.max(1, Math.trunc(ticks)));
    }

    public execute(): void {
        this.stop();
        // A plugin may have taken its remains out of the world already (a plucked chompy carcass).
        if (!this.death.isNpcRegistered()) return;
        this.death.remove(this.respawnTicks);
    }
}
