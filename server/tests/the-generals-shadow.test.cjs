// Run after `yarn build`: node --test tests/the-generals-shadow.test.cjs
//
// The General's Shadow against rsprox 1694 (rev 226, the whole miniquest). Real Player,
// PlayerSession and ClientConnection, the real plugins, cache and map: talks and clicks are
// packets, each tick runs as World.process does.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KEY = "the_generals_shadow";
const KHAZARD = { id: 6129, tile: [2723, 3622, 0], by: [2723, 3621, 0] };
const SEER = { id: 3515, tile: [2701, 3476, 1], by: [2701, 3475, 1] };
const SCOUTS = {
  karamja: { id: 6130, tile: [2835, 3053, 0] },
  gnome: { id: 6131, tile: [2457, 3357, 0] },
  falador: { id: 6132, tile: [3072, 3336, 0] },
  shantay: { id: 6133, tile: [3301, 3100, 0] },
};
const CRACK = 21800;
const CAVE_CRACK = [2617, 9827];
const CAVE_SIDE = [2617, 9828, 0];
const GHOST = { id: 3516, tile: [1761, 4708, 0], by: [1761, 4707, 0] };
const OBJECTBOX = 193;
const VARBIT = { main: 3330, scout1: 3331, seer: 3335, choice: 3336, khazard: 14716, shadowRealm: 15152 };

let I;
before(async () => {
  await h.setup([[2723, 3622], [2701, 3476], [2835, 3053], [2457, 3357], [3072, 3336], [3301, 3100],
    [2617, 9827], [1759, 4711]]);
  I = h.core.ItemIdentifiers;
  h.key = KEY;
});
after(() => h.teardown());

const stage = (f) => h.quest(KEY).getStage(f.player);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const count = (f, id) => f.player.getInventory().getAmount(id);
const said = (lines, text) => lines.some((line) => line.includes(text));

function actor(t, { value = 0, items = [], tile = KHAZARD.by, robes = true, amulet = true, ring = true, done = true } = {}) {
  const f = h.actor(t, { at: tile, done: done ? ["fight_arena", "curse_of_the_empty_lord"] : [], stage: value });
  const equipment = f.player.getEquipment();
  const { Equipment, Item } = h.core;
  const wear = (slot, id) => equipment.setItem(slot, new Item(id, 1));
  if (robes) {
    wear(Equipment.HEAD_SLOT, I.GHOSTLY_HOOD);
    wear(Equipment.CAPE_SLOT, I.GHOSTLY_CLOAK);
    wear(Equipment.BODY_SLOT, I.GHOSTLY_ROBE);
    wear(Equipment.LEG_SLOT, I.GHOSTLY_ROBE_2);
    wear(Equipment.HANDS_SLOT, I.GHOSTLY_GLOVES);
    wear(Equipment.FEET_SLOT, I.GHOSTLY_BOOTS);
  }
  if (amulet) wear(Equipment.AMULET_SLOT, I.GHOSTSPEAK_AMULET);
  if (ring) wear(Equipment.RING_SLOT, I.RING_OF_VISIBILITY);
  h.PM.emitCustomEvent("equipment:changed", { player: f.player });
  for (const [id, amount] of items) f.player.getInventory().add(new h.core.Item(id, amount), false);
  return f;
}

/** Talks to a fresh spawn of `who` from where the player stands, continuing and answering menus. */
async function talk(f, who, picks = []) {
  const [x, y, z] = who.tile;
  f.player.moveTo(new h.core.Location(x, y - 1, z));
  h.ticks(f, 2);
  const npc = h.spawn(f, who.id, who.tile);
  const lines = await h.converse(f, () => h.talk(f, npc), picks);
  h.core.World.getNpcs().remove(npc);
  h.ticks(f, 1);
  return lines;
}

test("the ring of visibility shows Khazard and the scouts through their varbits", (t) => {
  const f = actor(t);
  assert.equal(varbit(f, VARBIT.khazard), 1);
  assert.equal(varbit(f, VARBIT.shadowRealm), 1);
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(-1, 0));
  h.PM.emitCustomEvent("equipment:changed", { player: f.player });
  assert.equal(varbit(f, VARBIT.khazard), 0);
});

test("Khazard turns away a player without the amulet or all of the robes", async (t) => {
  const bare = actor(t, { amulet: false });
  assert.ok(said(await talk(bare, KHAZARD), "Wooooo whooo wooo. Whoot!"));
  const solid = actor(t, { robes: false });
  assert.ok(said(await talk(solid, KHAZARD), "Your form is still solid."));
  assert.equal(stage(bare) + stage(solid), 0);
});

test("without Fight Arena the miniquest does not start", async (t) => {
  const f = actor(t, { done: false });
  await talk(f, KHAZARD);
  assert.equal(stage(f), 0);
  assert.match(String(f.messages.at(-1).text), /Fight Arena/);
});

test("the whole miniquest, as the capture plays it", async (t) => {
  const f = actor(t, { items: [[I.COINS, 100]] });

  const start = await talk(f, KHAZARD,
    ["I just have one of those faces.", "I'm a very trustworthy person."]);
  assert.ok(said(start, "It's a long story, and I do not have the time to tell it."), start.join("\n"));
  assert.equal(stage(f), 5);
  assert.equal(varbit(f, VARBIT.main), 5);

  const reminder = await talk(f, KHAZARD);
  assert.ok(said(reminder, "You goldfish!"), reminder.join("\n"));

  const bought = await talk(f, SEER, ["Bribe", "Here's the money."]);
  assert.ok(said(bought, "Give this note to Khazard"), bought.join("\n"));
  assert.equal(count(f, I.SIN_SEERS_NOTE), 1);
  assert.equal(count(f, I.COINS), 60);
  assert.equal(varbit(f, VARBIT.seer), 1);
  assert.equal(varbit(f, VARBIT.choice), 2);

  const again = await talk(f, SEER, ["I lost the note."]);
  assert.ok(said(again, "You already have one. Get on with you!"), again.join("\n"));
  assert.ok(again.some((line) => line.startsWith("MENU") && line.includes("I lost the note.|Yes, I should get to that.")),
    again.join("\n"));
  assert.ok(again.some((line) => !line.startsWith("MENU") && line.includes("I lost the note.")), again.join("\n"));
  f.player.getInventory().deleteNumber(I.SIN_SEERS_NOTE, 1);
  await talk(f, SEER, ["I lost the note."]);
  assert.equal(count(f, I.SIN_SEERS_NOTE), 1);

  const briefing = await talk(f, KHAZARD);
  assert.ok(said(briefing, "You can trust me to do it, sir!"), briefing.join("\n"));
  assert.equal(count(f, I.SIN_SEERS_NOTE), 0);
  assert.equal(varbit(f, VARBIT.seer), 2);
  assert.equal(stage(f), 15);

  const none = await talk(f, KHAZARD);
  assert.ok(said(none, "I haven't found any."), none.join("\n"));
  assert.ok(said(none, "One was to go to a jungle to the south."), none.join("\n"));

  const gnome = await talk(f, SCOUTS.gnome);
  assert.ok(said(gnome, "What news, skinbag?"), gnome.join("\n"));
  assert.ok(said(gnome, "That is all I have heard."), gnome.join("\n"));
  assert.ok(said(gnome, "I was ordered west."), gnome.join("\n"));
  assert.ok(!said(gnome, "plague in the west was revealed"), "Song of the Elves is not done");
  assert.ok(said(gnome, "The plague in the west grows worse."), gnome.join("\n"));
  assert.equal(varbit(f, VARBIT.scout1 + 1), 1);

  const toldAgain = await talk(f, SCOUTS.gnome);
  assert.ok(!said(toldAgain, "What news, skinbag?") && said(toldAgain, "I was ordered west."), toldAgain.join("\n"));

  const one = await talk(f, KHAZARD);
  assert.ok(said(one, "I've found one,"), one.join("\n"));
  assert.ok(!said(one, "land of the gnomes"), one.join("\n"));
  assert.ok(said(one, "Now go and finish the job."), one.join("\n"));

  await talk(f, SCOUTS.falador);
  await talk(f, SCOUTS.shantay);
  assert.equal(stage(f), 15);
  const last = await talk(f, SCOUTS.karamja);
  assert.ok(said(last, "Well, there's always something interesting going on here."), last.join("\n"));
  assert.ok(!said(last, "Any idea where the other scouts are?"), last.join("\n"));
  assert.ok(said(last, "Pavlov is the messenger."), last.join("\n"));
  assert.ok(!said(last, "Following dialogue"), last.join("\n"));
  assert.equal(stage(f), 20);
  for (let bit = 0; bit < 4; bit++) assert.equal(varbit(f, VARBIT.scout1 + bit), 1);
  assert.ok(said(await talk(f, SCOUTS.falador), "You must speak to General Khazard"));

  const leg = await talk(f, KHAZARD);
  assert.ok(said(leg, "Don't worry if you lose it"), leg.join("\n"));
  assert.ok(said(leg, "Ugh! A leg? That's revolting!"), leg.join("\n"));
  assert.equal(count(f, I.SEVERED_LEG), 1);
  assert.equal(stage(f), 25);

  f.player.getInventory().deleteNumber(I.SEVERED_LEG, 1);
  // No leg, no way in.
  f.player.moveTo(new h.core.Location(...CAVE_SIDE));
  h.ticks(f, 2);
  await h.clickObject(f, CRACK, CAVE_CRACK);
  assert.match(h.shown(f)?.text ?? "", /I'd better not go in without the leg/);
  await h.continueLine(f);
  await talk(f, KHAZARD, ["I lost the key to my reward."]);
  assert.equal(count(f, I.SEVERED_LEG), 1);

  await fightBouncer(t, f);

  const angry = await talk(f, KHAZARD);
  assert.ok(said(angry, "He was angry that you killed him."), angry.join("\n"));
  assert.ok(said(await talk(f, SCOUTS.shantay), "I must continue on my mission."));

  // The crack now leads to the guardian, who replaces a lost sword once.
  f.player.moveTo(new h.core.Location(...CAVE_SIDE));
  h.ticks(f, 2);
  await h.clickObject(f, CRACK, CAVE_CRACK);
  h.ticks(f, 2);
  assert.deepEqual(at(f), [1759, 4711, 0]);
  const kept = await talk(f, GHOST);
  assert.ok(said(kept, "You were well rewarded"), kept.join("\n"));
  assert.equal(count(f, I.SHADOW_SWORD), 1);
  f.player.getInventory().deleteNumber(I.SHADOW_SWORD, 1);
  const lost = await talk(f, GHOST);
  assert.ok(said(lost, "give you another"), lost.join("\n"));
  assert.equal(count(f, I.SHADOW_SWORD), 1);
});

test("teleporting away during the fade gives the controls back instead of pulling the player in", async (t) => {
  const f = actor(t, { value: 25, items: [[I.SEVERED_LEG, 1]] });
  f.player.moveTo(new h.core.Location(...CAVE_SIDE));
  h.ticks(f, 2);
  await h.clickObject(f, CRACK, CAVE_CRACK);
  await h.continueLine(f);
  await h.choose(f, "Yes");
  f.player.moveTo(new h.core.Location(...KHAZARD.by));
  h.ticks(f, 10);
  assert.deepEqual(at(f), KHAZARD.by);
  assert.ok(!f.player.getArea()?.getName?.().includes("generals-shadow"), "no scene");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(count(f, I.SEVERED_LEG), 1);
});

async function fightBouncer(t, f) {
  const { Skill, HitDamage, HitMask } = h.core;
  f.player.moveTo(new h.core.Location(...CAVE_SIDE));
  h.ticks(f, 2);
  await h.clickObject(f, CRACK, CAVE_CRACK);
  assert.equal(h.shown(f)?.text, "You have a bad feeling about crawling into the next cavern.");
  await h.continueLine(f);
  await h.choose(f, "Yes");
  h.ticks(f, 4);
  assert.notEqual(at(f)[0], 2617, "moved into the copy");
  assert.ok(f.player.getArea(), "in a private area");
  h.ticks(f, 4);
  assert.match(h.shown(f)?.text ?? "", /It's Bouncer, Khazard's hell hound\./);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /Khazard tricked me!/);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.ok(f.messages.some((m) => String(m.text).includes("An evil presence in the cave")));

  assert.equal(h.PM.emitPrayerDisabled(f.player, h.core.PrayerHandler.PROTECT_FROM_MELEE)?.message,
    "An evil presence in the cave prevents your prayers from being heard.");

  const area = f.player.getArea();
  const bouncer = [...h.core.World.getNpcs()].find((npc) => npc && npc.getId() === 3509 && npc.getPrivateArea() === area);
  assert.ok(bouncer, "Bouncer is in the room");
  assert.equal(bouncer.getHitpoints(), 120);

  assert.notEqual(area.canTeleport(f.player), false, "the fight can be left by teleport");

  // An oversized hit stops him at 10 and starts the finisher.
  const xp = f.player.getSkillManager().getExperience(Skill.SLAYER);
  const part = new HitDamage(200, HitMask.RED);
  const hit = {
    getHits: () => [part],
    getAttacker: () => f.player,
    getTotalDamage: () => part.getDamage(),
    updateTotalDamage() {},
  };
  bouncer.manipulateHit(hit);
  assert.equal(part.getDamage(), 110);
  bouncer.setHitpoints(10);
  h.ticks(f, 5);
  assert.ok(f.messages.some((m) => String(m.text).includes("You grab the severed leg")), "the leg is thrown");
  assert.equal(area.canTeleport(f.player), false, "not out of the finisher");
  h.ticks(f, 6);
  assert.equal(count(f, I.SEVERED_LEG), 0);
  h.ticks(f, 8);
  assert.equal(stage(f), 30);
  assert.equal(count(f, I.SHADOW_SWORD), 1);
  assert.equal(f.player.getSkillManager().getExperience(Skill.SLAYER) > xp, true);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), OBJECTBOX);
  await h.continueLine(f);

  // The crack in the copy leads back to the Goblin Cave.
  const crack = f.player.getArea();
  assert.ok(crack, "still in the copy until the player leaves");
  const base = f.player.getLocation();
  const inside = [base.getX() - 1761 + 1759, base.getY() - 4706 + 4712];
  await h.clickObject(f, CRACK, inside);
  h.ticks(f, 8);
  assert.deepEqual(at(f), CAVE_SIDE);
}
