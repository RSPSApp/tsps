// Run after `yarn build`: node --test tests/eyes-of-glouphrie-mind-link.test.cjs
//
// Hazelmere's mind link, as four public rsprox.com recordings on normal worlds show it
// (docs/quests/eyes-of-glouphrie-mind-link.md). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { refusesTeleports, teleportsOutside } = require("./helpers/eyes-of-glouphrie-teleports.cjs");

const HAZELMERE = 13610, HE_STANDS = [2678, 3086, 1], AT = [2677, 3086, 1];
const QUEST = 2497, TEXT = (229 << 16) | 3, CONTINUE = (229 << 16) | 4;
const NPC_LINE = (231 << 16) | 6, PLAYER_LINE = (217 << 16) | 6;
const MUMBLE = "The mage starts to speak but all you hear is:", BLAH = "Blah. Blah, blah, blah, blah...blah!";
const C = "<col=000080>";
const STRANGE = `${C}You feel very strange - as if Hazelmere has started poking around<br>${C}in your head.`;
const LINKED = `${STRANGE} And yet everything seems a lot clearer.`;
const VOICE = `${C}You can hear Hazelmere's voice in your head, but he's not moving<br>${C}his lips. Very strange. You understand what he's saying though,<br>${C}which is a bonus.`;
const SENT = 2, MET = 3;

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2677, 3086]], { definitions: true });
});
after(h.teardown);

function actor(t, stage = SENT, magic = 46) {
  const f = h.actor(t, { stage, at: AT, done: ["grand_tree"] });
  const { MAGIC } = h.core.Skill;
  f.player.getSkillManager().setMaxLevels(MAGIC, magic);
  f.player.getSkillManager().setCurrentLevel(MAGIC, magic, false);
  f.npc = h.spawn(f, HAZELMERE, HE_STANDS);
  f.log = [];
  f.strings = new Map();
  const sender = f.player.getPacketSender();
  for (const [name, note] of [
    ["sendCameraMoveTo", (x, y, height, rates) => ["move", x, y, height, rates.rate]],
    ["sendCameraLookAt", (x, y, height, rates) => ["look", x, y, height, rates.rate]],
    ["sendCameraReset", () => ["reset"]],
    ["sendSound", (id) => ["sound", id]],
  ]) {
    const real = sender[name].bind(sender);
    sender[name] = (...args) => { f.log.push([f.tick, ...note(...args)]); return real(...args); };
  }
  const string = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => { f.strings.set(uid, text); return string(text, uid); };
  for (const [mobile, who] of [[f.player, "player"], [f.npc, "hazelmere"]]) {
    const animate = mobile.performAnimation.bind(mobile), graphic = mobile.performGraphic.bind(mobile);
    mobile.performAnimation = (animation) => { f.log.push([f.tick, who, animation.getId()]); return animate(animation); };
    mobile.performGraphic = (g) => { f.log.push([f.tick, `${who} graphic`, g?.id]); return graphic(g); };
  }
  return f;
}
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const text = (f) => h.shown(f)?.text;
/** Continues every line until the held box of the link is up; returns its tick. */
async function toLink(f) {
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).who, "StatementDialogue", "the mumbling is told in a box");
  assert.equal(text(f), MUMBLE);
  for (let i = 0; i < 40 && f.strings.get(TEXT) !== STRANGE; i++) await h.continueLine(f);
  assert.equal(f.strings.get(TEXT), STRANGE);
  assert.equal(f.strings.get(CONTINUE), "");
  return f.tick;
}
async function linked(f) {
  const start = await toLink(f);
  for (let i = 0; i < 20 && f.strings.get(TEXT) !== LINKED; i++) h.tick(f);
  assert.equal(f.strings.get(TEXT), LINKED);
  return start;
}

test("the link: the box, the camera, both animations and sixteen ticks", async (t) => {
  const f = actor(t);
  const start = await linked(f);
  assert.equal(f.tick - start, 16);
  assert.equal(f.strings.get(CONTINUE), "Click here to continue");
  assert.deepEqual(f.log.map(([tick, ...what]) => [tick - start, ...what]), [
    [0, "move", 2674, 3082, 600, 232], [0, "look", 2677, 3086, 90, 232], [0, "move", 2677, 3078, 600, 1], [0, "move", 2680, 3082, 600, 1],
    [2, "player", 4586], [2, "hazelmere graphic", 774], [2, "hazelmere", 4585], [2, "sound", 2939],
    [16, "reset"],
  ]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("eyeglo_quest is 9 from the link on, and after a login", async (t) => {
  const f = actor(t);
  assert.equal(varbit(f, QUEST), 5);
  await toLink(f);
  assert.equal(varbit(f, QUEST), 9);
  f.player.getPacketSender().sendVarbit(QUEST, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varbit(f, QUEST), 9);
});

test("what is thought is in live's colour, what is said aloud is not", async (t) => {
  const f = actor(t);
  await linked(f);
  await h.continueLine(f);
  assert.equal(f.strings.get(NPC_LINE), `${C}Hmph. Not bad for a human.`);
  await h.continueLine(f);
  assert.equal(f.strings.get(TEXT), VOICE);
  await h.continueLine(f);
  assert.equal(f.strings.get(PLAYER_LINE), "Weird! How are you doing this Hazelmere?");
  await h.continueLine(f);
  assert.match(f.strings.get(NPC_LINE), /^<col=000080>Old magicks beyond your skill human\./);
  assert.doesNotMatch(f.strings.get(NPC_LINE), /181682/);
  await h.continueLine(f);
  assert.match(f.strings.get(PLAYER_LINE), /^<col=000080>So how do I do this\./);
  await h.continueLine(f);
  assert.match(f.strings.get(PLAYER_LINE), /^<col=000080>dizzy\./, "and on the line's second page");
});

test("a broken-off story picks up at the link, as often as it is broken off", async (t) => {
  const f = actor(t);
  await linked(f);
  for (let again = 0; again < 2; again++) {
    await f.connection.dispatch([{ type: "interface_close" }]); // 458c9b60 leaves the box at ticks 1268, 1295 and 1321
    h.ticks(f, 2);
    assert.equal(h.shown(f), null);
    assert.equal(h.stage(f), SENT);
    f.said.length = 0;
    f.strings.clear();
    await linked(f);
    assert.deepEqual(f.said.map((line) => line.text).slice(0, 2), [MUMBLE, BLAH]);
    assert.ok(!f.said.some((line) => line.text === "Err, hello Hazelmere."), "not from the top");
  }
  await h.continueLine(f);
  assert.equal(f.strings.get(NPC_LINE), `${C}Hmph. Not bad for a human.`);
});

test("without 46 Magic the link fails with his line, and he starts from the top next time", async (t) => {
  const f = actor(t, SENT, 45);
  await toLink(f);
  for (let i = 0; i < 20 && !text(f); i++) h.tick(f);
  assert.match(text(f), /^\.\.\. ethereal link \.\.\. failed/);
  assert.equal(varbit(f, QUEST), 5);
  await h.continueLine(f);
  f.said.length = 0;
  await toLink(f);
  assert.ok(f.said.some((line) => line.text === "Err, hello Hazelmere."));
});

test("a walk click during the link does nothing", async (t) => {
  const f = actor(t);
  await toLink(f);
  h.ticks(f, 4);
  await f.connection.dispatch([{ type: "move", worldX: 2676, worldY: 3088, modifierFlags: 0 }]);
  h.ticks(f, 3);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], AT.slice(0, 2));
  for (let i = 0; i < 12 && f.strings.get(TEXT) !== LINKED; i++) h.tick(f);
  assert.equal(f.strings.get(TEXT), LINKED);
});

test("moved away, dead or logged out during the link, the player is let go on that tick, the camera with them", async (t) => {
  for (const cut of [
    (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)),
    (f) => f.player.setHitpoints(0),
    (f) => { h.core.World.getPlayers().remove(f.player); f.player.setRegistered(false); },
  ]) for (const wait of [1, 3, 12]) {
    const f = actor(t);
    await toLink(f);
    h.ticks(f, wait);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
    cut(f);
    h.tick(f);
    // The dead stay held by their own death.
    if (f.player.getHitpoints() > 0) assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `after ${wait} ticks`);
    const inWorld = f.player.isRegistered(), alive = f.player.getHitpoints() > 0;
    if (inWorld) assert.deepEqual(f.log.filter(([, what]) => what === "reset"), [[f.tick, "reset"]]);
    h.ticks(f, 20);
    if (inWorld && alive) assert.equal(f.log.filter(([, what]) => what === "reset").length, 1, "once"); // a respawn sends its own
    assert.ok(!f.said.some((line) => /everything seems a lot clearer/.test(line.text)), "the story does not go on");
  }
});

test("a tablet and a teleport spell are refused during the link, and work once it is over", async (t) => {
  const f = actor(t);
  await toLink(f);
  await refusesTeleports(f, h.tick);
  for (let i = 0; i < 20 && f.strings.get(TEXT) !== LINKED; i++) h.tick(f);
  assert.equal(f.strings.get(TEXT), LINKED);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 10);
  await teleportsOutside(f, h.tick);
});

test("asked again once he has given his disc, he links minds first", async (t) => {
  const f = actor(t, MET);
  await toLink(f);
  for (let i = 0; i < 20 && !text(f); i++) h.tick(f);
  assert.match(text(f), /^(<col=\w+>)?What do you want now\?/);
  assert.equal(varbit(f, QUEST), 15);
});
