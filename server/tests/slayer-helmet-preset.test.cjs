// Run after `yarn build`: node --test tests/slayer-helmet-preset.test.cjs
// Preset copies (untradeable, unbankable, preset, as Presets.PvpMode tags them) never become plain items through the
// Slayer helmet: Disassemble, assembling, a scroll of imbuing, a recolour's head and Uncharge refuse them, and where
// the pack holds a plain copy too, that one is used up. Every plugin loaded, a real Player, the native packets.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("slayer-helmet-preset");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const INVENTORY = 149 << 16;
const REFUSED = "Preset items cannot be used for this.";
let core, I, Item, NmzCommon, NmzRewards, PARTS, MARKS;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  ({ ItemIdentifiers: I, Item } = core);
  NmzCommon = require("../plugins/minigames/nightmarezone/Common.NightmareZone");
  NmzRewards = require("../plugins/minigames/nightmarezone/Rewards.NightmareZone");
  PM.emitServerStartup({});
  PARTS = [I.EARMUFFS, I.FACEMASK, I.NOSE_PEG, I.SPINY_HELMET, I.ENCHANTED_GEM];
  // All three as a preset sets them, and each alone.
  const each = [Item.UNTRADEABLE_META, Item.UNBANKABLE_META, Item.PRESET_META];
  MARKS = [each, ...each.map((mark) => [mark])];
});
after(() => PM.emitServerShutdown({}));

const marked = (id, marks = MARKS[0]) => new Item(id, 1, Object.fromEntries(marks.map((mark) => [mark, true])));

function owner(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`presethelm${owner.count = (owner.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  p.getSkillManager().setMaxLevels(core.Skill.CRAFTING, 55, false);
  p.getSkillManager().setCurrentLevel(core.Skill.CRAFTING, 55, false);
  for (const name of ["slayer_helm_unlocked", "slayer_unlock_helm_black"]) p.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(name), 1);
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => { messages.push(message); return p.getPacketSender(); });
  const inv = p.getInventory(), items = () => inv.getItems();
  const send = async (packet) => { await c.dispatch([packet]); c.processTurnPackets(); };
  const f = {
    p, inv, items,
    /** These items (or ids) from slot 0 on and nothing else. */
    fill(...pack) {
      for (let slot = 0; slot < 28; slot++) {
        const given = pack[slot];
        inv.setItem(slot, given instanceof Item ? given : new Item(given ?? -1, given ? 1 : 0));
      }
      messages.length = 0;
      return items().slice(0, pack.length);
    },
    held: () => items().filter((item) => item.getId() > 0),
    ids: () => f.held().map((item) => item.getId()).sort((a, b) => a - b),
    use: (a, b) => send({ type: "inventory_use_on", itemId: a.getId(), slot: items().indexOf(a),
      target: { kind: "inventory", id: b.getId(), slot: items().indexOf(b) } }),
    option: (item, option) => send({ type: "inventory_action", slot: items().indexOf(item), itemId: item.getId(), widgetId: INVENTORY,
      option, optionIndex: CacheDefinitions.getItem(item.getId()).inventoryActions.indexOf(option) + 1 }),
    prompt: () => core.MultiChatboxPrompt.getPending(p),
    choose: (option) => send({ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID,
      childIndex: f.prompt().options.indexOf(option) + 1 }),
    /** `act` is refused with one line and changes nothing: the same items, ids and marks, and no question. */
    async refuses(act, what) {
      const state = () => items().map((item) => [item, item.getId(), item.getAmount(), JSON.stringify(item.getMeta())]);
      const before = state();
      messages.length = 0;
      await act();
      assert.deepEqual(messages, [REFUSED], `${what}: one line`);
      assert.equal(f.prompt() ?? null, null, `${what}: no question`);
      const now = state();
      before.forEach((row, slot) => row.forEach((value, i) => assert.equal(now[slot][i], value, `${what}: slot ${slot} is unchanged`)));
    },
  };
  return f;
}
const sorted = (ids) => [...ids].sort((a, b) => a - b);

test("a preset Slayer helmet isn't taken apart; a plain one beside it is", async (t) => {
  const f = owner(t);
  for (const id of [I.SLAYER_HELMET, I.SLAYER_HELMET_I_, I.BLACK_SLAYER_HELMET]) for (const marks of MARKS) {
    const [preset] = f.fill(marked(id, marks), id);
    await f.refuses(() => f.option(preset, "Disassemble"), `${id} ${marks}`);
  }
  const [preset, plain] = f.fill(marked(I.SLAYER_HELMET), I.SLAYER_HELMET);
  await f.option(plain, "Disassemble");
  assert.deepEqual(f.ids(), sorted([I.SLAYER_HELMET, I.BLACK_MASK, ...PARTS]));
  assert.ok(f.items().includes(preset), "the preset helmet stays");
});

test("a preset mask, part or scroll makes no helmet", async (t) => {
  const f = owner(t);
  for (const marks of MARKS) for (let at = 0; at <= PARTS.length; at++) {
    const pack = f.fill(...[I.BLACK_MASK, ...PARTS].map((id, slot) => (slot === at ? marked(id, marks) : id)));
    await f.refuses(() => f.use(pack[0], pack[1]), `marked slot ${at}, mask on earmuffs`);
    await f.refuses(() => f.use(pack[2], pack[3]), `marked slot ${at}, facemask on nose peg`);
  }
  const pack = f.fill(I.BLACK_MASK, ...PARTS, marked(I.SCROLL_OF_IMBUING));
  await f.refuses(() => f.use(pack[6], pack[1]), "marked scroll on earmuffs");
});

test("with a plain and a preset copy of everything, the plain ones make the helmet", async (t) => {
  const f = owner(t), all = [I.BLACK_MASK, ...PARTS];
  const pack = f.fill(...all.map((id) => marked(id)), ...all), presets = pack.slice(0, all.length);
  await f.use(pack[8], pack[9]);
  assert.deepEqual(f.ids(), sorted([I.SLAYER_HELMET, ...all]));
  for (const preset of presets) assert.ok(f.items().includes(preset), `the preset ${preset.getId()} stays`);
  assert.equal(f.held().find((item) => item.getId() === I.SLAYER_HELMET).isUntradeable(), false, "a plain helmet from plain parts");
});

test("a scroll of imbuing: neither a preset scroll nor a preset item, and the clicked scroll is the one used", async (t) => {
  const f = owner(t);
  for (const id of [I.BLACK_MASK, I.BLACK_MASK_10_, I.SLAYER_HELMET, I.BLACK_SLAYER_HELMET]) for (const marks of MARKS) {
    let pack = f.fill(marked(id, marks), I.SCROLL_OF_IMBUING);
    await f.refuses(() => f.use(pack[1], pack[0]), `scroll on marked ${id}`);
    pack = f.fill(id, marked(I.SCROLL_OF_IMBUING, marks));
    await f.refuses(() => f.use(pack[1], pack[0]), `marked scroll on ${id}`);
  }
  const [mask, preset, plain] = f.fill(I.BLACK_MASK, marked(I.SCROLL_OF_IMBUING), I.SCROLL_OF_IMBUING);
  await f.use(plain, mask);
  assert.equal(mask.getId(), I.BLACK_MASK_I_);
  assert.deepEqual(f.held(), [mask, preset], "the plain scroll is used up");
});

test("a recolour's head: neither a preset head nor a preset helmet, and Yes takes the plain head", async (t) => {
  const f = owner(t);
  for (const marks of MARKS) {
    let pack = f.fill(marked(I.SLAYER_HELMET, marks), I.KBD_HEADS);
    await f.refuses(() => f.use(pack[1], pack[0]), "head on a marked helmet");
    pack = f.fill(I.SLAYER_HELMET, marked(I.KBD_HEADS, marks));
    await f.refuses(() => f.use(pack[1], pack[0]), "marked head on a helmet");
  }
  const [helmet, preset, plain] = f.fill(I.SLAYER_HELMET, marked(I.KBD_HEADS), I.KBD_HEADS);
  await f.use(plain, helmet);
  await f.choose("Yes");
  assert.equal(helmet.getId(), I.BLACK_SLAYER_HELMET);
  assert.deepEqual(f.held(), [helmet, preset], "the plain head is used up");
});

test("Uncharge on a preset black mask (i) gives no scroll; points paid for its imbue still come back", async (t) => {
  const f = owner(t);
  for (const id of [I.BLACK_MASK_I_, I.BLACK_MASK_10_I_]) for (const marks of MARKS) {
    const [preset] = f.fill(marked(id, marks));
    await f.refuses(() => f.option(preset, "Uncharge"), `${id} ${marks}`);
  }
  f.fill(marked(I.BLACK_MASK));
  NmzCommon.addPoints(f.p, 1_250_000);
  NmzRewards.upgrades({ player: f.p, slot: 0, opId: 1 });
  assert.equal(NmzCommon.points(f.p), 0, "paid");
  await f.option(f.items()[0], "Uncharge");
  await f.choose("Yes.");
  assert.equal(NmzCommon.points(f.p), 1_250_000, "refunded");
  assert.deepEqual(f.ids(), [I.BLACK_MASK], "no scroll");
  assert.equal(f.items()[0].isPresetItem(), true, "still a preset mask");
});
