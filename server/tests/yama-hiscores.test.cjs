// node --test tests/yama-hiscores.test.cjs
//
// Yama's hiscores (Wiki transcript "Do you keep any record of our fights?", cache interface
// yama_scoreboard 913): the dialogue's open_interface action opens the board with the player's
// success count, soul debt and best time, and the world's kills, deaths and best time.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const Common = require("../plugins/bosses/yama/Common.Yama");
const Records = require("../plugins/bosses/yama/Records.Yama");

const hooks = { custom: {} };
const fakeApi = {
  core: {
    ItemDefinition: { forId: (id) => ({ isStackable: () => id === 995 }) },
    Item: class { constructor(id, amount, meta) { this.id = id; this.amount = amount; this.meta = meta; } },
    ItemIdentifiers: { FORGOTTEN_LOCKBOX: 30763 },
    DialogueChainBuilder: class { constructor() { this.dialogues = []; } add(...d) { this.dialogues.push(...d); return this; } },
    ItemStatementDialogue: class { constructor(index, itemId, text) { this.itemId = itemId; this.text = text; } },
  },
  persistAttribute() {},
  onNpcDialogueVariant() {},
  onNpcDialogueCondition() {},
  onCustomEvent(name, handler) {
    (hooks.custom[name] ??= []).push(handler);
  },
  emitCustomEvent(name, payload) {
    for (const handler of hooks.custom[name] ?? []) handler(payload);
  },
  onNpcInteraction() {},
};
Common.init(fakeApi);
const Throne = require("../plugins/bosses/yama/Throne.Yama");
Throne.attachThrone(fakeApi);

function fakePlayer(attributes = {}) {
  const store = new Map(Object.entries(attributes));
  const sent = { interfaces: [], strings: new Map(), calls: [], open: -1, removals: 0, dialogueResets: 0 };
  return {
    sent,
    getAttribute: (key) => store.get(key),
    setAttribute: (key, value) => store.set(key, value),
    getDialogueManager: () => ({ reset: () => { sent.dialogueResets++; sent.calls.push("dialogue-reset"); } }),
    getPacketSender: () => ({
      sendInterface: (id) => { sent.interfaces.push(id); sent.open = id; sent.calls.push(`interface:${id}`); },
      sendInterfaceRemoval: () => { sent.open = -1; sent.removals++; sent.calls.push("interface-removal"); },
      sendString: (text, uid) => sent.strings.set(uid & 65535, text),
    }),
  };
}

const ask = (player, target = "Yama hiscores") => {
  const action = { player, npcId: Common.data.npcs.throneYama, action: "open_interface", target };
  fakeApi.emitCustomEvent("npc-dialogue:action", action);
  return action;
};

test('"Do you keep any record of our fights?" opens yama_scoreboard with both records', () => {
  Records.resetWorld();
  Records.completed(300);
  Records.died();
  Records.completed(200);
  const player = fakePlayer({
    [Common.SUCCESS_COUNT_ATTRIBUTE]: 3,
    [Common.SOUL_DEBT_ATTRIBUTE]: 1,
    [Common.BEST_TICKS_ATTRIBUTE]: 250,
  });
  const action = ask(player);
  assert.equal(action.handled, true);
  assert.equal(action.end, false, "without `end`, so NpcDialogues does not close the board it just opened");
  assert.equal(player.sent.open, 913, "913 is still open at the end (the removal happened before the board opened)");
  assert.deepEqual(player.sent.calls.slice(0, 3), ["dialogue-reset", "interface-removal", "interface:913"]);
  assert.deepEqual(player.sent.interfaces, [913]);
  const { HISCORES_COMPONENT: C } = Throne;
  assert.equal(player.sent.strings.get(C.personalKills), "3");
  assert.equal(player.sent.strings.get(C.personalDeaths), "1");
  assert.equal(player.sent.strings.get(C.personalBest), "2:30");
  assert.equal(player.sent.strings.get(C.globalKills), "2");
  assert.equal(player.sent.strings.get(C.globalDeaths), "1");
  assert.equal(player.sent.strings.get(C.globalBest), "2:00");
});

test("a player with no record yet sees dashes, and another interface target opens nothing", () => {
  Records.resetWorld();
  const player = fakePlayer();
  ask(player);
  assert.deepEqual(player.sent.interfaces, [913]);
  for (const text of player.sent.strings.values()) assert.equal(text, "-");
  const other = fakePlayer();
  const action = ask(other, "Something else");
  assert.equal(action.handled, true, "still ends the chat, as before");
  assert.deepEqual(other.sent.interfaces, [], "but no board");
});
