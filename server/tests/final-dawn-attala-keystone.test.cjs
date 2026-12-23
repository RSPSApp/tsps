// The Final Dawn, stage 44: once Lucius and Chimalli are dead Attala and three guards stand in the keystone chamber until her
// talk is over (rsprox 232/3128 ticks 2050-2070, 237/1162 ticks 9437-9453). A talk cut short can be had again there.
// From server/: node --test tests/final-dawn-attala-keystone.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ENTRANCE = 56620, EXIT = 56622, PRISON_ENTRY = 51377, LUCIUS = 14363, CHIMALLI = 14362, SERVIUS_TEKLAN = 14309;
/** Each one's id, its form for the player at stage 44, and its tile. */
const GROUP = [[14340, 14339, 1363, 9516], [14356, 14357, 1361, 9518], [14358, 14359, 1363, 9518], [14360, 14361, 1365, 9518]];
const ARRIVAL = "As the cultist dies, Attala arrives in the chamber...";

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1362, 9513], [1375, 9537], [1373, 9664], [1345, 9590], [1236, 3105]], { definitions: true });
});
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
/** Somebody who logs in at `stage` on `tile`. */
function actor(t, stage, tile) {
  const f = h.actor(t, { stage, at: tile, done: ["the_heart_of_darkness", "perilous_moons"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
}
const own = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);
const click = (f, id, x, y) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
/** Who of the group stands there for the player, each on their tile and facing south. */
function present(f) {
  return GROUP.filter(([id, form, x, y]) => {
    const npc = own(f, id);
    if (!npc) return false;
    assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY(), npc.getContentId(f.player)], [x, y, form]);
    return true;
  }).length;
}
async function talkToAttala(f) {
  await f.connection.dispatch([{ type: "npc_option", index: own(f, 14340).getIndex(), clickType: 1 }]);
  for (let i = 0; i < 25 && !h.shown(f); i++) h.tick(f);
  return h.shown(f);
}
async function finish(f) {
  const lines = await h.converse(f, async () => {});
  assert.match(lines.at(-1), /Attala departs\./);
  h.ticks(f, 6);
  assert.equal(h.stage(f), 45);
  assert.equal(present(f), 0, "they leave when the talk is over");
}

test("the twins' fight ends with Attala and her guards in the chamber, and a talk cut short starts again at her first line", async (t) => {
  const f = actor(t, 43, [1375, 9538, 0]);
  h.ticks(f, 3);
  await click(f, ENTRANCE, 1375, 9537);
  h.ticks(f, 6);
  assert.equal(present(f), 0);
  for (const npc of [LUCIUS, CHIMALLI].map((id) => own(f, id))) {
    npc.getCombat().addDamage(f.player, npc.getHitpoints());
    npc.setHitpoints(0);
    h.ticks(f, 1);
  }
  for (let i = 0; i < 25 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, ARRIVAL);
  assert.equal(h.stage(f), 44);
  assert.deepEqual(at(f), [1362, 9511, 0]);
  assert.equal(present(f), 4);
  h.ticks(f, 6);
  assert.equal(h.shown(f)?.text, ARRIVAL, "the fade leaves the line up");
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^There you are/);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.equal(present(f), 4, "she waits");
  assert.match((await talkToAttala(f)).text, /^There you are/);
  await finish(f);
  assert.ok(own(f, SERVIUS_TEKLAN), "Servius waits in Tal Teklan");
});

test("a player at stage 44 can leave by the symbol, and comes back through the Ancient Prison to finish the talk", async (t) => {
  const f = actor(t, 44, [1363, 9512, 0]);
  h.ticks(f, 3);
  assert.equal(present(f), 4);
  assert.equal(own(f, SERVIUS_TEKLAN), undefined, "Servius is not in Tal Teklan yet");
  await click(f, EXIT, 1362, 9521);
  h.ticks(f, 16);
  assert.deepEqual(at(f), [1375, 9538, 0]);
  f.player.moveTo(new h.core.Location(1373, 9666, 0));
  h.ticks(f, 3);
  await click(f, PRISON_ENTRY, 1373, 9664);
  h.ticks(f, 12);
  assert.ok(at(f)[1] < 9600, `into the prison: ${at(f)}`);
  for (let i = 0; i < 12 && at(f)[0] !== 1362; i++) {
    await click(f, ENTRANCE, 1375, 9537);
    h.ticks(f, 30);
  }
  assert.deepEqual(at(f), [1362, 9511, 0]);
  assert.match((await talkToAttala(f)).text, /^There you are/);
  await finish(f);
});

test("the group is there at stage 44 only, and the symbol is no way out of the fight", async (t) => {
  for (const stage of [41, 43, 45, 46, 68]) {
    const f = actor(t, stage, [1363, 9512, 0]);
    h.ticks(f, 3);
    assert.equal(present(f), 0, `at ${stage}`);
    if (stage !== 43) continue;
    await click(f, EXIT, 1362, 9521);
    h.ticks(f, 12);
    assert.ok(at(f)[1] < 9526, "still in the chamber");
  }
});
