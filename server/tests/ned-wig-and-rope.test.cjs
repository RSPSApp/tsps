// Run after `yarn build`: node --test tests/ned-wig-and-rope.test.cjs
//
// Draynor Ned's menus, played through the real Talk-to and dialogue clicks with every plugin loaded:
// the wig request is offered next to the Dragon Slayer I questions while Prince Ali Rescue needs it
// (rsprox 900240 after the quest, 921038 during it), the rope sale works from every page, and
// Captain Ned never offers the wig.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDialogue } = require("../dist/game/model/dialogues/entries/impl/NpcDialogue");
const { PlayerDialogue } = require("../dist/game/model/dialogues/entries/impl/PlayerDialogue");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

let core, I, N, ds, prince, next = 7100;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  ({ ItemIdentifiers: I, NpcIdentifiers: N } = core);
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  require("../dist/game/model/container/shop/ShopManager").ShopManager.initialize();
  ds = getRegisteredQuests().findLast((q) => q.key === "dragon_slayer_i");
  prince = getRegisteredQuests().findLast((q) => q.key === "prince_ali_rescue");
});

const DS = { none: 0, captain: 2, map: 7, done: 10 };
const PRINCE = { none: 0, needs: 20, wool: 20, wig: 20, done: 110 };
function actor(t, dsKey, princeKey) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("nedwig" + player.getIndex());
  player.setRegistered(true); player.setLocation(new core.Location(3097, 3257, 0)); player.needsPlacement = false;
  t.mock.method(player.getPacketSender(), "sendMessage", () => player.getPacketSender());
  ds.setStage(player, DS[dsKey]); prince.setStage(player, PRINCE[princeKey]);
  if (princeKey === "wool") player.getInventory().adds(I.BALL_OF_WOOL, 3);
  if (princeKey === "wig") player.getInventory().adds(I.WIG, 1);
  return player;
}
const pending = (p) => core.MultiChatboxPrompt.getPending(p);
const options = (p) => pending(p)?.options ?? [];
function choose(p, pattern) {
  const index = options(p).findIndex((o) => pattern.test(o));
  assert.ok(index >= 0, `${pattern} in ${JSON.stringify(options(p))}`);
  core.MultiChatboxPrompt.handleInterfaceActionClick({ player: p, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: index + 1, action: index + 1 });
}
function spoken(p) {
  const lines = [], m = p.getDialogueManager();
  for (let i = 0; i < 60 && m.isActive(); i++) {
    const c = m.getCurrent();
    if (c instanceof NpcDialogue || c instanceof PlayerDialogue) lines.push(c.getText().replace(/\s+/g, " ").trim());
    if (c instanceof OptionDialogue) break;
    m.advance();
  }
  return lines;
}
const drain = (p) => { const m = p.getDialogueManager(); for (let i = 0; i < 60 && m.isActive(); i++) m.advance(); };
function talk(p, npcId = N.NED, at = new core.Location(3098, 3257, 0)) {
  p.getDialogueManager().reset();
  const npc = core.NPC.create(npcId, at);
  const clickType = npc.getDefinition().getActions().indexOf("Talk-to") + 1;
  PluginManager.emitNpcInteraction({ player: p, npc, npcId, definition: npc.getDefinition(), clickType, handled: false });
  return spoken(p);
}
const count = (p, ...ids) => ids.reduce((sum, id) => sum + p.getInventory().getAmount(id), 0);
const WIG = /other things apart from rope/;

test("after Dragon Slayer I, Ned opens 'Hello again' and offers the wig only while it is needed (rsprox 900240)", (t) => {
  for (const key of ["needs", "wool"]) {
    const p = actor(t, "done", key);
    assert.match(talk(p)[0], /^Hello again, lad/);
    assert.deepEqual(options(p).map((o) => o.slice(0, 20)), ["How did you get back", "Could you make other", "Yes, I would like so", "No thanks, Ned. I do"]);
    choose(p, WIG); spoken(p); choose(p, /wig/); spoken(p);
    if (key === "wool") {
      choose(p, /make me a wig/); drain(p);
      assert.equal(count(p, I.WIG, I.WIG_2), 1);
      assert.equal(count(p, I.BALL_OF_WOOL), 0);
    } else assert.deepEqual(options(p), [], "no wool: Ned says to come back");
  }
  for (const key of ["none", "wig", "done"]) {
    const p = actor(t, "done", key);
    assert.match(talk(p)[0], /^Hello again, lad/);
    assert.ok(!options(p).some((o) => WIG.test(o)), `${key}: ${JSON.stringify(options(p))}`);
  }
});

test("during Dragon Slayer I, the wig sits beside the Crandor question and the rope sells both ways", (t) => {
  for (const dsKey of ["captain", "map"]) {
    const p = actor(t, dsKey, "needs");
    assert.match(talk(p)[0], /^Why, hello there, lad/);
    assert.deepEqual(options(p).map((o) => o.slice(0, 20)), ["You're a sailor? Cou", "Could you make other", "Yes, I would like so", "No thanks, Ned. I do"]);
    for (const [key, setup] of [["coins", () => p.getInventory().adds(I.COINS, 15)], ["wool", () => p.getInventory().adds(I.BALL_OF_WOOL, 4)]]) {
      setup(); talk(p); choose(p, /some rope/); spoken(p);
      choose(p, key === "coins" ? /sell me some rope/ : /balls of wool/); drain(p);
      assert.equal(count(p, I.ROPE), key === "coins" ? 1 : 2, `${dsKey} ${key}`);
    }
    const fresh = actor(t, dsKey, "needs"); fresh.getInventory().adds(I.BALL_OF_WOOL, 3); talk(fresh);
    choose(fresh, WIG); spoken(fresh); choose(fresh, /wig/); spoken(fresh); choose(fresh, /make me a wig/); drain(fresh);
    assert.equal(count(fresh, I.WIG, I.WIG_2), 1, dsKey);
  }
});

test("during Dragon Slayer I without the wig request, the rope option sells rope instead of ending the chat", (t) => {
  for (const [dsKey, key] of [["captain", "none"], ["map", "done"], ["captain", "wig"]]) {
    const p = actor(t, dsKey, key);
    p.getInventory().adds(I.COINS, 15);
    talk(p); assert.ok(!options(p).some((o) => WIG.test(o)));
    choose(p, /some rope/); spoken(p); choose(p, /sell me some rope/); drain(p);
    assert.equal(count(p, I.ROPE), 1, `${dsKey}/${key}`);
  }
});

test("Captain Ned and the ship never offer the wig; the ready stage keeps its own pages", (t) => {
  const p = actor(t, "map", "needs");
  talk(p, N.CAPTAIN_NED_2, new core.Location(3048, 3208, 1));
  assert.ok(!options(p).some((o) => WIG.test(o)), JSON.stringify(options(p)));
  const ready = actor(t, "map", "needs"); ds.setStage(ready, 8);
  talk(ready); assert.ok(options(ready).some((o) => WIG.test(o)), "the Prince page still hands out the wig at the ready stage");
});

// Every copy of the wig conversation hands the wig over: the Prince Ali Rescue page, Ned's post-quest page and the
// two Dragon Slayer I pages (asked about Crandor or not). A regeneration that renames a step id must fail here.
test("the wig is handed over from each of the four copies of the conversation", (t) => {
  const copies = [
    ["Prince Ali Rescue page", (p) => { ds.setStage(p, 0); }],
    ["Ned post-quest page", (p) => { ds.setStage(p, 10); }],
    ["Dragon Slayer I page", (p) => { ds.setStage(p, 2); }],
    ["Dragon Slayer I page after asking about Crandor", (p) => { ds.setStage(p, 2); p.setAttribute("dragon-slayer.ned-asked", true); }],
    ["Prince Ali Rescue page at the ready stage", (p) => { ds.setStage(p, 8); }],
  ];
  for (const [name, setup] of copies) {
    const p = actor(t, "none", "needs"); setup(p);
    p.getInventory().adds(I.BALL_OF_WOOL, 3);
    talk(p); choose(p, WIG); spoken(p); choose(p, /wig/); spoken(p); choose(p, /make me a wig/); drain(p);
    assert.equal(count(p, I.WIG, I.WIG_2), 1, name);
    assert.equal(count(p, I.BALL_OF_WOOL), 0, name);
  }
});

test("before the Oziach step, Ned's standard page opens his rope shop", (t) => {
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  for (const stage of [0, 1]) {
    const p = actor(t, "none", "none"); ds.setStage(p, stage);
    talk(p); choose(p, /some rope/); drain(p);
    const shop = ShopManager.getOpenShop(p);
    assert.ok(shop && /Ned.s Handmade Rope/.test(shop.name), "stage " + stage);
  }
});
