// The client's loot tracker. Content asks for an entry with "loot-tracker:add":
//   { player, source, category, items: [[itemId, amount], ...] }
// `source` is the loot tracker's source (cache enum 4976: 22 "Draynor Rooftop Course", ...), and
// `category` is the third argument live sends with it (5 for the Agility courses, 11 for the
// farming patches). The entry gets the player's next key, and is sent as cache script 7197
// (loottracker_sourceadd: source, key, category, -1), then 7198 per item (loottracker_lootadd:
// source, key, item, amount). A source with nothing found (a lap with no mark) is still added.
//
// rsprox captures (main game, rev 241 and 242: 20261109T090342-d73fc6a, 20261108T062407-ae5c1f1,
// 20261027T185126-57eba26, 20261024T001512-d0ad0dc and more): every rooftop lap sends 7197 with
// category 5 as it ends, and a mark of grace spawned with it 7198 with grace and 1, both under the
// same key. The key counts up by one an entry, whichever source it is for (a boss's contact and
// the next farming harvest take consecutive keys), and carries on from session to session, so it
// is kept with the player.
//
// Loot taken from an NPC without a kill (a pickpocket) is "loot-tracker:add-npc":
//   { player, npcId, items: [[itemId, amount], ...] }
// sent as cache script 7192 (loottracker_add_loot: npc, key, item, amount) per item, all under the
// player's next key from the same count. Loot that arrives over more than one tick under one key (a
// Forestry gift: the nest, then the bark and leaves the tick after, 237/01104.txt ticks 6386-6387)
// takes a key first with "loot-tracker:next-key" { player } (filled with `key`) and passes it as `key`.
//
// Loot taken from a loc (a stall) is "loot-tracker:add-loc":
//   { player, locId, category, items: [[itemId, amount], ...] }
// sent as cache script 7193 (loottracker_sourceadd with the loc's name: loc, key, category, -1), then
// 7194 per item (loottracker_lootadd: loc, key, item, amount), under the player's next key from the
// same count. rsprox captures (rev 241/242, local 1001550 and 58 more): every Ardougne baker's stall
// theft sends 7193 [cakethiefstall, key, 6, -1] and 7194 [cakethiefstall, key, cake, 1] the tick the
// cake arrives; mining (category 8), woodcutting (10) and runecrafting (4) use the same pair. The key
// is the one 7197 counts with (1001517: a herb patch's 7197 takes 9363, the next tin rock's 7193 9364).
//
// When the loc changes between source and drop (a jungle cut), split the pair:
// "loot-tracker:add-loc-source" { player, locId, category } sends 7193 and fills in `key`.
// "loot-tracker:add-loc-item" { player, locId, key, itemId, amount } sends 7194 for the new loc.
//
// Loot made from an item (remains burnt on Mort'ton's pyres) comes in two parts. As the item is used up,
// "loot-tracker:add-obj-source":
//   { player, objId, category } (filled with `key`)
// is cache script 7195 (loottracker_register_source_obj: obj, key, category, -1) under the player's next key, and
// as the loot comes "loot-tracker:add-obj":
//   { player, objId, key, items: [[itemId, amount], ...] }
// is 7196 (loottracker_add_drop_obj: obj, key, item, amount) per item under that key. rsprox.com
// ea2716803db74e4eaff10031ee015b01 t273 [3396, 69161, 3, -1] and t277 [3396, 69161, 3450, 1];
// 9e40ac5d69c94d94b0438fc9987bea4f t51 and t55 the same with key 28147.
const NEXT_KEY_ATTRIBUTE = "loot-tracker:next-key";
const SOURCE_ADD_SCRIPT = 7197;
const LOOT_ADD_SCRIPT = 7198;
const NPC_LOOT_SCRIPT = 7192;
const LOC_SOURCE_ADD_SCRIPT = 7193;
const LOC_LOOT_ADD_SCRIPT = 7194;
const OBJ_SOURCE_ADD_SCRIPT = 7195;
const OBJ_LOOT_ADD_SCRIPT = 7196;
/** The fourth argument of 7197, always -1 in the captures. */
const SOURCE_ADD_UNUSED = -1;

function nextKey(player) {
  const key = player.getAttribute(NEXT_KEY_ATTRIBUTE) ?? 1;
  player.setAttribute(NEXT_KEY_ATTRIBUTE, key + 1);
  return key;
}

function addEntry({ player, source, category, items = [] }) {
  if (!player || !Number.isInteger(source) || !Number.isInteger(category)) return;
  const key = nextKey(player);
  const sender = player.getPacketSender();
  sender.sendClientScript(SOURCE_ADD_SCRIPT, source, key, category, SOURCE_ADD_UNUSED);
  for (const [itemId, amount] of items) {
    if (amount > 0) sender.sendClientScript(LOOT_ADD_SCRIPT, source, key, itemId, amount);
  }
}

function addNpcEntry({ player, npcId, items = [], key: given }) {
  if (!player || !Number.isInteger(npcId)) return;
  const found = items.filter(([itemId, amount]) => Number.isInteger(itemId) && itemId >= 0 && amount > 0);
  if (found.length === 0) return;
  const key = Number.isInteger(given) ? given : nextKey(player);
  const sender = player.getPacketSender();
  for (const [itemId, amount] of found) sender.sendClientScript(NPC_LOOT_SCRIPT, npcId, key, itemId, amount);
}

function validLoc(player, locId) {
  return player && Number.isInteger(locId) && locId >= 0;
}

function addLocSource(entry) {
  const { player, locId, category } = entry ?? {};
  if (!validLoc(player, locId) || !Number.isInteger(category)) return;
  entry.key = nextKey(player);
  player.getPacketSender().sendClientScript(LOC_SOURCE_ADD_SCRIPT, locId, entry.key, category, SOURCE_ADD_UNUSED);
}

function validLocItem(itemId, amount) {
  return Number.isInteger(itemId) && itemId >= 0 && amount > 0;
}

function addLocItem({ player, locId, key, itemId, amount }) {
  if (!validLoc(player, locId) || !Number.isInteger(key) || key < 1) return;
  if (!validLocItem(itemId, amount)) return;
  player.getPacketSender().sendClientScript(LOC_LOOT_ADD_SCRIPT, locId, key, itemId, amount);
}

function addLocEntry({ player, locId, category, items = [] }) {
  if (!items.some(([itemId, amount]) => validLocItem(itemId, amount))) return;
  const source = { player, locId, category };
  addLocSource(source);
  if (source.key === undefined) return;
  for (const [itemId, amount] of items) addLocItem({ player, locId, key: source.key, itemId, amount });
}

function addObjSource(entry) {
  const { player, objId, category } = entry ?? {};
  if (!player || !Number.isInteger(objId) || objId < 0 || !Number.isInteger(category)) return;
  entry.key = nextKey(player);
  player.getPacketSender().sendClientScript(OBJ_SOURCE_ADD_SCRIPT, objId, entry.key, category, SOURCE_ADD_UNUSED);
}

function addObjLoot({ player, objId, key, items = [] }) {
  if (!player || !Number.isInteger(objId) || objId < 0 || !Number.isInteger(key)) return;
  for (const [itemId, amount] of items) {
    if (Number.isInteger(itemId) && itemId >= 0 && amount > 0) {
      player.getPacketSender().sendClientScript(OBJ_LOOT_ADD_SCRIPT, objId, key, itemId, amount);
    }
  }
}

function reserveKey(request) {
  if (request?.player) request.key = nextKey(request.player);
}

module.exports = {
  name: "LootTracker",
  description: "Feeds the client's loot tracker with the loot other content reports.",
  register(api) {
    api.persistAttribute(NEXT_KEY_ATTRIBUTE, 1);
    api.onCustomEvent("loot-tracker:add", addEntry);
    api.onCustomEvent("loot-tracker:add-npc", addNpcEntry);
    api.onCustomEvent("loot-tracker:add-loc", addLocEntry);
    api.onCustomEvent("loot-tracker:add-loc-source", addLocSource);
    api.onCustomEvent("loot-tracker:add-loc-item", addLocItem);
    api.onCustomEvent("loot-tracker:add-obj-source", addObjSource);
    api.onCustomEvent("loot-tracker:add-obj", addObjLoot);
    api.onCustomEvent("loot-tracker:next-key", reserveKey);
  },
};
