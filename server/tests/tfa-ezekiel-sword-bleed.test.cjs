// Run after `yarn build`: node --test tests/tfa-ezekiel-sword-bleed.test.cjs
//
// Ezekiel's flying swords start a bleed (#8060). Wiki (The Fractured Archive/Strategies): they "swing forward, dealing up
// to 55 damage and inflicting a bleed starting at 2 damage". Two real players in Ezekiel's room with every plugin loaded;
// the sword's lane is set so that one stands in it. The hits' timing is the shared bleed's (tests/bleed.test.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
const START = "You have started bleeding!";
const BLEED_SPLAT = 67;
let core, Parties, Raid, Shared;

before(async () => {
  await h.setup([GUARDIAN_AT, [4062, 5536]]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
  Shared = require(`${TFA}/Shared.FracturedArchive`);
});
after(() => h.teardown());

function ticks(all, count) {
  for (let i = 0; i < count; i++) {
    for (const f of all) f.connection.processTurnPackets();
    core.World.process();
  }
}

test("a sword that goes through a player starts a bleed of 2 a hit; one standing clear of its lane has none", (t) => {
  const all = [0, 1].map(() => {
    const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
    for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
    f.player.setRegistered(true);
    return f;
  });
  const [hit, clear] = all.map((f) => f.player);
  const party = Parties.create(hit);
  party.members.push(clear);
  const raid = Raid.begin(hit);
  t.after(() => raid.dispose());
  for (const player of [hit, clear]) raid.enter(player);
  ticks(all, 10);
  raid.challengeStarted();
  raid.section = 1;
  raid.path[1] = "east";
  for (const player of [hit, clear]) raid.moveTo(player, "EZEKIEL");
  ticks(all, 8);

  const messages = new Map([[hit, []], [clear, []]]);
  const splats = new Map([[hit, []], [clear, []]]);
  for (const player of [hit, clear]) {
    t.mock.method(player, "sendMessage", (text) => messages.get(player).push(String(text)));
    const add = player.addTickHit.bind(player);
    t.mock.method(player, "addTickHit", (damage) => { splats.get(player).push([damage.getSplatType(true), damage.getDamage()]); add(damage); });
  }
  const room = raid.room;
  t.mock.method(room, "fighters", () => [hit, clear]);
  t.mock.method(room, "later", () => {});
  const from = Shared.standingOn(hit);
  clear.setLocation(new core.Location(from.x + 6, from.y, clear.getLocation().getZ()));
  const sword = { removeHeadbar() {}, exactMove() {}, fade() {} };
  room.fly(sword, { side: "N", tile: { x: from.x - 1, y: from.y + 6, z: 0 }, charge: 0 });

  assert.ok(splats.get(hit).length === 1 && splats.get(hit)[0][1] > 0, "control: the sword hurt the one in its lane");
  assert.ok(messages.get(hit).some((text) => text.includes(START)));
  ticks(all, 20);
  const bled = (player) => splats.get(player).filter(([splat]) => splat === BLEED_SPLAT).map(([, damage]) => damage);
  assert.deepEqual(bled(hit), [2, 2, 2]);
  assert.deepEqual(bled(clear), []);
  assert.ok(!messages.get(clear).some((text) => text.includes(START)));
});
