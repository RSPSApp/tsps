// Run after `yarn build`: node --test tests/imbued-items-uncharge.test.cjs
// Uncharge on the items the Nightmare Zone and Soul Wars imbue: it asks, and "Yes." turns that item into the plain one
// and gives back the whole price in that shop's points (Wiki, Nightmare Zone; Soul Wars Reward Shop), Nightmare Zone
// points only for an item marked when it was imbued with them. Every plugin loaded, a real Player, the native
// inventory_action and dialogue_continue packets.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("imbued-items-uncharge");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const Grave = require("../plugins/world/gravestones/Grave.Gravestones");
const NightmareZone = require("../plugins/minigames/nightmarezone/Common.NightmareZone");
const NightmareZoneRewards = require("../plugins/minigames/nightmarezone/Rewards.NightmareZone");
const SoulWars = require("../plugins/minigames/soulwars/Common.SoulWars");

const INVENTORY = 149 << 16;
const PROMPT = (219 << 16) | 1;
const YES = 1;
const NO = 2;
const FULL = "Not enough space in your inventory.";
const CANT = "You can't be refunded for that right now, so it stays imbued.";
const TARNS_DIARY = 10587;

let core;
const id = (gameval) => CacheDefinitions.getObjId(gameval);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function owner(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`imbued${owner.count = (owner.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const sendMessage = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { messages.push(text); return sendMessage(text, ...rest); };
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  const turn = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      c.processTurnPackets();
      core.World.process();
      p.needsPlacement = false;
    }
  };
  const uncharge = (slot = 0, itemId = p.getInventory().getItems()[slot].getId()) => c.dispatch([{
    type: "inventory_action", slot, itemId, widgetId: INVENTORY, option: "Uncharge",
    optionIndex: CacheDefinitions.getItem(itemId).inventoryActions.indexOf("Uncharge") + 1,
  }]);
  const answer = (childIndex) => c.dispatch([{ type: "dialogue_continue", widgetId: PROMPT, childIndex }]);
  return {
    p, c, messages, turn,
    inventory: p.getInventory(),
    put: (slot, itemId, amount = 1) => { p.getInventory().setItem(slot, new core.Item(itemId, amount)); return p.getInventory().getItems()[slot]; },
    /** The imbued item `gameval`; a Nightmare Zone one is imbued there, for points handed out for it. */
    imbued(slot, gameval, meta = null) {
      const items = p.getInventory();
      const made = id(gameval), said = messages.length;
      if (!gameval.startsWith("nzone_")) items.setItem(slot, new core.Item(made, 1, meta));
      else {
        const [base] = [...CacheDefinitions.getEnumValues(815)].find(([, imbued]) => Number(imbued) === made);
        items.setItem(slot, new core.Item(Number(base), 1, meta));
        NightmareZone.addPoints(p, NightmareZoneRewards.imbuePrice(Number(base), p));
        NightmareZoneRewards.upgrades({ player: p, slot: slot * 2, opId: 1 });
        messages.length = said; // Dominic's line, and a salve amulet's Ardougne diary task
      }
      assert.equal(items.getItems()[slot].getId(), made, gameval);
      return items.getItems()[slot];
    },
    fill: (itemId) => { for (let s = 0; s < 28; s++) if (p.getInventory().getItems()[s].getId() < 0) p.getInventory().setItem(s, new core.Item(itemId, 1)); },
    at: (slot) => p.getInventory().getItems()[slot].getId(),
    count: (itemId) => p.getInventory().getAmount(itemId),
    points: () => NightmareZone.points(p),
    zeal: () => SoulWars.getVarp(p, "zeal_tokens"),
    prompt: () => MultiChatboxPrompt.getPending(p),
    uncharge: async (...args) => { await uncharge(...args); turn(); },
    answer: async (child) => { await answer(child); turn(); },
    send: async (...packets) => { await c.dispatch(packets); turn(); },
  };
}

/** [plain, x] for every pair of the Nightmare Zone's own enum, x being the name its imbued forms share. */
const pairs = () => [...CacheDefinitions.getEnumValues(815)].map(([base, nzone]) => [Number(base), CacheDefinitions.getObjNames().get(Number(nzone)).replace(/^nzone_/, "")]);
const hasUncharge = (itemId) => CacheDefinitions.getItem(itemId)?.inventoryActions?.includes("Uncharge");

test("every item the Nightmare Zone or Soul Wars imbues asks, and gives back its plain item and its whole price", async (t) => {
  const f = owner(t);
  const seen = { nzone_: 0, sw_: 0 };
  for (const [base, name] of pairs()) {
    for (const prefix of ["nzone_", "sw_"]) {
      const imbued = id(prefix + name);
      if (!hasUncharge(imbued) || (prefix === "nzone_" && name.startsWith("black_mask"))) continue;
      seen[prefix]++;
      f.imbued(0, prefix + name);
      const before = { points: f.points(), zeal: f.zeal() };
      await f.uncharge();
      assert.deepEqual(f.prompt(), { title: "Remove the imbue?", options: ["Yes.", "No."] }, prefix + name);
      assert.equal(f.at(0), imbued, "nothing changes before the answer");
      await f.answer(YES);
      assert.equal(f.at(0), base, prefix + name);
      const paid = { points: f.points() - before.points, zeal: f.zeal() - before.zeal };
      const slot = CacheDefinitions.getEnumValues(3545).get(imbued);
      assert.deepEqual(paid, prefix === "nzone_"
        ? { points: NightmareZoneRewards.imbuePrice(base, f.p), zeal: 0 }
        : { points: 0, zeal: CacheDefinitions.getEnumValues(3543).get(slot) }, prefix + name);
      assert.ok(paid.points + paid.zeal > 0, "something came back");
    }
  }
  // The rings (seers, archers, warrior, berserker, gods, tyrannical, treasonous, granite, suffering twice) and the
  // salve amulets (2); Soul Wars' eleven black masks too. The Nightmare Zone's masks are SlayerHelmet's.
  assert.deepEqual(seen, { nzone_: 12, sw_: 23 });
  assert.deepEqual(f.messages, []);
});

test("\"No.\", or leaving the question open, changes nothing", async (t) => {
  const f = owner(t);
  f.imbued(0, "nzone_berzerker_ring");
  await f.uncharge();
  await f.answer(NO);
  assert.equal(f.prompt(), null);
  await f.answer(YES);
  await f.uncharge();
  f.turn(5);
  assert.deepEqual([f.at(0), f.points()], [id("nzone_berzerker_ring"), 0]);
});

test("one imbue is paid back once: a second click, a second answer, on the same tick or on every later one", async (t) => {
  for (const [gameval, base, balance, price] of [
    ["nzone_berzerker_ring", 6737, "points", 650_000], ["sw_berzerker_ring", 6737, "zeal", 260],
  ]) {
    const f = owner(t);
    const imbued = id(gameval);
    const option = CacheDefinitions.getItem(imbued).inventoryActions.indexOf("Uncharge") + 1;
    const click = { type: "inventory_action", slot: 0, itemId: imbued, widgetId: INVENTORY, option: "Uncharge", optionIndex: option };
    const yes = { type: "dialogue_continue", widgetId: PROMPT, childIndex: YES };
    f.imbued(0, gameval);
    await f.send(click, click, yes, yes, click, yes);
    for (let tick = 0; tick < 8; tick++) await f.send(click, yes);
    assert.deepEqual([f.at(0), f[balance]()], [base, price], gameval);
  }
});

test("the item has to be there still, in that slot, when the answer comes", async (t) => {
  const f = owner(t);
  const ring = id("nzone_seer_ring");
  const gone = {
    gone: () => f.inventory.setItem(0, new core.Item(-1, 0)),
    "moved to another slot": () => f.send({ type: "inventory_move", from: 0, to: 5 }),
    "put on": () => f.send({ type: "inventory_action", slot: 0, itemId: ring, widgetId: INVENTORY, option: "Wear", optionIndex: CacheDefinitions.getItem(ring).inventoryActions.indexOf("Wear") + 1 }),
    "another one in its slot": () => f.imbued(0, "nzone_seer_ring"),
    "a plain one in its slot": () => f.put(0, 6731),
  };
  for (const [what, leave] of Object.entries(gone)) {
    for (let s = 0; s < 28; s++) f.inventory.setItem(s, new core.Item(-1, 0));
    f.p.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(-1, 0));
    f.imbued(0, "nzone_seer_ring");
    await f.uncharge();
    assert.ok(f.prompt(), what);
    await leave();
    await f.answer(YES);
    assert.equal(f.points(), 0, `${what}: nothing is paid`);
    const kept = f.count(ring) + (f.p.getEquipment().getItems()[core.Equipment.RING_SLOT].getId() === ring ? 1 : 0);
    assert.equal(kept, what === "gone" || what.startsWith("a plain") ? 0 : 1, `${what}: a ring still imbued stays imbued`);
  }
});

test("points and tokens need no room; the scroll does", async (t) => {
  const f = owner(t);
  for (const [slot, gameval] of ["nzone_salve_amulet", "sw_salve_amulet_e", "pvpa_berzerker_ring"].entries()) f.imbued(slot, gameval);
  f.fill(1333);
  for (const slot of [0, 1, 2]) {
    await f.uncharge(slot);
    await f.answer(YES);
  }
  assert.deepEqual([0, 1, 2].map(f.at), [id("crystalshard_necklace"), id("lotr_crystalshard_necklace_upgrade"), id("pvpa_berzerker_ring")]);
  assert.deepEqual([f.points(), f.zeal()], [800_000, 320]);
  assert.deepEqual(f.messages, [FULL]);
  f.inventory.setItem(27, new core.Item(-1, 0));
  await f.uncharge(2);
  await f.answer(YES);
  assert.deepEqual([f.at(2), f.at(27)], [6737, core.ItemIdentifiers.SCROLL_OF_IMBUING]);
});

test("Nightmare Zone points stop at 2,147,483,647: the imbue stays when its price would pass that", async (t) => {
  const f = owner(t);
  const ring = f.imbued(0, "nzone_granite_ring");
  NightmareZone.addPoints(f.p, 2_147_483_647 - 499_999);
  await f.uncharge();
  await f.answer(YES);
  assert.deepEqual([ring.getId(), f.points()], [id("nzone_granite_ring"), 2_147_483_647 - 499_999]);
  assert.deepEqual(f.messages, [CANT]);
  NightmareZone.addPoints(f.p, -1);
  await f.uncharge();
  await f.answer(YES);
  assert.deepEqual([ring.getId(), f.points()], [id("granite_ring"), 2_147_483_647]);
});

test("with the Hard Combat Achievement rewards claimed, half comes back, as an imbue then costs", async (t) => {
  const f = owner(t);
  for (const [slot, gameval] of ["nzone_berzerker_ring", "sw_berzerker_ring", "sw_black_mask_5"].entries()) f.imbued(slot, gameval);
  const { emitCustomEvent } = PM;
  t.mock.method(PM, "emitCustomEvent", function (name, event) {
    if (name !== "combat-achievements:tier" || event.player !== f.p) return emitCustomEvent.apply(this, arguments);
    event.unlocked = event.claimed = true;
    return undefined;
  });
  for (const slot of [0, 1, 2]) {
    await f.uncharge(slot);
    await f.answer(YES);
  }
  assert.deepEqual([f.points(), f.zeal()], [325_000, 130 + 250]);
});

test("a ring of suffering keeps its recoil charges, and its recoil (ours)", async (t) => {
  const f = owner(t);
  for (const [slot, gameval, plain] of [
    [0, "nzone_zenyte_ring_enchanted", "zenyte_ring_enchanted"],
    [1, "sw_zenyte_ring_enchanted_recoil", "zenyte_ring_enchanted_recoil"],
  ]) {
    const ring = f.imbued(slot, gameval, { "ring-of-suffering:charges": 4_240 });
    await f.uncharge(slot);
    await f.answer(YES);
    assert.equal(ring.getId(), id(plain), gameval);
    assert.equal(ring.getMetaValue("ring-of-suffering:charges"), 4_240);
  }
});

test("a preset's copy gives nothing back", async (t) => {
  const f = owner(t);
  for (const [slot, gameval] of ["nzone_berzerker_ring", "sw_salve_amulet", "sw_black_mask"].entries()) {
    f.imbued(slot, gameval, { [core.Item.PRESET_META]: true });
    await f.uncharge(slot);
    assert.equal(f.prompt(), null);
    await f.answer(YES);
    assert.equal(f.at(slot), id(gameval));
  }
  assert.deepEqual([f.points(), f.zeal()], [0, 0]);
});

test("an item that was not imbued with points is refused, and stays imbued", async (t) => {
  const f = owner(t);
  for (const [, name] of pairs()) {
    const imbued = id(`nzone_${name}`);
    if (!hasUncharge(imbued) || name.startsWith("black_mask")) continue;
    f.put(0, imbued);
    f.messages.length = 0;
    await f.uncharge();
    await f.answer(YES);
    assert.deepEqual([f.at(0), f.points(), f.zeal(), f.messages], [imbued, 0, 0, [CANT]], name);
    assert.equal(f.inventory.getValidItems().length, 1, "no scroll either");
  }
});

test("once uncharged the item is a plain one again: a scroll's imbue on it gives back the scroll, not points", async (t) => {
  const f = owner(t);
  const ring = f.imbued(0, "nzone_berzerker_ring");
  await f.uncharge();
  await f.answer(YES);
  assert.deepEqual([ring.getId(), ring.getMeta(), f.points()], [6737, null, 650_000]);
  const scroll = f.put(1, core.ItemIdentifiers.SCROLL_OF_IMBUING);
  PM.emitItemOnItem({ player: f.p, usedItem: scroll, usedItemId: scroll.getId(), usedItemSlot: 1, usedWithItem: ring, usedWithItemId: 6737, usedWithItemSlot: 0, handled: false });
  assert.equal(f.at(0), id("pvpa_berzerker_ring"));
  await f.uncharge();
  await f.answer(YES);
  assert.deepEqual([f.at(0), f.count(core.ItemIdentifiers.SCROLL_OF_IMBUING), f.points()], [6737, 1, 650_000]);
});

test("an item imbued with points is still paid back after the bank, a save, a death and its grave", async (t) => {
  const f = owner(t);
  const ring = id("nzone_seer_ring");
  f.imbued(0, "nzone_seer_ring");
  f.p.getBank(0).open();
  core.Bank.deposit(f.p, ring, 0, 1, false);
  assert.equal(f.count(ring), 0, "banked");
  core.Bank.withdraw(f.p, ring, f.p.getBank(0).getSlotForItemId(ring), 1, 0);
  assert.equal(f.count(ring), 1, "and back");
  f.p.getPacketSender().sendInterfaceRemoval();

  const codec = new JsonPlayerPersistence();
  const saved = JSON.stringify(PlayerSave.fromPlayer(f.p), codec.replacer.bind(codec));
  const back = owner(t);
  codec.hydratePlayerSave(JSON.parse(saved, codec.reviver.bind(codec))).applyToPlayer(back.p);
  assert.equal(back.count(ring), 1, "loaded");

  PM.emitCustomEvent("gravestones:met-death", { player: back.p });
  back.p.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId("gravestone_disable_warning"), 1);
  back.p.setSkullTimer(100); // nothing is kept
  back.p.setHitpoints(0);
  back.turn(12);
  assert.equal(back.count(ring), 0, "lost");
  back.p.setLocation(new core.Location(3222, 3218, 0));
  back.put(27, core.ItemIdentifiers.COINS, 1_000_000); // the grave's fee
  const grave = Grave.npcOf(back.p);
  await back.send({ type: "npc_option", index: grave.getIndex(), clickType: 3 });
  back.turn(3);
  assert.equal(back.count(ring), 1, "looted from the grave");

  await back.uncharge(back.inventory.getSlotForItemId(ring));
  await back.answer(YES);
  assert.deepEqual([back.count(6731), back.points()], [1, 650_000]);
});

test("Tarn's diary keeps what an imbued salve amulet carries: its price is still paid back, a preset's never", async (t) => {
  const f = owner(t);
  const enchant = (slot) => PM.emitItemOnItem({
    player: f.p, usedItem: f.inventory.getItems()[27], usedItemId: TARNS_DIARY, usedItemSlot: 27,
    usedWithItem: f.inventory.getItems()[slot], usedWithItemId: f.at(slot), usedWithItemSlot: slot, handled: false,
  });
  f.put(27, TARNS_DIARY);
  for (const [preset, paid] of [[false, 800_000], [true, 0]]) {
    f.imbued(0, "nzone_salve_amulet", preset ? { [core.Item.PRESET_META]: true } : null);
    enchant(0);
    assert.equal(f.at(0), id("nzone_salve_amulet_e"));
    await f.uncharge();
    await f.answer(YES);
    assert.deepEqual([f.at(0), f.points()], preset ? [id("nzone_salve_amulet_e"), 0] : [id("lotr_crystalshard_necklace_upgrade"), paid]);
    NightmareZone.addPoints(f.p, -f.points());
  }
});

test("the Nightmare Zone's black masks and the scroll's salve amulets stay with their own plugins", async (t) => {
  const f = owner(t);
  f.put(0, id("nzone_black_mask"));
  await f.uncharge();
  assert.equal(f.prompt().title, "Remove the charges from this item?");
  await f.answer(YES);
  assert.deepEqual([f.at(0), f.count(core.ItemIdentifiers.SCROLL_OF_IMBUING)], [core.ItemIdentifiers.BLACK_MASK, 1]);
  f.put(2, id("pvpa_salve_amulet"));
  await f.uncharge(2);
  assert.equal(f.prompt().title, "Remove the imbue?");
  await f.answer(YES);
  assert.deepEqual([f.at(2), f.count(core.ItemIdentifiers.SCROLL_OF_IMBUING), f.points()], [core.ItemIdentifiers.SALVE_AMULET, 2, 0]);
});
