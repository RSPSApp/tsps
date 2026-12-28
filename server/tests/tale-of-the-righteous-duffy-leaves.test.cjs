// Run after `yarn build`: node --test tests/tale-of-the-righteous-duffy-leaves.test.cjs
//
// Historian Duffy, Gnosi and the historian leaving for the cave, as five public rsprox.com recordings on normal worlds
// show it (44d8e050b28d435994838b4c3f8d6dbf ticks 1577-1582; docs/quests/tale-of-the-righteous/README.md has the others).
// Live takes the clear overlay away at 1582, two ticks after the fade in; ours, in the shared QuestScenes.fade, takes three.
// Real packets, every plugin, the real transcripts; what the player's client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SUMMIT = [1277, 3562, 0];
const ALTAR_SEEN = 11, TEAM_IN_CAVE = 12;
const STAGE_VARBIT = 6358;
const FADE_OVERLAY = 174, FADE_SCRIPT = 948;
const OUT = [0, 255, 0, 0, 50], IN = [0, 0, 0, 255, 50];
const LAST_LINE = "Well in that case, we'll go take a look.";

before(async () => {
  h.key = "tale_of_the_righteous";
  await h.setup([SUMMIT], { definitions: true });
});
after(h.teardown);

/** A player with Duffy's last line on screen; `f.fades` gets [tick, script arguments] of each fade. */
async function lastLine(t) {
  const f = h.actor(t, { stage: ALTAR_SEEN, at: [SUMMIT[0], SUMMIT[1] - 1, 0], done: ["client_of_kourend"] });
  f.fades = [];
  const sender = f.player.getPacketSender();
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    for (const { scriptId, args } of options?.postScripts ?? []) {
      if (group === FADE_OVERLAY && scriptId === FADE_SCRIPT) f.fades.push([f.tick, args]);
    }
    return mount(uid, group, type, options);
  };
  const npc = h.spawn(f, h.core.NpcIdentifiers.HISTORIAN_DUFFY_2, SUMMIT);
  await h.talk(f, npc);
  for (let i = 0; i < 40 && h.shown(f)?.text !== LAST_LINE; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, LAST_LINE);
  return f;
}
const state = (f) => [h.stage(f), f.player.getPacketSender().getVarbit(STAGE_VARBIT)];
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
const BEFORE = [ALTAR_SEEN, ALTAR_SEEN], AFTER = [TEAM_IN_CAVE, TEAM_IN_CAVE];

test("the team leaves behind a black screen after the last line, not while the talk is on", async (t) => {
  const f = await lastLine(t);
  assert.deepEqual([state(f), f.fades, held(f)], [BEFORE, [], false]);
  await h.continueLine(f);
  const start = f.tick;
  assert.deepEqual([h.shown(f), state(f), f.fades, held(f)], [null, BEFORE, [[start, OUT]], true]);
  h.tick(f);
  assert.deepEqual(state(f), BEFORE);
  h.tick(f);
  assert.deepEqual([state(f), held(f)], [AFTER, true]);
  h.tick(f);
  assert.deepEqual([f.fades, held(f)], [[[start, OUT], [start + 3, IN]], false]);
});

test("leaving the talk at that line keeps the team where it is", async (t) => {
  for (const [how, leave] of [
    ["walking off", (f) => h.dispatch(f, { type: "move", worldX: SUMMIT[0], worldY: SUMMIT[1] - 3, modifierFlags: 0 })],
    ["a teleport", (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false)],
    ["a death", (f) => f.player.appendDeath()],
  ]) {
    const f = await lastLine(t);
    await leave(f);
    h.ticks(f, 2);
    await h.continueLine(f);
    h.ticks(f, 6);
    assert.deepEqual([state(f), f.fades], [BEFORE, []], how);
  }
});

test("nothing during the black screen leaves it up or the player held", async (t) => {
  for (const [how, act] of [
    ["the player's tasks cancelled", (f) => h.core.TaskManager.cancelTasks(f.player)],
    ["a teleport", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))],
    ["a death", (f) => f.player.appendDeath()],
    ["a walk", (f) => f.connection.dispatch([{ type: "move", worldX: SUMMIT[0], worldY: SUMMIT[1] - 3, modifierFlags: 0 }])],
  ]) {
    const f = await lastLine(t);
    await h.continueLine(f);
    await act(f);
    h.ticks(f, 3);
    assert.deepEqual([state(f), f.fades.map(([, args]) => args)], [AFTER, [OUT, IN]], how);
    if (how !== "a death") assert.equal(held(f), false, how);
  }
});

test("a logout before the team is gone keeps the talk for the next visit", async (t) => {
  const f = await lastLine(t);
  await h.continueLine(f);
  f.player.isRegistered = () => false;
  h.ticks(f, 4);
  assert.deepEqual(state(f), BEFORE);
});
