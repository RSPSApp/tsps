"use strict";

const { actionExperience } = require("../SkillActions");
const Shared = require("./Shared.Runecrafting");
const Extracts = require("./Extracts.Runecrafting");
const Raiments = require("./Raiments.Runecrafting");
const Lantern = require("./Lantern.Runecrafting");

/**
 * Sunfire runes (Wiki: Sunfire rune, https://oldschool.runescape.wiki/w/Sunfire_rune): a fire rune, a sunfire splinter
 * and a pure or daeyalt essence bind at a Shrine of Ralos, at Runecraft 33, for 9 experience an essence (13.5 with
 * daeyalt). Each essence makes one rune, two from level 49 and three from 98.
 *
 * "Any bonuses that increase sunfire rune output do not increase the input cost": the level's runes, the Raiments of the
 * Eye's and the abyssal lantern's take no more splinters, fire runes or essence. A twisted extract is spent for each of
 * the level's runes, so up to two or three an essence, and adds its 60; the raiments and the lantern add nothing to
 * those (Wiki: 122 or 183 runes an essence with every extract).
 *
 * The Wiki does not say which of the three is used on the shrine, and we found the craft recorded on neither rsprox
 * site, so any of them starts it. The animation, spotanim and sound are the altars' own, and as at the other altars
 * there is no chat line. The refusals are ours. The Wiki's Rift guardian page lists no chance at a shrine, so none is
 * rolled (no `petBase`).
 */
const SHRINE = "Shrine of Ralos";
const USED = ["Fire rune", "Sunfire splinters", "Pure essence", "Daeyalt essence"];
const LEVEL = 33;
const EXPERIENCE = 9;
/** Runecraft level -> runes an essence, as an altar's `multiplier`. */
const MULTIPLIER = [[49, 2], [98, 3]];

function craft(api, event) {
  const { core } = api, { player, objectId } = event;
  event.handled = true;
  if (!core.WorldDefinition.isMembersWorld()) {
    require("../../modes/FreeToPlay.plugin").refuseItem(player);
    return;
  }
  const I = core.ItemIdentifiers, inventory = player.getInventory();
  const level = player.getSkillManager().getCurrentLevel(core.Skill.RUNECRAFTING);
  if (level < LEVEL) {
    player.sendMessage(`You need a Runecrafting level of at least ${LEVEL} to craft this.`);
    return;
  }
  const { slots: essence, daeyalt } = Shared.essence(api, player, objectId, Shared.standIns(api, player));
  const fireRunes = Shared.takeable(inventory, I.FIRE_RUNE), splinters = Shared.takeable(inventory, I.SUNFIRE_SPLINTERS);
  const missing = [["pure essence", essence], ["fire runes", fireRunes], ["sunfire splinters", splinters]]
    .find(([, slots]) => slots.length === 0);
  if (missing) {
    player.sendMessage(`You do not have any ${missing[0]} to bind.`);
    return;
  }
  const amount = Math.min(...[essence, fireRunes, splinters].map(Shared.total));
  const byLevel = Shared.levelMultiplier(level, MULTIPLIER);
  const perEssence = byLevel * Shared.craftMultiplier(api, player, I.SUNFIRE_RUNE, objectId);
  const extracts = Extracts.plan(player, I.SUNFIRE_RUNE, amount * byLevel);
  const lantern = Lantern.roll(player, I.SUNFIRE_RUNE, amount * perEssence);
  const bonusRunes = Raiments.bonusRunes(player, amount * perEssence) + lantern.amount;
  const made = new core.Item(I.SUNFIRE_RUNE, amount * perEssence + bonusRunes + extracts.runes);

  // The last of a stack frees the slot the runes go in, so the room is judged after everything is taken.
  const spend = (from, refresh) => {
    for (const slots of [essence, fireRunes, splinters]) Shared.takeFrom(from, slots, amount, refresh);
    Extracts.take(from, extracts, refresh);
  };
  const preview = new core.Inventory(player).setItems(inventory.getCopiedItems());
  spend(preview, false);
  if (preview.getAddableAmount(made) < made.getAmount()) {
    inventory.full();
    return;
  }
  const essenceIds = Shared.spent(inventory, essence, amount);
  spend(inventory, true);
  inventory.addItem(made);

  Lantern.announce(player, lantern);
  player.performGraphic(new core.Graphic(186, 0, 92));
  player.performAnimation(new core.Animation(791));
  core.Sounds.sendSound(player, core.Sound.CRAFT_RUNES);
  const experience = amount * EXPERIENCE * (daeyalt ? Shared.DAEYALT_XP_SCALE : 1);
  player.getSkillManager().addExperiences(core.Skill.RUNECRAFTING, actionExperience(api, player, "RUNECRAFTING", I.SUNFIRE_RUNE, experience));
  api.emitCustomEvent("runecrafting:success", {
    player, skill: core.Skill.RUNECRAFTING, rolls: amount, runeId: I.SUNFIRE_RUNE, amountPerEssence: perEssence,
    runeAmount: made.getAmount(), bonusRunes, extractRunes: extracts.runes, altarId: objectId, objectId, essenceIds,
  });
  if (daeyalt) api.emitCustomEvent("runecrafting:daeyalt-used", { player });
}

function attach(api) {
  for (const item of USED) api.onItemOnObject(item, SHRINE, craft.bind(null, api), { noted: false });
}

/** The recipe as a row, for read.skillMethods. */
function recipe(core) {
  const { SUNFIRE_RUNE, FIRE_RUNE, SUNFIRE_SPLINTERS } = core.ItemIdentifiers;
  return { made: SUNFIRE_RUNE, level: LEVEL, xp: EXPERIENCE, used: FIRE_RUNE, ingredients: [FIRE_RUNE, SUNFIRE_SPLINTERS], shrine: SHRINE };
}

module.exports = { attach, recipe };
