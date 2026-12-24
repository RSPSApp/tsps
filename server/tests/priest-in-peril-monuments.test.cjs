// Run after `yarn build`: node --test tests/priest-in-peril-monuments.test.cjs
//
// The seven monuments of Paterdomus' mausoleum in Priest in Peril, against public rsprox.com recordings on normal
// worlds (docs/quests/priest-in-peril/README.md). Real packets in real world ticks, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetSetItem, encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const WEST = [3493, 3417, 9890], NORTH = [3494, 3423, 9895], EAST = [3495, 3428, 9890], SOUTH = [3496, 3423, 9884];
const NORTH_EAST = [3497, 3427, 9894], SOUTH_EAST = [3498, 3427, 9885], NORTH_WEST = [3499, 3418, 9894];
const PLACES = [WEST, NORTH, EAST, SOUTH, NORTH_EAST, SOUTH_EAST, NORTH_WEST];
const KEY_PLACE = "priest-in-peril:key-monument";
const BY_THE_WELL = [3425, 9892, 0];
const LUMBRIDGE = [3222, 3218, 0];
const STAGE_MET_DREZEL = 40, STAGE_SEALED = 46;
const WINDOW = 272, DOUBLE_BOX = 11, ZOOM = 250;
const GOLDEN_KEY = 2944, IRON_KEY = 2945;
const GOLD = { pot: 2948, hammer: 2949, feather: 2950, needle: 2951, tinderbox: 2946, candle: 2947 };
const SWAP = 538, PICK_UP = 2582; // human_opencupboard, pick2
const SWAPPED = "You swap the golden key for the iron key.";
const NOTHING = "Nothing interesting happens.";
const WORDS = {
  [IRON_KEY]: "Saradomin is the<br>key that unlocks<br>the mysteries<br>of life.",
  [GOLD.tinderbox]: "Saradomin is the<br>spark that lights<br>the fire in<br>our hearts.",
  [GOLD.candle]: "Saradomin is the<br>light that shines<br>throughout<br>our lives.",
  [GOLD.pot]: "Saradomin is the<br>vessel that<br>keeps us safe<br>from harm.",
  [GOLD.hammer]: "Saradomin is the<br>hammer that<br>crushes evil<br>everywhere.",
  [GOLD.feather]: "Saradomin is the<br>delicate touch<br>that brushes us<br>with love.",
  [GOLD.needle]: "Saradomin is the<br>needle that binds<br>our lives<br>together.",
};
let core;

before(async () => {
  h.key = "priest_in_peril";
  await h.setup([[3427, 9894], [3222, 3218]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()].join();
/** The real world tick: the shared harness looks for an arrival before it steps the player, which Player.process does not. */
h.tick = (f) => {
  f.tick++;
  const from = at(f);
  core.World.process();
  if (at(f) !== from) f.stepped = f.tick;
};

/** `key`: the monument with the player's iron key; left out, nothing is drawn yet. */
function actor(t, { stage = STAGE_MET_DREZEL, tile = BY_THE_WELL, items = [], key } = {}) {
  const f = h.actor(t, { stage, at: tile, items, done: [] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  f.packets = [];
  session.sendClientPacket = (packet, ...rest) => {
    f.packets.push({ tick: f.tick, hex: Buffer.from(packet).toString("hex") });
    return send(packet, ...rest);
  };
  if (key) f.player.setAttribute(KEY_PLACE, PLACES.indexOf(key));
  h.ticks(f, 8); // a fresh login is busy for its first ticks
  return f;
}
const study = (f, [id, x, y]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const use = (f, itemId, [objectId, x, y]) => f.connection.dispatch([{
  type: "item_on_object", id: objectId, objectId, x, y, itemId, widgetId: 149 << 16,
  slot: f.player.getInventory().getSlotForItemId(itemId),
}]);
const held = (f) => [GOLDEN_KEY, IRON_KEY].map((id) => f.player.getInventory().getAmount(id));
const said = (f, text) => f.messages.filter((message) => message.text === text).map(({ tick }) => tick);
/** The tick each of these packets went to the client, once each. */
function sentOn(f, packet) {
  const hex = Buffer.from(packet).toString("hex");
  return f.packets.filter((sent) => sent.hex.includes(hex)).map(({ tick }) => tick);
}
const inscriptionOn = (f, itemId) => {
  const words = sentOn(f, encodeWidgetSetText((WINDOW << 16) | 7, WORDS[itemId]));
  assert.deepEqual(sentOn(f, encodeWidgetSetItem((WINDOW << 16) | 8, itemId, ZOOM)), words, "the emblem comes with the words");
  return words;
};

// The first is b63de824bdba4e69aa92d65753388aa8 ticks 1137 to 1171, all seven; the second ff298b272aa3422bacb43862f3a02bec
// ticks 18376, 18388, 18396 and 18407, the third e17eda3ce5a24aaea111ee7aba5d8353 ticks 8448 to 8501, the fourth
// fa1a85db5eac42f38cefcc2750ca4b91 ticks 20674 to 20791 and 6128eda81d784b418a1c97bb20e92d65 ticks 1286 to 1381. The last is
// the arrangement the Wiki's golden item pages give.
const RECORDED = [
  { key: NORTH_WEST, holds: [[SOUTH, GOLD.hammer], [SOUTH_EAST, GOLD.needle], [EAST, GOLD.pot], [NORTH_EAST, GOLD.feather], [NORTH, GOLD.candle],
    [NORTH_WEST, IRON_KEY], [WEST, GOLD.tinderbox]] },
  { key: EAST, holds: [[NORTH_EAST, GOLD.candle], [WEST, GOLD.feather], [NORTH_WEST, GOLD.hammer], [EAST, IRON_KEY]] },
  { key: WEST, holds: [[SOUTH_EAST, GOLD.feather], [SOUTH, GOLD.pot], [NORTH_EAST, GOLD.hammer], [NORTH, GOLD.tinderbox], [NORTH_WEST, GOLD.needle],
    [WEST, IRON_KEY]] },
  { key: SOUTH, holds: [[NORTH_EAST, GOLD.tinderbox], [NORTH_WEST, GOLD.pot], [WEST, GOLD.hammer], [SOUTH_EAST, GOLD.candle], [EAST, GOLD.needle],
    [NORTH, GOLD.feather], [SOUTH, IRON_KEY]] },
  { key: NORTH_EAST, holds: [[WEST, GOLD.pot], [NORTH, GOLD.hammer], [EAST, GOLD.feather], [SOUTH, GOLD.needle], [SOUTH_EAST, GOLD.tinderbox],
    [NORTH_WEST, GOLD.candle], [NORTH_EAST, IRON_KEY]] },
];
test("Study shows what each monument holds, two ticks after the last step, for every recorded arrangement", async (t) => {
  for (const { key, holds } of RECORDED) {
    const f = actor(t, { key });
    for (const [monument, itemId] of holds) {
      f.stepped = undefined;
      await study(f, monument);
      for (let i = 0; i < 15 && !inscriptionOn(f, itemId).length; i++) h.tick(f);
      assert.deepEqual(inscriptionOn(f, itemId), [f.stepped + 2], `monument ${monument[0]}`);
      assert.equal(f.player.getInterfaceId(), WINDOW);
    }
  }
});

// e17eda3c ticks 8454 and 8494.
test("a player already beside the monument reads it at once", async (t) => {
  const f = actor(t, { tile: [3426, 9894, 0], key: NORTH_EAST });
  await study(f, NORTH_EAST);
  h.tick(f);
  assert.deepEqual(inscriptionOn(f, IRON_KEY), [f.tick]);
});

test("the key is on a monument of the player's own, and stays there", async (t) => {
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const f = actor(t, { tile: [3426, 9894, 0] });
    assert.ok(!(f.player.getAttribute(KEY_PLACE) >= 0), "nothing is drawn before a monument is used");
    await study(f, NORTH_EAST);
    h.tick(f);
    const place = f.player.getAttribute(KEY_PLACE);
    assert.ok(place >= 0 && place < 7);
    await study(f, NORTH_EAST);
    h.tick(f);
    assert.equal(f.player.getAttribute(KEY_PLACE), place);
    assert.equal(PlayerSave.fromPlayer(f.player).attributes[KEY_PLACE], place, "it is saved");
    seen.add(place);
  }
  assert.ok(seen.size >= 4, `40 players had it in ${seen.size} places`);
});

test("nothing is drawn for a player who has not started the quest", async (t) => {
  const f = actor(t, { stage: 0, tile: [3426, 9894, 0] });
  await study(f, NORTH_EAST);
  h.tick(f);
  assert.equal(said(f, "A monument dedicated to the fallen.").length, 1);
  assert.ok(!(f.player.getAttribute(KEY_PLACE) >= 0));
});

/** Everything the swap sends, in ticks from the last step (or from `from`). */
function swap(f, from = f.stepped) {
  return {
    said: said(f, SWAPPED).map((tick) => tick - from),
    animation: f.animations.filter(({ id }) => id === SWAP).map(({ tick }) => tick - from),
    sound: f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === PICK_UP).map(({ tick }) => tick - from),
    box: [[1, GOLDEN_KEY], [3, IRON_KEY]].map(([child, itemId]) =>
      sentOn(f, encodeWidgetSetItem((DOUBLE_BOX << 16) | child, itemId, 400)).map((tick) => tick - from)),
  };
}
const SWAP_AFTER = (ticks) => ({ said: [ticks], animation: [ticks], sound: [ticks], box: [[ticks], [ticks]] });

// cd06b7e1b28f4a0b89f455018a1cbbd6 ticks 1104 to 1107 (walked up), ff298b272aa3422bacb43862f3a02bec tick 18415 (standing there).
test("the golden key is swapped for the iron key where the player's own is", async (t) => {
  const f = actor(t, { items: [GOLDEN_KEY], key: EAST });
  await use(f, GOLDEN_KEY, EAST);
  h.ticks(f, 8);
  assert.deepEqual(swap(f), SWAP_AFTER(2));
  assert.deepEqual(held(f), [0, 1]);

  const g = actor(t, { tile: [3428, 9891, 0], items: [GOLDEN_KEY], key: EAST });
  await use(g, GOLDEN_KEY, EAST);
  const clicked = g.tick;
  h.ticks(g, 3);
  assert.deepEqual(swap(g, clicked), SWAP_AFTER(1), "on the tick the click is handled");
});

// cd06b7e1b28f4a0b89f455018a1cbbd6 ticks 1076, 1084, 1092 and 1100; b63de824bdba4e69aa92d65753388aa8 tick 1176.
test("the other six take no key", async (t) => {
  const f = actor(t, { items: [GOLDEN_KEY], key: EAST });
  for (const [i, monument] of [WEST, NORTH_WEST, NORTH, NORTH_EAST, SOUTH_EAST, SOUTH].entries()) {
    await use(f, GOLDEN_KEY, monument);
    for (let ticks = 0; ticks < 12 && said(f, NOTHING).length <= i; ticks++) h.tick(f);
    assert.equal(said(f, NOTHING).at(-1), f.stepped + 2, `monument ${monument[0]}`);
    assert.equal(said(f, NOTHING).length, i + 1);
  }
  assert.deepEqual(held(f), [1, 0]);
});

test("two uses in one tick swap one key", async (t) => {
  for (const tile of [BY_THE_WELL, [3428, 9891, 0]]) {
    const f = actor(t, { tile, items: [GOLDEN_KEY], key: EAST });
    await use(f, GOLDEN_KEY, EAST);
    await use(f, GOLDEN_KEY, EAST);
    h.ticks(f, 8);
    assert.deepEqual(held(f), [0, 1]);
    assert.equal(said(f, SWAPPED).length, 1);
  }
});

/** Steps until the player has just reached the monument: the swap is due next tick. */
async function onArrival(t) {
  const f = actor(t, { items: [GOLDEN_KEY], key: EAST });
  await use(f, GOLDEN_KEY, EAST);
  for (let i = 0; i < 10 && f.stepped !== f.tick - 1; i++) h.tick(f);
  assert.equal(said(f, SWAPPED).length, 0, "not swapped yet");
  return f;
}
const LEAVE = {
  "moved away": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
  "killed": (f) => f.player.appendDeath(),
  "logged out": (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.setRegistered(false); },
  "without the key": (f) => f.player.getInventory().deleteNumber(GOLDEN_KEY, 1),
  "done with the coffin": (f) => h.quest().setStage(f.player, STAGE_SEALED),
};
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`a player ${how} before the swap gets no iron key`, async (t) => {
    const f = await onArrival(t);
    leave(f);
    h.ticks(f, 4);
    assert.equal(f.player.getInventory().getAmount(IRON_KEY), 0);
    assert.equal(said(f, SWAPPED).length, 0);
    f.player.setRegistered(true);
  });
}

// The click comes on the tick the swap is due. Ours: no public recording shows one there.
for (const [item, option] of [["VARROCK_TELEPORT", "Break"], ["ECTOPHIAL", "Empty"]]) {
  test(`${item} used on the tick the swap is due: ignored and not used up, and the key is swapped once`, async (t) => {
    const f = await onArrival(t);
    const itemId = core.ItemIdentifiers[item];
    f.player.getInventory().add(new core.Item(itemId, 1), false);
    const slot = f.player.getInventory().getSlotForItemId(itemId);
    await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot, itemId, option }]);
    h.ticks(f, 12);
    assert.deepEqual(held(f), [0, 1]);
    assert.equal(said(f, SWAPPED).length, 1);
    assert.equal(at(f), "3428,9891,0");
    assert.equal(f.player.getInventory().getAmount(itemId), 1);
  });
}

test("a step or another click before the player arrives calls the swap off", async (t) => {
  const f = actor(t, { items: [GOLDEN_KEY], key: EAST });
  await use(f, GOLDEN_KEY, EAST);
  h.tick(f);
  await f.connection.dispatch([{ type: "move", worldX: 3421, worldY: 9892, modifierFlags: 0 }]);
  h.ticks(f, 8);
  assert.deepEqual(held(f), [1, 0]);
});
