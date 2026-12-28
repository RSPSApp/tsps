/**
 * Endless Harvest (https://oldschool.runescape.wiki/w/Endless_Harvest_(Trailblazer_Reloaded_League)),
 * Trailblazer Reloaded's tier 1 relic: what Mining, Woodcutting and Fishing gather is doubled, with
 * the experience of the second resource, and goes straight to the bank (the inventory when the
 * bank is full). It hears the skills' `storage:gather` (with the skill and the resource's XP) and
 * `storage:room`, so a full inventory does not stop the gathering. What an open container (a coal
 * bag) already took stays there; the rest and the extra go to the bank.
 *
 * Demonic Pacts' Endless Harvest (https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Relics,
 * tier 1): the same doubling, the banking only while its toggle is on (the default), and rocks and
 * trees that do not deplete under the relic's owner (`mining:deplete-rock`, `woodcutting:deplete-tree`),
 * and a spam line for each banked gather: "You bank the Steel bar you would have gained, giving you a total of
 * 176." (`harvestBanked`, the item as banked, so Hotfoot's bar or cooked fish; none for logs Woodsman burnt,
 * which are never banked: a Demonic Pacts video; the line's text from the Grid Master recording 234/03285).
 */
const Common = require("./Common.LeagueRelics");
const Storage = require("../../items/storage/Common.StorageItems");
const Toggles = require("./Toggles.LeagueRelics");

let core;
let effect;
let skills;

function active(player) {
  return Common.effectActive(player, effect);
}

/** Whether the character's league banks the harvest: always, or while the league's toggle is on. */
function banks(player) {
  const toggle = effect.bankToggle?.[Common.leagueOf(player)];
  return !toggle || Toggles.on(player, toggle);
}

function harvested(skill) {
  if (!skills) skills = new Set(effect.skills.map((name) => core.Skill[name]).filter(Boolean));
  return skills.has(skill);
}

/**
 * Twice the resource: what is left after any open container, and the extra, to the bank when it has
 * room, else the inventory takes what fits. The extra pays its XP only when it was placed.
 */
function gather(request) {
  const { player, itemId, amount, skill, xp } = request;
  if (!harvested(skill) || !active(player)) return;
  // Infernal Gathering burnt the logs, both sets of them: no banking, but the extra log's XP.
  if (request.consumed) {
    if (xp > 0) player.getSkillManager().addExperiences(skill, xp * (effect.multiplier - 1));
    return;
  }
  const left = Math.max(0, amount - request.stored);
  const extra = amount * (effect.multiplier - 1);
  let placed = 0;
  if (banks(player) && Common.bank(player, itemId, left + extra)) {
    request.stored = amount;
    placed = extra;
    bankedLine(request, itemId);
  } else {
    placed = Math.max(0, Math.min(extra, player.getInventory().getAddableAmount(new core.Item(itemId, left + extra)) - left));
    if (placed > 0) player.getInventory().adds(itemId, placed);
  }
  request.bonusAmount = (request.bonusAmount ?? 0) + placed;
  if (placed > 0 && xp > 0) player.getSkillManager().addExperiences(skill, (xp * placed) / amount);
  // What Infernal Gathering made of it (the bar, the cooked fish) pays its own XP for the extra too.
  if (placed > 0 && request.product?.xp > 0) player.getSkillManager().addExperiences(request.product.skill, request.product.xp * placed);
}

/**
 * The banked line, in the leagues that send it: the item's name and the bank's total of it after the deposit,
 * after the skill's own lines (234/03285: "You manage to mine some iron.", then "You bank the Steel bar ...").
 */
function bankedLine(request, itemId) {
  const { player } = request;
  if (!effect.bankMessageLeagues?.includes(Common.leagueOf(player))) return;
  const item = core.ItemDefinition.forId(itemId)?.getName?.();
  if (!item) return;
  const total = player.getBank(core.Bank.getTabForItem(player, itemId)).getAmount(itemId);
  const text = Common.message("harvestBanked", { item, total: total.toLocaleString("en-US") });
  Storage.lineAfter(request, () => player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text));
}

/** `storage:room`: the bank's room counts for the relic's own skills, so a full inventory keeps gathering. */
function room(request) {
  if (!request.room && harvested(request.skill) && active(request.player) && banks(request.player) && Common.bankHasRoom(request.player, request.itemId, effect.multiplier)) request.room = true;
}

/** A rock or tree stands while a character of an endless league (Demonic Pacts) gathers from it. */
function endless(request) {
  if (!request.handled && effect.endlessLeagues.includes(Common.leagueOf(request.player)) && active(request.player)) request.handled = true;
}

module.exports = function attach(api) {
  core = api.core;
  effect = Common.data.effects.endlessHarvest;
  api.onCustomEvent("storage:gather", gather);
  api.onCustomEvent("storage:room", room);
  api.onCustomEvent("mining:deplete-rock", endless);
  api.onCustomEvent("woodcutting:deplete-tree", endless);
  api.onCustomEvent("fishing:continue", endless);
};
