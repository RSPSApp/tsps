// Run after `yarn build`: node --test tests/sailors-amulet-teleports.test.cjs
// The sailors' amulet's four teleports, carried and worn, and the Sailors' Markers that open three of them (Wiki;
// rsprox.net recordings 907, 935 and 4152). A whole world: every plugin loaded, a real Player, the native client
// packets and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("sailors-amulet-teleports");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const SailorsAmulet = require("../plugins/items/SailorsAmulet.plugin");

const HOME = [3222, 3218, 0];
const INVENTORY = { groupId: 149, childId: 0, widgetId: 149 << 16 };
const WORN_NECK = { groupId: 387, childId: 17, widgetId: (387 << 16) | 17 };
const PACK_TELEPORT_OP = 4; // rec 907 ticks 6490 and 10004: IF_SUBOP on 149:0, item 32399, op 4, entry 1 (Port Roberts).
const MARKERS = { "Port Roberts": [59985, 1902, 3304], "Red Rock": [59986, 2803, 2523], "Deepfin Point": [59988, 1936, 2766] };
const LOCKED = "You must find a sailors' marker at that location before teleporting there.";
const LABELS = SailorsAmulet.DESTINATIONS.map(({ label }) => label);

let core, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function sailor(t, { charges = 100, at = HOME, markers = 0b1111, worn = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`sailor${sailor.count = (sailor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  if (markers) p.setAttribute(SailorsAmulet.MARKERS_ATTRIBUTE, markers);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  const messages = [], strings = [], sounds = [];
  const sender = p.getPacketSender();
  const spy = (name, fn) => { const real = sender[name].bind(sender); sender[name] = (...args) => { fn(...args); return real(...args); }; };
  spy("sendMessage", (text) => messages.push(text));
  spy("sendString", (text) => strings.push(text));
  spy("sendSound", (id) => sounds.push(id));
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  messages.length = 0;
  const c = new ClientConnection(channel);
  c.player = p;
  let out = false;
  const logout = () => {
    if (out) return;
    out = true;
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  };
  t.after(logout);
  if (charges !== null) {
    const amulet = new core.Item(charges ? I.SAILORS_AMULET : I.SAILORS_AMULET_INERT_, 1);
    if (charges) amulet.setMetaValue(SailorsAmulet.CHARGES_META_KEY, charges);
    if (worn) p.getEquipment().setItem(core.Equipment.AMULET_SLOT, amulet);
    else p.getInventory().setItem(0, amulet);
  }
  const turn = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      c.processTurnPackets();
      core.World.process();
      p.needsPlacement = false;
    }
  };
  const amulet = () => [...p.getInventory().getItems(), ...p.getEquipment().getItems()].find((item) => [I.SAILORS_AMULET, I.SAILORS_AMULET_INERT_].includes(item?.getId?.()));
  const params = () => CacheDefinitions.getItem(I.SAILORS_AMULET).params;
  return {
    p, c, messages, strings, sounds, turn, logout, amulet,
    left: () => SailorsAmulet._test.charges(amulet()),
    where: () => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()],
    pack: (label) => ({ type: "widget_action", ...INVENTORY, slot: 0, itemId: I.SAILORS_AMULET, buttonNum: PACK_TELEPORT_OP,
      subOpId: CacheDefinitions.getItem(I.SAILORS_AMULET).subops[2].indexOf(label) + 1 }),
    worn: (label) => ({ type: "widget_action", ...WORN_NECK, slot: -1, buttonNum: [0, 1, 2, 3, 4, 5].find((i) => params().get(451 + i) === label) + 2 }),
    /** One tick's packets, then `ticks` ticks. */
    send: async (packets, ticks = 6) => { await c.dispatch([].concat(packets)); turn(ticks); },
  };
}

const near = ([x, y, z], label) => {
  const [tx, ty, tz] = SailorsAmulet.DESTINATIONS.find((entry) => entry.label === label).tile;
  return z === tz && Math.abs(x - tx) <= 1 && Math.abs(y - ty) <= 1;
};

test("all four teleports go from the pack's submenu and from the worn options, for one charge each", async (t) => {
  assert.deepEqual(LABELS, ["The Pandemonium", "Port Roberts", "Red Rock", "Deepfin Point"]);
  for (const worn of [false, true]) {
    let charges = worn ? SailorsAmulet.MAX_CHARGES : 100;
    const f = sailor(t, { worn, charges });
    for (const label of LABELS) {
      f.p.setLocation(new core.Location(...HOME));
      await f.c.dispatch([worn ? f.worn(label) : f.pack(label)]);
      f.turn(2);
      assert.deepEqual(f.where(), HOME, "still casting");
      f.turn();
      assert.ok(near(f.where(), label), `lands on tick 3: ${label}, ${worn ? "worn" : "carried"}: ${f.where()}`);
      assert.equal(f.left(), --charges);
      assert.equal(core.RegionManager.blocked(f.p.getLocation(), null), false, "on a free tile");
    }
    assert.deepEqual(f.messages, []);
  }
});

test("only The Pandemonium is open before the markers: the others say so and keep the charge", async (t) => {
  for (const worn of [false, true]) {
    const f = sailor(t, { worn, markers: 0 });
    const click = worn ? f.worn : f.pack;
    for (const label of LABELS.slice(1)) {
      await f.send(click(label));
      assert.deepEqual(f.where(), HOME, label);
    }
    assert.deepEqual(f.messages, [LOCKED, LOCKED, LOCKED]);
    assert.equal(f.left(), 100);
    await f.send(click("The Pandemonium"));
    assert.ok(near(f.where(), "The Pandemonium"));
    assert.equal(f.left(), 99);
  }
});

test("inspecting a dock's Sailors' Marker opens that dock's teleport only, and is remembered", async (t) => {
  for (const [label, [id, x, y]] of Object.entries(MARKERS)) {
    // South of the marker, or whichever side is free.
    core.RegionManager.loadMapFiles(x, y);
    const side = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dy]) => [x + dx, y + dy, 0]).find((tile) => !core.RegionManager.blocked(new core.Location(...tile), null));
    for (const charges of [100, 0, null]) {
      const f = sailor(t, { markers: 0, at: side, charges });
      const varbit = CacheDefinitions.getVarbitId({ "Port Roberts": "sailors_amulet_roberts", "Red Rock": "sailors_amulet_redrock", "Deepfin Point": "sailors_amulet_deepfin" }[label]);
      assert.equal(f.p.getPacketSender().getVarbit(varbit), 0);
      await f.send({ type: "object_option", id, x, y, clickType: 1 }, 3);
      assert.equal(f.p.getPacketSender().getVarbit(varbit), 1, label);
      assert.deepEqual(f.sounds, [2655]);
      const line = "After inspecting the marker, you get the feeling that<br>you could get back here with your sailors' amulet.";
      if (charges === null) assert.ok(f.strings.some((text) => text.replaceAll("<br>", " ").endsWith("that you could get back here somehow.")), "without an amulet");
      else assert.ok(f.strings.includes(line), f.strings.join(" | "));

      f.messages.length = 0;
      await f.send({ type: "object_option", id, x, y, clickType: 1 }, 3);
      assert.deepEqual(f.messages, ["You don't think you can gain anything else by looking at this marker."]);
      assert.deepEqual(f.sounds, [2655], "no second unlock");
      if (charges !== 100) continue;
      for (const other of LABELS.slice(1)) {
        f.p.setLocation(new core.Location(...HOME));
        await f.send(f.pack(other));
        assert.equal(near(f.where(), other), other === label, `${other} after ${label}'s marker`);
      }
      const saved = f.p.getAttribute(SailorsAmulet.MARKERS_ATTRIBUTE);
      assert.equal(sailor(t, { markers: saved }).p.getPacketSender().getVarbit(varbit), 1, "sent again at login");
    }
  }
});

test("clicking again costs nothing: on the same tick, on every tick, with a walk or the worn option in between", async (t) => {
  for (const worn of [false, true]) {
    const f = sailor(t, { worn });
    const click = worn ? f.worn : f.pack;
    await f.send([click("Port Roberts"), click("Deepfin Point"), click("The Pandemonium")], 0);
    for (let tick = 0; tick < 2; tick++) {
      f.turn();
      assert.deepEqual(f.where(), HOME);
      await f.send([click("Deepfin Point"), { type: "move", worldX: 3225, worldY: 3218, modifierFlags: 0 }, click("The Pandemonium")], 0);
    }
    f.turn();
    assert.ok(near(f.where(), "Port Roberts"), `${f.where()}`);
    assert.equal(f.left(), 99);
  }
});

test("taking the amulet off, or putting it on, during the cast doesn't bring the charge back", async (t) => {
  for (const worn of [false, true]) {
    const f = sailor(t, { worn });
    await f.send((worn ? f.worn : f.pack)("Port Roberts"), 1);
    await f.send(worn ? { type: "widget_action", ...WORN_NECK, slot: -1, buttonNum: 1 }
      : { type: "inventory_action", slot: 0, itemId: I.SAILORS_AMULET, widgetId: INVENTORY.widgetId, option: "Wear", optionIndex: 2 });
    assert.ok(near(f.where(), "Port Roberts"));
    assert.equal(f.left(), 99);
  }
});

test("the last charge leaves the inert amulet where it was", async (t) => {
  for (const worn of [false, true]) {
    const f = sailor(t, { worn, charges: 1 });
    await f.send((worn ? f.worn : f.pack)("The Pandemonium"));
    assert.ok(near(f.where(), "The Pandemonium"));
    const container = worn ? f.p.getEquipment() : f.p.getInventory();
    assert.equal(container.getItems()[worn ? core.Equipment.AMULET_SLOT : 0].getId(), I.SAILORS_AMULET_INERT_);
    assert.equal(f.amulet().getMetaValue(SailorsAmulet.CHARGES_META_KEY), undefined);
    const landed = f.where();
    await f.send((worn ? f.worn : f.pack)("The Pandemonium"));
    assert.deepEqual(f.where(), landed, "nothing left to use");
  }
});

test("it works to level 20 Wilderness, and not deeper or under a teleblock, keeping the charge", async (t) => {
  const level20 = [3100, 3672, 0];
  const level21 = [3100, 3680, 0];
  const deep = sailor(t, { at: level21 });
  deep.turn(2);
  assert.equal(deep.p.getWildernessLevel(), 21);
  await deep.send(deep.pack("The Pandemonium"));
  assert.deepEqual([deep.where(), deep.left()], [level21, 100]);
  const blocked = sailor(t, { at: level20 });
  blocked.turn(2);
  assert.equal(blocked.p.getWildernessLevel(), 20);
  blocked.p.getCombat().getTeleblockTimer().start(100);
  await blocked.send(blocked.pack("The Pandemonium"));
  assert.deepEqual([blocked.where(), blocked.left()], [level20, 100]);
  blocked.p.getCombat().getTeleblockTimer().stop();
  await blocked.send(blocked.pack("The Pandemonium"));
  assert.ok(near(blocked.where(), "The Pandemonium"));
  assert.equal(blocked.left(), 99);
});

test("logging out during the cast spends the one charge", async (t) => {
  const f = sailor(t);
  await f.send(f.pack("Port Roberts"), 2);
  f.logout();
  f.turn(4);
  assert.equal(f.left(), 99);
});
