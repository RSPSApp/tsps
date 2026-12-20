// Run after `yarn build`: node --test tests/moons-of-peril-off-glyph-burn.test.cjs
// Standing off the glyph (docs/moons-of-peril.md; league-world rsprox 1104 and 3276, the Wiki's cap
// of 16, and Blue's +2 cold from a local rev-243 recording that is not in the archive):
// every 2 ticks a burn of 1, 1, 2, 2, 4, 4, 8, 8, then 16, with +2 cold a burn on the Blue Moon,
// whether or not the Moon is attacking; meanwhile its hits and its own loss of health pass the
// fighter by. The burn starts the tick after the fighter is given a glyph (on that tick itself when
// an attack lands on it), keeps its count through the fight (a Frost Storm, a few ticks back on
// the glyph), and stops for the specials. The lit glyph and the last attack's glyph are both safe.
// Real engine: the arena's own loop, every plugin loaded, a real Player; only the world's tick is
// driven by the test.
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
  // Two glyphs (24 ticks): given the outgoing focus 1 on focus 2's first tick (3 before the attack at
  // 3), with no attack that tick, so burnt from the next.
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
  // The glyph after it: given at 12 (its first attack is at 15), an arm-only tick, so burnt from 13
  // (as the rev-243 recording's 185/186; rsprox 3276 tick 30053 arms on an attack tick instead).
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

test("following the highlight: onto the newly lit glyph as it lights, no burn (rsprox 1104 ticks 24418-24420)", (t) => {
  const { burns, tick, move } = fightAt(t, "blue", BLUE_FOCUS_2, Common.data.glyphs[BLUE_FOCUS_2]);
  for (let i = 0; i < 12; i++) tick(); // all of focus 2 on its glyph; the next tick lights focus 3
  move(Common.data.glyphs[3]);
  for (let i = 0; i < 6; i++) tick(); // focus 3's ticks 0-5, its attack at 3
  assert.deepEqual(burns, []);
});

test("on the old glyph after the change: no burn until the new glyph's attack, then a burn on that tick (rsprox 3276 ticks 30007-30010)", (t) => {
  const { burns, tick } = fightAt(t, "blue", BLUE_FOCUS_2, Common.data.glyphs[BLUE_FOCUS_2]);
  for (let i = 0; i < 12; i++) tick();
  for (let i = 0; i < 3; i++) tick(); // focus 3's ticks 0-2: still on glyph 2, the last attack's
  assert.deepEqual(burns, []);
  tick(); // tick 3: focus 3's first attack moves the burn's glyph to 3
  assert.deepEqual(burns, [{ tick: 3, segment: 3, amount: 1 }]);
});

test("out of the Blood Moon's jaguars: last_focus and the first burn with the glyph's first attack, not before (rsprox 1104 ticks 24406/24409)", (t) => {
  const blood = Common.data.moons.blood.cycle;
  const jaguars = blood.findIndex((s) => s.special === "jaguars");
  const { player, burns, tick, move, arena } = fightAt(t, "blood", jaguars, OFF);
  for (let i = 0; i < blood[jaguars].ticks; i++) { tick(); move(OFF); }
  burns.length = 0; // the jaguars' own hits
  const sent = [];
  const varbit = Common.varbit;
  t.mock.method(Common, "varbit", (who, name, value) => {
    if (who === player && name === "lastFocus") sent.push({ tick: arena.position().offset, value });
    return varbit(who, name, value);
  });
  const glyph = (jaguars + 1) % blood.length;
  for (let i = 0; i < 6; i++) tick(); // the glyph's ticks 0-5, its first attack at 3
  assert.equal(arena.position().index, glyph);
  assert.deepEqual(sent, [{ tick: 3, value: blood[glyph].focus }]);
  assert.deepEqual(burns.map((b) => [b.segment, b.tick]), [[glyph, 3], [glyph, 5]]);
});

test("just walked in: on the next glyph's first tick the outgoing glyph, then the new one with its attack (rsprox 3276 ticks 30571/30574)", (t) => {
  const { player, tick, arena } = fightAt(t, "blue", 1, OFF, { ticksBefore: 17 });
  const sent = [];
  const varbit = Common.varbit;
  t.mock.method(Common, "varbit", (who, name, value) => {
    if (who === player && name === "lastFocus") sent.push({ segment: arena.position().index, tick: arena.position().offset, value });
    return varbit(who, name, value);
  });
  for (let i = 0; i < 11; i++) tick(); // focus 1's last 7 ticks, then focus 2's ticks 0-3
  assert.deepEqual(sent, [{ segment: 2, tick: 0, value: 1 }, { segment: 2, tick: 3, value: 2 }]);
});

test("given a glyph with no attack that tick (walk-in offset 0): no burn then, the first burn the next tick", (t) => {
  const { fight, burns, tick, arena } = fightAt(t, "blue", BLUE_FOCUS_2, OFF);
  tick(); // focus 2's tick 0: armed with the outgoing focus 1, its attack not until 3
  assert.equal(arena.position().offset, 0);
  assert.equal(fight.lastFocus, 1);
  assert.deepEqual(burns, [], "no burn on the arm-only tick");
  tick();
  assert.deepEqual(burns, [{ tick: 1, segment: BLUE_FOCUS_2, amount: 1 }]);
});

test("Weapon Freeze with no weapon in hand: the message, then the hit (local rev-243 recording)", (t) => {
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
