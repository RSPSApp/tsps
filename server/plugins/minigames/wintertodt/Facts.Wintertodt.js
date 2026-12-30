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

/** The fight's facts. */
function bossFight(core) {
  const itemName = (id) => core.ItemDefinition.forId(id).getName();
  const { ITEM } = Shared;
  const { IMCANDO_HAMMER, IMCANDO_HAMMER_OFF_HAND_ } = core.ItemIdentifiers;
  const tool = (option, ...ids) => ({ option, ids });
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
      // Things by id: a bank note has the name of what it is for and does none of its work.
      // The crate each tool comes from, and what else does its work: only the ordinary knife cuts roots (Supplies), a fletching knife hastens it.
      tools: {
        axe: { option: "Take-axe", ids: Woodcutting.AXES.map(({ id }) => id) },
        knife: tool("Take-knife", ITEM.KNIFE),
        tinderbox: tool("Take-tinderbox", ITEM.TINDERBOX, ITEM.BRUMA_TORCH, ITEM.BRUMA_TORCH_OFFHAND),
        hammer: tool("Take-hammer", ITEM.HAMMER, IMCANDO_HAMMER, IMCANDO_HAMMER_OFF_HAND_),
      },
      // What it takes to use each axe. The crate gives none to whoever has one, usable or not.
      axes: Woodcutting.AXES.map(({ id, requiredLevel, requiredFiremaking = 1, requiredAgility = 1 }) => (
        { id, name: itemName(id), levels: { woodcutting: requiredLevel, firemaking: requiredFiremaking, agility: requiredAgility } })),
      items: {
        root: ITEM.BRUMA_ROOT, kindling: ITEM.BRUMA_KINDLING, herb: ITEM.BRUMA_HERB,
        unfinished: ITEM.REJUVENATION_UNF, potions: [...Shared.POTIONS],
      },
    },
  };
}

module.exports = { bossFight };
