// Ways out of Throne of Miscellania's talks, and what can open over one: what the throne-of-miscellania-talks-left and -every-talk
// tests share.
const assert = require("node:assert/strict");
const { h, each, box, setup, begin, answer, step, items, progress } = require("./throne-of-miscellania.cjs");

/** Longer than a death or a cast. */
const SETTLE = 15, FORCED_TICKS = 5, BANK = 12, ELSE = "Something else.";

async function setupElse() {
  await setup();
  h.PM.createApi("ThroneOfMiscellaniaElse").onCustomEvent("interface:closed", ({ player }) => {
    if (waiting?.player !== player || player.getPacketSender().getChatboxGroupId() >= 0) return;
    const f = waiting;
    waiting = null;
    openElse(f);
  });
}

const counts = new Map();
async function boxes(talk) {
  if (!counts.has(talk)) counts.set(talk, await each(async (t) => {
    const f = await begin(t, talk);
    let count = 1;
    while (await step(f)) count++;
    return count;
  }));
  return counts.get(talk);
}
async function atBox(t, talk, index) {
  const f = await begin(t, talk);
  for (let i = 0; i < index; i++) assert.ok(await step(f));
  return f;
}
/** Nothing gained, and nothing lost but by a death. */
function assertNothing(f, was, had, label, died = false) {
  assert.deepEqual(progress(f), was, label);
  if (died) items(f).forEach((count, i) => assert.ok(count <= had[i], `${label}: item ${i}`));
  else assert.deepEqual(items(f), had, label);
}
async function reply(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}
function carryOff(f) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core;
  TaskManager.submit(new ForceMovementTask(f.player, FORCED_TICKS, new ForceMovement(f.player.getLocation().clone(), new Location(0, 0, 0), 0, 60, 2, -1)));
}

/** What can open over a talk, and what is there for as long as it stays. */
const chat = (f) => [...box(f), f.player.getDialogueManager().getCurrent()?.getText?.()];
const openElse = (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, ELSE)), OWNER);
/** The actor for whom another feature opens its box the moment the chatbox closes. */
let waiting = null;
const OVER = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => [f.player.getInterfaceId(), ...box(f)]],
  "an amount prompt": [
    (f) => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); },
    (f) => [f.player.getPacketSender().hasInputPrompt()],
  ],
  "another chatbox": [openElse, chat],
};
const OWNER = Object.freeze({});
const STAYS = { "the bank": [BANK, -1, undefined], "an amount prompt": [true], "another chatbox": [229, OWNER, ELSE] };

/**
 * Answers the box on screen. With `opens`, another feature opens its own box the moment the chatbox closes: `opened` says whether it
 * did. `swept`: the chatboxes closed by a removal of everything, the talk's own or the other's, but for what the completion scroll
 * closes. The answer to a menu is such a removal by itself, before the talk hears of it.
 */
async function replyWatched(f, opens = true) {
  const sender = f.player.getPacketSender(), remove = sender.sendInterfaceRemoval, own = sender.getChatboxOwner(), swept = [];
  const menu = h.shown(f).who === "menu";
  assert.ok(own, "the box has an owner");
  sender.sendInterfaceRemoval = function () {
    const owner = sender.getChatboxOwner();
    if (owner === own && !menu) swept.push("its own box");
    if (owner === OWNER && h.stage(f) !== 100) swept.push("another's box");
    return remove.apply(this, arguments);
  };
  if (opens) waiting = f;
  await reply(f, answer(f));
  const opened = opens && waiting === null;
  waiting = null;
  return { opened, swept };
}

module.exports = { SETTLE, FORCED_TICKS, ELSE, OVER, STAYS, chat, setupElse, boxes, atBox, assertNothing, reply, replyWatched, carryOff };
