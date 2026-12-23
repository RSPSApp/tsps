// Run after `yarn build`: node --test tests/lost-city-shamus.test.cjs
// Lost City: Shamus's last box and when he leaves, against rsprox.com recordings (normal worlds): 577cff7c (box t2085,
// continued and gone t2088; also 4f8a1d72 t3676/t3679 and f6804888 t499/t502), f4478f73 (box t175, closed by the quest list t179, talked to again t182) and f5656a49
// (out t279, gone t379 with the box still open). Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TREE = 2409;
const TREE_TILE = [3138, 3212];
const SHAMUS = 1162;
const BOX = "The leprechaun magically disappears.";
const HOW = "How does it fit in a shed then?";
const SEEN = "I've been in that shed, I didn't see a city.";
const LIFETIME = 100;
let core;

before(async () => {
  h.key = "lost_city";
  await h.setup([TREE_TILE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const shamus = (f) => [...core.World.getNpcs()].find((npc) => npc?.getId?.() === SHAMUS && npc.isRegistered());

async function flushOut(t, stage) {
  const f = h.actor(t, { stage, at: [3140, 3212, 0], done: [], items: [core.ItemIdentifiers.BRONZE_AXE] });
  h.ticks(f, 4); // a fresh login is busy for its first ticks
  await f.connection.dispatch([{ type: "object_option", id: TREE, x: TREE_TILE[0], y: TREE_TILE[1], clickType: 1 }]);
  for (let i = 0; i < 10 && !shamus(f); i++) h.tick(f);
  f.npc = shamus(f);
  assert.ok(f.npc, "Shamus is out");
  f.out = f.tick;
  return f;
}

/** Talks to Shamus and continues up to his last box, leaving it open. */
async function toBox(f, pick) {
  await h.talk(f, f.npc);
  for (let i = 0; i < 30; i++) {
    const line = h.shown(f);
    assert.ok(line, `the talk stopped at ${JSON.stringify(f.said.at(-1))}`);
    if (line.text === BOX) return line;
    if (line.who === "menu") await h.choose(f, pick);
    else await h.continueLine(f);
  }
  assert.fail("no box");
}

test("his directions end in live's box, which comes with stage 2 and takes him away once continued", async (t) => {
  for (const pick of [HOW, SEEN]) {
    const f = await flushOut(t, 1);
    const box = await toBox(f, pick);
    assert.equal(box.who, "StatementDialogue");
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, "the client is sent the message box");
    assert.ok(f.calls.some(({ tick, name, args }) => tick === f.tick && name === "sendConfig" && args[0] === 147 && args[1] === 2),
      "the stage is sent on the box's tick");
    assert.equal(f.npc.isRegistered(), true, "he stands there while the box is up");
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
    assert.equal(f.npc.isRegistered(), false, "gone with the Continue");
    assert.equal(h.stage(f), 2);
  }
});

test("his other talks end in the same box and leave the stage alone", async (t) => {
  for (const [stage, pick] of [[0], [2, "I'm not sure."], [2, "How do I get to Zanaris again?"], [6, "I'm not sure."]]) {
    const f = await flushOut(t, stage);
    assert.equal((await toBox(f, pick)).who, "StatementDialogue");
    assert.equal(h.stage(f), stage);
    assert.equal(f.npc.isRegistered(), true);
    await h.continueLine(f);
    assert.equal(f.npc.isRegistered(), false);
  }
});

test("walking off from the box leaves him to be talked to again, until his 100 ticks are over", async (t) => {
  const f = await flushOut(t, 1);
  await toBox(f, SEEN);
  await f.connection.dispatch([{ type: "move", worldX: 3140, worldY: 3214, modifierFlags: 0, run: false }]);
  h.ticks(f, 4);
  assert.equal(h.shown(f), null, "walking closes the box");
  assert.equal(f.npc.isRegistered(), true);
  await h.talk(f, f.npc);
  assert.match(h.shown(f)?.text ?? "", /^Ay yer big elephant!/);
  await h.continueLine(f);
  assert.equal(h.shown(f).who, "menu", "the talk after his directions");
  h.ticks(f, f.out + LIFETIME - 1 - f.tick);
  assert.equal(f.npc.isRegistered(), true);
  h.ticks(f, 2);
  assert.equal(f.npc.isRegistered(), false);
});

test("the box outlives him: continuing it later does nothing more", async (t) => {
  const f = await flushOut(t, 1);
  await toBox(f, SEEN);
  h.ticks(f, f.out + LIFETIME + 2 - f.tick);
  assert.equal(f.npc.isRegistered(), false);
  assert.equal(h.shown(f)?.text, BOX);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 2);
});

test("two Continues in one tick, a teleport, a death or a logout at the box break nothing", async (t) => {
  const twice = await flushOut(t, 1);
  await toBox(twice, HOW);
  const cont = { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 };
  await twice.connection.dispatch([cont, cont]);
  h.ticks(twice, 2);
  assert.equal(twice.npc.isRegistered(), false);
  assert.equal(h.stage(twice), 2);

  for (const leave of [
    (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
    (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
    (f) => f.player.appendDeath(),
  ]) {
    const f = await flushOut(t, 1);
    await toBox(f, HOW);
    leave(f);
    h.ticks(f, 8);
    assert.equal(h.stage(f), 2, "his directions were given");
    h.ticks(f, Math.max(0, f.out + LIFETIME + 2 - f.tick));
    assert.equal(f.npc.isRegistered(), false, "and he still leaves in his time");
  }

  const gone = await flushOut(t, 1);
  await toBox(gone, HOW);
  h.PM.emitPlayerLogout({ player: gone.player, username: gone.player.getUsername() });
  assert.equal(gone.npc.isRegistered(), false, "a logout takes him along");
});
