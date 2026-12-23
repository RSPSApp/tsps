// Run after `yarn build`: node --test tests/ultimate-ironman-deliveries.test.cjs
//
// What content sends to a player's bank stays with an Ultimate Ironman, who has none: Peer the Seer's bank spell leaves
// them their items, the Fishing Trawler's net gives them what they can carry, and Advisor Ghrim has nothing for them.
// Every other player's still goes to the bank, a Bank PIN not yet entered or not. The real plugins and cache, with real Players.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const Kingdom = require("../plugins/world/managingmiscellania/Common.ManagingMiscellania");
const Ghrim = require("../plugins/world/managingmiscellania/Ghrim.ManagingMiscellania")._test;
const Trawler = require("../plugins/minigames/fishingtrawler/Rewards.FishingTrawler");
const Shared = require("../plugins/minigames/fishingtrawler/Shared.FishingTrawler");

const NO_BANK = "As an Ultimate Ironman, you cannot use the bank.";
const PEER = 3895;
let core;
let I;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  // Everyone here rules Miscellania.
  PM.createApi("UltimateIronmanDeliveriesTest").onCustomEvent("quest:is-complete", (request) => {
    if (request.key === "throne_of_miscellania") request.complete = true;
  });
});

function actor(t, mode) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`deliver ${mode}`);
  player.setAttribute("ironman:mode", mode === "none" ? null : mode);
  const messages = [];
  t.mock.method(player, "sendMessage", (text) => { messages.push(text); });
  return Object.assign(player, { messages });
}

const banked = (player, id) => player.getBanks().reduce((sum, bank) => sum + (bank?.getAmount(id) ?? 0), 0);
/** Has a Bank PIN that hasn't been entered since login. */
function lockPin(player) {
  player.setAttribute("bank-pin:hash", "set");
  assert.equal(PM.emitCanBank(player), false, "the PIN is asked for");
  player.messages.length = 0;
}
const MODES = ["none", "ironman", "hardcore", "ultimate"];

for (const mode of MODES) {
  const ultimate = mode === "ultimate";
  test(`Peer the Seer's bank spell, game mode ${mode}`, (t) => {
    const player = actor(t, mode);
    lockPin(player);
    player.getInventory().add(new core.Item(I.LOBSTER, 1), false);
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(I.BRONZE_FULL_HELM, 1));
    PM.emitCustomEvent("npc-dialogue:action", { player, npcId: PEER, stepId: "-sJh9n", handled: false });
    const kept = ultimate ? 1 : 0;
    assert.deepEqual([player.getInventory().getAmount(I.LOBSTER), player.getEquipment().getAmount(I.BRONZE_FULL_HELM)], [kept, kept]);
    assert.deepEqual([banked(player, I.LOBSTER), banked(player, I.BRONZE_FULL_HELM)], [1 - kept, 1 - kept]);
    assert.equal(player.messages.includes(NO_BANK), ultimate);
  });

  test(`the trawler net's catch, game mode ${mode}`, (t) => {
    const player = actor(t, mode);
    const xp = [];
    t.mock.method(player.getSkillManager(), "addExperiences", (_skill, amount) => { xp.push(amount); });
    const fish = Shared.ids().fish.find(({ id }) => id === I.RAW_SHRIMPS);
    player.setAttribute(Shared.REWARD_ATTRIBUTE, { items: [[fish.id, 30]], xp: 30 * fish.xp });
    Trawler.inspectNet({ player });
    if (!ultimate) {
      assert.deepEqual([banked(player, fish.id), player.getInventory().getAmount(fish.id)], [30, 0]);
      return;
    }
    assert.deepEqual([banked(player, fish.id), player.getInventory().getAmount(fish.id)], [0, 28]);
    assert.deepEqual(player.getAttribute(Shared.REWARD_ATTRIBUTE).items, [[fish.id, 2]], "the rest stays in the net");
    assert.equal(player.messages.at(-1), Shared.message("inventoryFull"));
    Trawler.inspectNet({ player });
    assert.equal(xp.reduce((sum, amount) => sum + amount, 0).toFixed(1), (28 * fish.xp).toFixed(1), "nothing more fits");
    player.getInventory().resetItems();
    Trawler.inspectNet({ player });
    assert.equal(player.getInventory().getAmount(fish.id), 2);
    assert.equal(player.getAttribute(Shared.REWARD_ATTRIBUTE) ?? null, null);
    assert.equal(xp.reduce((sum, amount) => sum + amount, 0).toFixed(1), (30 * fish.xp).toFixed(1), "its experience once");
    assert.equal(player.messages.at(-1), Shared.message("collectedInventory"));
  });

  test(`Advisor Ghrim's collection, game mode ${mode}`, (t) => {
    const player = actor(t, mode);
    lockPin(player);
    const today = Kingdom.today();
    const kingdom = { ...Kingdom.kingdomOf(player), points: 762, lastDay: today, lastVisitDay: today };
    player.setAttribute(Kingdom.KINGDOM_ATTRIBUTE, kingdom);
    const held = Ghrim.pendingFor(player, Kingdom.kingdomOf(player));
    held.clear();
    held.set(I.COAL, 40);
    t.after(() => Ghrim.pending.delete(player));
    const says = (stepId) => Ghrim.onDialogueCondition({ player, stepId, npcId: core.NpcIdentifiers.ADVISOR_GHRIM });
    assert.deepEqual([says(Ghrim.COND.nothingToCollect), says(Ghrim.COND.bankFull), says(Ghrim.COND.bankHasRoom)], [ultimate, false, true]);
    const collectors = [
      () => Ghrim.onDialogueAction({ player, npcId: core.NpcIdentifiers.ADVISOR_GHRIM, stepId: Ghrim.ACTION.resourcesCollected, handled: false }),
      () => PM.emitCustomEvent("miscellania:collect", { player, handled: false }),
    ];
    for (const collect of ultimate ? collectors : collectors.slice(1)) collect();
    assert.equal(banked(player, I.COAL), ultimate ? 0 : 40);
    assert.equal(Kingdom.kingdomOf(player).points, ultimate ? 762 : 0);
    assert.equal(player.messages.filter((text) => text === NO_BANK).length, ultimate ? 2 : 0);
  });
}
