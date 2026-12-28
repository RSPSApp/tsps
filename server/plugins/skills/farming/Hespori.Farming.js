
// Animation/projectile names verified in RuneLite gameval and this cache.
const core = require("./Core.Farming");
const Data = require("./Data.Farming");
const Patches = require("./Patches.Farming");
const Services = require("./Services.Farming");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");
const EchoHespori = require("./EchoHespori.Farming");
const Achievements = require("./HesporiAchievements.Farming");
const { takeLost } = require("../../world/gravestones/Extras.Gravestones");
const ANIMATION = { SPAWN: 8221, SPECIAL: 8223, RANGED: 8224 };
const PROJECTILE = { RANGE: 1639, MAGIC: 1640, VINES: 1642 };
// 234/03282: first swing at rise +3 in 14 fights, then 107 gaps of six ticks.
const FIRST_ATTACK_TICKS = 3;
const ATTACK_TICKS = 6;
// 234/03282: 61 spore volleys and 59 waves. Heights here are in packet units.
const SPORE_SHAPE = { startHeight: 98, endHeight: 58 };
const SPORE_SHOTS = [{ start: 30, end: 60, ...SPORE_SHAPE }, { start: 55, end: 85, ...SPORE_SHAPE }];
const WAVE_SHAPE = { start: 90, end: 120, startHeight: 340, endHeight: 158 };
const PROJECTILE_ANGLE = 8;
const PROJECTILE_PROGRESS = 64;
const SPORE_HIT_TICKS = 2;
const WAVE_HIT_TICKS = 4;
const WAVE_GRAPHIC = 1641;
const WAVE_SOUND = 4063;
const IMPACT_HEIGHT = 124;
// 234/03282 ticks 553–557 and 226/01695 ticks 10686–10696.
const VINES_LAND_TICKS = 4;
const VINES_GRAPHIC = 1643;
const VINES_THROW_SOUND = 4062;
const VINES_LAND_SOUND = 4065;
const VINES_LOOSEN_SOUND = 4057;
const ESCAPE_TICKS = 6;
// Wiki 15403580 gives a ten-tick hold and 40+ damage.
// Estimates: start the clock on landing and retain the 40–50 damage roll.
const VINES_HOLD_TICKS = 10;
const VINES_MIN_DAMAGE = 40;
const VINES_MAX_DAMAGE = 50;
// Estimate: one of four tenth attacks was vines and no fight reached eleven.
const VINES_FIRST_ATTACK = 10;
const VINES_CHANCE = 1 / 4;
// 234/03282 ticks 234 and 1045: poison varp 16 means a starting hit of four.
// Estimate: retain a one-in-eight draw per damaging hit. Two eligible volleys
// poisoned the player, but each carried two damaging splats.
const POISON_SEVERITY = 16;
const POISON_CHANCE = 1 / 8;
/** 234/03282: the Hespori cave's Exit lands here, west of the cave (1232,3728 was inside its footprint), and Enter there. */
const EXIT = new core.Location(1230, 3730, 0);
const ENTRY = new core.Location(1242, 10082, 0);
const ECHO_LOOT_ATTRIBUTE = "farming:echo-hespori-loot";
const QUEST_IMMUNE_MESSAGE = "The hespori is currently immune to your attacks.";
const ECHO_INSIDE_ATTRIBUTE = "farming:echo-hespori-inside";
const ECHO_FIGHTS = new Map();
let api = null;
class HesporiArea extends core.PrivateArea {
    constructor() { super([new core.Boundary(1216, 1279, 10048, 10111, 0)]); }
    isMulti() { return true; }
    /** The fight's track; before and after it the cave keeps the Farming Guild's (234/03282 ticks 160, 217, 268). */
    getMusicTrack(player) { return fightTrack(player); }
    process(mobile) { if (mobile.isPlayer?.()) hesporiProcess({ player: mobile.getAsPlayer() }); }
    postLeave(mobile, logout) {
        if (logout && mobile.isPlayer?.() && ECHO_FIGHTS.has(mobile.getAsPlayer())) mobile.setLocation(EXIT.clone());
        if (mobile.isPlayer?.()) hesporiLogout({ player: mobile.getAsPlayer(), logout });
        super.postLeave(mobile, logout);
    }
    canAttack(attacker, target) {
        const event = { attacker, target, allow: null };
        hesporiCanAttack(event);
        return event.allow;
    }
}
const FIGHTS = new WeakMap();
const NPC_FIGHTS = new WeakMap();
const VINE_TASKS = new WeakMap();
const WARNINGS = new WeakMap();
const ENTRIES = new WeakMap();
const REENTRY_ACTION = "farming-hespori-reentry";
const REENTRY_VARIANT = "attempting-to-fight-the-hespori-with-items-in-arno-s-item-retrieval-service";
let warningSession = 0;

function cancelWarning({ player }) {
    ENTRIES.delete(player);
    const warning = WARNINGS.get(player);
    WARNINGS.delete(player);
    warning?.cancel?.();
}
function warningInterfaceChanged(event) {
    if (event.interfaceId >= 0) cancelWarning(event);
}
function warningSteps(steps, session) {
    return steps.map(step => {
        if (step.type === "action" && ["F74wXQ", "Fh9eKI"].includes(step.id)) {
            return { ...step, action: REENTRY_ACTION, session };
        }
        if (step.type === "choice") return { ...step, options: step.options.map(option =>
            ({ ...option, steps: warningSteps(option.steps, session) })) };
        return step;
    });
}
// Wiki: Arno / Transcript:Arno. Local RSProx recordings contain sightings, not this interaction.
function warnReentry(player, patch) {
    cancelWarning({ player });
    const warning = { patch, state: Patches.stateFor(player, patch), area: player.getArea(),
        position: player.getLocation().clone(), bank: Patches.farmFor(player).deathbank, session: ++warningSession };
    WARNINGS.set(player, warning);
    const request = { player, npcId: core.CacheDefinitions.getNpcId("farming_guild_hespori_farmer"),
        variant: { page: "Arno", variant: REENTRY_VARIANT }, exact: true,
        select: steps => warningSteps(steps, warning.session) };
    core.PluginManager.emitCustomEvent("npc-dialogue:start", request);
    warning.cancel = request.cancel;
    if (!request.handled) WARNINGS.delete(player);
}
function reentryAction(event) {
    if (event.action !== REENTRY_ACTION) return;
    event.handled = true;
    event.end = true;
    const { player } = event;
    const warning = WARNINGS.get(player);
    if (!warning || warning.session !== event.step?.session) return;
    WARNINGS.delete(player);
    if (!player.isRegistered() || player.getHitpoints() <= 0 || player.busy() || player.isNeedsPlacement()
        || player.getArea() !== warning.area || !player.getLocation().equals(warning.position)
        || Patches.stateFor(player, warning.patch) !== warning.state || warning.state.status !== "grown"
        || Patches.farmFor(player).deathbank !== warning.bank || FIGHTS.has(player)) return;
    if (event.stepId === "F74wXQ") {
        player.getArea()?.leave(player, false);
        player.moveTo(EXIT.clone());
    } else if (event.stepId === "Fh9eKI") startFight(player, warning.patch, true);
}

function spawn(fight, id, x, y) {
    const npc = core.PluginManager.spawnNpc({ id, x, y, z: 0, owner: fight.player, ownerOnly: true, wanderRadius: 0 });
    (npc).__skipDefaultRespawn = true;
    npc.getMovementQueue().setBlockMovement(true);
    fight.area.enter(npc);
    NPC_FIGHTS.set(npc, fight);
    return npc;
}
function flowers(fight) {
    for (const flower of fight.flowers) core.World.getRemoveNPCQueue().push(flower);
    fight.flowers = [[-3, -3], [-3, 5], [5, -3], [5, 5]].map(([x, y]) =>
        spawn(fight, fight.quest ? core.NpcIdentifiers.FLOWER_2 : core.NpcIdentifiers.FLOWER, fight.patch.x + x, fight.patch.y + y));
    fight.phase++;
    Achievements.flowersAppeared(fight);
}
const fightTrack = (player) => (FIGHTS.has(player) ? FIGHT_TRACK : null);
/** "hespori:quest-music" { player, trackId }: the wild Hespori's island asks what it plays (227/00101 ticks 24661, 24732). */
function answerQuestMusic(request) { request.trackId = fightTrack(request.player); }
// The wild quest Hespori shares the farming boss's attacks and flower shields.
function challengeHespori(event) {
    if (FIGHTS.has(event.player)) { event.handled = true; return; }
    const fight = { player: event.player, patch: event.location, area: event.area, quest: true,
        boss: null, flowers: [], phase: 0, attacks: 0 };
    FIGHTS.set(fight.player, fight);
    fight.boss = spawn(fight, core.NpcIdentifiers.HESPORI_2, fight.patch.x, fight.patch.y);
    fight.maxHitpoints = fight.boss.getMaxHitpoints();
    flowers(fight);
    beginBossAttacks(fight);
    event.handled = true;
}
// Capture (recording 3282): the harvest is refused on the next tick as the player is moved in front of
// the patch, the fight's sound playing; a defeated Hespori's patch is dug clear with the loot.
const HARVEST_TILE = new core.Location(1246, 10085, 0);
const HARVEST_SOUND = 4059;
const FIGHT_TRACK = 601; // A Thorn in My Side
function harvestHespori(player, patch) {
    const state = Patches.stateFor(player, patch);
    if (state.hesporiLoot) {
        if (!Patches.requireTool(player, "Spade", "You need a spade to clear a farming patch.")) return;
        if (player.getInventory().getFreeSlots() < 2) {
            player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
                .add(new core.StatementDialogue(0, "You need at least two free spaces in your inventory to clear this patch.")));
            return;
        }
        Patches.startClear(player, patch, "You start digging the farming patch...", () => {
            if (Patches.stateFor(player, patch) !== state) return;
            while (state.hesporiLoot.length) {
                const drop = state.hesporiLoot[0];
                if (!Patches.give(player, drop.itemId, drop.amount)) return;
                state.hesporiLoot.shift();
            }
            Patches.spam(player, "You have successfully cleared this patch for new crops.");
            // Wiki, Hespori (Echo): its harvest gives no Farming experience.
            if (!state.hesporiEcho) {
                Patches.award(player, Data.CROPS.get("HESPORI").harvest);
                Patches.awardPendingPlantExperience(player, patch, state);
            }
            Services.cropRewards(player, Data.CROPS.get("HESPORI"));
            Patches.clearPatch(player, patch);
        });
        return;
    }
    if (FIGHTS.has(player) || state.status !== "grown") return;
    cancelWarning({ player });
    const entry = { position: player.getLocation().clone(), area: player.getArea() };
    ENTRIES.set(player, entry);
    Patches.after(player, 1, () => {
        if (ENTRIES.get(player) !== entry) return;
        ENTRIES.delete(player);
        if (!player.isRegistered() || player.getHitpoints() <= 0 || player.busy()
            || player.getArea() !== entry.area || !player.getLocation().equals(entry.position)
            || Patches.stateFor(player, patch) !== state) return;
        startFight(player, patch);
    });
}
function startFight(player, patch, acceptedWarning = false) {
    const state = Patches.stateFor(player, patch);
    if (FIGHTS.has(player) || state.status !== "grown") return;
    if (Patches.farmFor(player).deathbank?.length && !acceptedWarning) {
        warnReentry(player, patch); return;
    }
    const area = player.getArea() instanceof HesporiArea ? player.getArea()  : new HesporiArea();
    if (player.getArea() !== area) { player.getArea()?.leave(player, false); area.enter(player); }
    player.sendMessage("The Hespori doesn't take kindly to your attempt to harvest it.");
    player.getPacketSender().sendSound(HARVEST_SOUND, 1, 0);
    player.moveTo(HARVEST_TILE.clone());
    const fight = { player, patch, area, boss: null, flowers: [], phase: 0, attacks: 0,
        startedAt: core.World.getProcessCycle() };
    FIGHTS.set(player, fight);
    fight.boss = spawn(fight, core.NpcIdentifiers.HESPORI, patch.x, patch.y);
    // https://oldschool.runescape.wiki/w/Hespori: immune to ring-of-recoil damage.
    fight.boss.setAttribute(core.CombatFactory.RECOIL_IMMUNE_ATTRIBUTE, true);
    fight.boss.setHitpoints(300);
    fight.maxHitpoints = 300;
    fight.boss.performAnimation(new core.Animation(ANIMATION.SPAWN));
    flowers(fight);
    Achievements.started(fight);
    beginBossAttacks(fight);
    state.hesporiFight = true;
    Patches.syncPatch(player, patch);
}
// Capture (234/03282 tick 557): the entangle line is red.
const VINES_MESSAGE = "<col=ef1020>The Hespori entangles you in some vines!</col>";
// The quest fight's line is recorded with a lowercase "hespori" (rsprox_transcripts/226/01695.txt).
const QUEST_VINES_MESSAGE = "<col=ef1020>The hespori entangles you in some vines!</col>";
const LOOSEN_MESSAGE = "You feel the vines loosen slightly as you try to move.";
// Recorded in the quest fight (rsprox_transcripts/226/01695.txt); the Farming Guild fight's line is unrecorded.
const QUEST_BREAK_FREE_MESSAGE = "<col=06600c>You manage to break free of the vines!</col>";
const BREAK_FREE_MESSAGE = "You break free of the vines.";

class HesporiVines extends core.Task {
    held = false;
    encounterComplete = false;
    escapeTicks = 0;
    lastEscapeCycle = -1;

    constructor(fight) {
        super(VINES_LAND_TICKS);
        this.fight = fight;
    }

    execute() {
        const { player, area } = this.fight;
        if (!player.isRegistered() || player.getHitpoints() <= 0 || player.getArea() !== area) {
            this.release();
            return;
        }
        if (this.held) {
            this.release();
            const damage = VINES_MIN_DAMAGE + Math.floor(Math.random() * (VINES_MAX_DAMAGE - VINES_MIN_DAMAGE + 1));
            player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED).markAttack()]);
            return;
        }
        this.held = true;
        this.setDelay(VINES_HOLD_TICKS);
        player.getMovementQueue().setBlockMovement(true).reset();
        player.getCombat().reset();
        player.performGraphic(core.Graphic.atHeight(VINES_GRAPHIC, IMPACT_HEIGHT));
        player.sendMessage(this.fight.quest ? QUEST_VINES_MESSAGE : VINES_MESSAGE);
        player.getPacketSender().sendSound(VINES_LAND_SOUND, 1, 0);
        if (this.encounterComplete) this.release();
    }

    release() {
        const { player } = this.fight;
        this.stop();
        VINE_TASKS.delete(player);
        if (this.held) player.getMovementQueue().setBlockMovement(false);
    }
}

function finishVines(fight) {
    const vines = VINE_TASKS.get(fight.player);
    if (vines?.fight !== fight) return;
    // An airborne throw still sends its landing effects if completion comes first.
    if (vines.held) vines.release();
    else vines.encounterComplete = true;
}

function beginBossAttacks(fight) {
    const combat = fight.boss.getCombat();
    combat.setAttackDelay(FIRST_ATTACK_TICKS);
    combat.attack(fight.player);
}

function sendProjectile(npc, target, id, { start, end, startHeight, endHeight }) {
    // PacketSender multiplies heights by four; Projectile passes start and end cycles through.
    core.Projectile.createProjectile(npc, target, id, start, end, startHeight / 4, endHeight / 4)
        .withAngle(PROJECTILE_ANGLE).withProgress(PROJECTILE_PROGRESS).sendProjectile();
}

class HesporiCombat extends core.CombatMethod {
    style = core.CombatType.RANGED;
    special = false;
    type() { return this.style; }
    attackSpeed() { return ATTACK_TICKS; }
    attackDistance() { return 16; }
    canAttack(npc, target) { return NPC_FIGHTS.get(npc)?.player === target; }
    start(npc, target) {
        const fight = NPC_FIGHTS.get(npc);
        if (!fight) return;
        if (fight.echo) { fight.echo.start(this, npc, target); return; }
        fight.attacks++;
        this.special = !fight.threwVines && fight.attacks >= VINES_FIRST_ATTACK && Math.random() < VINES_CHANCE;
        this.style = Math.random() < 0.5 ? core.CombatType.RANGED : core.CombatType.MAGIC;
        npc.performAnimation(new core.Animation(this.style === core.CombatType.RANGED && !this.special ? ANIMATION.RANGED : ANIMATION.SPECIAL));
        if (this.special) {
            fight.threwVines = true;
            sendProjectile(npc, target, PROJECTILE.VINES, WAVE_SHAPE);
            target.getPacketSender().sendSound(VINES_THROW_SOUND, 1, 0);
            // The thrown vine belongs to the player and arena. The boss can die before it lands.
            const vines = new HesporiVines(fight);
            VINE_TASKS.set(target, vines);
            core.TaskManager.submit(vines);
        } else if (this.style === core.CombatType.RANGED) {
            for (const shot of SPORE_SHOTS) sendProjectile(npc, target, PROJECTILE.RANGE, shot);
        } else {
            sendProjectile(npc, target, PROJECTILE.MAGIC, WAVE_SHAPE);
            target.performGraphic(core.Graphic.delayed(WAVE_GRAPHIC, WAVE_SHAPE.end, IMPACT_HEIGHT));
            target.getPacketSender().sendSound(WAVE_SOUND, 1, WAVE_SHAPE.end);
        }
    }
    hits(npc, target) {
        const echo = NPC_FIGHTS.get(npc)?.echo;
        if (echo) return echo.hits(this, npc, target);
        if (this.special) return [];
        const ranged = this.style === core.CombatType.RANGED;
        return Array.from({ length: ranged ? SPORE_SHOTS.length : 1 }, () => {
            const hit = new core.PendingHit(npc, target, this, ranged ? SPORE_HIT_TICKS : WAVE_HIT_TICKS);
            const prayer = target.getPrayerActive()[ranged ? core.PrayerHandler.PROTECT_FROM_MISSILES : core.PrayerHandler.PROTECT_FROM_MAGIC];
            const maximum = ranged ? 8 : 14;
            const damage = hit.isAccurate() ? Math.floor(Math.random() * (maximum + 1)) : 0;
            // Wiki: Protect from Missiles caps each spore at 2 (8+8 -> 2+2) and Protect from
            // Magic caps the wave at 3; it is a cap, not a quarter of the roll.
            const capped = prayer ? Math.min(damage, ranged ? 2 : 3) : damage;
            hit.setTotalDamage(capped);
            hit.getHits()[0].capTo(target.getHitpoints());
            hit.updateTotalDamage();
            return hit;
        });
    }
    handleAfterHitEffects(hit) {
        const echo = NPC_FIGHTS.get(hit.getAttacker())?.echo;
        if (echo) { echo.afterHit(this, hit); return; }
        if (hit.getTotalDamage() > 0 && Math.random() < POISON_CHANCE) {
            core.CombatFactory.poisonEntity(hit.getTarget(), POISON_SEVERITY);
        }
    }
}
function hesporiNpcPoison(event) {
    // The encounter rolls its own poison after a damaging hit, even though the cache
    // also marks this NPC as poisonous for the generic combat path.
    if (NPC_FIGHTS.get(event.attacker)?.boss === event.attacker) event.handled = true;
}

function hesporiHitRoll(event) {
    const fight = NPC_FIGHTS.get(event.attacker);
    if (fight?.boss === event.attacker) event.bypassProtectionPrayer = true;
    const defending = NPC_FIGHTS.get(event.target);
    if (defending?.flowers.includes(event.target) || defending?.echo?.isAwake(event.target)) event.forceAccurate = true;
}
function hesporiCanAttack(event) {
    if (NPC_FIGHTS.get(event.attacker)?.flowers.includes(event.attacker)) { event.allow = false; return; }
    const fight = NPC_FIGHTS.get(event.target);
    if (!fight) return;
    if (fight.echo) { echoCanAttack(fight, event); return; }
    if (fight.player !== event.attacker || VINE_TASKS.get(event.attacker)?.held) event.allow = false;
}
/** The flowers keep it from being hurt while any of them lives (the echo has its own rules). */
function shieldedByFlowers(npc) {
    const fight = NPC_FIGHTS.get(npc);
    return !!fight && !fight.echo && npc === fight.boss && fight.flowers.some(n => n.getHitpoints() > 0);
}
/**
 * onNpcImmune: the attack is made, does nothing and pays no damage XP, and the player is told so each time
 * (rsprox 3282, 910496, 910501 and 910522; 1695 and 101 for the quest's line). A shot already on its way as the
 * flowers wake lands in full (3282 ticks 233 -> 235 and 246 -> 248).
 */
function hesporiImmune(event) {
    if (!shieldedByFlowers(event.npc)) return;
    event.immune = true;
    if (!event.attacker?.isPlayer?.() || event.hit.isStatusDamage?.()) return;
    event.attacker.getAsPlayer().sendMessage(NPC_FIGHTS.get(event.npc).quest ? QUEST_IMMUNE_MESSAGE : EchoHespori.data.flowers.immuneMessage);
}
/** "magic:thrall-attack": the flowers "keep it invulnerable" (Wiki), and a thrall's hit skips the roll. */
function hesporiThrallAttack(event) {
    if (event.target?.isNpc?.() && shieldedByFlowers(event.target)) event.cancelled = true;
}
/** Only the player can fight it, and only awake flowers can be attacked. */
function echoCanAttack(fight, event) {
    const { echo } = fight;
    if (fight.player !== event.attacker || (echo.isFlower(event.target) && !echo.isAwake(event.target))) event.allow = false;
}
/**
 * A thrall's hit is an attack too, but it is queued straight to the Hespori: while a flower is awake
 * it does nothing. Vengeance is reflected damage and gets through, as Retribution does on the normal
 * Hespori (Wiki). Poison, venom and recoil never land on it at all.
 */
function echoDamageApply({ target, hit }) {
    const fight = target && NPC_FIGHTS.get(target);
    if (!fight?.echo || target !== fight.boss || fight.echo.awake.size === 0) return;
    if (hit.getOrigin?.() === "thrall") hit.setDamage(0);
}
function hesporiHit(event) {
    const fight = NPC_FIGHTS.get(event.target);
    if (!fight) return;
    if (fight.echo) {
        // The hit's damage comes off with the tick's hitsplats, after this.
        const fatal = event.hit.getTotalDamage() >= event.target.getHitpoints();
        if (event.target === fight.boss) fight.echo.hitLanded(fight.boss, fatal);
        else if (fatal && fight.echo.isAwake(event.target)) fight.echo.flowerFatal(event.target);
        return;
    }
    if (fight.flowers.includes(event.target) && !fight.quest) {
        event.target.setHitpoints(0);
        Achievements.flowerDied(fight, event.target);
    } else if (event.target === fight.boss && fight.phase < 3 && !shieldedByFlowers(fight.boss)) {
        // The next flowers wake once the last ones are dead (Wiki: three sets, at the start and at 66% and 33% health).
        const remaining = fight.boss.getHitpoints() - fight.boss.getCombat().getHitQueue().getQueuedDamage();
        if (remaining > 0 && remaining <= fight.maxHitpoints * (1 - fight.phase / 3)) flowers(fight);
    }
}
function hesporiDamage(event) {
    const fight = NPC_FIGHTS.get(event.target);
    if (fight?.echo) { echoDamage(fight, event); return; }
    if (fight?.flowers.includes(event.target) && !fight.quest) {
        // One attack takes the flower's hitpoints once, on its first splat, hit or miss; the other splats take none.
        let share = event.target.getHitpoints();
        event.hit.changeRolls(() => { const taken = share; share = 0; return taken; });
    }
}
/**
 * Settled as the attack starts. While a flower is awake, an attack on the Hespori does nothing and the
 * player is told so; one already on its way when they woke lands in full. An awake flower dies to one
 * attack of a style it doesn't pray against; one it prays against takes 6 of its 10 hitpoints.
 */
function echoDamage(fight, event) {
    const { echo } = fight;
    const { hit, target } = event;
    const { flowers } = EchoHespori.data;
    if (target === fight.boss) {
        if (echo.awake.size === 0) return;
        hit.setTotalDamage(0);
        fight.player.sendMessage(flowers.immuneMessage);
        return;
    }
    if (!echo.isAwake(target)) return;
    const left = Math.max(0, target.getHitpoints() - target.getCombat().getHitQueue().getQueuedDamage());
    // The damage is for the whole attack: the first splat takes it, the others none (setTotalDamage would give every splat all of it).
    let share = echo.prays(target, hit.getCombatType()) ? Math.min(left, flowers.prayedDamage) : left;
    hit.changeRolls(() => { const taken = share; share = 0; return taken; });
    // The flower's prayer is settled here, so the engine's protection pass leaves it.
    hit.markImpactProtectionApplied?.();
}
function hesporiInput(event) {
    cancelWarning(event);
    const { player, packet } = event;
    const vines = VINE_TASKS.get(player);
    if (!vines?.held) return;
    if (packet.type === "npc_option") {
        const npc = core.World.getNpcs().get(packet.index);
        const definition = npc?.getCurrentDefinition(player);
        const option = definition?.getActions()?.[packet.clickType - 1];
        if (!core.NpcDefinition.isCombatOption(option, definition?.getId?.())) return;
    } else if (packet.type !== "move" && packet.type !== "spell_on_npc") return;

    const cycle = core.World.getProcessCycle();
    if (cycle === vines.lastEscapeCycle) {
        event.handled = true;
        return;
    }
    vines.lastEscapeCycle = cycle;
    if (++vines.escapeTicks === ESCAPE_TICKS) {
        vines.release();
        player.sendMessage(vines.fight.quest ? QUEST_BREAK_FREE_MESSAGE : BREAK_FREE_MESSAGE);
        return;
    }
    event.handled = true;
    player.sendMessage(LOOSEN_MESSAGE);
    player.getPacketSender().sendSound(VINES_LOOSEN_SOUND, 1, 0);
}
function hesporiProcess({ player }) {
    const fight = FIGHTS.get(player);
    if (!fight) return;
    if (player.getArea() !== fight.area) { hesporiLogout({ player }); return; }
    if (fight.quest) keepQuestHesporiEngaged(fight);
}
function describeEncounters({ npcIds }) {
    npcIds.add(core.NpcIdentifiers.HESPORI);
    npcIds.add(core.NpcIdentifiers.HESPORI_2);
}

function keepQuestHesporiEngaged(fight) {
    if (!fight?.quest || !fight.boss || fight.boss.getHitpoints() <= 0) return false;
    fight.boss.getCombat().getLastAttack().reset();
    return true;
}
/** Drops as the patch hands them out: a drop the table gives noted, as its note. */
function harvestItems(drops) {
    return drops.map(({ itemId, amount, noted }) => ({
        itemId: noted && core.CacheDefinitions.getItem(itemId).note >= 0 ? core.CacheDefinitions.getItem(itemId).note : itemId,
        amount,
    }));
}
/**
 * An Echo Hespori's harvest waits in the player's own Hespori patch, as a normal kill's does: the
 * patch shows the defeated Hespori and clearing it hands the loot out. A kill takes the patch over
 * (its Yes already reset it); otherwise the harvest joins loot already there or fills an empty
 * patch, and answers false when a crop is growing.
 */
function addEchoHarvest(player, items, takeOver = true) {
    const patch = hesporiPatch();
    const state = Patches.stateFor(player, patch);
    const holdsLoot = state.crop === "HESPORI" && state.status === "grown" && Array.isArray(state.hesporiLoot);
    if (!holdsLoot || (takeOver && !state.hesporiEcho)) {
        if (!takeOver && state.crop) return false;
        Patches.clearPatch(player, patch);
        Object.assign(Patches.stateFor(player, patch), { crop: "HESPORI", status: "grown", stage: 3,
            nextAt: Number.MAX_SAFE_INTEGER, hesporiLoot: [], hesporiEcho: true, plantExperiencePending: false });
    }
    Patches.stateFor(player, patch).hesporiLoot.push(...items);
    Patches.syncPatch(player, patch);
    core.GameConstants.PLAYER_PERSISTENCE.requestSave(player, "echo-hespori-harvest");
    return true;
}
function hesporiPatch() { return Data.CACHE.patches.find(p => p.type === "HESPORI"); }
function hesporiLoot(event) {
    const fight = NPC_FIGHTS.get(event.npc);
    if (!fight || fight.boss !== event.npc) return;
    event.handled = true;
    if (fight.quest) {
        finishQuestHespori(fight);
        return;
    }
    // The existing drop table supplies the main roll. Anima is one guaranteed roll, not three independent rolls.
    const anima = ["Attas seed", "Iasor seed", "Kronos seed"].map(Data.itemId);
    const loot = event.drops.filter((d) => !anima.includes(d.itemId) && d.itemId !== Data.itemId("Tangleroot"));
    loot.push({ itemId: anima[Math.floor(Math.random() * anima.length)], amount: 1 + Math.floor(Math.random() * 2) });
    // An Echo Hespori's table roll counts only once the Echo service has accepted its completion.
    if (fight.echoToken) { fight.tableLoot = harvestItems(loot); flushEchoHarvest(fight); return; }
    Patches.stateFor(fight.player, fight.patch).hesporiLoot = harvestItems(loot);
    Patches.stateFor(fight.player, fight.patch).hesporiFight = false;
    finishVines(fight);
    for (const flower of fight.flowers) core.World.getRemoveNPCQueue().push(flower);
    FIGHTS.delete(fight.player);
    Patches.syncPatch(fight.player, fight.patch);
    announceKill(fight);
}
/**
 * A farming-patch fight's fight duration, as live prints it (no precise timing). Capture 234/03282's
 * ten kills, harvest line to kill-count line: 50 ticks "0:29", 47 "0:28", 63 "0:37", 54 "0:32",
 * 65 "0:38", 51 "0:30", 56 "0:33", 60 "0:35"; a whole number of seconds (30.0 at 50 ticks) is
 * printed one lower, so the clock runs a little under the tick count.
 */
function formatFightTicks(ticks) {
    const seconds = Math.max(0, Math.floor((ticks * 600 - 1) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
/**
 * Capture 234/03282 (ticks 267, 415, 481, 559): the kill count (total_hespori_kills, through Combat
 * Achievements), then the fight duration against the personal best; nothing else. A fight that
 * ties the best is not a new one (tick 481: "0:28. Personal best: 0:28").
 */
const SPEED_TASKS = [["Hespori Speed-Trialist", 48], ["Hespori Speed-Chaser", 36]];
function announceKill(fight) {
    const { player } = fight;
    const farm = Patches.farmFor(player);
    const ticks = core.World.getProcessCycle() - (fight.startedAt ?? core.World.getProcessCycle());
    const best = Number(farm.hesporiBestTicks) || 0;
    const newBest = !best || ticks < best;
    if (newBest) {
        farm.hesporiBestTicks = ticks;
        core.PluginManager.emitCustomEvent("boss:personal-best", { player, boss: "Hespori", ticks });
    }
    const duration = newBest
        ? `Fight duration: <col=ff0000>${formatFightTicks(ticks)}</col> (new personal best)`
        : `Fight duration: <col=ff0000>${formatFightTicks(ticks)}</col>. Personal best: ${formatFightTicks(best)}`;
    let announced = false;
    const request = { player, monster: "Hespori", announce: (kills) => {
        announced = true;
        sendBossKillCount(player, `Your Hespori kill count is: <col=ff0000>${kills}</col>.`);
        player.sendMessage(duration);
    } };
    core.PluginManager.emitCustomEvent("combat-achievements:kill", request);
    if (!announced) player.sendMessage(duration);
    // The kill is counted here (combat-achievements data/monsters.json countedByEvent), so the derived
    // speed rules no longer judge it: Speed-Trialist/Speed-Chaser, "Kill the Hespori in less than
    // 48/36 seconds.", are judged from the fight-duration clock, 0.6 s a tick as the derived rule did.
    const complete = (task) => core.PluginManager.emitCustomEvent("combat-achievements:complete", { player, task });
    for (const [task, seconds] of SPEED_TASKS) if (ticks * 0.6 < seconds) complete(task);
    Achievements.killed(fight);
}
function finishQuestHespori(fight) {
    if (!FIGHTS.has(fight.player)) return;
    finishVines(fight);
    for (const flower of fight.flowers) core.World.getRemoveNPCQueue().push(flower);
    FIGHTS.delete(fight.player);
    core.PluginManager.emitCustomEvent("hespori:quest-defeated", { player: fight.player });
}
/** "npc-drops:claim": the quest Hespori pays no loot, so its death rolls nothing, a Deadman sigil included. */
function questHesporiClaim(claim) {
    const fight = NPC_FIGHTS.get(claim.npc);
    if (fight?.quest && fight.boss === claim.npc) claim.handled = true;
}
function questHesporiDeath({ npc }) {
    const fight = NPC_FIGHTS.get(npc);
    if (fight?.quest && fight.boss === npc) finishQuestHespori(fight);
}
/**
 * The Echo Hespori is dead: the Echo service credits it (kill count, time and the Echo equipment
 * roll), the dead Hespori stays where it stood, and a tick later the player is back in the cave,
 * where the patch holds the harvest: the normal table's roll and any Echo equipment.
 */
function completeEcho(fight, npc) {
    if (fight.completed || fight.ended) return;
    fight.completed = true;
    fight.echo?.killed(npc);
    const completion = { player: fight.player, boss: "hespori", token: fight.echoToken, npcs: [npc],
        // Live's time stops the tick before the kill count, counted from the Hespori's appearance.
        endedAt: core.World.getProcessCycle() - 1,
        deliver: drops => { fight.harvest.push(...harvestItems(drops)); } };
    api.emitCustomEvent("echo-boss:completed", completion);
    fight.accepted = completion.completed === true;
    flushEchoHarvest(fight);
    const outTicks = EchoHespori.data.kill.outTicks;
    core.TaskManager.submit(new (class extends core.Task {
        constructor() { super(outTicks, false); }
        execute() { this.stop(); leaveEcho(fight); }
    })());
}
/**
 * An accepted Echo's harvest (the table's roll and the Echo equipment, whichever comes first) goes
 * into the patch once the player is back in the cave; a refused one's is dropped.
 */
function flushEchoHarvest(fight) {
    if (!fight.completed) return;
    if (!fight.accepted) { fight.harvest = []; fight.tableLoot = null; return; }
    if (fight.tableLoot) { fight.harvest.push(...fight.tableLoot); fight.tableLoot = null; }
    if (fight.left && fight.harvest.length) addEchoHarvest(fight.player, fight.harvest.splice(0));
}
/** Back in the Hespori cave on the same tile, the harvest in the patch. */
function leaveEcho(fight) {
    if (fight.ended) return;
    const { player } = fight;
    const inside = player.getArea() === fight.area && player.isRegistered() && player.getHitpoints() > 0;
    const at = player.getLocation().clone();
    hesporiLogout({ player });
    fight.left = true;
    flushEchoHarvest(fight);
    if (!inside) return;
    player.getArea()?.leave(player, false);
    new HesporiArea().enter(player);
    player.moveTo(at);
}
function hesporiLogout({ player, logout = false }) {
    cancelWarning({ player });
    VINE_TASKS.get(player)?.release();
    const fight = FIGHTS.get(player);
    if (!fight) return;
    if (!fight.quest && !fight.echoToken) Patches.stateFor(player, fight.patch).hesporiFight = false;
    for (const npc of [fight.boss, ...fight.flowers]) if (npc) core.World.getRemoveNPCQueue().push(npc);
    FIGHTS.delete(player);
    if (fight.echoToken) {
        if (logout) player.setLocation(EXIT.clone());
        fight.echo?.stop();
        fight.ended = true;
        // Credited and gone before the move back: the harvest still goes into the patch.
        if (fight.completed) { fight.left = true; flushEchoHarvest(fight); }
        player.getMovementQueue().setBlockMovement(false);
        ECHO_FIGHTS.delete(player);
        player.setAttribute(ECHO_INSIDE_ATTRIBUTE, null);
        player.getCombat().reset();
        player.getCombat().getHitQueue().clear();
        for (const npc of [fight.boss, ...fight.flowers]) { npc?.getCombat().reset(); npc?.getCombat().getHitQueue().clear(); }
        api.emitCustomEvent("echo-boss:release", { player, token: fight.echoToken });
        Patches.syncPatch(player, fight.patch);
    }
}
function hesporiDeathDrop(event) {
    const fight = FIGHTS.get(event.player);
    if (!fight || fight.quest || !event.dropEligible) return;
    keepForArno(event.player, fight, event.item);
    event.suppressDefaultDrop = true;
    event.handled = true;
}
/**
 * Once per unsafe death, also when it loses nothing: what Arno held from an earlier one is lost. In the fight he also
 * takes what hesporiDeathDrop never sees: untradeables, a looting bag's contents and the like.
 */
function hesporiDeathDrops(event) {
    const fight = FIGHTS.get(event.player);
    if (!fight?.deathCaptured) loseArnosItems(event.player);
    if (!fight || fight.quest) return;
    for (const item of takeLost(event)) keepForArno(event.player, fight, item);
}
function loseArnosItems(player) {
    const farm = player.getAttribute(Patches.FARM_ATTRIBUTE);
    if (!farm?.deathbank?.length) return;
    farm.deathbank = [];
    farm.deathbankPaid = false;
}
function keepForArno(player, fight, item) {
    const farm = Patches.farmFor(player);
    if (!fight.deathCaptured) { farm.deathbank = []; farm.deathbankPaid = false; fight.deathCaptured = true; }
    farm.deathbank.push({ id: item.getId(), amount: item.getAmount(), meta: core.Item.cloneMeta(item.getMeta()) });
}
function hesporiPlayerDeath(event) {
    VINE_TASKS.get(event.player)?.release();
    const fight = FIGHTS.get(event.player);
    if (fight?.echoToken) hesporiLogout(event);
}
function hesporiNpc(event) {
    if (event.definition?.getName() !== "Arno" || event.definition.getActions()?.[event.clickType - 1]?.toLowerCase() !== "collect") return;
    event.handled = true;
    const { player } = event;
    const farm = Patches.farmFor(player);
    if (!farm.deathbank?.length) { player.sendMessage("Arno has no items for you."); return; }
    Patches.choose(player, [[farm.deathbankPaid ? "Collect your items" : "Retrieve items (25,000 coins)", () => {
        if (!player.getLocation().isWithinDistance(event.npc.getLocation(), 5)) return;
        if (!farm.deathbankPaid) {
            if (player.getInventory().getAmount(core.ItemIdentifiers.COINS) < 25000) { player.sendMessage("You need 25,000 coins."); return; }
            player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, 25000);
            farm.deathbankPaid = true;
        }
        const inventory = player.getInventory();
        for (let index = 0; index < farm.deathbank.length;) {
            const saved = farm.deathbank[index];
            const item = new core.Item(saved.id, saved.amount, saved.meta);
            const amount = inventory.getAddableAmount(item);
            if (amount <= 0) { index++; continue; }
            inventory.addItem(item.setAmount(amount));
            saved.amount -= amount;
            if (saved.amount <= 0) farm.deathbank.splice(index, 1);
            else index++;
        }
    }]]);
}
/**
 * "group-ironman:wipe-tradeables" { player, lost(id, amount) }: a leaver who stays a ranked Group
 * Ironman loses what Arno holds that they lose (Wiki, Group Ironman Mode: "Items in an Item
 * Retrieval Service"). In place, as Arno's Collect does: a Hespori warning keeps its bank.
 */
function wipeForGroupIronman({ player, lost }) {
    const bank = player.getAttribute(Patches.FARM_ATTRIBUTE)?.deathbank;
    if (!Array.isArray(bank) || typeof lost !== "function") return;
    for (let index = bank.length - 1; index >= 0; index--) {
        if (bank[index] && lost(bank[index].id, bank[index].amount)) bank.splice(index, 1);
    }
}
function hesporiCave(event) {
    const { player, location, definition } = event;
    if (!definition?.getName()?.toLowerCase().includes("cave") || location.x < 1216 || location.x > 1279) return;
    const action = definition.getInteractions()?.[event.clickType - 1]?.toLowerCase();
    if (location.y > 10048 && location.y < 10112 && ["exit", "quick-exit"].includes(action)) {
        event.handled = true;
        hesporiLogout({ player });
        player.getArea()?.leave(player, false);
        player.moveTo(EXIT.clone());
    } else if (location.y > 3700 && location.y < 3730 && action === "enter") {
        event.handled = true;
        // A league character carrying the echo orb is asked first ("echo-boss:entry").
        const entry = { player, boss: "hespori", enter: () => enterCave(player), handled: false };
        core.PluginManager.emitCustomEvent("echo-boss:entry", entry);
        if (!entry.handled) entry.enter();
    }
}
function enterCave(player) {
    const area = new HesporiArea();
    player.getArea()?.leave(player, false);
    area.enter(player);
    player.moveTo(ENTRY.clone());
}

/**
 * The orb's Yes: the player's Hespori patch is reset (any seed in it is lost), the screen fades,
 * and a tick later the player is in their own copy of the cave with the Echo Hespori and its
 * fourteen dormant flowers; the screen fades back in the tick after. The fight is EchoHespori.Farming.js.
 */
function startEcho(request) {
    if (request.boss !== "hespori" || request.handled) return;
    request.handled = true;
    const { player } = request;
    if (FIGHTS.has(player)) return;
    const claim = { player, boss: "hespori", token: null };
    api.emitCustomEvent("echo-boss:claim", claim);
    if (!claim.token) return;
    const patch = hesporiPatch();
    const area = new HesporiArea();
    const fight = { player, patch, area, echoToken: claim.token, variant: "echo", boss: null,
        flowers: [], phase: 0, attacks: 0, harvest: [], yesAt: player.getLocation().clone() };
    fight.echo = new EchoHespori.EchoHespori(fight, request.random ?? Math.random);
    fight.echo.onKill = npc => completeEcho(fight, npc);
    FIGHTS.set(player, fight);
    ECHO_FIGHTS.set(player, fight);
    // Held where they stand until the Echo appears.
    player.getMovementQueue().setBlockMovement(true).reset();
    fade(player, true);
    const steps = [[1, () => spawnEcho(fight)], [2, () => fade(player, false)], [3, () => player.getPacketSender().closeSubInterface?.(OVERLAY_ATMOSPHERE_UID)]];
    for (const [ticks, step] of steps) {
        core.TaskManager.submit(new (class extends core.Task {
            constructor() { super(ticks, false); }
            execute() { this.stop(); if (ECHO_FIGHTS.get(player) === fight && !fight.ended) step(); }
        })());
    }
}
/** The fade overlay, as other fades into a place send it: script 948 over 50 cycles. */
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
function fade(player, out) {
    const { overlay, script, cycles } = EchoHespori.data.entry.fade;
    const args = out ? [0, 255, 0, 0, cycles] : [0, 0, 0, 255, cycles];
    player.getPacketSender().sendSubInterface?.(OVERLAY_ATMOSPHERE_UID, overlay, 1, { postScripts: [{ scriptId: script, args }] });
}
function spawnEcho(fight) {
    const { player, patch, area, echoToken } = fight;
    const { entry } = EchoHespori.data;
    try {
        if (!player.isRegistered() || player.getHitpoints() <= 0) throw new Error("Echo Hespori: the player has gone");
        // Held since the Yes, so only a teleport moves them: one cast during the fade leaves the Echo.
        const at = player.getLocation();
        if (at.getX() !== fight.yesAt.getX() || at.getY() !== fight.yesAt.getY() || at.getZ() !== fight.yesAt.getZ()) throw new Error("Echo Hespori: the player has left");
        // Wiki, Hespori (Echo): fighting it resets the patch, discarding any seed planted there.
        Patches.clearPatch(player, patch);
        player.getMovementQueue().setBlockMovement(false);
        player.getArea()?.leave(player, false);
        area.enter(player);
        player.moveTo(new core.Location(entry.player[0], entry.player[1], 0));
        player.setAttribute(ECHO_INSIDE_ATTRIBUTE, true);
        fight.boss = spawn(fight, core.NpcIdentifiers.HESPORI, patch.x, patch.y);
        // Live times the Echo from the Hespori's appearance.
        const configure = { player, boss: "hespori", role: "boss", npc: fight.boss, token: echoToken, configured: false, timeFromNow: true };
        api.emitCustomEvent("echo-boss:configure", configure);
        if (!configure.configured) throw new Error("Echo Hespori could not be configured");
        fight.maxHitpoints = fight.boss.getMaxHitpoints();
        fight.boss.setAttribute(core.CombatFactory.RECOIL_IMMUNE_ATTRIBUTE, true);
        fight.boss.performAnimation(new core.Animation(ANIMATION.SPAWN));
        player.getPacketSender().sendSound(entry.spawnSound, 1, 0);
        fight.echo.begin(spawn);
        const combat = fight.boss.getCombat();
        combat.setAttackDelay(entry.firstAttackTicks);
        combat.attack(player);
        Patches.syncPatch(player, patch);
    } catch (error) {
        const inside = player.getArea() === area;
        hesporiLogout({ player });
        if (inside) { area.leave(player, false); player.moveTo(EXIT.clone()); }
        fade(player, false);
        player.sendMessage("The Echo encounter could not be started.");
        api.log?.(String(error));
    }
}

/** A harvest saved before Echo harvests went to the patch moves to the patch once no crop grows there. */
function echoLogin({ player }) {
    const saved = player.getAttribute(ECHO_LOOT_ATTRIBUTE) ?? [];
    if (saved.length && addEchoHarvest(player, saved, false)) player.setAttribute(ECHO_LOOT_ATTRIBUTE, []);
    if (!player.getAttribute(ECHO_INSIDE_ATTRIBUTE)) return;
    player.setAttribute(ECHO_INSIDE_ATTRIBUTE, null);
    player.moveTo(EXIT.clone());
}
function echoShutdown() { for (const player of [...ECHO_FIGHTS.keys()]) hesporiLogout({ player, logout: true }); }
function attachEcho(pluginApi) {
    api = pluginApi;
    api.persistAttribute(ECHO_LOOT_ATTRIBUTE, []);
    api.persistAttribute(ECHO_INSIDE_ATTRIBUTE, undefined, { boundToPlace: true });
    api.onCustomEvent("echo-boss:start", startEcho);
    api.onPlayerLogin(echoLogin);
    api.onServerShutdown(echoShutdown);
}

/** The fight a player is in, or an NPC belongs to. */
const fightOf = (mobile) => FIGHTS.get(mobile) ?? NPC_FIGHTS.get(mobile) ?? null;
const attachAchievements = (pluginApi) => Achievements.attach(pluginApi, fightOf);

Object.assign(module.exports, { attachAchievements, attachEcho, startEcho, echoDamageApply, ECHO_FIGHTS });

Object.assign(module.exports, { describeEncounters, formatFightTicks, VINES_MESSAGE, warningInterfaceChanged, reentryAction, questHesporiDeath, questHesporiClaim, answerQuestMusic, challengeHespori, harvestHespori, HesporiCombat, hesporiNpcPoison, hesporiHitRoll, hesporiCanAttack, hesporiImmune, hesporiThrallAttack, hesporiHit, hesporiDamage, hesporiInput, hesporiProcess, keepQuestHesporiEngaged, hesporiLoot, hesporiLogout, hesporiDeathDrop, hesporiDeathDrops, loseArnosItems, hesporiPlayerDeath, hesporiNpc, hesporiCave, wipeForGroupIronman });
