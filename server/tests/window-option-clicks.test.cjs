// Run after `yarn build`: node --test tests/window-option-clicks.test.cjs
//
// The client sends a window click as IF_BUTTON1 to 10: the packet's number is the option clicked. These tests put
// those bytes through the real decoder with every plugin loaded, so a handler sees exactly what a player's click
// gives it. Clicks built by hand carry an `opId` the packet does not have, which hid that these windows ignored it.
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/with-hub-plugins.cjs")("interface/TeleportInterface", "interface/MaxHitsInterface");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { CommandPacketListener } = require("../dist/net/packet/impl/CommandPacketListener");

const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");
const { encodeVarp } = require("../dist/net/protocol/ClientProtocol");

let core, I;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 1;
function online(t, rights) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`winclick${nextIndex++}`);
  if (rights) player.setRights(rights);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setRegistered(true);
  player.moveTo(new core.Location(2609, 3118, 0));
  player.setNeedsPlacement(false);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const messages = [];
  t.mock.method(player, "sendMessage", (text) => { messages.push(String(text)); });
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    core.World.getPlayers().remove(player);
  });
  return { player, connection, messages, inventory: player.getInventory() };
}

/** The bytes the client sends for option `op` of a component (`slot`: its dynamic child, if any). */
async function click(f, uid, op, slot = 0xffff) {
  const frame = Buffer.alloc(9);
  frame[0] = ClientPacketId[`IF_BUTTON${op}`];
  frame.writeInt32BE(uid, 1);
  frame.writeUInt16BE(slot, 5);
  frame.writeUInt16BE(0xffff, 7);
  await f.connection.handle(frame);
  f.connection.processTurnPackets();
  await new Promise(resolve => setImmediate(resolve));
}

/** Types an amount into the open prompt. */
function amount(f, value) {
  const prompt = f.player.getEnteredAmountAction();
  assert.ok(prompt, "an amount prompt is open");
  f.player.setEnteredAmountAction(null);
  prompt.execute(value);
}

const component = name => core.CacheDefinitions.getComponentId(name);

test("Nightmare Zone rewards: each Buy option buys, Imbue imbues and Examine does neither", async t => {
  const f = online(t), Common = require("../plugins/minigames/nightmarezone/Common.NightmareZone");
  Common.addPoints(f.player, 2_000_000);
  f.inventory.add(new core.Item(I.BERSERKER_RING, 1));
  const chest = { getId: () => core.CacheDefinitions.getLocId("nzone_lobby_chest"), getLocation: () => new core.Location(2609, 3119, 0) };
  const Shop = require("../plugins/minigames/nightmarezone/Rewards.NightmareZone");
  assert.ok(Shop.open({ player: f.player, object: chest }));

  const resources = component("nzone_rewards:resources"), FLAX = 0, noted = I.FLAX + 1;
  await click(f, resources, 1, FLAX);
  assert.equal(f.inventory.getAmount(noted), 1, "Buy-1");
  await click(f, resources, 2, FLAX);
  assert.equal(f.inventory.getAmount(noted), 6, "Buy-5");
  await click(f, resources, 5, FLAX);
  amount(f, 7);
  assert.equal(f.inventory.getAmount(noted), 13, "Buy-X");
  assert.equal(Common.points(f.player), 2_000_000 - 13 * 75);

  await click(f, component("nzone_rewards:benefits"), 2, 9);
  assert.equal(f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId("nzone_potion_4")), 5, "Buy-5 of absorption");

  const upgrades = component("nzone_rewards:upgrades"), left = Common.points(f.player);
  await click(f, upgrades, 10, 0);
  assert.equal(f.inventory.getItems()[0].getId(), I.BERSERKER_RING, "Examine");
  assert.equal(Common.points(f.player), left);
  await click(f, upgrades, 1, 0);
  assert.equal(f.inventory.getItems()[0].getId(), I.BERSERKER_RING_I_, "Imbue");
});

test("::maxhits renders the current loadout with the public combat formulas", t => {
  const { player } = online(t);
  const sender = player.getPacketSender();
  const lines = t.mock.method(sender, "sendString", () => sender);
  CommandPacketListener.execute(player, "maxhits");
  assert.ok(lines.mock.calls.some(call => String(call.arguments[0]).includes("Wind Strike")));
});

test("::teleports: right-click Teleport goes there, and Favourite keeps the place without selecting it", async t => {
  const f = online(t), { Destinations, ROW_UIDS } = require("../plugins/interface/TeleportInterface.entry")._test;
  const sent = [];
  t.mock.method(core.TeleportHandler, "teleport", (_player, location) => { sent.push(location); });
  CommandPacketListener.execute(f.player, "teleports");
  const row = name => Destinations.byId(Destinations.catalog(() => []).find(entry => entry.name === name).id);
  const [first, second] = [row("Al Kharid"), row("Ardougne")];
  await click(f, ROW_UIDS[0], 1, first.id);
  const selected = f.player.getAttribute("teleports:selected");
  assert.equal(selected, first.key);
  await click(f, ROW_UIDS[0], 3, second.id);
  assert.deepEqual([...f.player.getAttribute("teleports:favourites")], [second.key]);
  assert.equal(f.player.getAttribute("teleports:selected"), selected, "the panel's Teleport button still means Al Kharid");
  assert.equal(sent.length, 0);
  await click(f, ROW_UIDS[0], 2, second.id);
  assert.equal(sent.length, 1);
});

for (const [layout, stone] of [["Resizable - Classic", (161 << 16) | 61], ["Fixed", (548 << 16) | 66],
  ["Resizable - Modern", (164 << 16) | 54], ["mobile", (601 << 16) | 102]]) {
  test(`the Character Summary tab's right-click options open their page and bring the tab forward (${layout})`, async t => {
    const f = online(t), sender = f.player.getPacketSender(), scripts = [], sounds = [];
    t.mock.method(sender, "sendClientScript", (...args) => { scripts.push(args); return sender; });
    t.mock.method(sender, "sendSound", (id) => { sounds.push(id); return sender; });
    // rsprox 241/911413 ticks 762, 766 and 768: each option sends the script and the sound.
    for (const [op, tab] of [[3, 1], [4, 2], [2, 0]]) {
      scripts.length = sounds.length = 0;
      await click(f, stone, op);
      assert.equal(sender.getVarbit(8168), tab);
      assert.ok(scripts.some(([id, side]) => id === 915 && side === 2), "toplevel_sidebutton_switch [2]");
      assert.deepEqual(sounds, [2266]);
    }
    scripts.length = sounds.length = 0;
    await click(f, stone, 1);
    assert.ok(!scripts.some(([id]) => id === 915), "the client switches by itself on the first option");
    assert.deepEqual(sounds, []);
  });
}

for (const layout of ["toplevel_osrs_stretch", "toplevel", "toplevel_pre_eoc", "toplevel_osm"]) {
  test(`the other side tabs' right-click options do what they say and bring the tab forward (${layout})`, async t => {
    const f = online(t), sender = f.player.getPacketSender(), scripts = [], sounds = [], mounts = [];
    t.mock.method(sender, "sendClientScript", (...args) => { scripts.push(args); return sender; });
    t.mock.method(sender, "sendSound", (id) => { sounds.push(id); return sender; });
    t.mock.method(sender, "sendSubInterface", (_uid, group) => { mounts.push(group); return sender; });
    const varbit = name => sender.getVarbit(core.CacheDefinitions.getVarbitId(name));
    // rsprox 241/911413 ticks 19 to 194 and 416 to 419: [stone, option, varbit, its value, the interface it opens].
    for (const [tab, op, name, value, group] of [
      [5, 2, "prayer_hidefilterbutton", 1], [5, 2, "prayer_hidefilterbutton", 0],
      [6, 2, "magic_spellbook_hidefilterbutton", 1], [6, 2, "magic_spellbook_hidefilterbutton", 0],
      [7, 4, "side_channels_tab_selected", 1, 701], [7, 5, "side_channels_tab_selected", 2, 702],
      [7, 6, "side_channels_tab_selected", 3, 76], [7, 3, "side_channels_tab_selected", 0, 7],
      [8, 3, "account_current_tab", 1], [8, 4, "account_current_tab", 2], [8, 2, "account_current_tab", 0],
      [9, 2, "friends_panel", 1, 432], [9, 2, "friends_panel", 0, 429],
      [11, 3, "settings_side_panel_tab", 1], [11, 4, "settings_side_panel_tab", 2], [11, 2, "settings_side_panel_tab", 0],
    ]) {
      scripts.length = sounds.length = mounts.length = 0;
      await click(f, component(`${layout}:stone${tab}`), op);
      assert.equal(varbit(name), value, `stone ${tab} option ${op}: ${name}`);
      assert.deepEqual(scripts.filter(([id]) => id === 915), [[915, tab]], `stone ${tab} option ${op}`);
      assert.deepEqual(sounds, [2266], `stone ${tab} option ${op}`);
      assert.deepEqual(mounts, group ? [group] : [], `stone ${tab} option ${op}`);
    }
    scripts.length = sounds.length = mounts.length = 0;
    for (const tab of [5, 6, 7, 8, 9, 11]) await click(f, component(`${layout}:stone${tab}`), 1);
    await click(f, component(`${layout}:stone7`), 2); // "Ironman Group", without one
    assert.deepEqual([scripts, sounds, mounts], [[], [], []], "the client answers the first option by itself");
  });
}

test("a dragged volume slider is what a scene that holds the area sounds reads, and is not sent back", async t => {
  const f = online(t), sender = f.player.getPacketSender();
  const AREA_SOUNDS = core.CacheDefinitions.getVarpId("option_areasounds");
  sender.sendConfig(AREA_SOUNDS, 100); // as login sends it
  const session = f.player.getSession(), sent = [];
  const send = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", packet => { sent.push(Buffer.from(packet).toString("hex")); return send(packet); });
  const varpPacket = value => Buffer.from(encodeVarp(AREA_SOUNDS, value)).toString("hex");

  // IF_TRIGGEROPLOCAL from the area sounds slider (116:137), its volume a zigzag varint.
  const frame = Buffer.alloc(18);
  frame[0] = ClientPacketId.IF_TRIGGEROPLOCAL;
  frame.writeUInt16BE(15, 1);
  frame.writeUInt16BE(13, 3);
  frame.writeInt32LE(0, 5);
  frame.writeUInt16LE(0xffff, 9);
  frame.writeInt32LE((116 << 16) | 137, 11);
  frame.writeUInt16LE(0xffff, 15);
  frame[17] = 20 << 1;
  await f.connection.handle(frame);
  f.connection.processTurnPackets();
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(f.player.getAudioSettings()[AREA_SOUNDS], 20);
  assert.equal(sender.getVarp(AREA_SOUNDS), 20);
  assert.equal(sent.includes(varpPacket(20)), false, "the client has it already");
  sender.replayVarps();
  assert.equal(sent.includes(varpPacket(20)), true, "taking over the player sends the new volume");
  assert.equal(sent.includes(varpPacket(100)), false);
});

test("muting a sound keeps prayer filtering as it was chosen, also after the next login", async t => {
  const f = online(t), sender = f.player.getPacketSender();
  const filteringOff = to => to.getVarbit(core.CacheDefinitions.getVarbitId("prayer_hidefilterbutton"));
  const option = () => click(f, component("toplevel_osrs_stretch:stone5"), 2);
  await option();
  for (const [child, volume, level, shift, bits] of [[110, 168, 40, 0, 8], [124, 169, 65, 8, 7], [138, 872, 90, 15, 7]]) {
    f.player.applyAudioSettingFromClient(volume, level);
    await click(f, (116 << 16) | child, 1);
    assert.equal(f.player.getAudioSettings()[volume], 0, `116:${child} mutes`);
    assert.equal((sender.getVarp(3109) >>> shift) & ((1 << bits) - 1), level, `116:${child} saves its level`);
    assert.equal(filteringOff(sender), 1, `116:${child} leaves prayer filtering off`);
  }
  // On again: the sound settings still hold the varp as it was at the mute, and login sends that first.
  await option();
  assert.equal(filteringOff(sender), 0);
  const next = online(t).player;
  PlayerSave.fromPlayer(f.player).applyToPlayer(next);
  next.onLogin();
  PM.emitPlayerLogin({ player: next, username: next.getUsername(), isNewAccount: false });
  assert.equal(filteringOff(next.getPacketSender()), 0, "prayer filtering is still on after a login");
  assert.equal(next.getPacketSender().getVarp(3109) & 0xff, 40, "with the saved music level");
});

test("::admin: an inventory item's options add, remove and clear instead of setting, and +5 levels adds five", async t => {
  const f = online(t, core.PlayerRights.OWNER), { Layout, SECTION, TAB } = require("../plugins/tools/adminpanel/Controller.AdminPanel")._test;
  const V = require("../plugins/tools/adminpanel/Containers.AdminPanel").C, { COMPONENT: C, BUTTONS, uid } = Layout;
  f.inventory.add(new core.Item(I.NATURE_RUNE, 37));
  const runes = () => f.inventory.getAmount(I.NATURE_RUNE);
  // The panel saves each change, and ignores clicks until that is done.
  const until = async (done, act = () => {}) => {
    for (let i = 0; i < 1000 && !done(); i++) { await act(); if (!done()) await new Promise(resolve => setTimeout(resolve, 10)); }
  };
  const edit = async (op, value, total, message) => {
    await until(() => f.player.getEnteredAmountAction(), () => click(f, uid(V.INVENTORY_START), op));
    amount(f, value);
    await until(() => runes() === total);
    assert.equal(runes(), total, message);
  };
  CommandPacketListener.execute(f.player, "admin");
  await click(f, uid(C.TAB_START + TAB.EDITOR), 1);
  await click(f, uid(C.SECTION_START + SECTION.INVENTORY), 1);
  await edit(3, 5, 32, "Remove quantity");
  await edit(2, 100, 132, "Add quantity");
  await edit(1, 10, 10, "Set quantity");
  await until(() => runes() === 0 || f.player.getEnteredAmountAction(), () => click(f, uid(V.INVENTORY_START), 4));
  assert.equal(runes(), 0, "Remove stack");

  const strength = core.Skill.STRENGTH, level = () => f.player.getSkillManager().getMaxLevel(strength), before = level();
  await until(() => f.player.getEnteredAmountAction(), async () => {
    await click(f, uid(C.SECTION_START + SECTION.SKILLS), 1);
    await click(f, uid(C.SKILL_BUTTON_START + strength.getIndex()), 1);
  });
  await click(f, uid(BUTTONS[2].button), 2);
  await until(() => level() !== before);
  assert.equal(level(), before + 5);
});
