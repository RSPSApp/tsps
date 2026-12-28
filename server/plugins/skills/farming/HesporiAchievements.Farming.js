/**
 * The Hespori's own Combat Achievements (docs/combat-achievements.md), for the Farming Guild fight
 * only: not the quest's Hespori, nor the Echo. Rules from each task's Wiki page:
 * - Hesporisn't (revision 15146412): a special attack's last hit kills it, or a shot whose bolt's
 *   enchantment went off. The Ancient Warriors' weapons' specials don't count.
 * - Weed Whacker (15266071): one set of four flowers dead within 5 seconds, 8 ticks, counted from
 *   the first to die (the page's own method takes the first flower as the start). It finishes as the
 *   fourth dies.
 * - Plant-Based Diet (14940860): no prayer point lost from the start of the fight to the kill, except
 *   what a thrall costs.
 * No recording has any of the three finish or fail, so no failure line is sent.
 */
const core = require("./Core.Farming");
const FinishingHit = require("../../achievements/combatachievements/FinishingHit.CombatAchievements");

const FLOWERS = 4;
const WEED_WHACKER_TICKS = 8;
const ANCIENT_WARRIORS = /^(Corrupted )?(Vesta's|Statius's|Morrigan's|Zuriel's) /i;

let api = null;
let fightOf = () => null;
let finisher = null;

const complete = (player, task) => api.emitCustomEvent("combat-achievements:complete", { player, task });

/** A Farming Guild fight began. */
function started(fight) {
    fight.achievements = { lostPrayer: false, thrall: null };
}

/** A new set of four flowers is up. */
function flowersAppeared(fight) {
    fight.fallen = { since: null, flowers: new Set() };
}

function flowerDied(fight, flower) {
    if (!fight.achievements || fight.fallen.flowers.has(flower)) return;
    const { fallen } = fight;
    const now = core.World.getProcessCycle();
    fallen.flowers.add(flower);
    fallen.since ??= now;
    if (fallen.flowers.size === FLOWERS && now - fallen.since <= WEED_WHACKER_TICKS) complete(fight.player, "Weed Whacker");
}

/** Any prayer point that goes while the Hespori lives, whatever took it and even if it's restored at once. */
function levelChanged({ player, skill, previous, current }) {
    if (skill !== core.Skill.PRAYER || current >= previous) return;
    const fight = fightOf(player);
    if (!fight?.achievements || fight.boss.getHitpoints() <= 0) return;
    const { thrall } = fight.achievements;
    fight.achievements.thrall = null;
    if (thrall?.tick === core.World.getProcessCycle() && previous - current <= thrall.cost) return;
    fight.achievements.lostPrayer = true;
}

/** Sent just before the cast takes its prayer points. */
function thrallSummoned({ player, prayerCost }) {
    const state = fightOf(player)?.achievements;
    if (state) state.thrall = { tick: core.World.getProcessCycle(), cost: prayerCost };
}

/** A flower killed by damage that isn't an attack's hit (a thrall's, a burn's). */
function damaged({ target }) {
    const fight = target.isNpc() && target.getHitpoints() <= 0 ? fightOf(target) : null;
    if (fight?.flowers.includes(target)) flowerDied(fight, target);
}

function finishedOff({ player, boss }) {
    const finish = finisher.of(boss);
    if (finish?.player !== player || !finish.last) return false;
    return finish.boltEffect || (finish.special != null && !ANCIENT_WARRIORS.test(finish.weapon));
}

/** The kill has been counted and its time told. */
function killed(fight) {
    if (!fight.achievements) return;
    if (finishedOff(fight)) complete(fight.player, "Hesporisn't");
    if (!fight.achievements.lostPrayer) complete(fight.player, "Plant-Based Diet");
}

/** `findFight` gives the fight a player is in, or an NPC belongs to. */
function attach(pluginApi, findFight) {
    api = pluginApi;
    fightOf = findFight;
    finisher = FinishingHit.watch(api, (npc) => fightOf(npc)?.boss === npc);
    api.onCustomEvent("magic:thrall-summoned", thrallSummoned);
    api.onCustomEvent("skills:current-level-changed", levelChanged);
    api.onCustomEvent("combat:damage-applied", damaged);
}

module.exports = { attach, started, flowersAppeared, flowerDied, killed };
