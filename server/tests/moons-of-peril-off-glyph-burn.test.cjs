// Run after `yarn build`: node --test tests/moons-of-peril-off-glyph-burn.test.cjs
// Standing off the glyph, as a local recording (rev 243) of the Blood and Blue Moons shows it:
// every 2 ticks a burn of 1, 1, 2, 2, 4, 4, 8, 8, then 16, with +2 cold a burn on the Blue Moon,
// whether or not the Moon is attacking; meanwhile its hits and its own loss of health pass the
// fighter by. The burn starts the tick after the fighter is given a glyph (3 ticks before a glyph's
// first attack), keeps its count through the fight (a Frost Storm, a few ticks back on the
// glyph), and stops for the specials. Real engine: the arena's own loop, every plugin loaded, a
// real Player; only the world's tick is driven by the test.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

let core, Cycle, Common, Fight, index = 9050;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
  Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  ({ Fight } = require("../plugins/bosses/moonsofperil/Fight.MoonsOfPeril"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/**
 * A fighter who has just walked into `moon`'s arena, standing at `offset`, with the arena's loop
 * about to start segment `segment`. tick() runs one world tick: the loop, then the tasks.
 */
function fightAt(t, moon, segment, offset, { ticksBefore = 0 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername("glyph" + player.getIndex()); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 99).setMaxLevel(core.Skill.HITPOINTS, 99)
    .setExperience(core.Skill.HITPOINTS, core.SkillManager.getExperienceForLevel(99));
  player.setLocation(Common.tileAt(moon, offset));
  let cycle = 50000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const arena = Cycle.arenaOf(moon);
  arena.jumpTo(segment);
  for (let i = 0; i < ticksBefore; i++) { cycle++; arena.process(); core.TaskManager.process(); }
  const fight = new Fight(arena, player);
  arena.fights.set(player, fight);
  t.after(() => { fight.end({ quiet: true }); arena.fights.delete(player); arena.setHidden(false); player.setRegistered(false); });
  const burns = [];
  const hurt = fight.hurt.bind(fight);
  t.mock.method(fight, "hurt", (amount) => { burns.push({ tick: arena.position().offset, segment: arena.position().index, amount }); return hurt(amount); });
  // Keep the fighter standing: the burns would otherwise kill them partway through.
  t.mock.method(Common, "alive", (who) => who.isRegistered());
  const stacks = [];
  const Curses = require("../plugins/bosses/moonsofperil/Curses.MoonsOfPeril");
  const add = Curses.add;
  t.mock.method(Curses, "add", (who, amount) => { if (who === fight) stacks.push(amount); return add(who, amount); });
  const hits = [];
  const queue = player.getCombat().getHitQueue();
  const addPendingHit = queue.addPendingHit.bind(queue);
  t.mock.method(queue, "addPendingHit", (hit, at) => { hits.push(arena.position().offset); return addPendingHit(hit, at); });
  const tick = () => {
    cycle++;
    arena.process();
    core.TaskManager.process();
  };
  return { player, arena, fight, burns, hits, stacks, tick, move: (to) => player.setLocation(Common.tileAt(moon, to)) };
}

const BLUE_FOCUS_2 = 2;
const OFF = [-6, 2];

test("off the Blue Moon's glyph: a burn every 2 ticks, 1, 1, 2, 2, 4, 4, 8, 8, then 16, +2 cold each", (t) => {
  const { fight, burns, hits, stacks, tick } = fightAt(t, "blue", BLUE_FOCUS_2, OFF);
  const hp = fight.hp;
  // Two glyphs (24 ticks): given focus 2 on its first tick (3 before the attack at 3), burnt from the next.
  for (let i = 0; i < 24; i++) tick();
  assert.deepEqual(burns.map((b) => b.amount), [1, 1, 2, 2, 4, 4, 8, 8, 16, 16, 16, 16]);
  assert.deepEqual(burns.slice(0, 6).map((b) => b.tick), [1, 3, 5, 7, 9, 11]);
  assert.deepEqual(stacks, Array(12).fill(2), "+2 cold a burn, and none from the Moon's hits");
  assert.equal(hits.length, 0, "the Moon's hits pass the fighter by");
  assert.equal(fight.hp, hp, "and the Moon loses no health of its own meanwhile");
});

test("nothing burns before the fighter is given a glyph (just walked in, mid-glyph)", (t) => {
  // In 17 ticks into focus 1 (24 ticks): its attack at 21 passes them by and nothing burns until focus 2.
  const { burns, tick, arena } = fightAt(t, "blue", 1, OFF, { ticksBefore: 17 });
  assert.equal(arena.position().index, 1);
  for (let i = 0; i < 7; i++) tick();
  assert.equal(burns.length, 0, "no burn on focus 1's last ticks: the fighter had no glyph yet");
  for (let i = 0; i < 4; i++) tick();
  assert.deepEqual(burns.map((b) => [b.segment, b.tick]), [[2, 1], [2, 3]]);
});

test("the count keeps across a few ticks back on the glyph; stepping off again burns at once", (t) => {
  const { burns, tick, move } = fightAt(t, "blue", BLUE_FOCUS_2, OFF);
  for (let i = 0; i < 10; i++) tick(); // burns at 1, 3, 5, 7, 9: 1, 1, 2, 2, 4
  move(Common.data.glyphs[BLUE_FOCUS_2]);
  tick(); tick(); tick(); // 10-12 on the glyph (12 is focus 3's first tick; the glyph is still 2's until its attack)
  move(OFF);
  tick();
  assert.deepEqual(burns.map((b) => b.amount), [1, 1, 2, 2, 4, 4]);
  assert.deepEqual(burns.at(-1), { tick: 1, segment: 3, amount: 4 });
});

test("on the glyph nothing burns and the attacks land", (t) => {
  const { burns, hits, tick } = fightAt(t, "blue", BLUE_FOCUS_2, Common.data.glyphs[BLUE_FOCUS_2]);
  for (let i = 0; i < 12; i++) tick();
  assert.equal(burns.length, 0);
  assert.ok(hits.length > 0, "the Moon's hits are rolled");
});

test("Frost Storm stops the burn; after it the count goes on from where it was", (t) => {
  const blue = Common.data.moons.blue.cycle;
  const storm = blue.findIndex((s) => s.special === "storm");
  const before = (storm + blue.length - 1) % blue.length;
  const { burns, tick, move, arena } = fightAt(t, "blue", before, OFF);
  move([-6, 0]);
  for (let i = 0; i < blue[before].ticks; i++) tick();
  const burnt = burns.length;
  assert.ok(burnt > 0);
  for (let i = 0; i < blue[storm].ticks; i++) { tick(); move([-6, 0]); }
  assert.equal(burns.length, burnt, "no burn during the storm");
  // The glyph after it: given at 12 (its first attack is at 15), burnt from 13.
  for (let i = 0; i < 16; i++) tick();
  const after = burns.slice(burnt);
  assert.equal(arena.position().index, (storm + 1) % blue.length);
  assert.deepEqual(after.map((b) => b.tick), [13, 15]);
  const last = burns[burnt - 1].amount;
  assert.ok(after.every((b) => b.amount >= last), `the count goes on (${last} before the storm)`);
});

test("the Blood Moon's burn follows the same count, with no curse", (t) => {
  const blood = Common.data.moons.blood.cycle;
  const glyph = blood.findIndex((s) => s.focus === 2);
  const { fight, burns, hits, tick } = fightAt(t, "blood", glyph, [11, 0]);
  for (let i = 0; i < 24; i++) tick();
  assert.deepEqual(burns.map((b) => b.amount), [1, 1, 2, 2, 4, 4, 8, 8, 16, 16, 16, 16]);
  assert.equal(fight.condition, 0);
  assert.equal(hits.length, 0);
});

test("Weapon Freeze with no weapon in hand: the message, then the hit (recording tick 522)", (t) => {
  const Blue = require("../plugins/bosses/moonsofperil/BlueMoon.MoonsOfPeril")._test;
  const { player, fight, burns } = fightAt(t, "blue", BLUE_FOCUS_2, OFF);
  const messages = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); });
  fight.startSpecial(Blue.freeze, 0);
  for (let offset = 0; offset <= 4; offset++) fight.tickSpecial(Blue.freeze, offset);
  fight.stopSpecial();
  assert.deepEqual(messages, ["<col=00e6e6>With no weapon in hand, your hands begin to freeze over!</col>"]);
  assert.equal(burns.length, 1);
  assert.ok(burns[0].amount >= 3 && burns[0].amount <= 15);
});
