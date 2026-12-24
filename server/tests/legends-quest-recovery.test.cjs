// Legends' Quest: what a player who is cut off mid-step finds on coming back (run after `yarn build`). Boxes
// closed with Escape, logouts through a saved player, deaths and teleports, in the steps that take items.
// Through the real packet path and the quest's own units; each player is a new one.
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("./between-a-rock-harness.cjs");
const { STAGE, NPC, ITEM, LOC, ATTR } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const { registeredCommon } = require("../plugins/quests/legendsquest/TalkGuild.LegendsQuest");

const FURNACE = [2426, 4726];
const PIECES = [ITEM.CHUNK_OF_CRYSTAL, ITEM.LUMP_OF_CRYSTAL, ITEM.HUNK_OF_CRYSTAL];
const ROCK = [2781, 9291]; // the sapphire's
const BY_ROCK = [2780, 9291, 0];
const BOOK = [2765, 9297];
const ALL_BUT_SAPPHIRE = 0x7e;
const SHAMAN = [2791, 9328, 0];
const SKILLS = ["HITPOINTS", "AGILITY", "STRENGTH", "THIEVING", "MAGIC", "PRAYER", "SMITHING", "CRAFTING", "HERBLORE", "ATTACK", "DEFENCE"];

let core = null;
let common = null;
let PlayerSave = null;

test.before(async () => {
  core = await H.boot();
  ({ PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave"));
  common = registeredCommon();
  for (const [x, y] of [[2760, 9280], [2760, 9340], [2810, 9340], [2420, 4700], [2420, 4740], [2380, 4700], [2863, 2928], [2798, 2940], [2837, 2915]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
});

function player(t, { stage, at, items = [], attrs = {} }) {
  const f = H.actor(t, { at, items });
  const skills = f.player.getSkillManager();
  for (const name of SKILLS) {
    skills.setMaxLevels(core.Skill[name], 80);
    skills.setCurrentLevel(core.Skill[name], 80, false);
  }
  common.quest().setStage(f.player, stage);
  for (const [key, value] of Object.entries(attrs)) f.player.setAttribute(key, value);
  H.tick(f);
  return f;
}
const ticks = (f, n) => { for (let i = 0; i < n; i++) H.tick(f); };
const count = (f, id) => f.player.getInventory().getAmount(id);
const attr = (f, key) => f.player.getAttribute(key) ?? 0;
const stage = (f) => common.stage(f.player);
const texts = (f) => f.messages.map((m) => m.text);
const at = (f) => H.xy(f.player.getLocation());
const onFloor = (f, id, [x, y]) => core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), id, new core.Location(x, y, 0), null);
async function escape(f) { await f.connection.dispatch([{ type: "interface_close" }]); ticks(f, 3); }
async function use(f, itemId, objectId, [x, y], n = 3) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "item_on_object", objectId, x, y, itemId, slot, widgetId: core.Inventory.INTERFACE_ID }]);
  ticks(f, n);
}
async function click(f, id, [x, y], option, n = 4) {
  const clickType = core.ObjectDefinition.forId(id).getInteractions().findIndex((name) => name === option) + 1;
  assert.ok(clickType > 0, `${option} on ${id}`);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  ticks(f, n);
}
async function take(f, itemId, [x, y], n = 3) {
  await f.connection.dispatch([{ type: "ground_item_action", itemId, x, y, option: "Take", optionIndex: 3 }]);
  ticks(f, n);
}
function grab(f, itemId, [x, y]) {
  const { MagicOnItemPacketListener } = require("../dist/net/packet/impl/MagicOnItemPacketListener");
  f.player.getClickDelay().elapsedTime = () => true;
  new MagicOnItemPacketListener().castGroundItem(f.player, itemId, x, y, 1168);
  ticks(f, 5);
}
/** Logs out through a saved player and in again under the same name. */
function relog(t, f, where) {
  const name = f.player.getUsername();
  core.World.getPlayers().removes(f.player);
  H.PM.emitPlayerLogout({ player: f.player, username: name });
  const save = PlayerSave.fromPlayer(f.player);
  const again = H.actor(t, { at: where ?? [...at(f).slice(0, 2), 0] });
  save.applyToPlayer(again.player);
  again.player.setUsername(name);
  again.player.setAttribute("bot-skip-persistence", true);
  if (where) again.player.setLocation(new core.Location(...where));
  H.PM.emitPlayerLogin({ player: again.player, username: name, isNewAccount: false });
  again.player.setNeedsPlacement(false);
  ticks(again, 1);
  return again;
}
const random = (t, value) => { const before = Math.random; Math.random = () => value; t.after(() => { Math.random = before; }); };

test("the furnace: a box closed after the third piece; the search goes on to the one heart crystal", async (t) => {
  for (const boxes of [1, 2]) {
    const f = player(t, { stage: STAGE.LOWER_CAVES, at: [2426, 4725, 0], items: PIECES });
    for (const piece of PIECES) { await use(f, piece, LOC.FURNACE, FURNACE, 6); if (piece !== PIECES[2]) await H.finishChat(f); }
    for (let i = 0; i < boxes; i++) await H.continueLine(f);
    await escape(f);
    assert.equal(count(f, ITEM.HEART_CRYSTAL), 0);
    const g = boxes === 2 ? relog(t, f, [2426, 4725, 0]) : f;
    await click(g, LOC.FURNACE, FURNACE, "Search", 6);
    await H.finishChat(g);
    assert.equal(count(g, ITEM.HEART_CRYSTAL), 1);
    assert.equal(stage(g), STAGE.HEART_CRYSTAL);
    assert.equal(attr(g, ATTR.CRYSTALS), 0);
    await click(g, LOC.FURNACE, FURNACE, "Search", 6);
    await H.finishChat(g);
    assert.equal(count(g, ITEM.HEART_CRYSTAL), 1, "only once");
  }
});

test("the map: a box closed on the last section; Complete again finishes the notes", async (t) => {
  random(t, 0.9);
  for (const boxes of [0, 1]) {
    const f = player(t, { stage: STAGE.STARTED, at: [2863, 2928, 0], items: [ITEM.RADIMUS_NOTES, ITEM.PAPYRUS, ITEM.CHARCOAL], attrs: { [ATTR.MAP]: 5 } });
    const complete = async () => {
      await H.itemOption(f, ITEM.RADIMUS_NOTES, "Complete");
      for (let i = 0; i < 3 && !H.shown(f); i++) H.tick(f);
    };
    await complete();
    await H.continueLine(f);
    ticks(f, 3);
    assert.equal(attr(f, ATTR.MAP), 7);
    for (let i = 0; i < boxes; i++) { await H.continueLine(f); ticks(f, 3); }
    await escape(f);
    assert.equal(stage(f), STAGE.STARTED);
    await complete();
    assert.match(H.shown(f).text, /Well done/);
    await H.continueLine(f);
    ticks(f, 3);
    assert.equal(stage(f), STAGE.MAPPED);
    assert.equal(count(f, ITEM.RADIMUS_NOTES_COMPLETE), 1);
    assert.equal(count(f, ITEM.RADIMUS_NOTES), 0);
  }
});

test("a placed gem is one gem: searched three times it can be taken once, not with a full pack, not by Telekinetic Grab (Wiki)", async (t) => {
  const search = async (f) => { await click(f, LOC.CARVED_ROCK, ROCK, "Search", 1); for (let i = 0; i < 5 && !H.shown(f); i++) H.tick(f); await H.finishChat(f); };
  const f = player(t, { stage: STAGE.VESSEL, at: BY_ROCK, attrs: { [ATTR.RUNES]: 5, [ATTR.GEMS]: 1 } });
  for (let i = 0; i < 3; i++) await search(f);
  for (let i = 0; i < 3; i++) await take(f, ITEM.SAPPHIRE, ROCK);
  assert.equal(count(f, ITEM.SAPPHIRE), 1);
  assert.equal(attr(f, ATTR.GEMS), 0);

  const full = player(t, { stage: STAGE.VESSEL, at: BY_ROCK, attrs: { [ATTR.RUNES]: 5, [ATTR.GEMS]: 1 }, items: Array(28).fill(1511) });
  await search(full);
  await take(full, ITEM.SAPPHIRE, ROCK);
  assert.equal(count(full, ITEM.SAPPHIRE), 0);
  assert.equal(attr(full, ATTR.GEMS), 1, "still the rock's");

  const { ItemIdentifiers } = core;
  const g = player(t, { stage: STAGE.VESSEL, at: BY_ROCK, attrs: { [ATTR.RUNES]: 5, [ATTR.GEMS]: 1 }, items: [[ItemIdentifiers.LAW_RUNE, 5], [ItemIdentifiers.AIR_RUNE, 5]] });
  await search(g);
  grab(g, ITEM.SAPPHIRE, ROCK);
  assert.equal(count(g, ITEM.SAPPHIRE), 0);
  assert.equal(count(g, ItemIdentifiers.LAW_RUNE), 5);
  assert.ok(texts(g).includes("The spell fizzles and dies for some unknown reason."));
  assert.equal(attr(g, ATTR.GEMS), 1);
});

test("the seventh gem, then a logout: the book is there on coming back, once, and the gems are spent", async (t) => {
  for (const wait of [1, 12, 20, 40]) {
    const f = player(t, { stage: STAGE.VESSEL, at: BY_ROCK, attrs: { [ATTR.RUNES]: 5, [ATTR.GEMS]: ALL_BUT_SAPPHIRE }, items: [ITEM.SAPPHIRE] });
    await use(f, ITEM.SAPPHIRE, LOC.CARVED_ROCK, ROCK, wait);
    const g = relog(t, f, BY_ROCK);
    ticks(g, 4);
    assert.ok(onFloor(g, ITEM.BINDING_BOOK, BOOK), `out after ${wait} ticks`);
    assert.equal(attr(g, ATTR.GEMS), 0);
    assert.equal(onFloor(g, ITEM.SAPPHIRE, ROCK), null, "no gem left to take as well");
  }
});

test("the seventh gem, then a teleport or a death: any rock brings the book", async (t) => {
  for (const cut of [(f) => f.player.moveTo(new core.Location(3222, 3218, 0)), (f) => { f.player.setHitpoints(0); f.player.appendDeath?.(); }]) {
    const f = player(t, { stage: STAGE.VESSEL, at: BY_ROCK, attrs: { [ATTR.RUNES]: 5, [ATTR.GEMS]: ALL_BUT_SAPPHIRE }, items: [ITEM.SAPPHIRE] });
    await use(f, ITEM.SAPPHIRE, LOC.CARVED_ROCK, ROCK, 1);
    cut(f);
    ticks(f, 50);
    assert.equal(common.isBusy(f.player), false);
    f.player.setHitpoints(80);
    f.player.moveTo(new core.Location(...BY_ROCK));
    ticks(f, 2);
    await click(f, LOC.CARVED_ROCK, ROCK, "Search", 3);
    assert.ok(onFloor(f, ITEM.BINDING_BOOK, BOOK));
    assert.equal(attr(f, ATTR.GEMS), 0);
  }
});

test("Ungadulu is himself again for everyone after another dialogue cuts his possession off", async (t) => {
  const f = player(t, { stage: STAGE.SACRED_WATER, at: SHAMAN, items: [ITEM.SKETCH] });
  const npc = H.spawn(f, NPC.UNGADULU, [2792, 9327, 0]);
  await H.talk(f, npc);
  await H.until(f, "Welcome Vacu");
  await H.continueLine(f);
  assert.equal(npc.getNpcTransformationId(), NPC.UNGADULU_POSSESSED);
  await H.itemOption(f, ITEM.SKETCH, "Look");
  ticks(f, 60);
  assert.notEqual(npc.getNpcTransformationId(), NPC.UNGADULU_POSSESSED, "with the sketch's box still open");
});

test("the book in the bank counts as owned: no second one at the rocks", async (t) => {
  const f = player(t, { stage: STAGE.SACRED_WATER, at: BY_ROCK, attrs: { [ATTR.RUNES]: 5, [ATTR.GEMS]: 0x7f } });
  f.player.getBank(0).adds(ITEM.BINDING_BOOK, 1);
  assert.equal(f.player.getBank(0).getAmount(ITEM.BINDING_BOOK), 1);
  await click(f, LOC.CARVED_ROCK, ROCK, "Search", 3);
  assert.equal(onFloor(f, ITEM.BINDING_BOOK, BOOK), null);
  assert.equal(attr(f, ATTR.GEMS), 0);
});

test("a save of the older plugin, its seven gem flags still set, is owed no second book", async (t) => {
  for (const [stageNow, items] of [[STAGE.BOOK_USED, [ITEM.BINDING_BOOK]], [STAGE.COMPLETE, []]]) {
    const f = player(t, { stage: stageNow, at: BY_ROCK, attrs: { [ATTR.RUNES]: 5, [ATTR.GEMS]: 0x7f }, items });
    const g = relog(t, f, BY_ROCK);
    ticks(g, 4);
    assert.equal(onFloor(g, ITEM.BINDING_BOOK, BOOK), null);
    assert.equal(attr(g, ATTR.GEMS), 0);
  }
});

test("Investigate from inside the flames: the Wiki's menu, and the leap out", async (t) => {
  const f = player(t, { stage: STAGE.MET_UNGADULU, at: [2790, 9332, 0] });
  await click(f, LOC.FIRE_WALL_STRAIGHT, [2790, 9333], "Investigate", 6);
  assert.match(H.shown(f).text, /The flames form a solid wall/);
  await H.continueLine(f);
  assert.equal(H.shown(f).who, "menu");
  await H.choose(f, "Leap out of the flaming octagram.");
  ticks(f, 10);
  assert.deepEqual(at(f).slice(0, 2), [2790, 9334]);
  assert.ok(texts(f).includes("Getting only slightly singed as you go."));
});

test("the magic gate: a logout before the spell is cast stays outside and pays nothing; after it, the player is through", async (t) => {
  for (const [wait, through] of [[1, false], [2, false], [6, true]]) {
    const f = player(t, { stage: STAGE.VESSEL, at: [2763, 9312, 0], items: [ITEM.UNPOWERED_ORB, [554, 30], [564, 3]] });
    const spell = core.CacheDefinitions.getSpellByName("Charge Fire Orb");
    H.PM.emitSpellOnObject({ player: f.player, object: core.MapObjects.getPrivateArea(f.player, LOC.MAGIC_GATE, new core.Location(2762, 9313, 0)),
      objectId: LOC.MAGIC_GATE, spellWidget: spell.widgetId, spellChild: 0, spellItemId: spell.itemId, spellId: 0, location: { x: 2762, y: 9313, z: 0 }, handled: false });
    ticks(f, wait);
    core.World.getPlayers().removes(f.player);
    H.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    ticks(f, 1);
    assert.equal(count(f, ITEM.UNPOWERED_ORB), through ? 0 : 1, `after ${wait}`);
    assert.equal(count(f, 554), through ? 0 : 30);
    assert.equal(at(f)[1] > 9315, through, `after ${wait}: ${at(f)}`);
  }
});

test("planting cut short: the seed in the hand leaves bare soil, the sown one grows on", async (t) => {
  random(t, 0); // planted well
  let soil = null;
  for (let x = 2760; x < 2960 && !soil; x++) for (let y = 2880; y < 2945; y++) {
    if (core.MapObjects.getObjectsAt(new core.Location(x, y, 0), null).some((o) => o.getId() === LOC.FERTILE_SOIL)) soil = [x, y];
  }
  for (const [wait, form, seeds] of [[1, 0, 2], [3, LOC.YOMMI_SAPLING, 1]]) {
    const f = player(t, { stage: STAGE.SOURCE_WATER, at: [soil[0] - 1, soil[1], 0], items: [[ITEM.YOMMI_SEEDS_GERMINATED, 2], ITEM.BLESSED_BOWL_PURE] });
    await use(f, ITEM.YOMMI_SEEDS_GERMINATED, LOC.FERTILE_SOIL, soil, wait);
    assert.equal(common.units.jungle.yommiForm(f.player), LOC.YOMMI_BABY);
    f.player.moveTo(new core.Location(3222, 3218, 0));
    ticks(f, 3);
    assert.equal(common.units.jungle.yommiForm(f.player), form, `cut after ${wait}`);
    assert.equal(count(f, ITEM.YOMMI_SEEDS_GERMINATED), seeds);

    const out = player(t, { stage: STAGE.SOURCE_WATER, at: [soil[0] - 1, soil[1], 0], items: [[ITEM.YOMMI_SEEDS_GERMINATED, 2], ITEM.BLESSED_BOWL_PURE] });
    await use(out, ITEM.YOMMI_SEEDS_GERMINATED, LOC.FERTILE_SOIL, soil, wait);
    const back = relog(t, out, [soil[0] - 1, soil[1], 0]);
    assert.equal(common.units.jungle.yommiForm(back.player), form, `logged out after ${wait}`);
    assert.equal(count(back, ITEM.YOMMI_SEEDS_GERMINATED), seeds);
  }
});

test("a hero left mid-fight takes the challenge again", async (t) => {
  const f = player(t, { stage: STAGE.LOWER_CAVES, at: [2400, 4700, 0] });
  const { RegionManager, Location } = core;
  let spot = null;
  for (let x = 2385; x < 2430 && !spot; x++) for (let y = 4690; y < 4740 && !spot; y++) {
    if ([0, 1, 2, 3].every((dx) => [0, 1, 2].every((dy) => !RegionManager.blocked(new Location(x + dx, y + dy, 0), null)))) spot = [x, y];
  }
  f.player.moveTo(new Location(spot[0] + 1, spot[1], 0));
  ticks(f, 1);
  const npc = H.spawn(f, NPC.SAN_TOJALON, [spot[0], spot[1], 0]);
  for (let round = 0; round < 2; round++) {
    await H.talk(f, npc);
    ticks(f, 3);
    assert.equal(npc.getCombat().getTarget() === f.player, true, `round ${round}`);
    f.player.moveTo(new Location(3222, 3218, 0));
    ticks(f, 20);
    npc.getCombat().reset();
    f.player.moveTo(new Location(spot[0] + 1, spot[1], 0));
    npc.moveTo?.(new Location(spot[0], spot[1], 0));
    ticks(f, 2);
  }
});

test("Gujuo never steps out where he cannot walk to the player: the jungle's belt", async (t) => {
  const f = player(t, { stage: STAGE.BULLROARER, at: [2866, 2934, 0] });
  for (let i = 0; i < 25; i++) {
    common.units.jungle.gujuoComes(f.player);
    const npc = common.findSpawn(f.player, NPC.GUJUO);
    const path = [];
    for (let k = 0; k < 8; k++) { ticks(f, 1); path.push(H.xy(npc.getLocation())); }
    const [x, y] = H.xy(npc.getLocation());
    assert.ok(Math.max(Math.abs(x - 2866), Math.abs(y - 2934)) <= 1, `round ${i}: ${JSON.stringify(path)}`);
    common.units.jungle.gujuoLeaves(f.player, { silent: true });
  }
});

test("a full golden bowl empties, blessed or not; its vial count starts over (Wiki: Empty)", async (t) => {
  for (const [full, empty] of [[ITEM.BOWL_WATER, ITEM.GOLD_BOWL], [ITEM.BOWL_PURE, ITEM.GOLD_BOWL], [ITEM.BLESSED_BOWL_WATER, ITEM.BLESSED_BOWL], [ITEM.BLESSED_BOWL_PURE, ITEM.BLESSED_BOWL]]) {
    const f = player(t, { stage: STAGE.VESSEL, at: BY_ROCK, items: [full], attrs: { [ATTR.BOWL_USES]: 4 } });
    await H.itemOption(f, full, "Empty");
    assert.deepEqual([count(f, full), count(f, empty)], [0, 1]);
    if (full === ITEM.BLESSED_BOWL_PURE) assert.equal(attr(f, ATTR.BOWL_USES), 0);
  }
});

test("the binding book on a vial enchants it; a lockpick on the locked gate is its Search (Wiki)", async (t) => {
  const f = player(t, { stage: STAGE.BOOK_USED, at: BY_ROCK, items: [ITEM.BINDING_BOOK, ITEM.VIAL] });
  const inventory = f.player.getInventory();
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  UseItemPacketListener.itemOnItem(f.player, inventory.getSlotForItemId(ITEM.BINDING_BOOK), inventory.getSlotForItemId(ITEM.VIAL));
  assert.equal(count(f, ITEM.ENCHANTED_VIAL), 1);

  core.RegionManager.loadMapFiles(2809, 9313);
  let gate = null;
  for (let y = 9300; y < 9345 && !gate; y++) if (core.MapObjects.getObjectsAt(new core.Location(2810, y, 0), null).some((o) => o.getId() === LOC.LOCK_GATE_L)) gate = [2810, y];
  const shown = [];
  for (const way of ["use", "search"]) {
    const g = player(t, { stage: STAGE.VESSEL, at: [gate[0], gate[1] + 1, 0], items: [ITEM.LOCKPICK] });
    if (way === "use") await use(g, ITEM.LOCKPICK, LOC.LOCK_GATE_L, gate, 4);
    else await click(g, LOC.LOCK_GATE_L, gate, "Search", 4);
    shown.push(H.shown(g)?.text);
  }
  assert.ok(shown[0]);
  assert.equal(shown[0], shown[1]);
});

test("the Viyeldi caves' boulders do not walk (the recording)", () => {
  const rows = require("../data/definitions/npc-spawns.json").filter((row) => row.id === NPC.BOULDER);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.wanderRadius === 0));
});
