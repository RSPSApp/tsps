// Run after `yarn build`: node --test tests/mfwma-weiss-mechanics.test.cjs
// Making Friends with My Arm: the hide after the hole, Mother's protection, the fight's teleport lock, the reward scroll and
// Wolfbone's burnt meat. Real engine through the quest capture harness: real clicks, talks and ticks.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { CombatMethod } = require("../dist/game/content/combat/method/CombatMethod");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");

h.key = "making_friends_with_my_arm";
const HOLE = 33227, GAP = 33237, NOTES = 22591, BURNT_MEAT = 2146, BURNTMEAT = 4157, WOLFBONE_HEAD = 8424;
const HALL = [2869, 3935, 0], ABOVE_WEISS = [2858, 3952, 0];

before(() => h.setup([[2853, 3941], [2704, 5796], [2869, 3935], [2844, 10057]], { definitions: true }));
after(() => h.teardown());

const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const finishTalk = async (f) => { for (let i = 0; i < 40 && h.shown(f); i++) await h.continueLine(f); };
const saidText = (f) => f.said.map((line) => line.text);

// Transcript, "Descending hole after evading all the trolls": "The trolls are coming - you'd better hide!", then Icicle's "Got ya!" and
// the knock-out box for a player who fails to hide in time. Wiki: "immediately click on the narrow gap to the south".
test("staying by the hole after the trolls follow gets the player caught and put out of Weiss", async (t) => {
  const f = h.actor(t, { stage: 50, at: [2853, 3941, 0], done: [] });
  await h.clickObject(f, HOLE, [2853, 3943]);
  assert.deepEqual(tile(f), [2703, 5797, 0]);
  await finishTalk(f);
  assert.ok(saidText(f).includes("The trolls are coming - you'd better hide!"));
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
  await finishTalk(f);
  assert.deepEqual(f.said.filter((line) => line.text === "Got ya!").map((line) => line.who), ["Icicle"]);
  assert.ok(saidText(f).includes("You're knocked unconscious and chucked out of Weiss."));
  assert.deepEqual(tile(f), ABOVE_WEISS);
  assert.equal(h.stage(f), 60, "the way back in is the fence; nothing else is undone");
});

test("through the narrow gap before the trolls arrive, the player hid in time", async (t) => {
  const f = h.actor(t, { stage: 50, at: [2853, 3941, 0], done: [] });
  await h.clickObject(f, HOLE, [2853, 3943]);
  await finishTalk(f);
  await h.clickObject(f, GAP, [2703, 5794]);
  await finishTalk(f);
  assert.deepEqual(tile(f), [2704, 5793, 0]);
  assert.ok(saidText(f).includes("It's a good thing I got in here before those trolls arrived!"));
  h.ticks(f, 20);
  assert.ok(!saidText(f).includes("Got ya!"));
  assert.deepEqual(tile(f), [2704, 5793, 0]);
});

const method = (type) => new (class extends CombatMethod { type() { return type; } hits() { return []; } })();
const mothers = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && npc.isRegistered()
  && [8428, 8429, 8430].includes(npc.getId()));

// Wiki (Protection prayers): "Mother protects against the last attack style that was used against him until the player extinguishes
// the Fire of Domination, at which point Mother only protects against Magic"; while it burns nothing hurts him (Wiki, Mother).
test("while the fire burns Mother turns his protection to the last style used on him, and takes nothing", async (t) => {
  const f = h.actor(t, { stage: 160, at: HALL, done: [] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const [melee] = mothers(f);
  assert.equal(melee.getId(), 8428);
  melee.setHitpoints(150);
  CombatFactory.addPendingHit(new PendingHit(f.player, melee, method(CombatType.RANGED), { delay: 1, damage: 10, rollAccuracy: false }));
  h.ticks(f, 3);
  const [ranged] = mothers(f);
  assert.equal(ranged.getId(), 8429, "one Mother, now his ranged-protecting form");
  assert.equal(PrayerHandler.isActivated(ranged, PrayerHandler.PROTECT_FROM_MISSILES), true);
  assert.equal(!!PrayerHandler.isActivated(ranged, PrayerHandler.PROTECT_FROM_MELEE), false);
  assert.equal(ranged.getHitpoints(), 150, "his hitpoints carry over");
});

// Wiki: "You cannot teleport out of this fight until the Fire of Domination is extinguished."
test("no teleporting out of Mother's hall while the Fire of Domination burns", (t) => {
  const f = h.actor(t, { stage: 165, at: HALL, done: [] });
  const away = new h.core.Location(3222, 3218, 0);
  assert.equal(TeleportHandler.destinationAllowed(f.player, away), false);
  h.quest().setStage(f.player, 170);
  assert.equal(TeleportHandler.destinationAllowed(f.player, away), true);
});

test("the reward scroll has the quest's own words", (t) => {
  const f = h.actor(t, { stage: 195, at: HALL, done: [] });
  h.quest().complete(f.player);
  assert.ok(f.calls.some((call) => call.name === "sendString" && call.args.includes("You have Made Friends with My Arm!")));
});

// RSProx rev 233 / 000739: after the quest Burntmeat says "Ah, you come back again." and Wolfbone, with his own head (8424), asks how
// things are at Weiss. Wiki (Burnt meat): handing Burntmeat the Weiss fire notes gives a full inventory of burnt meat.
test("Burntmeat hands the player to Wolfbone, and the fire notes buy a full inventory of burnt meat once", async (t) => {
  const f = h.actor(t, { stage: 200, at: [2845, 10059, 1], done: [], items: [NOTES] });
  const burntmeat = h.spawn(f, BURNTMEAT, [2844, 10057, 1]);
  await h.talk(f, burntmeat);
  for (let i = 0; i < 60 && h.shown(f); i++) {
    if (h.shown(f).who === "menu") await h.choose(f, "That's very kind of you.");
    else await h.continueLine(f);
  }
  assert.equal(f.said[0]?.text, "Ah, you come back again.");
  assert.equal(f.said.find((line) => line.text === "How are things at Weiss?")?.npcId, WOLFBONE_HEAD);
  const inventory = f.player.getInventory();
  assert.equal(inventory.getAmount(NOTES), 0);
  assert.equal(inventory.getAmount(BURNT_MEAT), 28);
  assert.ok(f.calls.some((call) => call.name === "sendVarbit" && call.args[0] === 6529 && call.args[1] === 1));
  inventory.deleteNumber(BURNT_MEAT, 28);
  inventory.add(new h.core.Item(NOTES, 1), false);
  f.said.length = 0;
  await h.talk(f, burntmeat);
  await finishTalk(f);
  assert.ok(saidText(f).includes("I plan to stay here, in the Stronghold, with my friend Burntmeat, but it good to hear of my home. Thank you."));
  assert.equal(inventory.getAmount(BURNT_MEAT), 0, "given once");
});

// Review of #10634: with the notes handed in, Wolfbone's own talk is his page's "after delivering fire notes" variant, not the
// one that asks for the book again.
test("after the hand-in, Wolfbone's own talk no longer asks for the fire notes", async (t) => {
  const f = h.actor(t, { stage: 200, at: [2845, 10059, 1], done: [], attributes: { "making-friends-with-my-arm:fire-notes-delivered": true } });
  const wolfbone = h.spawn(f, 8423, [2844, 10057, 1]);
  await h.talk(f, wolfbone);
  for (let i = 0; i < 40 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  assert.equal(f.said[0]?.text, "Ah, you come back again.");
  assert.ok(saidText(f).includes("I plan to stay here, in the Stronghold, with my friend Burntmeat, but it good to hear of my home. Thank you."));
  assert.ok(!saidText(f).includes("Hopefully Snowflake will give me another one."));
});
