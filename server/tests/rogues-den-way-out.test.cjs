"use strict";
// From server/: yarn build && node --test tests/rogues-den-way-out.test.cjs
//
// The way out of the maze holds busy (varbit 12393) until Brian's talk closes, and a Search over that talk goes on under
// it. Ticks: rsprox.com fa773ae415914ad681d26a0f804c3c2e (the jewel), d0f5dae7d0ce4268bf7a7566396860ab (the safe) and
// f6e7428673184f89ac318bfb27230a64 (Search over his line). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test, mock } = require("node:test");
const { h, send, AWAY, CLICKS, OTHER_BOXES, readyToTeleport, queuedLogout, widget, each } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { Server } = require("../dist/Server");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { GameConstants } = require("../dist/game/GameConstants");

const BUSY = 12393, JEWEL = 5561, CRATE = 21307, GLOVES = 5556, FADE = 174, BOND = 861;
const MAZE = [2992, 5055, 1], LOBBY = [3056, 4988, 1], SAFE_TILE = [3018, 5047, 1];
const LINE = 231, PLAYER_LINE = 217, BOX = 229, MENU = 219;
const CAUGHT = "Well you didn't do too badly, but you didn't make it nearly as far as others have.";
const unit = (name) => require(`../plugins/minigames/roguesden/${name}.RoguesDen`);

let Run;
before(async () => {
  await h.setup([MAZE, LOBBY, SAFE_TILE], { definitions: true });
  Run = unit("Run");
  unit("Common").scan();
});
after(h.teardown);

const out = (f) => f.player.getPacketSender();
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const busy = (f) => out(f).getVarbit(BUSY);
const writes = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === BUSY).map((c) => c.args[1]);
const chat = (f) => out(f).getChatboxGroupId();
const flush = (f) => out(f).flushAfterInterfaceRemoval();
const ticks = (f, count = 1) => { for (let i = 0; i < count; i++) { h.tick(f); flush(f); } };
/** A click, and the end of the turn it came in. */
const click = async (f, packet) => { await send(f, packet); flush(f); };
const proceed = (f) => click(f, { type: "dialogue_continue", widgetId: (chat(f) << 16) | ({ [BOX]: 4, 193: 0 }[chat(f)] ?? 5), childIndex: -1 });
const choose = (f, n) => click(f, { type: "dialogue_continue", widgetId: (MENU << 16) | 1, childIndex: n });
const search = (f) => click(f, { type: "inventory_action", widgetId: 3214, slot: 2, itemId: CRATE, option: "Search" });
const activate = (f) => click(f, { type: "inventory_action", widgetId: 3214, slot: 0, itemId: JEWEL, option: "Activate" });

function runner(t, tile = MAZE) {
  const f = h.actor(t, { at: tile });
  f.player.setNeedsPlacement(false);
  for (const skill of ["THIEVING", "AGILITY"]) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 60).setCurrentLevel(h.core.Skill[skill], 60);
  Run.start(f.player).pastFirstPendulum = true;
  f.player.getInventory().setItem(0, new h.core.Item(JEWEL, 1));
  f.calls.length = 0;
  return f;
}

/** Caught, and `count` ticks on: the fade is at 2, the lobby at 4 and Brian's line at 5. */
function caught(t, count = 5) {
  const f = runner(t);
  Run.leave(f.player, { lead: [{ anim: 1113 }] });
  ticks(f, count);
  return f;
}

function atBrian(t, { crate = false } = {}) {
  const f = caught(t);
  assert.deepEqual([at(f), chat(f), h.shown(f)?.text], [LOBBY, LINE, CAUGHT]);
  if (crate) f.player.getInventory().setItem(2, new h.core.Item(CRATE, 1));
  return f;
}

test("caught: busy from the catch to the last Continue, in one piece", async (t) => {
  const f = caught(t, 0);
  assert.deepEqual(writes(f), [1]);
  for (let i = 0; i < 5; i++) { ticks(f); assert.equal(busy(f), 1); }
  assert.equal(h.shown(f).text, CAUGHT);
  await proceed(f);
  assert.deepEqual([chat(f), busy(f)], [BOX, 1]);
  ticks(f, 3);
  assert.equal(busy(f), 1);
  await proceed(f);
  assert.deepEqual([chat(f), writes(f)], [-1, [1, 0]]);
  ticks(f, 3);
  assert.deepEqual(writes(f), [1, 0]);
});

test("the jewel: busy from Brian's first line, black a tick after the Continue, the lobby two later", async (t) => {
  const f = runner(t);
  await activate(f);
  assert.deepEqual([chat(f), busy(f)], [LINE, 1]);
  await proceed(f);
  assert.deepEqual([chat(f), busy(f)], [MENU, 1]);
  await choose(f, 1);
  assert.deepEqual([chat(f), busy(f)], [PLAYER_LINE, 1]);
  await proceed(f);
  assert.equal(h.shown(f).text, "Right you are then, out you come.");
  const faded = () => f.calls.some((c) => c.name === "sendSubInterface" && c.args[1] === FADE);
  await proceed(f);
  assert.equal(faded(), false);
  ticks(f);
  assert.deepEqual([faded(), at(f)], [true, MAZE]);
  ticks(f, 2);
  assert.deepEqual(at(f), LOBBY);
  ticks(f);
  assert.equal(h.shown(f).text, CAUGHT);
  assert.deepEqual(writes(f), [1]);
  await CLICKS["a one-tile walk"](f);
  flush(f);
  assert.deepEqual([chat(f), writes(f)], [-1, [1, 0]], "on the tick of the walk");
});

test("the jewel: staying in the maze lets go of busy, and the run goes on", async (t) => {
  const f = runner(t);
  await activate(f);
  await proceed(f);
  await choose(f, 2);
  await proceed(f);
  assert.deepEqual([chat(f), writes(f)], [-1, [1, 0]]);
  assert.ok(Run.runOf(f.player));
});

for (const [name, rolls, message, fade] of [
  ["opened", () => 0, "You find a handy Rogue kit.", 0],
  ["slipped", () => 0.49, "You slip and trigger a trap!", 2],
]) {
  test(`the maze safe, ${name}: busy starts a tick after its message`, (t) => {
    const f = runner(t, SAFE_TILE);
    const object = unit("Common").objectsById.get(7237).find((o) => o.getLocation().getX() === 3018 && o.getLocation().getY() === 5047);
    unit("Safes").crackMaze({ player: f.player, object });
    ticks(f);
    const random = t.mock.method(Math, "random", rolls);
    ticks(f);
    random.mock.restore();
    assert.equal(f.messages.at(-1).text, message);
    assert.deepEqual(writes(f), []);
    ticks(f);
    assert.deepEqual(writes(f), [1]);
    ticks(f, fade);
    assert.deepEqual(at(f), SAFE_TILE);
    ticks(f);
    assert.deepEqual(at(f), LOBBY);
    ticks(f);
    assert.equal(h.shown(f).text, "Amazing, you made it so far!");
    assert.deepEqual(writes(f), [1]);
  });
}

for (const box of ["line", "box"]) {
  test(`Search over Brian's ${box} keeps busy until the reward`, async (t) => {
    const f = atBrian(t, { crate: true });
    if (box === "box") await proceed(f);
    await search(f);
    assert.equal(h.MultiChatboxPrompt.getPending(f.player)?.title, "What can you see in the crate?");
    ticks(f, 3);
    await choose(f, 1);
    ticks(f, 3);
    assert.deepEqual(writes(f), [1]);
    await choose(f, 5);
    assert.deepEqual([f.player.getInventory().getAmount(GLOVES), f.player.getInventory().getAmount(CRATE)], [1, 0]);
    ticks(f, 3);
    assert.deepEqual([chat(f), writes(f)], [-1, [1, 0]]);
  });
}

test("the jewel and Search clicked twice in one tick: one talk, one reward, one busy", async (t) => {
  const f = runner(t);
  await send(f, { type: "inventory_action", widgetId: 3214, slot: 0, itemId: JEWEL, option: "Activate" });
  await activate(f);
  ticks(f);
  await activate(f);
  assert.deepEqual([chat(f), writes(f)], [LINE, [1]]);
  await proceed(f);
  await choose(f, 2);
  await proceed(f);
  ticks(f, 2);
  assert.deepEqual([chat(f), writes(f)], [-1, [1, 0]]);
  Run.leave(f.player);
  Run.leave(f.player);
  ticks(f, 5);
  f.player.getInventory().setItem(2, new h.core.Item(CRATE, 1));
  await send(f, { type: "inventory_action", widgetId: 3214, slot: 2, itemId: CRATE, option: "Search" });
  await search(f);
  assert.equal(busy(f), 1);
  await choose(f, 1);
  await choose(f, 5);
  ticks(f, 2);
  assert.deepEqual([f.player.getInventory().getAmount(GLOVES), f.player.getInventory().getAmount(CRATE), chat(f), busy(f)], [1, 0, -1, 0]);
});

test("Search over Brian's line with a full pack puts the piece in the crate's slot", async (t) => {
  const f = atBrian(t, { crate: true });
  const pack = f.player.getInventory();
  for (let slot = 0; slot < 28; slot++) if (slot !== 2) pack.setItem(slot, new h.core.Item(h.core.ItemIdentifiers.POT, 1));
  await search(f);
  await choose(f, 1);
  await choose(f, 5);
  ticks(f, 2);
  assert.deepEqual([pack.getItems()[2].getId(), pack.getAmount(h.core.ItemIdentifiers.POT), busy(f)], [GLOVES, 27, 0]);
});

test("a Search given up over Brian's line lets go of busy and keeps the crate", async () => {
  for (const exit of ["a one-tile walk", "Escape", "the run orb"]) await each(async (t) => {
    const f = atBrian(t, { crate: true });
    await search(f);
    await CLICKS[exit](f);
    ticks(f, 2);
    assert.deepEqual([busy(f), f.player.getInventory().getAmount(CRATE)], [0, 1], exit);
  });
});

/** Boxes that leave the talk under them going: their Continue is the talk's. */
const LONE = ["a lone message box", "an item box"];

test("whatever ends Brian's talk ends busy", async () => {
  const exits = { ...AWAY, ...CLICKS, ...OTHER_BOXES, "a bank": (f) => f.player.getBank(0).open() };
  delete exits["a side tab"];
  for (const name of LONE) delete exits[name];
  for (const second of [false, true]) for (const [name, exit] of Object.entries(exits)) await each(async (t) => {
    const f = atBrian(t);
    readyToTeleport(f);
    if (second) await proceed(f);
    await exit(f);
    flush(f);
    if (name === "a bank") {
      assert.deepEqual([busy(f), f.player.getInterfaceId()], [1, 12]);
      ticks(f);
      assert.equal(busy(f), 1, "the bank's own");
      await click(f, { type: "interface_close" });
    }
    ticks(f, 12);
    assert.equal(busy(f), 0, name);
  });
});

test("a lone box over Brian's talk leaves the talk waiting under it, and busy ends with the talk", async () => {
  for (const lone of LONE) for (const second of [false, true]) for (const exit of ["Continue", "a one-tile walk", "Escape"]) await each(async (t) => {
    const f = atBrian(t);
    if (second) await proceed(f);
    OTHER_BOXES[lone](f);
    ticks(f, 3);
    assert.equal(busy(f), 1);
    if (exit === "Continue") for (let i = 0; i < 3 && chat(f) >= 0; i++) await proceed(f);
    else { await CLICKS[exit](f); flush(f); }
    ticks(f, 2);
    assert.deepEqual([chat(f), busy(f)], [-1, 0], `${lone}, ${exit}`);
  });
});

// Live is busy for as long as a bond window is up (rsprox.com 6298958ffe9e4a2f8feb9f0efce9b73f t6-25).
test("a bond window over Brian's box keeps busy until it closes, when a refused spell ends his talk", async (t) => {
  const f = atBrian(t);
  readyToTeleport(f);
  await proceed(f);
  await click(f, widget(109, 37)); // the Account tab's "Bond Pouch"
  ticks(f);
  assert.deepEqual([f.player.getInterfaceId(), chat(f), busy(f)], [BOND, BOX, 1]);
  await AWAY["a teleport spell"](f);
  flush(f);
  ticks(f, 2);
  assert.deepEqual([f.player.getInterfaceId(), chat(f), busy(f)], [BOND, -1, 1], "the spell closes his box and not the window");
  await click(f, { type: "interface_close" });
  ticks(f, 2);
  assert.deepEqual([f.player.getInterfaceId(), busy(f)], [-1, 0]);
});

test("a window over Brian's talk leaves it up, and busy ends with the last of them", async (t) => {
  const f = atBrian(t);
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  for (const packet of decodeClientPackets(Buffer.from("1701830001ffffffff", "hex"))) await click(f, packet);
  ticks(f);
  assert.deepEqual([chat(f), busy(f)], [LINE, 1]);
  await proceed(f);
  await click(f, { type: "interface_close" });
  ticks(f, 2);
  assert.equal(busy(f), 0);
});

test("the way out cut short at any tick leaves no busy", async () => {
  for (let count = 0; count <= 6; count++) for (const name of ["a death", "a move"]) await each(async (t) => {
    const f = caught(t, count);
    await AWAY[name](f);
    ticks(f, 12);
    assert.equal(busy(f), 0, `${name}, tick ${count}`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
});

/** The way out from its first tick to the crate's menu: how many ticks on, and what is clicked then. */
const MOMENTS = [...[0, 1, 2, 3, 4, 5].map((count) => [count]), [5, proceed], [5, search]];

/** Ten levels drained in each skill, and a crate found: what the way out pays and what must not be lost. */
async function leaving(t, [count, go]) {
  const f = runner(t), run = Run.runOf(f.player);
  for (const skill of ["THIEVING", "AGILITY"]) run.drain(skill, 10);
  f.player.getInventory().setItem(2, new h.core.Item(CRATE, 1));
  const before = f.player.getSkillManager().getExperience(h.core.Skill.THIEVING);
  Run.leave(f.player, { lead: [{ anim: 1113 }] });
  ticks(f, count);
  await go?.(f);
  return { ...f, before };
}

/** What a save has of it: the tile, the experience paid, the crates and the jewels. */
const saved = ({ position, skills, inventory }, before) => [[position.x, position.y, position.z],
  skills.experience[h.core.Skill.THIEVING.getIndex()] - before,
  ...[CRATE, JEWEL].map((id) => inventory.filter((item) => item?.getId() === id).length)];

test("a logout at any moment of the way out: the lobby, paid once, the crate kept, not busy", async () => {
  for (const moment of MOMENTS) await each(async (t) => {
    const f = await leaving(t, moment);
    f.player.requestLogout();
    queuedLogout(f);
    flush(f);
    assert.deepEqual([...saved(PlayerSave.fromPlayer(f.player), f.before), busy(f)], [LOBBY, 18, 1, 0, 0], String(moment));
  });
});

test("a server stop at any moment of the way out saves the same", async () => {
  for (const moment of MOMENTS) await each(async (t) => {
    const f = await leaving(t, moment), saves = GameConstants.PLAYER_PERSISTENCE;
    f.player.setAttribute("bot-skip-persistence", false); // the harness keeps its players out of every save
    const exit = mock.method(process, "exit", () => {}), written = [];
    const save = mock.method(saves, "save", (player, reason) => { if (player === f.player) written.push([reason, ...saved(PlayerSave.fromPlayer(player), f.before)]); });
    try {
      await Server.gracefulShutdown("test");
      assert.equal(exit.mock.callCount(), 1);
      assert.deepEqual(written, [["shutdown", LOBBY, 18, 1, 0]], String(moment));
    } finally {
      exit.mock.restore();
      save.mock.restore();
      Server.shuttingDown = false;
      saves.resumeSaves();
    }
  });
});

test("a server stop called off leaves no busy behind", async () => {
  for (const count of [1, 3, 5]) await each(async (t) => {
    const f = caught(t, count);
    const saves = GameConstants.PLAYER_PERSISTENCE;
    const held = [
      mock.method(process, "exit", () => {}),
      mock.method(saves, "refusedAtShutdown", () => Promise.reject(new Error("write failed"))),
      mock.method(console, "error", () => {}),
    ];
    try { await Server.gracefulShutdown("test"); } finally { for (const entry of held) entry.mock.restore(); }
    assert.equal(Server.isShuttingDown(), false);
    ticks(f, 8);
    await click(f, { type: "interface_close" });
    ticks(f, 2);
    assert.equal(busy(f), 0, `tick ${count}`);
  });
});
