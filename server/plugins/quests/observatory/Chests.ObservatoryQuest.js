/**
 * The Observatory dungeon's chests that never hold the kitchen key: seven with a poison spider in them and one with
 * antipoison (docs/quests/observatory-quest/README.md). Chests.plugin.js opens and shuts them; this answers their Search.
 *
 * From the OSRS Wiki, as no public recording searches one: the messages (the quest's transcript, "Searching a spider chest"
 * and "Searching an antipoison chest"), the spider's level 31 (id 5373, "Spawns when opening chests"), that it poisons the
 * player at once ("simply being in combat with them will inflict poison", starting at 3) and that the antipoison never
 * runs out. No spider stands about in the dungeon: seven recordings on normal worlds show none.
 *
 * Inferred: they are searched as the three key chests are (Search.ObservatoryQuest.js, rsprox.com
 * 6fda120df59944eb819955286a075c63 t741-743): the arrive delay, the look, `busy`, and what is inside two ticks later.
 * Not from OSRS (server/AGENTS.md rule 10), from Lost City's 2004 script (quest_itgronigen.rs2 in
 * https://github.com/LostCityRS/Content/tree/65b754f768b79b941b21b2a1eb3b0d1ecae3cdfe/scripts/quests/quest_itgronigen/scripts):
 * the spider goes for the player who searched, from a tile beside them, and is gone after 500 ticks; and the words for a full inventory.
 * Ours: a chest whose spider is still about lets no second one out.
 */
const ArriveDelay = require("../../objects/ArriveDelay");
const searchChest = require("./Search.ObservatoryQuest");

const SPIDER_CHEST = "qip_obs_keep_chest_open"; // 25392
const ANTIPOISON_CHEST = "opendungeonchest"; // 2194
const SPIDER_TICKS = 500;
/** Poison severity is five points for each point of the first hit: 3 (Wiki, Poison spider). */
const SPIDER_POISON_SEVERITY = 15;
const MESSAGES = {
  spider: "This chest contains a poisonous spider.",
  antipoison: "This chest contains some antipoison.",
  full: "But you don't have space to carry it.",
};
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

let api = null;
/** Chest tile -> the spider it let out. */
const spiders = new Map();

const chestKey = (object) => `${object.getLocation().getX()},${object.getLocation().getY()}`;

/** A free tile beside the player that they could step to, or their own. */
function spiderTile(player) {
  const { RegionManager, World } = api.core;
  const at = player.getLocation();
  for (const [dx, dy] of SIDES) {
    const tile = at.transform(dx, dy);
    if (player.getMovementQueue().canWalkTo(tile, at) && !RegionManager.blocked(tile, null) && !World.isNpcOccupyingTile?.(tile)) return tile;
  }
  return at;
}

function releaseSpider(player, object) {
  const { CombatFactory, CountdownTask, NpcIdentifiers, TaskManager } = api.core;
  player.sendMessage(MESSAGES.spider);
  const key = chestKey(object);
  if (spiders.get(key)?.isRegistered?.()) return;
  const tile = spiderTile(player);
  const spider = api.spawnNpc({ id: NpcIdentifiers.POISON_SPIDER_2, x: tile.getX(), y: tile.getY(), z: tile.getZ() });
  if (!spider) return;
  spider.__skipDefaultRespawn = true;
  spiders.set(key, spider);
  spider.getCombat().attack(player);
  CombatFactory.poisonEntity(player, SPIDER_POISON_SEVERITY);
  TaskManager.submit(new CountdownTask(spider, SPIDER_TICKS, () => {
    if (spiders.get(key) === spider) spiders.delete(key);
    if (spider.isRegistered()) api.removeNpc(spider);
  }));
}

function takeAntipoison(player) {
  const inventory = player.getInventory();
  player.sendMessage(MESSAGES.antipoison);
  if (inventory.isFull()) player.sendMessage(MESSAGES.full);
  else inventory.adds(api.core.ItemIdentifiers.ANTIPOISON_1_, 1);
}

function search({ player, object, objectId }) {
  const { CacheDefinitions } = api.core;
  const spider = objectId === CacheDefinitions.getLocId(SPIDER_CHEST);
  if (!spider && objectId !== CacheDefinitions.getLocId(ANTIPOISON_CHEST)) return false;
  const find = () => (spider ? releaseSpider(player, object) : takeAntipoison(player));
  ArriveDelay.afterArrival(api.core, player, () => searchChest(api.core, player, find));
  return true;
}

module.exports = function attachDungeonChests(pluginApi) {
  api = pluginApi;
  pluginApi.onObjectInteraction("Chest", { Search: search });
};
