// Run after `yarn build`: node --test tests/children-of-the-sun-scroll.test.cjs
//
// Children of the Sun's reward scroll as live sends it at the end of Tobyn's last talk: the public recordings and their
// completion ticks are in docs/quests/children-of-the-sun/README.md. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const ROOF = [3203, 3474, 2];
const SCROLL = 153, MODEL = (SCROLL << 16) | 5, FIRST_LINE = 9;
const COOKED_CHICKEN = 2140;
let core;

before(async () => {
  h.key = "children_of_the_sun";
  await h.setup([ROOF], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

test("the jingle, the chicken on the scroll and its two lines, once", async (t) => {
  const f = h.actor(t, { stage: 22, at: ROOF, done: [], attributes: { "children-of-the-sun:schema": 2 } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendJingle", "sendInterfacePosition"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return send(...args); };
  }
  const tobyn = [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getId() === core.NpcIdentifiers.SERGEANT_TOBYN);
  await h.talk(f, tobyn);
  for (let i = 0; i < 20 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(h.quest().isComplete(f.player), true);
  assert.deepEqual(sent.filter(([name]) => name === "sendJingle"), [["sendJingle", 152, 6325]]);
  assert.deepEqual(sent.filter(([name, uid]) => name === "sendInterfacePosition" && uid === MODEL).map(([, , ...at]) => at), [[78, 128]]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === MODEL)
    .map(({ args }) => args.slice(1)), [[COOKED_CHICKEN, 400]]);
  const lines = f.calls.filter(({ name, args }) => name === "sendString" && args[1] >> 16 === SCROLL
    && (args[1] & 0xffff) >= FIRST_LINE && (args[1] & 0xffff) < FIRST_LINE + 7).map(({ args }) => args[0]);
  assert.deepEqual(lines, ["1 Quest Point", "Access to Varlamore", "", "", "", "", ""]);
});
