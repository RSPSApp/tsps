// From server/: node --test tests/desert-treasure-i-engine.test.cjs (after yarn build).
// Desert Treasure I through the real engine: every plugin loaded, real object clicks
// (so the generic Ladders plugin gets its say), real dialogues.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

let core, api, quest;
let index = 5300;
const PAGE = "Desert Treasure I";

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[2629, 5072], [3205, 9379], [3310, 2962], [2547, 3421], [2838, 3804], [2853, 3809], [2868, 3718], [2838, 3737]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
  PluginManager.emitServerStartup({});
  api = PluginManager.createApi("DesertTreasureIEngineTest");
  quest = QuestRuntime.getRegisteredQuests().find(({ key }) => key === "desert_treasure_i");
  assert.ok(quest);
});

function actor(stage, x, y, z = 0) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setUsername("dt1engine" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(x, y, z));
  player.setNeedsPlacement(false);
  const log = { messages: [] };
  player.log = log;
  const sender = player.getPacketSender();
  sender.sendMessage = (text) => { log.messages.push(String(text)); return sender; };
  quest.setStage(player, stage);
  return player;
}

function tick(player, count = 1) {
  for (let i = 0; i < count; i++) {
    player.getMovementQueue().process();
    core.TaskManager.processWalkTo(player.getIndex());
    core.TaskManager.process();
  }
}

const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const current = (player) => player.getDialogueManager().getCurrent();
const shown = (player) => {
  const text = current(player)?.getText?.() ?? current(player)?.text ?? null;
  return text == null ? null : String(Array.isArray(text) ? text.join(" ") : text).replace(/\s+/g, " ").trim();
};

/** Clicks `option` on the loc `id` at (x, y, z), as the client's object packet does. */
function click(player, id, x, y, z, option) {
  const object = core.MapObjects.get(id, new core.Location(x, y, z));
  assert.ok(object, `loc ${id} at ${x},${y},${z}`);
  const definition = core.ObjectDefinition.forPlayer(id, player) ?? core.ObjectDefinition.forId(id);
  const clickType = definition.getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${option} on loc ${id}`);
  const event = { player, object, objectId: id, definition, option, clickType, location: object.getLocation(), handled: false };
  PluginManager.emitObjectInteraction(event);
  return event;
}

test("Shadow Dungeon: Climb-up on the dungeon's ladder 6450 reaches the surface by Rasolo, not plane 1", () => {
  const player = actor(11, 2630, 5072, 0);
  const event = click(player, 6450, 2629, 5072, 0, "Climb-up");
  assert.equal(event.handled, true);
  tick(player, 4);
  assert.deepEqual(at(player), [2547, 3422, 0]);
});

test("Smoke Dungeon: the well warns of the smoke once, then lands beside the rope, and the rope climbs back to the well", () => {
  const player = actor(11, 3310, 2962, 0);
  click(player, core.ObjectIdentifiers.SMOKEY_WELL, 3310, 2962, 0, "Climb-down");
  tick(player, 2);
  assert.deepEqual(at(player), [3310, 2962, 0], "the smoke warning first");
  assert.match(shown(player) ?? "", /foul looking smoke/);
  playThrough(player);
  click(player, core.ObjectIdentifiers.SMOKEY_WELL, 3310, 2962, 0, "Climb-down");
  tick(player, 2);
  assert.equal(player.log.messages.at(-1), "You climb down the well.");
  assert.deepEqual(at(player), [3206, 9379, 0]);
  click(player, 6439, 3205, 9379, 0, "Climb-up");
  tick(player, 4);
  assert.deepEqual(at(player), [3310, 2961, 0]);
});

test("Ice Path: the ledge and the small gate lead onto the path and the bridge", () => {
  const player = actor(11, 2838, 3805, 0);
  player.getEquipment().setItem(core.Equipment.FEET_SLOT, new core.Item(core.ItemIdentifiers.SPIKED_BOOTS, 1));
  click(player, 6455, 2838, 3804, 0, "Use");
  assert.deepEqual(at(player), [2838, 3803, 1]);
  player.setLocation(new core.Location(2855, 3810, 1));
  player.setNeedsPlacement(false);
  click(player, 6462, 2853, 3810, 1, "Go-through");
  assert.deepEqual(at(player), [2855, 3810, 1], "capture 8648-8656: no teleport on the click");
  tick(player, 2);
  assert.deepEqual(at(player), [2854, 3810, 1], "the squeeze walks the player west");
  tick(player, 6);
  assert.deepEqual(at(player), [2852, 3809, 2], "eight ticks after the click, on the bridge");
});

test("ice cave: Enter is refused while iced over, and moves the player once thawed", () => {
  const player = actor(11, 2867, 3719, 0);
  click(player, 6440, 2868, 3718, 0, "Enter");
  assert.deepEqual(at(player), [2867, 3719, 0]);
  assert.equal(player.log.messages.at(-1), "The entrance to the cave is covered in too much ice to get through.");
  player.setAttribute("desert-treasure-i:ice-trolls", 5);
  click(player, 6440, 2868, 3718, 0, "Enter");
  assert.deepEqual(at(player), [2874, 3720, 0]);
});

test("the troll child's first-time lines play as his dialogue on the first try at the gate; the next squeezes through", () => {
  const player = actor(11, 2837, 3738, 0);
  player.setAttribute("desert-treasure-i:ice-sweet", 1);
  player.setAttribute("desert-treasure-i:ice-agreed", 1);
  const gate = core.ObjectIdentifiers.ICE_GATE;
  const object = [...Array(6).keys()].flatMap((dy) => [2838, 2839].map((x) => core.MapObjects.get(gate, new core.Location(x, 3736 + dy, 0)))).find(Boolean);
  assert.ok(object, "the Trollheim ice gate");
  const loc = object.getLocation();
  click(player, gate, loc.getX(), loc.getY(), 0, "Go-through");
  assert.match(shown(player) ?? "", /My mommy says that we ice trolls are so cold/);
  assert.deepEqual(at(player), [2837, 3738, 0], "Wiki: \"Enter the Ice Gate once more to squeeze through it.\"");
  playThrough(player);
  click(player, gate, loc.getX(), loc.getY(), 0, "Go-through");
  assert.equal(player.log.messages.at(-1), "You squeeze through the large icy bars of the gate.");
  tick(player, 4);
  assert.deepEqual(at(player), [2839, 3738, 0], "capture 8035-8040: walked through the bars, not teleported past them");
});

test("Eblis' list of what he still needs shows the amounts", () => {
  const player = actor(9, 3184, 2989, 0);
  player.setAttribute("desert-treasure-i:eblis-given", 7); // 7 magic logs in
  assert.ok(QuestRuntime.startTranscript(api, player, core.NpcIdentifiers.EBLIS, PAGE,
    "enchanting-the-mirrors-talking-to-eblis-after-agreeing-to-get-ingredients"));
  const seen = [];
  for (let i = 0; i < 6 && current(player); i++) {
    seen.push(shown(player));
    player.getDialogueManager().advance();
  }
  assert.ok(seen.includes("5 magic logs 6 steel bars 6 molten glass"), seen.join(" | "));
  assert.ok(seen.includes("1 bones, 1 ashes, 1 charcoal and 1 blood rune."), seen.join(" | "));
  assert.ok(!seen.some((text) => text?.includes("[X]")));
});

test("the Ancient Pyramid's south tunnel refuses until Desert Treasure I is complete", () => {
  core.RegionManager.loadMapFiles(3233, 2888);
  const player = actor(14, 3233, 2889, 0);
  const refused = click(player, 6481, 3233, 2888, 0, "Enter");
  assert.equal(refused.handled, true);
  tick(player, 4);
  assert.ok(player.log.messages.includes("This passage doesn't seem to lead anywhere..."));
  assert.deepEqual(at(player), [3233, 2889, 0]);
  quest.setStage(player, 15);
  const entered = click(player, 6481, 3233, 2888, 0, "Enter");
  assert.equal(entered.handled, true);
  tick(player, 4);
  assert.deepEqual(at(player), [3233, 9312, 0]);
});

test("Azzanadra's altar does nothing until he is freed, then switches the spellbook", () => {
  const player = actor(14, 3232, 9312, 0);
  click(player, 6552, 3232, 9311, 0, "Pray-at");
  assert.equal(player.log.messages.at(-1), "This altar seems to do nothing...");
  assert.equal(player.getSpellbook(), core.MagicSpellbook.NORMAL);
  quest.setStage(player, 15);
  click(player, 6552, 3232, 9311, 0, "Pray-at");
  assert.equal(player.getSpellbook(), core.MagicSpellbook.ANCIENT);
});

test("Fareed's gate: in with the warm key, and out again from the gate's own tile (it used to put the player back in)", () => {
  const player = actor(11, 3304, 9375, 0);
  player.getInventory().adds(core.ItemIdentifiers.WARM_KEY, 1);
  click(player, 6451, 3305, 9375, 0, "Open");
  assert.deepEqual(at(player), [3307, 9375, 0]);
  assert.equal(player.log.messages.at(-1), "You unlock the gate and enter the room.");
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.WARM_KEY), 0, "the key is used up");
  player.setLocation(new core.Location(3305, 9375, 0));
  click(player, 6451, 3305, 9375, 0, "Open");
  assert.deepEqual(at(player), [3304, 9375, 0]);
  click(player, 6451, 3305, 9375, 0, "Open");
  assert.deepEqual(at(player), [3307, 9375, 0], "the gate stays unlocked");
});

// --- lost items and gates ----------------------------------------------------------------------

/** Plays the open conversation to its end, choosing nothing; returns every text shown. */
function playThrough(player, limit = 30) {
  const seen = [];
  for (let i = 0; i < limit && current(player); i++) {
    seen.push(shown(player));
    player.getDialogueManager().advance();
  }
  return seen;
}

test("Rasolo replaces a lost ring during the hunt (his lines alone used to give nothing)", () => {
  const player = actor(11, 2536, 3432, 0);
  player.setAttribute("desert-treasure-i:rasolo", 3); // the cross traded for the ring, which was then lost
  assert.ok(QuestRuntime.startTranscript(api, player, core.NpcIdentifiers.RASOLO, PAGE, "shadow-diamond-talking-to-rasolo-again"));
  const seen = playThrough(player);
  assert.ok(seen.some((text) => text?.startsWith("Then by all means, take another.")), seen.join(" | "));
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.RING_OF_VISIBILITY), 1);
  assert.ok(player.log.messages.includes("Rasolo gives you another Ring of Visibility."));
  // Holding one: his "lost the ring" branch doesn't play, and no second ring.
  assert.ok(QuestRuntime.startTranscript(api, player, core.NpcIdentifiers.RASOLO, PAGE, "shadow-diamond-talking-to-rasolo-again"));
  playThrough(player);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.RING_OF_VISIBILITY), 1);
});

test("the warm key used on Fareed's gate enters as Open does, and raises Fareed", () => {
  const player = actor(11, 3304, 9375, 0);
  player.getInventory().adds(core.ItemIdentifiers.WARM_KEY, 1);
  const object = core.MapObjects.get(6451, new core.Location(3305, 9375, 0));
  assert.ok(object);
  const event = { player, object, objectId: 6451, item: new core.Item(core.ItemIdentifiers.WARM_KEY, 1),
    itemId: core.ItemIdentifiers.WARM_KEY, itemSlot: 0, interfaceType: 0, location: { x: 3305, y: 9375, z: 0 }, handled: false };
  PluginManager.emitItemOnObject(event);
  assert.equal(event.handled, true);
  assert.deepEqual(at(player), [3307, 9375, 0]);
  assert.equal(player.log.messages.at(-1), "You unlock the gate and enter the room.");
  const fareed = core.World.getNpcs().search((npc) => npc?.getId?.() === core.NpcIdentifiers.FAREED && npc.getOwner?.() === player);
  assert.ok(fareed, "Fareed raised for the player");
});

test("the burnt chest drops its key under the player when the inventory is full", () => {
  const player = actor(11, 3248, 9363, 0);
  player.setAttribute("desert-treasure-i:torches", 0xf);
  for (let slot = 0; slot < 28; slot++) player.getInventory().setItem?.(slot, new core.Item(core.ItemIdentifiers.SHARK, 1));
  assert.equal(player.getInventory().isFull(), true);
  click(player, core.ObjectIdentifiers.BURNT_CHEST, 3248, 9364, 0, "Open");
  assert.ok(player.log.messages.includes("You open the chest and take a key."));
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.WARM_KEY), 0);
  assert.ok(core.ItemOnGroundManager.getGroundItem(player.getUsername(), core.ItemIdentifiers.WARM_KEY, player.getLocation(), null),
    "Wiki: \"If your inventory is full, the key will be dropped on the ground.\"");
});

test("the bandit chest's trap: a failed lock snaps the lockpick, hits and may poison", () => {
  const player = actor(11, 3169, 2968, 0);
  player.setAttribute("desert-treasure-i:rasolo", 1);
  player.getSkillManager().setMaxLevel(core.Skill.THIEVING, 53).setCurrentLevel(core.Skill.THIEVING, 53, false);
  player.getInventory().adds(core.ItemIdentifiers.LOCKPICK, 1);
  const chest = core.MapObjects.get(core.ObjectIdentifiers.SECURE_CHEST, new core.Location(3169, 2967, 0));
  assert.ok(chest, "the secure chest at 3169,2967");
  const event = { player, object: chest, objectId: chest.getId(), option: "Open", clickType: 1, location: chest.getLocation(), handled: false };
  PluginManager.emitObjectInteraction(event);
  assert.equal(event.handled, true);
  assert.match(player.log.messages.at(-1), /booby trapped locking mechanism/);
  const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
  assert.deepEqual(MultiChatboxPrompt.getPending(player), { title: "Try to open the chest?", options: ["Yes", "No"] });
  const random = Math.random;
  Math.random = () => 0.4; // fails the first lock (about 0.36 at Thieving 53), 2 damage, poisoned
  try {
    assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1 }), true);
    assert.equal(player.log.messages.at(-1), "You attempt to pick the first lock...", "capture 243/930043 tick 3563: the attempt line on the click, the lock a tick on");
    tick(player, 1);
  } finally {
    Math.random = random;
  }
  assert.ok(player.log.messages.includes("Your lock pick snapped while attempting to pick the lock."), player.log.messages.join(" | "));
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.LOCKPICK), 0);
  assert.ok(player.getPoisonDamage() > 0, "poisoned");
  assert.ok(player.log.messages.includes("You have been poisoned!"));
  assert.equal(player.getAttribute("desert-treasure-i:chest-unlocked") ?? 0, 0);
});

test("the freed troll parents take the player back to their son, who hands the Ice diamond over", () => {
  const player = actor(11, 2826, 3809, 2);
  for (const [key, value] of [["ice-sweet", 1], ["ice-agreed", 1], ["kamil-killed", 1], ["ice-parents", 3]]) {
    player.setAttribute(`desert-treasure-i:${key}`, value);
  }
  assert.ok(QuestRuntime.startTranscript(api, player, core.NpcIdentifiers.TROLL_FATHER, PAGE,
    "ice-diamond-talking-to-the-troll-parents-after-freeing-them"));
  assert.deepEqual(at(player), [2826, 3809, 2], "still on the bridge while the parents talk");
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.ICE_DIAMOND), 0, "not before the child's line");
  // Up to the father's "Let's get out...": Continue on it closes the chat and fades the screen out.
  const seen = [];
  while (current(player) && !String(shown(player)).startsWith("Let's get out")) {
    seen.push(shown(player));
    player.getDialogueManager().advance();
  }
  assert.ok(current(player), seen.join(" | "));
  player.getDialogueManager().advance();
  // Capture ticks 8848-8852: moved beside the child three ticks after Continue, his line on the fourth.
  tick(player, 2);
  assert.deepEqual(at(player), [2826, 3809, 2], "still on the bridge two ticks on");
  tick(player, 1);
  assert.deepEqual(at(player), [2836, 3739, 0], "outside the gate, beside the child (capture tick 8851)");
  tick(player, 1);
  seen.push(...playThrough(player));
  assert.ok(seen.some((text) => text?.startsWith("Mommy! Daddy!")), seen.join(" | "));
  assert.ok(seen.some((text) => text?.startsWith("Here ya go!")), seen.join(" | "));
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.ICE_DIAMOND), 1);
  assert.equal(player.getAttribute("desert-treasure-i:ice-diamond-given"), 1);
});

// --- raised bosses: real NPCs, real deaths ------------------------------------------------------

/** The player's own NPC `id` still in the world; `alive` leaves out one that is dying. */
const ownNpc = (player, id, alive = false) => core.World.getNpcs().search((npc) =>
  npc?.getId?.() === id && npc.getOwner?.() === player && npc.isRegistered?.() && !(alive && npc.isDyingFunction?.()));

function raiseDamisByRing(player) {
  player.setAttribute("desert-treasure-i:rasolo", 3);
  player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_VISIBILITY, 1));
  player.getEquipment().refreshItems();
  assert.equal(ownNpc(player, core.NpcIdentifiers.DAMIS), null, "capture 3959-3971: the voice first");
  tick(player, 12);
  const first = ownNpc(player, core.NpcIdentifiers.DAMIS);
  assert.ok(first, "the ring put on in his area raises Damis, twelve ticks after the voice");
  return first;
}

/** Kills `npc` as `player` did: the before-death hooks run and its death task starts. */
function kill(npc, player) {
  npc.getCombat().addDamage(player, npc.getHitpoints());
  npc.setHitpoints(0);
  assert.equal(npc.isDyingFunction(), true);
}

/** The first form's last hitpoint: it becomes the second form where it stands (capture 243/930043 ticks 4021-4022: no death, the transform the tick after the hit). */
function breakArmour(first, player) {
  first.getCombat().addDamage(player, first.getHitpoints());
  first.setHitpoints(0);
  assert.ok(!first.isDyingFunction(), "no death animation");
  assert.equal(first.getId(), core.NpcIdentifiers.DAMIS, "still the first form on the hit's tick");
  assert.equal(first.getHitpoints(), first.getMaxHitpoints(), "with full hitpoints");
  tick(player, 1);
  assert.equal(first.getId(), core.NpcIdentifiers.DAMIS_2, "the second form, in place, the tick after");
  return first;
}

test("Damis: his first form becomes the second where it stands, and logging out takes it away", () => {
  core.RegionManager.loadMapFiles(2734, 5080);
  const player = actor(11, 2734, 5083, 0);
  const first = raiseDamisByRing(player);
  const where = at(first);
  const second = breakArmour(first, player);
  assert.deepEqual(at(second), where);
  assert.equal(ownNpc(player, core.NpcIdentifiers.DAMIS_2), second);
  assert.equal(player.getAttribute("desert-treasure-i:damis-first-killed"), 1);
  PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
  tick(player, 15);
  assert.equal(second.isRegistered(), false, "the second form went with the player");
  assert.equal(ownNpc(player, core.NpcIdentifiers.DAMIS_2), null);
});

test("Damis: nothing new rises in his place while his second form stands or dies", () => {
  core.RegionManager.loadMapFiles(2734, 5080);
  const player = actor(11, 2734, 5083, 0);
  const second = breakArmour(raiseDamisByRing(player), player);
  player.getEquipment().refreshItems(); // a gear change while the second form stands
  tick(player, 12);
  assert.equal(ownNpc(player, core.NpcIdentifiers.DAMIS, true), null, "no fresh first form");
  kill(second, player);
  player.getEquipment().refreshItems(); // and while the second form dies
  const standing = [];
  core.World.getNpcs().search((npc) => {
    if (npc?.getOwner?.() === player && npc.isRegistered?.() && !npc.isDyingFunction?.()) standing.push(npc.getId());
    return false;
  });
  assert.deepEqual(standing, [], "no fresh Damis while his second form dies");
});
