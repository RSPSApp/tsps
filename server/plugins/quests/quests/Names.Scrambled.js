/**
 * Scrambled!: the egg never keeps one name. The ten names are the values of the cache's
 * scrambled_egg_name varbit: live sets it as a line names the egg, and renames the egg NPCs
 * themselves every dozen ticks or so (captures 3072 and 1106).
 */
const VARBIT_EGG_NAME = 16771;
const EGG_NAMES = [
  "Humphrey Dumphrey", "Humpty Fumty", "Lumpty Mumpty", "Pumpty Lumpty", "Mumpty Rumpty",
  "Wumty Scrumpty", "Rumpty Bumpty", "Gumty Fumty", "Bumpty Numpty", "Scrumpty Lumpy",
];
/** The names a transcript line may carry: the ten, the Wiki's two mash-ups and its placeholder. */
const NAMED = new RegExp([...EGG_NAMES, "Scrumpty Numpty", "Scrumpty Rumpty", "\\[[Ee]gg name\\]"].join("|"), "g");
/** Ticks between an egg NPC's name changes: 12 plus up to 3 more, the captures' spread. */
const RENAME_TICKS = 12;
const RENAME_SPREAD = 4;

module.exports = function createEggNames(api) {
  const { CountdownTask, TaskManager } = api.core;
  const renaming = new WeakSet();

  const randomIndex = () => Math.floor(Math.random() * EGG_NAMES.length);

  /** A line that names the egg, with one freshly picked name in place of every mention. */
  function fill(player, text) {
    NAMED.lastIndex = 0;
    if (!NAMED.test(text)) return text;
    const index = randomIndex();
    player.getPacketSender().sendVarbit(VARBIT_EGG_NAME, index);
    NAMED.lastIndex = 0;
    return text.replace(NAMED, EGG_NAMES[index]);
  }

  function rename(npc) {
    npc.setTypeCustomisation?.({ name: EGG_NAMES[randomIndex()] });
  }

  /** Renames an egg NPC now and for as long as it is in the world. */
  function start(npc) {
    if (!npc || renaming.has(npc)) return;
    renaming.add(npc);
    rename(npc);
    const again = () => TaskManager.submit(new CountdownTask(npc, RENAME_TICKS + Math.floor(Math.random() * RENAME_SPREAD), () => {
      if (npc.isRegistered?.() === false) return;
      rename(npc);
      again();
    }));
    again();
  }

  return { fill, rename, start };
};

module.exports.EGG_NAMES = EGG_NAMES;
module.exports.VARBIT_EGG_NAME = VARBIT_EGG_NAME;
