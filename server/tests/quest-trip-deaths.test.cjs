// Run after `yarn build`: node --test tests/quest-trip-deaths.test.cjs
// A player who dies on a quest's trip, on a way in or out of a minigame or on the way to jail stays where they fell, as
// for the ways in transport-loc-deaths.test.cjs and transport-last-clicks.test.cjs. Real plugins, players and deaths.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Game = require("../plugins/minigames/guardiansoftherift/Game.GuardiansOfTheRift");
const Altars = require("../plugins/minigames/guardiansoftherift/Altars.GuardiansOfTheRift");
const Common = require("../plugins/bosses/nightmare/Common.Nightmare");
const { VARS_ATTRIBUTE } = require("../plugins/quests/hallowvale/State.DarknessOfHallowvale");
const Dream = require("../plugins/bosses/nightmare/Dream.Nightmare");
const { tileOf } = require("../plugins/world/LastClick");

const GAS_MASK = 1506, ECTO_TOKEN = 4278;
const VYRE_NOBLE = [[4, "VYRE_NOBLE_TOP"], [7, "VYRE_NOBLE_LEGS"], [10, "VYRE_NOBLE_SHOES"]];
const HALLOWVALE = "darkness_of_hallowvale";
const action = (event) => (f) => {
  const step = { player: f.player, definition: h.core.NpcDefinition.forId(event.npcId), startedOn: tileOf(f.player), ...event };
  h.PM.emitCustomEvent("npc-dialogue:action", step);
  step.wait?.(() => { f.resumed = true; });
};
const wear = (f, slot, id) => f.player.getEquipment().setItem(slot, new h.core.Item(id, 1));

/**
 * at: the player's tile; then npc: [id, tile, option], obj: [id, tile, option] or start(f). picks: the menus' answers.
 * delay: the ticks from setting off to the landing, a death on each of which is tried. stages: quests not complete.
 */
const WAYS = {
  "Hazeel Cult's raft": { at: [2568, 9681, 0], obj: [2849, [2567, 9679], "Board"], attributes: { "quest.hazeel_cult.valve-directions": 27 }, delay: 3 },
  "the raft back": { at: [2606, 9692, 0], obj: [2849, [2606, 9693], "Board"], delay: 3 },
  "the Ghost captain": { at: [3703, 3486, 0], npc: [3005, [3703, 3487, 0], "Travel"], set: (f) => { f.player.getInventory().adds(ECTO_TOKEN, 25); wear(f, 2, h.core.ItemIdentifiers.GHOSTSPEAK_AMULET); }, delay: 4 },
  "Omart's rope ladder": { at: [2559, 3267, 0], npc: [8804, [2560, 3267, 0], "Talk-to"], stages: { biohazard: 4 },
    set: (f) => wear(f, 0, GAS_MASK), picks: [/./, /./], delay: 1 },
  "Shantay's jail": { at: [3304, 3123, 0], start: action({ npcId: 4642, text: "The player is put in the Shantay Pass jail." }), delay: 3 },
  "Port Sarim's jail": { at: [3304, 3123, 0], start: action({ npcId: 4642, action: "teleport", target: "Port Sarim jail" }), delay: 2 },
  "the Colosseum's tunnel": { at: [1809, 9506, 0], obj: [50751, [1810, 9506], "Enter"], attributes: { "colosseum:intro": true, "colosseum:skip-warning": true }, delay: 2 },
  "the rift's mine portal": { at: [3592, 9503, 0], obj: [38044, [3593, 9503], 1], varbits: { gotr_portal_bottom_visible: 1 }, delay: 2 },
  "an altar of the rift": { at: [2841, 4829, 0], obj: [34748, [2841, 4828], "Use"],
    set: (f) => { f.t.mock.method(Game, "isPlaying", () => true); f.player.__gotrTrip = Altars.ALTARS.find(({ key }) => key === "air"); }, delay: 2 },
  "the first boat to Meiyerditch": { at: [3525, 3170, 0], obj: [12945, [3522, 3169], 1], stages: { [HALLOWVALE]: 30, sins_of_the_father: 0 }, attributes: { [VARS_ATTRIBUTE]: { 2585: 2, 2587: 1 } }, varbits: { 2585: 2, 2587: 1 }, delay: 14 },
  "Aeonisig's teleport": { at: [3223, 3473, 0], npc: [5215, [3223, 3472, 0], "Talk-to"], stages: { [HALLOWVALE]: 160 },
    picks: [/^Talk to the king about Morytania/, /teleport still stand/, /^Yes thanks/], delay: 5 },
  "out of the Meiyerditch mine": { at: [2391, 4619, 2], npc: [3690, [2391, 4618, 2], "Talk-to"], set: (f) => VYRE_NOBLE.forEach(([slot, name]) => wear(f, slot, h.core.ItemIdentifiers[name])), delay: 3 },
  "Vertida's lead": { at: [3632, 9644, 0], npc: [8220, [3633, 9643, 0], "Talk-to"], stages: { [HALLOWVALE]: 190 }, picks: [/^Okay, lead the way/], delay: 3 },
  "Oldak's spheres": { at: [2704, 5365, 0], stages: { another_slice_of_ham: 5 }, attributes: { "quest.another_slice_of_ham.zanik-following": true },
    set: (f) => h.PM.emitPlayerProcess({ player: f.player }), start: action({ npcId: 11398, stepId: "Si-z0r" }), delay: 12 },
  "The Nightmare's dream": { at: [3808, 9756, 1], npc: [9460, [3810, 9756, 1], "Disturb"], attributes: { "nightmare:skip-warning": true, [Common.SHURA_INTRO_ATTRIBUTE]: true }, delay: 3 },
  "Phosani's dream": { at: [3808, 9779, 1], start: (f) => Dream.drinkFromPool(f.player), attributes: { "nightmare:phosani-skip-warning": true }, delay: 3 },
};
const LONGEST = 80, RESPAWN = 20;

before(() => h.setup(Object.values(WAYS).map(({ at }) => at.slice(0, 2)), { definitions: true }));
after(() => h.teardown());

const place = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const carried = (from, to) => from[2] !== to[2] || Math.max(Math.abs(from[0] - to[0]), Math.abs(from[1] - to[1])) > 2;

function traveller(t, way) {
  h.core.World.getNpcs().releaseHeldSlots();
  h.key = "lost_city";
  const f = h.actor(t, { at: way.at, done: [] });
  const { player } = f;
  for (const quest of h.QuestRuntime.getRegisteredQuests()) {
    const stage = way.stages?.[quest.key] ?? quest.completionValue;
    if (stage != null) quest.setStage(player, stage);
  }
  for (const [key, value] of Object.entries(way.attributes ?? {})) player.setAttribute(key, value);
  for (const [id, value] of Object.entries(way.varbits ?? {})) player.getPacketSender().sendVarbit(Number(id) || h.core.CacheDefinitions.getVarbitId(id), value);
  h.PM.emitCustomEvent("gravestones:met-death", { player }); // they respawn at home
  way.set?.(f);
  h.ticks(f, 2);
  player.getPacketSender().sendInterfaceRemoval();
  player.moveTo(new h.core.Location(...way.at));
  if (way.npc) {
    f.npc = h.spawn(f, way.npc[0], way.npc[1]);
    f.npc.getMovementQueue().setBlockMovement(true);
  }
  h.ticks(f, 1);
  return f;
}

async function setOff(f, way) {
  f.picks = [...(way.picks ?? [])];
  if (way.start) return way.start(f);
  if (way.npc) {
    const definition = f.npc.getCurrentDefinition?.(f.player) ?? f.npc.getDefinition();
    const option = definition.getActions().indexOf(way.npc[2]);
    assert.ok(option >= 0, `${way.npc[2]} in ${JSON.stringify(definition.getActions())}`);
    return f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: option + 1 }]);
  }
  const [id, [x, y], option] = way.obj;
  const clickType = typeof option === "number" ? option : h.core.ObjectDefinition.forId(id).getInteractions().indexOf(option) + 1;
  return f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
}

/** A tick, then the line it shows is continued or its menu answered. */
async function step(f) {
  h.tick(f);
  const line = h.shown(f);
  if (!line) return;
  if (line.who === "menu") {
    const { options } = h.MultiChatboxPrompt.getPending(f.player);
    const wanted = f.picks.shift();
    const index = options.findIndex((option) => wanted?.test(option));
    assert.ok(index >= 0, `${wanted} in ${JSON.stringify(options)}`);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }]);
    return;
  }
  const group = f.player.getPacketSender().getChatboxGroupId();
  const child = [231, 217].includes(group) ? 5 : group === 229 ? 4 : 0;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: -1 }]);
}

/** The tick on which a living player is taken away, 0 if they aren't. */
async function takenAt(t, way) {
  const f = traveller(t, way);
  await setOff(f, way);
  for (let n = 1, last = place(f); n <= LONGEST; n++) {
    await step(f);
    if (carried(last, place(f))) return n;
    last = place(f);
  }
  return 0;
}

for (const [name, way] of Object.entries(WAYS)) test(`a death on the way: ${name}`, async (t) => {
  const taken = await takenAt(t, way);
  assert.ok(taken >= way.delay, `control: it takes a living player (${taken})`);
  for (let death = taken - way.delay; death < taken; death++) {
    const f = traveller(t, way);
    await setOff(f, way);
    for (let n = 1; n <= death; n++) await step(f);
    const fell = place(f);
    f.player.setHitpoints(0);
    let n = 0;
    for (; n < RESPAWN && f.player.isDyingReturn(); n++) {
      assert.equal(carried(fell, place(f)), false, `died on tick ${death} of ${taken} at ${fell}, then at ${place(f)}`);
      h.tick(f);
    }
    assert.equal(f.player.isDyingReturn(), false, "respawned");
    const home = place(f);
    h.ticks(f, RESPAWN);
    assert.equal(carried(home, place(f)), false, `died on tick ${death} of ${taken}: carried on after the respawn, to ${place(f)}`);
    assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), f.player.getInterfaceId(), f.player.getPacketSender().isBusyModal(), Dream.dreamOf(f.player) !== null],
      [false, -1, false, false], `died on tick ${death}: free to go on`);
    assert.notEqual(f.resumed, true, "the talk doesn't go on");
  }
});

test("a dream whose only sleeper died on the way in is over, and the next player gets in", async (t) => {
  const way = WAYS["The Nightmare's dream"];
  const f = traveller(t, way);
  await setOff(f, way);
  h.tick(f);
  f.player.setHitpoints(0);
  h.ticks(f, RESPAWN);
  assert.equal(Dream.dreamOf(f.player) === null, true);
  const next = traveller(t, way);
  await setOff(next, way);
  h.ticks(next, 6);
  assert.equal(Dream.dreamOf(next.player)?.players.size, 1);
});

test("a death in the dream as the player leaves it is the dream's own", async (t) => {
  const way = WAYS["The Nightmare's dream"];
  const f = traveller(t, way);
  await setOff(f, way);
  h.ticks(f, 6);
  const dream = Dream.dreamOf(f.player);
  assert.equal(dream !== null, true, "control: in the dream");
  f.player.getInventory().resetItems();
  for (const id of [1127, 1079, 1163, 1201, 1333]) f.player.getInventory().adds(id, 1);
  const inside = place(f);
  Dream.leave(f.player);
  f.player.setHitpoints(0);
  for (let n = 0; n < RESPAWN && f.player.isDyingReturn(); n++) {
    assert.deepEqual(place(f), inside);
    h.tick(f);
  }
  assert.deepEqual(place(f), Common.data.lobby.respawn);
  assert.ok(f.player.getAttribute(Common.HELD_ITEMS_ATTRIBUTE)?.items.length > 0, "Shura holds what it left");
  assert.equal(Dream.dreamOf(f.player) === null, true);
});
