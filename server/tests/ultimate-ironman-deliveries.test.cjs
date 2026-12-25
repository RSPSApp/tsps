// Run after `yarn build`: node --test tests/ultimate-ironman-deliveries.test.cjs
//
// What content sends to a player's bank stays with an Ultimate Ironman, who has none: Peer the Seer's bank spell leaves
// them their items, the Fishing Trawler's net gives them what they can carry, and Advisor Ghrim has nothing for them.
// What a full inventory would send to the bank lies at their feet instead; catches, cargo and packs stay as they were.
// (The reward chests' Bank-all: reward-room.test.cjs.)
// Every other player's still goes to the bank, a Bank PIN not yet entered or not. The real plugins and cache, with real Players.
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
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
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const Vault = require("../plugins/minigames/tfa/Vault.FracturedArchive");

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
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, mode) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`deliver ${mode}`);
  player.setRegistered(true);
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

// ---------------------------------------------------------------- what a full inventory sends on

/** Each gives `amount` of an item to a player whose inventory is full. */
const OVERFLOW = [
  { name: "abyssal pearls", item: () => core.CacheDefinitions.getObjId("abyssal_pearl"), amount: 25,
    give: (player) => require("../plugins/minigames/guardiansoftherift/Records.GuardiansOfTheRift").addPearls(player, 25) },
  { name: "a pet rock left on a pad", item: () => I.PET_ROCK, amount: 1, give: (player) => {
    const Doors = require("../plugins/areas/WaterbirthPressureDoors.plugin")._test;
    Doors.rocks.set("test", { npc: {}, owner: player });
    Doors.returnRocks({ player });
  } },
  { name: "the weapon the Blue Moon froze", item: () => I.ABYSSAL_WHIP, amount: 1, give: (player) => {
    player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.RUNE_SCIMITAR, 1));
    require("../plugins/bosses/moonsofperil/BlueMoon.MoonsOfPeril")._test.giveWeapon(player, { id: I.ABYSSAL_WHIP, amount: 1 });
  } },
  { name: "a bounty's coins", item: () => I.COINS, amount: 700, give: (player) => {
    require("../plugins/skills/sailing/porttasks/Bounty.PortTasks").payCoins(player, 700);
  } },
];

for (const mode of ["none", "ultimate"]) {
  for (const { name, item, amount, give } of OVERFLOW) {
    test(`${name} with a full inventory, game mode ${mode}`, (t) => {
      const player = actor(t, mode);
      lockPin(player);
      player.setLocation(new core.Location(3222, 3218, 0));
      for (let slot = 0; slot < 28; slot++) player.getInventory().setItem(slot, new core.Item(I.LOGS, 1));
      const floor = [];
      t.mock.method(ItemOnGroundManager, "registers", (owner, dropped) => { floor.push([owner === player, dropped.getId(), dropped.getAmount()]); });
      // The rock's NPC is a stand-in.
      t.mock.method(core.World, "getRemoveNPCQueue", () => ({ push() {} }));
      give(player);
      const id = item();
      assert.ok(id > 0);
      assert.equal(banked(player, id), mode === "ultimate" ? 0 : amount);
      assert.deepEqual(floor, mode === "ultimate" ? [[true, id, amount]] : []);
      assert.equal(player.getInventory().getAmount(I.LOGS), 28);
    });
  }

  test(`the Fractured Archive's unclaimed rewards, game mode ${mode}`, (t) => {
    const player = actor(t, mode);
    lockPin(player);
    for (let slot = 0; slot < 27; slot++) player.getInventory().setItem(slot, new core.Item(I.LOGS, 1));
    const room = { loot: new Map([[player.getUsername(), { entries: [{ id: I.DRAGON_BONES, amount: 10 }, { id: I.COINS, amount: 500 }] }]]) };
    Vault.VaultRoom.prototype.bankUnclaimed.call(room, player);
    const ultimate = mode === "ultimate";
    const bones = () => player.getInventory().getAmount(I.DRAGON_BONES) + player.getInventory().getAmount(I.DRAGON_BONES + 1);
    assert.deepEqual([banked(player, I.DRAGON_BONES), banked(player, I.COINS)], ultimate ? [0, 0] : [10, 500]);
    if (!ultimate) return;
    const held = () => player.getAttribute(Vault.HELD_ATTRIBUTE) ?? [];
    const waiting = (id) => held().filter((entry) => entry.id === id).reduce((sum, entry) => sum + entry.amount, 0);
    assert.equal(bones() + waiting(I.DRAGON_BONES), 10, "none lost");
    assert.equal(waiting(I.COINS), 500, "no slot for them yet");
    assert.match(player.messages.at(-1), /^You couldn't carry all of your unclaimed rewards/);
    Vault.deliverHeld({ player });
    assert.equal(player.messages.at(-1), "You still have unclaimed rewards from the Archive waiting for inventory space.", "at a login: no word of a bank");
    player.getInventory().resetItems();
    Vault.deliverHeld({ player });
    assert.equal(player.getInventory().getAmount(I.COINS), 500);
    assert.deepEqual(held(), []);
  });

  test(`a herb box's Bank-all, game mode ${mode}`, (t) => {
    const player = actor(t, mode);
    lockPin(player);
    const herb = I.GRIMY_GUAM_LEAF;
    player.getInventory().add(new core.Item(I.HERB_BOX, 1, { "farming:rewards": Array.from({ length: 7 }, () => ({ id: herb, count: 1 })) }), false);
    const event = { player, itemId: I.HERB_BOX, slot: 0, option: "Bank-all" };
    require("../plugins/skills/farming/Guild.Farming").rewardItem(event);
    assert.equal(banked(player, herb), mode === "ultimate" ? 0 : 7);
    const box = player.getInventory().forSlot(0);
    assert.deepEqual([box.getId(), box.getMetaValue("farming:rewards")?.length], mode === "ultimate" ? [I.HERB_BOX, 7] : [-1, undefined]);
  });

  test(`a drift net's Bank catch, game mode ${mode}`, (t) => {
    const Nets = require("../plugins/skills/hunter/DriftNets.Hunter");
    const Context = require("../plugins/skills/hunter/Context.Hunter");
    const player = actor(t, mode);
    player.setRegistered(true);
    player.setAttribute("bot-skip-persistence", true);
    for (const skill of [core.Skill.HUNTER, core.Skill.FISHING]) player.getSkillManager().setMaxLevel(skill, 70);
    t.mock.method(Context, "questComplete", () => true);
    Nets.state(player).until = -1;
    Nets.enter(player);
    t.after(() => { Nets.cleanup({ player }); player.setRegistered(false); });
    lockPin(player);
    const anchor = player.getPrivateArea().getObjects().find((object) => Nets.bases.has(object.getId()));
    const at = anchor.getLocation();
    player.setLocation(new core.Location(at.getX() - 1, at.getY(), at.getZ()));
    const net = Nets.state(player).nets[anchor.getId()] = { count: 3, rewards: [[I.OYSTER, 3]] };
    player.getInventory().add(new core.Item(I.NUMULITE, 5), false);
    t.mock.method(Context, "choose", (_player, entries) => entries.find(([text]) => text.startsWith("Bank catch"))[1]());
    Nets.harvest({ player, object: anchor });
    const ultimate = mode === "ultimate";
    assert.deepEqual([banked(player, I.OYSTER), player.getInventory().getAmount(I.NUMULITE)], ultimate ? [0, 5] : [3, 0]);
    assert.equal(Nets.state(player).nets[anchor.getId()], ultimate ? net : undefined, "the catch stays in the net");
  });

  test(`the crew's Bank-cargo, game mode ${mode}`, (t) => {
    const BankCargo = require("../plugins/skills/sailing/crew/BankCargo.Crew");
    const Crew = require("../plugins/skills/sailing/crew/Common.Crew");
    const { content } = require("../plugins/skills/sailing/SailingContent.Sailing");
    const player = actor(t, mode);
    lockPin(player);
    t.mock.method(Crew, "isRecruited", () => true);
    const cargo = [{ id: I.OYSTER, amount: 3 }];
    const dock = content().docks.find((candidate) => candidate.landing);
    player.setLocation(new core.Location(dock.landing.x, dock.landing.y, dock.landing.z));
    player.getSailing().boats.push({ slot: 0, location: { kind: "docked", dock: dock.id }, cargo, hotspotData: [] });
    const asked = t.mock.method(MultiChatboxPrompt, "showPrompt", () => {});
    BankCargo.startBanking(player, null, Crew.all().find((crew) => crew.stats[Crew.STAT.DECKHANDINESS] >= 2));
    assert.equal(asked.mock.callCount(), mode === "ultimate" ? 0 : 1, "refused at once, or asked to confirm");
    assert.equal(player.messages.includes(NO_BANK), mode === "ultimate");
    assert.deepEqual(cargo, [{ id: I.OYSTER, amount: 3 }]);
  });
}
