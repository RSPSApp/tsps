/**
 * Rag and Bone Man I and II: what their units share. Both quests are one conversation with the Odd Old Man and one way
 * of polishing bones, so the bones of both, who handed in what and the variables the client reads are here.
 *
 * Variables (local recordings of a whole run of each quest, rev 243, world 337; docs/quests/rag-and-bone-man-i):
 * - varp 714 `rag_quest` is quest I's alone: 1 on Yes. (I t314), 2 as "Bye!" is shown (t329), 3 once the last bones are
 *   in (t1441), 4 complete (t1451). It stays 4 all through quest II.
 * - varbit 16875 `rag_quest_2` is quest II's: 1 started (II t349), 2 complete (t5697). The cache's quest list (script
 *   4024) reads it too. 16876 `rag_quest_2_checked_list` is set by reading the Wish-list during quest II (t407).
 * - varbits 2044 `rag_oom_speach` (help was offered, I t292), 2047 `rag_wine` (Fortunato was asked, t1050), 2049
 *   `rag_bonesack` and 2048 `rag_helmet` (both set by quest II's completion, II t5697).
 *
 * The durable stages stay 0 not started, 1 started, 2 complete for both quests; the rest is in the attributes below.
 */
const VARP_I = 714;
const VARBIT_II = 16875;
const VARP_II = 6253;
const VARBIT = { CHECKED_LIST: 16876, SPOKEN: 2044, WINE: 2047, HELM: 2048, BONESACK: 2049 };
const STAGE_STARTED = 1;
const STAGE_COMPLETE = 2;

/**
 * How a dropped bone of quest I lies: its killer's alone to the end, for 200 ticks (rsprox.com 2f5a2889 ticks 608-966, all
 * eight kinds, and three more recordings).
 */
const OWN_DROP = Object.freeze({ goesGlobal: false, despawnDelay: 200 });

const ATTRIBUTE = {
  // Named for what an earlier version kept in it; saves hold it under this name.
  SPOKEN: "quest.rag_and_bone_man_i.declined",
  BRIEFED: "quest.rag_and_bone_man_i.briefed",
  WINE: "quest.rag_and_bone_man_i.vinegar-asked",
  CHECKED_LIST: "quest.rag_and_bone_man_ii.checked-list",
};

/** [ItemIdentifiers name, the list's name, its name in "You heat the pot and obtain a polished X bone."] */
const BONES_I = [
  ["GOBLIN_SKULL", "Goblin"], ["BEAR_RIBS", "Bear"], ["BIG_FROG_LEG", "Big Frog"], ["RAM_SKULL", "Ram"],
  ["UNICORN_BONE", "Unicorn"], ["MONKEY_PAW", "Monkey"], ["GIANT_RAT_BONE", "Giant Rat"], ["GIANT_BAT_WING", "Giant Bat"],
];
const BONES_II = [
  ["WOLF_BONE", "Wolf"], ["BAT_WING", "Bat"], ["RAT_BONE", "Rat"], ["BABY_DRAGON_BONE", "Baby Blue Dragon"],
  ["OGRE_RIBS", "Ogre"], ["JOGRE_BONE", "Jogre"], ["ZOGRE_BONE", "Zogre"], ["MOGRE_BONE", "Mogre"],
  ["DAGANNOTH_RIBS", "Dagannoth"], ["SNAKE_SPINE", "Snake"], ["ZOMBIE_BONE", "Zombie"], ["WEREWOLF_BONE", "Werewolf"],
  ["MOSS_GIANT_BONE", "Moss Giant"], ["FIRE_GIANT_BONE", "Fire Giant"], ["ICE_GIANT_RIBS", "Ice Giant"],
  ["TERRORBIRD_WING", "Terrorbird"], ["GHOUL_BONE", "Ghoul"], ["TROLL_BONE", "Troll"], ["SEAGULL_WING", "Seagull"],
  ["UNDEAD_COW_RIBS", "Undead Cow"], ["EXPERIMENT_BONE", "Experiment"], ["RABBIT_BONE", "Rabbit"], ["BASILISK_BONE", "Basilisk"],
  ["DESERT_LIZARD_BONE", "Massive Desert Lizard", "desert lizard"], ["CAVE_GOBLIN_SKULL", "Cave Goblin"],
  ["VULTURE_WING", "Vulture"], ["JACKAL_BONE", "Jackal"],
];

/** A quest's bones: which are in (one bit each, in list order) and which of them the player carries. */
class Collection {
  constructor(ids, rows, attribute) {
    this.attribute = attribute;
    this.quest = null;
    this.bones = rows.map(([id, label, polishedName = label.toLowerCase()], index) => ({
      bit: 1 << index, label, polishedName, collection: this,
      raw: ids[id], potted: ids[`${id}_IN_VINEGAR`], polished: ids[`${id}_2`],
    }));
  }

  stage(player) { return this.quest?.getStage(player) ?? 0; }
  active(player) { return this.stage(player) === STAGE_STARTED; }
  complete(player) { return this.stage(player) >= STAGE_COMPLETE; }
  bits(player) { return Number(player.getAttribute(this.attribute)) || 0; }
  handed(player, bone) { return (this.bits(player) & bone.bit) !== 0; }
  owed(player) { return this.bones.filter((bone) => !this.handed(player, bone)); }

  /** The polished bones still owed, one of each, in inventory order. */
  ready(player) {
    const owed = new Map(this.owed(player).map((bone) => [bone.polished, bone]));
    const ready = [];
    for (const item of player.getInventory().getItems()) {
      const bone = item && owed.get(item.getId());
      if (!bone) continue;
      owed.delete(bone.polished);
      ready.push(bone);
    }
    return ready;
  }

  /** Whether the player carries a bone still owed that isn't polished yet. */
  unpolished(player) {
    const inventory = player.getInventory();
    return this.owed(player).some((bone) => inventory.contains(bone.raw) || inventory.contains(bone.potted));
  }

  /** Takes every ready bone and returns them. */
  handIn(player) {
    const ready = this.ready(player);
    for (const bone of ready) player.getInventory().deleteNumber(bone.polished, 1);
    player.setAttribute(this.attribute, ready.reduce((bits, bone) => bits | bone.bit, this.bits(player)));
    return ready;
  }

  /** The list's names, those handed in struck through; `open` writes the others. */
  names(player, open = (label) => label) {
    return this.bones.map((bone) => (this.handed(player, bone) ? `<str>${bone.label}</str>` : open(bone.label)));
  }
}

let shared = null;

/** The one state both quest files and their units work on, made by whichever registers first. */
function common(api) {
  if (shared) return shared;
  const ids = api.core.ItemIdentifiers;
  const first = new Collection(ids, BONES_I, "quest.rag_and_bone_man_i.handed");
  const second = new Collection(ids, BONES_II, "quest.rag_and_bone_man_ii.bones");
  const bones = [...first.bones, ...second.bones];
  const flag = (player, attribute) => (Number(player.getAttribute(attribute)) || 0) !== 0;

  function wireI(stage, player) {
    if (stage >= STAGE_COMPLETE) return 4;
    if (stage < STAGE_STARTED) return 0;
    if (first.owed(player).length === 0) return 3;
    return flag(player, ATTRIBUTE.BRIEFED) ? 2 : 1;
  }

  shared = {
    first, second, wireI, flag,
    byRaw: new Map(bones.map((bone) => [bone.raw, bone])),
    byPotted: new Map(bones.map((bone) => [bone.potted, bone])),
    byPolished: new Map(bones.map((bone) => [bone.polished, bone])),
    setFlag(player, attribute, varbit) {
      player.setAttribute(attribute, 1);
      if (varbit !== undefined) player.getPacketSender().sendVarbit(varbit, 1);
    },
    sendStageI: (player) => player.getPacketSender().sendConfig(VARP_I, wireI(first.stage(player), player)),
    /** Everything but the two stages, which the quest runtime sends. */
    sendVarbits(player) {
      const sender = player.getPacketSender();
      const rewarded = second.complete(player) ? 1 : 0;
      sender.sendVarbit(VARBIT.SPOKEN, flag(player, ATTRIBUTE.SPOKEN) || first.stage(player) > 0 ? 1 : 0);
      sender.sendVarbit(VARBIT.WINE, flag(player, ATTRIBUTE.WINE) ? 1 : 0);
      sender.sendVarbit(VARBIT.CHECKED_LIST, flag(player, ATTRIBUTE.CHECKED_LIST) ? 1 : 0);
      sender.sendVarbit(VARBIT.HELM, rewarded);
      sender.sendVarbit(VARBIT.BONESACK, rewarded);
    },
  };
  return shared;
}

module.exports = { common, ATTRIBUTE, OWN_DROP, STAGE_COMPLETE, STAGE_STARTED, VARBIT, VARBIT_II, VARP_I, VARP_II };
