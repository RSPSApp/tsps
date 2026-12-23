// Run after `yarn build`: node --test tests/master-clue-sherlock.test.cjs
// Sherlock's master challenge as two normal-world recordings show it (rsprox 1034 and 1035, rev 235). Real
// packets, every plugin loaded; the logs are really burnt.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TILE = [2734, 3415, 0];
const HAND_OVER = "Ah, just what I was looking for. I have a challenge for you. If you complete it, I'll give you something.";
const NOT_DONE = "Come back to me when you've completed your challenge.";
const THANKS = "Fantastic! Here, have this.";
const COMPLETED = "<col=ff0000>You have completed your master level challenge!</col>";
const TASK = "Burn a magic log.";
const CHATHAP1 = 567, CHATHAP2 = 568;
let core, I, Runtime, master, key, task;

before(async () => {
  await h.setup([[TILE[0], TILE[1]]]);
  core = h.core;
  I = core.ItemIdentifiers;
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  master = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName.get("master");
  key = Runtime.metaKey(master);
  task = Runtime.data(master).steps.find((step) => step.text === TASK);
});
after(() => h.teardown());

/** A player beside Sherlock whose master clue is the recorded "Burn a magic log." step. */
function actor(t, { completed = 1, length = 6, state = {} } = {}) {
  const f = h.actor(t, { at: [TILE[0] - 1, TILE[1], TILE[2]] });
  const clue = new core.Item(I.CLUE_SCROLL_MASTER_, 1).setMetaValue(key, { version: 1, token: "sherlock", revision: 0, completed, length, row: task.row, ...state });
  f.player.getInventory().setItem(0, clue);
  f.player.getInventory().setItem(1, new core.Item(I.TINDERBOX, 1));
  f.player.getInventory().setItem(2, new core.Item(I.MAGIC_LOGS, 1));
  f.player.getInventory().setItem(3, new core.Item(I.MAGIC_LOGS, 1));
  f.player.getSkillManager().setMaxLevels(core.Skill.FIREMAKING, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.FIREMAKING, 99, false);
  f.sherlock = h.spawn(f, core.NpcIdentifiers.SHERLOCK, TILE);
  f.sherlock.setScriptedMovement(true);
  f.heads = [];
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (...args) => { f.heads.push(args[1]); return animate(...args); };
  h.ticks(f, 5);
  return f;
}
const state = (f) => f.player.getInventory().getItems()[0].getMetaValue(key);
const itemOption = (f, slot, option) => h.dispatch(f, { type: "inventory_action", slot, itemId: f.player.getInventory().getItems()[slot].getId(), widgetId: 3214, option });
/** What the clue's text interface is sent on Read. */
async function read(f) {
  const from = f.calls.length;
  await itemOption(f, 0, "Read");
  const uid = (Runtime.data(master).textInterface << 16) | 2;
  return f.calls.slice(from).filter((call) => call.name === "sendString" && call.args[1] === uid).at(-1)?.args[0];
}
let fires = 0;
/** Lights the logs in `slot` with the tinderbox, each time on a fresh tile beside the Seers' road. */
async function burn(f, slot) {
  f.player.moveTo(new core.Location(TILE[0] - 4, TILE[1] - 2 * fires++, TILE[2]));
  h.ticks(f, 3);
  await h.dispatch(f, { type: "inventory_use_on", slot: 1, itemId: I.TINDERBOX, target: { kind: "inventory", slot, id: I.MAGIC_LOGS } });
  for (let i = 0; i < 100 && f.player.getInventory().getItems()[slot]?.getId() === I.MAGIC_LOGS; i++) h.tick(f);
  h.ticks(f, 60);
  assert.notEqual(f.player.getInventory().getItems()[slot]?.getId(), I.MAGIC_LOGS, `the logs were lit: ${JSON.stringify(f.messages.slice(-3))}`);
}
const completions = (f) => f.messages.filter(({ text }) => text.includes("level challenge!"));

test("the clue reads \"Show this to Sherlock.\" until he sets the task, then the task, then the task struck through (1035 ticks 363-381, 486-554)", async (t) => {
  const f = actor(t);
  assert.equal(await read(f), "Show this to Sherlock.");

  assert.deepEqual(await h.converse(f, () => h.talk(f, f.sherlock)), [`Sherlock: ${HAND_OVER}`]);
  assert.equal(f.heads.at(-1), CHATHAP2);
  assert.equal(await read(f), TASK);

  assert.deepEqual(await h.converse(f, () => h.talk(f, f.sherlock)), [`Sherlock: ${NOT_DONE}`]);
  assert.equal(f.heads.at(-1), CHATHAP2);

  await burn(f, 2);
  assert.deepEqual(completions(f).map(({ text }) => text), [COMPLETED]);
  assert.equal(await read(f), `<str>${TASK}</str>`);
  await burn(f, 3);
  assert.equal(completions(f).length, 1, "a second log completes nothing again");

  f.player.moveTo(new core.Location(TILE[0] - 1, TILE[1], TILE[2]));
  assert.deepEqual(await h.converse(f, () => h.talk(f, f.sherlock)), [`Sherlock: ${THANKS}`, "ItemStatementDialogue: You've been given a new clue!"]);
  assert.equal(f.heads.at(-1), CHATHAP1);
  assert.equal(state(f).completed, 2);
  assert.equal(state(f).revision, 1);
  assert.equal(state(f).assigned, undefined, "the next step starts unset");
  assert.equal(state(f).taskDone, undefined);
});

test("the task done before Sherlock sets it does not count", async (t) => {
  const f = actor(t);
  await burn(f, 2);
  assert.deepEqual(completions(f), []);
  assert.equal(await read(f), "Show this to Sherlock.");
});

test("on the last step he gives the casket (1035 tick 554)", async (t) => {
  const f = actor(t, { completed: 5, state: { assigned: true, taskDone: true } });
  assert.deepEqual(await h.converse(f, () => h.talk(f, f.sherlock)), [`Sherlock: ${THANKS}`, "ItemStatementDialogue: You've obtained a casket!"]);
  assert.equal(f.player.getInventory().getItems()[0].getId(), I.REWARD_CASKET_MASTER_);
});

test("walking off from his first line keeps the task; walking off from his thanks keeps the clue", async (t) => {
  const f = actor(t);
  await h.talk(f, f.sherlock);
  assert.equal(h.shown(f).text, HAND_OVER);
  await h.dispatch(f, { type: "move", worldX: TILE[0] - 3, worldY: TILE[1], modifierFlags: 0, run: false });
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  assert.equal(await read(f), TASK);
  await burn(f, 2);
  f.player.moveTo(new core.Location(TILE[0] - 1, TILE[1], TILE[2]));
  await h.talk(f, f.sherlock);
  assert.equal(h.shown(f).text, THANKS);
  await h.dispatch(f, { type: "move", worldX: TILE[0] - 3, worldY: TILE[1], modifierFlags: 0, run: false });
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  assert.equal(state(f).completed, 1);
  assert.equal(state(f).taskDone, true, "he can still be asked");
});

test("a clue whose task was done before this change still pays out", async (t) => {
  const f = actor(t, { state: { taskDone: true } });
  assert.equal(await read(f), `<str>${TASK}</str>`);
  assert.deepEqual((await h.converse(f, () => h.talk(f, f.sherlock)))[0], `Sherlock: ${THANKS}`);
  assert.equal(state(f).completed, 2);
});

const chat = (f) => ({ active: f.player.getDialogueManager().isActive(), group: f.player.getPacketSender().getChatboxGroupId() });
const CLOSED = { active: false, group: -1 };

test("a double click on him, in one tick or across two, still shows the challenge he sets", async (t) => {
  for (const gap of [0, 1, 2]) {
    const f = actor(t);
    const click = { type: "npc_option", index: f.sherlock.getIndex(), clickType: 1 };
    if (gap === 0) await f.connection.dispatch([click, click]);
    else { await f.connection.dispatch([click]); h.ticks(f, gap); await f.connection.dispatch([click]); }
    h.ticks(f, 6);
    assert.equal(h.shown(f)?.text, HAND_OVER, `${gap} ticks apart`);
    assert.deepEqual([...new Set(f.said.map(({ text }) => text))], [HAND_OVER], `${gap} ticks apart`);
    assert.equal(state(f).assigned, true);
    await h.continueLine(f);
    assert.deepEqual(chat(f), CLOSED, "one Continue closes it (1035 ticks 369-370)");
    assert.deepEqual(await h.converse(f, () => h.talk(f, f.sherlock)), [`Sherlock: ${NOT_DONE}`]);
  }
});

test("dropping the clue while his thanks are open closes the chat on Continue", async (t) => {
  const f = actor(t, { state: { assigned: true, taskDone: true } });
  await h.talk(f, f.sherlock);
  assert.equal(h.shown(f).text, THANKS);
  f.player.getInventory().setItem(0, new core.Item(-1, 0));
  await h.continueLine(f);
  assert.deepEqual(chat(f), CLOSED);
  assert.equal(f.player.getInventory().getAmount(I.CLUE_SCROLL_MASTER_), 0, "and gives nothing");
});

test("a teleport closes his thanks, and Continue on a killing blow pays nothing", async (t) => {
  const open = async () => {
    const f = actor(t, { state: { assigned: true, taskDone: true } });
    await h.talk(f, f.sherlock);
    assert.equal(h.shown(f).text, THANKS);
    return f;
  };
  const steps = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() === I.CLUE_SCROLL_MASTER_).map((item) => item.getMetaValue(key).completed);
  const away = await open();
  core.TeleportHandler.teleport(away.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false);
  h.ticks(away, 8);
  assert.deepEqual(chat(away), CLOSED);
  assert.deepEqual(steps(away), [1]);
  const dead = await open();
  dead.player.setHitpoints(0);
  h.tick(dead);
  await h.continueLine(dead);
  assert.deepEqual(chat(dead), CLOSED);
  assert.deepEqual(steps(dead), [1]);
});
