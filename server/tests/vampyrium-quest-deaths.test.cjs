// Run after `yarn build`: node --test tests/vampyrium-quest-deaths.test.cjs
//
// Deaths in Vampyrium during The Blood Moon Rises (rsprox 239/4288; Wiki: The Blood Moon Rises, "Supplies and death
// mechanics"). Real death task, quest plugin, player, cache and map. No client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const openDeathScreen = require("./helpers/death-screen.cjs");

const Q = "quest.the_blood_moon_rises.";
const GROUP = "2633,7827,0", HALL = "3168,7837,1";
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };
const died = [];

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2322, 7370], [2600, 7850], [2633, 7827], [2527, 7838], [2710, 7840], [3168, 7837], [3168, 7857], [2975, 7687], [2987, 7699], [2960, 7820], [2991, 7828], [3222, 3218], [2976, 7452], [3541, 3257]], { definitions: true });
  const { PM } = h;
  const emit = PM.emitCustomEvent.bind(PM);
  PM.emitCustomEvent = (key, event) => { if (key === "player:died") died.push(event); return emit(key, event); };
});
after(() => h.teardown());

/** A player with a few items in the pack and one worn. */
function actor(t, tile, stage, attributes = {}) {
  const { ItemIdentifiers: I, Item, Equipment } = h.core;
  const f = h.actor(t, { at: tile, stage, attributes, items: [I.RUNE_PLATEBODY, I.SHARK, I.SHARK, I.DRAGON_DAGGER, I.ABYSSAL_WHIP] });
  f.player.getEquipment().setItem(Equipment.HEAD_SLOT, new Item(I.RUNE_FULL_HELM, 1));
  h.ticks(f, 3);
  return f;
}
const held = (f) => [f.player.getInventory(), f.player.getEquipment()].map((c) => c.getItems().map((i) => i.getId()).join());
function die(f) {
  died.length = 0;
  f.player.setHitpoints(0);
  f.player.appendDeath();
  const from = f.tick;
  h.ticks(f, 8);
  return f.messages.filter((m) => m.tick >= from && /dead|grave/i.test(m.text)).map((m) => m.text);
}

test("a death in the quest's Vampyrium keeps every item, wakes at the checkpoint and counts for a Hardcore", async (t) => {
  for (const [name, tile, stage, attributes, checkpoint] of [
    ["the castle", [2330, 7365, 0], 40, { [`${Q}castle-room`]: 1, [`${Q}castle-floor`]: 1, [`${Q}castle-native-stage`]: 76 }, "2322,7370,0"],
    ["the hunt", [2600, 7850, 0], 45, { [`${Q}blood-hunt`]: { nativeStage: 86 } }, GROUP],
    ["the palace hall", [3168, 7850, 1], 70, { [`${Q}siege-defence`]: { phase: "breach", integrity: 0 } }, HALL],
    ["the bridge", [2975, 7687, 0], 70, { [`${Q}siege-defence`]: { phase: "bridge", integrity: 80, shots: 1 } }, "3168,7859,1"],
  ]) {
    const f = actor(t, tile, stage, attributes);
    const before = held(f);
    assert.equal(openDeathScreen(h.PM, f.player).message, "", `${name}: not called a safe area, since a Hardcore Ironman loses the status`);
    f.player.getPacketSender().sendInterfaceRemoval();
    assert.deepEqual(die(f), ["Oh dear, you are dead!"], name);
    assert.equal(at(f), checkpoint, name);
    assert.deepEqual(held(f), before, `${name}: the items`);
    assert.equal(h.stage(f), stage, name);
    assert.deepEqual(died.map((d) => [d.itemsLost, d.dangerous]), [[false, true]], name);
  }
});

test("a death in the first fight ends it", async (t) => {
  const f = actor(t, [2633, 7827, 0], 50, { [`${Q}blood-hunt`]: { nativeStage: 88, drawbridgeRepaired: true } });
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "sw9z49" });
  h.ticks(f, 1);
  const boss = f.player.getAttribute(`${Q}first-blood-area`);
  assert.ok(boss, "the fight is on");
  const before = held(f);
  die(f);
  assert.equal(at(f), GROUP);
  assert.deepEqual(held(f), before);
  assert.ok(!f.player.getAttribute(`${Q}first-blood-area`));
  assert.equal(f.player.getAttribute(`${Q}blood-hunt`).nativeStage, 86);
});

test("a death to the Wyrd wakes the player outside the old lab, and its entrance starts the fight again", async (t) => {
  const f = actor(t, [3541, 3257, 0], 80, { [`${Q}theatre-native-stage`]: 142 });
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "4G5OZg" });
  const before = held(f);
  for (let round = 0; round < 2; round++) {
    const area = f.player.getAttribute(`${Q}wyrd-area`);
    assert.ok(area && area.isDestroyed() !== true, `round ${round}: the fight is on`);
    assert.deepEqual(die(f), ["Oh dear, you are dead!"]);
    assert.equal(at(f), "3541,3257,0");
    assert.deepEqual(held(f), before);
    assert.deepEqual(died.map((d) => [d.itemsLost, d.dangerous]), [[false, true]]);
    assert.equal(h.stage(f), 90);
    assert.ok(!f.player.getAttribute(`${Q}wyrd-area`));
    await h.dispatch(f, { type: "object_option", id: 61254, x: 3543, y: 3257, clickType: 1 });
    h.ticks(f, 8);
    // The fight starts again with a new Wyrd. It breaks free with no game message on live (rsprox 239/4288 tick 27784).
    const fight = f.player.getAttribute(`${Q}wyrd-area`);
    const wyrd = fight && h.core.World.getNpcs().search((n) => n.getId() === h.core.NpcIdentifiers.WYRD_8 && n.getArea?.() === fight);
    assert.ok(fight && fight.isDestroyed() !== true && wyrd?.getOwner?.() === f.player, "the Wyrd attacks again");
  }
  die(f);
  const ivan = h.core.World.getNpcs().search((n) => n.getId() === 15851 && n.getOwner() === f.player);
  await h.talk(f, ivan);
  assert.equal(h.shown(f)?.text, `Is everything okay in there, ${f.player.getUsername()}?`);
});

test("a death to Lowerniel in the hall lets the player start the fight again", async (t) => {
  const f = actor(t, [3168, 7840, 1], 70, { [`${Q}siege-defence`]: { phase: "breach", integrity: 0 } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  for (let round = 0; round < 2; round++) {
    await h.clickObject(f, h.core.ObjectIdentifiers.BARRICADE_61, [3167, 7844]);
    const area = f.player.getAttribute(`${Q}siege-drakan-area`);
    assert.ok(area && area.isDestroyed() !== true, `round ${round}: the fight is on`);
    die(f);
    assert.equal(at(f), HALL);
    assert.ok(!f.player.getAttribute(`${Q}siege-drakan-area`));
  }
});

/** A login starts the talk again; it goes on for `lines` lines. */
async function talkingAt(t, tile, stage, attributes, lines) {
  const f = actor(t, tile, stage, attributes);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 1);
  for (let i = 0; i < lines; i++) await h.continueLine(f);
  assert.ok(h.shown(f), `line ${lines}`);
  return f;
}

test("a death on any line after the first fight wakes the player where the story goes on: the talk, then the forest's camp", async (t) => {
  const lines = ["Now's our chance! Let's get out of here!", "Where do we go?!", "Deeper into the forest! Quick!", "Ivan?", "Veliaf?"];
  for (const [i, line] of lines.entries()) {
    const f = await talkingAt(t, [2633, 7827, 0], 50, { [`${Q}blood-hunt`]: { nativeStage: 90, drawbridgeRepaired: true, firstBloodThresholdReached: true } }, i);
    assert.equal(h.shown(f).text, line);
    die(f);
    const forest = f.player.getAttribute(`${Q}sotfa-forest`);
    if (i < 3) {
      assert.equal(h.shown(f)?.text, lines[0], line);
    } else {
      assert.equal(h.shown(f), null, line);
      assert.equal(forest?.section, 0, line);
      assert.ok(f.player.getPrivateArea(), `${line} the forest is open`);
    }
  }
});

test("a death during a talk that has no other way back starts it again", async (t) => {
  const ambush = { nativeStage: 96, drawbridgeRepaired: true, firstBloodThresholdReached: true, firstBloodDefeated: true };
  for (const [name, tile, stage, attributes, lines, secondHalf] of [
    ["the ambush's last line", [2991, 7828, 0], 50, { [`${Q}blood-hunt`]: ambush }, 18],
    ["the mysterious woman", [3168, 7859, 1], 60, {}, 2],
    // She has led the player into the palace: it goes on there, from Sugadinti's first line.
    ["Sugadinti in the hall", [3168, 7859, 1], 60, {}, 18, "And so we properly meet at last. Greetings, my child. I'm glad to see you are safe."],
  ]) {
    const first = h.shown(await talkingAt(t, tile, stage, attributes, 0)).text;
    const f = await talkingAt(t, tile, stage, attributes, lines);
    assert.notEqual(h.shown(f).text, first);
    die(f);
    assert.equal(h.shown(f)?.text, secondHalf ?? first, name);
    if (secondHalf) assert.equal(at(f), "3168,7830,1", name);
    assert.equal(h.stage(f), stage, name);
  }
});

test("after the quest a death in Vampyrium leaves a grave there and wakes by the portal, whatever the respawn point", async (t) => {
  const RespawnPoints = require("../plugins/world/RespawnPoints.plugin")._test;
  for (const point of [null, "falador"]) {
    const f = actor(t, [2600, 7850, 0], 110);
    h.PM.emitCustomEvent("gravestones:met-death", { player: f.player }); // the first grave ever leads to Death's Office
    if (point) f.player.setAttribute(RespawnPoints.POINT_ATTRIBUTE, point);
    const messages = die(f);
    assert.equal(messages[0], "Oh dear, you are dead!");
    assert.match(messages[1] ?? "", /gravestone, near where you died/);
    assert.equal(died[0].itemsLost, true);
    assert.equal(at(f), "2529,7837,0", String(point));
    const crystal = { player: f.player, killer: null, escape: true, handled: false };
    h.PM.emitCustomEvent("player:respawn", crystal);
    assert.equal(crystal.handled, point !== null, "an escape crystal still leads to their own respawn point");

    f.player.moveTo(new h.core.Location(3222, 3218, 0));
    const home = RespawnPoints.locationOf(f.player);
    die(f);
    assert.equal(at(f), [home.getX(), home.getY(), home.getZ()].join(), "elsewhere their own respawn point stands");
  }
});

test("elsewhere and to another player, a death during the quest is an ordinary one", async (t) => {
  const away = actor(t, [3222, 3218, 0], 45);
  die(away);
  assert.equal(died[0].itemsLost, true);
  assert.equal(at(away).split(",")[1] < 4000, true);
  const f = actor(t, [2600, 7850, 0], 45, { [`${Q}blood-hunt`]: { nativeStage: 86 } });
  const killer = actor(t, [2601, 7850, 0], 45);
  assert.equal(h.PM.emitShouldDropItemsOnDeath(f.player, killer.player), null);
});
