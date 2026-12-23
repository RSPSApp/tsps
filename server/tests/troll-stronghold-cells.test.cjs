// Run after `yarn build`: node --test tests/troll-stronghold-cells.test.cjs
//
// Freeing Godric and Mad Eadgar, against the four public rsprox.com recordings of the quest
// (docs/quests/troll-stronghold/README.md). Godric: ddea51bff7a64971af5b0ad9cd810bb4 t1191, eccb0e8991794333b2b680e655c7bfc1
// t1301, 13e499ba511e42998cd4ae7c54da083c t8196, 6246aaf50a0b49e09046af97d38ae021 t22878; Eadgar: t1090, t1196, t8203, t22885.
// Real packets, every plugin; the player and NPC views and loc packets are the ones the session is given to send.
// The thanks' chat head plays animation 589 here and 567 at all eight of those ticks: the quest's chat-heads branch has it.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const GODRIC = { npc: 4119, home: [2827, 10077], door: 3767, leaf: 3768, y: 10078, key: "CELL_KEY_1", line: "Thank you, my friend.", name: "Godric" };
const EADGAR = { npc: 4118, home: [2829, 10083], door: 3765, leaf: 3766, y: 10082, key: "CELL_KEY_2", line: "Thanks! I'm off back home!", name: "Eadgar" };
const DOOR_X = 2832, INVISWALL = 38848, UNLOCK_SOUND = 1631;
const QUEST_VARP = 317, EADGAR_VARBIT = 0;
const CORRIDOR_END = [[2834, 10061], [2833, 10060], [2832, 10059]];
const RETURN_TICKS = 59;
let core;

before(async () => {
  h.key = "troll_stronghold";
  await h.setup([[DOOR_X, GODRIC.y], [DOOR_X, 10059]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

/** A tick in World's order, with the prisoners' own wandering. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    for (const other of f.others) other.connection.processTurnPackets();
    f.connection.processTurnPackets();
    for (const npc of f.npcs) {
      npc.getMovementCoordinator().process();
      npc.getMovementQueue().process();
    }
    for (const one of [...f.others, f]) {
      one.player.getMovementQueue().beginCycle();
      one.player.getMovementQueue().process();
      core.TaskManager.processWalkTo(one.player.getIndex());
      AreaManager.process(one.player);
      core.World.updateLocalNpcs(one.player, f.npcs);
      one.player.getSession().flushClient(core.World.processCycle);
    }
    for (const one of [...f.others, f]) one.player.resetUpdating();
    for (const npc of f.npcs) npc.resetUpdating();
  }
}
const at = (npc) => [npc.getLocation().getX(), npc.getLocation().getY()];
const unlock = (f, who) => f.connection.dispatch([{ type: "object_option", id: who.door, x: DOOR_X, y: who.y, clickType: 1 }]);
/** The chat's own lines; the thanks go to the client as dialogue lines too. */
const lines = (f) => f.messages.filter(({ type }) => type === undefined).map(({ tick: when, text }) => [when, text]);
/** To where the whole way out is in view. */
const standBack = (f) => f.player.moveTo(new core.Location(2830, 10071, 0));
const sent = (f, name, id) => f.calls.filter((call) => call.name === name && call.args[0] === id).map((call) => [call.tick, call.args[1]]);
const sounds = (f) => f.calls.filter(({ name }) => name === "sendSoundEffect").map(({ tick: when, args }) => [when, args[0]]);
const walls = (x, y) => (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 0)) ?? [])
  .filter((object) => object.getType() === 0).map((object) => object.getId());
/** What the client was told of the NPC each tick, [tick, x, y], from its view in the NPC sync. */
const seen = (f, npc) => f.views.filter((view) => view.index === npc.getIndex());
const moves = (f, npc) => seen(f, npc).filter(({ jump }) => jump === false).map(({ when, x, y }) => [when, x, y]);

/** Every turn the client is sent for its own player, [tick, angle]. */
function watchTurns(f, one) {
  one.turns = [];
  const session = one.player.getSession(), view = session.createPlayerView.bind(session);
  session.createPlayerView = (player, ...rest) => {
    const made = view(player, ...rest);
    if (player === one.player && made.faceDirection !== undefined) one.turns.push([f.tick, made.faceDirection]);
    return made;
  };
}
/** The client's angle from the player to a tile: 0 south, 512 west. */
const angleTo = (f, [x, y]) => (Math.atan2(f.player.getLocation().getX() - x, f.player.getLocation().getY() - y) * 1024 / Math.PI) & 2047;

/** A player at the doors, stage 40, both keys; `from` is where each prisoner stands in his cell. */
function actor(t, { from = {}, wander = false, ...options } = {}) {
  const f = h.actor(t, {
    stage: 40, at: [DOOR_X, 10080, 0], done: ["death_plateau"],
    items: [core.ItemIdentifiers.CELL_KEY_1, core.ItemIdentifiers.CELL_KEY_2], ...options,
  });
  f.others = [];
  f.views = [];
  f.locs = [];
  for (const [name, who, radius] of [["godric", GODRIC, 2], ["eadgar", EADGAR, 4]]) {
    f[name] = h.spawn(f, who.npc, [...who.home, 0]);
    f[name].getMovementCoordinator().setRadius(wander ? radius : 0);
    if (from[name]) f[name].moveTo(new core.Location(...from[name], 0));
  }
  watchTurns(f, f);
  const session = f.player.getSession();
  const view = session.createNpcView.bind(session);
  session.createNpcView = (npc) => {
    const made = view(npc);
    f.views.push({ when: f.tick, ...made });
    return made;
  };
  const sender = f.player.getPacketSender();
  for (const name of ["sendObject", "sendObjectRemoval"]) {
    const send = sender[name].bind(sender);
    sender[name] = (object) => {
      const where = object.getLocation();
      f.locs.push([f.tick, name === "sendObject" ? object.getId() : "gone", where.getX(), where.getY(), object.getFace()]);
      return send(object);
    };
  }
  tick(f, 6); // a fresh login is busy for its first ticks
  f.calls.length = f.messages.length = f.views.length = f.locs.length = f.turns.length = 0;
  t.after(() => {
    f.others = [];
    tick(f, 110); // every prisoner is home, every door shut
    for (const who of [GODRIC, EADGAR]) assert.deepEqual([walls(DOOR_X, who.y), walls(DOOR_X - 1, who.y)], [[who.door], []]);
  });
  return f;
}
/** The way out from [x, y] in the cell: `first` tiles to the door, then the corridor. */
function wayOut(who, first, when) {
  const tiles = [...first];
  for (let x = DOOR_X; x <= 2835; x++) tiles.push([x, who.y]);
  for (let y = who.y - 1; y >= 10062; y--) tiles.push([2835, y]);
  tiles.push(...CORRIDOR_END);
  return tiles.map(([x, y], i) => [when + i, x, y]);
}

test("Eadgar's door: line, sound, varbit, thanks and key on one tick; the quest varp is not sent", async (t) => {
  const f = actor(t);
  await unlock(f, EADGAR);
  tick(f, 3);
  const [[when]] = lines(f);
  assert.deepEqual(lines(f), [[when, "You unlock the cell door."]]);
  assert.deepEqual(sounds(f), [[when, UNLOCK_SOUND]]);
  assert.deepEqual(sent(f, "sendVarbit", EADGAR_VARBIT), [[when, 1]]);
  assert.deepEqual(sent(f, "sendConfig", QUEST_VARP), []);
  assert.deepEqual(h.shown(f), { who: "Eadgar", text: EADGAR.line, npcId: EADGAR.npc });
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CELL_KEY_2), 0);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CELL_KEY_1), 1);
});

test("Godric's door sends varp 40, whichever prisoner is freed first", async (t) => {
  for (const eadgarFirst of [false, true]) {
    const f = actor(t, eadgarFirst ? { items: [core.ItemIdentifiers.CELL_KEY_1], attributes: { "troll-stronghold:eadgar-freed": true } } : {});
    await unlock(f, GODRIC);
    tick(f, 3);
    const [[when]] = lines(f);
    assert.deepEqual(lines(f), [[when, "You unlock the cell door."]]);
    assert.deepEqual(sent(f, "sendConfig", QUEST_VARP), [[when, 40]]);
    assert.deepEqual(sounds(f), [[when, UNLOCK_SOUND]]);
    assert.deepEqual(h.shown(f), { who: "Godric", text: GODRIC.line, npcId: GODRIC.npc });
    assert.equal(h.stage(f), eadgarFirst ? 45 : 40);
  }
});

// The recorded tile he stood on, off the door's row: 13e499ba t8196, 6246aaf5 t22878, ddea51bf t1090, eccb0e89 t1196.
for (const [who, name, tile] of [[GODRIC, "godric", [2825, 10077]], [GODRIC, "godric", [2829, 10079]], [EADGAR, "eadgar", [2828, 10084]], [EADGAR, "eadgar", [2830, 10084]]]) {
  test(`the player turns to ${who.name} on ${tile} as the door is unlocked`, async (t) => {
    const f = actor(t, { from: { [name]: tile } });
    await unlock(f, who);
    tick(f, 6);
    const [[when]] = lines(f);
    assert.notEqual(angleTo(f, tile), angleTo(f, [DOOR_X - 1, who.y]));
    assert.deepEqual(f.turns.at(-1), [when, angleTo(f, tile)]);
  });
}

test("both cell keys alone leave varp 317 at 30, on the wire and at login", async (t) => {
  const f = actor(t, { stage: 30 });
  h.quest().setStage(f.player, 40);
  h.QuestRuntime.sendQuestVarps({ player: f.player });
  assert.deepEqual(sent(f, "sendConfig", QUEST_VARP).map(([, value]) => value), [30, 30]);
  for (const [stage, value] of [[10, 10], [20, 20], [50, 50]]) assert.equal(h.quest().varpValue(stage, f.player), value);
});

// ddea51bf t1092-1122 (Eadgar from 2828,10084) and t1193-1199; 6246aaf5 t22880 (Godric from 2829,10078).
for (const [who, name, from, first] of [
  [EADGAR, "eadgar", [2828, 10084], [[2829, 10083], [2830, 10082], [2831, 10082]]],
  [EADGAR, "eadgar", [2831, 10084], [[2831, 10083], [2831, 10082]]],
  [GODRIC, "godric", [2827, 10079], [[2828, 10078], [2829, 10078], [2830, 10078], [2831, 10078]]],
]) {
  test(`${who.name} walks out from ${from}, and his door opens as he reaches it`, async (t) => {
    const f = actor(t, { from: { [name]: from } });
    await unlock(f, who);
    tick(f, 3);
    standBack(f);
    tick(f, 57);
    const [[when]] = lines(f);
    assert.deepEqual(moves(f, f[name]), wayOut(who, first, when + 2));
    const opens = when + 2 + first.length;
    assert.deepEqual(f.locs.filter(([, id]) => id !== "gone"), [
      [opens, INVISWALL, DOOR_X, who.y, 0], [opens, who.leaf, DOOR_X - 1, who.y, 1], [opens + 2, who.door, DOOR_X, who.y, 0],
    ]);
    assert.ok(f.locs.some(([at2, id, x]) => at2 === opens + 2 && id === "gone" && x === DOOR_X - 1), "the open leaf is taken away");
  });
}

// ddea51bf t1121-1122 and t1181; eccb0e89 t1226-1227 and t1286. The player follows him to see it.
test("he is gone the tick after his last tile, and back in his cell 59 ticks later", async (t) => {
  const f = actor(t, { from: { eadgar: [2831, 10083] } });
  await unlock(f, EADGAR);
  tick(f, 4);
  standBack(f);
  const last = moves(f, f.eadgar)[0][0] + wayOut(EADGAR, [[2831, 10082]], 0).length - 1;
  tick(f, last - f.tick);
  assert.deepEqual(at(f.eadgar), [2832, 10059]);
  tick(f);
  const gone = f.tick;
  assert.equal(f.eadgar.isVisible(), false);
  tick(f, RETURN_TICKS - 1);
  assert.equal(seen(f, f.eadgar).filter(({ when }) => when >= gone).length, 0, "nobody is sent him");
  tick(f);
  assert.deepEqual([f.eadgar.isVisible(), ...at(f.eadgar)], [true, ...EADGAR.home]);
  assert.equal(seen(f, f.eadgar).at(-1).when, gone + RETURN_TICKS);
});

test("a wandering prisoner walks straight out, and wanders again when he is back", async (t) => {
  const f = actor(t, { wander: true });
  await unlock(f, GODRIC);
  tick(f, 3);
  const walk = [];
  while (f.godric.isVisible() && walk.length < 60) { walk.push(at(f.godric)); tick(f); }
  assert.deepEqual(walk.at(-1), [2832, 10059]);
  for (let i = 1; i < walk.length; i++) {
    assert.ok(Math.max(Math.abs(walk[i][0] - walk[i - 1][0]), Math.abs(walk[i][1] - walk[i - 1][1])) === 1, `step ${i}`);
  }
  assert.equal(f.godric.getMovementCoordinator().getRadius(), 0);
  tick(f, RETURN_TICKS);
  assert.equal(f.godric.isVisible(), true);
  assert.equal(f.godric.getMovementCoordinator().getRadius(), 2);
});

// The walk is the prisoner's: whatever the player does, he leaves and comes back, and the door shuts.
for (const [how, leave] of [
  ["teleporting away", (f) => { f.player.moveTo(new core.Location(3222, 3218, 0)); }],
  ["losing their tasks, as a death does,", (f) => { core.TaskManager.cancelTasks(f.player); core.TaskManager.cancelTasks(f.player.getIndex()); f.player.moveTo(new core.Location(3222, 3218, 0)); }],
  ["logging out", (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); core.TaskManager.cancelTasks(f.player); core.TaskManager.cancelTasks(f.player.getIndex()); }],
]) {
  test(`${how} just after the unlock strands no one`, async (t) => {
    const f = actor(t);
    await unlock(f, GODRIC);
    for (let i = 0; i < 5 && !lines(f).length; i++) tick(f);
    assert.equal(lines(f).length, 1);
    leave(f);
    tick(f, 7);
    assert.notDeepEqual(at(f.godric), GODRIC.home);
    tick(f, 90);
    assert.deepEqual([f.godric.isVisible(), at(f.godric)], [true, GODRIC.home]);
    assert.deepEqual(walls(DOOR_X, GODRIC.y), [GODRIC.door]);
  });
}

test("two clicks in one tick free him once", async (t) => {
  const f = actor(t);
  await unlock(f, GODRIC);
  await unlock(f, GODRIC);
  tick(f, 6);
  assert.equal(lines(f).filter(([, text]) => text === "You unlock the cell door.").length, 1);
  assert.equal(sent(f, "sendConfig", QUEST_VARP).length, 1);
});

test("walking off before the door leaves it locked and the key in hand", async (t) => {
  const f = actor(t, { at: [2835, 10070, 0] });
  await unlock(f, GODRIC);
  tick(f, 2);
  await f.connection.dispatch([{ type: "move", worldX: 2835, worldY: 10068, modifierFlags: 0, run: false }]);
  tick(f, 10);
  assert.deepEqual([lines(f), f.player.getInventory().getAmount(core.ItemIdentifiers.CELL_KEY_1)], [[], 1]);
  assert.deepEqual(at(f.godric), GODRIC.home);
});

test("both prisoners at once: each through his own door", async (t) => {
  const f = actor(t);
  await unlock(f, GODRIC);
  tick(f, 3);
  await unlock(f, EADGAR); // the click closes his line
  tick(f, 3);
  assert.equal(h.stage(f), 45);
  standBack(f);
  tick(f, 57);
  assert.deepEqual(moves(f, f.godric).at(-1).slice(1), CORRIDOR_END.at(-1));
  assert.deepEqual(moves(f, f.eadgar).at(-1).slice(1), CORRIDOR_END.at(-1));
});

// Ours: no public recording has a second player at the doors.
test("a second player unlocking while he is out gets the line and the credit, and he keeps walking", async (t) => {
  const f = actor(t);
  const other = h.actor(t, { stage: 40, at: [DOOR_X, 10077, 0], done: ["death_plateau"], items: [core.ItemIdentifiers.CELL_KEY_1] });
  f.others.push(other);
  watchTurns(f, other);
  tick(f, 6);
  other.messages.length = 0;
  await unlock(f, GODRIC);
  tick(f, 12);
  const before = moves(f, f.godric).length;
  await unlock(other, GODRIC);
  tick(f, 4);
  assert.deepEqual(other.turns.map(([, angle]) => angle), [0], "the click's turn to the door they stand at; none to the prisoner in the corridor");
  assert.deepEqual(lines(other).map(([, text]) => text), ["You unlock the cell door."]);
  assert.equal(other.player.getAttribute("troll-stronghold:godric-freed"), true);
  assert.equal(moves(f, f.godric).length, before + 4);
  assert.deepEqual(walls(DOOR_X, GODRIC.y), [GODRIC.door]);
});
