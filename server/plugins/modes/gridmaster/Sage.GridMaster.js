/**
 * The Sage, Grid Master's tutor, in the Lumbridge Castle courtyard (data `sage`; Wiki "The Sage
 * (Grid Master)" and its transcript). Talk-to asks about Grid Master or reclaiming; Collect-items,
 * and the second choice, hand back what the character owns none of: the Dramen staff, each claimed
 * relic's items, and the claimed corrupted shark and unread skill scrolls. A reward that gives
 * items may be claimed next to them (`gridmaster:near-sage` { player } -> near, Grid's question).
 *
 * Recorded (rsprox 3276, rev 234): the choices, and the lines when nothing is owed and for Grid
 * Master. Ours: the transcript's pictured boxes are plain message boxes, and a full inventory
 * hands over what fits.
 */
const Common = require("./Common.GridMaster");
const Grid = require("./Grid.GridMaster");
const Scrolls = require("./Scrolls.GridMaster");

const { sage } = Common.DATA;
const NAME = "The Sage";

function npcId() {
  return Common.core.CacheDefinitions.getNpcId(sage.npc);
}

function nearSage(player) {
  const [x, y, z] = sage.spawn;
  const here = player.getLocation?.();
  return Boolean(here) && here.getZ() === z && here.isWithinDistance(new Common.core.Location(x, y, z), Common.DATA.bankReach);
}

/** Carried, worn, banked or in an item that stores it. */
function owns(player, itemId) {
  if (Common.core.Bank.owns(player, itemId)) return true;
  const query = { player, itemId, owned: false };
  Common.api.emitCustomEvent("storage:owned", query);
  return query.owned;
}

/** The items to hand back: those the character is due and owns none of. */
function owed(player) {
  const { CacheDefinitions } = Common.core;
  const due = sage.supplies.map((name) => CacheDefinitions.getObjId(name));
  const read = player.getAttribute(Scrolls.BONDS_ATTRIBUTE) ?? {};
  for (const reward of Grid.claimedRewards(player)) {
    if (reward.relic) {
      const query = { relic: Grid.relicKey(reward.name), items: [] };
      Common.api.emitCustomEvent("league:relic-items", query);
      due.push(...query.items);
    } else if (sage.rewards.includes(reward.name) && !read[`${reward.name} scroll`]) {
      due.push(reward.objects[0]);
    }
  }
  return [...new Set(due)].filter((id) => Number.isInteger(id) && !owns(player, id));
}

function show(player, ...dialogues) {
  player.getDialogueManager().startDialogues(new Common.core.DialogueChainBuilder().add(...dialogues));
}

function collect(player) {
  const { NpcDialogue, StatementDialogue, ItemStatementDialogue } = Common.core;
  const items = owed(player);
  if (!items.length) return show(player, new NpcDialogue(0, npcId(), Common.message("sageNothing")));
  const inventory = player.getInventory();
  const given = items.slice(0, inventory.getFreeSlots());
  for (const id of given) inventory.adds(id, 1);
  if (!given.length) return show(player, new StatementDialogue(0, Common.message("sageFull")));
  show(player, new ItemStatementDialogue(0, given[0], Common.message(given.length > 1 ? "sageItems" : "sageItem")));
}

function explain(player) {
  const { PlayerDialogue, NpcDialogue, StatementDialogue } = Common.core;
  show(player,
    new PlayerDialogue(0, Common.message("sageAsk")),
    new NpcDialogue(1, npcId(), Common.message("sageAnswer")),
    ...["sageGrid1", "sageGrid2", "sageGrid3"].map((key, n) => new StatementDialogue(2 + n, Common.message(key))));
}

function isOurs(player, id) {
  return Common.isPlaying(player) && id === npcId();
}

function talk({ player, npcId: id }) {
  if (!isOurs(player, id)) return false;
  const { OptionDialogue } = Common.core;
  show(player, new OptionDialogue(0, { executeOption: (option) => {
    player.getPacketSender().sendInterfaceRemoval();
    if (Number(option) === 1) explain(player);
    else if (Number(option) === 2) collect(player);
  } }, "Grid Master", "Reclaiming Items").setTitle(Common.message("sageTopic")));
  return true;
}

function collectItems({ player, npcId: id }) {
  if (!isOurs(player, id)) return false;
  collect(player);
  return true;
}

module.exports = function attach(api) {
  api.onServerStartup(() => {
    const [x, y, z] = sage.spawn;
    api.spawnNpc({ id: npcId(), x, y, z, wanderRadius: 0 });
  });
  api.onCustomEvent("gridmaster:near-sage", (query) => { query.near ||= nearSage(query.player); });
  api.onNpcInteraction(NAME, { "Talk-to": talk, "Collect-items": collectItems });
};

Object.assign(module.exports, { nearSage, owed, talk, collectItems });
