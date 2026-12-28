// Run after `yarn build`: node --test tests/blood-moon-bridge-gear.test.cjs
//
// The Blood Moon Rises, the bridge defence: the player's own weapon, shield and ammunition make way for the silvthrill
// ballista and javelins, and come back exactly once however the defence ends (the end, a death, a teleport, a logout,
// a server crash's next login), with their metadata; no ballista or javelin stays with the player anywhere.
// Real quest plugin, Player, cache, map, PlayerSave and its file format.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const SIEGE = `${Q}siege-defence`;
const PALACE_DOOR = [3167, 7860, 1];
const LENT = [33800, 33801]; // silvthrill ballista, silvthrill javelin
const WHIP = 4151, KITE = 1201, ARROWS = 892;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3167, 7860], [2975, 7682], [3168, 7855], [3222, 3218]], { definitions: true });
});
after(() => h.teardown());

const PREP = { introComplete: true, stewFed: true, safalaanAnswered: true, preparationsDiscussed: true, flail: true, stakes: true,
  stakesConversationComplete: true, veliafFirstTalkComplete: true, vanesculaTalkComplete: true, veliafFollowupComplete: true, sugadintiReady: true };

function armed(t, { fullPack = false } = {}) {
  const { Item, Equipment: E, ItemIdentifiers: I } = h.core;
  const f = h.actor(t, { at: [3168, 7858, 1], stage: 70, items: [I.HALLOWED_FLAIL, I.BLISTERWOOD_STAKE], attributes: { [`${Q}preparations`]: PREP } });
  const eq = f.player.getEquipment();
  eq.setItem(E.WEAPON_SLOT, new Item(WHIP, 1, { charges: 77 }));
  eq.setItem(E.SHIELD_SLOT, new Item(KITE, 1));
  eq.setItem(E.AMMUNITION_SLOT, new Item(ARROWS, 100));
  if (fullPack) while (!f.player.getInventory().isFull()) f.player.getInventory().add(new Item(I.SHARK, 1), false);
  h.ticks(f, 1);
  enter(f);
  assert.equal(eq.getItems()[E.WEAPON_SLOT].getId(), LENT[0], "the ballista is wielded");
  h.ticks(f, 2);
  return f;
}

function enter(f) {
  const { Location, MapObjects, ObjectDefinition, ObjectIdentifiers: O } = h.core;
  const [x, y, z] = PALACE_DOOR;
  const object = MapObjects.getObjectsAt(new Location(x, y, z), null).find((o) => o.getId() === O.DOORS_46);
  h.PM.emitObjectInteraction({ player: f.player, object, objectId: O.DOORS_46, definition: ObjectDefinition.forPlayer(O.DOORS_46, f.player),
    location: { x, y, z }, option: "Enter", clickType: 1, handled: false });
}

/** Every ballista and javelin the player has: worn, carried or banked. */
function lent(f) {
  const containers = [f.player.getEquipment(), f.player.getInventory(), ...f.player.getBanks()].filter(Boolean);
  return LENT.reduce((sum, id) => sum + containers.reduce((n, c) => n + c.getAmount(id), 0), 0);
}
/** How many of each own item the player has anywhere, and the weapon's charges. */
function own(f) {
  const containers = [f.player.getEquipment(), f.player.getInventory(), ...f.player.getBanks()].filter(Boolean);
  const count = (id) => containers.reduce((n, c) => n + c.getAmount(id), 0);
  const { Equipment: E } = h.core;
  const worn = f.player.getEquipment().getItems();
  return { whip: count(WHIP), kite: count(KITE), arrows: count(ARROWS), charges: worn[E.WEAPON_SLOT]?.getMetaValue?.("charges"),
    slots: [worn[E.WEAPON_SLOT].getId(), worn[E.SHIELD_SLOT].getId(), worn[E.AMMUNITION_SLOT].getId()] };
}
const BACK = { whip: 1, kite: 1, arrows: 100, charges: 77, slots: [WHIP, KITE, ARROWS] };

function ends(f) {
  const state = f.player.getAttribute(SIEGE);
  state.shots = 3; state.hp = state.hp.map(() => 0);
  h.ticks(f, 2);
  assert.equal(f.player.getAttribute(SIEGE).phase, "fall-back");
}

/** The player's save, read back from its file format by a new login, without a logout first (the server stopped). */
function crash(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const save = codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
  const next = h.actor(t, { at: [3222, 3218, 0], done: [] });
  save.applyToPlayer(next.player);
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  h.ticks(next, 2);
  return next;
}

test("bridge gear: the end gives the own gear back once, with its charges, a full pack or not", (t) => {
  for (const fullPack of [false, true]) {
    const f = armed(t, { fullPack });
    ends(f);
    assert.deepEqual(own(f), BACK, `full pack ${fullPack}`);
    assert.equal(lent(f), 0, "no ballista or javelin stays");
  }
});

test("bridge gear: failing and starting again keeps the first record, so the gear still comes back once", (t) => {
  const f = armed(t);
  const state = f.player.getAttribute(SIEGE);
  state.shots = 0; state.hp = state.hp.map((hp, i) => (i ? 40 : 0));
  h.ticks(f, 2);
  assert.equal(f.player.getAttribute(SIEGE).integrity, 640, "the defence started again");
  assert.equal(f.player.getAttribute(SIEGE).worn.length, 3, "with the own gear still on record");
  ends(f);
  assert.deepEqual(own(f), BACK);
  assert.equal(lent(f), 0);
});

test("bridge gear: a crash mid-defence loads the own gear back at login, and the next defence does not lose it", (t) => {
  const f = armed(t);
  const next = crash(t, f);
  assert.equal(lent(next), 0, "the ballista and javelins are gone at login");
  assert.deepEqual(own(next), BACK, "the weapon, shield and arrows are worn again");
  assert.equal(next.player.getAttribute(SIEGE)?.worn, undefined, "the record is spent");
  next.player.moveTo(new h.core.Location(3168, 7858, 1));
  h.ticks(next, 1);
  enter(next);
  h.ticks(next, 2);
  assert.equal(lent(next), 2001, "armed again");
  ends(next);
  assert.deepEqual(own(next), BACK, "and the gear comes back again, not lost to the second arming");
  assert.equal(lent(next), 0);
});

test("bridge gear: the three slots cannot change during the defence, and stray javelins are taken back", (t) => {
  const { Item, Equipment: E } = h.core;
  const f = armed(t);
  f.player.getInventory().add(new Item(KITE + 2, 1), false); // a second shield in the pack
  assert.equal(h.PM.emitCanEquip(f.player, E.SHIELD_SLOT, new Item(KITE + 2, 1)), false, "no shield goes on");
  assert.equal(h.PM.emitCanEquip(f.player, E.WEAPON_SLOT, new Item(WHIP, 1)), false, "no weapon goes on");
  assert.equal(h.PM.emitCanUnequip(f.player, E.WEAPON_SLOT, f.player.getEquipment().getItems()[E.WEAPON_SLOT]), false, "the ballista stays on");
  assert.equal(h.PM.emitCanUnequip(f.player, E.AMMUNITION_SLOT, f.player.getEquipment().getItems()[E.AMMUNITION_SLOT]), false);
  f.player.getInventory().add(new Item(LENT[1], 5), false);
  f.player.getBank(0).add(new Item(LENT[0], 1), false);
  ends(f);
  assert.deepEqual(own(f), BACK);
  assert.equal(f.player.getInventory().getAmount(KITE + 2), 1, "the pack's own shield is untouched");
  assert.equal(lent(f), 0, "javelins in the pack and a ballista in the bank are taken back too");
  assert.equal(h.PM.emitCanEquip(f.player, E.SHIELD_SLOT, new Item(KITE + 2, 1)), null, "after the defence the slots are free again");
});

test("bridge gear: a shot spends one javelin and drops none on the floor (rsprox 239/4288 ticks 23549-23714)", (t) => {
  const { Equipment: E } = h.core;
  const f = armed(t);
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const landed = [];
  t.mock.method(ItemOnGroundManager, "registerFiredAmmo", (player, item) => { landed.push(item.getId()); return null; });
  for (let i = 0; i < 20; i++) CombatFactory.decrementAmmo(f.player, f.player.getLocation(), 1);
  h.ticks(f, 3);
  assert.equal(f.player.getEquipment().getItems()[E.AMMUNITION_SLOT].getAmount(), 1980);
  assert.deepEqual(landed, [], "no javelin lands");
});

test("bridge gear: a death, a teleport out or a logout give the own gear back once", (t) => {
  const { Location } = h.core;
  const ways = {
    death(f) { f.player.setHitpoints(0); f.player.appendDeath(); h.ticks(f, 10); return f; },
    teleport(f) { f.player.moveTo(new Location(3222, 3218, 0)); h.PM.emitCustomEvent("teleport:landed", { player: f.player }); h.ticks(f, 2); return f; },
    logout(f) { f.player.onLogout(); return f; },
  };
  for (const [name, leave] of Object.entries(ways)) {
    const f = leave(armed(t));
    assert.equal(lent(f), 0, `${name}: no ballista or javelin stays`);
    assert.deepEqual(own(f), BACK, `${name}: the own gear is back, once`);
    assert.equal(f.player.getAttribute(SIEGE)?.worn, undefined, `${name}: the record is spent`);
  }
});

test("bridge: song 872 plays through the defence (rsprox 239/4288 tick 23536)", (t) => {
  const f = armed(t);
  assert.equal(f.player.getArea().getMusicTrack(f.player), 872);
});

test("bridge: a portal shot down closes once, the tick after the hit (rsprox 239/4288 ticks 23549-23555)", (t) => {
  const { World } = h.core;
  const f = armed(t);
  const area = f.player.getArea();
  const [portal] = area.cast;
  const { HitQueue } = require("../dist/game/content/combat/hit/HitQueue");
  const sender = f.player.getPacketSender(), combat = f.player.getCombat();
  const closing = [], sounds = [];
  let hitAt = null;
  const animate = portal.performAnimation.bind(portal), sound = sender.sendSoundEffect;
  portal.performAnimation = (animation) => { closing.push([f.tick - hitAt, animation.getId()]); return animate(animation); };
  sender.sendSoundEffect = function (id, ...rest) {
    if (id === 11653) sounds.push(f.tick - hitAt);
    return sound.call(this, id, ...rest);
  };
  combat.attack(portal);
  for (let i = 0; i < 40 && portal.isRegistered() && area.cast.has(portal); i++) {
    h.tick(f);
    combat.preMovementProcess();
    f.player.getMovementQueue().processEntityPursuit();
    combat.postMovementProcess();
    HitQueue.processAll(World.getProcessCycle());
    if (hitAt === null && portal.getHitpoints() <= 0) hitAt = f.tick;
  }
  assert.notEqual(hitAt, null, "one javelin closes it");
  assert.ok(!area.cast.has(portal), "the portal is gone");
  assert.deepEqual(closing, [[1, 14175]], "one closing animation");
  assert.deepEqual(sounds, [1], "one closing sound");
  assert.equal(f.player.getAttribute(SIEGE).shots, 1);
});
