/**
 * Pete Kayer's Challenges (https://oldschool.runescape.wiki/w/Pete_Kayer%27s_Challenges), the PvP
 * tutorial in the Ferox Enclave (docs/pete-kayers-challenges.md): what he says, his menu, the session every
 * challenge runs in (petekayer/) and the crate beside him. All eight challenges are built: Prayer Protection, Power of
 * Freezes, Special Attacks, Gear Switching, Combo Eating, Taste Vengeance and the two fights with Pete himself.
 *
 * Pete's crate (Wiki, "Pete's crate"): its Loot gives an ancient fabric to a player who has completed
 * the final challenge and has a total level of 750. Completion is the cache's own varbit, which
 * Justine's shop reads as well. No recording has the crate, so its lines are ours.
 */
const Combo = require("./petekayer/Combo.PeteKayer");
const Common = require("./petekayer/Common.PeteKayer");
const Completion = require("./petekayer/Completion.PeteKayer");
const Conversation = require("./petekayer/Conversation.PeteKayer");
const Fight = require("./petekayer/Fight.PeteKayer");
const Freeze = require("./petekayer/Freeze.PeteKayer");
const Gear = require("./petekayer/Gear.PeteKayer");
const Loadouts = require("./petekayer/Loadouts.PeteKayer");
const Menu = require("./petekayer/Menu.PeteKayer");
const Prayer = require("./petekayer/Prayer.PeteKayer");
const Session = require("./petekayer/Session.PeteKayer");
const Showcase = require("./petekayer/Showcase.PeteKayer");
const Special = require("./petekayer/Special.PeteKayer");
const Vengeance = require("./petekayer/Vengeance.PeteKayer");
const { registerCopies } = require("../items/ItemCopies");

const FINAL_CHALLENGE_VARBIT = "pvptut_boss_expert_complete";
const FABRIC = "pvptut_fabric";
const TOTAL_LEVEL = 750;
const TEXT = {
  notCompleted: "You need to complete Pete's final challenge before you can loot his crate.",
  totalLevel: `You need a total level of ${TOTAL_LEVEL} to loot Pete's crate.`,
  noRoom: "You don't have enough inventory space.",
  looted: "You find some ancient fabric in the crate.",
};

let core;

/** Why the crate stays shut for this player, or null when it opens. */
function refusal(player) {
  const { CacheDefinitions } = core;
  if (player.getPacketSender().getVarbit(CacheDefinitions.getVarbitId(FINAL_CHALLENGE_VARBIT)) !== 1) return TEXT.notCompleted;
  if (player.getSkillManager().getTotalLevel() < TOTAL_LEVEL) return TEXT.totalLevel;
  return player.getInventory().getFreeSlots() < 1 ? TEXT.noRoom : null;
}

function lootCrate({ player }) {
  const refused = refusal(player);
  if (!refused) player.getInventory().adds(core.CacheDefinitions.getObjId(FABRIC), 1);
  player.sendMessage(refused ?? TEXT.looted);
}

function openLoadouts({ player }) {
  Loadouts.open(player);
}

/** The challenges' kits are copies of real items; Last Man Standing registers them too, and may be off. */
function registerKits() {
  registerCopies(Common.api);
}

module.exports = {
  name: "PeteKayersChallenges",
  description: "Pete Kayer's Challenges in the Ferox Enclave: his menu, the Prayer Protection, Power of Freezes, Special Attacks, Gear Switching, Combo Eating and Taste Vengeance challenges, the two fights with him, the load-out menu, and his crate.",
  members: true,
  register(api) {
    core = api.core;
    Common.init(api);
    Session.attachSession(api);
    Completion.attachCompletion(api);
    Menu.starters.set(Prayer.NAME, Prayer.begin);
    Menu.starters.set(Combo.NAME, Combo.begin);
    Menu.starters.set(Freeze.NAME, Freeze.begin);
    Menu.starters.set(Special.NAME, Special.begin);
    Menu.starters.set(Gear.NAME, Gear.begin);
    Menu.starters.set(Vengeance.NAME, Vengeance.begin);
    Menu.starters.set(Fight.PENULTIMATE, Fight.begin);
    Menu.starters.set(Fight.FINAL, Fight.begin);
    api.onServerStartup(registerKits);
    Combo.attachCombo(api);
    Special.attachSpecial(api);
    Showcase.attachShowcase(api);
    Gear.attachGear(api);
    Vengeance.attachVengeance(api);
    Fight.attachFight(api);
    Menu.attachMenu(api);
    Conversation.attachConversation(api);
    Loadouts.attachLoadouts(api);
    api.onObjectInteraction("Pete's crate", { Loot: lootCrate, "Load-outs": openLoadouts });
  },
  _test: { FINAL_CHALLENGE_VARBIT, TOTAL_LEVEL, TEXT },
};
