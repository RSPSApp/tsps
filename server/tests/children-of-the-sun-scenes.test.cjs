// Run after `yarn build`: node --test tests/children-of-the-sun-scenes.test.cjs
//
// The eavesdrop and the cell of Children of the Sun as the public recordings listed in
// docs/quests/children-of-the-sun/README.md show them, read slowly. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const HOUSE_DOOR = 50048, WINDOW = [3259, 3398, 0], ROOF = [3203, 3474, 2], SQUARE = [3224, 3426, 0];
let core, N;

before(async () => {
  h.key = "children_of_the_sun";
  // Thousands of ticks land shooting stars: their noticeboard stays off the disk.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([WINDOW, ROOF, [3224, 3426]], { definitions: true });
  ({ core } = h);
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

const own = (f) => [...core.World.getNpcs()].filter((npc) => npc && npc.isRegistered() && npc.getOwner?.() === f.player);
const tick = (f) => h.tick(f);

/** Logged in at `stage`, with what the scenes send kept as [tick, what, ...]. */
function actor(t, stage, at) {
  const f = h.actor(t, { stage, at, done: [], attributes: { "children-of-the-sun:schema": 2 } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const [name, keep] of [
    ["sendCameraMoveTo", 3], ["sendCameraReset", 0], ["sendSong", 2], ["sendSoundEffect", 1], ["sendVarbit", 2],
    ["closeSubInterface", 1], ["sendTabInterface", 2], ["sendHideNpcOps", 1], ["sendObject", 1],
  ]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push([f.tick, name, ...args.slice(0, keep)]); return send(...args); };
  }
  return f;
}

const only = (f, name, from = 0) => f.sent.filter(([at, what]) => what === name && at >= from);

/** The scenes' own songs and the silence, not the area's. */
const songs = (f) => only(f, "sendSong").filter(([, , id]) => [774, 775, 147].includes(id));

/** Reads on, `slow` ticks a line, until `text` is up; the tick it came up on. */
async function readTo(f, text, slow = 1) {
  for (let i = 0; i < 400; i++) {
    const line = h.shown(f);
    if (line?.text === text) return f.tick;
    if (line && line.text !== "") {
      for (let wait = 1; wait < slow; wait++) tick(f);
      await h.continueLine(f);
    } else tick(f);
  }
  return assert.fail(`never said: ${text}; ${JSON.stringify([f.tick, f.scene, h.stage(f), String(f.player.getLocation()), f.said.slice(-3), f.sent.slice(-6).map(String)])}`);
}

/** Stage 8 with the guard inside: the door starts the eavesdrop. */
async function eavesdrop(t, run = true) {
  const f = actor(t, 8, [3259, 3400, 0]);
  f.player.setRunning(run);
  await h.dispatch(f, { type: "object_option", id: HOUSE_DOOR, x: 3259, y: 3400, clickType: 1 });
  for (let i = 0; i < 20 && !songs(f).length; i++) tick(f);
  assert.ok(songs(f).length);
  f.scene = songs(f)[0][0];
  return f;
}

test("the player walks to the window a tile a tick, whatever their run setting (t367-372)", async (t) => {
  for (const run of [true, false]) {
    const f = await eavesdrop(t, run);
    const walk = [];
    for (let i = 0; i < 6; i++) {
      tick(f);
      walk.push(`${f.player.getLocation().getX()},${f.player.getLocation().getY()}`);
    }
    assert.deepEqual(walk, ["3255,3397", "3256,3397", "3257,3398", "3258,3398", "3259,3398", "3259,3398"], `running ${run}`);
    assert.ok(h.shown(f).text.startsWith("What are you up to"));
  }
});

test("the eavesdrop's shots change with its lines and hold however slowly they are read", async (t) => {
  const f = await eavesdrop(t);
  const shots = () => only(f, "sendCameraMoveTo").map(([at, , x, y]) => [at, x, y]);
  const late = await readTo(f, "You're late.", 5);
  assert.deepEqual(shots(), [[f.scene + 1, 3252, 3396], [late, 3263, 3395]]);
  const last = await readTo(f, "This doesn't sound good. I'd better let that sergeant know.", 5);
  assert.ok(last - f.scene > 40, "slowly");
  assert.deepEqual(shots().slice(2), [[last, 3252, 3396]]);
  assert.deepEqual(only(f, "sendCameraReset", f.scene + 1), [], "no reset while they talk");
  for (let i = 0; i < 6; i++) tick(f);
  assert.deepEqual(only(f, "sendCameraReset", f.scene + 1), []);
  await h.continueLine(f);
  for (let i = 0; i < 8; i++) tick(f);
  assert.equal(h.stage(f), 10);
  assert.ok(only(f, "sendCameraReset", last).length > 0);
});

test("its song breaks off for two ticks, and not once the talk is over", async (t) => {
  const f = await eavesdrop(t);
  await readTo(f, "This doesn't sound good. I'd better let that sergeant know.", 4);
  assert.deepEqual(songs(f).map(([at, , id]) => [at - f.scene, id]), [[0, 774], [23, 147], [25, 774]]);

  const quick = await eavesdrop(t);
  await readTo(quick, "This doesn't sound good. I'd better let that sergeant know.");
  await h.continueLine(quick);
  for (let i = 0; i < 30; i++) tick(quick);
  assert.equal(h.stage(quick), 10);
  if (quick.tick - quick.scene > 23) {
    const ended = only(quick, "sendCameraReset", quick.scene + 1)[0][0];
    assert.deepEqual(only(quick, "sendSong", Math.max(ended, quick.scene + 1)).filter(([, , id]) => id === 147), []);
  }
});

test("in the cell the gate opens for Itzla, the player follows him in, it closes behind them, and the shot holds to the end", async (t) => {
  const f = actor(t, 16, ROOF);
  await h.talk(f, own(f).find((npc) => npc.getId() === N.PRINCE_ITZLA_ARKAN));
  await readTo(f, "Excellent! Let's get started then.");
  await h.continueLine(f);
  for (let i = 0; i < 20 && !songs(f).length; i++) tick(f);
  const scene = songs(f)[0][0];
  const itzla = () => own(f).find((npc) => npc.getId() === N.PRINCE_ITZLA_ARKAN_2);
  const gates = () => [3472, 3471].map((y) => f.sent.filter(([, what, object]) => what === "sendObject"
    && object.getLocation().getX() === 3205 && object.getLocation().getY() === y && object.getType() === 0).at(-1)?.[2].getId());
  const GATE = 50053, CUTAWAY = 44066;
  const walk = [], player = [];
  for (let i = 0; i <= 8; i++) {
    walk.push(`${itzla().getLocation().getX()},${itzla().getLocation().getY()}`);
    player.push(String(f.player.getLocation()));
    if (i === 3) assert.deepEqual(gates(), [GATE, CUTAWAY], "the gate stands open");
    if (i === 7) assert.deepEqual(gates(), [CUTAWAY, GATE], "and is closed again");
    tick(f);
  }
  assert.deepEqual(walk.slice(0, 6), ["3205,3473", "3205,3473", "3205,3473", "3205,3471", "3204,3470", "3204,3470"]);
  const [outside, ...inside] = IN_CELL.map((tile) => `[${tile.join(", ")}, 2]`);
  assert.deepEqual(player, [outside, outside, outside, outside, ...inside, inside[2], inside[2]], "t657-665");
  assert.deepEqual(only(f, "sendSoundEffect").map(([at, , id]) => [at - scene, id]), [[3, 71], [7, 70]]);
  const end = await readTo(f, `Well I think we're done here. Come, ${f.player.getUsername()}.`, 2);
  assert.ok(end - scene > 40);
  assert.deepEqual(only(f, "sendCameraMoveTo").map(([at, , x, y]) => [at - scene, x, y]), [[1, 3207, 3471]]);
  assert.deepEqual(only(f, "sendCameraReset", scene + 1), []);
  await h.continueLine(f);
  h.ticks(f, 8);
  const [back] = only(f, "sendCameraReset", scene + 1)[0];
  const area = only(f, "sendSong", end).filter(([, , id]) => ![774, 775, 147].includes(id));
  assert.deepEqual(area.map(([at]) => at - back), [2], "the area's song comes with the fade in (t778-781)");
});

test("the house's south wall is cut away with the shot inside and is back after the scene (t377-419)", async (t) => {
  const f = await eavesdrop(t);
  const wall = () => f.sent.filter(([, what, object]) => what === "sendObject" && object.getLocation().getY() === 3396
    && object.getLocation().getX() === 3262 && object.getType() === 0).map(([at, , object]) => [at, object.getId()]);
  const late = await readTo(f, "You're late.");
  assert.deepEqual(wall(), [[late, 44066]]);
  await readTo(f, "This doesn't sound good. I'd better let that sergeant know.");
  await h.continueLine(f);
  h.ticks(f, 6);
  assert.equal(wall().at(-1)[1], 444);
});

test("the delegation's scene puts the player beside Alina and Noah as it opens, wherever they talked (t137; f5e4a7bb t8367)", async (t) => {
  for (const tile of [[3224, 3426, 0], [3225, 3425, 0]]) {
    const f = actor(t, 2, tile);
    await h.talk(f, own(f).find((npc) => npc.getId() === N.ALINA));
    while (h.shown(f)?.who !== "menu") await h.continueLine(f);
    await h.choose(f, "When will this delegation arrive?");
    await readTo(f, "Wait! That's them! They're here!");
    const talked = String(f.player.getLocation());
    const tiles = [];
    await h.continueLine(f);
    for (let i = 0; i < 6; i++) {
      tiles.push(String(f.player.getLocation()));
      tick(f);
    }
    assert.deepEqual(tiles, [talked, talked, ...Array(4).fill("[3225, 3427, 0]")], `from ${talked}`);
  }
});

const CUTSCENE = 542, GRAVESTONE = 12139, MINIMAP = 6719, INVENTORY = 149;
/** The last of each the client has been sent: [cutscene_status, gravestone marker, minimap, NPC menus hidden, inventory tab up]. */
function screen(f) {
  const bit = (id) => only(f, "sendVarbit").filter(([, , varbit]) => varbit === id).at(-1)?.[3] ?? 0;
  const tab = f.sent.filter(([, what, a, b]) => (what === "closeSubInterface" && a === ((161 << 16) | 79)) || (what === "sendTabInterface" && b === INVENTORY)).at(-1);
  return [bit(CUTSCENE), bit(GRAVESTONE), bit(MINIMAP), only(f, "sendHideNpcOps").at(-1)?.[2] ?? false, tab?.[1] !== "closeSubInterface"];
}
const IN_CUTSCENE = [1, 1, 2, true, false], OUT = [0, 0, 0, false, true], DARK = [0, 0, 2, false, true];

test("the delegation's cutscene closes the side tabs and menus, and the tail gives them back", async (t) => {
  const f = actor(t, 2, [3224, 3426, 0]);
  await h.talk(f, own(f).find((npc) => npc.getId() === N.ALINA));
  while (h.shown(f)?.who !== "menu") await h.continueLine(f);
  assert.deepEqual(screen(f), OUT);
  await h.choose(f, "When will this delegation arrive?");
  await readTo(f, "There they are: The children of the sun! That's Itzla Arkan, heir to the throne of Varlamore! And there's Servius, the Teokan of Ralos!");
  assert.deepEqual(screen(f), IN_CUTSCENE);
  await readTo(f, "Hmm... Now where might you be going with that...?");
  assert.deepEqual(screen(f), IN_CUTSCENE);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.deepEqual(screen(f), DARK, "back behind the fade");
  h.ticks(f, 4);
  assert.deepEqual(screen(f), OUT);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("the eavesdrop and the cell do too, and the arrest takes only the minimap", async (t) => {
  const house = await eavesdrop(t);
  await readTo(house, "This doesn't sound good. I'd better let that sergeant know.");
  assert.deepEqual(screen(house), IN_CUTSCENE);
  await h.continueLine(house);
  h.ticks(house, 6);
  assert.deepEqual(screen(house), OUT);

  const cell = actor(t, 16, ROOF);
  await h.talk(cell, own(cell).find((npc) => npc.getId() === N.PRINCE_ITZLA_ARKAN));
  await readTo(cell, "Chicken?");
  assert.deepEqual(screen(cell), IN_CUTSCENE);
  await readTo(cell, "I think we got what we needed there.");
  assert.deepEqual(screen(cell), OUT);

  const arrest = actor(t, 12, [3211, 3436, 0]);
  arrest.player.setAttribute("quest.children_of_the_sun.guards", 0b1111);
  await h.talk(arrest, own(arrest).find((npc) => npc.getId() === N.SERGEANT_TOBYN));
  await readTo(arrest, "Good work. I'll signal my guards to bring them in...");
  await h.continueLine(arrest);
  h.ticks(arrest, 1);
  assert.deepEqual(screen(arrest), DARK);
  h.ticks(arrest, 6);
  assert.deepEqual(screen(arrest), OUT);
});

/** The server's own tick, which a death needs. */
const worldTick = (f, count = 1) => { for (let i = 0; i < count; i++) { f.tick++; f.connection.processTurnPackets(); core.World.process(); } };

/** The square's talk with Alina, read up to `line`. */
async function alina(t, line) {
  const f = actor(t, 2, [3224, 3426, 0]);
  await h.talk(f, own(f).find((npc) => npc.getId() === N.ALINA));
  while (h.shown(f)?.who !== "menu") await h.continueLine(f);
  await h.choose(f, "When will this delegation arrive?");
  await readTo(f, line);
  return f;
}

/** The talk with `id` at `stage`, read up to `line`. */
async function talkTo(t, id, stage, at, line, attributes = {}) {
  const f = actor(t, stage, at);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(`quest.children_of_the_sun.${key}`, value);
  await h.talk(f, own(f).find((npc) => npc.getId() === id));
  await readTo(f, line);
  return f;
}

/** On the guard's heels, a tile away as he walks: the next tick he notices. */
async function noticed(t) {
  const f = await talkTo(t, N.ALINA, 6, [3224, 3426, 0], "That was quite a large bag that guard was carrying. I wonder where he's taking it...", { "tail-fail": 1 });
  await h.continueLine(f);
  worldTick(f, 11);
  const guard = own(f).find((npc) => npc.getId() === N.GUARD_185).getLocation();
  f.player.moveTo(new core.Location(guard.getX() + 1, guard.getY() - 1, 0));
  return f;
}

const FAILED = "quest.children_of_the_sun.tail-fail";
const door = (f) => f.connection.dispatch([{ type: "object_option", id: HOUSE_DOOR, x: 3259, y: 3400, clickType: 1 }]);

/** Every hold of every scene: how long it is, the line before it, and what starts it if that is not its continue. */
const HOLDS = {
  "the delegation arrives": [17, (t) => alina(t, "Wait! That's them! They're here!")],
  "the bag guard comes out": [7, (t) => alina(t, "Huh...")],
  "the bag guard passes": [8, (t) => alina(t, "Well hurry back. We need everyone at their posts.")],
  "the tail starts": [5, (t) => alina(t, "Hmm... Now where might you be going with that...?")],
  "the tail starts again": [5, (t) => talkTo(t, N.ALINA, 6, [3224, 3426, 0], "That was quite a large bag that guard was carrying. I wonder where he's taking it...", { "tail-fail": 1 })],
  "the guard notices the player": [5, noticed, (f) => { for (let i = 0; i < 3 && !f.player.getAttribute(FAILED); i++) worldTick(f);
    assert.ok(f.player.getAttribute(FAILED)); }],
  "the eavesdrop starts": [8, async (t) => actor(t, 8, [3259, 3400, 0]), async (f) => {
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    await door(f);
    for (let i = 0; i < 20 && !f.player.getMovementQueue().isMovementBlocked(); i++) h.tick(f);
  }],
  "in the eavesdrop": [1, async (t) => {
    const f = await eavesdrop(t);
    await readTo(f, "You're late.");
    return f;
  }],
  "the eavesdrop ends": [4, async (t) => {
    const f = await eavesdrop(t);
    await readTo(f, "This doesn't sound good. I'd better let that sergeant know.");
    return f;
  }],
  "the arrest": [4, (t) => talkTo(t, N.SERGEANT_TOBYN, 12, [3211, 3436, 0], "Good work. I'll signal my guards to bring them in...", { guards: 0b1111 })],
  "the escort": [4, (t) => talkTo(t, N.SERGEANT_TOBYN, 14, [3211, 3436, 0], "Come with me. We'll use the cell on the palace roof for the interrogations. It's nice and out of the way.")],
  "into the cell": [10, (t) => talkTo(t, N.PRINCE_ITZLA_ARKAN, 16, ROOF, "Excellent! Let's get started then.")],
  "in the cell": [1, (t) => talkTo(t, N.PRINCE_ITZLA_ARKAN, 16, ROOF, "Chicken?")],
  "out of the cell": [6, async (t) => {
    const f = await talkTo(t, N.PRINCE_ITZLA_ARKAN, 16, ROOF, "Hmm...");
    await h.continueLine(f);
    return f;
  }],
  "Itzla departs": [4, (t) => talkTo(t, N.PRINCE_ITZLA_ARKAN, 16, ROOF, "Now, they'll be missing me downstairs. Timoiva, and may the sun light your way!")],
};

/** The scenes' own actors still about, and how many of the ten guards. */
const leftBehind = (f) => own(f).filter((npc) => [N.SERGEANT_TOBYN_2, N.GUARD_186, N.BANDIT_16, N.BANDIT_17, N.BANDIT_18, N.BANDIT_20].includes(npc.getId())
  || (h.stage(f) >= 6 && npc.getId() === N.PRINCE_ITZLA_ARKAN_2)).map((npc) => npc.getId());
const posted = (f) => own(f).filter((npc) => npc.getId() >= N.GUARD_187 && npc.getId() <= N.GUARD_216).length;
/** Where one who leaves a scene on `tile` is then: out of the cell, or on that tile. */
const leftOn = (tile) => IN_CELL.some((one) => tile === `[${one.join(", ")}, 2]`) ? "[3203, 3474, 2]" : tile;
const isFree = (f, name) => {
  assert.deepEqual(screen(f), OUT, name);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
  assert.deepEqual(leftBehind(f), [], name);
  if (h.stage(f) >= 10 && h.stage(f) < 16) assert.equal(posted(f), h.stage(f) < 14 ? 10 : 6, name);
};

/** Starts the hold, leaves it `wait` ticks later and hands the player to `check`; they are out of the world before the next. */
async function leaveHold([, open, start = h.continueLine], wait, leave, check) {
  const after = [];
  const f = await open({ after: (done) => after.push(done) });
  await start(f);
  assert.ok(isHeld(f), "the scene has begun");
  h.ticks(f, wait);
  await leave(f);
  try { return await check(f); } finally { for (const done of after) done(); }
}

/** Runs `leave` on each tick of each scene's hold, and `check(f, name, scene, wait, before)` after it. */
async function everyTick(leave, check) {
  for (const [scene, hold] of Object.entries(HOLDS)) {
    for (let wait = 0; wait <= hold[0]; wait++) {
      let before;
      await leaveHold(hold, wait, (f) => { before = [h.stage(f), String(at(f))]; return leave(f); },
        (f) => check(f, `${scene}, ${wait} ticks in`, scene, wait, before));
    }
  }
}

const at = (f) => f.player.getLocation();
const isHeld = (f) => f.player.getMovementQueue().isMovementBlocked();
/** What the player has of a scene: whether they are held, the stage, the line up, their tile and the screen. */
const state = (f) => [isHeld(f), h.stage(f), h.shown(f)?.text.replaceAll(f.player.getUsername(), "NAME") ?? null, String(at(f)), screen(f)];

/** The state after each of `count` ticks, with `press` before each one the player is held through; `heldFor[i]` says which. */
async function played(hold, count, press = null, heldFor = []) {
  return leaveHold(hold, 0, () => {}, async (f) => {
    const states = [state(f)];
    for (let i = 0; i < count; i++) {
      if (press && heldFor[i]) await f.connection.dispatch([press(f)]);
      h.tick(f);
      states.push(state(f));
    }
    return states;
  });
}

/** Everything a held player can click that closes a box or moves them. */
const CLICKS = {
  Escape: () => ({ type: "interface_close" }),
  "the run orb": (f) => ({ type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  "a step": (f) => ({ type: "move", worldX: at(f).getX() - 1, worldY: at(f).getY(), modifierFlags: 0, run: false }),
  "a walk": (f) => ({ type: "move", worldX: at(f).getX() - 4, worldY: at(f).getY() - 1, modifierFlags: 0, run: true }),
  "closing the box": (f) => ({ type: "widget", action: "close", groupId: f.player.getPacketSender().getChatboxGroupId() }),
  "an emote": () => ({ type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, buttonNum: 1, opId: 1, slot: 0 }),
  "an item in the inventory": () => ({ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 2, opId: 2, slot: 0, itemId: 1351 }),
  "a talk with somebody else": (f) => ({ type: "npc_option", index: own(f)[0].getIndex(), clickType: 1 }),
};

for (const [click, press] of Object.entries(CLICKS)) {
  test(`${click} on every tick of every hold of every scene changes nothing: the scene goes on whole`, async () => {
    for (const [scene, hold] of Object.entries(HOLDS)) {
      const whole = await played(hold, hold[0] + 6);
      // A click is the player's own on the tick that lets them go, when the scene's step is already done.
      const walking = { "the eavesdrop starts": 8, "into the cell": 10 }[scene] ?? 0; // the scene's own walk to the window, or in at the gate
      const heldFor = whole.map(([held], i) => i < walking || (held && whole[i + 1]?.[0] === true));
      assert.ok(heldFor.filter(Boolean).length >= hold[0] - 1, `${scene}: ${heldFor}`);
      const pressed = await played(hold, hold[0] + 6, press, heldFor);
      for (const [i, one] of whole.entries()) assert.deepEqual(pressed[i], one, `${scene}, ${i} ticks in`);
    }
  });
}

test("the hold lets go as Itzla speaks after the cell", async () => {
  const ticks = await played(HOLDS["out of the cell"], 8);
  const line = ticks.findIndex(([, , text]) => text === "I think we got what we needed there.");
  assert.ok(line > 0);
  assert.deepEqual(ticks.map(([held]) => held), ticks.map((_, i) => i < line));
});

test("a box the server closes on any tick ends the scene there: no later step moves the quest or the player on", async () => {
  await everyTick((f) => { f.player.getPacketSender().sendInterfaceRemoval(); }, (f, name, scene, wait, [stage, tile]) => {
    if (scene === "the guard notices the player" && wait === 0) return; // before his shout there is no box to close
    h.ticks(f, 20);
    assert.equal(h.shown(f), null, name);
    assert.equal(h.stage(f), stage, name);
    assert.equal(String(at(f)), leftOn(tile), name);
    isFree(f, name);
  });
});

const REPLACED = "Something else altogether.";
/** What takes the scene's chatbox: another talk's line after the box was closed or in its place, a menu, a box sent on its own. */
const REPLACEMENTS = {
  "another line, once the box is closed": (f) => { f.player.getPacketSender().sendInterfaceRemoval(); anotherLine(f); },
  "another line": anotherLine,
  "a menu": (f) => h.PM.createApi("ChildrenOfTheSunTest").sendMultiChatboxPrompt(f.player, REPLACED, "One", () => {}, "Two", () => {}),
  "a box of its own": (f) => core.StatementDialogue.send(f.player, REPLACED),
};
function anotherLine(f) {
  f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, REPLACED)));
}

for (const [name, replace] of Object.entries(REPLACEMENTS)) {
  test(`${name} on any tick of any scene ends the scene there and stays up itself${name === "a menu" ? " unless they are moved" : ""}`, async () => {
    await everyTick((f) => {
      f.scene = isHeld(f);
      replace(f);
      const sender = f.player.getPacketSender(), chatbox = sender.sendChatboxInterface.bind(sender);
      f.opened = [];
      sender.sendChatboxInterface = (...args) => { f.opened.push(args[0]); return chatbox(...args); };
    }, async (f, when, scene, wait, [stage, tile]) => {
      const inScene = f.scene || wait < HOLDS[scene][0];
      const ended = name === "a menu" && leftOn(tile) !== tile;
      const what = `${name}, ${when}`, group = ended ? -1 : f.player.getPacketSender().getChatboxGroupId();
      worldTick(f, 25);
      assert.deepEqual([f.player.getPacketSender().getChatboxGroupId(), f.opened], [group, []], what);
      if (name !== "a box of its own" && !ended) assert.equal(h.shown(f)?.title ?? h.shown(f)?.text, REPLACED, what);
      assert.deepEqual([h.stage(f), String(at(f))], [stage, leftOn(tile)], what);
      if (inScene) assert.equal(tailGuard(f), false, what);
      isFree(f, what);
      if (name === "a menu" || (name === "a box of its own" && !inScene)) return; // the talk goes on under a box sent over it
      await h.continueLine(f);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, `${what}: its own continue closes it`);
    });
  });
}

test("the escort does not go on behind another talk, nor the eavesdrop over it", async (t) => {
  const f = await talkTo(t, N.SERGEANT_TOBYN, 14, [3211, 3436, 0], "Come with me. We'll use the cell on the palace roof for the interrogations. It's nice and out of the way.");
  await h.continueLine(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  anotherLine(f);
  worldTick(f, 25);
  assert.deepEqual([h.shown(f).text, h.stage(f), String(at(f))], [REPLACED, 14, "[3211, 3436, 0]"]);

  const house = actor(t, 8, [3259, 3400, 0]);
  await HOLDS["the eavesdrop starts"][2](house);
  const tile = String(at(house));
  house.player.getPacketSender().sendInterfaceRemoval();
  anotherLine(house);
  worldTick(house, 25);
  assert.deepEqual([h.shown(house).text, h.stage(house), String(at(house))], [REPLACED, 8, tile]);
});

/** The tiles the cell's scene has its player on. */
const IN_CELL = [[3204, 3473], [3205, 3472], [3205, 3471], [3204, 3471]];
const HOME = [3222, 3218, 0], HOME_TILE = "[3222, 3218, 0]";
const tailGuard = (f) => own(f).some((npc) => npc.getId() === N.GUARD_185);
/** From now on: every fade, shout, box and menu the client is sent, and how often anything has put the player on another tile. */
function watched(f) {
  const seen = [], sender = f.player.getPacketSender(), serial = f.player.getTeleportSerial();
  const mount = sender.mountSubInterface.bind(sender), typed = sender.sendTypedMessage.bind(sender);
  const chatbox = sender.sendChatboxInterface.bind(sender);
  sender.mountSubInterface = (...args) => { if (args[1] === 174) seen.push("fade"); return mount(...args); };
  sender.sendChatboxInterface = (...args) => { seen.push(`chatbox ${args[0]}`); return chatbox(...args); };
  sender.sendTypedMessage = (...args) => { if (String(args[1]).startsWith("Guard|")) seen.push(args[1]); return typed(...args); };
  return { seen, moves: () => f.player.getTeleportSerial() - serial };
}

test("a real death on any tick ends the scene, keeps its own hold on the player and is the only thing that moves them", async () => {
  await everyTick((f) => { f.left = watched(f); f.player.setHitpoints(0); f.player.appendDeath(); }, (f, name, _scene, _wait, [stage]) => {
    let dying = 0;
    for (let i = 1; i <= 12; i++) {
      worldTick(f);
      if (!f.player.isDyingReturn()) continue;
      dying++;
      assert.deepEqual([isHeld(f), f.player.isUntargetable()], [true, true], `${name}: ${i} ticks into the death`);
    }
    assert.ok(dying >= 4, `${name}: ${dying}`);
    const respawned = String(at(f));
    assert.match(respawned, /, 0]$/, name);
    assert.ok(f.player.getHitpoints() > 0, name);
    worldTick(f, 15);
    assert.equal(h.shown(f), null, name);
    assert.equal(String(at(f)), respawned, name);
    assert.deepEqual([f.left.seen, f.left.moves()], [[], 1], name);
    assert.equal(h.stage(f), stage, name);
    assert.equal(tailGuard(f), false, name);
    assert.equal(f.player.isUntargetable(), false, name);
    isFree(f, name);
  });
});

for (const type of ["NORMAL", "TELE_TAB", "ANCIENT"]) {
  test(`a teleport (${type}) on any tick does too: no fade, shout, box or other move from its first tick on`, async () => {
    await everyTick((f) => { f.left = watched(f); core.TeleportHandler.teleport(f.player, new core.Location(...HOME), core.TeleportType[type], false); },
      (f, name, _scene, _wait, [stage]) => {
        let flight = 0;
        for (; flight < 20 && f.player.isTeleportingReturn(); flight++) {
          assert.deepEqual([isHeld(f), f.player.isUntargetable()], [true, true], `${name}: ${flight} ticks into the teleport`);
          worldTick(f);
        }
        assert.ok(flight >= 3, name);
        assert.equal(String(at(f)), HOME_TILE, name);
        worldTick(f, 20);
        assert.equal(String(at(f)), HOME_TILE, name);
        assert.deepEqual([f.left.seen, f.left.moves()], [[], 1], name);
        assert.equal(h.shown(f), null, name);
        assert.equal(h.stage(f), stage, name);
        assert.equal(tailGuard(f), false, name);
        assert.equal(f.player.isUntargetable(), false, name);
        isFree(f, name);
      });
  });
}

test("one moved away on any tick is let go where they are", async () => {
  await everyTick((f) => { f.player.moveTo(new core.Location(...HOME)); f.left = watched(f); }, async (f, name, _scene, _wait, [stage]) => {
    worldTick(f);
    isFree(f, `${name}, a tick later`);
    for (let i = 0; i < 20; i++) if (h.shown(f)) await h.continueLine(f); else worldTick(f);
    assert.deepEqual([h.stage(f), String(at(f)), f.left.moves(), h.shown(f), tailGuard(f)], [stage, HOME_TILE, 0, null, false], name);
    isFree(f, name);
  });
});

const REPORT = [3211, 3436, 0];
const ABOUT_VARLAMORE = ["What can you tell me about Varlamore?", "How come you know so much about Varlamore?", "Sorry, but I need to head off."];
/** Every talk of the quest that moves it on, and every menu of its page: its stage, where it is had, with whom, and the options taken. */
const TALKS = {
  "the first talk": [0, SQUARE, "ALINA", ["Yes."]],
  "the first talk, with her answers about Varlamore": [0, SQUARE, "ALINA", ["Yes.", ...ABOUT_VARLAMORE]],
  "the start refused": [0, SQUARE, "NOAH", ["No."]],
  "the start offered again": [0, SQUARE, "ALINA", ["Yes.", ...ABOUT_VARLAMORE], { "met-alina": true }],
  "her answers about Varlamore": [2, SQUARE, "ALINA", ABOUT_VARLAMORE],
  "the delegation": [2, SQUARE, "ALINA", ["When will this delegation arrive?"]],
  "a tail started again": [6, SQUARE, "NOAH", []],
  "the eavesdrop": [8, [3259, 3400, 0], null, []],
  "the report": [10, REPORT, "SERGEANT_TOBYN", []],
  "the guards handed in, to the end of the quest": [12, REPORT, "SERGEANT_TOBYN", [], { guards: 0b1111 }],
  "the roof after the cell": [20, ROOF, "SERGEANT_TOBYN", []],
  "the last word": [22, ROOF, "SERGEANT_TOBYN", []],
};
/** Opens a talk and plays it `steps` steps on: a line continued, an option taken or, with neither up, a tick. False once it is over. */
async function playTalk(t, [stage, tile, who, options, attributes = {}], steps) {
  const f = actor(t, stage, tile);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(`quest.children_of_the_sun.${key}`, value);
  if (who) await h.talk(f, own(f).find((npc) => npc.getId() === N[who]));
  else {
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    await door(f);
    for (let i = 0; i < 20 && !isHeld(f); i++) h.tick(f);
  }
  f.options = [...options];
  let idle = 0;
  for (let i = 0; i < steps; i++) {
    idle = h.shown(f) || f.player.getDialogueManager().isActive() || isHeld(f) ? 0 : idle + 1;
    if (idle > 4) return [f, false];
    await stepOn(f);
  }
  return [f, true];
}
async function stepOn(f) {
  const line = h.shown(f);
  if (line?.who === "menu") await h.choose(f, f.options.shift() ?? line.text.split("|").at(-1));
  else if (line?.text) await h.continueLine(f);
  else h.tick(f);
}

test("a line, option or box continued after the player was moved away, at any point of any talk, does nothing", async () => {
  const reached = new Map();
  for (const [name, talk] of Object.entries(TALKS)) {
    for (let steps = 0; ; steps++) {
      const after = [];
      const [f, going] = await playTalk({ after: (done) => after.push(done) }, talk, steps);
      if (going) {
        const varbit = (id) => f.player.getPacketSender().getVarbit(id);
        const what = `${name}, ${steps} steps in: ${h.shown(f)?.text}`;
        const kept = () => [h.stage(f), varbit(9646), varbit(9645)];
        const before = kept();
        reached.set(name, before[0]);
        f.player.moveTo(new core.Location(...HOME));
        const { seen, moves } = watched(f);
        await stepOn(f);
        assert.deepEqual([h.shown(f), seen], [null, []], what);
        for (let i = 0; i < 25; i++) await stepOn(f);
        assert.deepEqual(kept(), before, what);
        assert.deepEqual([String(at(f)), moves(), h.shown(f)], [HOME_TILE, 0, null], what);
        assert.deepEqual(seen, [], what);
        isFree(f, what);
      }
      for (const done of after) done();
      core.World.process(); // the NPCs of the player who left go with the server's tick
      if (!going) break;
      assert.ok(steps < 400, `${name} never ends`);
    }
  }
  assert.deepEqual([...reached.values()], [2, 2, 0, 2, 2, 6, 6, 10, 12, 24, 24, 24], "each talk was played to its end");
});

test("a tail that is closed as it begins leaves no guard, and Alina starts it again", async () => {
  for (const scene of ["the tail starts", "the tail starts again"]) {
    for (let wait = 0; wait < 5; wait++) {
      await leaveHold(HOLDS[scene], wait, (f) => { f.player.getPacketSender().sendInterfaceRemoval(); }, async (f) => {
        const name = `${scene}, ${wait} ticks in`;
        h.ticks(f, 3);
        assert.equal(tailGuard(f), false, name);
        await h.talk(f, own(f).find((npc) => npc.getId() === N.ALINA));
        await readTo(f, "That was quite a large bag that guard was carrying. I wonder where he's taking it...");
        await h.continueLine(f);
        worldTick(f, 6);
        assert.deepEqual([tailGuard(f), String(at(f)), h.stage(f)], [true, "[3226, 3428, 0]", 6], name);
        isFree(f, name);
      });
    }
  }
});

test("a scene left early gives the area its song back", async () => {
  for (const scene of ["the delegation arrives", "in the eavesdrop", "in the cell"]) {
    const [ticks] = HOLDS[scene];
    await leaveHold(HOLDS[scene], ticks - 1, (f) => { f.player.getPacketSender().sendInterfaceRemoval(); }, (f) => {
      h.ticks(f, 3);
      assert.ok(![774, 775, 776, 147].includes(only(f, "sendSong").at(-1)[2]), scene);
    });
  }
});

test("a logout on any tick takes the scene with it, and the login after finds the quest where it was", async () => {
  const log = (f, way) => h.PM[`emitPlayer${way}`]({ player: f.player, username: f.player.getUsername() });
  await everyTick((f) => { log(f, "Logout"); f.player.getDialogueManager().reset(); }, (f, name, _scene, _wait, [stage, tile]) => {
    h.ticks(f, 15);
    assert.deepEqual([h.stage(f), h.shown(f), own(f)], [stage, null, []], name);
    log(f, "Login");
    h.ticks(f, 2);
    assert.equal(h.stage(f), stage, name);
    assert.equal(at(f).getZ(), tile.endsWith("2]") ? 2 : 0, name);
    isFree(f, `${name}, after a login`);
  });
});

test("another system cancelling the player's tasks does not leave them held in a scene", async () => {
  await everyTick((f) => core.TaskManager.cancelTasks(f.player), async (f, name) => {
    for (let i = 0, idle = 0; i < 300 && idle < 25; i++) {
      if (h.shown(f)?.text) { idle = 0; await h.continueLine(f); } else { idle++; h.tick(f); }
    }
    isFree(f, name);
  });
});

test("one moved a few tiles along the roof stays there, and so does one who logs in there at stage 18; a save from the cell wakes at the landing", async (t) => {
  const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const f = await talkTo(t, N.PRINCE_ITZLA_ARKAN, 16, ROOF, "Chicken?");
  f.player.moveTo(new core.Location(3200, 3475, 2));
  worldTick(f, 3);
  assert.deepEqual([h.stage(f), String(at(f)), h.shown(f)], [18, "[3200, 3475, 2]", null]);
  isFree(f, "moved");
  login(f);
  assert.equal(String(at(f)), "[3200, 3475, 2]");

  for (const stage of [18, 20]) {
    for (const tile of IN_CELL) assert.equal(String(at(actor(t, stage, [...tile, 2]))), "[3203, 3474, 2]", `${stage}: ${tile}`);
    for (const tile of [[3204, 3474], [3202, 3474], [3205, 3474]]) assert.equal(String(at(actor(t, stage, [...tile, 2]))), `[${tile.join(", ")}, 2]`, `${stage}: ${tile}`);
  }
});

test("one who is taken out of the cell, or logs in elsewhere at that stage, is not put back on the roof", async (t) => {
  const f = actor(t, 16, ROOF);
  await h.talk(f, own(f).find((npc) => npc.getId() === N.PRINCE_ITZLA_ARKAN));
  await readTo(f, "Chicken?");
  f.player.moveTo(new core.Location(3222, 3218, 0));
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 6);
  assert.equal(String(f.player.getLocation()), "[3222, 3218, 0]");
  assert.deepEqual(screen(f), OUT);
  assert.equal(h.stage(f), 18);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(String(f.player.getLocation()), "[3222, 3218, 0]");
  assert.ok(own(f).some((npc) => npc.getId() === N.PRINCE_ITZLA_ARKAN), "he waits on the roof");

  const closed = actor(t, 16, ROOF);
  await h.talk(closed, own(closed).find((npc) => npc.getId() === N.PRINCE_ITZLA_ARKAN));
  await readTo(closed, "Chicken?");
  closed.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(closed, 6);
  assert.equal(String(closed.player.getLocation()), "[3203, 3474, 2]");
  assert.deepEqual(screen(closed), OUT);
});
