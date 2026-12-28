// Run after `yarn build`: node --test tests/confliction-gauntlets-making.test.cjs
// Making the Confliction gauntlets (crafting/ConflictionGauntlets.Crafting.js, docs/confliction-gauntlets.md): Mokhaiotl
// cloth, a tormented bracelet and 10,000 demon tears, in a bank, 83 Crafting and 70 Smithing (Wiki: Confliction gauntlets).
// The boxes, their order and the 27 ticks are rsprox 3342's (ticks 4617 to 4806). Every click is the packet a client sends,
// through ClientConnection with every plugin loaded.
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
const { TEXT, MAKING_TICKS, TEARS } = require("../plugins/skills/crafting/ConflictionGauntlets.Crafting")._test;

const PACK = 149 << 16;
/** Falador's west bank, where rsprox 3342 made them, and the street where it was refused. */
const BANK = [2946, 3369];
const STREET = [2974, 3369];
/** The slots of rsprox 3342. */
const [BRACELET_SLOT, TEARS_SLOT, CLOTH_SLOT] = [15, 16, 17];
const DOUBLE_BOX = 11, ITEM_BOX = 193, MENU = 219;

let core, I, next = 2710;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function members(t, value) {
  const saved = core.WorldDefinition.isMembersWorld;
  t.after(() => { core.WorldDefinition.isMembersWorld = saved; });
  core.WorldDefinition.isMembersWorld = () => value;
}

/** A player with the cloth, the bracelet and `tears` in rsprox 3342's slots, standing in Falador's west bank. */
function crafter(t, { at = BANK, tears = 12739, crafting = 99, smithing = 99, boosted = {} } = {}) {
  members(t, true);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("gaunt" + next); p.setRegistered(true);
  p.setLocation(new core.Location(at[0], at[1], 0)); p.needsPlacement = false;
  const skills = p.getSkillManager();
  for (const [skill, level, now] of [[core.Skill.CRAFTING, crafting, boosted.crafting], [core.Skill.SMITHING, smithing, boosted.smithing]]) {
    skills.setMaxLevel(skill, level, false).setCurrentLevel(skill, now ?? level, false)
      .setExperience(skill, skills.constructor.EXP_ARRAY[level - 1], false);
  }
  const connection = new ClientConnection(channel);
  connection.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex()); core.TaskManager.cancelTasks(p);
  });
  const pack = p.getInventory();
  pack.setItem(BRACELET_SLOT, new core.Item(I.TORMENTED_BRACELET, 1));
  if (tears) pack.setItem(TEARS_SLOT, new core.Item(I.DEMON_TEAR, tears));
  pack.setItem(CLOTH_SLOT, new core.Item(I.MOKHAIOTL_CLOTH, 1));

  // What the client is shown, by the tick it comes on.
  const shown = [];
  let tick = 0, box = null;
  const sender = p.getPacketSender();
  const watch = (name, note) => {
    const real = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { note(...args); return real(...args); });
  };
  watch("sendChatboxInterface", (group) => { box = { tick, group, items: [], text: null, held: false }; shown.push(box); });
  watch("sendString", (text, uid) => { if (box && uid >>> 16 === box.group && text !== "Click here to continue") box.text = text; });
  watch("sendItemOnInterfaces", (uid, id) => { if (box && uid >>> 16 === box.group) box.items.push(id); });
  watch("sendClientScript", (id, ...args) => {
    if (id === 2868) box.held = args[0] === "";
    if (id === 58) box.text = args.join("|");
  });
  const plays = [], xp = [], chat = [];
  watch("sendExpDrop", (skill, amount) => xp.push([tick, skill.getName(), amount]));
  watch("sendMessage", (text) => chat.push([tick, text]));
  watch("sendTypedMessage", (_type, text) => chat.push([tick, text]));
  t.mock.method(p, "performAnimation", (animation) => plays.push([tick, "seq", animation.getId()]));
  t.mock.method(p, "performGraphic", (graphic) => plays.push([tick, "spotanim", graphic.id]));

  const turn = () => {
    p.resetUpdating();
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    tick++;
    core.TaskManager.process();
    connection.processTurnPackets();
    const queue = p.getMovementQueue();
    queue.beginCycle();
    if (queue.hasPendingWork()) queue.process();
    core.TaskManager.processWalkTo(p.getIndex());
  };
  /** The packets, then the turn they are handled in. */
  const send = async (...packets) => { await connection.dispatch(packets); turn(); };
  const idAt = (slot) => pack.getItems()[slot]?.getId() ?? -1;
  const usePacket = (from, on) => ({ type: "inventory_use_on", slot: from, itemId: idAt(from), target: { kind: "inventory", slot: on, itemId: idAt(on) } });
  const use = (from, on) => send(usePacket(from, on));
  const group = () => sender.getChatboxGroupId();
  const next_ = () => send({ type: "dialogue_continue", widgetId: (group() << 16) | (group() === DOUBLE_BOX ? 4 : 0), childIndex: group() === DOUBLE_BOX ? -1 : 0 });
  const answer = (option) => send({ type: "dialogue_continue", widgetId: (MENU << 16) | 1, childIndex: option });
  /** The cloth on the bracelet, the box, the menu and Yes: the making starts on this tick, which is returned. */
  const begin = async () => { await use(CLOTH_SLOT, BRACELET_SLOT); await next_(); await answer(1); return tick; };
  const slots = () => [BRACELET_SLOT, TEARS_SLOT, CLOTH_SLOT].map((slot) => [idAt(slot), Math.max(0, pack.getItems()[slot]?.getAmount() ?? 0)]);
  return { p, pack, shown, plays, xp, chat, turn, send, use, usePacket, next: next_, answer, begin, slots, group, idAt, now: () => tick, last: () => shown.at(-1) };
}

const untouched = (tears = 12739) => [[I.TORMENTED_BRACELET, 1], [I.DEMON_TEAR, tears], [I.MOKHAIOTL_CLOTH, 1]];
/** What the making holds the player with: the runner's lock, the dropped clicks and the blocked walk (a death blocks that too). */
const held = (p) => p.getAttribute("agility.obstacle") != null || p.getCombat().isAnimationStalled();
const busy = (p) => held(p) || p.getMovementQueue().isMovementBlocked();
function said(s, group, text) {
  const { group: shownGroup, text: shownText, items } = s.last() ?? {};
  assert.deepEqual([shownGroup, shownText], [group, text]);
  if (group === DOUBLE_BOX) assert.deepEqual(items, [I.MOKHAIOTL_CLOTH, I.TORMENTED_BRACELET], "the cloth, then the bracelet");
}

test("cloth on the bracelet in a bank: the box, the menu, 27 ticks, then the gauntlets in the bracelet's slot (rsprox 3342 t4774-4806)", async (t) => {
  const s = crafter(t);
  await s.use(CLOTH_SLOT, BRACELET_SLOT);
  said(s, DOUBLE_BOX, TEXT.question);
  assert.ok(s.chat.some(([, text]) => text === TEXT.question.replaceAll("<br>", " ")), "the box goes to the chat in one line");
  await s.next();
  said(s, MENU, "Do you wish to make a pair of confliction gauntlets?|Yes.|No.");
  assert.deepEqual(s.slots(), untouched());
  await s.answer(1);
  const start = s.now();
  said(s, ITEM_BOX, "You carefully craft a pair of confliction gauntlets.");
  assert.deepEqual([s.last().tick, s.last().held, s.last().items], [start, true, [I.CONFLICTION_GAUNTLETS]], "the box comes at once, with no continue");
  assert.deepEqual(s.plays, [[start, "seq", 12403], [start, "spotanim", 3369]]);
  for (let n = 1; n < 27; n++) {
    s.turn();
    assert.deepEqual([s.slots(), s.xp.length, busy(s.p)], [untouched(), 0, true], `nothing is taken or given ${n} ticks in`);
  }
  s.turn();
  assert.equal(s.now() - start, 27);
  assert.deepEqual(s.slots(), [[I.CONFLICTION_GAUNTLETS, 1], [I.DEMON_TEAR, 2739], [-1, 0]]);
  const rate = core.GameConstants.EXPERIENCE_MULTIPLIER;
  assert.deepEqual(s.xp, [[s.now(), "Crafting", 500 * rate], [s.now(), "Smithing", 100 * rate]]);
  said(s, ITEM_BOX, TEXT.made);
  assert.deepEqual([s.last().tick, s.last().held], [s.now(), false], "and the box has its continue");
  assert.equal(busy(s.p), false);
  assert.equal(s.plays.length, 2, "nothing cuts the animation off");
  await s.next();
  assert.equal(s.group(), -1, "the continue closes it");
});

test("every pair of the three items asks, either way round", async (t) => {
  for (const [from, on] of [[CLOTH_SLOT, BRACELET_SLOT], [BRACELET_SLOT, CLOTH_SLOT], [TEARS_SLOT, BRACELET_SLOT],
    [BRACELET_SLOT, TEARS_SLOT], [TEARS_SLOT, CLOTH_SLOT], [CLOTH_SLOT, TEARS_SLOT]]) {
    const s = crafter(t, { tears: TEARS });
    await s.use(from, on);
    said(s, DOUBLE_BOX, TEXT.question);
  }
});

test("outside a bank a box says so, before anything about the tears (t4617)", async (t) => {
  const s = crafter(t, { at: STREET, tears: 0 });
  await s.use(CLOTH_SLOT, BRACELET_SLOT);
  said(s, DOUBLE_BOX, "Creating a pair of confliction gauntlets requires you to<br>be in a bank.");
  await s.next();
  assert.equal(s.group(), -1, "and no question follows");
});

test("with an item short, a box lists the three (t4698, t4739)", async (t) => {
  const list = "Creating a pair of confliction gauntlets requires some<br>mokhaiotl cloth, a tormented bracelet and 10,000 demon<br>tears.";
  const none = crafter(t, { tears: 0 });
  await none.use(CLOTH_SLOT, BRACELET_SLOT);
  said(none, DOUBLE_BOX, list);
  const few = crafter(t, { tears: TEARS - 1 });
  await few.use(CLOTH_SLOT, BRACELET_SLOT);
  said(few, DOUBLE_BOX, list);
  const cloth = crafter(t);
  cloth.pack.setItem(CLOTH_SLOT, new core.Item(-1, 0));
  await cloth.use(TEARS_SLOT, BRACELET_SLOT);
  said(cloth, DOUBLE_BOX, list);
});

test("83 Crafting and 70 Smithing are needed, and a boost counts", async (t) => {
  for (const levels of [{ crafting: 82 }, { smithing: 69 }, { crafting: 83, boosted: { crafting: 82 } }]) {
    const s = crafter(t, levels);
    await s.use(CLOTH_SLOT, BRACELET_SLOT);
    said(s, DOUBLE_BOX, TEXT.levels);
    assert.deepEqual(s.slots(), untouched());
  }
  for (const levels of [{ crafting: 83, smithing: 70 }, { crafting: 80, smithing: 67, boosted: { crafting: 83, smithing: 70 } }]) {
    const s = crafter(t, levels);
    await s.use(CLOTH_SLOT, BRACELET_SLOT);
    said(s, DOUBLE_BOX, TEXT.question);
  }
});

test("a boost that runs out during the 27 ticks doesn't stop them", async (t) => {
  const s = crafter(t, { crafting: 80, boosted: { crafting: 83 } });
  await s.begin();
  s.turn();
  s.p.getSkillManager().setCurrentLevel(core.Skill.CRAFTING, 82, false);
  for (let n = 1; n < MAKING_TICKS; n++) s.turn();
  assert.equal(s.idAt(BRACELET_SLOT), I.CONFLICTION_GAUNTLETS);
});

test("No closes the menu and keeps everything", async (t) => {
  const s = crafter(t);
  await s.use(CLOTH_SLOT, BRACELET_SLOT);
  await s.next();
  await s.answer(2);
  assert.equal(s.group(), -1);
  assert.equal(busy(s.p), false);
  for (let n = 0; n <= MAKING_TICKS; n++) s.turn();
  assert.deepEqual(s.slots(), untouched());
});

test("Yes asks again: tears gone, moved out of the bank or a boost over while the menu waited", async (t) => {
  for (const [change, text] of [
    [(s) => s.pack.setItem(TEARS_SLOT, new core.Item(-1, 0)), TEXT.items],
    [(s) => s.p.setLocation(new core.Location(STREET[0], STREET[1], 0)), TEXT.bank],
    [(s) => s.p.getSkillManager().setCurrentLevel(core.Skill.CRAFTING, 82, false), TEXT.levels],
  ]) {
    const s = crafter(t);
    await s.use(CLOTH_SLOT, BRACELET_SLOT);
    await s.next();
    change(s);
    await s.answer(1);
    said(s, DOUBLE_BOX, text);
    assert.equal(busy(s.p), false);
    for (let n = 0; n <= MAKING_TICKS; n++) s.turn();
    assert.equal(s.pack.getAmount(I.CONFLICTION_GAUNTLETS), 0);
  }
});

test("clicks during the making do nothing, on every tick: the same use, Yes, a walk, a drop and a wear", async (t) => {
  const s = crafter(t);
  const start = await s.begin();
  const drop = core.CacheDefinitions.getItem(I.TORMENTED_BRACELET).inventoryActions.indexOf("Drop") + 1;
  while (s.now() - start < MAKING_TICKS - 1) {
    await s.send(s.usePacket(CLOTH_SLOT, BRACELET_SLOT),
      { type: "dialogue_continue", widgetId: (MENU << 16) | 1, childIndex: 1 },
      { type: "dialogue_continue", widgetId: ITEM_BOX << 16, childIndex: 0 },
      { type: "inventory_action", slot: BRACELET_SLOT, itemId: I.TORMENTED_BRACELET, widgetId: PACK, option: "Drop", optionIndex: drop },
      { type: "inventory_action", slot: BRACELET_SLOT, itemId: I.TORMENTED_BRACELET, widgetId: PACK, option: "Wear", optionIndex: 2 },
      { type: "move", worldX: BANK[0], worldY: BANK[1] + 1, modifierFlags: 0, run: false });
    assert.deepEqual(s.slots(), untouched(), `${s.now() - start} ticks in`);
    assert.deepEqual([s.p.getLocation().getX(), s.p.getLocation().getY()], BANK);
  }
  s.turn();
  assert.deepEqual(s.slots(), [[I.CONFLICTION_GAUNTLETS, 1], [I.DEMON_TEAR, 2739], [-1, 0]]);
  assert.equal(s.xp.length, 2);
  for (let n = 0; n <= MAKING_TICKS; n++) s.turn();
  assert.equal(s.pack.getAmount(I.CONFLICTION_GAUNTLETS), 1);
  assert.equal(s.xp.length, 2, "paid once");
});

test("a death, a logout or a move by something else ends it on any tick: nothing taken, nothing made, the player free", async (t) => {
  const ends = {
    death: (s) => { s.p.setHitpoints(0); s.turn(); },
    logout: (s) => PM.emitPlayerLogout({ player: s.p, username: s.p.getUsername() }),
    move: (s) => { s.p.moveTo(new core.Location(STREET[0], STREET[1], 0)); s.turn(); },
  };
  for (const [name, end] of Object.entries(ends)) {
    for (const after of [0, 1, 13, 25, 26]) {
      const s = crafter(t);
      await s.begin();
      for (let n = 0; n < after; n++) s.turn();
      assert.equal(s.group(), ITEM_BOX);
      end(s);
      assert.deepEqual([s.slots(), s.xp.length, name === "death" ? held(s.p) : busy(s.p)], [untouched(), 0, false], `${name} ${after} ticks in`);
      assert.equal(s.p.hasFlag("combat:no-retaliate"), false, `${name} ${after} ticks in: fights back again`);
      assert.equal(s.group(), -1, `${name} ${after} ticks in: the box with no continue goes`);
      for (let n = 0; n <= MAKING_TICKS; n++) s.turn();
      assert.equal(s.pack.getAmount(I.CONFLICTION_GAUNTLETS), 0, `${name} ${after} ticks in`);
    }
  }
});

test("a stack of logs being cut stops at the use, before the box", async (t) => {
  const s = crafter(t);
  const [KNIFE, LOGS] = [0, 1];
  s.pack.setItem(KNIFE, new core.Item(I.KNIFE, 1));
  for (let n = 0; n < 10; n++) s.pack.setItem(LOGS + n, new core.Item(I.LOGS, 1));
  s.p.getSkillManager().setMaxLevel(core.Skill.FLETCHING, 99, false).setCurrentLevel(core.Skill.FLETCHING, 99, false);
  await s.use(KNIFE, LOGS);
  await s.send({ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 10 });
  while (s.pack.getAmount(I.LOGS) === 10 && s.now() < 12) s.turn();
  const left = s.pack.getAmount(I.LOGS);
  assert.ok(left > 0 && left < 10, `the cutting runs (${left} left)`);
  s.xp.length = 0;
  await s.begin();
  const animations = s.plays.length;
  for (let n = 0; n < MAKING_TICKS; n++) s.turn();
  assert.equal(s.idAt(BRACELET_SLOT), I.CONFLICTION_GAUNTLETS);
  assert.deepEqual([s.pack.getAmount(I.LOGS), s.plays.length, s.xp.map(([, skill]) => skill)], [left, animations, ["Crafting", "Smithing"]]);
});

test("a hit during the making isn't answered, and is again afterwards", async (t) => {
  const s = crafter(t);
  s.p.setAutoRetaliate(true);
  const guard = core.NPC.create(core.NpcIdentifiers.GUARD, new core.Location(BANK[0] + 1, BANK[1], 0));
  core.World.getNpcs().add(guard);
  guard.setRegistered(true);
  t.after(() => core.World.getNpcs().remove(guard));
  /** Whether the player turns on the guard for a hit landing now. */
  const answers = () => {
    core.CombatFactory.handleRetaliation(guard, s.p);
    s.turn();
    const target = s.p.getCombat().getTarget();
    s.p.getCombat().setTarget(null);
    return target === guard;
  };
  assert.equal(answers(), true, "before it");
  await s.begin();
  for (let n = 1; n < MAKING_TICKS; n++) assert.equal(answers(), false, `${n} ticks in`);
  s.turn();
  assert.equal(s.idAt(BRACELET_SLOT), I.CONFLICTION_GAUNTLETS);
  assert.equal(answers(), true, "after it");
});

test("the bracelet gone from the pack on the last tick: nothing taken, nothing made", async (t) => {
  const s = crafter(t);
  await s.begin();
  for (let n = 1; n < MAKING_TICKS; n++) s.turn();
  s.pack.setItem(BRACELET_SLOT, new core.Item(-1, 0));
  s.turn();
  assert.deepEqual(s.slots(), [[-1, 0], [I.DEMON_TEAR, 12739], [I.MOKHAIOTL_CLOTH, 1]]);
  said(s, DOUBLE_BOX, TEXT.items);
  assert.equal(busy(s.p), false);
});

test("two players make theirs side by side", async (t) => {
  const [a, b] = [crafter(t), crafter(t)];
  await a.begin();
  await b.begin();
  // The ticks are the world's: b's three turns moved a's making on too.
  for (let n = 0; n < MAKING_TICKS; n++) b.turn();
  for (const s of [a, b]) assert.deepEqual(s.slots(), [[I.CONFLICTION_GAUNTLETS, 1], [I.DEMON_TEAR, 2739], [-1, 0]]);
});

test("preset copies are refused, at the click and when the only bracelet is one", async (t) => {
  const s = crafter(t);
  s.pack.getItems()[BRACELET_SLOT].setMetaValue(core.Item.PRESET_META, true);
  await s.use(CLOTH_SLOT, BRACELET_SLOT);
  assert.equal(s.group(), -1);
  assert.ok(s.chat.some(([, text]) => text === "Preset items cannot be used for this."));
  await s.use(TEARS_SLOT, CLOTH_SLOT);
  assert.equal(s.group(), -1);
  assert.deepEqual(s.slots(), untouched());
});

test("the ornamented bracelet, notes and a free world get no answer from it", async (t) => {
  const or = crafter(t);
  or.pack.setItem(BRACELET_SLOT, new core.Item(I.TORMENTED_BRACELET_OR_, 1));
  await or.use(CLOTH_SLOT, BRACELET_SLOT);
  assert.equal(or.group(), -1);
  const noted = crafter(t);
  noted.pack.setItem(BRACELET_SLOT, new core.Item(I.TORMENTED_BRACELET_2, 1));
  await noted.use(CLOTH_SLOT, BRACELET_SLOT);
  assert.equal(noted.group(), -1);
  const free = crafter(t);
  core.WorldDefinition.isMembersWorld = () => false;
  await free.use(CLOTH_SLOT, BRACELET_SLOT);
  assert.equal(free.group(), -1);
});
