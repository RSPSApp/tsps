// Run after `yarn build`: node --test tests/in-aid-of-the-myreque-items.test.cjs
//
// The items In Aid of the Myreque gives and takes: gone from the pack halfway through a hand-over, kept in the bank, on the
// ground or in a grave when a lost one is asked for, and a full pack. Real packets, every plugin, a real death.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, varbit, held, AWAY, each, STAGE, VARBIT } = require("./helpers/in-aid-of-the-myreque-interrupts.cjs");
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
const said = (f) => f.messages.map((message) => message.text ?? message);
const NO_SPACE = "You don't have enough inventory space.";

/** A full pack at each hand-out: nothing is lost and the quest can go on once there is room. */
const GIVES = {
  "Aurel's stock": [() => I.CRATE, STAGE.WALL_FIXED],
  Drezel: [() => I.TEMPLE_LIBRARY_KEY, null],
  "a waiting Gadderhammer": [() => I.GADDERHAMMER, null],
};
for (const [name, [id, stays]] of Object.entries(GIVES)) test(`${name}: a full pack loses nothing`, async (t) => {
  const f = await open(t, TALKS[name], (player) => {
    while (player.getInventory().getFreeSlots() > 0) player.getInventory().add(new h.core.Item(I.LOGS, 1), false);
  });
  const pack = f.player.getInventory();
  assert.equal(pack.getItems().filter(Boolean).length, SLOTS);
  await play(f, TALKS[name]);
  const ground = h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === id()).length;
  assert.equal(held(f, id()), 0);
  if (stays !== null) assert.equal(h.stage(f), stays);
  if (ground) return;
  f.player.getPacketSender().sendInterfaceRemoval();
  pack.deleteNumber(I.LOGS, 2);
  const here = f.player.getLocation();
  await h.talk(f, h.spawn(f, TALKS[name][1].npc, [here.getX() + 1, here.getY(), here.getZ()]));
  await play(f, TALKS[name]);
  assert.equal(held(f, id()), 1, `asked again with room: ${h.shown(f)?.text}`);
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
