// Run after `yarn build`: node --test tests/tempoross-captain-talks.test.cjs
// Talk-to on the cove hosts (Captain Pudi/Dudi, First Mates Deri/Peri) plays their cove
// transcripts, and after a win their after-subduing ones, whose leave choices sail home
// (Wiki, Transcript:Captain Pudi, Captain Dudi, First Mate Deri, First Mate Peri).
// Before this generic selection played Pudi's ruins talk at the cove and the leave
// actions did nothing. Real Cove and Fight; the host handlers are the plugins' own.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { Cove } = require("../plugins/minigames/tempoross/Cove.Tempoross");
const { Fight } = require("../plugins/minigames/tempoross/Fight.Tempoross");
const { selectVariant, leaveInTalk } = require("../plugins/minigames/tempoross/Hosts.Tempoross");
const DUMP = require("../data/definitions/npc-dialogues.json");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
});

const pagesFor = (page) => [{ page, variants: Object.keys(DUMP[page].variants) }];

function atSea(t, name) {
  const player = new Player(new BotPlayerSession());
  player.setUsername(name);
  t.mock.method(player, "isRegistered", () => true);
  const chat = [];
  t.mock.method(player, "sendMessage", (text) => chat.push(["game", text]));
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendTypedMessage", (type, text) => {
    chat.push([{ [core.ChatType.SPAM]: "spam", [core.ChatType.GAME]: "game" }[type] ?? type, text]);
    return sender;
  });
  t.mock.method(sender, "sendSound", () => sender);
  const cove = new Cove();
  cove.arrive(player, 0);
  cove.fight = new Fight(cove);
  cove.fight.setUp();
  t.after(() => { cove.leave(player); cove.end(); });
  chat.length = 0;
  return { player, chat, cove, fight: cove.fight };
}
const pick = (fight, page, name) => {
  const found = fight.hosts.find((h) => core.NpcDefinition.forId(h.id)?.getName?.() === name);
  assert.ok(found, `${name} spawned`);
  return { npc: found.npc, npcId: found.id, definition: core.NpcDefinition.forId(found.id), pages: pagesFor(page) };
};

test("cove hosts play their cove talks, and after a win their after-subduing ones", (t) => {
  const { fight } = atSea(t, "tempo-cove-talks");
  for (const [name, page, live, won] of [
    ["Captain Pudi", "Captain Pudi", "at-tempoross-cove", "at-tempoross-cove-after-subduing-tempoross"],
    ["Captain Dudi", "Captain Dudi", "at-tempoross-cove", "at-tempoross-cove-after-subduing-tempoross"],
    ["First Mate Deri", "First Mate Deri", "standard-dialogue", "standard-dialogue-after-subduing-tempoross"],
  ]) {
    assert.deepEqual(selectVariant(pick(fight, page, name)), { page, variant: live }, `${name} before a win`);
    fight.result = "won";
    assert.deepEqual(selectVariant(pick(fight, page, name)), { page, variant: won }, `${name} after a win`);
    fight.result = null;
  }
  // Peri's ids index to Deri's page.
  const peri = pick(fight, "First Mate Deri", "First Mate Peri");
  assert.deepEqual(selectVariant(peri), { page: "First Mate Deri", variant: "standard-dialogue" }, "Peri before a win");
});

test("leaving through the talk sails home, before and after a win", (t) => {
  const { player, chat, fight } = atSea(t, "tempo-cove-leave");
  const pudi = pick(fight, "Captain Pudi", "Captain Pudi");
  const event = { player, npc: pudi.npc, npcId: pudi.npcId, stepId: "-iV2XM", handled: false };
  leaveInTalk(event);
  assert.equal(event.handled, true, "the forfeit action is handled");
  assert.deepEqual(chat.filter(([, text]) => /sail back/.test(text)), [["spam", "You sail back to the Ruins of Unkah."]]);

  const again = atSea(t, "tempo-cove-leave-won");
  again.fight.result = "won";
  const chains = [];
  t.mock.method(again.player.getDialogueManager(), "startDialogues", (chain) => chains.push(chain));
  const wonPudi = pick(again.fight, "Captain Pudi", "Captain Pudi");
  const wonEvent = { player: again.player, npc: wonPudi.npc, npcId: wonPudi.npcId, stepId: "nEU5Ca", handled: false };
  leaveInTalk(wonEvent);
  assert.equal(wonEvent.handled, true, "the after-win leave action is handled");
  assert.equal(chains.length, 1, "sendHome opens its return dialogue");
  const texts = [...chains[0].getDialogues().values()].map((d) => d.getText?.()).filter(Boolean);
  assert.ok(texts.some((text) => /Victorious, you sail back/.test(text)), JSON.stringify(texts));
});
