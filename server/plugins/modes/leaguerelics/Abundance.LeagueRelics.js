/**
 * Abundance (https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Relics), Demonic Pacts' tier 1
 * relic: every non-combat skill is boosted by 10, every experience drop brings 2 more experience in
 * the same skill (with the league's rate, as the Wiki says), and every experience point gained
 * brings 2 coins, to the inventory while its toggle is on (the default) and there is room, else the
 * bank. Coins are paid on the gain as it landed (after the rates); fractions carry to the next gain
 * (ours).
 *
 * The +10 is a permanent, visible boost, as recorded: 233 of 246 Leagues VI recordings show every
 * non-combat skill (Slayer and Sailing too) at base + 10 and the combat skills unboosted, through
 * level-ups. As the Defence pact's boost (General.LeaguePacts): the current level rises by it, and
 * the core's resting level (registerRestingLevelModifier) is base + 10, so boost decay stops there
 * and natural restoration climbs back to it. Every skill check reads the current level, so nothing
 * more is added in them. The boost already added is kept in `league:abundance-boost-applied`; the
 * relic's unlock and a login move the current levels by what changed since.
 */
const Common = require("./Common.LeagueRelics");
const Toggles = require("./Toggles.LeagueRelics");
const attachLevelBoost = require("./LevelBoost.LeagueRelics");

let core;
let effect;

const APPLIED_ATTRIBUTE = "league:abundance-boost-applied";

/** Players whose extra experience is being added, so it brings no extra of its own. */
const granting = new WeakSet();
/** Coins owed below one, per player. */
const owed = new WeakMap();

function active(player) {
  return Common.effectActive(player, effect);
}

/** The coins: the inventory while the toggle says so and it has room, else the bank, else the inventory's room, and the rest on the floor. */
function payCoins(player, coins) {
  const { COINS } = core.ItemIdentifiers;
  const inventory = player.getInventory();
  const item = new core.Item(COINS, coins);
  if (Toggles.on(player, effect.coinsToggle) && inventory.getAddableAmount(item) >= coins) {
    inventory.adds(COINS, coins);
    return;
  }
  if (Common.bank(player, COINS, coins)) return;
  inventory.forceAdd(player, item); // what the inventory can't take falls to the floor for the owner
}

function gained({ player, skill, experience }) {
  if (!(experience > 0) || !active(player)) return;
  const total = (owed.get(player) ?? 0) + experience * effect.coinsPerXp;
  const coins = Math.floor(total);
  owed.set(player, total - coins);
  if (coins > 0) payCoins(player, coins);
  if (granting.has(player)) return;
  granting.add(player);
  try {
    player.getSkillManager().addExperiences(skill, effect.extraXp);
  } finally {
    granting.delete(player);
  }
}

module.exports = function attach(api) {
  core = api.core;
  effect = Common.data.effects.abundance;
  attachLevelBoost(api, effect, APPLIED_ATTRIBUTE);
  api.onCustomEvent("skills:experience-gained", gained);
};
