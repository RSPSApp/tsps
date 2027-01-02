"use strict";

// The offerings pile's Claim, with the bytes a client sends.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Ents = require("../plugins/minigames/valetotems/Ents.ValeTotems");
const Shared = require("../plugins/minigames/valetotems/Shared.ValeTotems");
const State = require("../plugins/minigames/valetotems/State.ValeTotems");
const Pin = require("../plugins/interface/bankpin/Common.BankPin");

const SITE = 3;
const PILE = [1385, 3275];
const BESIDE = [1385, 3276, 0];
const MAX = 0x7fffffff;
const PIN = 1739;
const KEYPAD = 213;
const NO_ROOM = "You don't have enough inventory space.";
const ALL_SETTINGS = "1700740020ffffffff";

const byte = (n) => (n & 255).toString(16).padStart(2, "0");
const beAdd = (n) => byte(n + 128) + byte(n >> 8);
const leAdd = (n) => byte(n >> 8) + byte(n + 128);
const le = (n) => byte(n) + byte(n >> 8);
const option1 = (id, [x, y]) => `60${beAdd(x)}${le(y)}00${leAdd(id)}`;
const walk = (x, y) => `10${leAdd(y)}00${leAdd(x)}${beAdd(0)}`;
const amount = (n) => `c0${n.toString(16).padStart(8, "0")}`;
const rummage = (slot, id) => `1900950000${slot.toString(16).padStart(4, "0")}${id.toString(16).padStart(4, "0")}`;

let loot;

before(async () => {
  h.key = "vale_totems";
  await h.setup([PILE, [1370, 3374]], { definitions: true });
  h.tick = h.worldTick;
  loot = Shared.obj("ent_totems_loot");
});
after(() => h.teardown());

/** One turn with the packets the client sent in it. */
async function turn(f, ...frames) {
  for (const frame of frames) await f.connection.dispatch(decodeClientPackets(Buffer.from(frame, "hex")));
  h.tick(f);
}

const CLAIM = (site = SITE, at = PILE) => option1(Shared.loc(`ent_totems_site_${site}_offerings`), at);
const held = (f) => f.player.getInventory().getAmount(loot);
const pile = (f, site = SITE) => State.get(f.player, site, "points");
const onGround = (f) => h.core.World.getItems().filter((item) => item.getOwner() === f.player.getUsername()).length;

/** A player beside site 3's pile of 20, with `stack` offerings already in the pack. */
function claimer(t, stack = 0) {
  const f = h.actor(t, { at: BESIDE, stage: 70, attributes: { "account:onboarded": true } });
  if (stack) f.player.getInventory().adds(loot, stack);
  h.ticks(f, 3);
  State.set(f.player, SITE, { points: 20 });
  return f;
}

/** Doubles this player's award, as a league's boosted minigame points do. */
function doubled(t, f) {
  const api = Shared.api(), emit = api.emitCustomEvent;
  t.mock.method(api, "emitCustomEvent", function (name, event) {
    if (name === "minigame:points" && event.player === f.player) event.points *= 2;
    return emit.call(this, name, event);
  });
}

for (const [name, stack, boost] of [
  ["a stack one short of room", MAX - 19, false],
  ["a full stack", MAX, false],
  ["a boosted award too big for the stack, though the pile itself would fit", MAX - 20, true],
]) {
  test(`${name}: the pile stays`, async (t) => {
    const f = claimer(t, stack);
    if (boost) doubled(t, f);
    await turn(f, CLAIM());
    h.ticks(f, 3);
    assert.equal(pile(f), 20, "the pile");
    assert.equal(held(f), stack, "the stack");
    assert.equal(onGround(f), 0);
    assert.deepEqual(f.messages.filter(({ text }) => /offerings|inventory space/.test(text)).map(({ text }) => text), [NO_ROOM]);
    // With room for it, the same pile is there to claim.
    f.player.getInventory().deleteNumber(loot, 1000);
    await turn(f, CLAIM());
    h.ticks(f, 3);
    assert.equal(pile(f), 0);
    assert.equal(held(f), stack - 1000 + (boost ? 40 : 20));
  });
}

test("a pile that just fits fills the stack, in a full pack too", async (t) => {
  const f = claimer(t, MAX - 20);
  const pack = f.player.getInventory();
  pack.adds(h.core.ItemIdentifiers.BUCKET, pack.getFreeSlots());
  await turn(f, CLAIM());
  h.ticks(f, 3);
  assert.equal(held(f), MAX);
  assert.equal(pile(f), 0);
});

test("the miniquest's pile: 100 offerings and the item box, a tick after the click", async (t) => {
  // rsprox.com 9f390a1f7f494f97b66280cec3d9b3f5 (normal world 496) ticks 531-532.
  const f = h.actor(t, { at: [1370, 3373, 0], stage: 50, attributes: { "account:onboarded": true } });
  h.ticks(f, 3);
  State.set(f.player, 1, { points: 100 });
  await turn(f, CLAIM(1, [1370, 3374]));
  assert.equal(pile(f, 1), 100);
  h.tick(f);
  assert.equal(pile(f, 1), 0);
  assert.equal(held(f), 100);
  assert.equal(h.shown(f)?.text, "You collect 100 offerings.");
  assert.equal(h.stage(f), 60);
});

/**
 * Ordinary play before the pickup, which comes a tick after the click and two after a Bank PIN. None of it costs the claim.
 * `sends`: a packet, in the click's own turn or in the turn after the PIN. A step or an item's
 * option in the click's own turn calls the click off.
 */
const MEANWHILE = {
  "an ent's visit": { does: (f) => Ents.visitAll(f.player), seen: (f) => State.get(f.player, SITE, "decay") === 1, pays: 30 },
  "a Rummage": { sends: () => rummage(0, loot), seen: (f) => State.count(f.player, "rummages", 0) > 0, stack: 1000, pinOnly: true },
  "All Settings": { sends: () => ALL_SETTINGS, seen: (f) => f.player.getInterfaceId() === 134 },
  "a step": { sends: () => walk(1386, 3276), seen: (f) => f.player.getLocation().getX() === 1386, pinOnly: true },
};

for (const [name, { does, sends, seen, pays = 20, stack = 0, pinOnly = false }] of Object.entries(MEANWHILE)) {
  for (const locked of pinOnly ? [true] : [false, true]) {
    test(`${name} ${locked ? "after the Bank PIN" : "after the click"}: the claim still pays`, async (t) => {
      const f = claimer(t, stack);
      State.join(f.player);
      State.activePlayers().delete(f.player); // the only visit is this test's
      State.erect(f.player, SITE, 1);
      for (const animal of State.animals(f.player, SITE)) State.carve(f.player, SITE, animal, 2);
      State.set(f.player, SITE, { decorations: 4 });
      if (locked) {
        Pin.set(f.player, "settings", 1);
        Pin.set(f.player, "hash", Pin.hash(f.player, String(PIN)));
        await turn(f, CLAIM());
        h.ticks(f, 2);
        assert.equal(f.player.getInterfaceId(), KEYPAD);
        await turn(f, amount(PIN));
        if (sends) await turn(f, sends());
      } else {
        await turn(f, CLAIM(), ...(sends ? [sends()] : []));
      }
      assert.equal(pile(f), 20, "not picked up yet");
      does?.(f);
      h.ticks(f, 4);
      assert.ok(seen(f), `${name} happened`);
      assert.equal(pile(f), 0);
      assert.ok(f.messages.some(({ text }) => text === `You collect ${pays} offerings.`));
      assert.equal(held(f), stack + pays - 100 * State.count(f.player, "rummages", 0));
    });
  }
}
