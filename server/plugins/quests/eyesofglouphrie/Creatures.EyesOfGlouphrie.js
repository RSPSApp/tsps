/**
 * The six cute creatures of the Gnome Stronghold (docs/quests/eyes-of-glouphrie-creatures.md). They stand in the world for
 * everyone (npc-spawns.json), each a multinpc on a varbit of its own: cute, evil with Attack, then gone. A player sees
 * and fights only their own form of it, so a kill hides it from them alone.
 */
const CUTE = 0, EVIL = 1, GONE = 2;
/** The multinpcs, eyeglo_fluffie_1 to _6, and the varbit each stands on. */
const FLUFFIE = { IZZIE: 1239, NARNODE: 1242, GRAND_TREE_TOP: 1245, TORTOISE_PEN: 1248, ENTRANCE: 1251, SPIRIT_TREE: 1254 };
const VARBIT = { IZZIE: 2504, NARNODE: 2505, GRAND_TREE_TOP: 2506, TORTOISE_PEN: 2507, ENTRANCE: 2508, SPIRIT_TREE: 2509 };
/** Ticks from a killed creature's removal to its return: dcbee996 ticks 2644 to 2663, 458c9b60 2988 to 3007. */
const RESPAWN_TICKS = 19;
const DEATH_TICKS = 2; // dcbee996 ticks 2423 to 2425
const HIT_SOUND = 1983, DEATH_SOUND = 1981;
/** Fields of the multinpc's own definition that its evil form's do not replace. */
const KEEP = new Set(["id", "name", "actions", "size", "walkRadius"]);

function createCreatures(core) {
  const { NpcDefinition, NpcIdentifiers } = core;
  /** [the multinpc, its evil form, its varbit], in the order of the quest's kill flags. */
  const CREATURES = [
    [FLUFFIE.IZZIE, NpcIdentifiers.EVIL_CREATURE, VARBIT.IZZIE],
    [FLUFFIE.NARNODE, NpcIdentifiers.EVIL_CREATURE_2, VARBIT.NARNODE],
    [FLUFFIE.GRAND_TREE_TOP, NpcIdentifiers.EVIL_CREATURE_3, VARBIT.GRAND_TREE_TOP],
    [FLUFFIE.TORTOISE_PEN, NpcIdentifiers.EVIL_CREATURE_4, VARBIT.TORTOISE_PEN],
    [FLUFFIE.SPIRIT_TREE, NpcIdentifiers.EVIL_CREATURE_6, VARBIT.SPIRIT_TREE],
    [FLUFFIE.ENTRANCE, NpcIdentifiers.EVIL_CREATURE_5, VARBIT.ENTRANCE],
  ];
  const indexOf = (npc) => CREATURES.findIndex(([id]) => id === npc?.getId?.());

  /** The multinpcs carry no combat fields, so each takes its evil form's once the definitions are loaded. */
  function inheritCombat() {
    for (const [id, evilId] of CREATURES) {
      const to = NpcDefinition.forId(id);
      for (const [key, value] of Object.entries(NpcDefinition.forId(evilId))) if (!KEEP.has(key)) to[key] = value;
      Object.assign(to, { respawn: RESPAWN_TICKS, deathTicks: DEATH_TICKS, hitSound: HIT_SOUND, deathSound: DEATH_SOUND });
    }
  }

  /** Whether the player sees this creature as evil: the only form that can be fought. */
  function isEvilTo(player, npc) {
    const index = indexOf(npc);
    return index >= 0 && npc.getContentId(player) === CREATURES[index][1];
  }

  /** Only a creature that is evil to the attacker takes an attack, so an area spell passes over the others. */
  function onlyWhenEvil(event) {
    const player = event.attacker?.getAsPlayer?.();
    if (player && indexOf(event.target) >= 0 && !isEvilTo(player, event.target)) event.allow = false;
  }

  /**
   * A ring of recoil's or Vengeance's damage ("combat:damage-apply") is normally nobody's, so a creature that falls to it
   * would fall to no one. Ours: it counts for the player it was evil to; no public recording shows such a kill.
   */
  function creditRebound({ target, hit }) {
    const player = hit.isReflected() ? hit.getSource()?.getAsPlayer?.() : null;
    if (player && indexOf(target) >= 0 && isEvilTo(player, target)) hit.markCreditsSource();
  }

  /** `forms`: the six values, in CREATURES' order. */
  function sync(player, forms) {
    forms.forEach((form, index) => player.getPacketSender().sendVarbit(CREATURES[index][2], form));
  }

  return { indexOf, inheritCombat, isEvilTo, onlyWhenEvil, creditRebound, sync, count: CREATURES.length };
}

module.exports = { createCreatures, CUTE, EVIL, GONE };
