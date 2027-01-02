const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { Server } = require("../dist/Server");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");

const jail = [3123, 3243, 0];
const furnace = [2975, 3369, 0];
const village = [3113, 3261, 0];
let I, N;
before(async () => {
  h.key = "prince_ali_rescue";
  await h.setup([jail, furnace, village], { definitions: true });
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
  h.tick = h.worldTick;
});
after(h.teardown);

const crafting = f => f.player.getSkillManager().getExperience(h.core.Skill.CRAFTING);
const inventory = f => f.player.getInventory();
const amount = (f, id) => inventory(f).getAmount(id);
const sounds = f => f.calls.filter(c => c.name === "sendSoundEffect").map(c => c.args[0]);
const disguise = f => [I.WIG, I.PINK_SKIRT, I.PASTE, I.BRONZE_KEY].map(id => amount(f, id));
function actor(t, stage, items, at = jail) {
  // Check even pending player drops before the harness clears them. A death leaves its bones.
  let owner;
  t.after(() => {
    if (owner) assert.equal(h.core.World.getItems().filter(pile => pile.getOwner() === owner && pile.getItem().getId() !== I.BONES).length, 0);
  });
  const f = h.actor(t, { at, stage, items, done: [], attributes: { "account:onboarded": true } });
  owner = f.player.getUsername();
  h.ticks(f, 2);
  return f;
}

/** The bytes the client writes for each field, named as in ClientProtocol.ts. */
const short = n => [(n >> 8) & 255, n & 255], shortLE = n => short(n).reverse();
const shortAddLE = n => [(n >> 8) & 255, (n + 128) & 255], shortAdd = n => shortAddLE(n).reverse();
const int = n => [...short(n >>> 16), ...short(n)], intLE = n => int(n).reverse();
const intME = n => [...short(n), ...short(n >>> 16)];
const INVENTORY = 149 << 16;
const button = (group, child) => [ClientPacketId.IF_BUTTON, ...int((group << 16) | child)];
const ALL_SETTINGS = button(116, 32), EQUIPMENT_STATS = button(387, 1);

/** One click as the client sends it, for the next tick to read. */
async function send(f, bytes) {
  const decoded = decodeClientPackets(Buffer.from(bytes));
  assert.equal(decoded.length, 1);
  await f.connection.dispatch(decoded);
}
/** The same, read at once, so that no tick of a delay passes. */
async function click(f, bytes) {
  await send(f, bytes);
  f.connection.processTurnPackets();
}
/** Continue: the line's own button, or a child of the box (an item box's button has an index, 65535 without one). */
async function resume(f, widget, index = 65535) {
  await send(f, [ClientPacketId.RESUME_PAUSEBUTTON, ...shortAddLE(index), ...int(widget)]);
  h.tick(f);
}
const useOn = {
  npc: (slot, item, npc) => [ClientPacketId.OPNPC_U, ...shortAddLE(slot), 0, ...intME(INVENTORY), ...shortLE(item), ...shortAddLE(npc.getIndex())],
  loc: (slot, item, id, x, y) => [ClientPacketId.OPLOCU, ...shortAddLE(slot), ...shortAdd(id), ...intLE(INVENTORY), 128, ...shortLE(x), ...short(y), ...shortAddLE(item)],
};

async function advance(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  assert.ok([231, 217].includes(group), JSON.stringify(h.shown(f)));
  await resume(f, (group << 16) | 5);
}

async function statement(f, npc, pattern) {
  await h.talk(f, npc);
  for (let i = 0; i < 12 && !pattern.test(h.shown(f)?.text); i++) await advance(f);
  assert.match(h.shown(f)?.text, pattern);
}

async function tie(f) {
  const keli = f.npcs[0] ?? h.spawn(f, N.LADY_KELI, [3122, 3243, 0]);
  await send(f, useOn.npc(1, I.ROPE, keli));
  h.tick(f);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
}

async function escape(t) {
  const f = actor(t, 50, [I.WIG, I.PINK_SKIRT, I.PASTE, I.BRONZE_KEY]);
  await statement(f, h.spawn(f, N.PRINCE_ALI, [3122, 3243, 0]), /uses it to escape/);
  return f;
}

test("the rope and the disguise settle on tick three and leave the key for Hassan", async t => {
  const f = actor(t, 40, [I.ROPE, I.ROPE]);
  await tie(f);
  h.ticks(f, 2);
  assert.equal(amount(f, I.ROPE), 2);
  h.tick(f);
  assert.equal(h.stage(f), 50);
  assert.equal(inventory(f).get(0).getId(), I.ROPE);
  assert.equal(amount(f, I.ROPE), 1);
  const g = await escape(t);
  h.ticks(g, 2);
  assert.equal(h.stage(g), 50);
  h.tick(g);
  assert.equal(h.stage(g), 100);
  assert.deepEqual(disguise(g), [0, 0, 0, 1]);
});

for (const [name, interrupt] of Object.entries({
  "logout": p => h.PM.emitPlayerLogout({ player: p, username: p.getUsername() }),
  "unregistration": p => p.setRegistered(false),
})) {
  test("Keli keeps the selected rope unspent after " + name, async t => {
    const f = actor(t, 40, [I.ROPE, I.ROPE]);
    await tie(f);
    interrupt(f.player);
    h.ticks(f, 4);
    assert.equal(h.stage(f), 40);
    assert.equal(amount(f, I.ROPE), 2);
    if (name === "unregistration") f.player.setRegistered(true);
  });
}

const window = f => f.player.getInterfaceId();

async function open(f, packet) {
  await click(f, packet);
  assert.ok(window(f) > 0);
}
async function close(f) {
  await click(f, [ClientPacketId.IF_CLOSE]);
  assert.ok(!(window(f) > 0));
}
const CONTINUE = f => resume(f, (229 << 16) | 4);

/** What ordinary play does in the three ticks. Each leaves the exchange to finish. */
const PLAY = {
  "Continue and a step": async f => {
    const from = f.player.getLocation().clone();
    await CONTINUE(f);
    await click(f, [ClientPacketId.MOVE_GAMECLICK, ...shortAddLE(from.getY() - 1), 0, ...shortAddLE(from.getX()), ...shortAdd(0)]);
    h.tick(f);
    assert.ok(!from.equals(f.player.getLocation()));
  },
  "All Settings opened": f => open(f, ALL_SETTINGS),
  "All Settings opened and closed": async f => { await open(f, ALL_SETTINGS); await close(f); },
  "equipment stats opened": f => open(f, EQUIPMENT_STATS),
  "equipment stats opened and closed": async f => { await open(f, EQUIPMENT_STATS); await close(f); },
  "a bank opened": f => f.player.getPacketSender().sendInterface(12),
  "a BUSY write": f => f.player.getPacketSender().sendVarbit(12393, 0),
  "a movement hold taken and returned": f => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
  "a stopped forced movement": ({ player }) => {
    player.setForceMovement(new h.core.ForceMovement(player.getLocation().clone(), new h.core.Location(0, 2), 0, 60, 0, 819));
    player.setForceMovement(null);
  },
  "a cancelled teleport": ({ player }) => { player.setTeleporting(true); player.setTeleporting(false); },
  "a move onto the same tile": ({ player }) => player.moveTo(player.getLocation().clone()),
};
for (const [name, play] of Object.entries(PLAY)) {
  test("the tie and the escape finish after " + name, async t => {
    // One at a time: a tick runs every player's exchange.
    async function finish(f, from, to) {
      await play(f);
      assert.equal(h.stage(f), from);
      const left = window(f);
      h.ticks(f, 3);
      assert.equal(h.stage(f), to);
      assert.equal(window(f), left);
    }
    const f = actor(t, 40, [I.ROPE, I.ROPE]);
    await tie(f);
    await finish(f, 40, 50);
    assert.equal(amount(f, I.ROPE), 1);
    const g = await escape(t);
    await finish(g, 50, 100);
    assert.deepEqual(disguise(g), [0, 0, 0, 1]);
  });
}

/** The cell gate's Open. */
const GATE = [ClientPacketId.OPLOC1, ...shortAdd(3123), ...shortLE(3243), 0, ...shortAddLE(2881)];
for (const wait of [false, true]) {
  test("the prince escapes when the player leaves by the cell gate " + (wait ? "a tick after Continue" : "at once"), async t => {
    const f = await escape(t);
    if (wait) await CONTINUE(f);
    await click(f, GATE);
    h.ticks(f, 3);
    assert.equal(f.player.getLocation().getY(), 3244);
    assert.equal(h.stage(f), 100);
    assert.deepEqual(disguise(f), [0, 0, 0, 1]);
  });
}

/** The tie, then the escape, each with its statement just up; `after` has what follows for a player on `stage`. */
async function both(t, after) {
  const f = actor(t, 40, [I.ROPE, I.ROPE]);
  await tie(f);
  await after(f, 50);
  assert.equal(amount(f, I.ROPE), 1);
  const g = await escape(t);
  await after(g, 100);
  assert.deepEqual(disguise(g), [0, 0, 0, 1]);
}

test("the tie and the escape finish before a Varrock tablet lands", t => both(t, async (f, stage) => {
  inventory(f).adds(I.VARROCK_TELEPORT, 1);
  const slot = inventory(f).getItems().findIndex(item => item?.getId() === I.VARROCK_TELEPORT);
  await click(f, [ClientPacketId.IF_BUTTON2, ...int(INVENTORY), ...short(slot), ...short(I.VARROCK_TELEPORT)]);
  h.ticks(f, 3);
  assert.equal(h.stage(f), stage);
  h.ticks(f, 7);
  assert.equal(amount(f, I.VARROCK_TELEPORT), 0);
  assert.ok(f.player.getLocation().getY() > 3400, String(f.player.getLocation()));
}));

test("the tie and the escape finish for a player who dies after the statement", t => both(t, async (f, stage) => {
  const from = f.player.getLocation().clone();
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 3);
  assert.equal(h.stage(f), stage);
  h.ticks(f, 7);
  assert.ok(!from.isWithinDistance(f.player.getLocation(), 20), "respawned");
}));

test("the tie and the escape finish through a shutdown that is called off", t => both(t, async (f, stage) => {
  await new Promise(resolve => Server.shutdown("test", {
    afterPersist() { throw new Error("cancel test shutdown"); }, onCancelled: resolve,
  }));
  assert.equal(Server.shuttingDown, false);
  h.ticks(f, 3);
  assert.equal(h.stage(f), stage);
  assert.equal(f.player.isLocked(), false);
}));

test("All Settings opened before the last Continue leaves both talks to finish", async t => {
  const f = actor(t, 40, [I.ROPE]);
  await h.talk(f, h.spawn(f, N.LADY_KELI, [3122, 3243, 0]));
  await reachBox(f, /^What\?$/);
  const g = actor(t, 50, [I.WIG, I.PINK_SKIRT, I.PASTE, I.BRONZE_KEY]);
  await statement(g, h.spawn(g, N.PRINCE_ALI, [3122, 3243, 0]), /Thank you, my friend/);
  for (const [one, text, stage] of [[f, /You overpower Keli/, 50], [g, /uses it to escape/, 100]]) {
    await open(one, ALL_SETTINGS);
    await advance(one);
    assert.match(h.shown(one)?.text, text);
    h.ticks(one, 3);
    assert.equal(h.stage(one), stage);
  }
});

test("losing the key during the escape leaves every part of the disguise", async t => {
  const f = await escape(t);
  inventory(f).deleteNumber(I.BRONZE_KEY, 1);
  h.ticks(f, 3);
  assert.equal(h.stage(f), 50);
  for (const id of [I.WIG, I.PINK_SKIRT, I.PASTE]) assert.equal(amount(f, id), 1);
});

/** The furnace's question, and its "Yes" (1) and "No" (2). */
const YES = (219 << 16) | 1;
async function ask(f) {
  await send(f, useOn.loc(1, I.KEY_PRINT, 24009, 2976, 3368));
  h.tick(f);
  assert.deepEqual(h.MultiChatboxPrompt.getPending(f.player), { title: "Create a key using the key print?", options: ["Yes", "No"] });
  assert.notEqual(f.animations.at(-1)?.id, 899);
}

async function print(t) {
  const f = actor(t, 20, [I.KEY_PRINT, I.KEY_PRINT, I.BRONZE_BAR, ...Array(25).fill(I.LOGS)], furnace);
  await ask(f);
  await resume(f, YES, 1);
  assert.equal(f.animations.at(-1)?.id, 899);
  assert.equal(amount(f, I.BRONZE_KEY), 0);
  return f;
}

test("the selected print becomes a key in a full pack", async t => {
  const f = await print(t);
  const xp = crafting(f);
  h.tick(f);
  assert.equal(crafting(f) - xp, 2);
  assert.equal(amount(f, I.BRONZE_KEY), 1);
  assert.equal(amount(f, I.BRONZE_BAR), 0);
  assert.equal(inventory(f).get(0).getId(), I.KEY_PRINT);
  assert.equal(amount(f, I.KEY_PRINT), 1);
});

/** What can happen while the question is up, the answer, and whether a key is made. */
const ANSWERS = {
  "No": [() => {}, 2, false],
  "Yes after All Settings opened": [f => open(f, ALL_SETTINGS), 1, true],
  "Yes after equipment stats opened": [f => open(f, EQUIPMENT_STATS), 1, true],
  "Yes after the print is dragged": [f => inventory(f).swap(1, 5), 1, true],
  "Yes after the print is replaced": [f => inventory(f).setItem(1, new h.core.Item(I.KEY_PRINT, 1)), 1, false],
  "Yes after the bar is gone": [f => inventory(f).deleteNumber(I.BRONZE_BAR, 1), 1, false],
  "Yes after a reset": [f => h.quest().setStage(f.player, 0), 1, false],
};
for (const [name, [meanwhile, answer, made]] of Object.entries(ANSWERS)) {
  test("a print used on the furnace asks first: " + name, async t => {
    const f = actor(t, 20, [I.KEY_PRINT, I.KEY_PRINT, I.BRONZE_BAR], furnace);
    const xp = crafting(f);
    await ask(f);
    h.ticks(f, 2);
    assert.equal(amount(f, I.BRONZE_KEY), 0);
    await meanwhile(f);
    await resume(f, YES, answer);
    h.ticks(f, 2);
    assert.equal(amount(f, I.BRONZE_KEY), made ? 1 : 0);
    assert.equal(amount(f, I.KEY_PRINT), made ? 1 : 2);
    assert.equal(crafting(f) - xp, made ? 2 : 0);
    if (made) assert.equal(inventory(f).get(0).getId(), I.KEY_PRINT);
  });
}

for (const what of ["replacement", "reset"]) test("furnace stops on " + what, async t => {
  const f = await print(t);
  const xp = crafting(f);
  if (what === "replacement") inventory(f).setItem(1, new h.core.Item(I.KEY_PRINT, 1));
  else h.quest().setStage(f.player, 0);
  h.ticks(f, 2);
  assert.equal(amount(f, I.BRONZE_KEY), 0);
  assert.equal(crafting(f), xp);
  assert.equal(amount(f, I.BRONZE_BAR), 1);
  assert.equal(amount(f, I.KEY_PRINT), 2);
});

test("Smelt finishes under a bank and leaves it and a newer overlay alone", async t => {
  const f = actor(t, 20, [I.KEY_PRINT, I.BRONZE_BAR], furnace);
  const sender = f.player.getPacketSender();
  await send(f, [ClientPacketId.OPLOC2, ...shortAddLE(2976), ...shortAddLE(3368), 128, ...short(24009)]);
  h.tick(f);
  assert.equal(f.animations.at(-1)?.id, 899, "Smelt asks nothing");
  assert.deepEqual(sounds(f), [2725]);
  const xp = crafting(f);
  sender.sendInterface(12).sendSubInterface((161 << 16) | 74, 77, 1);
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), 12);
  assert.ok(sender.getOpenSubInterfaces().some(mount => mount.groupId === 77));
  assert.equal(crafting(f) - xp, 2);
  assert.equal(amount(f, I.KEY_PRINT), 0);
  assert.equal(amount(f, I.BRONZE_BAR), 0);
  assert.equal(amount(f, I.BRONZE_KEY), 1);
});

for (const coins of [15, 16]) test("Leela replaces a key with a full pack and " + coins + " coins", async t => {
  const f = actor(t, 30, [I.COINS, ...Array(27).fill(I.LOGS)], village);
  inventory(f).adds(I.COINS, coins - 1);
  const leela = h.spawn(f, N.LEELA, [3114, 3261, 0]);
  await h.converse(f, () => h.talk(f, leela));
  assert.match(JSON.stringify(f.said), /15 coins/);
  assert.equal(amount(f, I.COINS), coins === 15 ? 0 : coins);
  assert.equal(amount(f, I.BRONZE_KEY), coins === 15 ? 1 : 0);
  assert.equal(h.stage(f), 30);
});

async function reachBox(f, pattern, choices = []) {
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (pattern.test(line?.text)) return;
    if (line?.who === "menu") {
      const choice = choices.shift();
      const option = h.MultiChatboxPrompt.getPending(f.player).options.find(text => choice?.test(text));
      assert.ok(option, JSON.stringify(line));
      await h.choose(f, option);
    } else if (line) await advance(f);
    else break;
  }
  assert.fail(JSON.stringify(f.said.slice(-4)));
}

function checkBox(f, id) {
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 193);
  assert.deepEqual(f.calls.filter(c => c.name === "sendItemOnInterfaces").at(-1)?.args.slice(0, 3),
    [(193 << 16) | 1, id, 400]);
}

async function continueItem(f) {
  await resume(f, 193 << 16, 0);
}

test("Ned hands over the grey wig beside the message after taking three wool", async t => {
  const f = actor(t, 20, Array(3).fill(I.BALL_OF_WOOL), [3097, 3257, 0]);
  await h.talk(f, h.spawn(f, N.NED, [3098, 3257, 0]));
  await reachBox(f, /Ned gives you/, [/other things apart from rope/, /wig/, /make me a wig/]);
  checkBox(f, I.WIG_2);
  assert.equal(amount(f, I.BALL_OF_WOOL), 0);
  assert.equal(amount(f, I.WIG_2), 1);
});

test("Keli shows the key before the clay becomes a print", async t => {
  const f = actor(t, 20, [I.SOFT_CLAY, ...Array(27).fill(I.LOGS)]);
  await h.talk(f, h.spawn(f, N.LADY_KELI, [3122, 3243, 0]));
  await reachBox(f, /Keli shows/, [/famous in Gielinor/, /latest plan/, /try to free/, /see the key/]);
  checkBox(f, I.BRONZE_KEY);
  assert.equal(amount(f, I.BRONZE_KEY), 0);
  assert.equal(amount(f, I.SOFT_CLAY), 1);
  await continueItem(f);
  await reachBox(f, /take an imprint/, [/touch the key/]);
  checkBox(f, I.KEY_PRINT);
  assert.equal(amount(f, I.SOFT_CLAY), 0);
  assert.equal(amount(f, I.KEY_PRINT), 1);
});

test("Joe takes one then two beers at the matching item boxes", async t => {
  const f = actor(t, 30, Array(3).fill(I.BEER));
  await h.talk(f, h.spawn(f, N.JOE_5, [3122, 3243, 0]));
  await reachBox(f, /You hand a beer/, [/Fancy one/]);
  checkBox(f, I.BEER);
  assert.deepEqual(sounds(f), [2401]);
  assert.equal(h.stage(f), 31);
  assert.equal(amount(f, I.BEER), 2);
  await continueItem(f);
  await reachBox(f, /You hand two more/);
  assert.equal(h.stage(f), 40);
  assert.equal(amount(f, I.BEER), 0);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 11);
  assert.deepEqual(sounds(f), [2401, 2401]);
  assert.deepEqual(f.calls.filter(c => c.name === "sendItemOnInterfaces").slice(-2).map(c => c.args.slice(0, 3)),
    [[(11 << 16) | 1, I.BEER, 400], [(11 << 16) | 3, I.BEER, 400]]);
  await resume(f, (11 << 16) | 4);
  assert.match(h.shown(f)?.text, /Franksh/);
});

test("each registration keeps its own pending exchanges, one for a player", t => {
  const { createExchanges } = require("../plugins/quests/princealirescue/Exchange.PrinceAliRescue");
  const f = actor(t, 40, [I.ROPE]);
  const make = () => createExchanges({ Task: h.core.Task, TaskManager: h.core.TaskManager, stageOf: () => 40 });
  const one = make(), other = make(), done = [];
  const begin = (from, name) => from.exchange(f.player, 1, [I.ROPE], () => done.push(name));
  assert.deepEqual([begin(one, "one"), begin(one, "again"), begin(other, "other")], [true, false, true]);
  one.cancel(f.player);
  h.ticks(f, 2);
  assert.deepEqual(done, ["other"]);
});

/** INVENTORY_MOVE, as the client sends an item dragged to another backpack slot. */
async function drag(f, [from, to]) {
  const items = inventory(f).getItems(), item = items[from];
  await click(f, [242, ...short(from), ...short(to)]);
  assert.ok(items[to] === item, "the item moved");
}
const DRAGS = {
  "dragged to a free slot": [1, 9], "dragged onto another item": [1, 3], "with another item dragged onto it": [3, 1],
  "dragged onto an equal one": [1, 0], "with an equal one dragged onto it": [0, 1],
};
for (const [name, slots] of Object.entries(DRAGS)) {
  test("the print used " + name + " as the furnace works still becomes the key", async t => {
    const f = actor(t, 20, [I.KEY_PRINT, I.KEY_PRINT, I.BRONZE_BAR, I.LOGS], furnace), xp = crafting(f), spare = inventory(f).get(0);
    await ask(f);
    assert.deepEqual(sounds(f), []);
    await resume(f, YES, 1);
    assert.deepEqual(sounds(f), [2725]);
    assert.equal(amount(f, I.BRONZE_KEY), 0);
    await drag(f, slots);
    h.ticks(f, 2);
    assert.deepEqual([I.BRONZE_KEY, I.KEY_PRINT, I.BRONZE_BAR].map(id => amount(f, id)), [1, 1, 0]);
    assert.ok(inventory(f).getItems().includes(spare) && spare.getId() === I.KEY_PRINT);
    assert.equal(crafting(f) - xp, 2);
  });
}

test("two prints swapped on the walk to the furnace still bring up the question", async t => {
  const f = actor(t, 20, [I.KEY_PRINT, I.KEY_PRINT, I.BRONZE_BAR], [2972, 3369, 0]);
  await send(f, useOn.loc(1, I.KEY_PRINT, 24009, 2976, 3368));
  h.tick(f);
  assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
  await drag(f, [1, 0]);
  h.ticks(f, 8);
  assert.equal(h.MultiChatboxPrompt.getPending(f.player)?.title, "Create a key using the key print?");
  await resume(f, YES, 1);
  h.ticks(f, 2);
  assert.deepEqual([I.BRONZE_KEY, I.KEY_PRINT].map(id => amount(f, id)), [1, 1]);
});

/** Every sound the player was sent, as [tick, id, loops, delay]. */
const heard = f => f.calls.filter(c => c.name === "sendSoundEffect").map(c => [c.tick, ...c.args.slice(0, 3)]);

/** The print used on the furnace and answered Yes, or Smelt. Each ends in the tick of the furnace animation. */
const FURNACE = {
  "Yes at t1069, the key at t1070 (rsprox.com 011907e1)": async f => { await ask(f); h.ticks(f, 5); assert.deepEqual(heard(f), []); await resume(f, YES, 1); },
  "Smelt at t3437, the key at t3438 (rsprox.com f5089c30)": async f => {
    await send(f, [ClientPacketId.OPLOC2, ...shortAddLE(2976), ...shortAddLE(3368), 128, ...short(24009)]);
    h.tick(f);
  },
};
for (const [name, start] of Object.entries(FURNACE)) {
  test("the furnace sounds once, with its animation: " + name, async t => {
    const f = actor(t, 20, [I.KEY_PRINT, I.KEY_PRINT, I.BRONZE_BAR], furnace), xp = crafting(f);
    await start(f);
    const made = f.tick;
    assert.deepEqual(f.animations.at(-1), { tick: made, id: 899 });
    assert.deepEqual(heard(f), [[made, 2725, 1, 0]]);
    assert.deepEqual([amount(f, I.BRONZE_KEY), crafting(f) - xp], [0, 0]);
    h.tick(f);
    assert.deepEqual([amount(f, I.BRONZE_KEY), crafting(f) - xp], [1, 2]);
    h.ticks(f, 5);
    assert.deepEqual(heard(f), [[made, 2725, 1, 0]]);
  });
}

/** Joe's talk up to the offer's answer, "I have some beer here. Fancy one?". */
async function offer(t) {
  const f = actor(t, 30, Array(3).fill(I.BEER));
  await h.talk(f, h.spawn(f, N.JOE_5, [3122, 3243, 0]));
  await reachBox(f, /^I have some beer here\. Fancy one\?$/, [/Fancy one/]);
  return f;
}
/** The next line or box, `wait` ticks after the one before. */
async function next(f, wait, group) {
  h.ticks(f, wait - 1);
  await resume(f, group === 193 ? 193 << 16 : (group << 16) | 5, group === 193 ? 0 : 65535);
}

test("Joe's two handovers sound at their boxes, t3535 and t3557 of rsprox.com f5089c30", async t => {
  const f = await offer(t), start = f.tick - 3522, seen = [];
  const at = tick => { assert.equal(f.tick - start, tick); seen.push([tick, h.stage(f), amount(f, I.BEER), heard(f).length]); };
  // The ticks at which live showed each next line: what the player had on screen, and for how long.
  for (const [tick, group] of [[3526, 217], [3531, 231], [3535, 217], [3540, 193], [3544, 231], [3548, 217], [3553, 231], [3557, 217]]) {
    await next(f, tick - (f.tick - start), group);
    at(tick);
    // The Wiki's transcript has a line here that the recording does not.
    if (/^How are you\? Still okay/.test(h.shown(f)?.text)) await next(f, 1, 217);
  }
  assert.deepEqual(seen, [[3526, 30, 3, 0], [3531, 30, 3, 0], [3535, 31, 2, 1], [3540, 31, 2, 1], [3544, 31, 2, 1], [3548, 31, 2, 1],
    [3553, 31, 2, 1], [3557, 40, 0, 2]]);
  await resume(f, (11 << 16) | 4);
  h.ticks(f, 10);
  assert.deepEqual(heard(f).map(([tick, ...sound]) => [tick - start, ...sound]), [[3535, 2401, 1, 0], [3557, 2401, 1, 0]]);
});

/** Each scene just before a sound and just after it, with the sounds heard by then. */
const MOMENTS = {
  "the furnace's question": [0, async t => { const f = actor(t, 20, [I.KEY_PRINT, I.KEY_PRINT, I.BRONZE_BAR], furnace); await ask(f); return f; }],
  "the key in the furnace": [1, print],
  "the line before the first beer": [0, async t => { const f = await offer(t); await reachBox(f, /^Of course/); return f; }],
  "the first beer": [1, async t => { const f = await offer(t); await reachBox(f, /You hand a beer/); return f; }],
  "the line before the other two": [1, async t => { const f = await offer(t); await reachBox(f, /You hand a beer/); await continueItem(f); await reachBox(f, /^Here, just keep/); return f; }],
  "the other two": [2, async t => { const f = await offer(t); await reachBox(f, /You hand a beer/); await continueItem(f); await reachBox(f, /You hand two more/); return f; }],
};
const EXITS = {
  "a death": f => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a teleport": async f => { f.player.moveTo(new h.core.Location(3213, 3424, 0)); },
  "a logout": f => h.leave(f),
  "a lost connection": f => { f.connection.channel.isOpen = () => false; },
  "a server stop that is called off": async () => {
    await new Promise(resolve => Server.shutdown("test", { afterPersist() { throw new Error("cancel test shutdown"); }, onCancelled: resolve }));
    assert.equal(Server.shuttingDown, false);
  },
};
for (const [name, exit] of Object.entries(EXITS)) {
  test("no sound follows " + name, async t => {
    for (const [moment, [count, reach]] of Object.entries(MOMENTS)) {
      const f = await reach(t);
      assert.equal(heard(f).length, count, moment);
      await exit(f);
      h.ticks(f, 10);
      assert.equal(heard(f).filter(([, id]) => [2401, 2725].includes(id)).length, count, moment);
    }
  });
}

test("two clicks in one tick sound once: Smelt, Yes, and Continue before a beer", async t => {
  const smelt = [ClientPacketId.OPLOC2, ...shortAddLE(2976), ...shortAddLE(3368), 128, ...short(24009)];
  const pause = (widget, index = 65535) => [ClientPacketId.RESUME_PAUSEBUTTON, ...shortAddLE(index), ...int(widget)];
  const twice = async (f, bytes) => { await send(f, bytes); await send(f, bytes); h.tick(f); };
  const supplies = [I.KEY_PRINT, I.KEY_PRINT, I.BRONZE_BAR, I.BRONZE_BAR];
  const f = actor(t, 20, supplies, furnace);
  await twice(f, smelt);
  h.ticks(f, 5);
  const g = actor(t, 20, supplies, furnace);
  await ask(g);
  await twice(g, pause(YES, 1));
  h.ticks(g, 5);
  for (const one of [f, g]) assert.deepEqual([sounds(one), amount(one, I.BRONZE_KEY), amount(one, I.KEY_PRINT)], [[2725], 1, 1]);
  const joe = await offer(t);
  await reachBox(joe, /^Of course/);
  await twice(joe, pause((217 << 16) | 5));
  h.ticks(joe, 5);
  assert.deepEqual([sounds(joe), h.stage(joe), amount(joe, I.BEER)], [[2401], 31, 2]);
});
