// The ways out of the Inferno at the ticks that decide a cape, with client bytes, world ticks and real saves.
let core, I, exit;
const world = require("./helpers/inferno-world.cjs")("inferno-leaving", made => ({ core, I } = made), goOn);
const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Entry = require("../plugins/minigames/inferno/Entry.Inferno");
const Run = require("../plugins/minigames/inferno/Run.Inferno");
const { Server, PM, World, client, connect, leave, ticks, saves } = world;

const ESCAPE_CRYSTAL = 22517, CAVE_EXIT = { x: 2269, y: 5325 }, TOKKUL_WON = 16440, KET_KEH = 7690;
const BUSY = 12393, CUTSCENE_STATUS = 4606, IN_INFERNO = 11878, FADE = 174, QUESTION = 219, SETTINGS = 134;
const FULL = "Your inventory is full, so some of your items have been placed on the ground.";
// As the client sends them (the 2269,5325 exit is object 30283, the question's option 1 is "Yes").
const QUICK_EXIT = "1c085d144d80764b", ALL_SETTINGS = "1700740020ffffffff", YES = "3e008100db0001";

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

const send = (made, hex) => made.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
const hex4 = value => value.toString(16).padStart(4, "0");
/** The crystal's Teleport, its second option. */
const crystal = player => `19${(149 << 16).toString(16).padStart(8, "0")}${hex4(player.getInventory().getSlotForItemId(ESCAPE_CRYSTAL))}${hex4(ESCAPE_CRYSTAL)}`;

/** What the player is sent from here on: the last value of each varbit, the messages and the camera's packets. */
function watch(t, player) {
  const sender = player.getPacketSender(), seen = { varbits: new Map(), messages: [], camera: [] };
  const spy = (name, note) => {
    const real = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { note(...args); return real(...args); });
  };
  spy("sendVarbit", (id, value) => seen.varbits.set(id, value));
  spy("sendCameraReset", () => seen.camera.push("reset"));
  const say = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", message => { seen.messages.push(message); return say(message); });
  return seen;
}

async function inRun(wave) {
  const made = await client(), { player } = made;
  player.setAttribute("inferno:start-wave", wave);
  Run.enter(player);
  return made;
}
/** TzKal-Zuk's introduction, `tick` ticks in. */
async function introduced(tick) {
  const made = await inRun(69);
  made.player.getInventory().adds(ESCAPE_CRYSTAL, 1);
  for (let i = 0; i < 60 && !Run.sessionOf(made.player).zuk; i++) await ticks(1);
  await ticks(tick);
  return made;
}
/** The fight with him, and the player beside the way out. */
async function fighting() {
  const made = await introduced(13), { player } = made;
  assert.equal(Run.sessionOf(player).zuk.started, true);
  player.moveTo(new core.Location(CAVE_EXIT.x, CAVE_EXIT.y + 3, 0));
  await ticks(1);
  return made;
}
/** As a boolean: a failed comparison of a session itself would print the whole world. */
const playing = player => Run.sessionOf(player) !== null;
const fall = player => Run.sessionOf(player).zuk.zuk.setHitpoints(0);

const floor = name => World.getItems().filter(pile => pile.getOwner() === name && !pile.isPendingRemoval());
const amount = (player, id) => [player.getInventory().getAmount(id),
  floor(player.getUsername()).filter(pile => pile.getItem().getId() === id).reduce((sum, pile) => sum + pile.getItem().getAmount(), 0)];
function assertWonOnce(player, where) {
  const at = (many) => (where === "floor" ? [0, many] : [many, 0]);
  assert.equal(playing(player), false);
  assert.deepEqual(amount(player, I.INFERNAL_CAPE), at(1), "one cape");
  assert.deepEqual(amount(player, I.TOKKUL), at(TOKKUL_WON), "the win's TokKul, and no lost run's");
  assert.equal(Run.completions(player), 1);
  assert.equal(player.getAttribute(Run.ATTR_WAVE) ?? null, null);
  assert.ok(player.getAttribute("inferno:best-ticks") > 0, "the run's length is kept");
}

for (const [way, click] of [["an escape crystal", ({ player }) => crystal(player)], ["Quick-exit", () => QUICK_EXIT]]) {
  test(`${way} between TzKal-Zuk's fall and the pay-out leaves with the win`, async () => {
    for (const wait of [0, 1, 4, 6]) {
      const made = await fighting(), { player } = made;
      fall(player);
      await ticks(wait);
      assert.equal(playing(player), true, "not paid yet");
      await send(made, click(made));
      await ticks(1);
      assert.equal(playing(player), false, "out with the click, before the pay-out's own tick");
      await ticks(8);
      assertWonOnce(player, "pack");
      assert.equal(player.getInventory().getAmount(ESCAPE_CRYSTAL), way === "Quick-exit" ? 1 : 0);
    }
  });
}

test("\"Yes - really leave.\" answered as he falls leaves with the win", async t => {
  const made = await fighting(), { player } = made;
  Entry.exitCave({ player });
  assert.equal(player.getPacketSender().getChatboxGroupId(), QUESTION);
  const seen = watch(t, player);
  fall(player);
  await send(made, YES);
  await ticks(8);
  assertWonOnce(player, "pack");
  for (const line of [/^Duration: /, /^Your TzKal-Zuk kill count is: /]) {
    assert.equal(seen.messages.filter(message => line.test(message)).length, 1);
  }
});

test("the way out before he falls is still a lost run", async () => {
  const made = await fighting(), { player } = made;
  await send(made, QUICK_EXIT);
  await ticks(3);
  assert.equal(playing(player), false);
  assert.deepEqual(amount(player, I.INFERNAL_CAPE), [0, 0]);
  assert.equal(Run.completions(player), 0);
});

test("an escape crystal in TzKal-Zuk's introduction gives the view and the minimap back", async t => {
  for (const tick of [0, 2, 4, 10]) {
    const made = await introduced(tick), { player } = made;
    assert.equal(Run.sessionOf(player).zuk.started, false);
    const seen = watch(t, player);
    await send(made, crystal(player));
    await ticks(2);
    assert.equal(playing(player), false);
    assert.equal(seen.varbits.get(CUTSCENE_STATUS), 0);
    assert.equal(seen.varbits.get(BUSY), 0);
    assert.deepEqual(seen.camera, ["reset"]);
    assert.equal(player.getPacketSender().getOpenSubInterfaces().some(mount => mount.groupId === FADE), false, "no black screen");
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  }
});

test("a reward that finds no room is laid at the player's feet and said once", async t => {
  const made = await fighting(), { player } = made, pack = player.getInventory();
  while (pack.getFreeSlots() > 0) pack.adds(I.BRONZE_DAGGER, 1);
  const seen = watch(t, player);
  fall(player);
  await ticks(8);
  assertWonOnce(player, "floor");
  assert.equal(seen.messages.filter(message => message === FULL).length, 1);
  floor(player.getUsername()).forEach(pile => core.ItemOnGroundManager.deregister(pile));

  const roomy = (await fighting()).player, told = watch(t, roomy);
  fall(roomy);
  await ticks(8);
  assertWonOnce(roomy, "pack");
  assert.equal(told.messages.includes(FULL), false);
});

/** The fight with a full pack. */
async function packed() {
  const made = await fighting(), pack = made.player.getInventory();
  while (pack.getFreeSlots() > 0) pack.adds(I.BRONZE_DAGGER, 1);
  return made;
}
/** The reward on the floor, without the bones of a death. */
const piles = name => floor(name).filter(pile => pile.getItem().getId() !== I.BONES).map(pile => `${pile.getItem().getId()} at ${pile.getPosition().getX()},${pile.getPosition().getY()}`);

test("a player who dies between his fall and the pay-out with a full pack finds the reward where they respawn", async t => {
  for (const wait of [0, 1, 3, 6]) {
    const { player } = await packed(), seen = watch(t, player);
    fall(player);
    await ticks(wait);
    player.setHitpoints(0);
    for (let i = 0; i < 20 && (playing(player) || player.isFinishingDeath()); i++) await ticks(1);
    await ticks(1);
    assertWonOnce(player, "floor");
    const at = `${player.getLocation().getX()},${player.getLocation().getY()}`;
    assert.deepEqual(piles(player.getUsername()).sort(), [`${I.INFERNAL_CAPE} at ${at}`, `${I.TOKKUL} at ${at}`], `dead after ${wait}`);
    assert.equal(seen.messages.filter(message => message === FULL).length, 1);
    floor(player.getUsername()).forEach(pile => core.ItemOnGroundManager.deregister(pile));
  }
});

test("a connection lost as he falls, the fight still holding the player, keeps a full pack's reward for the next login", async () => {
  const { name, player } = await packed();
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(1, core.HitMask.RED).markAttack()]);
  await ticks(1);
  fall(player);
  player.getSession().getChannel().close();
  await ticks(8);
  assert.equal(player.isRegistered(), true, "held by the fight");
  assert.equal(playing(player), false, "paid");
  assert.deepEqual(piles(player.getUsername()), [], "nothing on a floor nobody stands on");
  await leave(player);
  await saves().flush();
  // Read twice: a login takes its save apart.
  for (const [where, save] of [["pack", saves().load(name)], ["floor", saves().load(name)]]) {
    const back = connect(name, save).player;
    back.needsPlacement = false;
    assert.equal(back.getInventory().getFreeSlots(), 0);
    if (where === "pack") back.getInventory().delete(I.BRONZE_DAGGER, 2);
    await ticks(3);
    assertWonOnce(back, where);
    const at = `${back.getLocation().getX()},${back.getLocation().getY()}`;
    if (where === "floor") assert.deepEqual(piles(name).sort(), [`${I.INFERNAL_CAPE} at ${at}`, `${I.TOKKUL} at ${at}`], "where they stand");
    floor(name).forEach(pile => core.ItemOnGroundManager.deregister(pile));
    await leave(back);
  }
});

test("a lost run's TokKul comes with the recorded line, and the arena's varbit is set only inside", async t => {
  const { player } = await client(), seen = watch(t, player), pack = player.getInventory();
  while (pack.getFreeSlots() > 0) pack.adds(I.BRONZE_DAGGER, 1);
  player.setAttribute("inferno:start-wave", 2);
  Run.enter(player);
  assert.equal(seen.varbits.get(IN_INFERNO), 1);
  Run.leave(player);
  assert.equal(seen.varbits.get(IN_INFERNO), 0);
  assert.equal(player.getDialogueManager().getCurrent().text, "Well done in Inferno, you can take this TokKul as<br>reward.");
  assert.equal(seen.messages.filter(message => message === FULL).length, 1);
  floor(player.getUsername()).forEach(pile => core.ItemOnGroundManager.deregister(pile));
});

/** The varbit as every client gets it, a login's included: player name -> the last value, or undefined for none. */
function watchInside(t) {
  const proto = Object.getPrototypeOf(new core.Player(null).getPacketSender()), real = proto.sendVarbit, last = new Map();
  t.mock.method(proto, "sendVarbit", function (id, value) {
    if (id === IN_INFERNO) last.set(this.player.getUsername(), value);
    return real.call(this, id, value);
  });
  return last;
}
const LUMBRIDGE = [3222, 3218, 0];
/** Out without the ways out, as a staff teleport or another plugin's move does it. */
const moved = player => player.moveTo(new core.Location(...LUMBRIDGE));
/** Saved, and back in. */
async function again({ name, player }, last) {
  if (player.isRegistered()) await leave(player);
  await saves().flush();
  last.delete(name);
  const back = connect(name, saves().load(name)).player;
  back.needsPlacement = false;
  await ticks(3);
  return back;
}

const ENDS = {
  "moved out by something else": async ({ player }) => { moved(player); await ticks(2); },
  "moved out, and out of the game at once": async ({ player }) => { moved(player); await leave(player); },
  "moved out, and dead at once": async ({ player }) => { moved(player); player.setHitpoints(0); await ticks(12); },
  "the arena taken down around them": async ({ player }) => { Run.sessionOf(player).area.destroy(); await ticks(2); },
  "a death": async ({ player }) => { player.setHitpoints(0); await ticks(12); },
  "Quick-exit": async made => { await send(made, QUICK_EXIT); await ticks(2); },
  "moved out, and a server stop": async ({ player }) => { moved(player); await Server.gracefulShutdown("test"); goOn(); },
};
for (const wave of [5, 69]) {
  for (const [way, end] of Object.entries(ENDS)) {
    test(`wave ${wave}, ${way}: player_in_inferno is 0, and 1 after the next login only in a run`, async t => {
      const last = watchInside(t), made = wave === 69 ? await fighting() : await inRun(wave), { name, player } = made;
      if (wave !== 69) {
        player.moveTo(new core.Location(CAVE_EXIT.x, CAVE_EXIT.y + 3, 0));
        await ticks(1);
      }
      assert.equal(last.get(name), 1);
      await end(made);
      await ticks(2);
      assert.equal(last.get(name), 0);
      assert.equal(playing(player), false);
      const back = await again(made, last);
      // One who still stands in the arena has their run back, as after a logout in it.
      const resumed = way === "the arena taken down around them";
      assert.equal(playing(back), resumed);
      assert.equal(last.get(name) === 1, resumed);
    });
  }
}

test("moved out by something else: task and saved wave cleared where they landed, no TokKul or dialogue", async t => {
  const leaves = [];
  PM.createApi("inferno-moved-out-test").onCustomEvent("slayer:leave-task-area", event => leaves.push(event));
  const { player } = await inRun(12);
  await ticks(2);
  const tokkulBefore = amount(player, I.TOKKUL);
  moved(player);
  await ticks(3);
  assert.equal(playing(player), false, "the run ended");
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3222, 3218], "still where they were moved");
  assert.equal(player.getAttribute("inferno:wave"), null, "no saved wave to resume");
  assert.deepEqual(amount(player, I.TOKKUL), tokkulBefore, "no exit TokKul");
  assert.ok(!player.getDialogueManager().getCurrent(), "no exit dialogue");
  assert.equal(leaves.filter(event => event.player === player).length, 1, "the task is cleared once");
});

test("a logout and a server stop inside keep the run: player_in_inferno is 1 again only with it", async t => {
  const last = watchInside(t);
  for (const stop of [false, true]) {
    const made = await inRun(5), { name, player } = made;
    await ticks(3);
    if (stop) { await Server.gracefulShutdown("test"); goOn(); }
    await leave(player);
    assert.equal(last.get(name), 0);
    const back = await again(made, last);
    assert.equal(last.get(name), 1);
    assert.equal(playing(back), true);
    moved(back);
    await ticks(2);
    assert.equal(last.get(name), 0);
  }
});

test("each support is its own recorded object", async () => {
  const { player } = await inRun(5); // rsprox 3958 tick 233, 3959 to 3961 tick 1
  assert.deepEqual(Run.sessionOf(player).supports.map(({ objectId, x, y }) => [objectId, x, y]),
    [[30353, 2257, 5349], [30355, 2274, 5351], [30354, 2267, 5335]]);
});

/** In the air over the chasm, where the server holds the player from the first tick of the leap. */
async function leaping() {
  const made = await client(), { player } = made;
  player.setAttribute(Entry.ATTR_SACRIFICED, true);
  Entry.jumpIn({ player });
  await ticks(6);
  assert.equal(player.getLocation().getY(), Entry.JUMP_TILE.y + Entry.FALL.leapTiles);
  return made;
}

test("a server stop in the middle of the leap has the player on the walkway at the next login", async () => {
  const { name, player } = await leaping();
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  const save = saves().load(name);
  goOn();
  await leave(player);
  const back = connect(name, save);
  back.player.needsPlacement = false;
  await ticks(3);
  assert.deepEqual([back.player.getLocation().getX(), back.player.getLocation().getY()], [Entry.JUMP_TILE.x, Entry.JUMP_TILE.y]);
  assert.equal(back.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(playing(back.player), false);
});

test("a stop that is called off changes nothing: the leap lands, and a win is paid once", async t => {
  const jumper = (await leaping()).player, { player } = await fighting();
  const log = console.error;
  t.mock.method(console, "error", (...args) => {
    if (args[0] !== "[shutdown] afterPersist hook failed; shutdown cancelled.") log(...args);
  });
  fall(player);
  await Server.gracefulShutdown("test", "exit", { afterPersist() { throw new Error("called off"); } });
  assert.equal(exit.mock.callCount(), 0);
  await ticks(12);
  assertWonOnce(player, "pack");
  assert.equal(playing(jumper), true);
});

test("an answer counts with a window opened since", async () => {
  const made = await inRun(5), { player } = made;
  Entry.exitCave({ player });
  await send(made, ALL_SETTINGS);
  await ticks(1);
  assert.equal(player.getInterfaceId(), SETTINGS);
  await send(made, YES);
  await ticks(1);
  assert.equal(playing(player), false);

  const giver = await client(), { player: owner } = giver;
  owner.getInventory().adds(I.INFERNAL_CAPE, 1);
  const npc = core.NPC.create(KET_KEH, new core.Location(2494, 5113, 0));
  require("../plugins/minigames/inferno/CapeExchange.Inferno").exchange({ player: owner, npc, npcId: 11248 });
  assert.equal(owner.getPacketSender().getChatboxGroupId(), QUESTION);
  await send(giver, ALL_SETTINGS);
  await ticks(1);
  await send(giver, YES);
  await ticks(1);
  assert.equal(owner.getInventory().getAmount(I.INFERNAL_CAPE), 0);
});
