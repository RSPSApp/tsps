// Run after `yarn build`: node --test tests/dt2-chapters.test.cjs
// Desert Treasure II's four chapters: graves of deaths in the quest's private rooms, the scene at the Stranglewood ruins and
// Kasonde there, the Scar's guardian, water and smoke, and Lassar's sanity. Clicks are packets through the harness's client and
// every tick is the whole World.process, on the real map and with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let I;
const CHAPTERS = 7;
const dt2 = (name) => `desert-treasure-ii:${name}`;
const attributes = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [dt2(key), value]));

before(async () => {
  h.key = "desert_treasure_ii";
  await h.setup([[1174, 3427], [1192, 3404], [1194, 3452], [1184, 9761], [2912, 6341], [3411, 9813], [3610, 9473], [3089, 3469],
    [2012, 6435], [2063, 6435], [1789, 6405], [1750, 6440], [1700, 6440], [1880, 6437], [1910, 6437], [2334, 6420]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

/** Whole server ticks, the client's queued packets first. */
function world(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    f.connection.processTurnPackets();
    h.core.World.process();
  }
}
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  world(f);
}
const click = (f, id, x, y, clickType = 1) => send(f, { type: "object_option", id, x, y, clickType });
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const local = (f, area) => [at(f)[0] - area.getBaseX(), at(f)[1] - area.getBaseY()];
const areaOf = (f, name) => f.player.getAttribute(dt2(name));
/** In that copy of the map. Not assert.equal: printing two areas takes minutes. */
const inside = (f, area) => assert.ok(area && f.player.getPrivateArea() === area, `in the copy (${area?.getName()}), at ${at(f)}`);
const said = (f, text) => f.messages.filter((message) => message.text === text).length;
const place = (f, [x, y, z = 0]) => {
  f.player.getMovementQueue().reset();
  f.player.moveTo(new h.core.Location(x, y, z));
  f.player.needsPlacement = false;
  world(f, 2);
};
/** A player as the login leaves them: chapters open, 99 hitpoints. */
function login(t, tile, values, { stage = CHAPTERS, items = [] } = {}) {
  const f = h.actor(t, { stage, at: tile, done: [], items, attributes: attributes(values) });
  const skills = f.player.getSkillManager(), { HITPOINTS } = h.core.Skill;
  skills.setMaxLevels(HITPOINTS, 99);
  skills.setCurrentLevel(HITPOINTS, 99, false);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  world(f, 2);
  return f;
}
const hitpoints = (f) => f.player.getHitpoints();
const heal = (f) => f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 99, false);

// ---------------------------------------------------------------- 19: graves

/** Dies where they stand, of a hit that kills, with something in the pack to lose. */
function die(f) {
  f.player.setAttribute("gravestones:met-death", true);
  f.player.getInventory().add(new h.core.Item(I.COINS, 5000), false);
  f.player.getInventory().add(new h.core.Item(I.LOBSTER, 1), false);
  for (const id of [I.DRAGON_DAGGER, I.RUNE_SCIMITAR, I.RUNE_PLATEBODY, I.RUNE_PLATELEGS, I.BRONZE_DAGGER]) f.player.getInventory().add(new h.core.Item(id, 1), false);
  f.player.getCombat().getHitQueue().addPendingDamage([new h.core.HitDamage(200, h.core.HitMask.RED)]);
  world(f, 14);
  const state = { player: f.player };
  h.PM.emitCustomEvent("gravestones:state", state);
  assert.ok(state.grave, "the death left a grave");
  return [state.grave.location.x, state.grave.location.y, state.grave.location.z];
}
/** What each private room lets out to, as leaving or logging out does. */
const ROOMS = {
  "the Stranglewood temple": { from: [1174, 3427, 0], values: { "city-entered": true, "vardorvis-progress": 12, "stranglewood-herb-taken": true, "stranglewood-berries-taken": true },
    items: () => [I.KORBAL_HERB, I.ARGIAN_BERRIES], enter: [48723, 1174, 3428], area: "stranglewood-temple", grave: [1174, 3427, 0] },
  "Kasonde's hideout": { from: [1191, 3410, 0], values: { "city-entered": true, "vardorvis-progress": 7 }, enter: [48722, 1191, 3411], area: "stranglewood-hideout", grave: [1193, 3405, 0] },
  "the war room": { stage: 6, from: [3411, 9812, 0], values: {}, enter: [49510, 3411, 9811], area: "war-room", grave: [3411, 9813, 0] },
  "the Scar's camp": { from: [3610, 9473, 0], values: { "scar-guardian-accepted": true, "scar-demons-defeated": true, "scar-boat-tried": true }, area: "scar-area", grave: [3610, 9473, 0] },
  "the Scar's second passage": { from: [3610, 9473, 0], values: { "scar-maze-two-entered": true }, area: "scar-maze-two", grave: [3610, 9473, 0] },
};
for (const [name, room] of Object.entries(ROOMS)) {
  test(`a death in ${name} leaves its grave outside`, async (t) => {
    const f = login(t, room.from, room.values, { stage: room.stage, items: room.items?.() });
    if (room.enter) {
      await click(f, ...room.enter);
      world(f, 10);
    }
    const area = areaOf(f, room.area);
    inside(f, area);
    // On that tile or, with somebody standing there, the nearest free one.
    const [x, y, z] = die(f);
    assert.ok(Math.max(Math.abs(x - room.grave[0]), Math.abs(y - room.grave[1])) <= 2 && z === room.grave[2], `${[x, y, z]}`);
  });
}

// ---------------------------------------------------------------- 27, 26, 28: the Scar

const PASSAGE = { two: { area: "scar-maze-two", values: { "scar-maze-two-entered": true, "scar-axon-room-complete": true, "scar-persten-talked": true, "scar-persten-room1-talked": true } },
  three: { area: "scar-maze-three", values: { "scar-maze-three-active": true, "scar-persten-talked": true, "scar-persten-room1-talked": true, "scar-persten-room2-talked": true } } };
const enterPassage = (t, which, values = {}) => {
  const f = login(t, [3610, 9473, 0], { "scar-guardian-accepted": true, ...PASSAGE[which].values, ...values });
  const area = areaOf(f, PASSAGE[which].area);
  inside(f, area);
  return { f, area };
};
/** From the Temple of the Eye, by the talk a player who has been in the Scar gets. */
async function guardianLetsIn(f) {
  place(f, [3089, 3469]);
  place(f, [3610, 9473]);
  const guardian = h.spawn(f, 12383, [3610, 9476, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: guardian.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 10 && !h.shown(f); i++) world(f);
  assert.equal(h.shown(f)?.text, "Human... you survived the Scar?");
  for (let i = 0; i < 60 && f.player.getPrivateArea() == null; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, "Yes.");
    else if (h.shown(f)) await nextLine(f);
    world(f);
  }
  inside(f, areaOf(f, "scar-area"));
}
const LUNGS = "Your lungs feel the effects of the smoke.";
const wearMask = (f) => f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(I.FACEMASK, 1));

for (const [which, room, water, outOfAir] of [
  ["two", { door: [49411, 86, 20], camp: [49207, 47, 27], from: [86, 19], inside: [86, 22], corridor: [86, 19] }, "scar-nerve-room-two-active", "You run out of air and are forced back to the entrance."],
  ["three", { door: [49410, 41, 36], camp: [49208, 51, 34], from: [40, 36], inside: [43, 36], corridor: [40, 36] }, "scar-memory-underwater", "You run out of air and are forced back to the passage entrance."],
]) {
  test(`the Scar, passage ${which}: whoever teleports out of the flooded room does not drown on the next visit`, async (t) => {
    const { f, area } = enterPassage(t, which);
    wearMask(f);
    place(f, [area.getBaseX() + room.from[0], area.getBaseY() + room.from[1]]);
    await click(f, room.door[0], area.getBaseX() + room.door[1], area.getBaseY() + room.door[2]);
    world(f, 6);
    assert.deepEqual([local(f, area), f.player.getAttribute(dt2(water))], [room.inside, true], "under water");
    world(f, 20);
    place(f, [3089, 3469]);
    assert.equal(!!f.player.getAttribute(dt2(water)), false, "out of the water");
    await guardianLetsIn(f);
    const camp = areaOf(f, "scar-area"), [id, x, y] = room.camp;
    place(f, [camp.getBaseX() + x, camp.getBaseY() + y - 1]);
    await click(f, id, camp.getBaseX() + x, camp.getBaseY() + y);
    for (let i = 0; i < 12 && f.player.getPrivateArea() === camp; i++) {
      if (h.shown(f)?.who === "menu") await h.choose(f, "I'll be alright.");
      else if (h.shown(f)) await nextLine(f);
      world(f);
    }
    const again = areaOf(f, PASSAGE[which].area);
    inside(f, again);
    place(f, [again.getBaseX() + room.corridor[0], again.getBaseY() + room.corridor[1]]);
    const here = at(f);
    world(f, 120);
    assert.equal(said(f, outOfAir), 0);
    assert.deepEqual(at(f), here, "left where they stood");
  });
}

/** The ticks after the landing on which the line comes, and what each takes on the tick after it. */
function breathe(f, ticks) {
  const lines = [];
  for (let i = 0; i < ticks; i++) {
    heal(f);
    const heard = said(f, LUNGS);
    world(f);
    if (said(f, LUNGS) === heard) continue;
    assert.equal(hitpoints(f), 99, "the line's own tick hurts nobody");
    const tick = f.tick;
    world(f); i++;
    lines.push([tick, 99 - hitpoints(f)]);
  }
  return lines;
}
for (const [which, spot, masked] of [["two", [86, 10], 0], ["three", [24, 37], 2]]) {
  test(`the Scar, passage ${which}: its smoke takes 10 every 50 ticks from a bare face and ${masked} through a mask`, (t) => {
    const { f, area } = enterPassage(t, which);
    const bare = breathe(f, 160);
    assert.deepEqual(bare.map(([, damage]) => damage), [10, 10, 10]);
    assert.deepEqual(bare.map(([tick]) => tick - bare[0][0]), [0, 50, 100]);
    wearMask(f);
    assert.deepEqual(breathe(f, 150).map(([, damage]) => damage), masked ? [masked, masked, masked] : []);
    assert.ok(area);
  });
}
test("the Scar: the puzzle rooms hold no smoke, and the count runs on through them", (t) => {
  for (const [which, inside, outside] of [["two", [40, 45], [36, 59]], ["three", [50, 36], [24, 37]]]) {
    const { f, area } = enterPassage(t, which);
    place(f, [area.getBaseX() + inside[0], area.getBaseY() + inside[1]]);
    assert.deepEqual(breathe(f, 110), [], `passage ${which}`);
    place(f, [area.getBaseX() + outside[0], area.getBaseY() + outside[1]]);
    assert.deepEqual(breathe(f, 60).map(([, damage]) => damage), [10], `passage ${which}, back outside`);
  }
});

test("the Catalytic Guardian knows a player who teleported out of the Scar", async (t) => {
  const f = login(t, [3610, 9473, 0], { "scar-guardian-accepted": true, "scar-demons-defeated": true, "scar-boat-tried": true });
  assert.ok(f.player.getPrivateArea(), "in the camp");
  await guardianLetsIn(f);
});

const PERSTEN = { hello: "Welcome to my little home away from home.", plan: "Two are blocked right now, but I'll get that sorted", again: "Any luck with those ships yet?" };
const inCamp = (t, values = {}) => login(t, [3610, 9473, 0], { "scar-guardian-accepted": true, "scar-demons-defeated": true, "scar-boat-tried": true, ...values });
async function talkToPersten(f) {
  const camp = areaOf(f, "scar-area");
  place(f, [camp.getBaseX() + 51, camp.getBaseY() + 42]); // where the scene at the boat leaves the player, beside her
  const persten = [...h.core.World.getNpcs()].find((npc) => npc?.getId() === h.core.NpcIdentifiers.WIZARD_PERSTEN_5 && npc.getOwner?.() === f.player);
  assert.ok(persten, "she is in her camp");
  await f.connection.dispatch([{ type: "npc_option", index: persten.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 12 && !h.shown(f); i++) world(f);
  return h.shown(f)?.text ?? "";
}
/** Clicks through her talk until she has told the plan. */
async function hearThePlan(f) {
  for (let i = 0; i < 60 && !h.shown(f)?.text?.startsWith(PERSTEN.plan); i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, h.shown(f).text.split("|").at(-1));
    else await nextLine(f);
  }
  assert.ok(h.shown(f)?.text?.startsWith(PERSTEN.plan), `the plan, not "${h.shown(f)?.text}"`);
}
const closeTalk = {
  Escape: (f) => send(f, { type: "interface_close" }),
  "a step away": (f) => send(f, { type: "move", worldX: at(f)[0] + 1, worldY: at(f)[1], modifierFlags: 0, run: false }),
};

test("Persten's first talk in the Scar, closed early, starts over until she has told the plan", async (t) => {
  for (const [how, close] of Object.entries(closeTalk)) for (const lines of [0, 1, 6, 20]) {
    const f = inCamp(t), what = `${how} after ${lines} lines`;
    for (let visit = 0; visit < 2; visit++) {
      assert.ok((await talkToPersten(f)).startsWith(PERSTEN.hello), `${what}, visit ${visit}`);
      for (let i = 0; i < lines; i++) await nextLine(f);
      assert.ok(!f.player.getAttribute(dt2("scar-persten-talked")), `${what}: no plan yet`);
      await close(f);
      world(f, 2);
      assert.equal(h.shown(f), null, `${what}: closed`);
    }
    assert.ok((await talkToPersten(f)).startsWith(PERSTEN.hello), what);
    await hearThePlan(f);
    assert.equal(f.player.getAttribute(dt2("scar-persten-talked")), true, what);
    await close(f);
    world(f, 2);
    assert.equal(await talkToPersten(f), PERSTEN.again, `${what}: the short talk once she has told it`);
  }
});

test("a save from before, stuck on Persten's short talk, hears the plan and gets into the passage", async (t) => {
  const f = inCamp(t, { "scar-persten-talked-before": true });
  assert.ok((await talkToPersten(f)).startsWith(PERSTEN.hello));
  await hearThePlan(f);
  await closeTalk.Escape(f);
  const camp = areaOf(f, "scar-area");
  await click(f, 49526, camp.getBaseX() + 43, camp.getBaseY() + 41);
  world(f, 12);
  inside(f, areaOf(f, "scar-maze-one"));
});

// ---------------------------------------------------------------- 20, 21: the Stranglewood ruins

const KASONDE = 12256;
const RUINS_TALK = ["Ah...", "I'm just going to quietly go over here now.", "That was a close one.", "And who on Gielinor are you?"];
/** Kasonde as this player sees him at the ruins. */
const kasonde = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && npc.getLocation().getX() === 1191 && npc.getLocation().getY() === 3404
  && npc.getContentId(f.player) === KASONDE && npc.getCurrentDefinition(f.player)?.getName?.() === "Kasonde");
const ruins = (t, values = {}) => login(t, [1194, 3390, 0], { "vardorvis-progress": 6, ...values });
async function nextLine(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 });
  for (let i = 0; i < 6 && !h.shown(f); i++) world(f);
}
async function playRuins(f) {
  const lines = [];
  for (let i = 0; i < 12 && !f.player.getAttribute(dt2("city-entered")); i++) {
    if (h.shown(f)) lines.push(h.shown(f).text);
    await nextLine(f);
  }
  return lines;
}

test("the scene at the Stranglewood ruins can't be clicked away, and ends with Kasonde to talk to", async (t) => {
  const f = ruins(t);
  assert.equal(kasonde(f).length, 0, "nobody there before it");
  place(f, [1194, 3396]);
  assert.equal(h.shown(f)?.text, RUINS_TALK[0]);
  assert.equal(kasonde(f).length, 1);
  await send(f, { type: "move", worldX: 1190, worldY: 3394, modifierFlags: 0, run: false });
  await send(f, { type: "interface_close" });
  world(f, 3);
  assert.deepEqual([h.shown(f)?.text, at(f)], [RUINS_TALK[0], [1194, 3396, 0]]);
  await nextLine(f); await nextLine(f);
  assert.deepEqual([h.shown(f)?.text, at(f)], [RUINS_TALK[2], [1192, 3404, 0]], "over the barricade");
  await send(f, { type: "move", worldX: 1193, worldY: 3408, modifierFlags: 0, run: false });
  world(f, 3);
  assert.deepEqual([h.shown(f)?.text, at(f)], [RUINS_TALK[2], [1192, 3404, 0]]);
  await playRuins(f);
  assert.equal(f.player.getAttribute(dt2("city-entered")), true);
  world(f, 2);
  assert.equal(kasonde(f).length, 1);
  await f.connection.dispatch([{ type: "npc_option", index: kasonde(f)[0].getIndex(), clickType: 1 }]);
  for (let i = 0; i < 8 && !h.shown(f); i++) world(f);
  assert.equal(h.shown(f)?.text, "Well? Who are you?");
});

test("the scene at the ruins: no Strangled reaches the player, before or after the barricade", async (t) => {
  const f = ruins(t);
  const strangled = h.spawn(f, 12226, [1195, 3396, 0]);
  strangled.getCombat().attack(f.player);
  place(f, [1194, 3396]);
  assert.ok(h.shown(f), "the scene is on");
  world(f, 3); // a blow already struck still lands
  heal(f);
  strangled.getCombat().attack(f.player);
  world(f, 20);
  assert.deepEqual([hitpoints(f), h.shown(f)?.text], [99, RUINS_TALK[0]]);
  assert.notEqual(h.core.CombatFactory.canAttackByPolicy(strangled, f.player), h.core.CanAttackResponse?.CAN_ATTACK ?? 0);
});

test("the scene at the ruins starts over when something else closed its chat, and for a login inside the building", async (t) => {
  const f = ruins(t);
  place(f, [1194, 3396]);
  f.player.getDialogueManager().reset();
  world(f, 5);
  assert.deepEqual(await playRuins(f), RUINS_TALK);
  const back = login(t, [1192, 3404, 0], { "vardorvis-progress": 6 });
  assert.deepEqual(await playRuins(back), RUINS_TALK);
});

test("a death during the scene at the ruins ends it: nothing follows the player to the respawn point, and a return plays it", async (t) => {
  for (let line = 0; line < RUINS_TALK.length; line++) {
    const f = ruins(t);
    place(f, [1194, 3396]);
    for (let i = 0; i < line; i++) await nextLine(f);
    assert.equal(h.shown(f)?.text, RUINS_TALK[line]);
    f.player.getCombat().getHitQueue().addPendingDamage([new h.core.HitDamage(200, h.core.HitMask.RED)]);
    world(f); // the hit; the death closes the chat a tick later
    const shown = [];
    for (let i = 0; i < 20; i++) {
      world(f);
      if (h.shown(f)) shown.push(h.shown(f).text);
    }
    const respawn = at(f);
    assert.ok(respawn[1] < 3300 && hitpoints(f) === 99, `respawned, at ${respawn}`);
    assert.deepEqual(shown, [], `killed at "${RUINS_TALK[line]}"`);
    assert.equal(kasonde(f).length, 0);
    assert.ok(!f.player.getAttribute(dt2("city-entered")), "the scene is still to come");
    place(f, [1194, 3396]);
    assert.deepEqual(await playRuins(f), RUINS_TALK);
  }
});

test("Kasonde stands at the ruins only while live shows him there", (t) => {
  for (const [progress, shown, extra] of [[6, 1], [7, 1], [9, 1], [10, 1], [11, 1], [11, 0, { "stranglewood-herb-taken": true, "stranglewood-berries-taken": true }],
    [12, 0], [14, 0], [17, 0], [18, 0], [20, 0], [22, 0]]) {
    const f = login(t, [1192, 3406, 0], { "city-entered": true, "vardorvis-progress": progress, ...extra });
    assert.equal(kasonde(f).length, shown, `progress ${progress}`);
  }
});

// ---------------------------------------------------------------- 22: sanity

test("Lassar: at no sanity the Shadow Realm says so, then takes 5 every second tick and doubles", (t) => {
  const f = login(t, [2334, 6420, 0], { lassar: { entered: true, inShadow: true, sanity: 3 } });
  const line = /The darkness of the Shadow Realm begins to consume your mind!/;
  const lines = () => f.messages.filter((message) => line.test(message.text)).length;
  for (let i = 0; i < 20 && !lines(); i++) world(f);
  assert.equal(lines(), 1);
  assert.equal(hitpoints(f), 99);
  const losses = [];
  for (let i = 0; i < 8; i++) {
    const had = hitpoints(f);
    world(f);
    losses.push(had - hitpoints(f));
  }
  assert.deepEqual(losses, [0, 5, 0, 10, 0, 20, 0, 40]);
  assert.equal(lines(), 1, "said once");
});
