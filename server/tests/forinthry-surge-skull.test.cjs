// Run after `yarn build`: node --test tests/forinthry-surge-skull.test.cjs
// Issue 8887: the Forinthry surge draws its own skull for as long as it lasts. The icon ids are the cache's headicons_pk
// frames, matched to the Wiki's images (Skull (status)); rsprox 3395 shows 3 over a surged player, back to 0 on the tick
// the surge ends. Real engine: every plugin loaded, a real Player, the boss's real death hooks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, beforeEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");

const MINUTE = 60_000;
const MALEDICTUS = 11246;
const NO_SKULL = -1, WHITE = 0, RED = 1, SURGE = 3;
const GRANTED = "<col=006000>You feel the power of Forinthry Surge granting you additional strength against the revenants.</col>";
const LOST = "<col=7f007f>You have lost your Forinthry Surge.</col>";
let core, I, L, Avarice;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  L = require("../plugins/items/LootKeys.plugin");
  Avarice = require("../plugins/npcs/revenants/Avarice.Revenants");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
beforeEach((t) => t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 }));

let next = 8995;
function wearer(t, { amulet = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("surge" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3200, 10100, 0));
  t.after(() => p.setRegistered(false));
  p.channel = channel;
  p.messages = [];
  t.mock.method(p, "sendMessage", (text) => { p.messages.push(text); });
  t.mock.method(p.getPacketSender(), "sendTypedMessage", function (type, text) { p.messages.push([type, text]); return this; });
  if (amulet) wear(p, I.AMULET_OF_AVARICE);
  tick(p);
  p.messages.length = 0;
  return p;
}

function wear(p, id) {
  p.getEquipment().setItem(core.Equipment.AMULET_SLOT, id === null ? new core.Item(-1, 0) : new core.Item(id, 1));
  p.getEquipment().refreshItems();
}

const tick = (p) => PM.emitPlayerProcess({ player: p });
const surgeLines = (p) => p.messages.filter((line) => /Forinthry Surge/.test(Array.isArray(line) ? line[1] : line));
const redrawn = (p) => p.getUpdateFlag().flagged(core.Flag.APPEARANCE);
/** What the next tick's appearance shows, after clearing this tick's flags as the engine does. */
function redraw(p) {
  p.getUpdateFlag().reset();
  tick(p);
  return p.getHeadSkullIcon();
}

/** Kills the maledictus with this player as its only damager, through the hooks a real death runs. */
function killMaledictus(p) {
  const npc = new core.NPC(MALEDICTUS, new core.Location(3200, 10105, 0));
  npc.getCombat().addDamage(p, 900);
  PM.emitNpcBeforeDeath({ npc, killer: p, preventDeath: false });
  PM.emitNpcDeath({ npc, npcId: npc.getId(), killer: p });
}

function holdKeys(p, count) {
  for (let slot = 0; slot < 5; slot++) {
    p.getInventory().setItem(slot, slot < count ? L.createKey([new core.Item(I.COINS, 1)], slot) : new core.Item(-1, 0));
  }
}

test("killing the maledictus with the amulet on changes the skull at once, and the surge's end changes it back", (t) => {
  const p = wearer(t);
  assert.equal(p.getHeadSkullIcon(), WHITE, "the amulet's ordinary skull");
  p.getUpdateFlag().reset();
  killMaledictus(p);
  assert.deepEqual(surgeLines(p), [GRANTED]);
  assert.equal(p.getHeadSkullIcon(), SURGE);
  assert.ok(redrawn(p), "the players around see it");
  assert.equal(redraw(p), SURGE);
  assert.ok(!redrawn(p), "and it isn't redrawn every tick");

  t.mock.timers.tick(30 * MINUTE - 1);
  assert.equal(redraw(p), SURGE, "to the last moment");
  p.messages.length = 0;
  t.mock.timers.tick(1);
  assert.equal(redraw(p), WHITE);
  assert.ok(redrawn(p));
  assert.deepEqual(surgeLines(p), [LOST]);
  tick(p);
  assert.deepEqual(surgeLines(p), [LOST], "said once");
});

test("without the amulet the kill grants no surge and no skull", (t) => {
  const p = wearer(t, { amulet: false });
  killMaledictus(p);
  tick(p);
  assert.equal(p.getHeadSkullIcon(), NO_SKULL);
  assert.ok(!Avarice.surgeActive(p));
});

test("the last 5, 2 and 1 minutes are announced once each, on the spam channel (rsprox 3395)", (t) => {
  const p = wearer(t);
  Avarice.grant(p);
  p.messages.length = 0;
  for (let ticks = 0; ticks < 3000; ticks++) {
    t.mock.timers.tick(600);
    tick(p);
  }
  const { SPAM } = core.ChatType;
  assert.equal(SPAM, 105);
  assert.deepEqual(surgeLines(p), [
    [SPAM, "<col=7f007f>You have 5 mins of Forinthry Surge left.</col>"],
    [SPAM, "<col=7f007f>You have 2 mins of Forinthry Surge left.</col>"],
    [SPAM, "<col=7f007f>You have 1 min of Forinthry Surge left.</col>"],
    LOST,
  ]);
});

/** Check on the equipment tab: op 2 of the amulet's slot, sent as the client sends it. */
async function wornCheck(p) {
  const c = new ClientConnection(p.channel);
  c.player = p;
  const childId = Array.from({ length: 64 }, (_, i) => i)
    .find((i) => EquipPacketListener.resolveEquipmentSlot(387, i) === core.Equipment.AMULET_SLOT);
  await c.dispatch([{ type: "widget_action", widgetId: (387 << 16) | childId, groupId: 387, childId, buttonNum: 2 }]);
  c.processTurnPackets();
  return p.messages.splice(0);
}

test("the worn amulet's Check tells the minutes left, rounded up (rsprox 3394 tick 236, issue 8087)", async (t) => {
  const p = wearer(t);
  assert.deepEqual(await wornCheck(p), ["Nothing interesting happens."], "no surge: no source has a line for it");
  Avarice.grant(p);
  p.messages.length = 0;
  assert.deepEqual(await wornCheck(p), ["You have less than 30 mins of Forinthry surge left."]);
  t.mock.timers.tick(30 * MINUTE - 1_509_500); // as recorded: 25 min 9.5 s left
  assert.deepEqual(await wornCheck(p), ["You have less than 26 mins of Forinthry surge left."]);
  t.mock.timers.tick(24 * MINUTE);
  assert.deepEqual(await wornCheck(p), ["You have less than 2 mins of Forinthry surge left."]);
  t.mock.timers.tick(MINUTE);
  assert.deepEqual(await wornCheck(p), ["You have less than 1 min of Forinthry surge left."]);
  assert.equal(p.getEquipment().getItems()[core.Equipment.AMULET_SLOT].getId(), I.AMULET_OF_AVARICE, "still worn");
  t.mock.timers.tick(MINUTE);
  assert.deepEqual(await wornCheck(p), ["Nothing interesting happens."], "run out");
});

test("a second surge starts the 30 minutes and the warnings again", (t) => {
  const p = wearer(t);
  Avarice.grant(p);
  tick(p);
  t.mock.timers.tick(26 * MINUTE);
  tick(p);
  Avarice.grant(p);
  p.messages.length = 0;
  t.mock.timers.tick(24 * MINUTE);
  assert.equal(redraw(p), SURGE);
  assert.deepEqual(surgeLines(p), []);
  t.mock.timers.tick(MINUTE);
  tick(p);
  assert.equal(surgeLines(p).length, 1, "5 mins again");
});

test("taking the amulet off ends the surge, even put back on the same tick (Wiki: it removes the buff)", (t) => {
  const p = wearer(t);
  Avarice.grant(p);
  tick(p);
  p.messages.length = 0;
  wear(p, null);
  assert.equal(p.getHeadSkullIcon(), WHITE, "still skulled, by an ordinary skull");
  assert.deepEqual(surgeLines(p), [LOST]);
  wear(p, I.AMULET_OF_AVARICE);
  assert.equal(redraw(p), WHITE);
  assert.ok(!Avarice.surgeActive(p));
  assert.deepEqual(surgeLines(p), [LOST]);
});

test("loot keys are drawn on the surge's skull, and on the ordinary one after it", (t) => {
  const p = wearer(t);
  Avarice.grant(p);
  for (const [keys, surged, ordinary] of [[1, 15, 8], [2, 16, 9], [3, 17, 10], [4, 18, 11], [5, 19, 12]]) {
    holdKeys(p, keys);
    if (!Avarice.surgeActive(p)) {
      tick(p);
      Avarice.grant(p);
      assert.equal(p.getHeadSkullIcon(), surged, `${keys} as the surge is granted`);
    }
    assert.equal(redraw(p), surged, `${keys} with the surge`);
    t.mock.timers.tick(30 * MINUTE);
    p.messages.length = 0;
    assert.equal(redraw(p), ordinary, `${keys} without, on the tick it is lost`);
    assert.deepEqual(surgeLines(p), [LOST]);
  }
  Avarice.grant(p);
  tick(p);
  holdKeys(p, 0);
  assert.equal(redraw(p), SURGE, "the last key gone");
});

test("a champion's or a risk skull stays as the surge ends or the keys change, and the keys are drawn once it goes", (t) => {
  const FightPits = require("../plugins/minigames/TzhaarFightPits.plugin")._test;
  const champion = wearer(t);
  holdKeys(champion, 2);
  Avarice.grant(champion);
  tick(champion);
  FightPits.endGame(champion);
  assert.equal(redraw(champion), RED, "the champion's skull is drawn like a red one");
  t.mock.timers.tick(30 * MINUTE);
  assert.equal(redraw(champion), RED, "the surge ran out");
  Avarice.grant(champion);
  wear(champion, null);
  assert.equal(redraw(champion), RED, "the amulet came off");
  holdKeys(champion, 3);
  assert.equal(redraw(champion), RED, "another key");
  assert.ok(FightPits.isChampion(champion));

  const p = wearer(t);
  holdKeys(p, 1);
  Avarice.grant(p);
  p.setSkullIconOverride(29, true); // Daimon's Crater's risk skull
  assert.equal(redraw(p), 29);
  p.setSkullIconOverride(null); // leaving it
  assert.equal(redraw(p), 15);
});

test("::skull on a surged player changes nothing and says nothing; ::redskull still turns it red", (t) => {
  const { skullAtLeast } = require("../plugins/commands/PlayerCommands.plugin")._test;
  const { SkullType } = core;
  const p = wearer(t);
  Avarice.grant(p);
  tick(p);
  p.messages.length = 0;
  p.getUpdateFlag().reset();
  const timer = p.getSkullTimer();
  skullAtLeast(p, SkullType.WHITE_SKULL, 300);
  assert.deepEqual([p.getHeadSkullIcon(), p.getSkullTimer(), p.messages.length, redrawn(p)], [SURGE, timer, 0, false]);
  skullAtLeast(p, SkullType.RED_SKULL, 60 * 30);
  assert.equal(redraw(p), RED);
});

test("the icons used are drawn in the cache's headicons_pk", () => {
  const { IndexType } = require("../dist/game/cache/codec/rs/cache/IndexType");
  const { decodeSprite } = require("../plugins/tools/worldadmin/ItemIcons.WorldAdmin")._test;
  const sprites = core.CacheIndexDat2.fromStore(IndexType.DAT2.sprites, core.CachePipeline.getStore());
  const { data } = sprites.getFile(sprites.getArchiveId("headicons_pk"), 0);
  // The sizes of the Wiki's images: 25x25 for the surge skull and for five keys, 25x22 for one key.
  for (const [frame, height] of [[3, 25], [15, 22], [16, 25], [17, 25], [18, 25], [19, 25]]) {
    const { frameWidth, frameHeight, pixels } = decodeSprite(data, frame);
    assert.deepEqual([frameWidth, frameHeight], [25, height], `frame ${frame}`);
    assert.ok(pixels.some(Boolean), `frame ${frame} isn't blank`);
  }
});

test("a login with the surge still running shows its skull; one after it ran out doesn't", (t) => {
  const { SkullType } = core;
  const p = wearer(t);
  Avarice.grant(p);
  p.setSkullType(SkullType.WHITE_SKULL); // a save only tells red from white
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  assert.equal(p.getHeadSkullIcon(), SURGE);
  t.mock.timers.tick(31 * MINUTE);
  p.setSkullType(SkullType.WHITE_SKULL);
  p.messages.length = 0;
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  assert.equal(p.getHeadSkullIcon(), WHITE);
  tick(p);
  assert.deepEqual(surgeLines(p), [], "one long gone, as old saves hold, isn't announced");
  assert.equal(p.getAttribute(Avarice.SURGE_ATTRIBUTE), undefined);
});

test("other skulls: red stays red, and one drawn over the surge's gives it back", (t) => {
  const { SkullType } = core;
  const red = wearer(t);
  red.setSkullType(SkullType.RED_SKULL);
  Avarice.grant(red);
  assert.equal(redraw(red), RED, "red marks that Protect Item is off");
  t.mock.timers.tick(30 * MINUTE);
  assert.equal(redraw(red), RED);

  const p = wearer(t);
  Avarice.grant(p);
  p.setSkullIconOverride(23, true); // Daimon's Crater's risk skull
  assert.equal(redraw(p), 23);
  p.setSkullIconOverride(null);
  assert.equal(redraw(p), SURGE);
  core.CombatFactory.skull(p, SkullType.WHITE_SKULL, 600); // the Abyss
  assert.equal(redraw(p), SURGE);

  p.setAttribute(Avarice.SURGE_ATTRIBUTE, undefined); // the surge gone while a saved skull type came back (Ferox free-for-all)
  assert.equal(redraw(p), WHITE);
});
