// Run after `yarn build`: node --test tests/pete-kayers-challenges.test.cjs
//
// Pete Kayer's rewards: ancient fabric on the imbued god capes and max capes, the imbued ancient
// cape on the max cape, his vouchers and final challenge at Justine's shop, and his crate. Every
// plugin is loaded and every use and click goes through ClientConnection.dispatch: a native fixture.
// Only the emote is asked of its resolver.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-challenges");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");

const Lms = require("../plugins/minigames/lms/Common.LastManStanding");
const { TEXT, TOTAL_LEVEL, FINAL_CHALLENGE_VARBIT } = require("../plugins/minigames/PeteKayersChallenges.plugin")._test;

/** Pete Kayer's tile (Wiki), a short walk from his crate. */
const FEROX = [3139, 3630];
const CRATE = [3138, 3633];
const YES = 1;
/** Justine's Trade (op 3 in the cache). */
const TRADE = 3;
const NEEDS_HOOD = "You need your max cape hood to be able to combine those.";
const PRESET = "Preset items cannot be used for this.";
const NEEDS_WIN = "You need to win a game of Last Man Standing before you can buy tradeable rewards.";
const MAX_STACK = 2147483647;

let core;
let id;
let next = 5400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  id = (name) => {
    const found = core.CacheDefinitions.getObjId(name);
    assert.ok(found > 0, `${name} is in the cache`);
    return found;
  };
  assert.equal(new ShopDefinitionLoader().load(), true);
  core.ShopManager.initialize();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...FEROX);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, items = []) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("peteqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(FEROX[0], FEROX[1], 0));
  p.needsPlacement = false;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => {
    messages.push(message);
    return p.getPacketSender();
  });
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  items.forEach((item, slot) => p.getInventory().setItem(slot, Array.isArray(item) ? new core.Item(id(item[0]), item[1]) : new core.Item(id(item), 1)));
  return { p, c, inv: p.getInventory(), messages };
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

function drain(f) {
  for (let i = 0; i < 12; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
}

const useOn = (f, slot, targetSlot) => send(f, {
  type: "inventory_use_on", slot, itemId: f.inv.getItems()[slot].getId(),
  target: { kind: "inventory", slot: targetSlot, itemId: f.inv.getItems()[targetSlot].getId() },
});
const pending = (f) => core.MultiChatboxPrompt.getPending(f.p);
const held = (f) => f.inv.getItems().filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]);
const ones = (...names) => names.map((name) => [id(name), 1]);
const completeFinalChallenge = (f) => f.p.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(FINAL_CHALLENGE_VARBIT), 1);

test("ancient fabric turns each imbued god cape into the ancient one, used either way round", async (t) => {
  const pairs = [
    ["ma2_saradomin_cape", "ma2_zaros_cape"],
    ["ma2_zamorak_cape", "ma2_zaros_cape"],
    ["ma2_guthix_cape", "ma2_zaros_cape"],
    ["deadman_ma2_saradomin_cape", "deadman_ma2_zaros_cape"],
    ["deadman_ma2_zamorak_cape", "deadman_ma2_zaros_cape"],
    ["deadman_ma2_guthix_cape", "deadman_ma2_zaros_cape"],
  ];
  for (const [cape, ancient] of pairs) {
    for (const items of [["pvptut_fabric", cape], [cape, "pvptut_fabric"]]) {
      const f = actor(t, items);
      await useOn(f, 0, 1);
      assert.deepEqual(held(f), ones(ancient), `${items.join(" on ")} makes ${ancient}`);
    }
  }
});

test("ancient fabric does nothing to a plain god cape, or to one that is ancient already", async (t) => {
  for (const cape of ["saradomin_cape", "ma2_zaros_cape", "skillcape_max", "skillcape_max_zaros"]) {
    const f = actor(t, ["pvptut_fabric", cape]);
    await useOn(f, 0, 1);
    assert.deepEqual(held(f), ones("pvptut_fabric", cape), cape);
  }
});

test("the imbued ancient cape combines with the max cape and hood, and a knife takes it apart", async (t) => {
  const f = actor(t, ["ma2_zaros_cape", "skillcape_max", "skillcape_max_hood"]);
  await useOn(f, 0, 1);
  assert.ok(pending(f), "it asks first, as for every cape");
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: YES });
  assert.deepEqual(held(f).sort(), ones("skillcape_max_zaros", "skillcape_max_hood_zaros").sort());

  f.inv.add(new core.Item(core.ItemIdentifiers.KNIFE, 1), false);
  const slotOf = (itemId) => f.inv.getItems().findIndex((item) => item?.getId() === itemId);
  await useOn(f, slotOf(core.ItemIdentifiers.KNIFE), slotOf(id("skillcape_max_zaros")));
  for (let i = 0; i < 4 && !pending(f); i++) {
    await send(f, { type: "dialogue_continue", widgetId: f.p.getPacketSender().chatboxGroupId << 16, childIndex: -1 });
  }
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: YES });
  assert.deepEqual(held(f).sort(), ones("ma2_zaros_cape", "skillcape_max", "skillcape_max_hood").concat([[core.ItemIdentifiers.KNIFE, 1]]).sort());
});

test("ancient fabric turns each imbued god max cape and its hood into the ancient pair", async (t) => {
  for (const god of ["saradomin2", "zamorak2", "guthix2"]) {
    const cape = `skillcape_max_${god}`;
    const hood = `skillcape_max_hood_${god}`;
    const f = actor(t, [cape, "pvptut_fabric", hood]);
    await useOn(f, 1, 0);
    assert.deepEqual(held(f), ones("skillcape_max_zaros", "skillcape_max_hood_zaros"), god);

    const bare = actor(t, [cape, "pvptut_fabric"]);
    await useOn(bare, 0, 1);
    assert.deepEqual(held(bare), ones(cape, "pvptut_fabric"), "without the hood nothing is used up");
    assert.ok(bare.messages.includes(NEEDS_HOOD));
  }
});

test("a preset cape, fabric or hood is never used up", async (t) => {
  const names = ["skillcape_max_guthix2", "pvptut_fabric", "skillcape_max_hood_guthix2"];
  for (const [preset, message] of [[0, PRESET], [1, PRESET], [2, NEEDS_HOOD]]) {
    const f = actor(t, names);
    f.inv.getItems()[preset].setMetaValue(core.Item.PRESET_META, true);
    await useOn(f, 1, 0);
    assert.deepEqual(held(f), ones(...names), names[preset]);
    assert.deepEqual(f.messages, [message], names[preset]);
  }
});

test("the imbued ancient max cape has every max cape's emote", (t) => {
  const { resolveSkillcapeEmote } = require("../plugins/interface/Emotes.plugin")._test;
  const emote = (cape) => {
    const f = actor(t);
    f.p.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(id(cape), 1));
    return resolveSkillcapeEmote(f.p, { core });
  };
  assert.ok(emote("skillcape_max_guthix2"));
  assert.deepEqual(emote("skillcape_max_zaros"), emote("skillcape_max_guthix2"));
});

test("the ancient capes need the levels the capes they come from do", async (t) => {
  const wear = async (f) => {
    await send(f, { type: "inventory_action", widgetId: 149 << 16, itemId: f.inv.getItems()[0].getId(), slot: 0, option: "Wear", optionIndex: 2 });
    drain(f);
    return f.messages.splice(0);
  };
  const MAGIC = 75; // the cache's own requirement on the cape (params 434 and 436)
  const capes = ["saradomin", "zamorak", "guthix", "zaros"].flatMap((god) => [`ma2_${god}_cape`, `deadman_ma2_${god}_cape`]);
  for (const cape of capes) {
    const f = actor(t, [cape]);
    f.p.getSkillManager().setMaxLevels(core.Skill.MAGIC, MAGIC - 1, false);
    assert.deepEqual(await wear(f), [`You are not a high enough level to use this item.<br>You need to have a Magic level of ${MAGIC}.`], cape);
    assert.deepEqual(held(f), ones(cape));
    f.p.getSkillManager().setMaxLevels(core.Skill.MAGIC, MAGIC, false);
    await wear(f);
    assert.equal(f.p.getEquipment().getItems()[core.Equipment.CAPE_SLOT].getId(), id(cape));
  }
  for (const piece of ["skillcape_max_zaros", "skillcape_max_hood_zaros"]) {
    const f = actor(t, [piece]);
    assert.match((await wear(f))[0], /^You are not a high enough level to use this item\.<br>You need to have an? \w+ level of 99\.$/, piece);
    assert.deepEqual(held(f), ones(piece));
  }
});

function npcBeside(t, npcId, name) {
  const npc = core.NPC.create(npcId, new core.Location(FEROX[0] + 1, FEROX[1], 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  assert.equal(npc.getDefinition().getName(), name);
  return npc;
}
const justine = (t) => npcBeside(t, Lms.npcId("br_reward_shopkeeper"), "Justine");

async function useOnNpc(f, npc, slot) {
  await send(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: f.inv.getItems()[slot].getId(), slot, widgetId: 149 << 16 });
  drain(f);
}

test("Pete's vouchers used on Justine become a Last Man Standing point each", async (t) => {
  const npc = justine(t);
  const f = actor(t, [["pvptut_reward_voucher", 25]]);
  f.p.setAttribute(Lms.POINTS_ATTRIBUTE, 5);
  await useOnNpc(f, npc, 0);
  assert.equal(Lms.points(f.p), 30);
  assert.deepEqual(held(f), []);
  assert.equal(f.p.getPacketSender().getVarp(Lms.data.shop.pointsVarp), 30, "the points varp follows");
  assert.ok(f.messages.includes("You have earned <col=ef1020>25 points</col>. Total: <col=ef1020>30</col>."));

  const full = actor(t, [["pvptut_reward_voucher", 25]]);
  full.p.setAttribute(Lms.POINTS_ATTRIBUTE, MAX_STACK - 10);
  await useOnNpc(full, npc, 0);
  assert.equal(Lms.points(full.p), MAX_STACK, "no further than the points varp counts");
  assert.deepEqual(held(full), [[id("pvptut_reward_voucher"), 15]], "and the rest stay with the player");

  const preset = actor(t, [["pvptut_reward_voucher", 25]]);
  preset.inv.getItems()[0].setMetaValue(core.Item.PRESET_META, true);
  await useOnNpc(preset, npc, 0);
  assert.equal(Lms.points(preset.p), 0);
  assert.deepEqual(held(preset), [[id("pvptut_reward_voucher"), 25]]);
  assert.deepEqual(preset.messages, [PRESET]);
});

test("Pete's vouchers are worth nothing to anyone but Justine", async (t) => {
  const f = actor(t, [["pvptut_reward_voucher", 25]]);
  await useOnNpc(f, npcBeside(t, Lms.npcId("br_host_main"), "Lisa"), 0);
  assert.equal(Lms.points(f.p), 0);
  assert.deepEqual(held(f), [[id("pvptut_reward_voucher"), 25]]);
});

test("completing the final challenge unlocks Justine's tradeable rewards without a win", async (t) => {
  const slot = Lms.data.shop.stock.findIndex((entry) => entry?.[0] === "tablet_wildycrabs");
  const [name, price] = Lms.data.shop.stock[slot];
  assert.equal(core.ItemDefinition.forId(id(name)).isTradeable(), true, "a tradeable single reward");
  const npc = justine(t);
  const shop = Lms.interfaceId("br_reward_shop");
  const shopOpen = (f) => f.p.getPacketSender().isSubInterfaceOpen(shop) === true;
  const trade = async (f) => {
    await send(f, { type: "npc_option", index: npc.getIndex(), clickType: TRADE });
    drain(f);
  };
  const confirm = (f) => {
    const widgetId = Lms.component("br_reward_shop:confirm");
    return send(f, { type: "widget_action", widgetId, groupId: shop, childId: widgetId & 0xffff, buttonNum: 1, opId: 1, slot, itemId: -1 });
  };

  const locked = actor(t);
  locked.p.setAttribute(Lms.POINTS_ATTRIBUTE, price);
  await trade(locked);
  assert.equal(shopOpen(locked), false);
  assert.equal(locked.p.getDialogueManager().isActive(), true, "she explains the win first");
  await send(locked, { type: "dialogue_continue", widgetId: locked.p.getPacketSender().chatboxGroupId << 16, childIndex: -1 });
  assert.equal(shopOpen(locked), true);
  await confirm(locked);
  assert.deepEqual(held(locked), []);
  assert.ok(locked.messages.includes(NEEDS_WIN));

  const f = actor(t);
  f.p.setAttribute(Lms.POINTS_ATTRIBUTE, price);
  completeFinalChallenge(f);
  await trade(f);
  assert.equal(f.p.getDialogueManager().isActive(), false, "she opens the shop without her line about a win");
  assert.equal(shopOpen(f), true);
  await confirm(f);
  assert.deepEqual(held(f), ones(name));
  assert.equal(Lms.points(f.p), 0);
});

/** Raises skills in turn, each to 99 at most, until the total level is `level`. */
function raiseTotal(p, level) {
  const skills = p.getSkillManager();
  for (const skill of core.Skill.values()) {
    if (skills.getTotalLevel() >= level) return;
    skills.setMaxLevels(skill, Math.min(99, skills.getMaxLevel(skill) + level - skills.getTotalLevel()), false);
  }
}

test("Pete's crate gives ancient fabric after the final challenge, at a total level of 750", async (t) => {
  const crate = core.CacheDefinitions.getLocId("pvptut_reward_crate");
  const loot = async (f) => {
    await send(f, { type: "object_option", id: crate, x: CRATE[0], y: CRATE[1], clickType: 1 });
    drain(f);
    return f.messages.splice(0);
  };

  const f = actor(t);
  raiseTotal(f.p, TOTAL_LEVEL);
  assert.deepEqual(await loot(f), [TEXT.notCompleted]);
  completeFinalChallenge(f);
  assert.deepEqual(await loot(f), [TEXT.looted]);
  assert.deepEqual(held(f), ones("pvptut_fabric"));

  const low = actor(t);
  completeFinalChallenge(low);
  raiseTotal(low.p, TOTAL_LEVEL - 1);
  assert.equal(low.p.getSkillManager().getTotalLevel(), TOTAL_LEVEL - 1);
  assert.deepEqual(await loot(low), [TEXT.totalLevel]);
  assert.deepEqual(held(low), []);

  const full = actor(t, Array(28).fill("rake"));
  raiseTotal(full.p, TOTAL_LEVEL);
  completeFinalChallenge(full);
  assert.deepEqual(await loot(full), [TEXT.noRoom]);
  assert.equal(full.inv.getAmount(id("pvptut_fabric")), 0);
});
