// The Final Dawn: "I'll make my own way there." and then going to Cam Torum. The Queen's group waits at the gate, as the
// cache's forms 14257-14262 show at stages 26 and 27, and talking to her or Servius starts the meeting with Katlo.
// Stages 26, 27 and 28 and the two tiles are rsprox 232/3128 ticks 1223, 1228, 1290 and 1292.
// From server/: node --test tests/final-dawn-own-way.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DECLINE = "I'll make my own way there.", ACCEPT = "Yes, let's go.";
const GATE_QUEEN = 14261, GATE_SERVIUS = 14262, BASEMENT_QUEEN = 14251, CUTSCENE_QUEEN = 14290;
const GROUP = [14257, 14258, 14259, 14260, GATE_QUEEN, GATE_SERVIUS];
const KATLO_FIRST = /^Zyanyi Arkan\. What an unexpected surprise\./;
const BASEMENT = [1650, 9493, 0];
const TRAPDOOR = 56512, STAIRS = 56511;

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1650, 9493], [1650, 3093], [1436, 3129], [1440, 9525]], { definitions: true });
});
after(() => h.teardown());

const own = (f, id) => {
  for (const npc of h.core.World.getNpcs()) {
    if (npc?.getId?.() === id && (npc.__questSceneOwner === f.player || npc.getOwner?.() === f.player)) return npc;
  }
  return undefined;
};
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const move = (f, x, y, z) => { f.player.moveTo(new h.core.Location(x, y, z)); h.ticks(f, 3); };
const login = (f) => { h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); h.ticks(f, 3); };
const actor = (t, stage, tile = BASEMENT) =>
  h.actor(t, { stage, at: tile, done: ["the_heart_of_darkness", "perilous_moons"] });

/** The arrival in Cam Torum plays (final-dawn-cam-torum-arrival.test.cjs) until Katlo speaks. */
function hearKatlo(f) {
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", KATLO_FIRST);
}

/** Clicks on until `stop`, or until a menu opens. */
async function read(f, stop = () => false) {
  for (let i = 0; i < 400 && !stop(); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") return;
    if (line) await h.continueLine(f);
    else h.tick(f);
  }
}

/** Hears the interrogation out from its login resume, and declines the trip. */
async function decline(t) {
  const f = actor(t, 25);
  login(f);
  await read(f);
  assert.equal(h.stage(f), 26, "the offer's menu is stage 26");
  await h.converse(f, async () => {}, [DECLINE]);
  h.ticks(f, 3);
  return f;
}

for (const [name, id] of [["Queen Zyanyi", GATE_QUEEN], ["Servius", GATE_SERVIUS]]) {
  test(`a player who makes their own way goes on from ${name} at Cam Torum's gate`, async (t) => {
    const f = await decline(t);
    move(f, 1435, 3126, 0);
    await h.clickObject(f, 51375, [1435, 3129]);
    h.ticks(f, 12);
    assert.deepEqual(at(f), [1439, 9509, 1]);
    for (const member of GROUP) assert.ok(own(f, member), `${member} waits at the gate`);
    await h.talk(f, own(f, id));
    hearKatlo(f);
    assert.equal(h.stage(f), 27);
    await read(f, () => h.stage(f) === 28);
    assert.equal(h.stage(f), 28);
    h.ticks(f, 4);
    assert.deepEqual(at(f), [1440, 9525, 1]);
    for (const member of GROUP) assert.ok(!own(f, member), `${member} has gone in`);
  });
}

test("after a look at Cam Torum the Queen in the basement still takes them", async (t) => {
  const f = await decline(t);
  move(f, 1440, 9548, 1);
  assert.equal(h.stage(f), 26);
  move(f, ...BASEMENT);
  await h.talk(f, own(f, BASEMENT_QUEEN));
  await read(f);
  await h.choose(f, ACCEPT);
  await read(f, () => h.stage(f) === 27);
  hearKatlo(f);
});

test("a meeting with Katlo that was cut short starts again from the Queen, also after a login", async (t) => {
  const f = actor(t, 27, [1440, 9519, 1]);
  login(f);
  assert.equal(h.shown(f), null);
  await h.talk(f, own(f, GATE_QUEEN));
  hearKatlo(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.equal(h.stage(f), 27);
  assert.deepEqual(at(f), [1440, 9519, 1]);
  await h.talk(f, own(f, GATE_SERVIUS));
  hearKatlo(f);
});

test("a login in the basement after the offer finds them waiting, without the cutscene again", async (t) => {
  const f = actor(t, 26);
  login(f);
  h.ticks(f, 6);
  assert.ok(own(f, BASEMENT_QUEEN));
  assert.ok(!own(f, CUTSCENE_QUEEN));
  assert.equal(h.shown(f), null);
});

test("an older save at 25 outside the basement finds the group at the gate", (t) => {
  const f = actor(t, 25, [1440, 9548, 1]);
  assert.ok(!own(f, GATE_QUEEN));
  login(f);
  assert.equal(h.stage(f), 26);
  assert.ok(own(f, GATE_QUEEN));
});

/** Closes the chat as a walk click does; the controls come back. */
function walkOff(f) {
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
}
async function climbOut(f) {
  move(f, 1644, 9493, 0);
  await h.clickObject(f, STAIRS, [1641, 9492]);
  h.ticks(f, 4);
  assert.deepEqual(at(f), [1644, 3092, 0]);
}
function die(f) {
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 14);
  assert.ok(f.player.getHitpoints() > 0);
}
function relog(f) {
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  login(f);
}
const WAYS_OUT = [
  ["on foot", climbOut],
  ["by teleport", (f) => move(f, 1440, 9548, 1)],
  ["by death", die],
];

for (const [name, leave] of [...WAYS_OUT, ["by logout", relog],
  ["by teleport and a logout at once", (f) => { f.player.moveTo(new h.core.Location(1440, 9548, 1)); relog(f); }]]) {
  test(`a player who walks off before the offer and leaves ${name} finds the group at the gate`, async (t) => {
    const f = actor(t, 25);
    login(f);
    await read(f, () => own(f, BASEMENT_QUEEN) && h.shown(f));
    walkOff(f);
    assert.equal(h.stage(f), 25);
    assert.ok(!own(f, GATE_QUEEN));
    await leave(f);
    assert.equal(h.stage(f), 26);
    for (const member of GROUP) assert.ok(own(f, member), `${member} waits at the gate`);
    move(f, 1440, 9515, 1);
    await h.talk(f, own(f, GATE_QUEEN));
    for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
    assert.match(h.shown(f).text, KATLO_FIRST);
  });
}

for (const [name, leave] of WAYS_OUT) {
  test(`a player who leaves ${name} during the interrogation has it before them still, also after a login`, async (t) => {
    const f = actor(t, 25);
    login(f);
    const first = h.shown(f).text;
    walkOff(f);
    assert.ok(own(f, CUTSCENE_QUEEN));
    await leave(f);
    relog(f);
    assert.ok(!own(f, GATE_QUEEN), "nobody waits at the gate yet");
    move(f, 1644, 3092, 0);
    await h.clickObject(f, TRAPDOOR, [1643, 3092]);
    h.ticks(f, 4);
    assert.deepEqual(at(f), BASEMENT);
    assert.equal(h.shown(f).text, first);
    await read(f);
    assert.equal(h.stage(f), 26);
  });
}

test("a logout during the interrogation plays it again", (t) => {
  const f = actor(t, 25);
  login(f);
  const first = h.shown(f).text;
  relog(f);
  assert.equal(h.stage(f), 25);
  assert.equal(h.shown(f).text, first);
  assert.ok(!own(f, GATE_QUEEN));
});
