// Run after `yarn build`: node --test tests/twisted-relic-hunter-cane.test.cjs
// The worn Twisted cane's "Twisted Relic Emote" refuses without the full Twisted relic hunter (t3) set, with the
// live game message (rsprox_transcripts/229/00688.txt tick 3438, normal world 367: IF_BUTTON2 on wornitems:slot3).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Cane = require("../plugins/items/TwistedRelicHunterCane.plugin");

let core = null;
const WORN_SLOT3 = (387 << 16) | 18; // wornitems:slot3, the weapon slot

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  Cane.register(PluginManager.createApi("TwistedRelicHunterCane"));
});

function actor(t, names) {
  const player = new Player(null, new core.Location(2029, 5764, 0));
  player.setIndex(3100 + Math.floor(Math.random() * 500));
  player.setUsername("twisted-cane-test");
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.getSession = () => ({ sendClientPacket: () => true, write() {} });
  const messages = [];
  player.sendMessage = (message) => messages.push(message);
  const animations = [];
  const graphics = [];
  t.mock.method(player, "performAnimation", (animation) => animations.push(animation.getId()));
  const heights = [];
  t.mock.method(player, "performGraphic", (graphic) => { graphics.push(graphic.getId()); heights.push(graphic.getHeight()); });
  const sounds = [];
  t.mock.method(player.getPacketSender(), "sendSound", (id, volume, delay) => { sounds.push([id, delay]); return player.getPacketSender(); });
  for (const name of names) {
    const id = core.CacheDefinitions.getObjId(name);
    const cached = core.CacheDefinitions.getItem(id);
    assert.ok(cached.wearPos >= 0, `${name} is wearable`);
    player.getEquipment().setItem(cached.wearPos, new core.Item(id, 1));
  }
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const connection = new ClientConnection(channel);
  connection.player = player;
  const click = (buttonNum) => connection.dispatch([{ type: "widget_action", widgetId: WORN_SLOT3,
    groupId: 387, childId: 18, buttonNum, slot: -1, itemId: -1 }], true);
  t.after(() => player.setRegistered(false));
  return { player, messages, animations, graphics, heights, sounds, click };
}

const SET = ["twisted_relic_hunter_hat_t3", "twisted_relic_hunter_top_t3", "twisted_relic_hunter_legs_t3",
  "twisted_relic_hunter_boots_t3"];

test("the cane's worn Twisted Relic Emote without the full t3 set sends the live message and no emote", async (t) => {
  for (const worn of [[], SET.slice(0, 3), ["twisted_relic_hunter_hat_t2", ...SET.slice(1)]]) {
    const h = actor(t, ["twisted_cane", ...worn]);
    await h.click(2);
    assert.deepEqual(h.messages, ["You must be wearing the full set of Twisted Relic hunter (T3) to use this emote."]);
    assert.deepEqual(h.animations, []);
    assert.deepEqual(h.sounds, []);
    assert.equal(h.player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId(), core.CacheDefinitions.getObjId("twisted_cane"));
  }
});

test("with the full t3 set worn the option plays the relic unlock emote and sends nothing", async (t) => {
  const h = actor(t, ["twisted_cane", ...SET]);
  await h.click(2);
  assert.deepEqual(h.messages, []);
  assert.deepEqual(h.animations, [core.CacheDefinitions.getSeqId("human_relic_unlock")]);
  assert.deepEqual(h.graphics, [core.CacheDefinitions.getSpotanimId("league_twisted_relic_unlock_spot")]);
  // rsprox 230/02843 t80 (normal world): the spotanim at height 92 and four synth sounds.
  assert.deepEqual(h.heights, [92]);
  assert.deepEqual(h.sounds, [[4215, 8], [4211, 44], [4213, 80], [4212, 104]]);
});

// Wiki (Twisted cane): "This emote cannot be performed while in combat." The Emotes tab's busy/combat gate and message.
test("in combat the worn Twisted Relic Emote is refused like the emotes tab, with no emote", async (t) => {
  const h = actor(t, ["twisted_cane", ...SET]);
  const attacker = new Player(null, new core.Location(2030, 5764, 0));
  attacker.setIndex(3700 + Math.floor(Math.random() * 200));
  attacker.setUsername("twisted-cane-attacker");
  attacker.setRegistered(true);
  t.after(() => attacker.setRegistered(false));
  h.player.getCombat().setUnderAttack(attacker);
  assert.ok(require("../dist/game/content/combat/CombatFactory").CombatFactory.inCombat(h.player), "the attacker puts the player in combat");
  await h.click(2);
  assert.deepEqual(h.messages, ["You cannot do this right now."]);
  assert.deepEqual(h.animations, []);
  assert.deepEqual(h.graphics, []);
  assert.deepEqual(h.sounds, []);
});

test("a click during an emote stall is ignored silently", async (t) => {
  const h = actor(t, ["twisted_cane", ...SET]);
  h.player.getCombat().setAnimationStall(5);
  await h.click(2);
  assert.deepEqual(h.messages, []);
  assert.deepEqual(h.animations, []);
  assert.deepEqual(h.sounds, []);
});

test("the emote stops skilling and following like the emotes tab", async (t) => {
  const h = actor(t, ["twisted_cane", ...SET]);
  const stopped = t.mock.method(h.player.getSkillManager(), "stopSkillable");
  const leader = new Player(null, new core.Location(2031, 5764, 0));
  h.player.setFollowing(leader);
  await h.click(2);
  assert.equal(stopped.mock.callCount(), 1);
  assert.equal(h.player.getFollowing(), null);
  assert.deepEqual(h.animations, [core.CacheDefinitions.getSeqId("human_relic_unlock")]);
});
