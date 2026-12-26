// Run after `yarn build`: node --test tests/twilights-promise-scroll.test.cjs
//
// Twilight's Promise's completion scroll at both of its endings, as the public recordings in
// docs/quests/twilights-promise/README.md show it (for example rsprox.com 7c529e18 tick 2746). Real packets, plugins,
// cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const ITZLA_ROOT = 13379, TILE = [1454, 3173, 0];
const SCROLL = 153, MODEL = (SCROLL << 16) | 5, FIRST_LINE = 9;
const CREST = 28973, JINGLE = 154, SHARED_JINGLE = 238;
let core;

before(async () => {
  h.key = "twilights_promise";
  await h.setup([TILE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

/** The Prince's last talk (stage 48), read until the quest completes. */
async function complete(t, level) {
  const f = h.actor(t, { stage: 48, at: [1453, 3173, 0], done: ["children_of_the_sun"] });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player }); // the varbits that show the stage's NPCs
  for (const skill of [core.Skill.MINING, core.Skill.THIEVING, core.Skill.SLAYER, core.Skill.AGILITY]) {
    f.player.getSkillManager().setMaxLevels(skill, level);
    f.player.getSkillManager().setCurrentLevel(skill, level, false);
  }
  const sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendJingle", "sendInterfacePosition"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return send(...args); };
  }
  await h.talk(f, h.spawn(f, ITZLA_ROOT, TILE));
  for (let i = 0; i < 30 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  if (h.shown(f)) await h.choose(f, "No.");
  for (let i = 0; i < 30 && h.shown(f); i++) await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 50);
  return { f, sent };
}

for (const [ending, level] of [["below The Heart of Darkness's requirements", 1], ["meeting them", 70]]) {
  test(`the scroll and its jingle, ${ending}`, async (t) => {
    const { f, sent } = await complete(t, level);
    assert.deepEqual(sent.filter(([name, id]) => name === "sendJingle" && [JINGLE, SHARED_JINGLE].includes(id)), [["sendJingle", JINGLE, 5869]]);
    assert.deepEqual(sent.filter(([name, uid]) => name === "sendInterfacePosition" && uid === MODEL).map(([, , ...at]) => at), [[78, 128]]);
    assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === MODEL).map(({ args }) => args.slice(1)), [[CREST, 400]]);
    const lines = f.calls.filter(({ name, args }) => name === "sendString" && args[1] >> 16 === SCROLL
      && (args[1] & 0xffff) >= FIRST_LINE && (args[1] & 0xffff) < FIRST_LINE + 7).map(({ args }) => args[0]);
    assert.deepEqual(lines, ["1 Quest Point", "Ability to use Quetzals", "Civitas illa Fortis Teleport", "3,000 Thieving XP", "", "", ""]);
  });
}
