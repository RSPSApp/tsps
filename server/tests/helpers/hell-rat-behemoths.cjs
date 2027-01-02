// A player at one of the four curtains of Evil Dave's basement, for the hell-rat behemoth tests: every plugin loaded, real
// packets, World.process ticks. `log` holds what the player is shown, by tick from the last `mark()`.
const assert = require("node:assert/strict");
const { scenario } = require("./scenario.cjs");
const { PluginManager: PM } = require("../../dist/plugins/PluginManager");
const { ClientConnection } = require("../../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../../dist/game/model/menu/MultiChatboxPrompt");
const { CURTAINS } = require("../../plugins/npcs/hellratbehemoths/Curtains.HellRatBehemoths");

const [NORTH, NORTH_WEST, SOUTH_WEST, SOUTH] = CURTAINS;
const CURTAIN = 539, BEHEMOTH = 6793, OVERLAY = (161 << 16) | 1, FADE = 174;
/** The pet's item and the follower it becomes. */
const KITTEN = { item: 1559, follower: 5595 }, CAT = { item: 1562, follower: 1620 }, OVERGROWN = { item: 1568, follower: 5599 }, HELLCAT = { item: 7582, follower: 1625 }, WILY = { item: 6555, follower: 5584 };
/** Fixed dice: at WIN every blow of a grown cat lands and none of the rat's, at LOSE the other way round, at MISS none does. */
const WIN = 0.6, LOSE = 0.1, MISS = 0.99;
const [DAVE_DONE, DAVE_NOT_DONE] = [16, 0];

const realRandom = Math.random;
/** player -> what notes down their cat's and their behemoth's lines, animations and splats. */
const watched = new WeakMap();
let watching = false;
function watchNpcs(core) {
  if (watching) return;
  watching = true;
  const npcs = core.NPC.prototype;
  for (const [method, kind, read] of [["forceChat", "says", (text) => text], ["performAnimation", "does", (animation) => animation.getId()], ["showHitsplat", "splat", (damage, splat, health) => `${damage} (${splat.mine}) ${health.current}/${health.max}`]]) {
    const real = npcs[method];
    npcs[method] = function (...args) {
      const owner = this.getOwner?.();
      if (owner) watched.get(owner)?.(`${this.getId() === BEHEMOTH ? "rat" : "cat"} ${kind}`, read(...args));
      return real.apply(this, args);
    };
  }
}

/**
 * A player at `curtain`, with `cat` at their heels or (`packed`) in the pack. `log` holds what they are shown, by tick from the
 * last `mark()`: the fades, the boxes, the overhead lines, the splats, the player's own animations.
 */
async function visitor(t, { curtain = SOUTH_WEST, cat = CAT, packed = false, items = [], roll = MISS, dave = DAVE_DONE, setup = {} } = {}) {
  const s = await scenario(t, { at: curtain.stand, quests: { "Recipe for Disaster": 4 }, ...setup });
  const { player, core } = s, I = core.ItemIdentifiers;
  player.setAttribute("recipe-for-disaster:rescues", dave);
  const v = { ...s, curtain, tick: 0, log: [], messages: [], roll };
  Math.random = () => v.roll;
  t.after(() => { Math.random = realRandom; });
  watchNpcs(core);
  const note = (kind, value) => v.log.push([v.tick, kind, value]);
  const wrap = (object, name, before) => {
    const original = object[name];
    object[name] = function (...args) { before.apply(this, args); return original.apply(this, args); };
  };
  const sender = player.getPacketSender();
  wrap(sender, "mountSubInterface", (at, group, type, options) => {
    if (at === OVERLAY && group === FADE) note("fade", `${options.postScripts[0].args[1] === 255 ? "out" : "in"} ${options.postScripts[0].args[4]}`);
  });
  wrap(sender, "sendSoundEffect", (id) => note("sound", id));
  wrap(sender, "sendAreaSound", (id) => note("sound", id));
  wrap(player, "sendMessage", (text) => v.messages.push(text));
  wrap(player, "performAnimation", (animation) => note("anim", animation.getId()));
  watched.set(player, note);
  const connection = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  connection.player = player;
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets(), () => true, () => connection.lastQueuedWorldClick());
  const send = (packet) => connection.dispatch([packet]);

  v.send = send;
  v.id = (value) => (typeof value === "string" ? I[value] : value);
  v.npcId = (value) => (typeof value === "string" ? core.NpcIdentifiers[value] : value);
  v.step = async (n = 1) => { for (let i = 0; i < n; i++) { v.tick++; await s.ticks(1); } };
  v.mark = () => { v.tick = -1; v.log.length = 0; v.messages.length = 0; };
  v.kinds = (...kinds) => v.log.filter(([, kind]) => kinds.includes(kind));
  v.follower = () => player.getAttribute("pets:current") ?? null;
  v.at = () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
  v.inside = () => player.getPrivateArea() !== null;
  v.box = () => { const line = player.getDialogueManager().getCurrent(); return line?.getText?.() ?? null; };
  v.menu = () => { const menu = MultiChatboxPrompt.getPending(player); return menu ? { title: menu.title, options: menu.options.map((option) => option.text ?? option) } : null; };
  /** A source tile as it is where the player is: in the copy, or in the basement. */
  v.tile = ([x, y]) => { const base = v.inside() ? v.base : [0, 0]; return [x + base[0], y + base[1]]; };
  v.has = (id) => player.getInventory().getAmount(v.id(id));
  v.floor = (id) => [...core.World.getItems()].filter((item) => item && !item.isPendingRemoval() && item.getOwner() === player.getUsername() && item.getItem().getId() === v.id(id));
  v.rats = () => [...core.World.getNpcs()].filter((npc) => npc && npc.getId() === BEHEMOTH && npc.getOwner?.() === player && npc.isRegistered());
  v.enter = () => { const [x, y] = v.tile(curtain.stand); return send({ type: "object_option", id: CURTAIN, x, y, clickType: 1 }); };
  v.use = (item) => {
    const [x, y] = v.tile(curtain.stand), slot = player.getInventory().getSlotForItemId(v.id(item));
    return send({ type: "item_on_object", objectId: CURTAIN, x, y, itemId: v.id(item), slot, widgetId: 149 << 16 });
  };
  v.useOnCat = (item) => send({ type: "item_on_npc", targetIndex: v.follower().getIndex(), itemId: v.id(item), slot: player.getInventory().getSlotForItemId(v.id(item)), widgetId: 149 << 16 });
  v.choose = (index) => send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index });
  v.proceed = () => {
    const group = player.getPacketSender().getChatboxGroupId();
    return send({ type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : group === 193 ? 0 : 5), childIndex: group === 193 ? 1 : -1 });
  };
  v.walk = ([dx, dy]) => send({ type: "move", worldX: player.getLocation().getX() + dx, worldY: player.getLocation().getY() + dy, modifierFlags: 0 });
  /** Enter, "Insert your cat", and on to the tick the box about walking away is up (3); 4 with it closed. */
  v.goIn = async () => {
    await v.enter();
    await v.step(2);
    if (!v.menu()) { await v.proceed(); await v.step(1); }
    assert.ok(v.menu(), `the menu, not ${v.box()} ${JSON.stringify(v.messages)}`);
    await v.choose(1);
    v.mark();
    await v.step(3);
    assert.equal(v.inside(), true, "in the copy");
    v.base = [v.at()[0] - curtain.stand[0], v.at()[1] - curtain.stand[1]];
    await v.step(1);
  };
  /** Out of the world as a logout leaves it, with nothing of theirs left behind: before a test's next player. */
  v.logOut = async () => { player.requestLogout(); await v.step(2); s.leaveWorld(); };
  v.fight = async () => { await v.goIn(); await v.proceed(); await v.step(1); };

  for (const [item, amount = 1] of items.map((entry) => [entry].flat())) player.getInventory().adds(v.id(item), amount);
  if (cat) {
    player.getInventory().adds(v.id(cat.item), 1);
    if (!packed) {
      PM.emitCustomEvent("pets:summon", { player, itemId: v.id(cat.item) });
      player.getInventory().deleteNumber(v.id(cat.item), 1);
    }
  }
  await v.step(2);
  if (cat && !packed) assert.equal(v.follower()?.getId(), v.npcId(cat.follower), "the cat follows");
  v.mark();
  return v;
}

module.exports = { visitor, BEHEMOTH, CURTAINS, NORTH, NORTH_WEST, SOUTH_WEST, SOUTH, KITTEN, CAT, OVERGROWN, HELLCAT, WILY, WIN, LOSE, MISS, DAVE_NOT_DONE };
