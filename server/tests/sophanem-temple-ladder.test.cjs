// Run after `yarn build`: node --test tests/sophanem-temple-ladder.test.cjs
//
// The ladder in the Temple of the Lesser Gods (20275 at 3315,2797) leads to the Sophanem bank once Contact! is done:
// rsprox.net recording 331 (rev 230, a normal world) lands on 2799,5160 at ticks 15010 and 15165, from 3315,2796. During
// the quest it leads to the cellar the quest uses (2765,5131, capture 106029), whose own ladder leads back up. The bank
// itself is shut until the quest is done (Wiki: Sophanem bank, Sophanem Dungeon). Real Player, PlayerSession and
// ClientConnection, every plugin, the cache map; the ladders are clicked with object_option packets. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const TEMPLE_LADDER = { id: 20275, at: [3315, 2797, 0] };
const BANK_LADDER = { id: 20277, at: [2799, 5159, 0] };
const TEMPLE = [3315, 2796, 0];
const BANK = [2799, 5160, 0];
const CELLAR = [2765, 5131, 0];
const CELLAR_LADDER = { id: 20280, at: [2765, 5130, 0] };
const DUNGEON = [2166, 4409, 2];
const DUNGEON_LADDER = { id: 20281, at: [2166, 4410, 2] };
const BLUEFIN_CRATE = 32380;
const BANK_INTERFACE = 12;
const DEPOSIT_BOX_INTERFACE = 192;
const COLLECT_INTERFACE = 402;
const SHUT = "You need to complete Contact! to use this bank.";
let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [TEMPLE, BANK, CELLAR, DUNGEON]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "contact");

function actor(t, start = TEMPLE) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("templeladder" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, messages };
}

function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const xyz = (player) => { const p = player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
async function click(f, id, [x, y], clickType = 1) {
  ticks(f, 2);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  ticks(f, 10);
}

test("after Contact! the temple ladder leads to the bank, and the bank's ladder back up", async (t) => {
  const f = actor(t);
  quest().setStage(f.player, quest().completionValue);
  await click(f, TEMPLE_LADDER.id, TEMPLE_LADDER.at);
  assert.deepEqual(xyz(f.player), BANK);
  await click(f, BANK_LADDER.id, BANK_LADDER.at);
  const [x, y, z] = xyz(f.player);
  assert.equal(z, 0);
  assert.ok(Math.abs(x - TEMPLE_LADDER.at[0]) <= 1 && Math.abs(y - TEMPLE_LADDER.at[1]) <= 1, `beside the temple ladder, at ${x},${y}`);
});

test("during the quest, once Jex is told, it leads to the quest's cellar", async (t) => {
  const f = actor(t);
  quest().setStage(f.player, 40);
  await click(f, TEMPLE_LADDER.id, TEMPLE_LADDER.at);
  assert.deepEqual(xyz(f.player), CELLAR);
});

test("before Jex is told nobody goes down", async (t) => {
  const f = actor(t);
  await click(f, TEMPLE_LADDER.id, TEMPLE_LADDER.at);
  assert.deepEqual(xyz(f.player), TEMPLE);
});

test("the cellar's own ladder leads back up to the temple", async (t) => {
  for (const stage of [40, 90, 120]) {
    const f = actor(t, CELLAR);
    quest().setStage(f.player, stage);
    await click(f, CELLAR_LADDER.id, CELLAR_LADDER.at);
    assert.deepEqual(xyz(f.player), TEMPLE);
  }
});

/** Every way into the bank there: what is clicked, and the interface it opens. */
const BANKING = [
  ["booth, Bank", 20325, [2799, 5170], "Bank", BANK_INTERFACE],
  ["booth, Collect", 20325, [2799, 5170], "Collect", COLLECT_INTERFACE],
  ["deposit box, Deposit", 10529, [2795, 5172], "Deposit", DEPOSIT_BOX_INTERFACE],
  ["banker, Bank", 3888, [2799, 5171], "Bank", BANK_INTERFACE, true],
  ["banker, Collect", 3888, [2799, 5171], "Collect", COLLECT_INTERFACE, true],
];
/** Each of them clicked in turn: the interface open after it, and the last chat line. */
async function bankEverywhere(t, stage) {
  const opened = {};
  for (const [name, id, at, option, , npc] of BANKING) {
    const f = actor(t, [2799, 5168, 0]);
    quest().setStage(f.player, stage);
    if (npc) {
      const banker = core.NPC.create(id, new core.Location(...at));
      core.World.getNpcs().add(banker);
      t.after(() => core.World.getNpcs().remove(banker));
      ticks(f, 2);
      await f.connection.dispatch([{ type: "npc_option", index: banker.getIndex(), clickType: banker.getDefinition().getActions().indexOf(option) + 1 }]);
      ticks(f, 10);
    } else {
      await click(f, id, at, core.ObjectDefinition.forId(id).getInteractions().indexOf(option) + 1);
    }
    opened[name] = [f.player.getInterfaceId(), f.messages.includes(SHUT)];
  }
  return opened;
}

test("the bank is shut until the quest is complete", async (t) => {
  const closed = Object.fromEntries(BANKING.map(([name]) => [name, [-1, true]]));
  for (const stage of [0, 40, 120]) assert.deepEqual(await bankEverywhere(t, stage), closed, `contact ${stage}`);
  const open = Object.fromEntries(BANKING.map(([name, , , , opens]) => [name, [opens, false]]));
  assert.deepEqual(await bankEverywhere(t, quest().completionValue), open);
});

/** What is used on a booth and a banker there: one of each kind the bank does something with, and a plain item. */
const itemKinds = () => {
  const { COINS, PLATINUM_TOKEN, RUNE_POUCH_NOTE, COPPER_ORE } = core.ItemIdentifiers;
  return { coins: [COINS, 5000], "platinum tokens": [PLATINUM_TOKEN, 5], "a rune pouch note": [RUNE_POUCH_NOTE, 1],
    banknotes: [core.ItemDefinition.forId(COPPER_ORE).getNoteId(), 3], "a fish crate": [BLUEFIN_CRATE, 1], "a plain item": [COPPER_ORE, 1] };
};
/** Uses the item on a booth (20325) or on a banker (3888): what the player holds after it, and what they were shown. */
async function useAtBank(t, stage, [id, amount], onBanker, booth = { id: 20325, x: 2799 }) {
  const f = actor(t, [2799, 5168, 0]);
  quest().setStage(f.player, stage);
  const inventory = f.player.getInventory();
  inventory.adds(id, amount);
  let target = { kind: "loc", id: booth.id, x: booth.x, y: 5170 };
  if (onBanker) {
    const banker = core.NPC.create(3888, new core.Location(2799, 5169, 0));
    core.World.getNpcs().add(banker);
    t.after(() => core.World.getNpcs().remove(banker));
    target = { kind: "npc", id: banker.getIndex(), index: banker.getIndex() };
  }
  ticks(f, 2);
  const held = () => inventory.getValidItems().map((item) => [item.getId(), item.getAmount()]);
  const before = held();
  await f.connection.dispatch([{ type: "inventory_use_on", slot: inventory.getSlotForItemId(id), itemId: id, target }]);
  ticks(f, 8);
  const asked = f.player.getDialogueManager().getCurrent() != null || core.MultiChatboxPrompt.getPending(f.player) != null;
  return { refused: f.messages.filter((line) => line === SHUT).length, kept: JSON.stringify(held()) === JSON.stringify(before), asked };
}

test("nor does it take or exchange an item used on a booth or a banker until then", async (t) => {
  for (const [kind, item] of Object.entries(itemKinds())) {
    for (const onBanker of [false, true]) {
      const where = `${kind} on a ${onBanker ? "banker" : "booth"}`;
      for (const stage of [0, 40]) {
        assert.deepEqual(await useAtBank(t, stage, item, onBanker), { refused: 1, kept: true, asked: false }, `${where}, contact ${stage}`);
      }
      const after = await useAtBank(t, quest().completionValue, item, onBanker);
      assert.equal(after.refused, 0, `${where}, after the quest`);
      // A booth does nothing with banknotes or a plain item.
      const answers = onBanker || !["banknotes", "a plain item"].includes(kind);
      assert.equal(after.asked || !after.kept, answers, `${where}, after the quest: the bank answers`);
    }
  }
});

test("nor the fourth booth, whose parent has no name", async (t) => {
  const fourth = { id: 27262, x: 2801 };
  const { COINS, COPPER_ORE } = core.ItemIdentifiers;
  for (const item of [[COINS, 5000], [COPPER_ORE, 1]]) {
    for (const stage of [0, 40]) {
      assert.deepEqual(await useAtBank(t, stage, item, false, fourth), { refused: 1, kept: true, asked: false }, `contact ${stage}`);
    }
    assert.equal((await useAtBank(t, quest().completionValue, item, false, fourth)).refused, 0, "after the quest");
  }
});
test("nobody is locked in: from the dungeon to the bank's room, and out to the temple", async (t) => {
  for (const stage of [0, 40, 90, 110, 130]) {
    const f = actor(t, DUNGEON);
    quest().setStage(f.player, stage);
    await click(f, DUNGEON_LADDER.id, DUNGEON_LADDER.at);
    assert.deepEqual(xyz(f.player), [2800, 5160, 0], `contact ${stage}: beside the bank`);
    await click(f, BANK_LADDER.id, BANK_LADDER.at);
    assert.deepEqual(xyz(f.player), TEMPLE, `contact ${stage}: the temple`);
  }
});

test("another bank asks for no quest", async (t) => {
  const f = actor(t, TEMPLE);
  assert.notEqual(PM.emitCanBank(f.player, "open"), false);
});
