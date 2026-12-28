// Run after `yarn build`: node --test tests/jungle-potion-completion.test.cjs
// Jungle Potion's completion tick against five rsprox.com recordings (revisions 242 and 243, normal worlds), which
// agree: the jingle, the scroll's marrentill and the ten villagers back in Tai Bwo Wannai. Ticks are
// f1b344438d2e40c9aff4ee9d2567d0bd's. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TRUFITUS = 4625;
const LESSON = "Trufitus shows you some techniques in Herblore.";
const SCROLL_MODEL = (153 << 16) | 5;
/** chat_sharimika to chat_rion, three bits each of varp 534, 0 -> 153391689 at t2589: each 0 -> 1. */
const VILLAGERS = [892, 893, 894, 895, 896, 897, 898, 899, 900, 901];
const HIDDEN = Array(10).fill(0);
const BACK = Array(10).fill(1);
let I;

before(async () => {
  h.key = "jungle_potion";
  await h.setup([[2809, 3086]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, stage, attributes = {}) {
  const f = h.actor(t, { stage, at: [2809, 3085, 0], done: ["druidic_ritual"], items: [I.ROGUES_PURSE], attributes });
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendJingle", "sendInterfacePosition"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push([f.tick, name, ...args]); return original(...args); };
  }
  return f;
}
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
/** The villagers' varbits as the client was last sent them. */
const villagers = (f) => VILLAGERS.map((id) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === id).at(-1)?.args[1]);

async function toLesson(f) {
  await h.talk(f, h.spawn(f, TRUFITUS, [2809, 3086, 0]));
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (line?.text.startsWith(LESSON)) return;
    if (line?.who === "menu") await h.choose(f, "Of course!");
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail("no lesson");
}

test("the villagers are hidden until the quest completes, then all back on that tick (t2585-2589)", async (t) => {
  const f = actor(t, 10);
  login(f);
  assert.deepEqual(villagers(f), HIDDEN, "at login");
  await toLesson(f);
  h.ticks(f, 3);
  assert.deepEqual(villagers(f), HIDDEN, "while the lesson is up (t2585)");
  await h.continueLine(f);
  assert.equal(h.stage(f), 12);
  assert.deepEqual(villagers(f), BACK, "t2589");
});

test("the jingle is 153, once, and the scroll's marrentill has zoom 400 at 78,128 (t2589)", async (t) => {
  const f = actor(t, 10);
  await toLesson(f);
  assert.deepEqual(f.sent, []);
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.deepEqual(f.sent.map(([, ...call]) => call), [["sendJingle", 153, 9955], ["sendInterfacePosition", SCROLL_MODEL, 78, 128]]);
  assert.equal(f.sent[0][0], f.sent[1][0], "one tick");
  const model = f.calls.filter((call) => call.name === "sendItemOnInterfaces" && call.args[0] === SCROLL_MODEL);
  assert.deepEqual(model.map((call) => call.args.slice(1)), [[I.MARRENTILL, 400]]);
  assert.equal(f.player.getInterfaceId(), 153);
});

test("leaving the lesson by a teleport, a death or a logout keeps the villagers hidden", async (t) => {
  for (const leave of [
    (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)) || f.player.getPacketSender().sendInterfaceRemoval(),
    (f) => f.player.appendDeath(),
    (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
  ]) {
    const f = actor(t, 10);
    login(f);
    await toLesson(f);
    leave(f);
    h.ticks(f, 8);
    assert.equal(h.stage(f), 11);
    assert.deepEqual(villagers(f), HIDDEN);
    login(f);
    assert.deepEqual(villagers(f), HIDDEN, "and at the next login");
  }
});

test("a player who has completed it keeps the villagers, and a claimed villager's cooldown, at login", async (t) => {
  for (const stage of [12, 13]) {
    const f = actor(t, stage);
    login(f);
    assert.deepEqual(villagers(f), BACK, `stage ${stage}`);
  }
  const f = actor(t, 13, { "tai-bwo-wannai-cleanup:cooldowns": { Murcaily: 5 } });
  login(f);
  assert.deepEqual(villagers(f), BACK.with(8, 5));
});

test("a completion without a scroll (a quest pack's) brings them back too; another quest's does not", async (t) => {
  const f = actor(t, 5);
  login(f);
  h.quest("sheep_shearer").complete(f.player, { scroll: false });
  assert.deepEqual(villagers(f), HIDDEN);
  h.quest().complete(f.player, { scroll: false });
  assert.deepEqual(villagers(f), BACK);
});
