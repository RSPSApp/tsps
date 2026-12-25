// Run after `yarn build`: node --test tests/eadgars-ruse-items.test.cjs
//
// Eadgar's Ruse outside its talks: the hatch, the rack, the thistle, the potion, the drawers, Eadgar's stew, what becomes
// of a dropped parrot or thistle, whose robe, parrot and key count as owned, and a full pack at every hand-out.
// Ticks are rsprox.com ecddac52ebfe4430917c02d771fcb34f's. Real packets, every plugin, the real transcripts and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, PLACES, setup, id, leaveWorld, player, open, watch, goOn, pack, count, dropped, fill, play, useOnItem, useOnLoc } = require("./helpers/eadgars-ruse.cjs");
const { INTERRUPTIONS, each, send, clicks } = require("./helpers/enlightened-journey-interrupts.cjs");

const BY_FIRE = [2890, 3676, 0];
let ground;

before(async () => {
  await setup();
  ground = h.PM.createApi("EadgarsRuseItems").getItemOnGroundManager();
});
after(h.teardown);

const group = (f) => f.player.getPacketSender().getChatboxGroupId();
const herblore = (f) => f.player.getSkillManager().getExperience(h.core.Skill.HERBLORE);
const said = (f) => f.messages.map(({ text }) => text);
const drop = (f, name) => h.dispatch(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(id(name)), itemId: id(name), widgetId: 149 << 16, option: "Drop", optionIndex: 5 });

const WORK = ["?Ask general questions.", "Have you any more work for me, to help reclaim the circle?"];

// ---- Dropped

test("a dropped parrot flies away and a dropped thistle withers; the ground thistle and the potion lie there", async (t) => {
  const WITHERS = "The Troll Thistle withers away as soon as it hits the ground.";
  for (const [name, words] of [["DRUNK_PARROT", "You release the parrot, and it flies away."], ["TROLL_THISTLE", WITHERS],
    ["DRIED_THISTLE", WITHERS], ["GROUND_THISTLE", null], ["TROLL_POTION", null]]) {
    const f = player(t, { stage: 80, at: BY_FIRE, items: ["LOGS", name] });
    await drop(f, name);
    assert.deepEqual(pack(f), ["LOGS"], name);
    assert.equal(dropped(f, name).length, words ? 0 : 1, name);
    if (words) assert.ok(said(f).includes(words), name);
  }
});

// ---- The reward

test("the reward: jingle 152, the goutweed at zoom 400 and its place, and the three recorded lines (t3769)", async (t) => {
  const f = await open(t, { stage: 100, npc: "SANFEW", items: ["GOUTWEED"] });
  const xp = herblore(f);
  await play(f, ["?Ask general questions."]);
  const SCROLL = 153;
  const text = (child) => f.watch.of("sendString").findLast(({ args }) => args[1] === ((SCROLL << 16) | child))?.args[0];
  assert.deepEqual(f.watch.of("sendJingle").map(({ args }) => args[0]), [152]);
  assert.deepEqual(f.watch.of("sendItemOnInterfaces").at(-1).args.slice(0, 3), [(SCROLL << 16) | 5, id("GOUTWEED"), 400]);
  assert.deepEqual(f.watch.of("sendInterfacePosition").at(-1).args, [(SCROLL << 16) | 5, 78, 128]);
  assert.equal(text(4), "You have completed Eadgar's Ruse!");
  const lines = [];
  for (let child = 8; child < 20; child++) if (text(child)) lines.push(text(child));
  assert.deepEqual(lines, ["You are awarded:", "1 Quest Point", "11,000 Herblore XP", "The Trollheim Teleport Spell"]);
  assert.equal(herblore(f) - xp, 11000);
  assert.deepEqual([h.stage(f), pack(f)], [110, []]);
});
