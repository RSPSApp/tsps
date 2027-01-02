const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { encodePlayJingle, encodePlaySong, SONG_NO_FADES } = require("../dist/net/protocol/ClientProtocol");

const ENTRY = [2437, 5166], OUTSIDE = [2439, 5168, 0], CENTRE = [2400, 5088, 0];
const WAVE = "tzhaar:fight-cave-wave", WIN = "tzhaar:fight-cave-won";
const CAPE = 6570, TOKKUL = 6529, MAX = 0x7fffffff;
before(async () => {
  if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = String.raw`\\.\pipe\cave-test-${process.pid}`;
  h.key = "giant_dwarf";
  h.tick = h.worldTick;
  await h.setup([ENTRY, CENTRE, [2918, 3176]], { definitions: true });
});
after(() => h.teardown());

function fixture(t, at = OUTSIDE, items = []) {
  const f = h.actor(t, { at, items, done: [] });
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.setHitpoints(99);
  f.frames = [];
  const session = f.player.getSession(), send = session.sendClientPacket;
  t.mock.method(session, "sendClientPacket", function(frame) {
    f.frames.push(Buffer.from(frame));
    return send.call(this, frame);
  });
  return f;
}

function login(player) {
  const hooks = PM.loginHooks.filter(hook => hook.pluginName === "TzhaarFightCaves");
  assert.equal(hooks.length, 2);
  for (const hook of hooks) hook.handler({ player, username: player.getUsername() });
  PM.emitCustomEvent("player:bootstrap-complete", { player });
}

for (const distance of [0, 2, 3, 5]) test("entrance approach from " + distance + " extra tiles", async t => {
  const f = fixture(t, [2439 + distance, 5168, 0]);
  await h.clickObject(f, 11833, ENTRY);
  const p = f.player, area = p.getPrivateArea();
  assert.ok(area);
  assert.equal(p.getAttribute(WAVE), 1);
  assert.equal(p.getPacketSender().getChatboxGroupId(), 231);
  assert.equal(area.canTeleport(p), null);
  area.leave(p, true);
});

async function redrawnIntro(t) {
  const f = fixture(t), p = f.player, sender = p.getPacketSender();
  await h.clickObject(f, 11833, ENTRY);
  const area = p.getPrivateArea();
  t.after(() => area.leave(p, true));
  const chat = (162 << 16) | 568, original = sender.getSubInterfaceAt(chat);
  sender.forgetClosedSubInterfaces();
  p.getDialogueManager().refreshCurrent();
  assert.equal(sender.getChatboxGroupId(), 231);
  assert.notEqual(sender.getSubInterfaceAt(chat), original);
  return f;
}

for (const wait of [false, true]) for (const widget of [false, true]) {
  test("stale redrawn intro reply, widget=" + widget + ", delay=" + wait, async t => {
    const f = await redrawnIntro(t), c = h.core, widgetId = (231 << 16) | 5;
    await f.connection.dispatch([widget
      ? { type: "widget_action", groupId: 231, childId: 5, widgetId, buttonNum: 1 }
      : { type: "dialogue_continue", widgetId, childIndex: -1 }]);
    f.player.getDialogueManager().startDialogues(new c.DialogueChainBuilder().add(
      new c.NpcDialogue(0, 2180, "Another conversation."), new c.EndDialogue(1)));
    if (wait) c.TaskManager.process();
    h.tick(f);
    assert.equal(h.shown(f)?.text, "Another conversation.");
  });
}

test("fresh Continue closes the redrawn intro", async t => {
  const f = await redrawnIntro(t);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
});

for (const glory of [true, false]) test("teleport ends the attempt and clears the save, glory=" + glory, async t => {
  const ids = h.core.ItemIdentifiers;
  const itemId = glory ? ids.AMULET_OF_GLORY_1_ : ids.VARROCK_TELEPORT;
  const f = fixture(t, OUTSIDE, [itemId]), p = f.player;
  await h.clickObject(f, 11833, ENTRY);
  const area = p.getPrivateArea();
  assert.ok(area);
  await h.continueLine(f);
  for (let i = 0; i < 7; i++) {
    h.tick(f);
    PM.emitPlayerProcess({ player: p });
  }
  assert.ok(f.messages.some(m => m.text.includes("Wave: 1")));
  await h.dispatch(f, { type: "inventory_action", itemId, slot: 0, widgetId: 149 << 16, option: glory ? "Rub" : "Break" });
  if (glory) {
    const label = h.MultiChatboxPrompt.getPending(p)?.options.find(option => option.startsWith("Karamja"));
    assert.ok(label);
    await h.choose(f, label);
  }
  h.ticks(f, 10);
  assert.equal(area.isDestroyed(), true);
  assert.equal(p.getAttribute(WAVE), null);
  assert.equal(p.getInventory().getAmount(itemId), 0);
  if (glory) {
    assert.equal(p.getInventory().getAmount(ids.AMULET_OF_GLORY), 1);
    assert.ok(p.getLocation().equals(new h.core.Location(2918, 3176, 0)));
  }
  assert.equal(p.getInventory().getAmount(TOKKUL), 0);
});

// A shot already on its way can kill Jad once the teleport has begun: the win is paid where the player lands.
for (const wait of [0, 1, 2]) test("Jad falling " + wait + " ticks into a teleport still pays the win once", async t => {
  const { ItemIdentifiers: ids, NpcIdentifiers, Location } = h.core;
  const f = fixture(t, CENTRE, [ids.VARROCK_TELEPORT]), p = f.player;
  p.setLocation(new Location(...CENTRE));
  p.setAttribute(WAVE, 63);
  login(p);
  await h.continueLine(f);
  const area = p.getPrivateArea();
  const jad = () => area.entities.find(e => e.isNpc?.() && e.getId() === NpcIdentifiers.TZTOK_JAD);
  for (let i = 0; i < 20 && !jad(); i++) h.tick(f);
  assert.ok(jad());
  await h.dispatch(f, { type: "inventory_action", itemId: ids.VARROCK_TELEPORT, slot: 0, widgetId: 149 << 16, option: "Break" });
  h.ticks(f, wait);
  assert.equal(p.getPrivateArea(), area);
  assert.equal(p.isTeleportingReturn(), true);
  jad().setHitpoints(0);
  h.ticks(f, 12);
  assert.equal(area.isDestroyed(), true);
  assert.ok(p.getLocation().getY() < 4000, "landed in Varrock");
  assert.equal(p.getInventory().getAmount(CAPE), 1);
  assert.equal(p.getInventory().getAmount(TOKKUL), 8032);
  assert.equal(p.getAttribute(WAVE), null);
  assert.equal(p.getAttribute(WIN), false);
});

// The killing hit lands before the cave's own turn marks the win, and a click or a lost connection can come in between.
for (const way of ["second logout click", "lost connection"]) test("a " + way + " on the killing tick keeps the win", async t => {
  const f = fixture(t, CENTRE), p = f.player;
  p.setLocation(new h.core.Location(...CENTRE));
  p.setAttribute(WAVE, 63);
  login(p);
  await h.continueLine(f);
  const jad = () => p.getPrivateArea()?.entities.find(e => e.isNpc?.() && e.getId() === h.core.NpcIdentifiers.TZTOK_JAD);
  for (let i = 0; i < 20 && !jad(); i++) h.tick(f);
  if (way === "second logout click") assert.ok(PM.emitCanLogout(p), "the first click waits for the wave");
  jad().setHitpoints(0);
  if (way === "second logout click") {
    assert.ok(PM.emitCanLogout(p), "the second waits for the pay-out");
  } else {
    PM.callArea(p.getArea(), "leave", p, true);
    assert.equal(p.getAttribute(WIN), "falling");
    login(p);
  }
  for (let i = 0; i < 30 && !p.getInventory().getAmount(CAPE); i++) {
    h.tick(f);
    for (const npc of h.core.World.getRemoveNPCQueue().splice(0)) h.core.World.getNpcs().remove(npc);
    for (const npc of h.core.World.getAddNPCQueue().splice(0)) h.core.World.getNpcs().add(npc);
  }
  assert.equal(p.getInventory().getAmount(CAPE), 1);
  assert.equal(p.getInventory().getAmount(TOKKUL), 8032);
  assert.equal(p.getAttribute(WIN), false);
});

test("the exit still answers a player an item is holding", async t => {
  const f = fixture(t), p = f.player;
  await h.clickObject(f, 11833, ENTRY);
  await h.continueLine(f);
  const objectId = h.core.ObjectIdentifiers.CAVE_ENTRANCE_45, location = p.getLocation();
  p.getMovementQueue().setBlockMovement(true);
  PM.emitObjectInteraction({
    player: p, objectId, object: { getId: () => objectId, getLocation: () => location }, clickType: 1, option: "Enter",
    handled: false, location, definition: { getName: () => "", getInteractions: () => [] },
  });
  assert.equal(p.getPrivateArea(), null);
  assert.equal(p.getAttribute(WAVE), null);
  p.getMovementQueue().setBlockMovement(false);
});

for (const full of [true, false]) test("saved win pays once with a nearly capped stack, full=" + full, t => {
  const f = fixture(t, CENTRE), p = f.player, bag = p.getInventory();
  const { World, ItemOnGroundManager } = h.core;
  const previous = new Set(World.getItems());
  const piles = () => [...World.getItems()].filter(item => !previous.has(item));
  try {
    bag.adds(TOKKUL, MAX - 2);
    if (full) bag.adds(4151, 27);
    p.setLocation(new h.core.Location(...CENTRE));
    p.setAttribute(WIN, "dead");
    p.setAttribute(WAVE, 63);
    login(p);
    PM.emitCustomEvent("player:bootstrap-complete", { player: p });
    assert.equal(p.getAttribute(WIN), false);
    assert.equal(bag.getAmount(TOKKUL), MAX);
    assert.equal(bag.getAmount(CAPE), full ? 0 : 1);
    assert.deepEqual(piles().map(i => [i.getItem().getId(), i.getItem().getAmount()]).sort(),
      (full ? [[TOKKUL, 8030], [CAPE, 1]] : [[TOKKUL, 8030]]).sort());
    for (const item of piles()) {
      assert.equal(item.getgoesGlobal(), false);
      assert.equal(item.getOwner(), p.getUsername());
      assert.equal(item.getPrivateArea(), null);
      assert.ok(item.getPosition().equals(p.getLocation()));
    }
    const index = f.frames.findIndex(packet => packet.equals(encodePlayJingle(76, 4974)));
    assert.ok(index > 0 && f.frames[index - 1].equals(encodePlaySong(147, SONG_NO_FADES)));
    assert.equal(f.frames.filter(packet => packet.equals(encodePlayJingle(76, 4974))).length, 1);
  } finally {
    for (let i = 0; i < 610 && piles().length; i++) ItemOnGroundManager.process();
    assert.equal(piles().length, 0);
  }
});
