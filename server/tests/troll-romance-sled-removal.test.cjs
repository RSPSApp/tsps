// Run after `yarn build`: node --test tests/troll-romance-sled-removal.test.cjs
// How the waxed sled comes off when its rider leaves Trollweiss Mountain. rsprox.com: a games necklace
// says "You remove the sled." with sound 2238 on landing, before its own line (6a2e12566b9e46298af1fce846130f3c
// tick 3969, 8fa6a7185b82467daaa48024ce01b99b tick 2037); the tunnel says and plays nothing
// (b42dff9d4d424090bf7645134461ba64 tick 2279, 78796958eaa94c7f876c99f2734fd7cf tick 6030,
// 0fa27169aa2042b38b4e7adc9fb0ff7b tick 26168). Real packets, whole world ticks, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PACK = 149 << 16;
const TUNNEL = { id: 5012, x: 2795, y: 3717 };
const FLOWERS = [2781, 3784, 0];
const TUNNEL_MOUTH = [2795, 3719, 0];
const REMOVE_SOUND = 2238;
const LINE = "You remove the sled.";
let core, I;

before(async () => {
  h.key = "troll_romance";
  await h.setup([[2781, 3784], [2795, 3719], [2799, 10134], [2899, 3555]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function rider(t, at, { worn = true, items = [] } = {}) {
  const f = h.actor(t, { stage: 30, at, items, done: ["death_plateau", "troll_stronghold"] });
  const link = f.connection;
  f.player.getSession().setTurnPacketProcessor(() => link.processTurnPackets(), () => link.hasTurnInput(), () => link.lastQueuedWorldClick());
  if (worn) f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.SLED_2, 1));
  return f;
}
async function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    await core.World.process();
  }
}
const weapon = (f) => f.player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId() ?? -1;
const count = (f, id) => f.player.getInventory().getAmount(id);
const on = (f) => `${f.player.getLocation().getX()},${f.player.getLocation().getY()}`;
const said = (f, text) => f.messages.filter((message) => message.text === text).map((message) => message.tick);
const heard = (f) => f.calls.filter((call) => call.name === "sendSoundEffect" && call.args[0] === REMOVE_SOUND).map((call) => call.tick);

/** Rubs the necklace for Burthorpe and waits for the landing; returns the landing's tick. */
async function rub(f) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.GAMES_NECKLACE_8_);
  assert.ok(slot >= 0, "carries a games necklace");
  await f.connection.dispatch([{ type: "inventory_action", slot, itemId: I.GAMES_NECKLACE_8_, widgetId: PACK, option: "Rub" }]);
  await tick(f);
  const { options } = h.MultiChatboxPrompt.getPending(f.player);
  await f.connection.dispatch([{
    type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.findIndex((text) => /Burthorpe/.test(text)) + 1,
  }]);
  const from = on(f);
  for (let i = 0; i < 12 && on(f) === from; i++) await tick(f);
  assert.notEqual(on(f), from, "landed");
  return f.tick;
}

test("a games necklace takes the sled off on landing, with live's line and sound, before its own line", async (t) => {
  const f = rider(t, FLOWERS, { worn: false, items: [I.GAMES_NECKLACE_8_, I.SLED_2] });
  await tick(f, 3);
  await f.connection.dispatch([{ type: "inventory_action", slot: 1, itemId: I.SLED_2, widgetId: PACK, option: "Ride" }]);
  await tick(f);
  assert.equal(weapon(f), I.SLED_2);
  assert.deepEqual(heard(f), [f.tick], "live's sound for getting on, too");
  f.calls.length = 0;
  assert.deepEqual(f.player.getRenderAnimations(), [1461, 1468, 1468, 1468, 1468, 1468, 1468]);
  const landed = await rub(f);
  assert.deepEqual(said(f, LINE), [landed]);
  assert.deepEqual(heard(f), [landed]);
  assert.equal(weapon(f), -1);
  assert.equal(count(f, I.SLED_2), 1);
  assert.equal(f.player.getRenderAnimations(), null);
  const texts = f.messages.map((message) => message.text);
  assert.ok(texts.indexOf(LINE) < texts.findIndex((text) => /Your games necklace has/.test(text)), texts.join(" | "));
  await tick(f, 3);
  assert.equal(count(f, I.SLED_2), 1, "once");
  assert.equal(said(f, LINE).length, 1);
});

test("the tunnel takes it off without a line or a sound", async (t) => {
  const f = rider(t, TUNNEL_MOUTH);
  await tick(f, 3);
  await f.connection.dispatch([{ type: "object_option", id: TUNNEL.id, x: TUNNEL.x, y: TUNNEL.y, clickType: 1 }]);
  await tick(f, 3);
  assert.equal(on(f), "2799,10134");
  assert.equal(weapon(f), -1);
  assert.equal(count(f, I.SLED_2), 1);
  assert.deepEqual(said(f, LINE), []);
  assert.deepEqual(heard(f), []);
});

test("with no room the sled is lost without the line, as before", async (t) => {
  const f = rider(t, FLOWERS, { items: [I.GAMES_NECKLACE_8_, ...Array(27).fill(I.BUCKET_OF_WAX)] });
  await tick(f, 3);
  await rub(f);
  assert.equal(weapon(f), -1);
  assert.equal(count(f, I.SLED_2), 0);
  assert.deepEqual(said(f, LINE), []);
});

test("a sled carried in the pack, and one worn outside the mountain, say nothing", async (t) => {
  const f = rider(t, FLOWERS, { worn: false, items: [I.GAMES_NECKLACE_8_, I.SLED_2] });
  await tick(f, 3);
  await rub(f);
  assert.equal(count(f, I.SLED_2), 1);
  assert.deepEqual(said(f, LINE), []);

  const g = rider(t, [2899, 3560, 0], { items: [I.GAMES_NECKLACE_8_] });
  await tick(g, 3);
  await rub(g);
  assert.deepEqual(said(g, LINE), []);
});

test("a death and a logout on the mountain say nothing", async (t) => {
  const f = rider(t, FLOWERS);
  await tick(f, 3);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  await tick(f, 12);
  assert.notEqual(on(f), "2781,3784");
  assert.notEqual(weapon(f), I.SLED_2);
  assert.deepEqual(said(f, LINE), []);

  const g = rider(t, FLOWERS);
  await tick(g, 3);
  h.PM.emitPlayerLogout({ player: g.player, username: g.player.getUsername() });
  assert.equal(weapon(g), I.SLED_2, "logging out keeps the player on the sled");
  assert.deepEqual(said(g, LINE), []);
});
