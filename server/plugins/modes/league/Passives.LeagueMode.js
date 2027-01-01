/**
 * The relic tiers' passive effects other than the XP rate (docs/leagues.md; the Wiki's Relics
 * pages' "Tier N" bullets; data: leagues.json `passives`). Each applies to a league character
 * from the 1-based tier its `fromTier` names, read from the highest tier the character chose
 * (`league:highest-tier`, LeagueRelics), and never to a main character or a plain world. The
 * effects live where the game decides them: running's energy drain (the drain modifier), the
 * combat skills' XP (the can-gain-experience hook), minigame points (`minigame:points`, asked by
 * each minigame as it awards them), Slayer task points and superiors (`slayer:task-reward`,
 * `slayer:superior-spawn`, asked by the Slayer plugin) and clue scrolls dropping as scroll boxes
 * (`treasure-trails:scroll-boxes`, asked by ClueCapacity). The drop boost is
 * BoostedDrops.LeagueMode.js.
 */
const Common = require("./Common.LeagueMode");

/** The passive `key` of the player's league if its gate tier (`fromTier`, a number) is reached, else null. */
function passive(player, key) {
  const type = Common.leagueOf(player);
  if (type === null) return null;
  const entry = Common.passives(type)[key];
  if (!entry || typeof entry.fromTier !== "number") return null;
  return Common.highestTier(player) + 1 >= entry.fromTier ? entry : null;
}

/** The value of the passive `key` for the highest tier reached (`fromTier` a map of tier -> value), or null below its first tier. */
function tierValue(player, key) {
  const type = Common.leagueOf(player);
  if (type === null) return null;
  const entry = Common.passives(type)[key];
  if (!entry || typeof entry.fromTier !== "object") return null;
  const reached = Common.highestTier(player) + 1;
  let best = null;
  for (const [from, value] of Object.entries(entry.fromTier)) {
    if (reached >= Number(from) && (best === null || Number(from) > best.from)) best = { from: Number(from), value: Number(value) };
  }
  return best?.value ?? null;
}

/** Run energy is never drained whilst running (tier 1 of both leagues). */
function runEnergyDrain(entity, amount) {
  return passive(entity, "runEnergy") ? 0 : amount;
}

/** Farming ticks every minute instead of five (tier 1 of Raging Echoes and Demonic Pacts): `farming:player-growth-rate`, asked as a farm is read. */
function farmingTicks(request) {
  const ticks = passive(request.player, "farmingTicks");
  if (ticks) request.rate *= ticks.multiplier;
}

/** `prif-rabbit:instanced`: the leagues whose elven rabbit cave is private (Demonic Pacts). */
function rabbitCave(request) {
  if (passive(request.player, "instancedRabbitCave")) request.instanced = true;
}

/** Raging Echoes tier 3: the combat skills' XP, Hitpoints and Prayer included, x2 on top of the league's rate. */
function combatExperience(event) {
  const combat = passive(event.player, "combatXp");
  if (!combat) return;
  const { Skill } = Common.core;
  if (combat.skills.some((name) => Skill[name] === event.skill)) event.multiplier *= combat.multiplier;
}

/** `minigame:points` { player, minigame, points }: the points a minigame the passive lists is about to award, multiplied. */
function minigamePoints(request) {
  if (!request?.player || !(request.points > 0)) return;
  const type = Common.leagueOf(request.player);
  if (type === null || !Common.passives(type).minigamePoints?.minigames?.includes(request.minigame)) return;
  const multiplier = tierValue(request.player, "minigamePoints");
  if (multiplier) request.points = Math.floor(request.points * multiplier);
}

/**
 * `minigame:chance` { player, minigame, kind, multiplier }: a find the passive lists (`chances`, minigame:kind: the
 * Mining Guild's minerals, Motherlode Mine's nuggets, the Rogues' Den lobby safe, Fossil Island's fossils) is that
 * many times as likely, at the points' rate (the Wiki's "Boosted minigame points" lists them with the others).
 */
function minigameChance(request) {
  if (!request?.player) return;
  const type = Common.leagueOf(request.player);
  const rules = type === null ? null : Common.passives(type).minigamePoints;
  if (!rules?.chances?.includes(`${request.minigame}:${request.kind}`)) return;
  const multiplier = tierValue(request.player, "minigamePoints");
  if (multiplier) request.multiplier = (Number(request.multiplier) || 1) * multiplier;
}

/** `big-chompy-bird-hunting:kill-credit` { player, kills }: a chompy kill counts as many as the points' rate (the Wiki's "Chompy bird killcount"). */
function chompyKills(request) {
  if (!request?.player) return;
  const type = Common.leagueOf(request.player);
  if (type === null || !Common.passives(type).minigamePoints?.chompyKills) return;
  const multiplier = tierValue(request.player, "minigamePoints");
  if (multiplier) request.kills = Math.max(request.kills, multiplier);
}

/** `minigame:closed` { player, minigame, closed }: the minigames the league shuts (Nightmare Zone, Last Man Standing, Bounty Hunter; Mahogany Homes in II, the PvP Arena in IV). */
function minigameClosed(request) {
  const type = request?.player ? Common.leagueOf(request.player) : null;
  if (type !== null && Common.passives(type).minigamesOff?.minigames?.includes(request.minigame)) request.closed = true;
}

/** `sailing:can-board` { player, allow, reason }: no league has Sailing (leagues.json `_sailingBlocked`). */
function sailingBlocked(request) {
  if (!request?.player || Common.leagueOf(request.player) === null) return;
  request.allow = false;
  request.reason = "Sailing is disabled in this League.";
}

/**
 * The quests that need Sailing. The Wiki's pages say Pandemonium, Prying Times, Current Affairs, Troubled Tortugans and
 * The Red Reef can't be done in Demonic Pacts; Crab Quest and Fallen From Grace came later and start across the sea.
 */
const SAILING_QUESTS = new Set(["pandemonium", "prying_times", "current_affairs", "troubled_tortugans", "the_red_reef", "crab_quest", "fallen_from_grace"]);

/** `quest:closed` { player, key, closed }: no league has Sailing, so its quests can't be started. */
function sailingQuestClosed(request) {
  if (request?.player && SAILING_QUESTS.has(request.key) && Common.leagueOf(request.player) !== null) request.closed = true;
}

/** Joining Demonic Pacts completes "I was here first!" (Wiki: League changes); with no task line or popup (rsprox 238/01219); completing it again does nothing. */
function hereFirst({ player }) {
  if (!player || Common.leagueOf(player) !== 6) return;
  Common.later(player, 1, () => Common.api.emitCustomEvent("combat-achievements:complete", { player, task: "I was here first!", silent: true, unlockMessages: true }));
}

/** `cox:unique-weights` { player, challenge, weights }: Demonic Pacts' Challenge Mode scrolls are rarer. */
function coxUniqueWeights(request) {
  const type = request?.player && request.challenge ? Common.leagueOf(request.player) : null;
  const rule = type === null ? null : Common.passives(type).coxChallengeWeights;
  if (rule) Object.assign(request.weights, rule.weights);
}

/** `forestry:event-odds` { player, multiplier }: Demonic Pacts' chopping before an event counts three times. */
function forestryEventOdds(request) {
  const type = request?.player ? Common.leagueOf(request.player) : null;
  const rule = type === null ? null : Common.passives(type).forestry;
  if (rule) request.multiplier *= rule.multiplier;
}

/** Demonic Pacts' starting master is Chaeldar: master levels do not gate assignments. Task requirements still apply. */
function slayerMasterAccess(request) {
  // Every character meets combat level 3.
  if (request?.player && Common.leagueOf(request.player) === 6) Object.assign(request, { allowed: true, combat: 3 });
  const rules = request?.player ? passive(request.player, "slayerMasters") : null;
  if (rules) request.combat = rules.combat;
  if (rules) request.allowed = request.player.getSkillManager().getCombatLevel() >= rules.combat
    && request.player.getSkillManager().getMaxLevel(Common.api.core.Skill.SLAYER) >= request.master.slayer;
}

/** `slayer:task-combat`: the combat levels the league gives a task between, where they are not the main game's. */
function slayerTaskCombat(request) {
  const rules = passive(request.player, "slayerTaskCombat");
  if (!rules) return;
  request.min = rules.min[request.task.displayName] ?? request.min;
  request.max = rules.max[request.task.displayName] ?? request.max;
}

const KRYSTILIA = 7;

/** `slayer:base-points`: every master awards the league's points. */
function slayerBasePoints(request) {
  const rules = passive(request.player, "slayerMasters");
  if (rules) request.points = rules.points;
}

/**
 * `slayer:task-weights`: one weight for a task whichever master is asked (rows are copied, not changed). A task off the
 * league's list is given only when the master has none on it, and one the player has outgrown (`belowCombat`) only when
 * the master has nothing else.
 */
function slayerTaskWeights(request) {
  const rules = passive(request.player, "slayerMasters");
  if (!rules) return;
  const combat = request.player.getSkillManager().getCombatLevel();
  const fitting = request.choices.filter((entry) => combat < (rules.belowCombat[entry.task.displayName] ?? Infinity));
  if (fitting.length) request.choices = fitting;
  const listed = request.choices.filter((entry) => rules.weights[entry.task.displayName] !== undefined);
  if (listed.length) request.choices = listed.map((entry) => ({ ...entry, weight: rules.weights[entry.task.displayName] }));
}

/** `slayer:keys-anywhere`: a task target killed in the Wilderness may drop Larran's key, whoever gave the task. */
function wildernessTaskKeys(request) {
  if (request.offTask || !request.npc || !passive(request.player, "slayerMasters")) return;
  if (Common.api.core.Wilderness.isInLocation(request.npc.getLocation())) request.masters.push(KRYSTILIA);
}

/** `nightmare-zone:point-price`: the league's Dominic sells reward points. */
function nightmarePointPrice(request) {
  const price = passive(request.player, "nightmarePointPrice");
  if (price) request.coins = price.coins;
}

/** `slayer:task-reward` { player, master, freeTasks, multiplier }: 5x task points, from the first task. */
function slayerTaskReward(request) {
  const slayer = request?.player ? passive(request.player, "slayer") : null;
  if (!slayer) return;
  request.freeTasks = Math.min(request.freeTasks, slayer.freeTasks);
  request.multiplier *= slayer.pointsMultiplier;
}

/** `slayer:superior-spawn` { player, npc, unlocked, chance }: Bigger and Badder for free, superiors 1 in 50. */
function superiorSpawn(request) {
  const slayer = request?.player ? passive(request.player, "slayer") : null;
  if (!slayer) return;
  if (slayer.biggerAndBadder) request.unlocked = true;
  request.chance = Math.min(request.chance, slayer.superiorChance);
}

/** `treasure-trails:scroll-boxes` { player, unlocked, capacity }: every clue drops as a stackable scroll box, without a limit. */
function scrollBoxes(request) {
  if (!request?.player || !passive(request.player, "scrollBoxes")) return;
  request.unlocked = true;
  request.capacity = Number.POSITIVE_INFINITY;
}

const REFUNDED_ATTRIBUTE = "league:bigger-and-badder-refunded";

/**
 * Wiki (Trailblazer Reloaded League/Relics, tier 4): "If already purchased, 150 slayer reward points
 * are refunded." Once, when the tier is reached (or at the next login) by a character that bought the
 * unlock before the passive gave it.
 */
function refundBiggerAndBadder({ player }) {
  const slayer = player ? passive(player, "slayer") : null;
  if (!slayer?.refundPoints || player.getAttribute(REFUNDED_ATTRIBUTE)) return;
  const unlock = { player, name: "Bigger and Badder", unlocked: false };
  Common.api.emitCustomEvent("slayer:has-unlock", unlock);
  // Settled at the first check with the passive on: buying it after the tier is not "already purchased".
  player.setAttribute(REFUNDED_ATTRIBUTE, true);
  if (!unlock.unlocked) return;
  Common.api.emitCustomEvent("slayer:grant-points", { player, points: slayer.refundPoints });
  player.sendMessage(`You are refunded ${slayer.refundPoints} Slayer reward points for Bigger and Badder.`);
}

function refundBiggerAndBadderLater({ player }) {
  Common.later(player, 1, () => refundBiggerAndBadder({ player }));
}

/** `loot-keys:disabled` { player, disabled }: loot keys are off on Raging Echoes and Demonic Pacts worlds. */
function lootKeysOff(request) {
  if (passive(request.player, "lootKeysOff")) request.disabled = true;
}

/** `soul-wars:spend-cap`: Trailblazer Reloaded spends at most 1,000 Zeal Tokens at once. */
function soulWarsSpend(request) {
  const cap = passive(request.player, "soulWarsSpendCap");
  if (cap) request.max = Math.min(request.max, cap.max);
}

/** `revenant-caves:fee`: waived in the Wilderness of Trailblazer Reloaded, Raging Echoes and Demonic Pacts. */
function revenantFee(request) {
  if (passive(request.player, "revenantFeeWaived")) request.fee = 0;
}

/**
 * `revenant-caves:counts-as-pvp` { player, pvp }: a league's death to no player in the caves makes a grave, as elsewhere
 * (official, Chambers of Xeric Changes, 29 November 2023: "On Leagues worlds, dying to revenants no longer drops certain
 * Inventory items to the ground instead of your gravestone"). Ours: in every league.
 */
function revenantDeath(request) {
  if (Common.leagueOf(request.player) !== null) request.pvp = false;
}

/** `agility-dispenser:rules`: no fee, and a death keeps the lap count (Raging Echoes' and Demonic Pacts' Wilderness). */
function wildernessAgility(rules) {
  if (!passive(rules.player, "wildernessAgilityFree")) return;
  rules.fee = 0;
  rules.deathKeepsStreak = true;
}

/** `agility:mark-overlevel`: marks of grace are not cut for out-levelling a course. */
function markOverlevel(request) {
  if (passive(request.player, "noMarkOverlevelPenalty")) request.applies = false;
}

/** The shops a league disables (`disabledShops.shops`): Blast Furnace's Ore seller. */
function disabledShop(event) {
  if (passive(event.player, "disabledShops")?.shops.includes(event.shopId)) event.allow = false;
}

/** A player's kill in the Wilderness, or soon after leaving it, that counts as a PvP death (EscapeDeath.Wilderness.js). */
function isWildernessDeath(player) {
  const query = { player, pvp: Common.core.Wilderness.isIn(player) };
  Common.api.emitCustomEvent("wilderness:pvp-death", query);
  return query.pvp;
}

/** Trailblazer Reloaded: a PvP death in the Wilderness loses nothing, so nothing is dropped or destroyed. */
function pvpKeepsItems(event) {
  const { player, killer } = event;
  if (!killer || killer === player || !passive(player, "pvpKeepsItems") || !isWildernessDeath(player)) return;
  event.shouldDrop = false;
}

/** The victims of a Wilderness PvP death treated as PvM (their grave goes to the respawn point), and when. */
const pvpAsPvm = new WeakMap();

/**
 * `player-death:treat-as-pvm` { player, killer, preview, pvm }: a Wilderness PvP death is a PvM death (items to a grave).
 * `preview`: only the Items Kept on Death screen asks. It has no PvP losses to show where such a death loses nothing either.
 */
function wildernessPvm(request) {
  const { player, preview } = request;
  if (!passive(player, "lootKeysOff") && !(preview && passive(player, "pvpKeepsItems"))) return;
  if (!isWildernessDeath(player)) return;
  request.pvm = true;
  if (preview) return;
  pvpAsPvm.set(request.player, { time: Date.now() });
}

/** `gravestones:grave-location` { player, location, tile }: that death's grave moves to the respawn point (Wiki, Areas/Wilderness). */
function pvpGraveLocation(request) {
  const death = pvpAsPvm.get(request.player);
  if (!death || Date.now() - death.time > 5000 || request.tile) return;
  const point = { player: request.player, location: null };
  Common.api.emitCustomEvent("respawn-point:location", point);
  // The league's own landing: a respawn point in a locked area lands at the league home (`league:respawn-tile`).
  const landing = { player: request.player, tile: point.location ?? Common.core.GameConstants.DEFAULT_LOCATION };
  Common.api.emitCustomEvent("league:respawn-tile", landing);
  const respawn = landing.tile;
  request.tile = { x: respawn.getX(), y: respawn.getY(), z: respawn.getZ() };
}

/**
 * The league world's respawn rule (Raging Echoes and Demonic Pacts): the recorded ticks for the rocks and trees measured in
 * league recordings (`respawn.rocks` / `respawn.trees`, by name), else the Wiki's "3x in most cases" (`divisor`), at least a tick.
 */
function respawnRule() {
  const type = Common.worldLeague();
  return type === null ? null : Common.passives(type).respawn ?? null;
}

function faster(ticks, recorded) {
  const rule = respawnRule();
  if (!rule || !Number.isFinite(ticks)) return ticks;
  // Recorded normal trees follow the main game's own roll (59-98): 14 to 18 a tenth each, 19 the other half.
  if (recorded === "scaled") return Math.min(20, Math.floor((ticks + 1) / 4)) - 1;
  if (Number.isFinite(recorded)) return Math.max(1, recorded);
  return rule.divisor > 1 ? Math.max(1, Math.floor(ticks / rule.divisor)) : ticks;
}

/**
 * "npc:respawn-ticks" { npc, ticks, leagueTicks? }, from removal to return. `leagueTicks` is what a league world recorded for
 * this NPC (the Alchemical Hydra's lair), and is used as it is. Otherwise the main game's whole cycle is a tick longer than
 * that wait, and a league world takes a third of the cycle, rounded down (49 -> 15, 29 -> 9, 24 -> 7, 14 -> 4). Every NPC
 * recorded returning on both kinds of world follows it (docs/npc-respawns.md).
 */
function respawnNpc(request) {
  const rule = respawnRule();
  if (!rule) return;
  if (Number.isFinite(request.leagueTicks)) {
    request.ticks = Math.max(1, request.leagueTicks);
    return;
  }
  if (!(rule.divisor > 1) || !Number.isFinite(request.ticks)) return;
  request.ticks = Math.max(1, Math.floor((request.ticks + 1) / rule.divisor) - 1);
}

function respawnRock(request) {
  request.ticks = faster(request.ticks, respawnRule()?.rocks?.[request.rock]);
}

function respawnTree(event) {
  if (!event.handled) event.respawnTicks = faster(event.respawnTicks, respawnRule()?.trees?.[event.tree?.name]);
}

/** "ground-item:respawn" { item, ticks }: a taken ground item comes back in a third of its wait. */
function respawnItem(request) {
  request.ticks = faster(request.ticks);
}

/** `minigame:xp-reward` { player, minigame, allow, message }: Raging Echoes sells no Soul Wars or Pest Control experience. */
function minigameXpReward(request) {
  const entry = passive(request.player, "minigameXpOff");
  if (!entry?.minigames.includes(request.minigame)) return;
  request.allow = false;
  request.message = entry.message;
}

/** `tormented-synapse:instant` { player, instant }: Raging Echoes' Inspect converts a synapse to emberlight, a scorching bow or a purging staff. */
function synapseInstant(request) {
  if (passive(request.player, "synapseInstant")) request.instant = true;
}

/** `zulrah:damage-cap` { player, uncapped }: Raging Echoes and Demonic Pacts have no cap on a hit on Zulrah. */
function zulrahDamageCap(request) {
  if (passive(request.player, "zulrahUncapped")) request.uncapped = true;
}

/**
 * `raid:difficulty` { player, raid, hardMode, raidLevel, buffs }: Demonic Pacts' Chambers of Xeric Challenge
 * Mode, Theatre of Blood Hard Mode and 500+ Tombs of Amascut hit harder and have tougher monsters.
 */
function raidDifficulty(request) {
  const rules = passive(request.player, "raidDifficulty");
  if (!rules) return;
  if (request.raid === "toa" ? request.raidLevel >= rules.toaRaidLevel : request.hardMode) {
    request.buffs = { hitpoints: rules.hitpoints, defence: rules.defence, damage: rules.damage };
  }
}

/**
 * `raid:team-uniques` { player, raid, hardMode, raidLevel, team }: in Raging Echoes and Demonic Pacts a unique
 * in the Theatre of Blood's Hard Mode, or in a Tombs of Amascut raid at 500+, gives every raider one.
 */
function teamUniques(request) {
  const rules = passive(request.player, "teamUniques");
  if (!rules) return;
  if (request.raid === "tob" ? request.hardMode : request.raidLevel >= rules.toaRaidLevel) request.team = true;
}

/** `scythe:blood-cost` { player, runesPerCharge }: Raging Echoes' and Demonic Pacts' scythe of vitur charges with blood runes only. */
function scytheBloodCost(request) {
  const cost = passive(request.player, "scytheBloodRunes");
  if (cost) request.runesPerCharge = cost.runesPerCharge;
}

/** `wilderness-boss:gate` { player, open }: Demonic Pacts' Wilderness bosses need no medium Wilderness Diary. */
function wildernessBossGate(request) {
  if (passive(request.player, "wildernessBossesOpen")) request.open = true;
}

/**
 * `dizanas-quiver:ava-recovery` { player, recovery }: Demonic Pacts' Dizana's quiver saves ammo without an Ava's device applied (Wiki,
 * Demonic_Pacts_League: "ammo saving enabled by default"). The Wiki and the recordings give no rate: 80% (Ava's assembler's) is the
 * project owner's decision, with Ava's accumulator's 72% the alternative. Neither is sourced.
 */
function quiverAmmoSaving(request) {
  const entry = passive(request.player, "quiverAmmoSaving");
  if (entry) request.recovery = Math.max(request.recovery, entry.recovery);
}

module.exports = function attach(api) {
  api.persistAttribute(REFUNDED_ATTRIBUTE, false);
  // Login runs before Slayer restores its saved unlocks, so ask a tick later; the relic unlock is immediate.
  api.onCustomEvent("league:login", refundBiggerAndBadderLater);
  api.onCustomEvent("league:login", hereFirst);
  api.onCustomEvent("league:relic-unlocked", refundBiggerAndBadder);
  api.registerRunEnergyDrainModifier(runEnergyDrain);
  api.onCanGainExperience(combatExperience);
  api.onCustomEvent("farming:player-growth-rate", farmingTicks);
  api.onCustomEvent("minigame:closed", minigameClosed);
  api.onCustomEvent("sailing:can-board", sailingBlocked);
  api.onCustomEvent("quest:closed", sailingQuestClosed);
  api.onCustomEvent("cox:unique-weights", coxUniqueWeights);
  api.onCustomEvent("forestry:event-odds", forestryEventOdds);
  api.onCustomEvent("minigame:points", minigamePoints);
  api.onCustomEvent("minigame:chance", minigameChance);
  api.onCustomEvent("big-chompy-bird-hunting:kill-credit", chompyKills);
  api.onCustomEvent("slayer:master-access", slayerMasterAccess);
  api.onCustomEvent("slayer:task-reward", slayerTaskReward);
  api.onCustomEvent("slayer:superior-spawn", superiorSpawn);
  api.onCustomEvent("treasure-trails:scroll-boxes", scrollBoxes);
  api.onCustomEvent("dizanas-quiver:ava-recovery", quiverAmmoSaving);
  api.onShouldDropItemsOnDeath(pvpKeepsItems);
  api.onCustomEvent("loot-keys:disabled", lootKeysOff);
  api.onCustomEvent("soul-wars:spend-cap", soulWarsSpend);
  api.onCustomEvent("slayer:base-points", slayerBasePoints);
  api.onCustomEvent("slayer:task-weights", slayerTaskWeights);
  api.onCustomEvent("slayer:task-combat", slayerTaskCombat);
  api.onCustomEvent("slayer:keys-anywhere", wildernessTaskKeys);
  api.onCustomEvent("nightmare-zone:point-price", nightmarePointPrice);
  api.onCustomEvent("revenant-caves:fee", revenantFee);
  api.onCustomEvent("revenant-caves:counts-as-pvp", revenantDeath);
  api.onCustomEvent("agility-dispenser:rules", wildernessAgility);
  api.onCustomEvent("agility:mark-overlevel", markOverlevel);
  api.onCanShop(disabledShop);
  api.onCustomEvent("player-death:treat-as-pvm", wildernessPvm);
  api.onCustomEvent("gravestones:grave-location", pvpGraveLocation);
  api.onCustomEvent("npc:respawn-ticks", respawnNpc);
  api.onCustomEvent("ground-item:respawn", respawnItem);
  api.onCustomEvent("mining:respawn-ticks", respawnRock);
  api.onCustomEvent("woodcutting:deplete-tree", respawnTree);
  api.onCustomEvent("minigame:xp-reward", minigameXpReward);
  api.onCustomEvent("tormented-synapse:instant", synapseInstant);
  api.onCustomEvent("prif-rabbit:instanced", rabbitCave);
  api.onCustomEvent("zulrah:damage-cap", zulrahDamageCap);
  api.onCustomEvent("raid:difficulty", raidDifficulty);
  api.onCustomEvent("raid:team-uniques", teamUniques);
  api.onCustomEvent("scythe:blood-cost", scytheBloodCost);
  api.onCustomEvent("wilderness-boss:gate", wildernessBossGate);
};

module.exports.passive = passive;
module.exports.tierValue = tierValue;
