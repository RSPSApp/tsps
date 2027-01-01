// The Aranei scout by Castle Drakan's portal on Vampyrium, who moves a player's grave to them (Wiki: Aranei scout; its transcript).
// From server/: node --test tests/aranei-scout-gravestones.test.cjs
// Every plugin is loaded, the player's own clicks open the talks, and the grave is the gravestones plugin's own.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SCOUT = { id: 15748, tile: [2534, 7843, 0], from: [2531, 7843, 0] };
const MET_VARBIT = 15448;
const IN_VAMPYRIUM = [2654, 7817, 0], LUMBRIDGE = [3222, 3218, 0];
const RETRIEVE = "Could you retrieve my gravestone for me?";
const [VIAL, FEATHER, COINS, WHIP] = [22446, 33651, 995, 4151];
const NONE = "Aranei scout: You do not appear to have a gravestone, my friend. There is nothing for me to retrieve.";
const POOR = "Aranei scout: I'm afraid you lack the required payment for me to do so, my friend. I will accept either a vial of blood, 150 stymphike feathers or 50,000 coins.";
const AWAY = "Aranei scout: Your gravestone does not seem to be in Vampyrium, my friend. Im afraid I am unable to retrieve it.";
const FETCHED = ["Aranei scout: Of course.", "StatementDialogue: The scout collects your gravestone and leaves it nearby."];

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2534, 7843], [2654, 7817], [3222, 3218]], { definitions: true });
});
after(() => h.teardown());
/** The cache's gravestones, one NPC a slot. */
const GRAVES = { has: (id) => /^gravestone_default_\d+$/.test(h.core.CacheDefinitions.getNpcNames().get(id) ?? "") };

const amount = (f, id) => f.player.getInventory().getAmount(id);
const grave = (f) => f.player.getAttribute("gravestones:grave");
const setCoffer = (f, coins) => f.player.setAttribute("gravestones:coffer", coins);

/** Someone by the scout; their grave stands at `at`, as if saved on their last visit. */
function visitor(t, { met = true, at = null, carrying = [] } = {}) {
  const attributes = { "aranei-scout:met-gravestones": met || undefined };
  if (at) {
    attributes["gravestones:grave"] = { x: at[0], y: at[1], z: at[2], deathCoord: { x: at[0], y: at[1], z: at[2] },
      items: [{ id: WHIP, amount: 1 }], layout: { inventory: [], equipment: [] }, duration: 900, merged: false, feePaid: false, feeMultiplier: 1 };
  }
  const f = h.actor(t, { at: SCOUT.from, stage: h.quest().completionValue, attributes });
  for (const [id, count] of carrying) f.player.getInventory().add(new h.core.Item(id, count), false);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.scout = h.spawn(f, SCOUT.id, SCOUT.tile);
  return f;
}
const optionsOf = (f) => h.core.NpcDefinition.forId(f.scout.getContentId(f.player)).getActions();
/** Right-clicks Retrieve-gravestone and reads on to the end. */
const retrieve = (f) => h.converse(f, () => h.talk(f, f.scout, 3));

function assertMoved(f, from) {
  const held = grave(f);
  const [x, y] = [f.player.getLocation().getX(), f.player.getLocation().getY()];
  assert.ok(Math.max(Math.abs(held.x - x), Math.abs(held.y - y)) <= 3 && held.z === 0, `it stands at ${held.x},${held.y}, by the player at ${x},${y}`);
  assert.deepEqual(held.items, [{ id: WHIP, amount: 1 }]);
  assert.equal(held.feePaid, false, "its own fee is still to pay");
  assert.ok(held.duration > 0 && held.duration <= 900, `its time goes on (${held.duration})`);
  assert.deepEqual([held.deathCoord.x, held.deathCoord.y], from.slice(0, 2));
  const standing = [...h.core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getOwner() === f.player && GRAVES.has(npc.getId()));
  assert.deepEqual(standing.map((npc) => [npc.getLocation().getX(), npc.getLocation().getY()]), [[held.x, held.y]], "one grave, there");
}

test("he has only Talk-to until his first talk, which tells what he does and what it costs", async (t) => {
  const f = visitor(t, { met: false });
  assert.deepEqual(optionsOf(f).filter(Boolean), ["Talk-to"]);
  const lines = await h.converse(f, () => h.talk(f, f.scout), [RETRIEVE]);
  assert.equal(lines[0], "Aranei scout: Greetings, my friend. It is good to have you here with us.");
  assert.ok(lines.includes("Aranei scout: Certainly, though I am afraid my services aren't free."));
  assert.equal(lines.at(-1), NONE);
  assert.equal(f.player.getPacketSender().getVarbit(MET_VARBIT), 1);
  assert.deepEqual(optionsOf(f).filter(Boolean), ["Talk-to", "Retrieve-gravestone", "Give-feathers"]);
  const again = await h.converse(f, () => h.talk(f, f.scout), ["I'd best be off."]);
  assert.ok(!again.some((line) => /my services aren't free/.test(line)), "his later talk leaves that out");
  assert.equal(again.at(-1), "Aranei scout: Until next time, my friend.");
});

test("a talk left before he has explained himself is the first talk again", async (t) => {
  const f = visitor(t, { met: false });
  await h.talk(f, f.scout);
  f.player.getDialogueManager().reset();
  assert.equal(f.player.getPacketSender().getVarbit(MET_VARBIT) ?? 0, 0);
  assert.deepEqual(optionsOf(f).filter(Boolean), ["Talk-to"]);
});

for (const [what, payment] of [["a vial of blood", [VIAL, 1]], ["150 stymphike feathers", [FEATHER, 150]], ["50,000 coins", [COINS, 50000]]]) {
  test(`for ${what} he brings a grave from Vampyrium to the player`, async (t) => {
    const f = visitor(t, { at: IN_VAMPYRIUM, carrying: [[payment[0], payment[1] + 1]] });
    assert.deepEqual(await retrieve(f), FETCHED);
    assert.equal(amount(f, payment[0]), 1, "he takes his price and no more");
    assertMoved(f, IN_VAMPYRIUM);
  });
}

test("asked in the talk, it plays the same", async (t) => {
  const f = visitor(t, { at: IN_VAMPYRIUM, carrying: [[VIAL, 1]] });
  const lines = await h.converse(f, () => h.talk(f, f.scout), [RETRIEVE]);
  assert.deepEqual(lines.slice(-2), FETCHED);
  assert.equal(amount(f, VIAL), 0);
  assertMoved(f, IN_VAMPYRIUM);
});

test("the coins come from Death's Coffer or the bank as well, each when it has them all", async (t) => {
  const coffer = visitor(t, { at: IN_VAMPYRIUM });
  setCoffer(coffer, 60000);
  assert.deepEqual(await retrieve(coffer), FETCHED);
  assert.equal(coffer.player.getAttribute("gravestones:coffer"), 10000);
  assertMoved(coffer, IN_VAMPYRIUM);
  const bank = visitor(t, { at: IN_VAMPYRIUM, carrying: [[COINS, 49999]] });
  bank.player.getBank(0).add(new h.core.Item(COINS, 50001), false);
  assert.deepEqual(await retrieve(bank), FETCHED);
  assert.deepEqual([amount(bank, COINS), bank.player.getBank(0).getAmount(COINS)], [49999, 1]);
  assert.ok(bank.messages.some(({ text }) => /taken from your bank: 50,000 x Coins/.test(text)));
});

test("he takes the vial first, then feathers, and coins last", async (t) => {
  const f = visitor(t, { at: IN_VAMPYRIUM, carrying: [[COINS, 50000], [FEATHER, 150], [VIAL, 1]] });
  for (const left of [[50000, 150, 0], [50000, 0, 0], [0, 0, 0]]) {
    assert.deepEqual(await retrieve(f), FETCHED);
    assert.deepEqual([COINS, FEATHER, VIAL].map((id) => amount(f, id)), left);
  }
});

test("he refuses without a grave, with one outside Vampyrium, and without the payment", async (t) => {
  const pays = [[VIAL, 1]];
  for (const [at, carrying, said] of [[null, pays, NONE], [LUMBRIDGE, pays, AWAY], [IN_VAMPYRIUM, [[COINS, 49999], [FEATHER, 149]], POOR]]) {
    const f = visitor(t, { at, carrying });
    assert.deepEqual(await retrieve(f), [said]);
    assert.deepEqual(carrying.map(([id]) => amount(f, id)), carrying.map(([, count]) => count), "nothing is taken");
    if (at) assert.deepEqual([grave(f).x, grave(f).y], at.slice(0, 2), "and the grave stays");
  }
});

/** What can come between a line and its Continue: the player moved by something else, or he is gone. */
const PARTED = {
  "the player was moved away": (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE)),
  "he is gone": (f) => h.core.World.getNpcs().remove(f.scout),
};
for (const [what, part] of Object.entries(PARTED)) {
  test(`${what} before he sets off: nothing is taken or moved`, async (t) => {
    const f = visitor(t, { at: IN_VAMPYRIUM, carrying: [[VIAL, 1]] });
    await h.talk(f, f.scout, 3);
    assert.equal(h.shown(f).text, "Of course.");
    part(f);
    await h.continueLine(f);
    assert.equal(h.shown(f) ?? null, null, "the talk is over");
    assert.equal(amount(f, VIAL), 1);
    assert.deepEqual([grave(f).x, grave(f).y], IN_VAMPYRIUM.slice(0, 2));
  });
  test(`${what} before he is done explaining: it is the first talk again`, async (t) => {
    const f = visitor(t, { met: false });
    await h.talk(f, f.scout);
    for (let lines = 0; h.shown(f).text !== "Thanks, I'll keep that in mind."; lines++) {
      assert.ok(lines < 20, "his explanation ends");
      await h.continueLine(f);
    }
    part(f);
    await h.continueLine(f);
    assert.equal(f.player.getPacketSender().getVarbit(MET_VARBIT), 0);
  });
}

test("a grave gone before he sets off costs nothing", async (t) => {
  const f = visitor(t, { at: IN_VAMPYRIUM, carrying: [[VIAL, 1]] });
  await h.talk(f, f.scout, 3);
  assert.equal(h.shown(f).text, "Of course.");
  h.PM.emitCustomEvent("gravestones:expire", { player: f.player });
  assert.equal(grave(f), null);
  await h.continueLine(f);
  assert.equal(`Aranei scout: ${h.shown(f).text}`, NONE);
  assert.equal(amount(f, VIAL), 1);
});
