"use strict";

/**
 * What a player knows of the Wintertodt before going in, for sdk.data.server.bossFight("Wintertodt"): where the four corners are,
 * what the HUD's numbers mean, what is taken and made in the prison and what its snow does. The ids are the plugin's own.
 */

const Shared = require("./Shared.Wintertodt");
const Warmth = require("./Warmth.Wintertodt");
const Braziers = require("./Braziers.Wintertodt");
const Woodcutting = require("../../skills/Woodcutting.plugin");

const { PRISON_ZONE: PRISON, CAMP_ZONE: CAMP, OBJECT, NPC, SCRIPT, VARBIT, BRAZIER } = Shared;
const box = ({ minX, minY, maxX, maxY }) => ({ minX, minY, maxX, maxY, z: 0 });

/** The fight's facts; the names of items come from the cache. */
function bossFight(core) {
  const itemName = (id) => core.ItemDefinition.forId(id).getName();
  const { ITEM } = Shared;
  const { IMCANDO_HAMMER, IMCANDO_HAMMER_OFF_HAND_ } = core.ItemIdentifiers;
  const tool = (option, ...ids) => ({ option, names: ids.map(itemName) });
  return {
    npc: "Wintertodt",
    lair: box(PRISON),
    camp: box(CAMP),
    bank: [1641, 3944, 0],
    entrance: { object: OBJECT.DOORS, option: "Enter", tile: [1630, 3963, 0] },
    exit: { object: OBJECT.DOORS, option: "Enter", tile: [1630, 3971, 0], confirm: "Leave and lose all progress." },
    reward: { object: OBJECT.REWARD_CART, option: "Big-search", varbit: VARBIT.REWARDS_OWED },
    skill: { name: "firemaking", level: Shared.FIREMAKING_REQUIRED },
    cold: {
      corners: Shared.CORNERS.map(({ name, brazier, pyromancer }) => ({ name, brazier, pyromancer })),
      brazierTiles: Braziers.BRAZIER_SIZE,
      // The HUD's script: points, energy, each corner's pyromancer (1 up), each corner's brazier.
      hud: { script: SCRIPT.HUD_UPDATE, full: Shared.MAX_ENERGY, brazier: { broken: BRAZIER.BROKEN, unlit: BRAZIER.UNLIT, lit: BRAZIER.LIT } },
      varbits: { rest: VARBIT.ROUND_TIMER, warmth: VARBIT.WARMTH },
      warmth: { full: Shared.MAX_WARMTH, dose: Warmth.POTION_RESTORE },
      points: Shared.REWARD_POINTS,
      safe: Shared.SAFE_AREA,
      roots: OBJECT.ROOTS,
      herbs: OBJECT.SPROUTING_ROOTS,
      snow: OBJECT.SNOWFALL,
      pyromancers: [NPC.PYROMANCER, NPC.INCAPACITATED_PYROMANCER],
      fallen: NPC.INCAPACITATED_PYROMANCER,
      // The crate each tool comes from, and what else does its work: only the ordinary knife cuts roots (Supplies), a fletching knife hastens it.
      tools: {
        axe: { option: "Take-axe", names: Woodcutting.AXES.map(({ id }) => itemName(id)) },
        knife: tool("Take-knife", ITEM.KNIFE),
        tinderbox: tool("Take-tinderbox", ITEM.TINDERBOX, ITEM.BRUMA_TORCH, ITEM.BRUMA_TORCH_OFFHAND),
        hammer: tool("Take-hammer", ITEM.HAMMER, IMCANDO_HAMMER, IMCANDO_HAMMER_OFF_HAND_),
      },
      // What it takes to use each axe. The crate gives none to whoever has one, usable or not.
      axes: Woodcutting.AXES.map(({ id, requiredLevel, requiredFiremaking = 1, requiredAgility = 1 }) => (
        { name: itemName(id), levels: { woodcutting: requiredLevel, firemaking: requiredFiremaking, agility: requiredAgility } })),
      items: {
        root: itemName(Shared.ITEM.BRUMA_ROOT), kindling: itemName(Shared.ITEM.BRUMA_KINDLING), herb: itemName(Shared.ITEM.BRUMA_HERB),
        unfinished: itemName(Shared.ITEM.REJUVENATION_UNF), potions: Shared.POTIONS.map(itemName),
      },
    },
  };
}

module.exports = { bossFight };
