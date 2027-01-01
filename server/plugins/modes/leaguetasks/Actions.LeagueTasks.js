/**
 * Awarding the tasks named by a deed rather than a kill or a level (docs/leagues.md, Tasks): each
 * kind listens to the events the skills and content already emit, so no task is named here.
 *
 * - `equip { items }`: any of the items worn, `equip-all { items }` every one of them at once (an
 *   entry that is a list takes any of its items), `equip-any-set { sets }` every piece of one of the
 *   sets, on
 *   `equipment:changed` (every worn-items refresh) and at login.
 * - `prayer-bonus { min }`: the worn items' prayer bonus at least that, checked as equip kinds are.
 * - `equip-each { items, any? }`: every one of the items worn at some point, `any` any one of them
 *   completing alone (the ones sharing a slot - five godswords, six god books - cannot be worn at
 *   once, so they are collected over time); `equip-count { items, count }`: that many different ones
 *   of the items over time ("N unique Echo Items"). Both keep what has been worn in
 *   `league:task-worn` (task id -> the worn units' keys, `unitKey`; older saves' index keys are moved on read), so the same item worn twice does not count
 *   twice and the progress survives a logout. A unit is an item name, an item id, a list of
 *   either ("any of"), or `{ all: [units] }` (every one worn together: a Barrows set); every equip kind understands all three, and `count` on a plain `equip` is the
 *   stack size the item must be worn with ("a stack of at least 100 Black Chinchompas").
 * - `produce { items, count }`: that many of the items made or gathered, whatever the skill:
 *   `skills:produced` { itemId, amount } (cooking, crafting, fletching, herblore, smithing),
 *   `fishing:success` { itemId, amount? }, `woodcutting:success` { logId, logAmount? }, `mining:success` { itemId, amount? } and
 *   `runecrafting:success` { runeId, rolls, amountPerEssence }. An item made outside the skills' own loops
 *   says so with `items:made` { itemId, amount } (sunfire wine, a dragonfire shield, a divine rune pouch, a catch Animal Wrangler cooks, the fish and bars Infernal Gathering's tools make), which
 *   production relics do not add to; singing bowls, sawmills and Plank Make have events of their own.
 * - `hunt { npcs, count }`: creatures caught, `hunter:success` { npcId }.
 * - `pickpocket { npcs, count }`: pockets picked, `thieving:success` { method: "pickpocket", target, npcId }: the
 *   kind of target ("man"), or the NPC's own name where kinds share one (Ardougne's and Varlamore's "knight").
 * - `clue { tier, count }`: reward caskets of the tier opened, `treasure-trails:casket-opened` { tier }.
 * - `eat { items, count }`: the food eaten, `food:eaten` { itemId }; `drink { items, count }`: the
 *   potion drunk (by its name, without doses), `potions:drunk` { name }, or a drink that is food
 *   (moon-lite, a LizardKicker), `food:eaten`; `eat-heal { heal }`: a food that restores at least
 *   that much, `food:eaten` { restores }.
 * - `burn { items, count }`: logs lit for a fire, `firemaking:success` { itemId }, or burnt by a relic
 *   as they are chopped where its league's tasks count them, `league:log-burnt` { itemId, amount?, tasks: true }
 *   (Woodsman: confirmed by players; Shattered Relics' Slash & Burn: Wiki); `burn-food
 *   { count }`: food burnt cooking it, `cooking:burnt`; `bury { items | any, count }`: bones buried,
 *   `prayer:buried` { itemId } (by hand, not a bonecrusher's).
 * - `cast { spells, count }`: a spell whose cost is paid, `magic:cast-committed` { spell } (a
 *   combat cast) or `magic:item-spell-cast` { spell } (an alchemy), named
 *   by the server's own spell registries (CombatSpells, EffectSpells: ICE_BURST is Ice Burst,
 *   LOW_ALCHEMY Low Level Alchemy).
 * - `steal { stalls, items?, objectIds?, count }`: a theft from one of the stalls (by its loc name; by
 *   its cache id too where `objectIds` names one), of one of the items if listed, `thieving:success` { method: "stall", stall, itemId, objectId }.
 * - `pick { plants, count }`: a field's crop picked (by the plant: Wheat for its grain),
 *   `world:picked` { plant }; `pick-each { plants: { plant: count } }`: each of them that many.
 * - `obtain { items, count }`: the named items obtained from any source that reports one - a logged
 *   obtain (`collection-log:obtain`: NPC drops, minigame and content rewards, shops), an actually
 *   awarded loot roll (`npc-drops:roll`: Zalcano, the Revenants), a Motherlode Mine nugget, a mined
 *   gem, a fishing casket or an old boot, a searched bird's nest seed, a coin pouch's coins, a Target
 *   round's score, a Miscellania collection, a Fortis Colosseum run's Glory, or the Rogue's Castle
 *   chest's loot - counted by amount; an `amount` task ("at least N") is satisfied by one source.
 *   `obtain-all { items }`: every one of the items obtained at some point, the ones gathered kept in
 *   `league:task-obtained` (a same-numbered boot twice counts once; "Obtain every Revenant weapon").
 * - `coin-pouch { coins }`, `archery-target { points }`, `miscellania { approval }`,
 *   `colosseum-glory { glory }`, `motherlode-nuggets { count }`, `nest-seed { items }`: a single
 *   source event of that kind reaching the amount ("Open a stack ... at least 800 Coins",
 *   "Achieve 250 points", "an approval rating of 100%", "Obtain 40,000 Glory", "Obtain 20 Golden
 *   Nuggets", "a Magic seed ... from a birds nest").
 * - `collection-log { category, count }`: that many of the category's slots filled, asked of the
 *   log (`collection-log:slots`) when one fills (`collection-log:slot-filled`) and at login.
 * - `check-health { types | crops, count }`: a grown crop's health checked, by the farming
 *   plugin's crop type (FRUIT_TREE, TREE, CALQUAT...) or crop (CACTUS), `farming:check-health`.
 * - `slayer-tasks { count }` (`slayer:task-completed`), `superior-kills { count }`
 *   (`slayer:superior-killed`), `temple-trek { difficulty, count }` (`temple-trekking:completed`),
 *   `pest-control { boats, count }` (`pest-control:won`).
 * - `prayer { all }`: every prayer named is on at once, checked as each is switched on ("Superhuman Strength and Improved Reflexes").
 * - `prayer { prayers, count }`: a prayer switched on, `prayer:activated` { prayerId }, named as
 *   PrayerHandler's PrayerData names it ("Protect from Melee").
 * - `pet { skilling, count }`: a new pet, a skilling pet's if `skilling`, `pets:obtained` { skill }.
 * - `tempoross { count }`: Tempoross subdued, `tempoross:subdued`; `open-chest { chests, count }`: a
 *   key chest opened, by its name, `chests:opened`.
 * - `plant { crops | patches, count }` (`farming:planted`), `harvest { crops, count }`
 *   (`farming:harvest`, a patch emptied), `foundry { quality?, count }`
 *   (`giants-foundry:sword-handed-in`), `plunder-chest { room, count }`
 *   (`pyramid-plunder:chest-searched`), `sepulchre-floor { floor, count }`
 *   (`hallowed-sepulchre:floor-completed`), `rumours { count }` (`hunter:rumour-completed`),
 *   `random-event { events, count }` (`random-events:completed`, by the event's kind),
 *   `totem { woods, count }` (`vale-totems:decorated`), `dummy { count }` (`dummies:hit`),
 *   `gather-with { skill, tools, items?, count }` (`woodcutting:success`'s axeId, `mining:success`'s pickaxeId),
 *   `teleport { spells, count }` (`spell:teleport-arrival`, by SpellTeleports' lower-cased name),
 *   `rifts { count }` (`guardians-of-the-rift:rift-closed`'s own total of rifts closed),
 *   `prayer-restore { amount, count }` (`altars:prayed`'s `restored`, one prayer restoring at least that),
 *   `tob { modes, count }` (`tob:completed`, a raid of one of the modes), `emote { slots, count }`
 *   (`player:emote`, by the emote tab's slot), `take { items, source, count }` (`ground-items:taken`,
 *   picked up by hand, "pickup", or by Telekinetic Grab, "telegrab"), `pickpocket-loot { npcs, items,
 *   count }` (`thieving:looted`, the loot handed over holding one of the items), `bird-nest { count }`
 *   (`woodcutting:nest-drop` or `woodcutting:clue-nest`, a nest from a tree), `buy { items, shops, count }` (`shop:purchase`, that
 *   item bought from one of those shops, by their names), `alch { coins, count }`
 *   (`magic:alchemy-completed`, an alchemy paying at least that many coins), `bank { place, count }`
 *   (`bank:opened`, the bank opened inside the place: a town's bank), `npc-op { npcs, option, count }`
 *   (`npc:operated`, a menu option, "talk-to" or "pet", that something answered on an NPC of the name),
 *   `object-op { objects?, objectIds?, option?, place?, area?, count }` (`object:operated`, a menu
 *   option something answered on a loc: the cache ids and/or the loc's names, the option lower-cased:
 *   "open", "fill"; a task naming neither the ids nor the names takes any loc, one naming only the
 *   option that option's locs),
 *   `item-op { items?, itemIds?, option?, amount?, count }` (`item:operated`, an item's own inventory
 *   action something answered - its cache id and/or name, the option lower-cased: "open", "open-all";
 *   an `amount` the one action must have covered at once, "28 Coin Pouches at once"),
 *   `shortcut { shortcuts, count }` (`agility:obstacle`'s `shortcut`, an agility shortcut crossed, by
 *   its name in agility-shortcuts.json).
 * - `deed { event, items?, where?, count }`: a content plugin's own event of the deed (the generator's
 *   table names it: `ectofuntus:worshipped`, `runecrafting:pouch-filled`), its `itemId` one of the items
 *   if the trigger names them, its other fields the `where` values.
 * - `agility-laps { courses, count }`: laps of any of the courses (the agility plugin's keys),
 *   `agility:lap` { course, count }; Yama's stepping stones count each stone as a lap.
 *
 * - `chop-logs { count }`: any logs chopped (`woodcutting:success` giving an item named "... logs");
 *   `cook { count }`: anything cooked on a fire or range (`skills:produced` of kind "cook"), or by
 *   Hotfoot as it is caught (kind "hotfoot", each fish).
 *   `prayer { any: true }` takes whichever prayer is switched on.
 *
 * - `enter { place }`: the player inside one of the catalog's named places (its boxes, zones).
 *
 * Any counted trigger may add `resetOn { event, items?, npcs? }`: that event (its `itemId` one of the
 * items, its pickpocket `target` one of the NPCs, if named) starts the count again: "Cook 5 pieces of food
 * in a row without burning them" (`cooking:burnt`), "10 times in a row without failing"
 * (`thieving:failure`).
 *
 * A `deed` may bound the event's fields (`atLeast`, `atMost`), an `obtain` of `source: "drop"` may
 * name whose drop it must be (`from`: NPC names), and any counted trigger may add `wearingAll`
 * (every one of those worn).
 *
 * Any counted trigger may add `wearing { items }` (one of them worn as the deed happens) and
 * `near { npcs?, objects?, options?, distance }` (an NPC or loc of one of the names, or a loc with
 * one of the options, that close to its footprint): "Cook something with an apron", "Cry near a
 * child".
 *
 * A trigger with an `area` counts only deeds done there (`league:area-at`, the player's tile), one
 * with a `place` only inside that place's bounds.
 *
 * Counts toward a task are kept per task in `league:task-progress` (task id -> count) until it
 * completes; a deed no open task accepts is not kept.
 */
const Common = require("./Common.LeagueTasks");
const Complete = require("./Complete.LeagueTasks");
const { attackWeaponId } = require("../../combat/effects/AttackWeapon");

const CATSPEAK = ["Catspeak amulet", "Catspeak amulet(e)"];

/** Progress toward open counted tasks: task id -> count. */
const PROGRESS_ATTRIBUTE = "league:task-progress";
/** The items worn over time toward open `equip-each` / `equip-count` tasks: task id -> { unit key: 1 } (`unitKey`). */
const WORN_ATTRIBUTE = "league:task-worn";
/**
 * Older saves keyed that progress by the unit's index in the task's list. Those keys move to the unit
 * at that index, except for the tasks whose lists have changed since, where an index names another
 * item: Demonic Pacts' echo item tasks went from 23 entries (the "Echo ..." items first) to the ten
 * uniques, so their old keys are dropped. League type -> task ids (Raging Echoes shares an id, its list unchanged).
 */
const INDEX_KEYS_DROPPED = new Map([
  [6, new Set(["equip-one-unique-echo-item", "equip-2-unique-echo-items", "equip-3-unique-echo-items", "equip-four-unique-echo-items"])],
]);
/** The items obtained over time toward open `obtain-all` tasks: task id -> { item id: 1 } (persisted). */
const OBTAINED_ATTRIBUTE = "league:task-obtained";

/** League type -> { equip, eatHeal: tasks; produce, hunt, pickpocket, clue, laps, eat, drink: Map(lower-cased name -> tasks) }. */
const index = new Map();

/** Lower-cased, without a potion's doses ("Strength potion(4)" is the Strength potion). */
const key = (name) => String(name ?? "").toLowerCase().replace(/\(\d\)$/, "");

function add(map, name, task) {
  map.set(key(name), (map.get(key(name)) ?? []).concat(task));
}

function indexOf(type) {
  if (index.has(type)) return index.get(type);
  const entry = { enter: new Map(), deeds: new Map(), rifts: [], equip: [], produce: new Map(), hunt: new Map(), pickpocket: new Map(), clue: new Map(), laps: new Map(), eat: new Map(), drink: new Map(), eatHeal: [], burn: new Map(), bury: new Map(), buryAny: [], burnFood: [], cast: new Map(), steal: [], pick: new Map(), pickEach: [], collectionLog: [], checkHealth: new Map(), events: new Map(), prayer: new Map(), prayerAll: new Map(), prayerAny: [], obtain: new Map(), obtainAll: [] };
  for (const task of Common.catalog(type).tasks) {
    const trigger = task.trigger;
    if (trigger?.kind === "enter") entry.enter.set(trigger.place, (entry.enter.get(trigger.place) ?? []).concat(task));
    else if (trigger?.kind === "rifts") entry.rifts.push(task);
    else if (EQUIP_KINDS.has(trigger?.kind)) entry.equip.push(task);
    else if (trigger?.kind === "produce") for (const item of trigger.items ?? []) add(entry.produce, item, task);
    else if (trigger?.kind === "hunt") for (const npc of trigger.npcs ?? []) add(entry.hunt, npc, task);
    else if (trigger?.kind === "pickpocket") for (const npc of trigger.npcs ?? []) add(entry.pickpocket, npc, task);
    else if (trigger?.kind === "clue") add(entry.clue, trigger.tier, task);
    else if (trigger?.kind === "eat" || trigger?.kind === "drink") for (const item of trigger.items ?? []) add(entry[trigger.kind], item, task);
    else if (trigger?.kind === "eat-heal") entry.eatHeal.push(task);
    else if (trigger?.kind === "burn") for (const item of trigger.items ?? []) add(entry.burn, item, task);
    else if (trigger?.kind === "bury" && trigger.any) entry.buryAny.push(task);
    else if (trigger?.kind === "bury") for (const item of trigger.items ?? []) add(entry.bury, item, task);
    else if (trigger?.kind === "burn-food") entry.burnFood.push(task);
    else if (trigger?.kind === "steal") entry.steal.push(task);
    else if (trigger?.kind === "pick") for (const plant of trigger.plants ?? []) add(entry.pick, plant, task);
    else if (trigger?.kind === "pick-each") entry.pickEach.push(task);
    else if (trigger?.kind === "collection-log") entry.collectionLog.push(task);
    else if (trigger?.kind === "obtain") for (const item of trigger.items ?? []) add(entry.obtain, item, task);
    else if (trigger?.kind === "obtain-all") entry.obtainAll.push(task);
    else if (trigger?.kind === "deed") entry.deeds.set(trigger.event, (entry.deeds.get(trigger.event) ?? []).concat(task));
    else if (EVENT_KINDS.has(trigger?.kind)) add(entry.events, trigger.kind, task);
    else if (trigger?.kind === "prayer" && trigger.any) entry.prayerAny.push(task);
    else if (trigger?.kind === "prayer" && trigger.all) for (const prayer of trigger.all) add(entry.prayerAll, prayer, task);
    else if (trigger?.kind === "prayer") for (const prayer of trigger.prayers ?? []) add(entry.prayer, prayer, task);
    else if (trigger?.kind === "check-health") {
      for (const cropType of trigger.types ?? []) add(entry.checkHealth, `type:${cropType}`, task);
      for (const crop of trigger.crops ?? []) add(entry.checkHealth, `crop:${crop}`, task);
    }
    else if (trigger?.kind === "cast") for (const spell of trigger.spells ?? []) add(entry.cast, spell, task);
    else if (trigger?.kind === "agility-laps") for (const course of trigger.courses ?? []) add(entry.laps, course, task);
  }
  index.set(type, entry);
  return entry;
}

function progressOf(player) {
  const value = player.getAttribute(PROGRESS_ATTRIBUTE);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** `amount` toward each open task of `kind` that accepts `name`; a task that reaches its count completes. */
function count(player, kind, name, amount = 1) {
  const type = Common.leagueOf(player);
  if (type === null || !(amount > 0)) return;
  countTasks(player, type, indexOf(type)[kind].get(key(name)), amount);
}

/** `amount` toward each of `tasks` still open (and done in its area); the ones reaching their count complete. */
function countTasks(player, type, tasks, amount = 1, location) {
  if (!tasks?.length) return;
  const done = new Set(Common.completedIds(player));
  const open = tasks.filter((task) => !done.has(task.id) && inArea(player, type, task, location) && conditionsMet(player, task));
  if (!open.length) return;
  const external = Common.catalog(type).external;
  if (external) {
    for (const task of open) external.advance(player, task, amount);
    return;
  }
  const progress = { ...progressOf(player) };
  const reached = [];
  for (const task of open) {
    const need = Number(task.trigger.count) || 1;
    const total = (Number(progress[task.id]) || 0) + amount;
    progress[task.id] = Math.min(total, need);
    if (total >= need) reached.push(task);
  }
  player.setAttribute(PROGRESS_ATTRIBUTE, progress);
  completeAndClear(player, type, reached, PROGRESS_ATTRIBUTE);
}

/**
 * Completes each task and only then drops its kept progress: a task its locked area refuses
 * (Complete) keeps its progress, at its count, so the next deed after the unlock completes it.
 */
function completeAndClear(player, type, tasks, attribute) {
  for (const task of tasks) {
    if (!Complete.complete(player, task.id, type)) continue;
    const kept = { ...(player.getAttribute(attribute) ?? {}) };
    delete kept[task.id];
    player.setAttribute(attribute, kept);
  }
}

/**
 * A task with an `area` (the areas plugin's id: "Chop 100 Maples in Tirannwn") counts only deeds
 * done on its map there, where the player stands (`league:area-at`, as kill tasks); one with a
 * `place` only deeds done inside the place's bounds. A supplied action location (the
 * tree on a chop-logs event) takes precedence over the adjacent player tile.
 */
function inArea(player, type, task, location) {
  if (task.trigger.area === undefined && task.trigger.place === undefined) return true;
  const at = location ?? player.getLocation?.();
  if (!at) return false;
  // A private fight's instance tile counts as the map tile it copies.
  const tile = Common.sourceTile(player, at.getX(), at.getY(), at.getZ?.() ?? 0);
  if (task.trigger.place !== undefined && !Common.inPlace(task.trigger.place, tile.x, tile.y)) return false;
  if (task.trigger.area === undefined) return true;
  const query = { x: tile.x, y: tile.y, league: type, orBase: true, area: null };
  Common.api.emitCustomEvent("league:area-at", query);
  return query.area === task.trigger.area;
}

/** `catspeak: true`: a catspeak amulet worn, or Dragon Slayer II's lasting cat speech. */
function understandsCats(player) {
  if (CATSPEAK.some((unit) => wornUnit(wornIndexOf(player), unit))) return true;
  const ability = { player, understands: false };
  Common.api.emitCustomEvent("catspeak:can-understand", ability);
  return ability.understands;
}

/**
 * A trigger's own conditions on the player as the deed happens:
 * - `wearing: [items]` (or `{ items }`): one of the items worn (by name), "Cook something with an apron
 *   equipped";
 * - `near { npcs?, objects?, options?, distance }`: an NPC or a loc of one of the names (or a loc
 *   offering one of the menu options: an altar's "Pray-at") within `distance` tiles (Chebyshev, to
 *   the nearest tile of its footprint) on the player's plane and instance: "Cry near a child",
 *   "Activate a prayer near an altar".
 */
function conditionsMet(player, task) {
  const { near } = task.trigger;
  // `wearing: [items]`, or `wearing: { items }` as other kinds name their lists.
  const wearing = Array.isArray(task.trigger.wearing) ? task.trigger.wearing : task.trigger.wearing?.items;
  if (wearing && !wearing.some((unit) => wornUnit(wornIndexOf(player), unit))) return false;
  const { wearingAll } = task.trigger;
  if (wearingAll && !wearingAll.every((unit) => wornUnit(wornIndexOf(player), unit))) return false;
  if (near && !isNear(player, near)) return false;
  if (task.trigger.catspeak && !understandsCats(player)) return false;
  // `outside { rects, z? }`: not inside those boxes (a server area restated: "outside of the Mage Arena").
  const boxed = (box) => {
    const at = player.getLocation?.();
    return Boolean(at) && (box.z === undefined || at.getZ() === box.z)
      && box.rects.some(([minX, minY, maxX, maxY]) => at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY);
  };
  if (task.trigger.outside && boxed(task.trigger.outside)) return false;
  // `inside { rects, z? }`: only inside those boxes (a place the catalog has no name for: "Drink a beer in the Longhall").
  if (task.trigger.inside && !boxed(task.trigger.inside)) return false;
  return true;
}

/** The largest NPC or loc side a `near` search reaches out for (their tile is the south-west one). */
const LARGEST_SIDE = 5;

function isNear(player, { npcs, objects, options, distance }) {
  const at = player.getLocation?.();
  if (!at) return false;
  const reach = Number(distance) || 0;
  const area = player.getPrivateArea?.() ?? null;
  if (npcs?.length) {
    const names = new Set(npcs.map(key));
    for (const npc of Common.core.World.getNpcsNear(at, reach + LARGEST_SIDE, area)) {
      if (!npcNamesOf(npc, player).some((name) => names.has(key(name))) || npc.getLocation().getZ() !== at.getZ()) continue;
      if (npcFootprintDistance(npc, at) <= reach) return true;
    }
  }
  if (objects?.length || options?.length) {
    const names = new Set((objects ?? []).map(key));
    const ops = new Set((options ?? []).map(key));
    const matches = (definition) => names.has(key(definition?.getName?.()))
      || (ops.size > 0 && (definition?.getActions?.() ?? []).some((action) => action && ops.has(key(action))));
    const { MapObjects, Location } = Common.core;
    for (let dx = -(reach + LARGEST_SIDE); dx <= reach; dx++) {
      for (let dy = -(reach + LARGEST_SIDE); dy <= reach; dy++) {
        const tile = new Location(at.getX() + dx, at.getY() + dy, at.getZ());
        for (const object of MapObjects.getObjectsAt(tile, area) ?? []) {
          if (matches(object.getDefinition?.()) && object.footprintDistance(at) <= reach) return true;
        }
      }
    }
  }
  return false;
}

/**
 * The names an NPC goes by for this player: the form it shows them (a multinpc resolved by their
 * vars), its own, and every one of a multinpc's forms' (Civitas' quetzal is spawn
 * 13355, unnamed, whose forms include Renu; RSProx 237/1098 tick 14440 shows it as Renu's form).
 */
function npcNamesOf(npc, player) {
  const names = [npc.getCurrentDefinition?.(player)?.getName?.(), npcName(npc.getId())];
  for (const child of Common.core.CacheDefinitions.getNpc(npc.getId())?.transforms ?? []) {
    if (Number.isInteger(child) && child >= 0) names.push(npcName(child));
  }
  return names.filter((name) => name && name !== "null");
}

function npcFootprintDistance(npc, at) {
  const origin = npc.getLocation();
  const size = Math.max(1, Number(npc.size?.()) || 1);
  const gap = (point, start) => Math.max(0, start - point, point - (start + size - 1));
  return Math.max(gap(at.getX(), origin.getX()), gap(at.getY(), origin.getY()));
}

function itemName(id) {
  return Number.isInteger(id) && id >= 0 ? Common.core.CacheDefinitions.getItem(id)?.name ?? null : null;
}

function npcName(id) {
  return Number.isInteger(id) && id >= 0 ? Common.core.CacheDefinitions.getNpc(id)?.name ?? null : null;
}

function objectName(id) {
  return Number.isInteger(id) && id >= 0 ? Common.core.CacheDefinitions.getObject(id)?.name ?? null : null;
}

/** The kinds awarded by what is worn (see the head), all checked on `equipment:changed` and at login. */
const EQUIP_KINDS = new Set(["equip", "equip-all", "equip-any-set", "equip-each", "equip-count", "prayer-bonus"]);

/** What the player wears, by item name (`key`) and by cache id: a unit a trigger names. */
function wornIndexOf(player) {
  const byName = new Map();
  const byId = new Map();
  for (const item of player.getEquipment().getItems()) {
    if (!item || item.getId() < 0) continue;
    const id = item.getId();
    byId.set(id, item);
    const name = itemName(id);
    if (name) byName.set(key(name), item);
  }
  return { byName, byId };
}

/** Whether a trigger unit (an item name, a cache item id, or a list meaning "any of") is worn. */
function wornUnit(worn, unit) {
  if (Array.isArray(unit)) return unit.some((each) => wornUnit(worn, each));
  if (unit && typeof unit === "object") return unit.all.every((each) => wornUnit(worn, each)); // `{ all: [...] }`: a set worn together
  if (typeof unit === "number") return worn.byId.has(unit);
  return worn.byName.has(key(unit));
}

/** The amount a unit is worn with (a stack of chinchompas), 0 when it is not; an item is at least one. */
function wornAmount(worn, unit) {
  if (Array.isArray(unit)) return Math.max(0, ...unit.map((each) => wornAmount(worn, each)));
  const item = typeof unit === "number" ? worn.byId.get(unit) : worn.byName.get(key(unit));
  if (!item) return 0;
  const amount = item.getAmount?.();
  return Number.isFinite(amount) ? Math.max(0, amount) : 1;
}

/**
 * A unit's stored key, the same whatever its place in the list: an item name lower-cased, an item id
 * as `#id`, "any of" as its keys joined by `|`, a set as `all(...)`. Never all digits, unlike the
 * index keys older saves hold.
 */
function unitKey(unit) {
  if (Array.isArray(unit)) return unit.map(unitKey).join("|");
  if (unit && typeof unit === "object") return `all(${unit.all.map(unitKey).join(",")})`;
  if (typeof unit === "number") return `#${unit}`;
  return key(unit);
}

/** The worn-over-time units kept for the open equip tasks (task id -> { unit key: 1 }), persisted. */
function wornOf(player) {
  const value = player.getAttribute(WORN_ATTRIBUTE);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** A task's kept units, an older save's index keys moved to their units' keys (`INDEX_KEYS_DROPPED`). */
function seenOf(store, task, type) {
  const kept = store[task.id] && typeof store[task.id] === "object" ? store[task.id] : {};
  const dropped = INDEX_KEYS_DROPPED.get(type)?.has(task.id) === true;
  const seen = {};
  for (const stored of Object.keys(kept)) {
    if (!/^\d+$/.test(stored)) seen[stored] = 1;
    else if (!dropped && task.trigger.items[Number(stored)] !== undefined) seen[unitKey(task.trigger.items[Number(stored)])] = 1;
  }
  return seen;
}

function checkWorn(player) {
  const type = Common.leagueOf(player);
  if (type === null) return;
  const tasks = indexOf(type).equip;
  if (!tasks.length) return;
  const worn = wornIndexOf(player);
  const done = new Set(Common.completedIds(player));
  let store = null;
  const completed = [];
  for (const task of tasks) {
    if (done.has(task.id) || !inArea(player, type, task) || !conditionsMet(player, task)) continue;
    const { kind, items, sets, count } = task.trigger;
    if (kind === "prayer-bonus") {
      // "Equip enough items to reach a Prayer bonus of 15": the worn items' prayer bonus, as the
      // equipment screen shows it (BonusManager's own sum, its providers' extras too).
      const { BonusManager } = Common.core;
      BonusManager.update(player);
      if (Number(player.getBonusManager().getOtherBonus()[BonusManager.PRAYER]) >= Number(task.trigger.min)) Complete.complete(player, task.id, type);
      continue;
    }
    if (kind === "equip-any-set") {
      // Every piece of one of the sets, worn at once (Void Knight's three helms share a top and robe).
      if (sets.some((set) => set.every((unit) => wornUnit(worn, unit)))) Complete.complete(player, task.id, type);
      continue;
    }
    if (kind === "equip") {
      // Any one of the items worn; a `count` is the stack it must be worn with ("100 Black Chinchompas").
      if (items.some((unit) => wornUnit(worn, unit) && wornAmount(worn, unit) >= (Number(count) || 1))) Complete.complete(player, task.id, type);
      continue;
    }
    if (kind === "equip-all") {
      // Every entry worn at once; an entry that is a list takes any of its items ("either legs or skirt").
      if (items.every((unit) => wornUnit(worn, unit))) Complete.complete(player, task.id, type);
      continue;
    }
    // equip-each / equip-count: gathered over time, so items sharing a slot (five godswords, six god
    // books, the three Cerberus boots) all count. Each worn unit is kept once, so wearing the same one
    // again is no new unit, and the progress is persisted (a logout does not lose it).
    store ??= { ...wornOf(player) };
    const seen = seenOf(store, task, type);
    for (const unit of items) if (wornUnit(worn, unit)) seen[unitKey(unit)] = 1;
    // Only keys of the task's current units count (a list that has since lost an item).
    const counted = items.filter((unit) => seen[unitKey(unit)] === 1).length;
    const alternatives = task.trigger.any === undefined ? [] : [].concat(task.trigger.any);
    const reached = (kind === "equip-count"
      ? counted >= Math.max(1, Number(count) || 1)
      : counted === items.length)
      || alternatives.some((unit) => wornUnit(worn, unit));
    store[task.id] = seen;
    if (reached) completed.push(task);
  }
  if (store) player.setAttribute(WORN_ATTRIBUTE, store);
  completeAndClear(player, type, completed, WORN_ATTRIBUTE);
}

function equipmentChanged({ player }) {
  if (player) checkWorn(player);
}

function produced({ player, itemId, amount }) {
  if (player) count(player, "produce", itemName(itemId), Number(amount ?? 1));
}

/** Count the reported yield, including delivered Endless Harvest extras, or one for uncounted success events. */
function gathered({ player, itemId, amount }) {
  if (player) count(player, "produce", itemName(itemId), Number(amount) > 1 ? Number(amount) : 1);
}

function chopped({ player, logId, logAmount = 1 }) {
  // Production credit needs a positive amount of the output actually produced: a cut that made
  // nothing (or only a non-log item) still reports its attempt, but credits no produce.
  if (player && Number(logAmount) > 0) count(player, "produce", itemName(logId), logAmount);
}

/** A combination craft makes one rune of each essence it `bound`; a bind that failed made none. */
function crafted({ player, runeId, rolls, amountPerEssence, combination, bound }) {
  if (player) count(player, "produce", itemName(runeId), combination ? Number(bound) || 0 : (Number(rolls) || 1) * (Number(amountPerEssence) || 1));
}

function hunted({ player, npcId, catches = 1 }) {
  if (player) count(player, "hunt", npcName(npcId), catches);
}

/** The cache names the bakery stall both ways (Ardougne's, Fortis' and Cam Torum's are "Baker's stall"). */
const stallKey = (name) => key(name).replace("baker's stall", "bakery stall");

/** A picked pocket counts once for each task that names its kind of target or the NPC itself. */
function pickedPocket(player, target, npcId) {
  const type = Common.leagueOf(player);
  if (type === null) return;
  const byName = indexOf(type).pickpocket;
  countTasks(player, type, [...new Set([target, npcName(npcId)].flatMap((name) => byName.get(key(name)) ?? []))]);
}

function stole({ player, method, target, npcId, stall, itemId, objectId }) {
  if (!player) return;
  if (method === "pickpocket") pickedPocket(player, target, npcId);
  if (method !== "stall") return;
  const type = Common.leagueOf(player);
  if (type === null) return;
  const stolen = key(itemName(itemId));
  // `objectIds`: that stall only, where another of the same name stands in the same area (Civitas' and
  // Port Roberts' Spice stalls are both in Varlamore).
  const tasks = indexOf(type).steal.filter((task) => task.trigger.stalls.some((each) => stallKey(each) === stallKey(stall))
    && (!task.trigger.objectIds || task.trigger.objectIds.includes(Number(objectId)))
    && (!task.trigger.items || task.trigger.items.some((each) => key(each) === stolen)));
  countTasks(player, type, tasks);
}

function casket({ player, tier }) {
  if (player) count(player, "clue", tier);
}

function ate({ player, itemId, restores }) {
  if (!player) return;
  const name = itemName(itemId);
  count(player, "eat", name);
  count(player, "drink", name);
  const type = Common.leagueOf(player);
  if (type === null) return;
  for (const task of indexOf(type).eatHeal) {
    if (Number(restores) >= Number(task.trigger.heal)) Complete.complete(player, task.id, type);
  }
}

function drank({ player, itemId, name }) {
  if (player) count(player, "drink", name ?? itemName(itemId));
}

function burnt({ player, itemId, amount = 1 }) {
  if (player) count(player, "burn", itemName(itemId), amount);
}

function burntFood({ player }) {
  const type = player ? Common.leagueOf(player) : null;
  if (type !== null) countTasks(player, type, indexOf(type).burnFood);
}

function buried({ player, itemId }) {
  if (!player) return;
  count(player, "bury", itemName(itemId));
  const type = Common.leagueOf(player);
  if (type !== null) countTasks(player, type, indexOf(type).buryAny);
}

/** Spell object -> its name, from the server's spell registries' keys (ICE_BURST: "ice burst"). */
let spellNames = null;
const SPELL_ALIASES = { LOW_ALCHEMY: "low level alchemy", HIGH_ALCHEMY: "high level alchemy" };

function spellName(spell) {
  if (!spellNames) {
    spellNames = new Map();
    for (const registry of [Common.core.CombatSpells, Common.core.EffectSpells]) {
      for (const key of Object.getOwnPropertyNames(registry ?? {})) {
        const value = registry[key];
        if (value && typeof value === "object" && typeof value.spellId === "function") {
          spellNames.set(value, SPELL_ALIASES[key] ?? key.toLowerCase().replace(/_/g, " "));
        }
      }
    }
  }
  return spellNames.get(spell) ?? null;
}

function cast({ player, spell }) {
  const name = player ? spellName(spell) : null;
  if (name) count(player, "cast", name);
}

/** A crop picked: its `pick` tasks, and each `pick-each` task that wants it, counted per plant. */
function picked({ player, plant }) {
  if (!player) return;
  count(player, "pick", plant);
  const type = Common.leagueOf(player);
  if (type === null) return;
  const done = new Set(Common.completedIds(player));
  for (const task of indexOf(type).pickEach) {
    const wanted = Object.entries(task.trigger.plants).find(([name]) => key(name) === key(plant));
    if (!wanted || done.has(task.id)) continue;
    const progress = { ...progressOf(player) };
    const counts = { ...(progress[task.id] && typeof progress[task.id] === "object" ? progress[task.id] : {}) };
    counts[wanted[0]] = Math.min(Number(wanted[1]), (Number(counts[wanted[0]]) || 0) + 1);
    const complete = Object.entries(task.trigger.plants).every(([name, need]) => (Number(counts[name]) || 0) >= Number(need));
    progress[task.id] = counts;
    player.setAttribute(PROGRESS_ATTRIBUTE, progress);
    if (complete) completeAndClear(player, type, [task], PROGRESS_ATTRIBUTE);
  }
}

/** Each open `collection-log` task whose category has its count of slots filled completes. */
function checkCollectionLog(player, type) {
  const tasks = indexOf(type).collectionLog;
  if (!tasks.length) return;
  const done = new Set(Common.completedIds(player));
  const slots = new Map();
  for (const task of tasks) {
    if (done.has(task.id)) continue;
    const category = task.trigger.category ?? null;
    if (!slots.has(category)) {
      const query = { player, category, count: null };
      Common.api.emitCustomEvent("collection-log:slots", query);
      slots.set(category, Number(query.count) || 0);
    }
    if (slots.get(category) >= Number(task.trigger.count)) Complete.complete(player, task.id, type);
  }
}

function logged({ player }) {
  const type = player ? Common.leagueOf(player) : null;
  if (type !== null) checkCollectionLog(player, type);
}

function checkedHealth({ player, type, crop }) {
  if (!player) return;
  count(player, "checkHealth", `type:${type}`);
  count(player, "checkHealth", `crop:${crop}`);
}

/**
 * `obtain { items, count?, source? }`: the named items obtained, counted by amount. A source is
 * told apart so a deed is not credited from the wrong one: "logged" (any `collection-log:obtain`:
 * NPC drops, minigame and content rewards, shops), "drop" (an actually awarded `npc-drops:roll`:
 * Zalcano, the Revenants), "mining" (`mining:gem`: a rock's gem pre-roll), "geode"
 * (`treasure-trails:clue-item`: a clue geode), "fishing" (`fishing:junk`: a casket, an old boot), "drift-net" (`drift-net:caught`: a collected catch),
 * "impling" / "crystal-impling" (`hunter:impling-loot`), "random-event" (`random-events:reward`),
 * "nuggets" (`motherlode:nuggets`), "nest" (`woodcutting:nest-search`), "rogues-chest"
 * (`rogues-chest:loot`) and "cache-open" (`phantom-muspah:frozen-cache`). A task naming no source
 * takes any of them (its item is unique to its source, e.g. the Big Harpoonfish).
 */
function obtained(source, { player, itemId, amount }) {
  if (!player) return;
  const id = Number(itemId);
  if (!Number.isInteger(id)) return;
  countSourced(player, "obtain", itemName(id), Number(amount ?? 1) || 1, source);
  checkObtainAll(player, id);
}

/** As `count`, but for a trigger that names a source, only the tasks wanting that source (or none). */
function countSourced(player, kind, name, amount, source, npc = null) {
  const type = Common.leagueOf(player);
  if (type === null || !(amount > 0)) return;
  const tasks = (indexOf(type)[kind].get(key(name)) ?? []).filter((task) => (!task.trigger.source || task.trigger.source === source)
    && (!task.trigger.from || task.trigger.from.some((each) => key(each) === key(npc))));
  countTasks(player, type, tasks, amount);
}

/** An awarded loot roll (`npc-drops:roll`, source "drop") or the Rogue's Castle chest's loot
 * (`rogues-chest:loot`, source "rogues-chest") for every drop: each one the roll really granted
 * counts, never a potential one. */
function rolled(source, { player, drops, npcId }) {
  if (!player || !Array.isArray(drops)) return;
  for (const drop of drops) {
    const itemId = Number(drop?.itemId ?? drop?.id);
    if (!Number.isInteger(itemId)) continue;
    countSourced(player, "obtain", itemName(itemId), Number(drop.amount ?? 1) || 1, source, npcName(npcId));
    checkObtainAll(player, itemId);
  }
}

/** A bird's nest searched (`woodcutting:nest-search`): the seed taken out, credited to the "nest"
 * source and, for the High level seed task, the `nest-seed` kind. */
function nestSearch(event) {
  obtained("nest", { player: event.player, itemId: event.itemId, amount: 1 });
  onEvent("nest-seed")(event);
}

/** An impling's loot (`hunter:impling-loot`): each reward, with the Crystal impling its own source. */
function implingLoot({ player, impling, rewards }) {
  if (!player || !Array.isArray(rewards)) return;
  const source = String(impling ?? "").toUpperCase() === "CRYSTAL" ? "crystal-impling" : "impling";
  for (const [itemId, amount] of rewards) obtained(source, { player, itemId, amount });
}

/** `motherlode-nuggets { count }`: golden nuggets taken from the sack, `motherlode:nuggets` { amount }. */
function nuggets({ player, amount }) {
  if (!player) return;
  const type = Common.leagueOf(player);
  if (type === null) return;
  countTasks(player, type, indexOf(type).events.get("motherlode-nuggets") ?? [], Number(amount ?? 1) || 1);
}

/** `haircut { count }`: a makeover of the hair type, `makeover:applied` { player, type }. */
function haircut({ player, type }) {
  if (!player || Number(type) !== 0) return; // TYPE_HAIR
  const league = Common.leagueOf(player);
  if (league === null) return;
  countTasks(player, league, indexOf(league).events.get("haircut") ?? []);
}

/** `agility-tickets { count }`: Brimhaven Agility Arena tags, `minigame:points`
 * { player, minigame: "brimhaven-agility-arena", points } (a doubled tag counts twice). */
function agilityTickets({ player, minigame, points }) {
  if (!player || minigame !== "brimhaven-agility-arena") return;
  const type = Common.leagueOf(player);
  if (type === null) return;
  countTasks(player, type, indexOf(type).events.get("agility-tickets") ?? [], Number(points ?? 1) || 1);
}

/** `agility-ticket-streak { tickets, count }`: a clean run of Brimhaven tags reaches the count,
 * `brimhaven-agility-arena:streak` { player, tickets } (reset by a missed pillar: the cycle ended with no
 * tag, or the player left the arena). */
function agilityTicketStreak({ player, tickets }) {
  if (!player) return;
  const type = Common.leagueOf(player);
  if (type === null) return;
  const streak = Number(tickets) || 0;
  const tasks = (indexOf(type).events.get("agility-ticket-streak") ?? []).filter((task) => streak >= Number(task.trigger.tickets));
  countTasks(player, type, tasks);
}

/** `coin-pouch { coins, count }`: a coin pouch opened for at least that many coins at once,
 * `coin-pouch:opened` { player, coins, all, pouches } (Open-all's whole stack, or a single Open). */
function coinPouch({ player, coins, pouches }) {
  if (!player) return;
  const type = Common.leagueOf(player);
  if (type === null) return;
  const amount = Number(coins) || 0;
  const opened = Number(pouches) || 0;
  // A task with `coins` needs that many paid at once; one with `pouches` ("Open 28 ... at once"), that
  // many opened. Either missing is no floor. Only a completed open emits the event, so a refusal is no deed.
  const tasks = (indexOf(type).events.get("coin-pouch") ?? []).filter((task) => (!(Number(task.trigger.coins) > 0) || amount >= Number(task.trigger.coins))
    && (!(Number(task.trigger.pouches) > 0) || opened >= Number(task.trigger.pouches)));
  countTasks(player, type, tasks);
}

/** `archery-target { points, count }`: a finished Target round scoring at least that many points,
 * `archery-competition:score` { player, score, tickets }. */
function archeryTarget({ player, score }) {
  if (!player) return;
  const type = Common.leagueOf(player);
  if (type === null) return;
  const points = Number(score) || 0;
  const tasks = (indexOf(type).events.get("archery-target") ?? []).filter((task) => points >= Number(task.trigger.points));
  countTasks(player, type, tasks);
}

/** `miscellania { approval, count }`: a Miscellania collection made at least that approval,
 * `miscellania:collected` { player, approval } (a percentage, 0-100). */
function miscellaniaCollect({ player, approval }) {
  if (!player) return;
  const type = Common.leagueOf(player);
  if (type === null) return;
  const rating = Number(approval) || 0;
  const tasks = (indexOf(type).events.get("miscellania") ?? []).filter((task) => rating >= Number(task.trigger.approval));
  countTasks(player, type, tasks);
}

/** `colosseum-glory { glory, count }`: a run's Glory at least that much, `colosseum:glory`
 * { player, glory } (each wave's running total; the best is kept by the minigame). */
function colosseumGlory({ player, glory }) {
  if (!player) return;
  const type = Common.leagueOf(player);
  if (type === null) return;
  const earned = Number(glory) || 0;
  const tasks = (indexOf(type).events.get("colosseum-glory") ?? []).filter((task) => earned >= Number(task.trigger.glory));
  countTasks(player, type, tasks);
}

/** The items obtained over time toward the open `obtain-all` tasks (task id -> { unit index: 1 }). */
function obtainedStoreOf(player) {
  const value = player.getAttribute(OBTAINED_ATTRIBUTE);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** Each open `obtain-all { items }` task, when one more of its items is obtained ("Obtain every
 * Revenant weapon"): every one of the items gathered, kept across a logout in `league:task-obtained`. */
function checkObtainAll(player, itemId) {
  const type = Common.leagueOf(player);
  if (type === null || !Number.isInteger(itemId)) return;
  const tasks = indexOf(type).obtainAll;
  if (!tasks.length) return;
  const name = key(itemName(itemId));
  if (!name) return;
  const done = new Set(Common.completedIds(player));
  let store = null;
  const completed = [];
  for (const task of tasks) {
    if (done.has(task.id) || !inArea(player, type, task)) continue;
    const items = task.trigger.items ?? [];
    if (!items.some((unit) => key(unit) === name)) continue;
    store ??= { ...obtainedStoreOf(player) };
    const seen = { ...(store[task.id] && typeof store[task.id] === "object" ? store[task.id] : {}) };
    items.forEach((unit, index) => { if (key(unit) === name) seen[index] = 1; });
    store[task.id] = seen;
    if (items.every((_unit, index) => seen[index] === 1)) completed.push(task);
  }
  if (store) player.setAttribute(OBTAINED_ATTRIBUTE, store);
  completeAndClear(player, type, completed, OBTAINED_ATTRIBUTE);
}

/** Kinds counted once per event, a filter on the event's payload (temple-trek's difficulty, pest-control's boat). */
const EVENT_KINDS = new Map([
  ["slayer-tasks", () => true],
  ["superior-kills", () => true],
  ["temple-trek", (trigger, event) => trigger.difficulty === event.difficulty],
  ["pest-control", (trigger, event) => trigger.boats.includes(event.boat)],
  ["pet", (trigger, event) => (trigger.skilling === true ? !!event.skill : !event.skill)],
  ["tempoross", () => true],
  ["open-chest", (trigger, event) => trigger.chests.some((chest) => key(chest) === key(event.chest))],
  ["plant", (trigger, event) => (!trigger.crops || trigger.crops.includes(event.crop)) && (!trigger.patches || trigger.patches.includes(event.patch?.type))],
  ["harvest", (trigger, event) => trigger.crops.includes(event.crop)],
  // A successful sword: a ruined one (quality 0) counts for neither.
  ["plunder-chest", (trigger, event) => Number(event.room) === trigger.room],
  ["sepulchre-floor", (trigger, event) => Number(event.floor) === trigger.floor],
  ["rumours", () => true],
  ["random-event", (trigger, event) => trigger.events.includes(event.event)],
  ["totem", (trigger, event) => trigger.woods.includes(String(event.wood).toLowerCase())],
  ["dummy", () => true],
  // A positive amount of the matching output: an empty cut credits nothing, and a woodcutting
  // cut whose output is not logs does not credit a chop-logs task that names no items.
  ["gather-with", (trigger, event) => trigger.skill === event.gatherSkill
    && Number(event.amount ?? event.logAmount ?? 1) > 0
    && trigger.tools.some((tool) => key(tool) === key(itemName(event.toolId)))
    && (trigger.items ? trigger.items.some((each) => key(each) === key(itemName(event.itemId)))
      : event.gatherSkill !== "woodcutting" || /logs$/i.test(itemName(event.itemId) ?? ""))],
  ["bird-nest", () => true],
  ["alch", (trigger, event) => Number(event.coins) >= Number(trigger.coins)],
  ["prayer-restore", (trigger, event) => Number(event.restored) >= Number(trigger.amount)],
  ["buy", (trigger, event) => trigger.shops.includes(event.shopName) && trigger.items.some((each) => key(each) === key(itemName(event.itemId)))],
  ["pickpocket-loot", (trigger, event) => trigger.npcs.some((npc) => key(npc) === key(event.target))
    && (event.loot ?? []).some((entry) => trigger.items.some((each) => key(each) === key(itemName(Number(entry?.id ?? entry?.itemId)))))],
  ["take", (trigger, event) => trigger.source === event.source && trigger.items.some((each) => key(each) === key(itemName(event.itemId)))],
  ["emote", (trigger, event) => trigger.slots.includes(Number(event.slot))],
  // Any logs chopped ("Chop any kind of logs"): a woodcutting success that gave logs, by the item's name.
  ["chop-logs", (_trigger, event) => Number(event.logAmount ?? 1) > 0 && /\blogs$/i.test(itemName(event.logId) ?? "")],
  // Something cooked on a fire or range (Cooking's `skills:produced` of kind "cook"), whatever it is.
  ["cook", (_trigger, event) => event.skill === Common.core.Skill.COOKING && (event.kind === "cook" || event.kind === "hotfoot")],
  ["tob", (trigger, event) => trigger.modes.includes(event.mode)],
  // Counted from runecrafting:success's essence (see attach), not a custom event of its own.
  ["rc-essence", () => false],
  // Counted by hitLanded from the hit-resolved hook, not a custom event; listed so indexOf files it.
  ["hit", () => false],
  ["teleport", (trigger, event) => trigger.spells.includes(String(event.name ?? "").toLowerCase())],
  ["bank", () => true],
  ["shortcut", (trigger, event) => trigger.shortcuts.includes(event.shortcut)],
  ["npc-op", (trigger, event) => trigger.option === String(event.option ?? "").toLowerCase() && trigger.npcs.some((npc) => key(npc) === key(npcName(event.npcId)))],
  // An object's option something answered. The task names the object by cache id and/or name; an
  // `option` it gives must be the one clicked ("open", "fill"); a task naming neither is every one. A
  // task with an `event` is credited only by that content's success event (a chest that really gave its
  // loot, an oven that really fired), never by the click pipeline's `object:operated`.
  ["object-op", (trigger, event) => (trigger.event ?? "object:operated") === (event.source ?? "object:operated")
    && (trigger.option === undefined || trigger.option === String(event.option ?? "").toLowerCase())
    && (!trigger.objectIds || trigger.objectIds.includes(Number(event.objectId)))
    && (!trigger.objects || trigger.objects.some((object) => key(object) === key(objectName(event.objectId))))],
  // An item's own inventory action something answered (Open on a mystery box), by the item's cache
  // id and/or name and the option clicked, one lower-cased ("open", "open-all"); an `amount` the one
  // action must have covered at once ("28 Coin Pouches at once").
  ["item-op", (trigger, event) => (trigger.option === undefined || trigger.option === String(event.option ?? "").toLowerCase())
    && (!trigger.itemIds || trigger.itemIds.includes(Number(event.itemId)))
    && (!trigger.items || trigger.items.some((item) => key(item) === key(itemName(event.itemId))))
    && (!(trigger.amount > 0) || Number(event.amount ?? 1) >= Number(trigger.amount))],
  ["foundry", (trigger, event) => Number(event.quality) > 0 && (!(trigger.quality > 0) || Number(event.quality) >= trigger.quality)],
  // A clean run of Brimhaven Agility Arena tags ("Receive 30 ... without missing any pillars").
  ["agility-ticket-streak", () => true],
  // A haircut ("Go and get a haircut"): the makeover applied to the hair (never a beard).
  ["haircut", () => true],
  // Brimhaven Agility Arena tags ("Receive an Agility Arena Ticket"); summed (see `agilityTickets`).
  ["agility-tickets", () => true],
  // A coin pouch opened for that many coins at once ("Open a stack ... at least 800 Coins").
  ["coin-pouch", () => true],
  // A finished Target round at or above the score ("Achieve 250/750/1000 points").
  ["archery-target", () => true],
  // A Miscellania collection at or above the approval percentage ("with an approval rating of 100%").
  ["miscellania", () => true],
  // A Fortis Colosseum run's Glory at or above the amount ("Obtain 40,000/58,000 Glory").
  ["colosseum-glory", () => true],
  // Golden nuggets from the Motherlode Mine sack (the count is the sum; see `nuggets`).
  ["motherlode-nuggets", () => true],
  // A bird's nest searched, for one of the seeds the task names ("a Magic seed ... from a birds nest").
  ["nest-seed", (trigger, event) => trigger.items.some((each) => key(each) === key(itemName(event.itemId)))],
]);

function onEvent(kind) {
  return (event) => {
    const player = event?.player;
    const type = player ? Common.leagueOf(player) : null;
    if (type === null) return;
    const accepts = EVENT_KINDS.get(kind);
    // A tree or station can lie across a place boundary from the adjacent player.
    const location = kind === "chop-logs" ? event.location : event.stationLocation;
    // Hotfoot's cooking (`skills:produced` kind "hotfoot") counts each fish it cooked.
    const amount = event.kind === "hotfoot" ? Math.max(1, Number(event.amount) || 1) : 1;
    countTasks(player, type, (indexOf(type).events.get(kind) ?? []).filter((task) => accepts(task.trigger, event)), amount, location);
  };
}

/**
 * `enter { place }`: the player inside the place (a guild, a dungeon, an island). Each of its boxes is
 * a zone (`onZoneEnter`), so a step, a teleport or a login inside it counts.
 */
function entered(player, place) {
  const type = player ? Common.leagueOf(player) : null;
  if (type === null) return;
  const done = new Set(Common.completedIds(player));
  for (const task of indexOf(type).enter.get(place) ?? []) if (!done.has(task.id)) Complete.complete(player, task.id, type);
}

/**
 * `deed { event, items?, where?, count }`: a content plugin's own event of the deed (`ectofuntus:worshipped`,
 * `runecrafting:pouch-filled`), its `itemId` one of the items if they are named, its other fields the
 * `where` values (`magic:spellbook-changed`'s spellbook "lunar").
 */
function didDeed(name, event) {
  const player = event?.player;
  const type = player ? Common.leagueOf(player) : null;
  if (type === null) return;
  const tasks = (indexOf(type).deeds.get(name) ?? []).filter((task) => (!task.trigger.items || task.trigger.items.some((each) => key(each) === key(itemName(event.itemId))))
    // `atLeast`: the event's fields at least those values ("26 herbs at the same time").
    && Object.entries(task.trigger.atLeast ?? {}).every(([field, value]) => Number(event[field]) >= Number(value))
    && Object.entries(task.trigger.atMost ?? {}).every(([field, value]) => Number(event[field]) <= Number(value))
    && Object.entries(task.trigger.where ?? {}).every(([field, value]) => (Array.isArray(value) ? value : [value]).some((each) => String(event[field]).toLowerCase() === String(each).toLowerCase()))
    // `level`: the skill's real (unboosted) level, for a line that plays whatever the level is.
    && (!task.trigger.level || player.getSkillManager().getMaxLevel(Common.core.Skill[task.trigger.level.skill]) >= task.trigger.level.level)
    // `notWhere`: none of those values ("Smith a Runite Item": rune dart tips and the like don't count).
    && Object.entries(task.trigger.notWhere ?? {}).every(([field, value]) => !(Array.isArray(value) ? value : [value]).some((each) => String(event[field]).toLowerCase() === String(each).toLowerCase())));
  // A spoken line is queued with the whole run of dialogue: its deed lands when the player continues
  // past it, as live awards it (rsprox 1858 t7707, 1723 t10863).
  if (name === "npc-dialogue:line") {
    if (!tasks.length) return;
    const prior = event.after;
    event.after = (...args) => { prior?.(...args); countTasks(player, type, tasks); };
    return;
  }
  // `sum`: the event's field adds that much ("Steal 25 Valuables": a shiny object is 14), else one per event.
  const summed = tasks.filter((task) => task.trigger.sum);
  countTasks(player, type, tasks.filter((task) => !task.trigger.sum));
  for (const task of summed) countTasks(player, type, [task], Math.max(0, Number(event[task.trigger.sum]) || 0));
}

/**
 * `hit { min, spells?, weapons?, npcs? }`: one hit a player lands on an NPC of at least `min` damage (its total,
 * as the hitsplats show it), with one of the spells (by the `cast` kind's names) or wielding one of the
 * weapons (cache ids) it was made with if named: "In a single hit deal at least 66 damage ... using elemental spells",
 * "Hit 150 damage or more with the Keris Partisan". `npcs` (names) limits the target; `min` 0 takes a splash.
 */
function hitLanded({ attacker, target, hit }) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return;
  const player = attacker.getAsPlayer?.() ?? attacker;
  const type = Common.leagueOf(player);
  if (type === null) return;
  const tasks = indexOf(type).events.get("hit");
  if (!tasks?.length) return;
  // As the hitsplat shows it: the roll, but no more than the target had left (Mobile.decrementHealth
  // caps it later; overkill on a 5-hitpoint goblin is no 66). This hit is already queued when the
  // hook runs (CombatFactory.applyResolvedHitDamage), so only the rest of the queue lands before it.
  const rolled = Number(hit?.getTotalDamage?.()) || 0;
  const queued = Number(target.getCombat?.()?.getHitQueue?.()?.getQueuedDamage?.()) || 0;
  const ahead = Math.max(0, queued - rolled);
  const damage = Math.min(rolled, Math.max(0, (Number(target.getHitpoints?.()) || 0) - ahead));
  const spell = spellName(hit?.getSpell?.());
  const weapon = attackWeaponId(hit, player);
  countTasks(player, type, tasks.filter((task) => damage >= Number(task.trigger.min)
    && (!task.trigger.spells || task.trigger.spells.includes(spell))
    && (!task.trigger.weapons || task.trigger.weapons.includes(weapon))
    && (!task.trigger.npcs || task.trigger.npcs.some((each) => key(each) === key(npcName(target.getId()))))));
}

/** `resetOn`: the task's progress starts again on that event (a burn, a failed pick). */
function resetOn(name, event) {
  const player = event?.player;
  const type = player ? Common.leagueOf(player) : null;
  if (type === null) return;
  const progress = progressOf(player);
  const reset = Common.catalog(type).tasks.filter((task) => task.trigger?.resetOn?.event === name && progress[task.id] !== undefined
    && (!task.trigger.resetOn.items || task.trigger.resetOn.items.some((each) => key(each) === key(itemName(event.itemId))))
    && (!task.trigger.resetOn.npcs || task.trigger.resetOn.npcs.some((each) => key(each) === key(event.target))));
  if (!reset.length) return;
  const kept = { ...progress };
  for (const task of reset) delete kept[task.id];
  player.setAttribute(PROGRESS_ATTRIBUTE, kept);
}

function watchResets(api) {
  const named = new Set();
  for (const type of Common.types()) for (const task of Common.catalog(type).tasks) if (task.trigger?.resetOn?.event) named.add(task.trigger.resetOn.event);
  for (const name of named) api.onCustomEvent(name, (event) => resetOn(name, event));
}

/** The events some league's deed task names, each listened to. */
function watchDeeds(api) {
  const named = new Set();
  for (const type of Common.types()) for (const task of Common.catalog(type).tasks) if (task.trigger?.kind === "deed") named.add(task.trigger.event);
  for (const name of named) api.onCustomEvent(name, (event) => didDeed(name, event));
}

/** The places some league's enter task names: each box of each a zone. */
function watchPlaces(api) {
  const named = new Set();
  for (const type of Common.types()) for (const task of Common.catalog(type).tasks) if (task.trigger?.kind === "enter") named.add(task.trigger.place);
  for (const place of named) {
    for (const [minX, minY, maxX, maxY] of Common.places[place]?.rects ?? []) api.onZoneEnter({ minX, maxX, minY, maxY }, ({ player }) => entered(player, place));
  }
}

/** `rifts { count }`: Guardians of the Rift's own count of rifts closed (`rifts`) reaches the count. */
function riftClosed({ player, rifts }) {
  const type = player ? Common.leagueOf(player) : null;
  if (type === null) return;
  for (const task of indexOf(type).rifts) if (Number(rifts) >= Number(task.trigger.count)) Complete.complete(player, task.id, type);
}

function prayed({ player, prayerId }) {
  if (!player) return;
  const name = Common.core.PrayerData?.prayerData?.get?.(prayerId)?.name;
  if (name) count(player, "prayer", name);
  // A slot the player's prayer scroll upgraded is that prayer too (Deadeye in Eagle Eye's, Mystic Vigour
  // in Mystic Might's; PrayerHandler's own reading of the scrolls).
  const handler = Common.core.PrayerHandler;
  if (prayerId === handler?.EAGLE_EYE && handler.deadeyeActive?.(player)) count(player, "prayer", "Deadeye");
  if (prayerId === handler?.MYSTIC_MIGHT && handler.mysticVigourActive?.(player)) count(player, "prayer", "Mystic Vigour");
  // `prayer { all }`: this one switched on with the others of its task already on.
  const type0 = Common.leagueOf(player);
  const prayerIds = Common.core.PrayerData?.prayerData;
  if (name && type0 !== null && prayerIds) {
    for (const task of indexOf(type0).prayerAll.get(key(name)) ?? []) {
      const active = (each) => [...prayerIds].some(([id, data]) => key(data.name) === key(each) && handler?.isActivated?.(player, id));
      if (task.trigger.all.every(active)) Complete.complete(player, task.id, type0);
    }
  }
  // `prayer { any: true }`: whichever prayer it is ("Activate a prayer near an altar").
  const type = Common.leagueOf(player);
  if (type !== null) countTasks(player, type, indexOf(type).prayerAny);
}

function lapped({ player, course, count: laps }) {
  if (player) count(player, "laps", course, Number(laps ?? 1) || 1);
}

function login({ player, league }) {
  if (!Common.catalog(league)) return;
  checkWorn(player);
  checkCollectionLog(player, league);
}

/** An area unlocked: what is worn and logged is checked again for the tasks its lock refused (Complete). */
function areaUnlocked({ player, league }) {
  if (!player || !Common.catalog(league)) return;
  checkWorn(player);
  checkCollectionLog(player, league);
}

module.exports = function attach(api) {
  api.persistAttribute(PROGRESS_ATTRIBUTE, {});
  api.persistAttribute(WORN_ATTRIBUTE, {});
  api.persistAttribute(OBTAINED_ATTRIBUTE, {});
  api.onCustomEvent("equipment:changed", equipmentChanged);
  // Worn in an area: also as the player crosses into a map square there (league areas are squares).
  api.onPlayerMapSquareChange?.(({ player }) => player && checkWorn(player));
  api.onCustomEvent("skills:produced", produced);
  // Made outside the skills' loops, so no production relic adds to them.
  api.onCustomEvent("items:made", produced);
  api.onCustomEvent("crystal-singing:sung", produced);
  api.onCustomEvent("sawmill:planks-made", produced);
  api.onCustomEvent("magic:plank-make", ({ player, plankId }) => produced({ player, itemId: plankId, amount: 1 }));
  api.onCustomEvent("fishing:success", gathered);
  api.onCustomEvent("woodcutting:success", chopped);
  api.onCustomEvent("mining:success", gathered);
  api.onCustomEvent("runecrafting:success", crafted);
  api.onCustomEvent("hunter:success", hunted);
  api.onCustomEvent("thieving:success", stole);
  api.onCustomEvent("treasure-trails:casket-opened", casket);
  api.onCustomEvent("agility:lap", lapped);
  api.onCustomEvent("food:eaten", ate);
  api.onCustomEvent("prayer:activated", prayed);
  api.onCustomEvent("slayer:task-completed", onEvent("slayer-tasks"));
  api.onCustomEvent("slayer:superior-killed", onEvent("superior-kills"));
  api.onCustomEvent("temple-trekking:completed", onEvent("temple-trek"));
  api.onCustomEvent("pest-control:won", onEvent("pest-control"));
  api.onCustomEvent("pets:obtained", onEvent("pet"));
  api.onCustomEvent("tempoross:subdued", onEvent("tempoross"));
  api.onCustomEvent("chests:opened", onEvent("open-chest"));
  api.onCustomEvent("farming:planted", onEvent("plant"));
  api.onCustomEvent("farming:harvest", onEvent("harvest"));
  api.onCustomEvent("giants-foundry:sword-handed-in", onEvent("foundry"));
  api.onCustomEvent("pyramid-plunder:chest-searched", onEvent("plunder-chest"));
  api.onCustomEvent("hallowed-sepulchre:floor-completed", onEvent("sepulchre-floor"));
  api.onCustomEvent("hunter:rumour-completed", onEvent("rumours"));
  api.onCustomEvent("random-events:completed", onEvent("random-event"));
  api.onCustomEvent("vale-totems:decorated", onEvent("totem"));
  api.onCustomEvent("dummies:hit", onEvent("dummy"));
  api.onCustomEvent("spell:teleport-arrival", onEvent("teleport"));
  api.onCustomEvent("guardians-of-the-rift:rift-closed", riftClosed);
  api.onCustomEvent("tob:completed", onEvent("tob"));
  api.onCustomEvent("player:emote", onEvent("emote"));
  api.onCombatHitResolved?.(hitLanded);
  api.onCustomEvent("woodcutting:success", onEvent("chop-logs"));
  api.onCustomEvent("skills:produced", onEvent("cook"));
  // Food a fragment cooked as it was caught (Shattered Relics' Chef's Catch).
  api.onCustomEvent("league:food-cooked", produced);
  api.onCustomEvent("league:food-cooked", onEvent("cook"));
  api.onCustomEvent("ground-items:taken", onEvent("take"));
  // The loot as given, not as rolled: "thieving:loot" listeners may still replace it (the 40-pick house key).
  api.onCustomEvent("thieving:looted", onEvent("pickpocket-loot"));
  api.onCustomEvent("woodcutting:nest-drop", onEvent("bird-nest"));
  // A clue nest counts too (rsprox 237/01098: the empty nest on the ground completed "Obtain a Bird Nest").
  api.onCustomEvent("woodcutting:clue-nest", onEvent("bird-nest"));
  api.onCustomEvent("shop:purchase", onEvent("buy"));
  api.onCustomEvent("magic:alchemy-completed", onEvent("alch"));
  api.onCustomEvent("altars:prayed", onEvent("prayer-restore"));
  api.onCustomEvent("bank:opened", onEvent("bank"));
  api.onCustomEvent("npc:operated", onEvent("npc-op"));
  api.onCustomEvent("object:operated", onEvent("object-op"));
  api.onCustomEvent("item:operated", onEvent("item-op"));
  // A loc's own success events: a chest that gave its loot, an oven that fired (see the `object-op` accepts).
  // They carry their own `source` so a task waiting on the click pipeline is not credited by them, and vice versa.
  api.onCustomEvent("chest:opened", (event) => onEvent("object-op")({ ...event, source: "chest:opened", option: "open" }));
  api.onCustomEvent("pottery:fired", (event) => onEvent("object-op")({ ...event, source: "pottery:fired", option: "fire" }));
  api.onCustomEvent("agility:obstacle", onEvent("shortcut"));
  // Gathered with a tool: the logs or ore and the axe or pickaxe the success events carry.
  const gatheredWith = onEvent("gather-with");
  api.onCustomEvent("woodcutting:success", (event) => gatheredWith({ ...event, gatherSkill: "woodcutting", toolId: event.axeId, itemId: event.itemId ?? event.logId }));
  api.onCustomEvent("mining:success", (event) => gatheredWith({ ...event, gatherSkill: "mining", toolId: event.pickaxeId }));
  api.onCustomEvent("farming:check-health", checkedHealth);
  api.onCustomEvent("collection-log:slot-filled", logged);

  api.onCustomEvent("world:picked", picked);
  api.onCustomEvent("magic:cast-committed", cast);
  // A Lunar spell by its name ("spellbook swap"), as the `cast` kind names it.
  api.onCustomEvent("magic:lunar-cast", ({ player, name }) => player && name && count(player, "cast", name));
  // Essence crafted into runes, whatever the rune (`rc-essence`): the essence the craft used.
  // A combination craft counts the essence it bound, not what a failed bind lost. `exceptRunes`: runes a task doesn't take.
  api.onCustomEvent("runecrafting:success", ({ player, runeId, rolls, combination, bound }) => {
    const type = player ? Common.leagueOf(player) : null;
    if (type === null) return;
    const tasks = indexOf(type).events.get("rc-essence")?.filter((task) => !task.trigger.exceptRunes?.some((rune) => key(rune) === key(itemName(runeId))));
    countTasks(player, type, tasks, Math.max(0, Number(combination ? bound : rolls) || 0));
  });
  api.onCustomEvent("magic:item-spell-cast", cast);
  api.onCustomEvent("firemaking:success", burnt);
  api.onCustomEvent("league:log-burnt", (event) => event.tasks === true && burnt(event));
  api.onCustomEvent("cooking:burnt", burntFood);
  api.onCustomEvent("prayer:buried", buried);
  api.onCustomEvent("potions:drunk", drank);
  api.onCustomEvent("league:login", login);
  api.onCustomEvent("tasks:login", login);
  api.onCustomEvent("league:area-unlocked", areaUnlocked);
  // Obtain: each source event, told apart so a deed is only ever credited from the right one.
  api.onCustomEvent("collection-log:obtain", (event) => obtained("logged", event));
  api.onCustomEvent("npc-drops:roll", (event) => rolled("drop", event));
  api.onCustomEvent("rogues-chest:loot", (event) => rolled("rogues-chest", event));
  api.onCustomEvent("mining:gem", (event) => obtained("mining", { player: event.player, itemId: event.itemId, amount: 1 }));
  // A gem rock's own find is a plain mining:success, so its gem counts here too ("Obtain a Gem While Mining").
  api.onCustomEvent("mining:success", (event) => obtained("mining", { player: event.player, itemId: event.itemId, amount: 1 }));
  api.onCustomEvent("mining:geode", (event) => obtained("geode", { player: event.player, itemId: event.itemId, amount: 1 }));
  api.onCustomEvent("drift-net:caught", (event) => obtained("drift-net", { player: event.player, itemId: event.itemId, amount: Number(event.amount ?? 1) || 1 }));
  api.onCustomEvent("fishing:junk", (event) => obtained("fishing", { player: event.player, itemId: event.itemId, amount: Number(event.amount ?? 1) || 1 }));
  api.onCustomEvent("hunter:impling-loot", implingLoot);
  api.onCustomEvent("random-events:reward", (event) => {
    const reward = { player: event.player, itemId: event.itemId, amount: Number(event.amount ?? 1) || 1 };
    obtained("random-event", reward);
    if (event.source) obtained(event.source, reward);
  });
  api.onCustomEvent("phantom-muspah:frozen-cache", (event) => obtained("cache-open", { player: event.player, itemId: event.itemId, amount: 1 }));
  api.onCustomEvent("woodcutting:nest-search", nestSearch);
  api.onCustomEvent("motherlode:nuggets", nuggets);
  api.onCustomEvent("makeover:applied", haircut);
  api.onCustomEvent("minigame:points", agilityTickets);
  api.onCustomEvent("brimhaven-agility-arena:streak", agilityTicketStreak);
  api.onCustomEvent("coin-pouch:opened", coinPouch);
  api.onCustomEvent("archery-competition:score", archeryTarget);
  api.onCustomEvent("miscellania:collected", miscellaniaCollect);
  api.onCustomEvent("colosseum:glory", colosseumGlory);
  watchPlaces(api);
  watchDeeds(api);
  watchResets(api);
};

module.exports.PROGRESS_ATTRIBUTE = PROGRESS_ATTRIBUTE;
/** Forget the built trigger index (a test that swaps a catalog trigger). */
module.exports.reindex = () => index.clear();
