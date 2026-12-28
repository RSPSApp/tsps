// Run after `yarn build`: node --test tests/priest-in-peril-boxes.test.cjs
//
// The message boxes of Priest in Peril and the sounds that come with them, against public rsprox.com recordings on normal
// worlds (docs/quests/priest-in-peril/README.md). Real packets in real world ticks, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeVarbit, encodeWidgetSetItem, encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const DOOR = [3490, 3408, 3488], GATE = [3444, 3405, 9895], CELL = [3463, 3415, 3489], WELL = [3485, 3423, 9890], COFFIN = [3480, 3413, 3486];
const OUTSIDE = [3407, 3488, 0], LADDER_ROOM = [3405, 9898, 0], BY_CELL = [3415, 3488, 2], BY_WELL = [3424, 9890, 0], BY_COFFIN = [3413, 3488, 2];
const FROM_CELL = [3415, 3490, 2];
const DREZEL_IN_CELL = [3417, 3489, 2], DREZEL_BELOW = [3440, 9895, 0];
const DREZEL = 9804, DREZEL_2 = 9805;
const GOLDEN_KEY = 2944, IRON_KEY = 2945, MURKY = 2953, BLESSED = 2954, BUCKET = 1925, RUNE_ESSENCE = 1436, PURE_ESSENCE = 7936;
const MESSAGE_BOX = 229, ITEM_BOX = 193, ZOOM = 400;
const KNOCK = 1735, LOCKED = 2402, UNLOCK = 2419, FILL = 2615, PRAYER = 166, POUR = 1733;
// priestperilevilmonk_hunt, priestperil_tried_fake_key and priestperil_salve_dialogue, all in varp 5662.
const MONK_HUNT = 15614, TRIED_GOLDEN_KEY = 15616, SALVE_DIALOGUE = 15618;
// priestperil_returned_to_fake_drezel, priestperil_ending_dialogue and priestperil_all_essence_delivered, in the same varp.
const RETURNED_TO_VOICES = 15613, ENDING_DIALOGUE = 15617, ALL_ESSENCE = 16799;
const POURING = "You pour the blessed water over the coffin...";
const ESSENCE_HANDED_IN = "priest-in-peril:essence-handed-in", AWAITING_BLESSING = "priest-in-peril:awaiting-blessing";
const LUMBRIDGE = [3222, 3218, 0];
let core;

before(async () => {
  h.key = "priest_in_peril";
  await h.setup([[3408, 3488], [3405, 9900], [3427, 9894], [3440, 9894], [3222, 3218]], { definitions: true });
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

function actor(t, stage, tile, items = [], attributes = {}) {
  const f = h.actor(t, { stage, at: tile, items, attributes, done: [] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  f.packets = [];
  session.sendClientPacket = (packet, ...rest) => {
    f.packets.push({ tick: f.tick, hex: Buffer.from(packet).toString("hex") });
    return send(packet, ...rest);
  };
  h.ticks(f, 8); // a fresh login is busy for its first ticks
  f.packets.length = 0;
  return f;
}
const open = (f, [id, x, y]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const use = (f, itemId, [objectId, x, y], slot = f.player.getInventory().getSlotForItemId(itemId)) => f.connection.dispatch([{
  type: "item_on_object", id: objectId, objectId, x, y, itemId, widgetId: 149 << 16,
  slot,
}]);
const sentOn = (f, packet) => {
  const hex = Buffer.from(packet).toString("hex");
  return f.packets.filter((sent) => sent.hex.includes(hex)).map(({ tick }) => tick);
};
const soundsOn = (f, tick) => f.calls.filter((call) => call.name === "sendSoundEffect" && call.tick === tick).map(({ args }) => args[0]);

/** Goes on until `text` is boxed: the item's box, or the plain one. Returns its tick. */
async function boxed(f, text, itemId, limit = 40) {
  const uid = itemId === undefined ? (MESSAGE_BOX << 16) | 3 : (ITEM_BOX << 16) | 2;
  const words = encodeWidgetSetText(uid, text);
  for (let i = 0; i < limit && !sentOn(f, words).length; i++) {
    if (h.shown(f) && h.shown(f).who !== "menu") await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(sentOn(f, words).length, 1, `"${text}" is boxed once`);
  const [tick] = sentOn(f, words);
  if (itemId !== undefined) assert.deepEqual(sentOn(f, encodeWidgetSetItem((ITEM_BOX << 16) | 1, itemId, ZOOM)), [tick], "with its item");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), itemId === undefined ? MESSAGE_BOX : ITEM_BOX);
  return tick;
}

/** [what, stage, tile, items, the click, the box, its item, its sound, the next line] */
const CLICKS = [
  // b63de824bdba4e69aa92d65753388aa8 tick 473, cd06b7e1b28f4a0b89f455018a1cbbd6 tick 476
  ["the first knock", 10, OUTSIDE, [], (f) => open(f, DOOR), "You knock at the door...", undefined, KNOCK, "Who are you and what do you want?"],
  // Inferred from the recorded knocks: the one after agreeing, while the dog is alive.
  ["a knock too early", 10, OUTSIDE, [], (f) => open(f, DOOR), "You knock at the door...", undefined, KNOCK,
    "Hello? Is that you again, adventurer? Have you dealt with that dog yet?", { "priest-in-peril:door-answered": true }],
  // b63de824 tick 591
  ["the knock after the dog", 20, OUTSIDE, [], (f) => open(f, DOOR), "You knock at the door...", undefined, KNOCK,
    "Is that you, adventurer? Have you dealt with that dog?"],
  // Inferred: before the quest.
  ["a knock before the quest", 0, OUTSIDE, [], (f) => open(f, DOOR), "You knock at the door...", undefined, KNOCK, "Doesn't seem like anyone's home."],
  // b63de824 tick 566
  ["the mausoleum's locked gate", 20, LADDER_ROOM, [], (f) => open(f, GATE), "The gate is securely locked.", undefined, LOCKED],
  // b63de824 tick 1047
  ["the golden key on the cell", 40, BY_CELL, [GOLDEN_KEY], (f) => use(f, GOLDEN_KEY, CELL),
    "You try to use the key to unlock the gate. The key is a similar size to the lock, but does not fit.", GOLDEN_KEY, LOCKED,
    "Hmm... Why was that monk carrying this key if it's not for this cell?"],
  // b63de824 tick 1265 by Open, cd06b7e1 tick 1211 and fe1eb0e6708f4afc83d109e92ec258de tick 1241 by the key
  ["the cell unlocked by Open", 40, BY_CELL, [IRON_KEY], (f) => open(f, CELL), "You use the key to unlock the cell gate.", IRON_KEY, UNLOCK, "The key fit the lock!"],
  ["the cell unlocked by the key", 40, BY_CELL, [IRON_KEY], (f) => use(f, IRON_KEY, CELL), "You use the key to unlock the cell gate.", IRON_KEY, UNLOCK,
    "The key fit the lock!"],
  // b63de824 ticks 1187 and 1190
  ["the well looked into", 40, BY_WELL, [], (f) => open(f, WELL), "You look down the well and see the water of the River Salve moving slowly along."],
  // b63de824 tick 1188, ff298b272aa3422bacb43862f3a02bec tick 18423, cd06b7e1 tick 1117, fe1eb0e6 tick 1144
  ["the bucket filled", 40, BY_WELL, [BUCKET], (f) => use(f, BUCKET, WELL), "You fill the bucket from the well.", MURKY, FILL],
  // b63de824 tick 1286, ff298b27 tick 18759, cd06b7e1 tick 1249, fe1eb0e6 tick 1281
  ["the coffin", 43, BY_COFFIN, [BLESSED], (f) => use(f, BLESSED, COFFIN), POURING, BLESSED, POUR],
];
for (const [what, stage, tile, items, click, text, itemId, sound, next, attributes] of CLICKS) {
  test(`${what}: "${text.slice(0, 40)}" in its box${sound ? ` with sound ${sound}` : ""}`, async (t) => {
    const f = actor(t, stage, tile, items, attributes);
    if (attributes) for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
    await click(f);
    const tick = await boxed(f, text, itemId);
    assert.equal(soundsOn(f, tick).filter((id) => [KNOCK, LOCKED, UNLOCK, FILL, POUR].includes(id)).join(), sound === undefined ? "" : String(sound));
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, next, "and the conversation goes on, or ends");
  });
}

// b63de824 tick 487, ff298b27 tick 17678, cd06b7e1 tick 495, fe1eb0e6 tick 491.
test("the muttering behind the door is boxed inside the conversation", async (t) => {
  const f = actor(t, 10, OUTSIDE);
  await open(f, DOOR);
  for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) await (h.shown(f) ? h.continueLine(f) : h.tick(f));
  await h.choose(f, "King Roald sent me to check on Drezel.");
  await boxed(f, "You hear someone moving around followed by what sounds like panicked muttering.");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Okay, he's just coming! Wait a second!");
});

// b63de824 tick 1278, ff298b27 tick 18740, cd06b7e1 tick 1230, fe1eb0e6 tick 1262.
test("Drezel's prayer over the water shows the blessed water, already changed", async (t) => {
  const f = actor(t, 40, FROM_CELL, [IRON_KEY, MURKY]);
  await open(f, CELL);
  const tick = await boxed(f, "Drezel inspects the water. He then says some sort of prayer.", BLESSED);
  assert.ok(soundsOn(f, tick).includes(PRAYER));
  assert.equal(f.player.getInventory().getAmount(BLESSED), 1);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^It's as I feared\./);
});

// b63de824 tick 1422, ff298b27 tick 19546, cd06b7e1 tick 1799, fe1eb0e6 tick 1794: pure essence. Rune essence is inferred.
test("Drezel's essence is boxed with the essence he is given", async (t) => {
  for (const essence of [PURE_ESSENCE, RUNE_ESSENCE]) {
    const f = actor(t, 55, [3439, 9895, 0], [essence, essence]);
    await h.talk(f, h.spawn(f, DREZEL_2, DREZEL_BELOW));
    await boxed(f, "You give Drezel some essence.", essence);
    assert.equal(f.player.getInventory().getAmount(essence), 0);
    await h.continueLine(f);
    assert.equal(h.shown(f).text, "Thank you. I need 48 more.");
  }
});

// b63de824 tick 2019, cd06b7e1 tick 2261, ff298b27 tick 22438, fe1eb0e6 tick 2205.
test("Drezel's blessing is boxed", async (t) => {
  const f = actor(t, 60, [3439, 9895, 0], [], { [ESSENCE_HANDED_IN]: 50 });
  f.player.setAttribute(AWAITING_BLESSING, true);
  await h.talk(f, h.spawn(f, DREZEL_2, DREZEL_BELOW));
  const tick = await boxed(f, "Drezel blesses you, allowing you to pass through the barrier into Morytania.");
  assert.ok(soundsOn(f, tick).includes(PRAYER));
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Good luck out there. Stay safe.");
});

const questVarbits = (f) => [MONK_HUNT, TRIED_GOLDEN_KEY, SALVE_DIALOGUE].map((id) => f.player.getPacketSender().getVarbit(id));
/** The ticks the client was told that `id` is `value`. */
const toldOn = (f, id, value) => sentOn(f, encodeVarbit(id, value));

// b63de824 tick 1047.
test("the golden key on the cell gate sets its varbit on the box's tick, and it is saved", async (t) => {
  const f = actor(t, 40, BY_CELL, [GOLDEN_KEY]);
  assert.deepEqual(questVarbits(f), [2, 0, 0]);
  await use(f, GOLDEN_KEY, CELL);
  const tick = await boxed(f, "You try to use the key to unlock the gate. The key is a similar size to the lock, but does not fit.", GOLDEN_KEY);
  assert.deepEqual(toldOn(f, TRIED_GOLDEN_KEY, 1), [tick]);
  assert.deepEqual(questVarbits(f), [2, 1, 0]);
  assert.equal(PlayerSave.fromPlayer(f.player).attributes["priest-in-peril:tried-golden-key"], true);
});

// b63de824 ticks 1265 and 1278, ff298b27 18724 and 18740, cd06b7e1 1211 and 1230, fe1eb0e6 1241 and 1262, fa1a85db5eac42f38cefcc2750ca4b91
// 21172 and 21198.
test("the cell unlocked and the prayer each move their varbit on the box's tick", async (t) => {
  const f = actor(t, 40, FROM_CELL, [IRON_KEY, MURKY]);
  await open(f, CELL);
  const unlocked = await boxed(f, "You use the key to unlock the cell gate.", IRON_KEY);
  assert.deepEqual(toldOn(f, MONK_HUNT, 1)[0], unlocked);
  assert.deepEqual(questVarbits(f), [1, 0, 0]);
  const prayed = await boxed(f, "Drezel inspects the water. He then says some sort of prayer.", BLESSED);
  assert.deepEqual(toldOn(f, SALVE_DIALOGUE, 1), [prayed]);
  assert.deepEqual(questVarbits(f), [1, 0, 1]);
});

/** Goes on until the client is sent a line that starts with `words`; returns its tick. */
async function spoken(f, words) {
  const hex = Buffer.from(words).toString("hex");
  const sent = () => f.packets.find((packet) => packet.hex.includes(hex));
  for (let i = 0; i < 40 && !sent(); i++) await (h.shown(f) ? h.continueLine(f) : h.tick(f));
  assert.ok(sent(), `"${words}" is said`);
  return sent().tick;
}
const relogin = (f) => {
  f.packets.length = 0;
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
};

// b63de824 tick 598.
test("telling the voices about the dog sets its varbit on the player's last line, and it is saved", async (t) => {
  const f = actor(t, 20, OUTSIDE);
  await open(f, DOOR);
  const said = await spoken(f, "Okay... I guess I'd better go and let the King know.");
  assert.deepEqual(toldOn(f, RETURNED_TO_VOICES, 1), [said]);
  assert.equal(PlayerSave.fromPlayer(f.player).attributes["priest-in-peril:returned-to-voices"], true);
  relogin(f);
  assert.equal(toldOn(f, RETURNED_TO_VOICES, 1).length, 1);
});

// The last essence: fe1eb0e6 tick 2151, cd06b7e1 2184, ff298b27 19989, f1af1a45 1855, e68afb98 1565, e17eda3ce5a24aaea111ee7aba5d8353
// 10304. The dagger: 2168, 2199, 20003, 1876, 1591 and 10331.
test("the last essence and the dagger's line each set their varbit on their own tick, also for a talk broken off there", async (t) => {
  const f = actor(t, 55, [3439, 9895, 0], [PURE_ESSENCE, PURE_ESSENCE], { [ESSENCE_HANDED_IN]: 48 });
  await h.talk(f, h.spawn(f, DREZEL_2, DREZEL_BELOW));
  const given = await boxed(f, "You give Drezel some essence.", PURE_ESSENCE);
  assert.equal(toldOn(f, ALL_ESSENCE, 1)[0], given);
  assert.deepEqual(toldOn(f, ENDING_DIALOGUE, 1), []);
  const offered = await spoken(f, "For now though, please take this dagger.");
  assert.ok(offered > given);
  assert.equal(toldOn(f, ENDING_DIALOGUE, 1)[0], offered);
  assert.equal(h.stage(f), 55, "not complete yet");
  assert.equal(PlayerSave.fromPlayer(f.player).attributes["priest-in-peril:dagger-offered"], true);
  relogin(f);
  assert.deepEqual([ALL_ESSENCE, ENDING_DIALOGUE].map((id) => toldOn(f, id, 1).length), [1, 1]);
});

test("a batch that is not the last leaves the essence varbit at 0", async (t) => {
  const f = actor(t, 55, [3439, 9895, 0], [PURE_ESSENCE], { [ESSENCE_HANDED_IN]: 48 });
  await h.talk(f, h.spawn(f, DREZEL_2, DREZEL_BELOW));
  await boxed(f, "You give Drezel some essence.", PURE_ESSENCE);
  assert.deepEqual(toldOn(f, ALL_ESSENCE, 1), []);
});

// A completed save from before these varbits has the essence and the dagger; whether the player went back to the voices it does not say.
test("an older save is sent the later varbits on login", (t) => {
  for (const [stage, expected] of [[0, [0, 0, 0]], [30, [0, 0, 0]], [55, [0, 0, 0]], [60, [0, 1, 1]]]) {
    const f = actor(t, stage, OUTSIDE);
    relogin(f);
    [RETURNED_TO_VOICES, ENDING_DIALOGUE, ALL_ESSENCE].forEach((id, i) => assert.equal(toldOn(f, id, expected[i]).length, 1, `stage ${stage}, varbit ${id}`));
  }
});

// The King's warning: b63de824 tick 658, ff298b27 18037; the meeting: 977 and 18601. f1af1a4548214cc99975ccd2dddb7d5f and
// e68afb9808ff4aff87ca11799ccae242 log in with the monk hunt at 1 and the prayer at 1 after the coffin.
test("the varbits follow the quest and are sent again on login, for older saves too", (t) => {
  for (const [stage, attributes, expected] of [
    [0, {}, [0, 0, 0]], [20, {}, [0, 0, 0]], [30, {}, [1, 0, 0]], [40, {}, [2, 0, 0]], [40, { "priest-in-peril:tried-golden-key": true }, [2, 1, 0]],
    [43, {}, [1, 0, 0]], [43, { "priest-in-peril:blessings": 1 }, [1, 0, 1]], [46, {}, [1, 0, 1]], [60, {}, [1, 0, 1]],
  ]) {
    const f = actor(t, stage, OUTSIDE, [], attributes);
    assert.deepEqual(questVarbits(f), expected, `stage ${stage}`);
    f.packets.length = 0;
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    [MONK_HUNT, TRIED_GOLDEN_KEY, SALVE_DIALOGUE].forEach((id, i) => assert.equal(toldOn(f, id, expected[i]).length, 1, `stage ${stage}, varbit ${id}`));
  }
});

const poured = (f) => f.messages.filter(({ text }) => text === POURING).map(({ tick }) => tick);
// b63de824 ticks 1284 to 1286, ff298b27 18757 to 18759, cd06b7e1 1247 to 1249, fe1eb0e6 1279 to 1281.
test("the water is poured two ticks after the last step to the coffin", async (t) => {
  const f = actor(t, 43, [3415, 3489, 2], [BLESSED]);
  await use(f, BLESSED, COFFIN);
  h.ticks(f, 8);
  assert.deepEqual(poured(f), [f.stepped + 2]);
  assert.equal(h.stage(f), 46);
});

// b63de824 t1187–1188 and t1284–1286 use slot 24. Add a spare in slot 0 locally.
for (const [name, stage, tile, object, input, output] of [
  ["well", 40, BY_WELL, WELL, BUCKET, MURKY],
  ["coffin", 43, BY_COFFIN, COFFIN, BLESSED, BUCKET],
]) {
  test(`the ${name} uses the selected bucket and leaves the earlier spare`, async (t) => {
    const f = actor(t, stage, tile, [input, ...Array(23).fill(core.ItemIdentifiers.LOGS), input]);
    await use(f, input, object, 24);
    h.ticks(f, 3);
    const inv = f.player.getInventory();
    assert.deepEqual([0, 24].map(slot => inv.get(slot).getId()), [input, output]);
    assert.equal(h.stage(f), stage === 43 ? 46 : 40);
  });
}

test("the well uses bucket 16 and puts murky water in gap 12 (fa1a85db t20810)", async (t) => {
  const f = actor(t, 40, BY_WELL, [BUCKET, ...Array(15).fill(core.ItemIdentifiers.LOGS), BUCKET]);
  const inv = f.player.getInventory();
  inv.deleteAtSlot(12, 1);
  await use(f, BUCKET, WELL, 16);
  h.ticks(f, 3);
  assert.deepEqual([0, 12, 16].map(slot => inv.get(slot).getId()), [BUCKET, MURKY, -1]);
});

test("losing the chosen water during arrival cannot pour a spare bucket", async (t) => {
  const f = actor(t, 43, [3415, 3489, 2], [BLESSED, BLESSED]);
  await use(f, BLESSED, COFFIN, 1);
  for (let i = 0; i < 10 && f.stepped !== f.tick - 1; i++) h.tick(f);
  assert.equal(f.tick, f.stepped + 1);
  const inv = f.player.getInventory();
  inv.deleteAtSlot(1, 1);
  h.ticks(f, 3);
  assert.deepEqual(poured(f), []);
  assert.equal(h.stage(f), 43);
  assert.equal(inv.get(0).getId(), BLESSED);
  assert.equal(inv.getAmount(BUCKET), 0);
});

test("two uses in one tick pour one bucket", async (t) => {
  const f = actor(t, 43, [3415, 3489, 2], [BLESSED, BLESSED]);
  await use(f, BLESSED, COFFIN);
  await use(f, BLESSED, COFFIN);
  h.ticks(f, 8);
  assert.equal(poured(f).length, 1);
  assert.deepEqual([BLESSED, BUCKET].map((id) => f.player.getInventory().getAmount(id)), [1, 1]);
});

const LEAVE = {
  "moved away": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
  "killed": (f) => f.player.appendDeath(),
  "logged out": (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.setRegistered(false); },
  "without the water": (f) => f.player.getInventory().deleteNumber(BLESSED, 1),
};
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`a player ${how} before the water is poured does not seal the coffin`, async (t) => {
    const f = actor(t, 43, [3415, 3489, 2], [BLESSED]);
    await use(f, BLESSED, COFFIN);
    for (let i = 0; i < 10 && f.stepped !== f.tick - 1; i++) h.tick(f);
    assert.equal(poured(f).length, 0, "not poured yet");
    leave(f);
    h.ticks(f, 4);
    assert.equal(poured(f).length, 0);
    assert.equal(h.stage(f), 43);
    f.player.setRegistered(true);
  });
}
for (const [item, option] of [["VARROCK_TELEPORT", "Break"], ["ECTOPHIAL", "Empty"]]) {
  test(`${item} used on the tick the water is due: ignored and not used up`, async (t) => {
    const f = actor(t, 43, [3415, 3489, 2], [BLESSED, core.ItemIdentifiers[item]]);
    await use(f, BLESSED, COFFIN);
    for (let i = 0; i < 10 && f.stepped !== f.tick - 1; i++) h.tick(f);
    const itemId = core.ItemIdentifiers[item];
    const slot = f.player.getInventory().getSlotForItemId(itemId);
    await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot, itemId, option }]);
    h.ticks(f, 12);
    assert.equal(poured(f).length, 1);
    assert.equal(f.player.getInventory().getAmount(itemId), 1);
  });
}
