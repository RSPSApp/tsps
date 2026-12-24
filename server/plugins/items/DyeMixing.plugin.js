/**
 * Mixing two primary dyes into a secondary one (docs/dye-mixing.md).
 *
 * rsprox captures: red and yellow make orange (227/00090 t5349, local 1000216 t511, 1000218 t1413,
 * 1000359 t8917), blue and yellow make green (232/03198 t6731), red and blue make purple (242/900302
 * t749). Either way round: the player plays mixing_dyes_<pair>, "You mix the two dyes and make a(n)
 * <colour> one." comes as a spam message, and on the same tick the first dye of each colour (by id,
 * not the clicked slot) is used up and the new dye goes in the first free slot. 242/900302 shows it:
 * t730 red 8 on yellow 16 spends the first yellow (14) and puts orange in 8; t749 blue 13 on red 9
 * spends the first blue (11) and red (9) and puts purple in the free slot 8. 227/00090 (7 on 8,
 * result 7), 232/03198 (15 on 14, result 14) and local 1000216/1000218/1000359 (8/10/16 on 7/7/14,
 * results 7/7/14) fit the same rule.
 */
const MIXES = [
  { dyes: ["Red dye", "Yellow dye"], result: "orangedye", seq: "mixing_dyes_red+yellow", colour: "an orange" },
  { dyes: ["Blue dye", "Yellow dye"], result: "greendye", seq: "mixing_dyes_blue+yellow", colour: "a green" },
  { dyes: ["Red dye", "Blue dye"], result: "purpledye", seq: "mixing_dyes_red+blue", colour: "a purple" },
];

/**
 * Dyeing a cape (Wiki, each cape's page): any other coloured cape takes the dye, Crafting 1, 2.5 XP;
 * only the pink cape is members'. rsprox 90 t5351 and 1098 t30521: "You dye the red cape orange."
 * (spam), the new cape in the dye's slot, the old cape's slot emptied. Neither recording's own
 * player has a sound, animation or graphic for it. The line from other source colours follows theirs.
 */
const CAPE_COLOURS = ["red", "black", "blue", "yellow", "green", "purple", "orange", "pink"];
const DYE_XP = 2.5;
/** Ours: the wording (live's members-item line, rsprox 3205). */
const MEMBERS_LINE = "To use this item please login to a members' server.";

let core = null;
let pluginApi = null;

function dyeCape(from, to, { player, usedItemId, usedWithItemId }) {
  const { ItemIdentifiers: Items } = core;
  const inventory = player.getInventory();
  const dyeId = Items[`${to.toUpperCase()}_DYE`];
  const capeId = Items[`${from.toUpperCase()}_CAPE`];
  const dye = firstSlot(inventory, dyeId);
  const cape = firstSlot(inventory, capeId);
  if (dye < 0 || cape < 0 || ![usedItemId, usedWithItemId].includes(dyeId)) return true;
  if (to === "pink" && !core.WorldDefinition.isMembersWorld()) {
    player.sendMessage(MEMBERS_LINE);
    return true;
  }
  inventory.deleteAtSlot(cape, 1, false);
  inventory.setItem(dye, new core.Item(Items[`${to.toUpperCase()}_CAPE`], 1));
  inventory.refreshItems();
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, `You dye the ${from} cape ${to}.`);
  player.getSkillManager().addExperiences(core.Skill.CRAFTING, DYE_XP);
  // "dyes:cape-dyed" { player, colour }.
  pluginApi.emitCustomEvent("dyes:cape-dyed", { player, colour: to });
  return true;
}

function cacheId(kind, name) {
  const id = kind === "seq" ? core.CacheDefinitions.getSeqId(name) : core.CacheDefinitions.getObjId(name);
  if (!Number.isInteger(id)) throw new Error(`[DyeMixing] unknown ${kind} gameval ${name}`);
  return id;
}

/** The first slot holding `id` (-1: none). */
function firstSlot(inventory, id) {
  return inventory.getItems().findIndex((item) => item?.getId?.() === id && item.getAmount() > 0);
}

function mix(mixture, { player, usedItemId, usedWithItemId }) {
  const inventory = player.getInventory();
  const used = firstSlot(inventory, usedItemId);
  const target = firstSlot(inventory, usedWithItemId);
  if (used < 0 || target < 0 || used === target) return true;
  // Resolve both ids before touching the inventory, so a gameval drift never eats a dye.
  const resultId = cacheId("obj", mixture.result);
  const seqId = cacheId("seq", mixture.seq);
  // Like inv_del of each dye then inv_add of the result: first slot of each id, first free slot.
  inventory.deleteAtSlot(used, 1, false);
  inventory.deleteAtSlot(target, 1, false);
  inventory.setItem(inventory.getEmptySlot(), new core.Item(resultId, 1));
  inventory.refreshItems();
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, `You mix the two dyes and make ${mixture.colour} one.`);
  player.performAnimation(new core.Animation(seqId));
  return true;
}

const mixOrange = (event) => mix(MIXES[0], event);
const mixGreen = (event) => mix(MIXES[1], event);
const mixPurple = (event) => mix(MIXES[2], event);

module.exports = {
  name: "DyeMixing",
  description: "Mixes red, yellow and blue dyes into orange, green and purple dye, and dyes capes.",
  MIXES,
  register(api) {
    core = api.core;
    pluginApi = api;
    // Black dye (black mushroom ink) is ShadowOfTheStorm's, which also gives the vial back (#8201).
    for (const to of CAPE_COLOURS.filter((colour) => colour !== "black")) {
      for (const from of CAPE_COLOURS) {
        if (from === to) continue;
        const named = (colour, thing) => `${colour[0].toUpperCase()}${colour.slice(1)} ${thing}`;
        api.onItemOnItem(named(to, "dye"), named(from, "cape"), (event) => dyeCape(from, to, event), { noted: false });
      }
    }
    api.onItemOnItem(...MIXES[0].dyes, mixOrange, { noted: false });
    api.onItemOnItem(...MIXES[1].dyes, mixGreen, { noted: false });
    api.onItemOnItem(...MIXES[2].dyes, mixPurple, { noted: false });
  },
};
