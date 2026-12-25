"use strict";

/**
 * The abyssal lantern: lit with six logs of one kind, it helps with Runecraft
 * (https://oldschool.runescape.wiki/w/Abyssal_lantern and its Transcript page; see docs/runecrafting.md).
 *
 * Lighting (rsprox captures 1840 tick 7415 and 2001665 tick 13601): the animation and the sound on the click's
 * tick, the message, the lit lantern and the six logs gone a tick later. The two refusals for the tinderbox and
 * the logs are recorded (1840 ticks 7391 and 7404); the other lines are the Wiki's transcript. The Firemaking level
 * can't be boosted and there is no Firemaking experience (Wiki).
 *
 * Bonus runes: `floor(R * percent / 100)` for the R runes made before any bonus, and the remainder's chance
 * of one more. "Your lantern gets you a bonus rune." is that one more alone, not the whole share. 70 of 70 Rift
 * crafts with the redwood lantern and the full Raiments of the Eye fit this exactly (rsprox local 1002415,
 * 1002458, 1002459 and 1002467; Runecraft 98). The other logs' rounding is taken to be the same (Ours).
 */

const LOGS_NEEDED = 6;
const LIGHT_ANIMATION = "gotr_light_lantern";
const LIGHT_SOUND = 3226;
const BONUS_MESSAGE = "Your lantern gets you a bonus rune.";
const ALREADY_LIT = "The lantern is already lit. I should extinguish it first.";

const RIFT = "When helping the Guardians of the Rift, the fire produced from this lantern increases your";
const talismans = (percent) => `${RIFT} chance of finding portal talismans by ${percent}%.`;
const energy = (percent) => `${RIFT} elemental and catalytic energy gained by ${percent}%.`;
const runes = (percent, kind = "runes") => `The fire produced from this lantern increases the amount of ${kind} you craft by ${percent}%.`;

/**
 * `level`: Firemaking; `name`: the logs in "with # logs" (and in the lit item's name, bar `item`); `short`: in "You need six #", which live words
 * without "logs" for four of the dyed ones; `runes`: percent of bonus runes, of `only` that rune when set. In Guardians of the Rift,
 * `talismans`: percent added to the chance of a portal talisman; `energy`: percent chance to double a gain of energy, and
 * percent added to a game's most energy (Wiki; the Inspect text only says "increases"). Either puts `spotanim` on the player.
 */
const FUELS = [
  { logs: "LOGS", lit: "ABYSSAL_LANTERN_NORMAL_LOGS_", level: 1, name: "logs", item: "normal logs", talismans: 10, spotanim: "gotr_abyssal_lantern_normal_spotanim", inspect: talismans(10) },
  { logs: "BLUE_LOGS", lit: "ABYSSAL_LANTERN_BLUE_LOGS_", level: 1, name: "blue logs", short: "blue", talismans: 10, spotanim: "gotr_abyssal_lantern_normal_blue_spotanim", inspect: talismans(10) },
  { logs: "RED_LOGS", lit: "ABYSSAL_LANTERN_RED_LOGS_", level: 1, name: "red logs", short: "red", talismans: 10, spotanim: "gotr_abyssal_lantern_normal_red_spotanim", inspect: talismans(10) },
  { logs: "WHITE_LOGS", lit: "ABYSSAL_LANTERN_WHITE_LOGS_", level: 1, name: "white logs", talismans: 10, spotanim: "gotr_abyssal_lantern_normal_white_spotanim", inspect: talismans(10) },
  { logs: "PURPLE_LOGS", lit: "ABYSSAL_LANTERN_PURPLE_LOGS_", level: 1, name: "purple logs", short: "purple", talismans: 10, spotanim: "gotr_abyssal_lantern_normal_purple_spotanim", inspect: talismans(10) },
  { logs: "GREEN_LOGS", lit: "ABYSSAL_LANTERN_GREEN_LOGS_", level: 1, name: "green logs", short: "green", talismans: 10, spotanim: "gotr_abyssal_lantern_normal_green_spotanim", inspect: talismans(10) },
  { logs: "OAK_LOGS", lit: "ABYSSAL_LANTERN_OAK_LOGS_", level: 15, name: "oak logs", energy: 5, spotanim: "gotr_abyssal_lantern_oak_spotanim", inspect: energy(5) },
  { logs: "WILLOW_LOGS", lit: "ABYSSAL_LANTERN_WILLOW_LOGS_", level: 30, name: "willow logs", runes: 5, inspect: runes(5) },
  { logs: "MAPLE_LOGS", lit: "ABYSSAL_LANTERN_MAPLE_LOGS_", level: 45, name: "maple logs", talismans: 20, spotanim: "gotr_abyssal_lantern_maple_spotanim", inspect: talismans(20) },
  { logs: "YEW_LOGS", lit: "ABYSSAL_LANTERN_YEW_LOGS_", level: 60, name: "yew logs", energy: 10, spotanim: "gotr_abyssal_lantern_yew_spotanim", inspect: energy(10) },
  { logs: "BLISTERWOOD_LOGS", lit: "ABYSSAL_LANTERN_BLISTERWOOD_LOGS_", level: 62, name: "blisterwood logs", runes: 20, only: "BLOOD_RUNE", inspect: runes(20, "blood runes") },
  { logs: "MAGIC_LOGS", lit: "ABYSSAL_LANTERN_MAGIC_LOGS_", level: 75, name: "magic logs", runes: 10, inspect: runes(10) },
  // Recorded: rsprox local 1002414 tick 5270.
  { logs: "REDWOOD_LOGS", lit: "ABYSSAL_LANTERN_REDWOOD_LOGS_", level: 90, name: "redwood logs", runes: 5, energy: 5, spotanim: "gotr_abyssal_lantern_redwood_spotanim",
    inspect: "The fire from this lantern increases your elemental and catalytic energy gained by 5% (When helping the Guardians of the Rift), increases your runes crafted by 5% and your pouches will no longer degrade." },
];

let core;
/** Fuels by their logs' id, and by the lit lantern's. */
let byLogs;
let byLit;
/** Players between the click and the tick the lantern is lit. */
const lighting = new WeakSet();

function box(player, itemId, text) {
  const { DialogueChainBuilder, ItemStatementDialogue, EndDialogue } = core;
  player.getDialogueManager().startDialogues(
    new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)).add(new EndDialogue(1)));
}

// ------------------------------------------------------------------ lighting

/** Why the player can't light a lantern with `fuel` now, or null. */
function refusal(player, fuel) {
  const { ItemIdentifiers: I, Skill, Bank } = core;
  // One lit at a time (Wiki); a lit one in the bank counts too (Ours: only a carried one is described).
  if (Bank.owns(player, [...byLit.keys()])) return "You cannot light the abyssal lantern as you already have one lit.";
  const inventory = player.getInventory();
  if (!inventory.contains(I.TINDERBOX)) return "You need a tinderbox to light the abyssal lantern.";
  // Ours: the level refusal's wording; the Wiki gives only that a boost doesn't count.
  if (player.getSkillManager().getMaxLevel(Skill.FIREMAKING) < fuel.level) {
    return `You need a Firemaking level of ${fuel.level} to light the abyssal lantern with ${fuel.name}.`;
  }
  if (inventory.getAmount(I[fuel.logs]) < LOGS_NEEDED) return `You need six ${fuel.short ?? fuel.name} to light the abyssal lantern.`;
  return null;
}

/** Logs used on a lantern, or a lantern on logs. */
function useLogs(event) {
  const { player, usedItem, usedWithItem } = event;
  const fuel = byLogs.get(event.usedItemId) ?? byLogs.get(event.usedWithItemId);
  if (!fuel) return;
  const lantern = byLogs.has(event.usedItemId) ? usedWithItem : usedItem;
  const lanternId = lantern?.getId();
  if (byLit.has(lanternId)) {
    event.handled = true;
    box(player, lanternId, ALREADY_LIT);
    return;
  }
  if (lanternId !== core.ItemIdentifiers.ABYSSAL_LANTERN) return;
  event.handled = true;
  if (lighting.has(player)) return;
  const refused = refusal(player, fuel);
  if (refused) {
    player.sendMessage(refused);
    return;
  }
  lighting.add(player);
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(LIGHT_ANIMATION)));
  player.getPacketSender().sendSound(LIGHT_SOUND, 1, 0);
  // Its own task key: a cancelTasks(player) elsewhere must not drop the callback and leave `lighting` set.
  core.TaskManager.submit(new core.CountdownTask({ player, unit: "abyssal-lantern" }, 1, () => finishLighting(player, lantern, fuel)));
}

/** A tick later: the same lantern, if it and the logs are still carried. */
function finishLighting(player, lantern, fuel) {
  lighting.delete(player);
  const I = core.ItemIdentifiers;
  const inventory = player.getInventory();
  if (!player.isRegistered() || !inventory.getItems().includes(lantern) || lantern.getId() !== I.ABYSSAL_LANTERN || refusal(player, fuel)) return;
  player.sendMessage(`You light the abyssal lantern with ${fuel.name}.`);
  lantern.setId(I[fuel.lit]);
  inventory.deleteNumber(I[fuel.logs], LOGS_NEEDED);
  inventory.refreshItems();
}

/** Extinguish: the logs aren't given back (Wiki). Only a worn one gives light (Darkness.plugin.js), so a carried one is never the last. */
function extinguish({ player, item }) {
  if (!byLit.has(item?.getId())) return false;
  item.setId(core.ItemIdentifiers.ABYSSAL_LANTERN);
  player.getInventory().refreshItems();
  player.sendMessage("You extinguish the abyssal lantern.");
  return true;
}

function inspect({ player, item }) {
  const fuel = byLit.get(item?.getId());
  if (!fuel) return false;
  box(player, item.getId(), fuel.inspect);
  return true;
}

// ------------------------------------------------------------------ bonus runes

/**
 * What burns in the player's lit lantern, worn or carried (Wiki); a list, as items can be spawned. Empty on a free world:
 * a carried lantern is never clicked, so FreeToPlay's item gate doesn't see it.
 */
function litFuels(player) {
  if (!byLit || !core.WorldDefinition.isMembersWorld()) return [];
  return [player.getEquipment?.(), player.getInventory?.()]
    .flatMap((container) => container?.getItems?.() ?? [])
    .flatMap((item) => byLit.get(item?.getId()) ?? []);
}

/** The percent of bonus `runeId` runes the player's lit lantern gives. */
function runePercent(player, runeId) {
  return Math.max(0, ...litFuels(player).map((fuel) => (fuel.runes && (!fuel.only || core.ItemIdentifiers[fuel.only] === runeId) ? fuel.runes : 0)));
}

/** `{ amount, extra }` for `made` runes: the bonus runes, and whether the remainder's chance gave one of them. */
function bonusFor(made, percent, random = Math.random) {
  if (!(made > 0) || !(percent > 0)) return { amount: 0, extra: false };
  const share = made * percent;
  const extra = share % 100 > 0 && random() * 100 < share % 100;
  return { amount: Math.floor(share / 100) + (extra ? 1 : 0), extra };
}

/** The lantern's bonus for `made` base `runeId` runes: no experience, and nothing on extracts or blood essence (Wiki). */
function roll(player, runeId, made, random = Math.random) {
  return bonusFor(made, runePercent(player, runeId), random);
}

/** The recorded spam line, once the craft goes through. */
function announce(player, rolled) {
  if (rolled.extra) player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, BONUS_MESSAGE);
}

/**
 * "runecrafting:lantern-bonus" { player, runeId, runes, amount, announce }: for content that binds its own essence at an
 * altar (Guardians of the Rift). Sets `amount` to the bonus runes to add, and `announce` to what sends the line once the
 * craft goes through.
 */
function answerBonus(request) {
  if (!request?.player) return;
  const rolled = roll(request.player, request.runeId, request.runes);
  request.amount = rolled.amount;
  request.announce = () => announce(request.player, rolled);
}

/**
 * "runecrafting:lantern-rift" { player, talismans, talismanSpotanim, energy, spotanim }: sets what the player's lit
 * lantern does in Guardians of the Rift, and the graphic each of the two shows (FUELS).
 */
function answerRift(request) {
  if (!request?.player) return;
  for (const { talismans = 0, energy = 0, spotanim } of litFuels(request.player)) {
    if (talismans > (request.talismans ?? 0)) Object.assign(request, { talismans, talismanSpotanim: spotanim });
    if (energy > (request.energy ?? 0)) Object.assign(request, { energy, spotanim });
  }
}

function attach(api) {
  core = api.core;
  const I = core.ItemIdentifiers;
  byLogs = new Map(FUELS.map((fuel) => [I[fuel.logs], fuel]));
  byLit = new Map(FUELS.map((fuel) => [I[fuel.lit], fuel]));
  api.onItemOnItem(useLogs, { noted: false });
  for (const fuel of FUELS) api.onItemAction(`Abyssal lantern (${fuel.item ?? fuel.name})`, { Extinguish: extinguish, Inspect: inspect });
  api.onCustomEvent("runecrafting:lantern-bonus", answerBonus);
  api.onCustomEvent("runecrafting:lantern-rift", answerRift);
}

module.exports = { attach, roll, announce, bonusFor, runePercent, FUELS, BONUS_MESSAGE };
