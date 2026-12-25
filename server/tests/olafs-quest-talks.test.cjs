// Run after `yarn build`, from server/: node --test tests/olafs-quest-talks.test.cjs
// Olaf's Quest's talks, boxes and puzzles in the real world, by the clicks a client sends: what they say, and that each ends
// with nothing more said, given or opened once its player is taken away or something else has come over it.
// Recordings (https://rsprox.com/recordings/<id>/): OA 5c233a3a07df4e2fa5e7d38ec2bddf4c, OE e8d95320d9fb458fa9a45d11a81be8ae.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const World = require("./helpers/boss-world.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

const [OLAF, VOLF, INGRID] = [4488, 4489, 4490];
const I = { LOGS: 11035, CRUDE: 11032, CRUDER: 11033, PLANKS: 11031, MAP: 11034, TINDERBOX: 590, BREAD: 2309, SHARK: 385, KEY: 11039, AXE: 1351, COINS: 995 };
const DELIVERED = "quest.olafs_quest.bits";
const FAR = [3222, 3218, 0];
const PIT = [2723, 3729, 0];
const WALL_BOX = /^This 'wall' has some disks/, GATE_BOX = /^This gate has several locks/;
let core;
const speakers = {};
const quest = () => getRegisteredQuests().filter((entry) => entry.key === "olafs_quest").at(-1);

before(async () => {
  ({ core } = await World.start([PIT, [2748, 3734], [2707, 10147], [2725, 10168], FAR, [2670, 3662]], { questsDone: false }));
  speakers[OLAF] = PM.spawnNpc({ id: OLAF, x: 2724, y: 3729, z: 0, wanderRadius: 0 });
  speakers[INGRID] = PM.spawnNpc({ id: INGRID, x: 2670, y: 3662, z: 0, wanderRadius: 0 });
  speakers[VOLF] = PM.spawnNpc({ id: VOLF, x: 2660, y: 3698, z: 0, wanderRadius: 0 });
  World.tick(2);
});
after(() => World.stop());

/** A player at `at` on `stage`; `lines` fills with every line and box shown, `heads` with the talking heads. */
function visitor(t, at, stage, items = []) {
  const p = World.player(t, at);
  PM.emitPlayerLogin({ player: p });
  p.getDialogueManager().reset();
  p.getPacketSender().sendInterfaceRemoval();
  p.setRunning(false);
  if (stage) quest().setStage(p, stage);
  for (const item of items) p.getInventory().adds(item, 1);
  p.heads = [];
  const sender = p.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { p.heads.push(animation); return animate(uid, animation); };
  return p;
}
const has = (p, id) => p.getInventory().getAmount(id);
const stage = (p) => quest().getStage(p);
const line = (p) => p.getDialogueManager().getCurrent()?.getText?.();
const chatbox = (p) => p.getPacketSender().getChatboxGroupId();
const options = (p) => core.MultiChatboxPrompt.getPending(p)?.options;
async function talk(p, id) {
  await World.send(p, { type: "npc_option", index: speakers[id].getIndex(), clickType: 1 });
  World.until(() => chatbox(p) >= 0, 12);
  assert.ok(chatbox(p) >= 0, "the talk opens");
}
const resume = async (p, ticks = 1) => {
  await World.send(p, { type: "dialogue_continue", widgetId: (chatbox(p) << 16) | 5, childIndex: -1 });
  World.tick(ticks);
};
/** The same click, answered on this very tick. */
async function resumeNow(p) {
  await World.send(p, { type: "dialogue_continue", widgetId: (chatbox(p) << 16) | 5, childIndex: -1 });
  p.client.processTurnPackets();
}
async function pick(p, words) {
  const index = options(p)?.indexOf(words) ?? -1;
  assert.ok(index >= 0, `${words}: ${JSON.stringify(options(p))}`);
  await World.send(p, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
  World.tick();
}
/** Continues until `words` show (or, without them, to the end), and returns what was said on the way. */
async function read(p, words = null) {
  const said = [];
  for (let i = 0; i < 40 && chatbox(p) >= 0 && !options(p); i++) {
    said.push(line(p));
    if (words && line(p) === words) return said;
    await resume(p);
  }
  if (words) assert.fail(`never said "${words}": ${JSON.stringify(said)}`);
  return said;
}
async function useOn(p, itemId, objectId, x, y) {
  await World.send(p, { type: "item_on_object", objectId, x, y, itemId, slot: p.getInventory().getSlotForItemId(itemId), widgetId: core.Inventory.INTERFACE_ID });
}
const clickLoc = (p, id, x, y) => World.send(p, { type: "object_option", id, x, y, clickType: 1 });
const press = (p, group, child) => World.click(p, group, child, -1);

// OA t1791-1849, t2218-2289, t2323-2330, t2114; the same words in OE.
test("the lines live spaces out are sent as live sends them, with their own heads", async (t) => {
  const start = visitor(t, PIT, 0);
  const trials = getRegisteredQuests().filter((entry) => entry.key === "fremennik_trials").at(-1);
  trials.setStage(start, 1 << 20);
  await talk(start, OLAF);
  let said = await read(start);
  assert.ok(said.includes("I've been sitting here ever since, trying to think of a way to make my family proud, and if you will help me... I think I have a way."), JSON.stringify(said));
  start.heads.length = 0;
  await pick(start, "Yes.");
  said = await read(start);
  assert.deepEqual([said.includes("... accident."), said.at(-1)], [true, "Yes... great eyes... they run in the family."]);
  assert.deepEqual([start.heads[said.indexOf("... accident.")], start.heads.at(-1)], [592, 592]);

  const cold = visitor(t, PIT, 30);
  await talk(cold, OLAF);
  assert.deepEqual(await read(cold), [
    "Olaf, are you all right?", "So... cold... need... fire.",
    "I delivered your carvings as you asked. Your family would like to see you again.", "Here, let me get you to the village before you freeze to death.",
    "I won't... go... anywhere. I don't... care if I... freeze.", "I'd rather... die... than suffer... the shame.",
    "Just get the... fire burning. Use... these.", "Well, at least give me the map like you promised!", "Too... cold... to... hear... whining.",
  ]);
  assert.deepEqual(cold.heads, [588, 588, 589, 589, 614, 614, 614, 614, 588]);

  const warm = visitor(t, PIT, 50, [I.BREAD]);
  await talk(warm, OLAF);
  assert.equal((await read(warm)).at(-1), "Well, okay... but could I have a little of that food first? I've had nothing but seaweed and biscuits for the past week.");
  warm.heads.length = 0;
  await pick(warm, "Alright, here, have some food. Now give me the map.");
  assert.deepEqual([line(warm), warm.heads], ["Alright, here, have some food. Now give me the map.", [588]]);

  const son = visitor(t, [2661, 3698, 0], 20, [I.CRUDER]);
  await talk(son, VOLF);
  assert.equal((await read(son)).at(-1), "Thanks! Enjoy your new... thing!");
});

// OA t2278-2282, OE t8130-8133: varp 994 goes from 30 to 40 with the player's own line.
test("the planks and stage 40 come with \"Well, at least give me the map like you promised!\", not with Olaf's line before it", async (t) => {
  const p = visitor(t, PIT, 30);
  await talk(p, OLAF);
  await read(p, "Just get the... fire burning. Use... these.");
  assert.deepEqual([stage(p), has(p, I.PLANKS)], [30, 0]);
  await resume(p);
  assert.deepEqual([line(p), stage(p), has(p, I.PLANKS)], ["Well, at least give me the map like you promised!", 40, 1]);
});

// 8178bcaa8c4b4d9f9894032732487ada t3598: between the Trials and this quest.
test("Volf's greeting before the quest has its recorded head", async (t) => {
  const p = visitor(t, [2661, 3698, 0], 0);
  getRegisteredQuests().filter((entry) => entry.key === "fremennik_trials").at(-1).setStage(p, 1 << 20);
  await talk(p, VOLF);
  assert.deepEqual([line(p), p.heads.at(-1)], ["Hello there. Enjoying the view?", 588]);
});
