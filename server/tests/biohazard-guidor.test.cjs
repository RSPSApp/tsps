// Run after `yarn build`: node --test tests/biohazard-guidor.test.cjs
//
// Guidor's test and Julie's request happen as they are said, as public rsprox.com recordings on normal worlds show
// (3dbbd0ed20244e8bbb768da411822849 t1453-1526, a8eb6d7663f545469af0d2609e8a32c1 t1605-1709). Real packets, every
// plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PLAYER_AT = [3283, 3381, 0], GUIDOR_AT = [3284, 3381, 0];
const PLAGUE = "I've come to ask your assistance in stopping a plague.";
const RESULT = /^This result can only mean one thing/, BEFORE_RESULT = "So what about the plague?";
let I, N, THINGS;

before(async () => {
  h.key = "biohazard";
  await h.setup([[3283, 3381]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N } = h.core);
  THINGS = [I.PLAGUE_SAMPLE, I.ETHENEA, I.LIQUID_HONEY, I.SULPHURIC_BROLINE, I.TOUCH_PAPER];
});
after(() => h.teardown());

function visit(t, { items = THINGS, gown = true, at = PLAYER_AT } = {}) {
  const f = h.actor(t, { at, stage: 12, done: ["plague_city"], items });
  if (gown) {
    f.player.getEquipment().setItem(h.core.Equipment.BODY_SLOT, new h.core.Item(I.PRIEST_GOWN, 1));
    f.player.getEquipment().setItem(h.core.Equipment.LEG_SLOT, new h.core.Item(I.PRIEST_GOWN_3, 1));
  }
  return { f, guidor: h.spawn(f, N.GUIDOR, GUIDOR_AT) };
}
const carried = (f) => THINGS.filter((id) => f.player.getInventory().getAmount(id) === 1).length;

/** Plays the talk until a line matches, or to its end. */
async function play(f, npc, match, seen = () => {}) {
  await h.talk(f, npc);
  for (let i = 0; i < 40 && h.shown(f); i++) {
    const { who, text } = h.shown(f);
    if (match?.test(text)) return true;
    seen(text);
    if (who === "menu") await h.choose(f, PLAGUE); else await h.continueLine(f);
  }
  return false;
}

test("Guidor takes the five things, and the stage moves, as he says there is no plague", async (t) => {
  const { f, guidor } = visit(t);
  assert.equal(await play(f, guidor, RESULT, (text) => assert.deepEqual([h.stage(f), carried(f)], [12, 5], text)), true);
  assert.deepEqual([h.stage(f), carried(f)], [14, 0]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Well this is worrying. I'd better go and tell Elena right away.");
});

test("a player who leaves before that line keeps everything", async (t) => {
  const teleport = (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); h.ticks(f, 6); };
  for (const [name, leave] of [
    ["walking off", (f) => h.dispatch(f, { type: "move", worldX: 3283, worldY: 3380, modifierFlags: 0 })],
    ["a teleport", teleport],
  ]) {
    const { f, guidor } = visit(t);
    assert.equal(await play(f, guidor, new RegExp(BEFORE_RESULT.replace("?", "\\?"))), true);
    await leave(f);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.deepEqual([h.stage(f), carried(f)], [12, 5], name);
  }
});

test("one of the five gone after he was asked: nothing is taken, and the stage stays", async (t) => {
  for (const [stop, gone, says] of [
    [/^So what about the plague\?$/, I.TOUCH_PAPER, undefined], // he had looked for them already, so the talk ends
    [/^Indeed!$/, I.ETHENEA, "Look, I need all three reagents to test the plague sample. Come back when you've got them."],
  ]) {
    const { f, guidor } = visit(t);
    assert.equal(await play(f, guidor, stop), true);
    f.player.getInventory().deleteNumber(gone, 1);
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, says, String(stop));
    h.ticks(f, 2);
    assert.deepEqual([h.stage(f), carried(f)], [12, 4]);
  }
});

test("Julie's request counts once she has made it", async (t) => {
  const { f } = visit(t, { gown: false, at: [3281, 3382, 0] });
  const met = () => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 9105 && c.args[1] === 1).length;
  await h.clickObject(f, 2032, [3282, 3382]);
  assert.match(h.shown(f).text, /^Please leave my husband alone/);
  assert.equal(met(), 0);
  await h.continueLine(f);
  assert.equal(met(), 0);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Thank you, but I just want him to see a priest.");
  assert.equal(met(), 1);
});

// 3dbbd0ed t1451-1453: the open leaf and its sound as the player steps in, and the door shut two ticks later.
test("in the gown his bedroom door lets the player through and shuts behind them", async (t) => {
  const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
  const door = (id, x) => h.core.MapObjects.get(id, new h.core.Location(x, 3382, 0));
  for (const [name, from, to, gown] of [["in", 3282, 3283, true], ["out", 3283, 3282, true], ["out without the gown", 3283, 3282, false]]) {
    const { f } = visit(t, { gown, at: [from, 3382, 0] });
    await h.dispatch(f, { type: "object_option", id: 2032, x: 3282, y: 3382, clickType: 1 });
    for (let i = 0; i < 4 && !door(2033, 3283); i++) h.tick(f);
    assert.equal(h.shown(f), null, name);
    assert.ok(door(2033, 3283) && !door(2032, 3282), `${name}: open`);
    assert.equal(f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === 62).length, 1, name);
    h.ticks(f, 1);
    assert.deepEqual(at(f), [to, 3382], name);
    h.ticks(f, 2);
    assert.ok(door(2032, 3282) && !door(2033, 3283), `${name}: shut`);
  }
});

test("without the gown nobody gets in", async (t) => {
  for (const stage of [10, 12, 14]) {
    const { f } = visit(t, { gown: false, at: [3282, 3382, 0] });
    h.quest().setStage(f.player, stage);
    await h.clickObject(f, 2032, [3282, 3382]);
    assert.ok(h.shown(f), String(stage));
    h.ticks(f, 3);
    assert.equal(f.player.getLocation().getX(), 3282);
  }
});
