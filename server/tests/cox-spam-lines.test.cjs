// Run after `yarn build`: node --test tests/cox-spam-lines.test.cjs
// What a raider is told about their own action is a spam line (chat type 105), as the public rsprox recordings of
// the Chambers send it (234/00820, 234/00843, 234/03282, 234/03285, 235/03389), so the chat filter can hide it.
// Every plugin loaded, a real raid and a real Player; objects are clicked through the plugins' own handlers.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SWING = "You swing your axe...";
const SAPLING = 29763, ROCKS = 29738;
let core, Raid, Parties, Shared;

before(async () => {
  await h.setup([[1234, 3566]]);
  core = h.core;
  Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  Parties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
});
after(() => h.teardown());

/** A level 99 raider with a dragon axe and pickaxe in a started Challenge Mode raid, whose layout has every room. */
function startRaid(t) {
  const { player } = h.actor(t, { at: [1234, 3566, 0], done: [] });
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
  return { player, raid, spam, plain, room: (key) => raid.rooms.find((each) => each.key === key) };
}

function click(player, object) {
  const event = { player, object, objectId: object.getId(), definition: core.ObjectDefinition.forId(object.getId()), clickType: 1, handled: false };
  h.PM.emitObjectInteraction(event);
  assert.equal(event.handled, true, `object ${object.getId()} answers its first option`);
}

/** `text` went out once, as spam and not as a game message. */
function sentAsSpam(f, text) {
  assert.deepEqual(f.spam.filter((line) => line === text), [text], `spam: ${JSON.stringify(f)}`);
  assert.ok(!f.plain.includes(text), "not a game message");
}
const lines = ({ spam, plain }) => ({ spam, plain });

test("chopping a sapling: the swing is spam", (t) => {
  const f = startRaid(t);
  click(f.player, new core.GameObject(SAPLING, f.player.getLocation().clone(), 10, 0, f.player.getPrivateArea()));
  sentAsSpam(lines(f), SWING);
});

test("the Muttadiles' tree: the swing and each cut are spam, the last cut a game message", (t) => {
  const f = startRaid(t);
  const room = f.room("MUTTADILES");
  let step;
  t.mock.method(Shared, "action", (player, options) => { step = options.step; });
  t.mock.method(Math, "random", () => 0);
  room.chop(f.player);
  sentAsSpam(lines(f), SWING);
  f.raid.ticks = 5 * Math.ceil(f.raid.ticks / 5); // the rolls' 5-tick grid
  assert.equal(step(), true);
  sentAsSpam(lines(f), "You hack away some of the meat.");
  room.tree.setHitpoints(1);
  assert.equal(step(), false);
  assert.ok(f.plain.includes("You hack away the final pieces of meat."), "3282: a game message");
  assert.ok(!f.spam.includes("You hack away the final pieces of meat."));
});

test("clearing the scavengers' rocks: the swing is spam", (t) => {
  const f = startRaid(t);
  const room = f.room("SMALL_SCAVENGER_RUNT"); // the layout's only one; the beasts' room places the shortcut itself
  room.placeShortcut();
  const at = room.shortcut.object.getLocation();
  f.player.moveTo(new core.Location(at.getX(), at.getY() - 1, at.getZ()));
  click(f.player, new core.GameObject(ROCKS, at.clone(), 10, 0, f.raid.map));
  sentAsSpam(lines(f), "You swing your pick at the rocks...");
});

test("grubs from a chest are told in spam", (t) => {
  const f = startRaid(t);
  const room = f.room("CREATURE_KEEPER");
  const chest = new core.GameObject(29742, f.player.getLocation().clone(), 10, 0, f.raid.map);
  room.openChest(f.player, chest, "a grub chest"); // a key none of the poison chests has
  sentAsSpam(lines(f), "Some cavern grubs have hatched; you take them.");
});

test("the Great Olm: passing the barrier and dousing a flame are spam", (t) => {
  const f = startRaid(t);
  const olm = f.raid.olmRoom;
  const here = f.player.getLocation();
  olm.passBarrier(f.player, { getLocation: () => new core.Location(here.getX(), here.getY() + 1, here.getZ()) }, false);
  sentAsSpam(lines(f), "As you pass through the barrier, a sense of dread washes over you.");
  olm.extinguish(f.player, { __coxFireWall: true });
  sentAsSpam(lines(f), "You douse the flame.");
});
