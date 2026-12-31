// A won run settled by a server stop: the save has the whole reward once, whether the stop goes through or is called off.
let core, I, exit;
const world = require("./helpers/inferno-world.cjs")("inferno-shutdown", made => ({ core, I } = made), goOn);
const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
const Run = require("../plugins/minigames/inferno/Run.Inferno");
const { Server, PM, World, client, connect, leave, ticks, saves } = world;
const OVERFLOW = "inventory:window-items", TOKKUL_WON = 16440, MAX_STACK = 2147483647;
beforeEach(t => {
  // The process lives on after a stop here, with its objects and NPCs.
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
  t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
  const random = core.Misc.getRandom.bind(core.Misc);
  t.mock.method(core.Misc, "getRandom", n => n === 99 ? 1 : random(n)); // no pet
});

function goOn() {
  Server.shuttingDown = false;
  saves().resumeSaves();
}

/** Zuk is down with the pack as `items` leave it, and no tick has passed since. */
async function win(items) {
  const made = await client(), { player } = made;
  for (const [id, amount] of items) for (let i = 0; i < (id === I.TOKKUL ? 1 : amount); i++) player.getInventory().adds(id, id === I.TOKKUL ? amount : 1);
  player.setAttribute("inferno:start-wave", 69);
  Run.enter(player);
  const session = Run.sessionOf(player);
  for (let i = 0; i < 60 && !session.zuk?.zuk; i++) await ticks(1);
  assert.ok(session.zuk?.zuk?.isRegistered());
  session.zuk.zuk.setHitpoints(0);
  return { ...made, session };
}

const amount = (items, id) => items.filter(item => item?.getId() === id).reduce((sum, item) => sum + item.getAmount(), 0);
const waiting = rows => (rows ?? []).map(({ id, amount: many }) => [id, many]);
const floor = name => World.getItems().filter(pile => pile.getOwner() === name).map(pile => pile.getItem());
const reward = items => [amount(items, I.INFERNAL_CAPE), amount(items, I.TOKKUL)];
const inPack = player => reward(player.getInventory().getValidItems());

function assertSaved(save, pack, overflow) {
  assert.deepEqual(reward(save.getInventory()), pack);
  assert.deepEqual(waiting(save.attributes[OVERFLOW]), overflow);
  assert.equal(save.attributes[Run.ATTR_COMPLETIONS], 1);
  assert.equal(save.attributes[Run.ATTR_WAVE] ?? null, null);
}

/** The player's next login, `free` slots of the saved pack emptied first. */
async function relog({ name, player }, save, free) {
  if (player.isRegistered()) await leave(player);
  for (let slot = 0; slot < free; slot++) save.inventory[slot] = new core.Item(-1, 0);
  const back = connect(name, save);
  back.player.needsPlacement = false;
  await ticks(4);
  return back;
}

test("a completed stop saves the cape and the TokKul beside a full pack, and one login gives each once", async () => {
  const won = await win([[I.BRONZE_DAGGER, 28]]);
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  assert.deepEqual(floor(won.name), []);
  const load = () => saves().load(won.name);
  assertSaved(load(), [0, 0], [[I.INFERNAL_CAPE, 1], [I.TOKKUL, TOKKUL_WON]]);
  const save = load();
  goOn();
  const back = await relog(won, save, 2);
  assert.deepEqual(inPack(back.player), [1, TOKKUL_WON]);
  assert.deepEqual(floor(won.name), []);
  assert.deepEqual(waiting(back.player.getAttribute(OVERFLOW)), []);
  assert.equal(Run.sessionOf(back.player), null);
  await leave(back.player);
  const again = await relog(back, load(), 0);
  assert.deepEqual(inPack(again.player), [1, TOKKUL_WON], "and none at the login after");
  assert.equal(Run.completions(again.player), 1);
});

test("a stop called off keeps the reward beside the pack, and neither play, a second stop nor a login pays it again", async t => {
  const won = await win([[I.BRONZE_DAGGER, 28]]), { name, player } = won;
  const log = console.error;
  t.mock.method(console, "error", (...args) => {
    if (args[0] !== "[shutdown] afterPersist hook failed; shutdown cancelled.") log(...args);
  });
  const both = [[I.INFERNAL_CAPE, 1], [I.TOKKUL, TOKKUL_WON]];
  let captured;
  for (let stop = 0; stop < 2; stop++) {
    const reasons = [];
    await Server.gracefulShutdown("test", "exit", {
      afterPersist() { captured = saves().load(name); throw new Error("called off"); }, onCancelled: reason => reasons.push(reason),
    });
    assert.deepEqual(reasons, ["called off"]);
    assert.equal(exit.mock.callCount(), 0);
    assert.equal(Server.isShuttingDown(), false);
    assertSaved(captured, [0, 0], both);
    assert.equal(won.session.area.isDestroyed(), true);
    for (let tick = 0; tick < 4; tick++) {
      assert.deepEqual([inPack(player), waiting(player.getAttribute(OVERFLOW)), floor(name)], [[0, 0], both, []]);
      await ticks(1);
    }
    assert.equal(Run.completions(player), 1);
  }
  await leave(player);
  await saves().flush();
  const back = await relog(won, saves().load(name), 2);
  assert.deepEqual([inPack(back.player), waiting(back.player.getAttribute(OVERFLOW)), floor(name)], [[1, TOKKUL_WON], [], []]);
  assert.equal(Run.completions(back.player), 1);
});

test("what the pack can take goes in it: the last slot, and a stack up to its limit", async () => {
  for (const [items, pack, overflow] of [
    [[[I.BRONZE_DAGGER, 27]], [1, 0], [[I.TOKKUL, TOKKUL_WON]]],
    [[[I.TOKKUL, MAX_STACK - 100], [I.BRONZE_DAGGER, 27]], [0, MAX_STACK], [[I.INFERNAL_CAPE, 1], [I.TOKKUL, TOKKUL_WON - 100]]],
  ]) {
    const { name } = await win(items);
    await Server.gracefulShutdown("test");
    assertSaved(saves().load(name), pack, overflow);
    assert.deepEqual(floor(name), []);
    goOn();
  }
});

test("a win without a stop still lays what does not fit at the player's feet", async () => {
  const { name, player } = await win([[I.BRONZE_DAGGER, 28]]);
  await ticks(10);
  assert.equal(Run.sessionOf(player), null);
  assert.deepEqual(reward(floor(name)), [1, TOKKUL_WON]);
  assert.deepEqual(waiting(player.getAttribute(OVERFLOW)), []);
  World.getItems().filter(pile => pile.getOwner() === name).forEach(pile => core.ItemOnGroundManager.deregister(pile));
});
