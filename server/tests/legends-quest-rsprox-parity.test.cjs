// Legends' Quest live OSRS rev 243.1 parity tests (world 346, ticks 0-8848):
// - Marked wall S.M.E.L.L. runes (no direct Book of Binding grant) and bidirectional doorway
// - Gem room 7 carved rocks (2928) -> floor Book of Binding (730) at (2765, 9297, 0) + reclaim
// - Magic trial gate (2930 -> 2931) via Charge Orb spell (not raw unpowered orb item)
// - Winch rope re-entry (2934 -> 2935), Viyeldi hat pickup (740), underground boulder (3967) & pool (2941)
// - Yommi tree growth, 50-tick rot timers, dead/rotten chopping, damaged earth healing & rune+ axes
// - Guild building doors accessible at stage 50 (STAGE_RETURNED) and trial Thieving/Mining XP
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.BROWSER_HOST = "1";

const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

let core;
let quest;
let nextIndex = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [
    [2779, 9305], // Marked wall + gem room + magic gate + winch
    [2809, 9332], // Outer gate + mining boulders
    [2778, 2916], // Kharazi fertile soil
    [2379, 4712], // Viyeldi caves + boulder
    [2728, 3373], // Legends' Guild building doors
  ]) {
    core.RegionManager.loadMapFiles(x, y);
  }
  PM.emitServerStartup({});
  quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "legends_quest");
  assert.ok(quest, "legends_quest registered");
});

after(() => PM.emitServerShutdown({}));

function createActor(t, x, y, stage = 8) {
  const channel = {
    kind: "test",
    remoteAddress: "127.0.0.1",
    isOpen: () => true,
    send: () => true,
    close() {},
    onData() {},
    onError() {},
    onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("lgrp" + nextIndex++);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.setNeedsPlacement(false);
  p.getSession().setPlayer(p);
  const skills = p.getSkillManager();
  for (const [skill, lvl] of [
    [core.Skill.AGILITY, 70],
    [core.Skill.CRAFTING, 70],
    [core.Skill.HERBLORE, 60],
    [core.Skill.MAGIC, 75],
    [core.Skill.MINING, 70],
    [core.Skill.PRAYER, 55],
    [core.Skill.SMITHING, 65],
    [core.Skill.STRENGTH, 70],
    [core.Skill.THIEVING, 60],
    [core.Skill.WOODCUTTING, 70],
  ]) {
    skills.setMaxLevels(skill, lvl, false)
      .setExperiences(skill, core.SkillManager.getExperienceForLevel(lvl), false)
      .setCurrentLevel(skill, lvl, false);
  }
  quest.setStage(p, stage);

  const c = new ClientConnection(channel);
  c.player = p;
  p.getSession().setTurnPacketProcessor(() => c.processTurnPackets());

  const f = { p, c, messages: [] };
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (m) => { f.messages.push(m); return sender; });
  t.mock.method(p.getSession(), "isTileInScene", () => true);

  t.after(() => {
    const idx = p.getIndex();
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); } finally {
      core.TaskManager.cancelTasks(p);
      core.TaskManager.cancelTasks(idx);
      if (p.isRegistered()) core.World.getPlayers().removes(p);
    }
  });
  return f;
}

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    core.TaskManager.process();
    f.c.processTurnPackets();
    const q = f.p.getMovementQueue();
    q.beginCycle();
    q.processEntityPursuit();
    if (q.hasPendingWork()) q.process();
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.resetUpdating();
  }
}

function ownedGroundBooks(username) {
  return core.World.getItems().filter((gi) =>
    !gi.isPendingRemoval() &&
    gi.getOwner() === username &&
    gi.getItem().getId() === core.ItemIdentifiers.BINDING_BOOK
  );
}

test("marked wall opens gem room without granting Book of Binding directly, and works both ways", async (t) => {
  const I = core.ItemIdentifiers;
  const f = createActor(t, 2780, 9305, 8);
  f.p.getInventory().adds(I.SOUL_RUNE, 1);
  f.p.getInventory().adds(I.MIND_RUNE, 1);
  f.p.getInventory().adds(I.EARTH_RUNE, 1);
  f.p.getInventory().adds(I.LAW_RUNE, 2);

  for (const runeId of [I.SOUL_RUNE, I.MIND_RUNE, I.EARTH_RUNE, I.LAW_RUNE, I.LAW_RUNE]) {
    const slot = f.p.getInventory().getSlotForItemId(runeId);
    await f.c.dispatch([{ type: "inventory_use_on", slot, itemId: runeId, target: { kind: "loc", id: 2927, x: 2779, y: 9305 } }]);
    tick(f, 3);
  }

  assert.equal(f.p.getLocation().getX(), 2774);
  assert.equal(f.p.getLocation().getY(), 9301);
  assert.equal(f.p.getInventory().getAmount(I.BINDING_BOOK), 0, "marked wall must not grant Book of Binding directly");
  assert.ok(f.messages.some((m) => m.includes("The letter 'S' appears")));
  assert.ok(f.messages.some((m) => m.includes("large cavern filled with pools of water")));

  // Walk back out through the inner marked wall (2776, 9303)
  f.p.moveTo(new core.Location(2776, 9302, 0));
  f.p.setNeedsPlacement(false);
  await f.c.dispatch([{ type: "object_option", id: 2927, x: 2776, y: 9303, clickType: 1 }]);
  tick(f, 3);
  assert.equal(f.p.getLocation().getX(), 2780);
  assert.equal(f.p.getLocation().getY(), 9306);
});

test("gem room 7 carved rocks require exact cut gems and spawn Book of Binding at (2765, 9297)", async (t) => {
  const I = core.ItemIdentifiers;
  const f = createActor(t, 2781, 9292, 8);
  const rocks = [
    [2781, 9291, I.SAPPHIRE, 2781, 9292],
    [2774, 9287, I.DIAMOND, 2774, 9288],
    [2767, 9289, I.RUBY, 2767, 9288],
    [2772, 9295, I.RED_TOPAZ, 2772, 9294],
    [2771, 9303, I.JADE, 2772, 9303],
    [2757, 9297, I.EMERALD, 2758, 9297],
    [2764, 9309, I.OPAL, 2765, 9309],
  ];
  for (const [, , gem] of rocks) f.p.getInventory().adds(gem, 1);

  // Wrong gem is refused and not consumed
  const diamondSlot = f.p.getInventory().getSlotForItemId(I.DIAMOND);
  await f.c.dispatch([{ type: "inventory_use_on", slot: diamondSlot, itemId: I.DIAMOND, target: { kind: "loc", id: 2928, x: 2781, y: 9291 } }]);
  tick(f, 3);
  assert.equal(f.p.getInventory().getAmount(I.DIAMOND), 1, "wrong gem not consumed");
  assert.ok(f.messages.some((m) => m.includes("You carefully move the gem closer to the rock. But nothing happens.")));

  // Place all 7 gems in their exact rocks
  for (const [rx, ry, gem, px, py] of rocks) {
    f.p.moveTo(new core.Location(px, py, 0));
    f.p.setNeedsPlacement(false);
    const slot = f.p.getInventory().getSlotForItemId(gem);
    await f.c.dispatch([{ type: "inventory_use_on", slot, itemId: gem, target: { kind: "loc", id: 2928, x: rx, y: ry } }]);
    tick(f, 3);
    assert.equal(f.p.getInventory().getAmount(gem), 0, `gem ${gem} consumed`);
  }

  // Wait for completion sequence (4 ticks)
  tick(f, 5);
  assert.equal(f.p.getAttribute("quest.legends_quest.gems"), 0x7f);
  assert.equal(f.p.getLocation().getX(), 2764);
  assert.equal(f.p.getLocation().getY(), 9296);

  const books = ownedGroundBooks(f.p.getUsername());
  assert.equal(books.length, 1, "Book of Binding spawned on floor");
  assert.equal(books[0].getPosition().getX(), 2765);
  assert.equal(books[0].getPosition().getY(), 9297);

  // Searching a rock while book is already on the floor does not duplicate it
  f.p.moveTo(new core.Location(2772, 9303, 0));
  f.p.setNeedsPlacement(false);
  await f.c.dispatch([{ type: "object_option", id: 2928, x: 2771, y: 9303, clickType: 2 }]);
  tick(f, 3);
  assert.ok(f.messages.some((m) => m.includes("barely visible jade")));
  assert.equal(ownedGroundBooks(f.p.getUsername()).length, 1, "no duplicate floor book");

  // Clean up ground item
  for (const b of ownedGroundBooks(f.p.getUsername())) core.ItemOnGroundManager.deregister(b);
});

test("magic trial gate opens via Charge Fire Orb spell (not raw unpowered orb item)", async (t) => {
  const I = core.ItemIdentifiers;
  const f = createActor(t, 2763, 9312, 15);
  f.p.getInventory().adds(I.UNPOWERED_ORB, 1);
  f.p.getInventory().adds(I.COSMIC_RUNE, 3);
  f.p.getInventory().adds(I.FIRE_RUNE, 30);
  const xpBefore = f.p.getSkillManager().getExperience(core.Skill.MAGIC);

  // Raw item-on-object no longer opens the gate
  const orbSlot = f.p.getInventory().getSlotForItemId(I.UNPOWERED_ORB);
  await f.c.dispatch([{ type: "inventory_use_on", slot: orbSlot, itemId: I.UNPOWERED_ORB, target: { kind: "loc", id: 2930, x: 2762, y: 9313 } }]);
  tick(f, 3);
  assert.equal(f.p.getLocation().getY(), 9312, "raw orb item must not bypass Charge Orb spell");
  assert.equal(f.p.getInventory().getAmount(I.UNPOWERED_ORB), 1);

  // Cast Charge Fire Orb on the gate
  const spell = core.CacheDefinitions.getSpellByName("Charge Fire Orb");
  assert.ok(spell, "Charge Fire Orb spell widget in cache");
  await f.c.dispatch([{ type: "spell_on_object", spellWidget: spell.widgetId, spellChild: spell.widgetId & 0xffff, spellItemId: -1, objectId: 2930, x: 2762, y: 9313 }]);
  tick(f, 4);

  assert.equal(f.p.getLocation().getX(), 2763);
  assert.equal(f.p.getLocation().getY(), 9320);
  assert.equal(f.p.getInventory().getAmount(I.UNPOWERED_ORB), 0);
  assert.equal(f.p.getInventory().getAmount(I.COSMIC_RUNE), 0);
  assert.equal(f.p.getInventory().getAmount(I.FIRE_RUNE), 0);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.MAGIC) - xpBefore, 73);
  assert.ok(f.messages.includes("The gate changes!"));

  // Let the 9-tick gate restoration finish
  tick(f, 10);
});

test("winch rope re-entry restores 2935 when rope was previously attached", async (t) => {
  const f = createActor(t, 2760, 9328, 16);
  f.p.setAttribute("quest.legends_quest.winch_rope", 1);
  f.p.setAttribute("quest.legends_quest.bravery", 1);

  await f.c.dispatch([{ type: "object_option", id: 2934, x: 2759, y: 9329, clickType: 1 }]);
  tick(f, 3);
  assert.ok(f.messages.includes("You search the wooden beams and find the rope you attached."));
  const winch = core.ObjectManager.objectsAt(new core.Location(2759, 9329, 0)).find((o) => o.getId() === 2935);
  assert.ok(winch, "winch restored to roped state (2935)");
  // Restore original winch state for cleanliness
  core.ObjectManager.deregister(winch, true);
  core.ObjectManager.register(new core.GameObject(2934, new core.Location(2759, 9329, 0), 10, 3, null), true);
});

test("underground boulder (3967) spawns Echned before stage 22 and reveals pool (2941) at stage 22", async (t) => {
  const I = core.ItemIdentifiers;
  const boulderLoc = new core.Location(2386, 4689, 0);
  const boulder = core.NPC.create(core.NpcIdentifiers.BOULDER_3, boulderLoc);
  assert.equal(core.World.getNpcs().add(boulder), true);
  t.after(() => core.World.getNpcs().remove(boulder));

  // Stage 18: pushing boulder advances to 19 and spawns Echned
  const f1 = createActor(t, 2386, 4690, 18);
  t.mock.method(f1.p, "getLocalNpcs", () => [boulder]);
  await f1.c.dispatch([{ type: "npc_option", index: boulder.getIndex(), clickType: 1 }]);
  tick(f1, 3);
  assert.equal(quest.getStage(f1.p), 19);

  // Stage 22: pushing boulder spawns sacred water pool (2941) and scooping advances to 25
  const f2 = createActor(t, 2386, 4690, 22);
  f2.p.getInventory().adds(I.BLESSED_GOLD_BOWL, 1);
  t.mock.method(f2.p, "getLocalNpcs", () => [boulder]);
  await f2.c.dispatch([{ type: "npc_option", index: boulder.getIndex(), clickType: 1 }]);
  tick(f2, 3);
  const pool = core.ObjectManager.objectsAt(boulderLoc).find((o) => o.getId() === 2941);
  assert.ok(pool, "underground sacred water pool (2941) spawned");

  await f2.c.dispatch([{ type: "object_option", id: 2941, x: 2386, y: 4689, clickType: 1 }]);
  tick(f2, 2);
  assert.ok(f2.messages.some((m) => m.includes("sparkling effervescent water")));
  assert.equal(quest.getStage(f2.p), 22, "Look never scoops water");
  assert.equal(f2.p.getInventory().getAmount(I.BLESSED_GOLD_BOWL), 1);
  const bowlSlot = f2.p.getInventory().getSlotForItemId(I.BLESSED_GOLD_BOWL);
  await f2.c.dispatch([{ type: "inventory_use_on", slot: bowlSlot, itemId: I.BLESSED_GOLD_BOWL, target: { kind: "loc", id: 2941, x: 2386, y: 4689 } }]);
  tick(f2, 3);
  assert.equal(quest.getStage(f2.p), 25);
  assert.equal(f2.p.getInventory().getAmount(I.GOLDEN_BOWL_4), 1);
  assert.equal(core.ObjectManager.objectsAt(boulderLoc).some((o) => o.getId() === 2941), false, "pool removed after scoop");
});

test("Yommi tree grows in 4 ticks, rots after 50 ticks, dead sapling chops with Dragon axe, and damaged earth heals", async (t) => {
  const I = core.ItemIdentifiers;
  const soilLoc = new core.Location(2778, 2916, 0);
  const f = createActor(t, 2778, 2917, 25);
  f.p.getInventory().adds(I.YOMMI_TREE_SEEDS_2, 2);
  f.p.getInventory().adds(I.GOLDEN_BOWL_4, 1);
  f.p.getInventory().adds(I.DRAGON_AXE, 1);

  const seedSlot = f.p.getInventory().getSlotForItemId(I.YOMMI_TREE_SEEDS_2);
  await f.c.dispatch([{ type: "inventory_use_on", slot: seedSlot, itemId: I.YOMMI_TREE_SEEDS_2, target: { kind: "loc", id: 2956, x: 2778, y: 2916 } }]);
  tick(f, 2);
  assert.ok(core.ObjectManager.objectsAt(soilLoc).some((o) => o.getId() === 2945), "baby Yommi (2945)");

  // +4 ticks -> sapling (2946)
  tick(f, 4);
  assert.ok(core.ObjectManager.objectsAt(soilLoc).some((o) => o.getId() === 2946), "sapling Yommi (2946)");

  // +50 ticks -> dead sapling (2947)
  tick(f, 51);
  assert.ok(core.ObjectManager.objectsAt(soilLoc).some((o) => o.getId() === 2947), "dead sapling (2947) after 50 ticks");

  // Magic, plain, stop. A miss forfeits any remaining rolls.
  const rolls = [0, 3, 8];
  const random = t.mock.method(core.Misc, "random", () => rolls.shift() ?? 8);
  const axeSlot = f.p.getInventory().getSlotForItemId(I.DRAGON_AXE);
  await f.c.dispatch([{ type: "inventory_use_on", slot: axeSlot, itemId: I.DRAGON_AXE, target: { kind: "loc", id: 2947, x: 2778, y: 2916 } }]);
  tick(f, 3);
  assert.ok(core.ObjectManager.objectsAt(soilLoc).some((o) => o.getId() === 2957), "damaged earth (2957)");
  random.mock.restore();
  assert.equal(f.p.getInventory().getAmount(I.MAGIC_LOGS), 1);
  assert.equal(f.p.getInventory().getAmount(I.LOGS), 1);
  // Live 243/930077 tick 7820: two logs, two "You get some logs." lines.
  assert.equal(f.messages.filter((m) => m === "You get some logs.").length, 2, "one message per log");
  // ...and tracking_logs_chopped goes up by one per log (9839 -> 9840 -> 9841).
  assert.equal(f.p.getAttribute("woodcutting:logs-chopped") ?? 0, 2, "each log counts as chopped");

  // Damaged earth refuses seeds
  const seedSlot2 = f.p.getInventory().getSlotForItemId(I.YOMMI_TREE_SEEDS_2);
  await f.c.dispatch([{ type: "inventory_use_on", slot: seedSlot2, itemId: I.YOMMI_TREE_SEEDS_2, target: { kind: "loc", id: 2957, x: 2778, y: 2916 } }]);
  tick(f, 3);
  assert.ok(f.messages.some((m) => m.includes("doesn't contain any nutrients")));
  assert.equal(f.p.getInventory().getAmount(I.YOMMI_TREE_SEEDS_2), 1);

  // +50 ticks -> heals back to fertile soil (2956)
  tick(f, 50);
  assert.ok(core.ObjectManager.objectsAt(soilLoc).some((o) => o.getId() === 2956), "healed back to fertile soil (2956)");
});

test("Legends' Guild building doors open at stage 50 (STAGE_RETURNED) for training", async (t) => {
  const f = createActor(t, 2728, 3373, 50);
  await f.c.dispatch([{ type: "object_option", id: 2896, x: 2728, y: 3373, clickType: 1 }]);
  tick(f, 5);
  assert.equal(f.p.getLocation().getY(), 3374, "stage 50 player can enter Legends' Guild hall");
});

test("Viyeldi hat pickup (740) spawns Viyeldi without adding hat to inventory", async (t) => {
  const I = core.ItemIdentifiers;
  const f = createActor(t, 2379, 4712, 16);
  const hat = core.ItemOnGroundManager.registerLocation(
    f.p,
    new core.Item(I.BLUE_HAT_3, 1),
    new core.Location(2379, 4712, 0)
  );
  t.after(() => { if (hat && !hat.isPendingRemoval()) core.ItemOnGroundManager.deregister(hat); });

  await f.c.dispatch([{ type: "ground_item_action", itemId: I.BLUE_HAT_3, x: 2379, y: 4712, option: "Take" }]);
  tick(f, 3);
  assert.equal(f.p.getInventory().getAmount(I.BLUE_HAT_3), 0, "hat is not added to inventory");
  const viyeldi = [...core.World.getNpcs()].find((n) => n && n.getId() === core.NpcIdentifiers.VIYELDI && n.getOwner?.() === f.p);
  assert.ok(viyeldi, "Viyeldi spawned owner-only");
});

test("Yommi tree full growth-to-totem happy path and 9-tick fertile soil recovery", async (t) => {
  const I = core.ItemIdentifiers;
  const soilLoc = new core.Location(2778, 2916, 0);
  const f = createActor(t, 2778, 2917, 25);
  f.p.getInventory().adds(I.YOMMI_TREE_SEEDS_2, 1);
  f.p.getInventory().adds(I.GOLDEN_BOWL_4, 1);
  f.p.getInventory().adds(I.RUNE_AXE, 1);

  await f.c.dispatch([{ type: "inventory_use_on", slot: f.p.getInventory().getSlotForItemId(I.YOMMI_TREE_SEEDS_2), itemId: I.YOMMI_TREE_SEEDS_2, target: { kind: "loc", id: 2956, x: 2778, y: 2916 } }]);
  tick(f, 5); // baby -> sapling (2946)
  assert.ok(core.ObjectManager.objectsAt(soilLoc).some((o) => o.getId() === 2946));

  await f.c.dispatch([{ type: "inventory_use_on", slot: f.p.getInventory().getSlotForItemId(I.GOLDEN_BOWL_4), itemId: I.GOLDEN_BOWL_4, target: { kind: "loc", id: 2946, x: 2778, y: 2916 } }]);
  tick(f, 5); // sapling -> adult (2948)
  assert.ok(core.ObjectManager.objectsAt(soilLoc).some((o) => o.getId() === 2948));

  const axeSlot = f.p.getInventory().getSlotForItemId(I.RUNE_AXE);
  const random = t.mock.method(core.Misc, "random", () => 0);
  for (const [fromId, toId] of [[2948, 2950], [2950, 2952], [2952, 2954]]) {
    await f.c.dispatch([{ type: "inventory_use_on", slot: axeSlot, itemId: I.RUNE_AXE, target: { kind: "loc", id: fromId, x: 2778, y: 2916 } }]);
    tick(f, 3);
    assert.ok(core.ObjectManager.objectsAt(soilLoc).some((o) => o.getId() === toId), `${fromId} -> ${toId}`);
  }

  random.mock.restore();
  assert.equal(f.p.getInventory().getAmount(I.MAGIC_LOGS), 3, "adult chop rolls at most three times, trimming gives none");
  assert.equal(f.messages.filter((m) => m === "You get some logs.").length, 3, "one message per log");
  assert.equal(f.p.getAttribute("woodcutting:logs-chopped") ?? 0, 3, "each log counts as chopped (243/930077)");
  await f.c.dispatch([{ type: "object_option", id: 2954, x: 2778, y: 2916, clickType: 1 }]);
  tick(f, 3);
  assert.equal(f.p.getInventory().getAmount(I.YOMMI_TOTEM), 1);
  assert.equal(quest.getStage(f.p), 30);
  assert.ok(core.ObjectManager.objectsAt(soilLoc).some((o) => o.getId() === 2957), "damaged earth after lift");

  tick(f, 9);
  assert.ok(core.ObjectManager.objectsAt(soilLoc).some((o) => o.getId() === 2956), "heals back to fertile soil in 9 ticks");
});

test("outer trial gate awards 10 Thieving XP and mining boulder awards 35 Mining XP", async (t) => {
  const I = core.ItemIdentifiers;
  const f = createActor(t, 2809, 9333, 8);
  f.p.getInventory().adds(I.LOCKPICK, 1);
  const thievBefore = f.p.getSkillManager().getExperience(core.Skill.THIEVING);
  await f.c.dispatch([{ type: "object_option", id: 2913, x: 2809, y: 9332, clickType: 2 }]);
  tick(f, 3);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.THIEVING) - thievBefore, 10);

  f.p.moveTo(new core.Location(2809, 9329, 0));
  f.p.setNeedsPlacement(false);
  const mineBefore = f.p.getSkillManager().getExperience(core.Skill.MINING);
  await f.c.dispatch([{ type: "object_option", id: 2919, x: 2809, y: 9327, clickType: 1 }]);
  tick(f, 3);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.MINING) - mineBefore, 35);
});

const borderTree = { type: "object_option", id: 2890, x: 2798, y: 2942, clickType: 1 };

for (const stage of [0, 1]) {
  test(`Kharazi border refuses stage ${stage} without notes before a hack starts`, async (t) => {
    const f = createActor(t, 2798, 2943, stage);
    f.p.getInventory().adds(core.ItemIdentifiers.RUNE_AXE, 1);
    await f.c.dispatch([borderTree]);
    tick(f, 14);
    assert.ok(f.p.getDialogueManager().isActive());
    assert.equal(f.p.getLocation().getY(), 2943);
    assert.ok(!f.messages.some(m => m.includes("swing your axe")));
  });
}

test("both dense border obstacles require a usable axe and machete", async (t) => {
  const I = core.ItemIdentifiers;
  const f = createActor(t, 2798, 2943, 1);
  f.p.getInventory().adds(I.RADIMUS_NOTES, 1);
  f.p.getInventory().adds(I.RUNE_AXE, 1);
  await f.c.dispatch([borderTree]);
  tick(f, 2);
  assert.ok(f.messages.some(m => m.includes("need a machete")));
  const g = createActor(t, 2798, 2941, 1);
  g.p.getInventory().adds(I.RADIMUS_NOTES, 1);
  g.p.getInventory().adds(I.MACHETE, 1);
  await g.c.dispatch([{ type: "object_option", id: 2892, x: 2798, y: 2940, clickType: 1 }]);
  tick(g, 2);
  assert.ok(g.messages.some(m => m.includes("need an axe")));
});

test("teleporting mid-hack cancels the border crossing and leaves the tree intact", async (t) => {
  const f = createActor(t, 2798, 2943, 1);
  f.p.getInventory().adds(core.ItemIdentifiers.RADIMUS_NOTES_2, 1);
  f.p.getInventory().adds(core.ItemIdentifiers.MACHETE, 1);
  f.p.getInventory().adds(core.ItemIdentifiers.RUNE_AXE, 1);
  const xp = f.p.getSkillManager().getExperience(core.Skill.WOODCUTTING);
  await f.c.dispatch([borderTree]);
  tick(f);
  assert.ok(f.messages.some(m => m.includes("swing your axe")));
  f.p.moveTo(new core.Location(3222, 3218, 0));
  tick(f, 20);
  assert.ok(f.p.getLocation().equals(new core.Location(3222, 3218, 0)));
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.WOODCUTTING), xp);
  assert.ok(core.MapObjects.get(2890, new core.Location(2798, 2942, 0), null));
});

test("Kharazi tree and bush require notes and give no automatic XP or logs", async (t) => {
  const I = core.ItemIdentifiers;
  const f = createActor(t, 2798, 2943, 1);
  for (const id of [I.RADIMUS_NOTES, I.RUNE_AXE, I.MACHETE]) f.p.getInventory().adds(id, 1);
  const wcBefore = f.p.getSkillManager().getExperience(core.Skill.WOODCUTTING);
  await f.c.dispatch([borderTree]);
  tick(f, 8);
  assert.equal(f.p.getLocation().getY(), 2943, "tree still being chopped");
  tick(f, 6);
  assert.ok(core.MapObjects.get(1353, new core.Location(2798, 2942, 0), null));
  assert.equal(f.p.getLocation().getY(), 2941);
  await f.c.dispatch([{ type: "object_option", id: 2892, x: 2798, y: 2940, clickType: 1 }]);
  tick(f, 5);
  assert.equal(f.p.getLocation().getY(), 2939);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.WOODCUTTING), wcBefore);
  assert.equal(f.p.getInventory().getAmount(I.LOGS), 0);
  assert.ok(core.MapObjects.get(2890, new core.Location(2798, 2942, 0), null));
});

test("Fire Wall Investigate (clickType 2 on 2908) talks to Ungadulu and advances stage 6 -> 7", async (t) => {
  const f = createActor(t, 2790, 9334, 6);
  await f.c.dispatch([{ type: "object_option", id: 2908, x: 2790, y: 9333, clickType: 2 }]);
  tick(f, 3);
  assert.equal(quest.getStage(f.p), 7, "Investigate on Fire Wall advances STAGE_FOUND_ENTRANCE -> STAGE_SPOKE_UNGADULU");
});

test("Bravery Potion mixes with Vial of water (227) in 1-vial OSRS flow", async (t) => {
  const I = core.ItemIdentifiers;
  const f = createActor(t, 2852, 2954, 15);
  f.p.getInventory().adds(I.VIAL_OF_WATER, 1);
  f.p.getInventory().adds(I.ARDRIGAL, 1);
  f.p.getInventory().adds(I.SNAKE_WEED, 1);

  await f.c.dispatch([{
    type: "inventory_use_on",
    slot: f.p.getInventory().getSlotForItemId(I.ARDRIGAL),
    itemId: I.ARDRIGAL,
    target: { kind: "inventory", slot: f.p.getInventory().getSlotForItemId(I.VIAL_OF_WATER), itemId: I.VIAL_OF_WATER },
  }]);
  tick(f, 2);
  assert.equal(f.p.getInventory().getAmount(I.ARDRIGAL_MIXTURE), 1);

  await f.c.dispatch([{
    type: "inventory_use_on",
    slot: f.p.getInventory().getSlotForItemId(I.ARDRIGAL_MIXTURE),
    itemId: I.ARDRIGAL_MIXTURE,
    target: { kind: "inventory", slot: f.p.getInventory().getSlotForItemId(I.SNAKE_WEED), itemId: I.SNAKE_WEED },
  }]);
  tick(f, 2);
  assert.equal(f.p.getInventory().getAmount(I.BRAVERY_POTION), 1);
});

test("Shimmering Field (2971) crosses bidirectionally between y=4691 (north) and y=4690 (south)", async (t) => {
  const f = createActor(t, 2420, 4691, 18);
  await f.c.dispatch([{ type: "object_option", id: 2971, x: 2420, y: 4690, clickType: 1 }]);
  tick(f, 3);
  assert.equal(f.p.getLocation().getY(), 4690, "north -> south enters cavern at y=4690");

  await f.c.dispatch([{ type: "object_option", id: 2971, x: 2420, y: 4690, clickType: 1 }]);
  tick(f, 3);
  assert.equal(f.p.getLocation().getY(), 4691, "south -> north exits cavern to y=4691");
});

test("Radimus Erkle training strips leading and trailing asterisks (* Attack *) and completes quest", async (t) => {
  const f = createActor(t, 2725, 3377, 50);
  const atkBefore = f.p.getSkillManager().getExperience(core.Skill.ATTACK);
  for (let i = 0; i < 4; i++) {
    PM.emitCustomEvent("npc-dialogue:choice", {
      player: f.p,
      npcId: core.NpcIdentifiers.RADIMUS_ERKLE_3953 ?? 3953,
      option: "* Attack *",
    });
  }
  tick(f, 2);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.ATTACK) - atkBefore, 120000);
  assert.equal(quest.getStage(f.p), 70, "4x 30k XP training completes Legends' Quest");
  assert.equal(quest.isComplete(f.p), true);
});
