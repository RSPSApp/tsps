// Run after `yarn build`: node --test tests/land-of-the-goblins-crypt-door.test.cjs
// The crypt door of the Goblin Temple: rsprox 1694 ticks 1868-1910 (unlocking it) and 1702 ticks 4753-4780 (after the
// quest), both revision 226. Every plugin is loaded, on the real cache and map, and each click is the client's packet.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");

const KEYS_STAGE = 34, CRYPT_STAGE = 36, SNOTHEAD_STAGE = 38, COMPLETE_STAGE = 56;
const DOOR = 43088, DOOR_TILE = [3743, 4332], ARRIVE = [3743, 4331], MIDDLE = [3744, 4331], CRYPT = [3742, 4382];
const START = [3742, 4330, 0], LUMBRIDGE = [3222, 3218, 0];
const UNLOCKING = 9321, SNEAKING = 9315, UNLOCK_SOUND = 2419, OPEN_SOUNDS = [[5327, 25], [5326, 100], [5325, 200]];
const UNLOCKED_BIT = 1 << 12;
const UNLOCK_TEXT = "You unlock the door using the six keys.", LOCKED = "The door is locked. It needs the keys of all six tribal priests.";
let core, KEYS;

before(async () => {
  h.key = "land_of_the_goblins";
  await h.setup([[3744, 4320], [3742, 4385], [3222, 3218]]);
  core = h.core;
  KEYS = ["SARAGORGAK", "YURKOLGOKH", "HUZAMOGAARB", "EKELESHUUN", "NAROGOSHUUN", "HOROGOTHGAR"].map((tribe) => core.ItemIdentifiers[`${tribe}_KEY`]);
});
after(() => h.teardown());

function actor(t, { stage = KEYS_STAGE, items = KEYS, bits = 0 } = {}) {
  const f = h.actor(t, { stage, at: START, done: [], items,
    attributes: { "land-of-the-goblins:migration": 3, "quest.land_of_the_goblins.bits": bits } });
  h.tick(f);
  f.messages.length = f.calls.length = f.animations.length = 0;
  return f;
}
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const keys = (f) => KEYS.filter((id) => f.player.getInventory().getAmount(id) > 0).length;
const teleport = (f, tile) => f.player.moveTo(new core.Location(...tile));
const click = (f) => f.connection.dispatch([{ type: "object_option", id: DOOR, x: DOOR_TILE[0], y: DOOR_TILE[1], clickType: 1 }]);
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
const animated = (f, id) => f.animations.filter((entry) => entry.id === id).map((entry) => entry.tick);
const sounds = (f, tick) => f.calls.filter((call) => call.name === "sendSoundEffect" && call.tick === tick).map(({ args: [id, , delay] }) => [id, delay]);
const boxes = (f) => f.messages.filter(({ text }) => text === UNLOCK_TEXT).map(({ tick }) => tick);
/** The question is the quest's own OptionDialogue, which h.shown does not see. */
function question(f) {
  const current = f.player.getDialogueManager().getCurrent();
  return current instanceof core.OptionDialogue ? [current.getTitle(), ...current.getOptions()] : null;
}
async function answer(f, childIndex) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex }]);
  h.tick(f);
}
function until(f, done, limit = 40) {
  for (let i = 0; i < limit && !done(); i++) h.tick(f);
  assert.ok(done(), `not within ${limit} ticks; at ${where(f)}, ${JSON.stringify(f.messages)}`);
  return f.tick;
}
const arrive = async (f) => { await click(f); return until(f, () => where(f).join() === ARRIVE.join()); };
async function unlock(f) {
  await arrive(f);
  until(f, () => boxes(f).length === 2);
  await h.continueLine(f);
  h.tick(f);
}

test("unlocking: the keys go in five ticks after arriving, are gone ten later, and Yes leads in 21 ticks on", async (t) => {
  const f = actor(t);
  const arrived = await arrive(f); // 1868
  const started = until(f, () => animated(f, UNLOCKING).length > 0); // 1873
  assert.equal(started - arrived, 5);
  assert.deepEqual([where(f), boxes(f), keys(f)], [MIDDLE, [started], 6]);
  assert.deepEqual(sounds(f, started), [50, 89, 118, 150, 189, 218].map((delay) => [UNLOCK_SOUND, delay]));
  await walk(f, START);
  const unlocked = until(f, () => keys(f) === 0); // 1883
  assert.deepEqual([unlocked - started, where(f), h.stage(f), boxes(f)], [10, MIDDLE, CRYPT_STAGE, [started, unlocked]]);
  assert.equal(h.shown(f).text, UNLOCK_TEXT);
  await h.continueLine(f);
  h.tick(f);
  assert.deepEqual(question(f), ["Enter the Crypt?", "Yes.", "No."]);
  await answer(f, 1); // 1888
  const yes = f.tick;
  assert.deepEqual(sounds(f, yes), OPEN_SOUNDS);
  const moves = [], crawls = [];
  h.PM.createApi("CryptDoorTest").onCustomEvent("player:sync-view", ({ player, view }) => {
    if (player === f.player && view.forcedMovement) crawls.push([f.tick - yes, view.animation, view.forcedMovement.startCycleOffset]);
  });
  const force = f.player.setForceMovement.bind(f.player);
  f.player.setForceMovement = (move) => {
    if (move) moves.push([f.tick - yes, move.getEnd().getX(), move.getEnd().getY(), move.getSpeed(), move.getReverseSpeed(), move.getAnimation()]);
    return force(move);
  };
  assert.equal(until(f, () => where(f).join() === CRYPT.join()) - yes, 21); // 1909
  assert.deepEqual(moves, [[14, 0, 2, 25, 137, SNEAKING]], "under the door at 1902");
  assert.deepEqual(crawls, [[14, { id: SNEAKING, delay: 25 }, 25]], "the crawl starts with the move, not before it");
  assert.equal(h.stage(f), SNOTHEAD_STAGE);
  h.ticks(f, 2);
  await walk(f, [3742, 4384]);
  h.ticks(f, 4);
  assert.deepEqual(where(f), [3742, 4384], "free to walk");
});

test("No stays outside; the unlocked door, and the door after the quest, open with no question", async (t) => {
  const f = actor(t);
  await unlock(f);
  await answer(f, 2);
  h.ticks(f, 25);
  assert.deepEqual([where(f), question(f), h.stage(f)], [MIDDLE, null, CRYPT_STAGE]);
  teleport(f, START);
  h.tick(f);
  for (const g of [f, actor(t, { stage: COMPLETE_STAGE, items: [], bits: UNLOCKED_BIT })]) {
    const stage = Math.max(h.stage(g), SNOTHEAD_STAGE);
    const arrived = await arrive(g); // 1702 tick 4753
    await click(g);
    h.ticks(g, 8);
    await click(g);
    assert.equal(until(g, () => where(g).join() === CRYPT.join()) - arrived, 26); // 4779
    h.ticks(g, 30);
    assert.deepEqual([where(g), question(g), h.stage(g)], [CRYPT, null, stage]);
    assert.equal(g.calls.filter((call) => call.name === "sendSoundEffect" && call.args[0] === OPEN_SOUNDS[0][0]).length, 1, "opened once");
  }
});

test("without all six keys in the pack, or before Bighead tells of them, it stays shut", async (t) => {
  for (const options of [{ items: KEYS.slice(1) }, { stage: KEYS_STAGE - 2 }, { stage: 0 }]) {
    const f = actor(t, options);
    await arrive(f);
    h.ticks(f, 20);
    assert.deepEqual([where(f), f.messages.map(({ text }) => text), h.stage(f)], [ARRIVE, [LOCKED], options.stage ?? KEYS_STAGE]);
    assert.equal(keys(f), (options.items ?? KEYS).length);
  }
});

test("a player who walks off, teleports or dies is not brought back, and can walk and use the door again", async (t) => {
  const off = actor(t);
  await arrive(off);
  await walk(off, [3740, 4328]);
  h.ticks(off, 20);
  assert.deepEqual([where(off), keys(off), boxes(off).length], [[3740, 4328], 6, 0]);
  await unlock(off);
  assert.deepEqual([question(off)?.[0], h.stage(off)], ["Enter the Crypt?", CRYPT_STAGE]);

  // While the keys turn, while the door opens, under it, and in the dark.
  for (const wait of [2, 9]) {
    const f = actor(t);
    await arrive(f);
    until(f, () => animated(f, UNLOCKING).length > 0);
    h.ticks(f, wait);
    teleport(f, LUMBRIDGE);
    h.ticks(f, 20);
    assert.deepEqual([where(f), keys(f), h.stage(f)], [LUMBRIDGE.slice(0, 2), 6, KEYS_STAGE], `${wait} ticks into the unlocking`);
    await walk(f, [3222, 3221]);
    h.ticks(f, 5);
    assert.deepEqual(where(f), [3222, 3221]);
  }
  for (const wait of [1, 13, 14, 15, 16, 17, 18, 19, 20]) {
    const f = actor(t);
    await unlock(f);
    await answer(f, 1);
    h.ticks(f, wait);
    teleport(f, LUMBRIDGE);
    h.ticks(f, 25);
    assert.deepEqual([where(f), h.stage(f)], [LUMBRIDGE.slice(0, 2), CRYPT_STAGE], `${wait} ticks after Yes`);
    await walk(f, [3222, 3221]);
    h.ticks(f, 5);
    assert.deepEqual(where(f), [3222, 3221]);
  }
  const dying = actor(t);
  await arrive(dying);
  until(dying, () => animated(dying, UNLOCKING).length > 0);
  dying.player.isDying = true;
  h.ticks(dying, 12);
  assert.deepEqual([keys(dying), h.stage(dying)], [6, KEYS_STAGE]);
});

test("a key dropped while they turn unlocks nothing; a logout under the door saves the player before it", async (t) => {
  const dropped = actor(t);
  await arrive(dropped);
  until(dropped, () => animated(dropped, UNLOCKING).length > 0);
  dropped.player.getInventory().deleteNumber(KEYS[0], 1);
  h.ticks(dropped, 15);
  assert.deepEqual([keys(dropped), h.stage(dropped), h.shown(dropped)], [5, KEYS_STAGE, null]);

  for (const wait of [13, 15, 20]) {
    const f = actor(t);
    await unlock(f);
    await answer(f, 1);
    h.ticks(f, wait);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual([where(f), h.stage(f)], [MIDDLE, CRYPT_STAGE], `${wait} ticks after Yes`);
  }
});

test("the client is told it is in the crypt on arrival, and that it is not when it leaves", async (t) => {
  const IN_CRYPT = 13608; // lotg_in_crypt
  const packets = (f) => {
    const sent = [], session = f.player.getSession(), send = session.sendClientPacket.bind(session);
    session.sendClientPacket = (packet) => {
      const value = [0, 1].find((bit) => encodeVarbit(IN_CRYPT, bit).equals(packet));
      if (value !== undefined) sent.push([f.tick, value]);
      return send(packet);
    };
    return sent;
  };
  for (const f of [actor(t), actor(t, { stage: COMPLETE_STAGE, items: [], bits: UNLOCKED_BIT })]) {
    const sent = packets(f);
    if (h.stage(f) === COMPLETE_STAGE) await arrive(f);
    else { await unlock(f); await answer(f, 1); }
    const arrived = until(f, () => where(f).join() === CRYPT.join());
    assert.deepEqual(sent, [[arrived, 1]], "1694 tick 1909, 1702 tick 4779");
    h.ticks(f, 2);
    await walk(f, [3742, 4391]);
    h.quest().setStage(f.player, h.stage(f)); // the stage shares its varp
    h.ticks(f, 12);
    assert.deepEqual([where(f), sent.length], [[3742, 4391], 1]);
    assert.equal((f.player.getPacketSender().getVarp(3355) >>> 26) & 1, 1);
    teleport(f, LUMBRIDGE);
    h.tick(f);
    assert.deepEqual(sent.slice(1), [[f.tick, 0]], "1694 tick 2246");
  }

  const back = h.actor(t, { stage: COMPLETE_STAGE, at: [...CRYPT, 0], done: [], items: [], attributes: { "land-of-the-goblins:migration": 3 } });
  const sent = packets(back);
  h.tick(back);
  assert.deepEqual(sent, [[1, 1]], "a login in the crypt");
});
