// Run after `yarn build`: node --test tests/in-aid-of-the-myreque-items.test.cjs
//
// The items In Aid of the Myreque gives and takes: gone from the pack halfway through a hand-over, kept in the bank, on the
// ground or in a grave when a lost one is asked for, and a full pack. Real packets, every plugin, a real death.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, tileOf, send, varbit, held, AWAY, each, STAGE, VARBIT } = require("./helpers/in-aid-of-the-myreque-interrupts.cjs");
const { TALKS, open, goOn } = require("./helpers/in-aid-of-the-myreque-talks.cjs");

let I;
before(async () => {
  await setup();
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const SLOTS = 28;
const lose = (f, id) => { const pack = f.player.getInventory(); pack.deleteNumber(id, pack.getAmount(id)); };
const play = async (f, talk) => { for (const left = [...talk[2]]; await goOn(f, left);); h.ticks(f, 3); };

/** Talk -> the item it takes and what shows that it took it. */
const TAKES = {
  "Aurel's full crate": [() => I.CRATE, (f) => h.stage(f) > STAGE.CRATE_GIVEN],
  "a sickle for Ivan": [() => I.SILVER_SICKLE, (f) => varbit(f, VARBIT.IVAN_SICKLE) === 1],
  "food for Ivan": [() => I.SALMON, (f) => varbit(f, VARBIT.IVAN_FOOD) > 0],
  "the Rod of Ivandis": [() => I.ROD_OF_IVANDIS_10_, (f) => h.stage(f) === STAGE.COMPLETE],
};
for (const [name, [id, took]] of Object.entries(TAKES)) test(`${name}: gone from the pack at any line, it counts only if it was taken`, async () => {
  let refused = 0;
  for (let depth = 0, more = true; more; depth++) await each(async (t) => {
    const talk = TALKS[name], f = await open(t, talk), left = [...talk[2]];
    for (let i = 0; i < depth; i++) if (!await goOn(f, left)) { more = false; return; }
    const had = held(f, id());
    lose(f, id());
    if (had) refused++;
    const before = took(f);
    while (await goOn(f, left));
    h.ticks(f, 3);
    assert.equal(took(f), before || !had, `line ${depth}: ${h.shown(f)?.text}`);
    assert.equal(held(f, id()), 0);
  });
  assert.ok(refused > 0);
});

const inGrave = async (f, id) => {
  const back = f.player.getLocation().clone();
  // The three things a death leaves with the player.
  for (let i = 0; i < 3; i++) f.player.getInventory().add(new h.core.Item(I.ABYSSAL_WHIP, 1), false);
  AWAY["a death"](f);
  h.ticks(f, 14);
  assert.equal(held(f, id), 0, "not lost in the death");
  f.player.moveTo(back);
  h.ticks(f, 2);
};
const stored = (f) => {
  const state = { player: f.player, grave: null, office: [] };
  h.PM.createApi("InAidItems").emitCustomEvent("gravestones:state", state);
  return state;
};

/** Where a player still has the item: it is not handed out again. */
const KEPT = {
  banked: (f, id) => { lose(f, id); f.player.getBank(0).add(new h.core.Item(id, 1), false); },
  dropped: (f, id) => { lose(f, id); h.core.ItemOnGroundManager.registers(f.player, new h.core.Item(id, 1)); },
  "in a grave": inGrave,
  "at Death's Office": async (f, id) => {
    await inGrave(f, id);
    assert.ok(stored(f).grave.items.some((item) => item.id === id), "in the grave");
    // The grave's own time runs out.
    h.PM.createApi("InAidItems").emitCustomEvent("gravestones:expire", { player: f.player });
    h.ticks(f, 2);
    assert.equal(stored(f).grave, null);
    assert.ok(stored(f).office.some((item) => item?.id === id), "with Death");
  },
};
const AGAIN = {
  "a lost library key": () => I.TEMPLE_LIBRARY_KEY,
  "a lost crate": () => I.CRATE,
  "a lost Gadderhammer": () => I.GADDERHAMMER,
};
for (const [name, id] of Object.entries(AGAIN)) {
  test(`${name}: handed out again once it is nowhere`, async (t) => {
    const f = await open(t, TALKS[name]);
    await play(f, TALKS[name]);
    assert.equal(held(f, id()), 1);
  });
  for (const [where, keep] of Object.entries(KEPT)) test(`${name}: ${where}, no second one`, async (t) => {
    const [config, what] = TALKS[name];
    const f = actor(t, { ...config, items: [...(config.items?.() ?? []), id()] });
    await keep(f, id());
    if (!held(f, I.COINS)) f.player.getInventory().add(new h.core.Item(I.COINS, 3000), false);
    const here = f.player.getLocation(), npc = h.spawn(f, what.npc, [here.getX() + 1, here.getY(), here.getZ()]);
    await h.talk(f, npc);
    for (const left = [...TALKS[name][2]]; await goOn(f, left););
    h.ticks(f, 3);
    assert.equal(held(f, id()), 0, `${h.shown(f)?.text}`);
  });
}

const fill = (player) => { while (player.getInventory().getFreeSlots() > 0) player.getInventory().add(new h.core.Item(I.LOGS, 1), false); };
const onFloor = (f, id) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === id);
/** On the floor for the player alone, for 200 ticks (rsprox.net 365 and 3060). */
function ownersAlone(f, id) {
  const [item, ...more] = onFloor(f, id);
  assert.ok(item && !more.length, `one on the floor: ${h.shown(f)?.text}`);
  const { createdTick, privateUntilTick, expiresTick } = h.core.ItemOnGroundManager.getTiming(item);
  assert.deepEqual([privateUntilTick, expiresTick - createdTick], [0, 200], "never public, gone after 200 ticks");
  assert.ok(item.getPosition().equals(f.player.getLocation()));
}
const said = (f) => f.messages.map((message) => message.text ?? message);
const NO_SPACE = "You don't have enough inventory space.";

/** A full pack at each hand-out: nothing is lost and the quest can go on once there is room. */
const WAITS = {
  "Aurel's stock": [() => I.CRATE, STAGE.WALL_FIXED],
  "a lost crate": [() => I.CRATE, STAGE.CRATE_GIVEN],
  "a waiting Gadderhammer": [() => I.GADDERHAMMER, 280],
};
for (const [name, [id, stays]] of Object.entries(WAITS)) test(`${name}: with a full pack it waits, and says so`, async (t) => {
  const f = await open(t, TALKS[name], fill);
  const pack = f.player.getInventory();
  assert.equal(pack.getItems().filter(Boolean).length, SLOTS);
  await play(f, TALKS[name]);
  assert.deepEqual([held(f, id()), onFloor(f, id()).length, h.stage(f)], [0, 0, stays]);
  assert.ok(said(f).some((text) => /space/.test(text)), said(f).join("|"));
  await send(f, { type: "interface_close" });
  pack.deleteNumber(I.LOGS, 2);
  const here = f.player.getLocation();
  await h.talk(f, h.spawn(f, TALKS[name][1].npc, [here.getX() + 1, here.getY(), here.getZ()]));
  await play(f, TALKS[name]);
  assert.equal(held(f, id()), 1, `asked again with room: ${h.shown(f)?.text}`);
});

for (const name of ["Drezel", "a lost library key"]) test(`${name}: with a full pack the key lies on the floor, the player's alone`, async (t) => {
  const f = await open(t, TALKS[name], fill);
  await play(f, TALKS[name]);
  assert.equal(held(f, I.TEMPLE_LIBRARY_KEY), 0);
  ownersAlone(f, I.TEMPLE_LIBRARY_KEY);
  assert.equal(h.stage(f), STAGE.LIBRARY_KEY);
});

test("the library's books: with a full pack they lie on the floor, the player's alone (rsprox.net 365)", async (t) => {
  const f = actor(t, { stage: STAGE.LIBRARY_OPEN, at: [3354, 9900, 0] });
  fill(f.player);
  const [x, y] = tileOf(12767, [3354, 9900, 0]);
  await send(f, { type: "object_option", id: 12767, x, y, clickType: 1 });
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  ownersAlone(f, I.THE_SLEEPING_SEVEN);
  assert.equal(h.stage(f), STAGE.BOOK_FOUND);
});

const COINS = 3000;
test("a waiting Gadderhammer is never the one Aurel sells: a full pack with 3,000 coins keeps them", async (t) => {
  const f = await open(t, TALKS["a waiting Gadderhammer"], (player) => {
    player.getInventory().add(new h.core.Item(I.COINS, COINS), false);
    fill(player);
  });
  for (let i = 0; i < 12 && h.shown(f); i++) {
    assert.notEqual(h.shown(f).who, "menu", h.shown(f).text);
    await h.continueLine(f);
  }
  assert.deepEqual([held(f, I.COINS), held(f, I.GADDERHAMMER), varbit(f, VARBIT.WARHAMMER_GIVEN)], [COINS, 0, 0]);
  assert.ok(said(f).includes(NO_SPACE));
});

test("the lost Gadderhammer's sale: the coins, his box and thanks, and the floor for a full pack (rsprox.net 3060 t3665-3669)", async (t) => {
  for (const [coins, full] of [[COINS, false], [COINS + 5, true], [COINS, true]]) {
    const [config, what, picks] = TALKS["a lost Gadderhammer"];
    const f = await open(t, [{ ...config, items: () => [[I.COINS, coins]] }, what, picks], full ? fill : null), left = [...picks], lines = [];
    do lines.push(h.shown(f)?.text); while (await goOn(f, left) && lines.at(-1) !== "A good deal I'm sure!");
    assert.equal(lines.at(-1), "A good deal I'm sure!");
    assert.equal(h.shown(f).text, "Aurel sells you Gadderanks' Warhammer.");
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 193);
    assert.equal(held(f, I.COINS), coins - COINS);
    // The slot of the last coin is the hammer's; with coins left there is none.
    if (full && coins > COINS) { assert.equal(held(f, I.GADDERHAMMER), 0); ownersAlone(f, I.GADDERHAMMER); } else assert.equal(held(f, I.GADDERHAMMER), 1);
    await h.continueLine(f);
    assert.equal(h.shown(f).text, "Thanks for your business!");
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
  }
});
