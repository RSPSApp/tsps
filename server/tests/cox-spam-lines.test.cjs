// Run after `yarn build`: node --test tests/cox-spam-lines.test.cjs
// These lines about a raider's own action are spam (chat type 105), as the public rsprox recordings of the
// Chambers send them (234/00820, 234/00843, 234/03282, 234/03285, 235/03389), so the chat filter can hide it.
// Every plugin loaded, a real raid and a real Player; every option goes to the plugins' registered handlers.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");

const SAPLING = 29763, ROCKS = 29738, CHEST = 29742, BARRIER = 29879;
const FIRE = 7558, WATER_GOURD = 20801;
const DREAD = "As you pass through the barrier, a sense of dread washes over you.";
let core, Raid, Parties;

before(async () => {
  await h.setup([[1234, 3566]]);
  core = h.core;
  Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  Parties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
});
after(() => h.teardown());

/** A level 99 raider with a dragon axe and pickaxe in a started Challenge Mode raid, whose layout has every room. */
function startRaid(t) {
  const actor = h.actor(t, { at: [1234, 3566, 0], done: [] });
  const { player } = actor;
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  for (const id of [core.ItemIdentifiers.DRAGON_AXE, core.ItemIdentifiers.DRAGON_PICKAXE]) player.getInventory().add(new core.Item(id, 1), false);
  const party = new Parties.Party(player, { key: player.getUsername() });
  party.challenge = true;
  const raid = new Raid.Raid(party);
  party.raid = raid;
  raid.build();
  raid.players.add(player);
  player.setAttribute(Raid.ATTR_RAID, raid);
  raid.map.enter(player);
  raid.start();
  t.after(() => raid.destroy());
  const spam = [], plain = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendTypedMessage", (type, text) => { (type === core.ChatType.SPAM ? spam : plain).push(text); return sender; });
  t.mock.method(player, "sendMessage", (text) => { plain.push(text); return player; });
  return { ...actor, player, raid, spam, plain, room: (key) => raid.rooms.find((each) => each.key === key) };
}

const xyz = (at) => ({ x: at.getX(), y: at.getY(), z: at.getZ() });

/** The definition's click for `option`, sent on with everything the server's object packet handler sends. */
function clickObject({ player }, object, option) {
  const definition = core.ObjectDefinition.forId(object.getId());
  const clickType = definition.getInteractions().findIndex((each) => each?.toLowerCase() === option) + 1;
  assert.ok(clickType > 0, `object ${object.getId()} has ${option}`);
  const event = { player, object, objectId: object.getId(), definition, clickType, option, location: xyz(object.getLocation()), sourceLocation: xyz(player.getLocation()), handled: false };
  h.PM.emitObjectInteraction(event);
  assert.equal(event.handled, true, `object ${object.getId()} answers ${option}`);
}

/** The server's own handling of an NPC option, once the player is beside it. */
function clickNpc({ player }, npc, option) {
  const definition = npc.getCurrentDefinition?.() ?? npc.getDefinition();
  const actions = definition.getActions?.() ?? definition.actions;
  const clickType = actions.findIndex((each) => each?.toLowerCase() === option) + 1;
  assert.ok(clickType > 0, `NPC ${npc.getId()} has ${option}: ${actions}`);
  NPCOptionPacketListener.operate(player, npc, npc.getIndex(), clickType, definition, option);
}

function stand({ player }, location) {
  player.moveTo(location);
  player.needsPlacement = false;
}

/** Runs real ticks until `done()`, 20 at most. */
function runUntil(done, what) {
  for (let i = 0; i < 20 && !done(); i++) core.TaskManager.process();
  assert.ok(done(), what);
}

/** `text` went out once, as spam and not as a game message. */
function sentAsSpam({ spam, plain }, text) {
  assert.deepEqual(spam.filter((line) => line === text), [text], JSON.stringify({ spam, plain }));
  assert.ok(!plain.includes(text), "not a game message");
}

test("chopping a sapling: the swing is spam", (t) => {
  const f = startRaid(t);
  clickObject(f, new core.GameObject(SAPLING, f.player.getLocation().clone(), 10, 0, f.raid.map), "chop");
  sentAsSpam(f, "You swing your axe...");
});

test("the Muttadiles' tree: the swing and each cut are spam, the last cut a game message", (t) => {
  const f = startRaid(t);
  const { tree } = f.room("MUTTADILES");
  const at = tree.getLocation();
  stand(f, new core.Location(at.getX() - 1, at.getY(), at.getZ()));
  t.mock.method(Math, "random", () => 0); // every roll cuts
  clickNpc(f, tree, "cut");
  sentAsSpam(f, "You swing your axe...");
  runUntil(() => f.spam.length > 1, "a cut within the rolls' 5 ticks");
  sentAsSpam(f, "You hack away some of the meat.");
  tree.setHitpoints(1);
  const last = "You hack away the final pieces of meat.";
  runUntil(() => f.plain.includes(last), "3282: the last cut is a game message");
  assert.ok(!f.spam.includes(last));
});

test("clearing the scavengers' rocks: the swing is spam", (t) => {
  const f = startRaid(t);
  const room = f.room("SMALL_SCAVENGER_RUNT"); // the layout's only one; the beasts' room places the shortcut itself
  room.placeShortcut();
  const at = room.shortcut.object.getLocation();
  stand(f, new core.Location(at.getX(), at.getY() - 1, at.getZ()));
  clickObject(f, new core.GameObject(ROCKS, at.clone(), 10, 0, f.raid.map), "mine");
  sentAsSpam(f, "You swing your pick at the rocks...");
});

test("grubs from a chest are told in spam", (t) => {
  const f = startRaid(t);
  const room = f.room("CREATURE_KEEPER");
  const key = (object) => `${object.getLocation().getX()},${object.getLocation().getY()}`;
  const special = new Set([room.batChest, ...room.poisonChests]);
  const chest = room.templateObjects(CHEST).find((each) => !special.has(key(each)));
  assert.ok(chest && special.has(room.batChest) && room.templateObjects(CHEST).some((each) => key(each) === room.batChest), "an ordinary chest");
  const at = chest.getLocation();
  stand(f, new core.Location(at.getX(), at.getY() - 1, at.getZ()));
  t.mock.method(Math, "random", () => 0); // the lock gives at once
  clickObject(f, chest, "open");
  assert.deepEqual(f.spam, [], "nothing on the click");
  core.TaskManager.process();
  sentAsSpam(f, "Some cavern grubs have hatched; you take them.");
});

test("passing the Great Olm's barrier is told in spam, by Quick-pass and by Pass", async (t) => {
  for (const option of ["quick-pass", "pass"]) {
    const f = startRaid(t);
    stand(f, f.raid.map.olmTile(3232, 5740));
    const here = f.player.getLocation();
    clickObject(f, new core.GameObject(BARRIER, new core.Location(here.getX(), here.getY() + 1, here.getZ()), 10, 0, f.raid.map), option);
    if (option === "pass") {
      assert.ok(!f.spam.includes(DREAD), "asked first");
      core.TaskManager.process();
      await h.choose(f, "Yes");
    }
    sentAsSpam(f, DREAD);
  }
});

test("dousing the Great Olm's flame, with water used on it, is told in spam", (t) => {
  const f = startRaid(t);
  const at = f.raid.map.olmTile(3232, 5740);
  stand(f, at);
  const fire = f.raid.olmRoom.spawnNpc(FIRE, new core.Location(at.getX() + 1, at.getY(), at.getZ()), { scale: false });
  fire.__coxFireWall = true; // as the fire wall marks its flames
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(WATER_GOURD, 1), false);
  const slot = inventory.getItems().findIndex((item) => item?.getId() === WATER_GOURD);
  // What the server's item-on-NPC packet handler sends.
  const event = { player: f.player, target: fire, definition: fire.getCurrentDefinition(f.player), npcId: FIRE, targetIndex: fire.getIndex(), item: inventory.getItems()[slot], itemId: WATER_GOURD, slot, handled: false };
  h.PM.emitItemOnNpc(event);
  assert.equal(event.handled, true, "water used on the flame");
  assert.equal(inventory.getAmount(WATER_GOURD), 0, "the water is used");
  sentAsSpam(f, "You douse the flame.");
});
