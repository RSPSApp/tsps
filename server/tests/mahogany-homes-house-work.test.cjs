// Run after `yarn build`: node --test tests/mahogany-homes-house-work.test.cjs
// Repair, Remove and Build in a Mahogany Homes client's house on live's ticks. Norman's Beginner contract, his house and
// the tiles are those of rsprox.com 28de9193dfed4dd2a12a85b7b14b3ca4 t556-622 (revision 242, normal world 465).
// Real map, packets and walks; each tick runs in the world's order.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { send, readyToTeleport, AWAY } = require("./helpers/tears-of-guthix-interrupts.cjs");

/** The plugins' own turn comes after the player's clicks and steps, as in World.process. */
h.tick = (f) => { h.worldTick(f); h.PM.emitPlayerProcess({ player: f.player }); };
before(() => h.setup([[47, 52], [50, 50]]));
after(h.teardown);

const HOME = "falador_south", CONTRACT = "construction:contract", BUSY = 12393;
const REMOVE = 2, REPAIR = 3, BUILD = 4;
const BROKEN = 1, REPAIRED = 2, OLD = 3, EMPTY = 4, BUILT = 5;
const ASSIGNED = { 1: BROKEN, 2: BROKEN, 3: OLD, 4: OLD, 6: OLD, 7: OLD }; // t543
const THROW_AWAY = 3685, HAMMER = 3676;
const TILES = { 1: [3039, 3346], 2: [3035, 3346], 3: [3036, 3342] };
const BESIDE = { 2: [3035, 3345, 0], 3: [3036, 3344, 0] };
const DONE = /Norman seems happy with your work\. Talk to him for your reward\./;

const house = () => require("../plugins/skills/construction/MahoganyHomes.Construction").HOMES.find(({ key }) => key === HOME);
const loc = (spot) => house().hotspots.find(({ index }) => index === spot).loc;
const click = (spot, clickType) => ({ type: "object_option", id: loc(spot), x: TILES[spot][0], y: TILES[spot][1], clickType });
const planks = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.PLANK);
const state = (f, spot) => f.player.getAttribute(CONTRACT).states[spot];
const busy = (f) => f.player.getPacketSender().getVarbit(BUSY);
const xp = (f) => f.player.getSkillManager().getExperience(h.core.Skill.CONSTRUCTION);
const done = (f) => f.messages.filter(({ text }) => DONE.test(text));

function worker(t, at, states = ASSIGNED, count = 10) {
  const f = h.actor(t, { at }), { Item, ItemIdentifiers: I, Skill } = h.core;
  f.player.setNeedsPlacement(false);
  f.player.setAttribute(CONTRACT, { home: HOME, tier: 0, states: { ...states } });
  f.player.getSkillManager().setMaxLevels(Skill.CONSTRUCTION, 50, false).setCurrentLevel(Skill.CONSTRUCTION, 50, false)
    .setExperiences(Skill.CONSTRUCTION, h.core.SkillManager?.getExperienceForLevel?.(50) ?? 101333, false);
  for (const id of [I.HAMMER, I.SAW]) f.player.getInventory().add(new Item(id, 1), false);
  for (let i = 0; i < count; i++) f.player.getInventory().add(new Item(I.PLANK, 1), false);
  h.ticks(f, 2); // the displays of the house they stand in
  return f;
}

/** Sends the clicks and ticks on until `until` is true, noting each tick's step, busy and hotspot state. */
async function play(f, clicks, spot, until, limit = 15) {
  const log = [], start = f.tick, tile = () => f.player.getLocation().toString();
  await f.connection.dispatch(clicks);
  for (let i = 0; i < limit; i++) {
    const from = tile();
    h.tick(f);
    log.push({ tick: f.tick, stepped: tile() !== from, busy: busy(f), state: state(f, spot) });
    if (until(log.at(-1), log)) break;
  }
  return { log, start, lastStep: log.filter(({ stepped }) => stepped).at(-1)?.tick ?? null };
}
/** The click's own tick is the first after it was sent. */
async function work(f, spot, clickType) {
  const was = state(f, spot), { log, start, lastStep } = await play(f, [click(spot, clickType)], spot, ({ state: now }) => now !== was);
  const at = log.find(({ state: now }) => now !== was)?.tick;
  assert.ok(at, `hotspot ${spot}: the work was done`);
  return { at, lastStep, clicked: start + 1, sent: log.at(-1) };
}
const animation = (f, tick) => f.animations.filter((entry) => entry.tick === tick).map(({ id }) => id);

test("a player who walks up works two ticks after the last step, and a Repair is busy for that tick", async (t) => {
  const f = worker(t, [3037, 3346, 0]);
  const before = { planks: planks(f), xp: xp(f) };
  const repair = await work(f, 2, REPAIR); // t558: step 559, work 561, busy off 562
  assert.equal(repair.at - repair.lastStep, 2);
  assert.equal(repair.sent.state, REPAIRED);
  assert.deepEqual(animation(f, repair.at), [HAMMER]);
  assert.equal(repair.sent.busy, 1);
  assert.equal(planks(f), before.planks - 1);
  assert.ok(xp(f) > before.xp, "the experience comes with the work");
  h.tick(f);
  assert.equal(busy(f), 0);

  const remove = await work(f, 3, REMOVE); // t566: step 566, work 568
  assert.equal(remove.at - remove.lastStep, 2);
  assert.equal(remove.sent.state, EMPTY);
  assert.deepEqual(animation(f, remove.at), [THROW_AWAY]);
  assert.equal(remove.sent.busy, 0);
});

test("a player beside the piece works on the click, and is never busy", async (t) => {
  // t570 Build; rsprox.com 3ca3abf64f524e96952343fffbe5f215 t20352 Repair, t20382 Build.
  const builder = worker(t, BESIDE[3], { ...ASSIGNED, 3: EMPTY });
  const build = await work(builder, 3, BUILD);
  assert.equal(build.lastStep, null);
  assert.equal(build.at, build.clicked);
  assert.equal(build.sent.state, BUILT);
  assert.equal(build.sent.busy, 0);

  const mender = worker(t, BESIDE[2]);
  const repair = await work(mender, 2, REPAIR);
  assert.equal(repair.at, repair.clicked);
  assert.equal(repair.sent.busy, 0);
});

test("a Build walked up to works two ticks after the last step, and is busy for that tick", async (t) => {
  // rsprox.com 89146f6b09594e6a90f1fd3e7e9864b5: click 9881, step 9882, work and busy 9884, busy off 9885;
  // 81e28de66a01458eb353b0573a2fc27c: click and step 86, work and busy 88, busy off 89.
  const f = worker(t, BESIDE[2], { ...ASSIGNED, 3: EMPTY }), had = planks(f);
  const build = await work(f, 3, BUILD);
  assert.equal(build.at - build.lastStep, 2);
  assert.equal(build.sent.state, BUILT);
  assert.deepEqual(animation(f, build.at), [HAMMER]);
  assert.equal(build.sent.busy, 1);
  assert.ok(planks(f) < had);
  h.tick(f);
  assert.equal(busy(f), 0);
});

test("the client's line comes once, a tick after the last job", async (t) => {
  // Build t621-622; Repair, with busy, 3ca3abf64f524e96952343fffbe5f215 t20408-20409.
  for (const [spot, option, left, from] of [[3, BUILD, EMPTY, BESIDE[3]], [2, REPAIR, BROKEN, [3037, 3346, 0]]]) {
    const f = worker(t, from, { 1: REPAIRED, 2: REPAIRED, 3: BUILT, [spot]: left });
    const last = await work(f, spot, option);
    assert.equal(done(f).length, 0, "not in the tick of the work");
    h.ticks(f, 6);
    assert.deepEqual(done(f).map(({ tick }) => tick), [last.at + 1]);
    assert.equal(/reward\. <\/col>$/.test(done(f)[0].text), option === BUILD, "live's space before the colour ends, after a Build only");
    assert.equal(busy(f), 0);
  }
  const f = worker(t, BESIDE[3], { ...ASSIGNED, 3: EMPTY });
  await work(f, 3, BUILD);
  h.ticks(f, 6);
  assert.equal(done(f).length, 0, "nor while work is left");
});

test("Remove clicked twice removes once and builds nothing", async (t) => {
  for (const from of [BESIDE[3], BESIDE[2]]) { // beside it, and walked up to
    const f = worker(t, from);
    const had = planks(f);
    await play(f, [click(3, REMOVE), click(3, REMOVE)], 3, () => false, 8);
    assert.equal(state(f, 3), EMPTY);
    assert.equal(planks(f), had);
  }
  // A double click that reaches the server over two ticks: the second finds the empty space, which has no Remove.
  const late = worker(t, BESIDE[3]);
  const held = planks(late);
  await play(late, [click(3, REMOVE)], 3, () => false, 1);
  await play(late, [click(3, REMOVE)], 3, () => false, 4);
  assert.equal(state(late, 3), EMPTY, "the second Remove, a tick later, builds nothing");
  assert.equal(planks(late), held);
  const f = worker(t, BESIDE[2]);
  const had = planks(f);
  await play(f, [click(2, REPAIR), click(2, REPAIR)], 2, () => false, 4);
  assert.equal(state(f, 2), REPAIRED);
  assert.equal(planks(f), had - 1, "a Repair twice takes one plank");
});

/** Walks up to the Repair and stops in the tick between the arrival's own and the work. */
async function waiting(t, count, spot = 2, option = REPAIR) {
  const was = { [REPAIR]: BROKEN, [REMOVE]: OLD, [BUILD]: EMPTY }[option];
  const f = worker(t, spot === 2 ? [3037, 3346, 0] : BESIDE[2], { ...ASSIGNED, [spot]: was }, count);
  await play(f, [click(spot, option)], spot, ({ stepped }, log) => !stepped && log.some((entry) => entry.stepped));
  assert.equal(state(f, spot), was, "the work is still to come");
  return f;
}

test("a player taken away before the work does none of it and pays nothing", async (t) => {
  const { core } = h;
  const exits = {
    ...AWAY,
    "a forced move": (f) => f.player.setForceMovement(new core.ForceMovement(f.player.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819)),
    "a logout": (f) => { f.player.onLogout(); f.player.setRegistered(false); },
  };
  for (const [name, leave] of Object.entries(exits)) for (const [spot, option, was] of [[2, REPAIR, BROKEN], [3, BUILD, EMPTY]]) {
    const f = await waiting(t, 10, spot, option);
    const had = planks(f);
    if (/teleport/.test(name)) readyToTeleport(f);
    await leave(f);
    if (name === "a logout") { core.World.processCycle++; core.TaskManager.process(); } else h.ticks(f, name === "a forced move" ? 2 : 1);
    assert.equal(state(f, spot), was, name);
    assert.equal(planks(f), had, name);
    assert.equal(busy(f) === 1 && !f.player.isTeleportingReturn(), false, `${name}: not held busy`);
  }
});

test("the plank is asked for again at the work", async (t) => {
  const f = await waiting(t, 1);
  f.player.getInventory().delete(h.core.ItemIdentifiers.PLANK, 1);
  const before = xp(f);
  h.ticks(f, 3);
  assert.equal(state(f, 2), BROKEN);
  assert.equal(xp(f), before);
  assert.equal(f.messages.at(-1).text, "You need a plank to repair that.");

  const g = await waiting(t, 4, 3, BUILD), kept = xp(g);
  g.player.getInventory().delete(h.core.ItemIdentifiers.PLANK, 4);
  h.ticks(g, 3);
  assert.deepEqual([state(g, 3), xp(g), busy(g)], [EMPTY, kept, 0]);
  assert.match(g.messages.at(-1).text, /^You need \d planks to build that\.$/);
});

test("busy that something else holds, or has taken since, is left alone", async (t) => {
  const held = worker(t, [3037, 3346, 0]);
  held.player.getPacketSender().sendVarbit(BUSY, 1);
  await work(held, 2, REPAIR);
  h.ticks(held, 3);
  assert.equal(busy(held), 1, "set before the Repair");

  const taken = worker(t, [3037, 3346, 0]);
  await work(taken, 2, REPAIR);
  taken.player.getPacketSender().sendVarbit(BUSY, 1);
  h.ticks(taken, 3);
  assert.equal(busy(taken), 1, "taken in the tick of the Repair");
});

/** Runs `act` among the clicks of the coming tick, after its tasks. */
function duringClicks(f, act) {
  const turn = f.connection.processTurnPackets;
  f.connection.processTurnPackets = function once() { f.connection.processTurnPackets = turn; turn.call(this); act(); };
}

test("clicks in the tick of the wait are answered, and the work is done", async (t) => {
  const clicks = {
    "a walk": [{ type: "move", worldX: 3036, worldY: 3344, modifierFlags: 0 }, (f) => f.player.getLocation().getX() === 3036 && f.player.getLocation().getY() === 3344],
    "another piece": [(spot) => (spot === 2 ? click(3, REMOVE) : click(2, REPAIR)), (f, spot) => (spot === 2 ? state(f, 3) === EMPTY : state(f, 2) === REPAIRED)],
    "the run orb": [{ type: "varp_transmit", varpId: 173, value: 1 }, (f) => f.player.isRunningReturn()],
    "a logs' Drop": [null, (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.LOGS) === 0],
  };
  for (const [name, [packet, answered]] of Object.entries(clicks)) for (const [spot, option, result] of [[2, REPAIR, REPAIRED], [3, BUILD, BUILT]]) {
    const f = await waiting(t, 10, spot, option), { Item, ItemIdentifiers: I } = h.core, pack = f.player.getInventory();
    f.player.setRunning(false);
    pack.add(new Item(I.LOGS, 1), false);
    const slot = pack.getSlotForItemId(I.LOGS);
    await f.connection.dispatch([typeof packet === "function" ? packet(spot) : packet ?? { type: "inventory_action", itemId: I.LOGS, slot, widgetId: 149 << 16, option: "Drop" }]);
    h.tick(f);
    assert.equal(state(f, spot), result, `${name}: hotspot ${spot} is done on its tick`);
    h.ticks(f, 12);
    assert.ok(answered(f, spot), `${name} is answered over hotspot ${spot}`);
    assert.equal(busy(f), 0, name);
  }
});

const WINDOWS = {
  "a question": ({ player }) => h.MultiChatboxPrompt.showPrompt("test", player, "Really?", ["Yes", () => {}, "No", () => {}]),
  "an amount prompt": ({ player }) => { player.setEnteredAmountAction({ execute() {} }); player.getPacketSender().sendEnterInputPrompt("How many?"); },
  "the bank PIN": ({ player }) => require("../plugins/interface/bankpin/Keypad.BankPin").show(player, "PIN", () => {}),
  "a make menu": ({ player }) => player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("What would you like to make?",
    [h.core.ItemIdentifiers.ARROW_SHAFT, h.core.ItemIdentifiers.SHORTBOW_U_], () => {})),
  "a Destroy question": (f) => {
    const itemId = h.core.ItemIdentifiers.CRYSTAL_SAW, slot = f.player.getInventory().getSlotForItemId(itemId);
    f.connection.dispatch([{ type: "inventory_action", itemId, slot, widgetId: 149 << 16, option: "Destroy" }]);
    f.connection.processTurnPackets();
  },
};
/** What is open over the game: chatbox, what is mounted in its place (a make menu), main window, prompt. */
const CHAT_MODAL = (162 << 16) | 568;
const open = ({ player }) => {
  const sender = player.getPacketSender();
  return [sender.getChatboxGroupId(), sender.getSubInterfaceAt(CHAT_MODAL)?.groupId, player.getInterfaceId(), sender.hasInputPrompt()];
};

test("a window or question opened around the work stays up, as before", async (t) => {
  const wrong = [];
  for (const [name, show] of Object.entries(WINDOWS)) {
    for (const [spot, option, done] of [[2, REPAIR, REPAIRED], [3, REMOVE, EMPTY], [3, BUILD, BUILT]]) {
      for (const late of [0, 1]) { // in the tick before the work, and in the work's own
        const f = await waiting(t, 10, spot, option), { Item, ItemIdentifiers: I } = h.core;
        f.player.getInventory().add(new Item(I.CRYSTAL_SAW, 1), false);
        const label = `${name}, hotspot ${spot} option ${option}, ${late}`, none = open(f);
        if (late) duringClicks(f, () => show(f)); else show(f);
        const shown = late ? null : open(f);
        h.tick(f);
        if (state(f, spot) !== done) wrong.push(`${label}: the work is not done`);
        const up = shown ?? open(f);
        if (String(up) === String(none)) wrong.push(`${label}: it did not open`);
        h.ticks(f, 4);
        if (String(open(f)) !== String(up)) wrong.push(`${label}: ${up} became ${open(f)}`);
        if (busy(f)) wrong.push(`${label}: busy is left`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test("a trade asked for in the work's tick can still be taken, and a home teleport cast in it lands", async (t) => {
  const f = await waiting(t, 10), other = h.actor(t, { at: [3036, 3347, 0] });
  for (const { player } of [f, other]) player.getTrading().request_delay.finished = () => true;
  duringClicks(f, () => other.player.getTrading().requestTrade(f.player));
  h.ticks(f, 3);
  assert.equal(state(f, 2), REPAIRED);
  f.player.getTrading().requestTrade(other.player);
  assert.equal(f.player.getInterfaceId(), 335, "the trade opens");

  const g = await waiting(t, 10);
  const child = Array.from({ length: 400 }, (_, i) => i).find((i) => h.core.CacheDefinitions.getSpellName((218 << 16) | i, -1)?.toLowerCase() === "lumbridge home teleport");
  await g.connection.dispatch([{ type: "widget_action", widgetId: (218 << 16) | child, groupId: 218, childId: child, buttonNum: 1 }]);
  h.ticks(g, 30);
  assert.equal(state(g, 2), REPAIRED);
  assert.ok(Math.abs(g.player.getLocation().getX() - 3222) < 12, "the cast lands in Lumbridge");
});

test("without the tools or the planks the click is refused at once, as before", async (t) => {
  const f = worker(t, BESIDE[2], ASSIGNED, 0);
  await play(f, [click(2, REPAIR)], 2, () => false, 1);
  assert.equal(f.messages.at(-1).text, "You need a plank to repair that.");
  f.player.getInventory().delete(h.core.ItemIdentifiers.SAW, 1);
  await play(f, [click(2, REPAIR)], 2, () => false, 1);
  assert.equal(f.messages.at(-1).text, "You need a hammer and a saw to do that.");
  assert.equal(state(f, 2), BROKEN);
});

test("Remove on a piece that is built: the player says it is fine, two ticks after the last step", async (t) => {
  // rsprox.com 81e28de66a01458eb353b0573a2fc27c: step 95, line 97; c612df1694464d5d98f2df7771e7ff49: step 612, line 614.
  const LINE = "I think this is fine as it is.", OTHER = "I'd better leave this alone right now.";
  const finished = { 1: REPAIRED, 2: REPAIRED, 3: BUILT };
  const says = (f) => { const now = h.shown(f); return now?.who === "PLAYER" && now.text === LINE; };
  const ask = async (f, option = REMOVE) => {
    await f.connection.dispatch([click(3, option)]);
    let step = null, said = null, from = f.player.getLocation().toString();
    for (let i = 1; i <= 10; i++) {
      h.tick(f);
      const at = f.player.getLocation().toString();
      if (at !== from) step = i;
      from = at;
      if (said === null && says(f)) said = i;
    }
    return { step, said };
  };
  for (const states of [finished, { ...ASSIGNED, 3: BUILT }]) {
    const f = worker(t, BESIDE[2], states), had = planks(f);
    const { step, said } = await ask(f);
    assert.ok(step);
    assert.equal(said - step, 2);
    assert.deepEqual([state(f, 3), planks(f)], [BUILT, had]);
    assert.ok(!f.messages.some(({ text }) => text === OTHER));
  }
  assert.deepEqual(await ask(worker(t, BESIDE[3], finished)), { step: null, said: 1 }, "from beside the piece with the click");

  // A question that came up in the waiting tick is the player's to answer.
  const asked = worker(t, BESIDE[2], finished);
  await play(asked, [click(3, REMOVE)], 3, ({ stepped }, log) => !stepped && log.some((entry) => entry.stepped));
  WINDOWS["a question"](asked);
  const up = String(open(asked));
  h.ticks(asked, 4);
  assert.equal(String(open(asked)), up);
  assert.ok(!says(asked));

  // Not recorded, so as before: a repaired piece, and the second click of a double Build.
  for (const [spot, option, states] of [[2, REMOVE, finished], [3, BUILD, { ...finished, 3: EMPTY }]]) {
    const f = worker(t, BESIDE[spot], states);
    await f.connection.dispatch([click(spot, option)]);
    h.ticks(f, 2);
    if (option === BUILD) { await f.connection.dispatch([click(spot, option)]); h.ticks(f, 2); }
    assert.equal(f.messages.filter(({ text }) => text === OTHER).length, 1);
    assert.ok(!says(f));
  }
});
