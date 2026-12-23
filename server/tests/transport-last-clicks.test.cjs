// Run after `yarn build`: node --test tests/transport-last-clicks.test.cjs
// The last click of a trip's talk or menu, for the transports outside the ferries plugin (ferry-fare-talks.test.cjs and
// quest-ferry-talks.test.cjs have those): the plain trip with its fare, then a click that isn't answered, which takes nothing.
// Real plugins, players and clicks.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { maySetOff, tileOf } = require("../plugins/world/LastClick");
const Balloons = require("../plugins/world/balloontransport/Common.BalloonTransport");
const Quetzals = require("../plugins/world/quetzals/Common.Quetzals");
const Charters = require("../plugins/world/CharterShips.plugin")._test;
const Gliders = require("../plugins/world/GnomeGliders.plugin")._test;

const COINS = 995, SHIP_TICKET = 621, LOGS = 1511, CARRIED = 5000;
const LEVER_WARNING = 219;
/** fever_gold: Bill Teach has paid up after Cabin Fever. */
const BILLS_GOLD = 1765;
const SPIRIT_TREES = 187, MINECARTS = 187, MUSHTREES = 608, CANOE_MAP = 953;

const button = (group, child, slot = -1) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, slot, buttonNum: 1, opId: 1 });
const onComponent = (id, slot = -1) => button(id >>> 16, id & 0xffff, slot);
const pause = (group, child, slot) => ({ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: slot });
const varbit = (f, name, value) => f.player.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId(name), value);
const canoe = (f) => varbit(f, "canoestation_state_lumbridge", 14);
const balloons = (f) => {
  for (const station of Balloons.data.stations) Balloons.openRoute(f.player, station);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.FIREMAKING, 99, false);
};
const charterTo = (slug) => () => onComponent(h.core.CacheDefinitions.getComponentId("sailing_menu:content"), 2 * Charters.destinations().findIndex((port) => port.slug === slug) + 1);

/**
 * npc: id and tile, with the option (op); obj: loc id or gameval and tile, with its option (the first if none); at: the player's tile; then `picks`, the
 * menus' answers (a map's or a list's as the client's packet). to: the landing (`random`: that tile or the one west of it);
 * cost: the coins it takes, item: [id, amount] of anything else. stages: quests not complete, by key.
 */
const TRIPS = {
  "carpet, menu": { npc: [17, 3311, 3109, 0], at: [3311, 3108, 0], op: "Travel", picks: ["Uzer"], cost: 200, to: [3470, 3113, 0], ticks: 80 },
  "carpet, talk": { npc: [17, 3311, 3109, 0], at: [3311, 3108, 0], op: "Talk-to", picks: ["Yes please.", /Bedabin/], cost: 200, ticks: 80 },
  "charter ship": { npc: [1331, 2954, 3157, 0], at: [2954, 3156, 0], op: "Charter", picks: [charterTo("portkhazard"), "Yes."], cost: 200, to: [2674, 3141, 1] },
  "glider": { npc: [6089, 3284, 3212, 0], at: [3284, 3211, 0], op: "Glider", picks: [() => button(138, Gliders.DESTINATIONS.find((to) => to.name === "Ta Quir Priw").button)], to: [2465, 3500, 3] },
  "Lady of the Waves": { npc: [5364, 2763, 2961, 0], at: [2763, 2960, 0], op: "Talk-to", items: [SHIP_TICKET], picks: [/./, /./, /./, /./], item: [SHIP_TICKET, 1] },
  "Lake Molch": { obj: [33614, 1405, 3611], at: [1407, 3611, 0], picks: ["Molch"], to: [1341, 3645, 0] },
  "Shilo cart, talk": { npc: [5357, 2834, 2954, 0], at: [2834, 2953, 0], op: "Talk-to", picks: [/^Yes/], cost: 200, to: [2776, 3214, 0] },
  "Shilo cart, Board": { obj: [2265, 2831, 2952], option: "Board", at: [2834, 2953, 0], picks: [/^Yes/], cost: 200, to: [2776, 3214, 0] },
  "Lovakengj minecart": { npc: ["Mogrim", 1590, 3620, 0], at: [1590, 3619, 0], op: "Travel", picks: [() => pause(MINECARTS, 3, 0)], to: [1669, 3833, 0], stages: { the_forsaken_tower: 0 }, cost: 20 },
  "Renu": { npc: [13355, 1696, 3141, 0], at: [1697, 3140, 0], op: "Travel", with: (f) => h.PM.emitCustomEvent("quetzal:unlock", { player: f.player }),
    picks: [() => onComponent(Quetzals.menu("quetzal_menu").icons, Quetzals.landingSites().findIndex((site) => site.autoUnlocked && site.id !== 1))], to: [1437, 3171, 0] },
  "first trip to Varlamore": { npc: [13370, 3281, 3413, 0], at: [3281, 3412, 0], op: "Talk-to", with: (f) => { varbit(f, "varlamore_visited", 0); varbit(f, "vmq2_first_travel", 2); }, picks: [/^Let's do it/], to: [1700, 3141, 0] },
  "mushtree": { obj: [30924, 3758, 3756], at: [3757, 3757, 0], attributes: { "magic-mushtrees:discovered": 15 }, picks: [() => button(MUSHTREES, 4)], to: [3764, 3879, 1] },
  "spirit tree, Travel": { obj: [1293, 2543, 3168], at: [2542, 3170, 0], option: "Travel", picks: [() => pause(SPIRIT_TREES, 3, 2)], to: [2555, 3259, 0] },
  "spirit tree, Talk-to": { obj: [1293, 2543, 3168], at: [2542, 3170, 0], option: "Talk-to", picks: [() => pause(SPIRIT_TREES, 3, 2)], to: [2555, 3259, 0] },
  "canoe": { obj: ["canoeing_canoestation_lumbridge", 3241, 3235], at: [3243, 3235, 0], with: canoe, picks: [() => button(CANOE_MAP, 17)], to: [3109, 3415, 0], ticks: 60 },
  "canoe into the Wilderness": { obj: ["canoeing_canoestation_lumbridge", 3241, 3235], at: [3243, 3235, 0], with: canoe, picks: [() => button(CANOE_MAP, 28), /^Yes/], ticks: 60 },
  "balloon": { npc: [4715, 2809, 3355, 0], at: [2809, 3354, 0], op: "Fly", items: [LOGS, LOGS], with: balloons,
    picks: [() => button(Balloons.ids.map, [...Balloons.ids.buttons].find(([, station]) => station.key === "taverley")[0])], item: [LOGS, 1] },
  "Slepe boat": { obj: ["myq5_slepe_boat", 3663, 3274], at: [3663, 3277, 0], picks: ["Burgh de Rott."] },
  "Musa Point, Seaman Lorris": { npc: [3645, 3028, 3221, 0], at: [3028, 3220, 0], op: "Talk-to", picks: ["Yes please."], cost: 30, to: [2956, 3146, 0] },
  "Port Sarim, customs officer": { npc: [14984, 2953, 3147, 0], at: [2953, 3148, 0], op: "Talk-to", picks: ["Can I journey on this ship?", "Ok."], cost: 30 },
  "Port Sarim, Seaman Morris": { npc: [8631, 3064, 3003, 0], at: [3064, 3002, 0], op: "Talk-to", picks: ["Yes please.", "I'd like to go to Port Sarim."], cost: 30 },
  "Corsair Cove, Colin": { npc: [1064, 2910, 3226, 0], at: [2910, 3227, 0], op: "Talk-to", picks: [/^Yes/], to: [2578, 2837, 1] },
  "Bill Teach, lift": { npc: [4016, 3683, 2948, 1], at: [3683, 2947, 1], op: "Talk-to", with: (f) => f.player.getPacketSender().sendVarbit(BILLS_GOLD, 1), picks: [/lift/] },
  "Bill Teach, back to the battle": { npc: [4013, 3713, 3497, 1], at: [3713, 3496, 1], op: "Talk-to", stages: { cabin_fever: 3 }, picks: [/^Let's go/], to: [1815, 4833, 1] },
  "essence mine, Aubury": { npc: [2886, 3253, 3402, 0], at: [3253, 3401, 0], op: "Talk-to", picks: [/teleport/i, /teleport/i] },
  "Abyss, Mage of Zamorak": { npc: [2581, 3106, 3558, 0], at: [3106, 3557, 0], op: "Talk-to", stages: { temple_of_the_eye: 0 }, picks: [/teleport me/i] },
  "Edgeville lever": { obj: ["edgeville_wildy_lever", 3090, 3475], at: [3090, 3475, 0], picks: [() => pause(LEVER_WARNING, 1, 1)], to: [3154, 3924, 0] },
  "Mountain Guide": { npc: [14529, 1360, 3309, 0], at: [1360, 3308, 0], op: "Talk-to", picks: ["Yes."], to: [1486, 3232, 0] },
  "League Navigator": { npc: [14145, 1486, 3234, 0], at: [1486, 3233, 0], op: "Talk-to", picks: ["Yes."], to: [1194, 3452, 0] },
  "Dwarven Ferryman": { npc: [4896, 2839, 10128, 0], at: [2839, 10127, 0], op: "Talk-to", picks: [/^Yes/, /./], cost: 2, to: [2837, 10143, 0], random: true },
  "Dwarven Boatman": { npc: [2433, 2888, 10227, 0], at: [2888, 10226, 0], op: "Talk-to", picks: [/^Yes/], to: [2838, 10127, 0] },
  "Kazgar": { npc: [5325, 3231, 9610, 0], at: [3231, 9609, 0], op: "Talk-to", picks: [/mines|way/i, /^Yes/i], to: [3309, 9613, 0] },
  "Elkoy": { npc: [6266, 2514, 3159, 0], at: [2514, 3160, 0], op: "Talk-to", picks: [/^Yes/], to: [2504, 3191, 0] },
  "Mosol Rei": { npc: [8695, 2883, 2951, 0], at: [2883, 2950, 0], op: "Talk-to", picks: [/^Yes/, /^Yes/], to: [2866, 2952, 0] },
  "Archeio": { npc: [7614, 1624, 3808, 0], at: [1624, 3807, 0], op: "Talk-to", picks: [/^Yes/], to: [1552, 10221, 0] },
  "Sorceress's apprentice": { npc: [1808, 3321, 3139, 0], at: [3321, 3138, 0], op: "Talk-to", attributes: { "sorceress-s-garden:teleported": true }, picks: [/teleport|garden|yes/i, /./, /./], to: [2912, 5474, 0] },
  "Grand Exchange trapdoor": { obj: [16168, 3140, 3504], at: [3141, 3504, 0], option: "Inspect", picks: [/^Yes/] },
};

before(() => h.setup(Object.values(TRIPS).map(({ at }) => at.slice(0, 2)), { definitions: true }));
after(() => h.teardown());

const place = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const amount = (f, id) => f.player.getInventory().getAmount(id);
/** The lever's warning is a chat menu of its own kind, without a text. */
const ownMenu = (f) => f.player.getDialogueManager().getCurrent() instanceof h.core.OptionDialogue;
const showing = (f) => h.shown(f) || f.player.getInterfaceId() > 0 || ownMenu(f);

const STATES = {
  "not beside": (f) => { const [x, y, z] = place(f); f.player.moveTo(new h.core.Location(x + 6, y, z)); h.ticks(f, 2); },
  busy: (f) => f.player.getMovementQueue().setBlockMovement(true),
  refused: (f) => f.player.getTimers().registers(h.core.TimerKey.STUN, 200),
};

function traveller(t, trip) {
  h.key = "lost_city";
  // As the world does each cycle; without it the NPC slots run out over this many travellers.
  h.core.World.getNpcs().releaseHeldSlots();
  const f = h.actor(t, { at: trip.at, done: [], items: trip.items ?? [], attributes: trip.attributes ?? {} });
  for (const quest of h.QuestRuntime.getRegisteredQuests()) {
    const stage = trip.stages?.[quest.key] ?? quest.completionValue;
    if (stage != null) quest.setStage(f.player, stage);
  }
  h.ticks(f, 3);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.moveTo(new h.core.Location(...trip.at));
  f.player.getInventory().adds(COINS, CARRIED);
  if (trip.npc) {
    const [id, ...tile] = trip.npc;
    const npcId = typeof id === "string" ? require("../plugins/world/lovakengjminecarts/Common.LovakengjMinecarts").data.stations.find((station) => station.name === id).npcId : id;
    f.npc = h.spawn(f, npcId, tile);
    f.npc.getMovementQueue().setBlockMovement(true);
  }
  trip.with?.(f);
  h.ticks(f, 2);
  f.messages.length = 0;
  return f;
}

async function open(f, trip) {
  if (trip.npc) {
    const definition = f.npc.getCurrentDefinition?.(f.player) ?? f.npc.getDefinition();
    const option = definition.getActions().indexOf(trip.op);
    assert.ok(option >= 0, `${trip.op} in ${JSON.stringify(definition.getActions())}`);
    await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: option + 1 }]);
  } else {
    const [id, x, y] = trip.obj;
    const loc = typeof id === "string" ? h.core.CacheDefinitions.getLocId(id) : id;
    const options = h.core.ObjectDefinition.forPlayer(loc, f.player).getInteractions();
    const clickType = trip.option ? options.indexOf(trip.option) + 1 : 1;
    assert.ok(options[clickType - 1], `${trip.option} in ${JSON.stringify(options)}`);
    await f.connection.dispatch([{ type: "object_option", id: loc, x, y, clickType }]);
  }
  for (let i = 0; i < 15 && !showing(f); i++) h.tick(f);
}

/** Clicks through the talk or the menu; `before(n)` runs ahead of click n. The clicks it took. */
async function click(f, trip, before = () => {}) {
  await open(f, trip);
  const from = place(f).join();
  const picks = [...trip.picks];
  let clicks = 0;
  for (let idle = 0; clicks < 40 && idle < 5;) {
    if (f.player.getMovementQueue().isMovementBlocked() || place(f).join() !== from) break;
    const line = h.shown(f);
    if (!line && !showing(f)) { idle++; h.tick(f); continue; }
    idle = 0;
    if (before(clicks) === false) return clicks;
    clicks++;
    if (!line && picks.length) { await f.connection.dispatch([picks.shift()()]); h.tick(f); continue; }
    if (line?.who !== "menu") { if (line) await h.continueLine(f); else h.tick(f); continue; }
    const wanted = picks.shift();
    const option = h.MultiChatboxPrompt.getPending(f.player).options.find((text) => typeof wanted === "string" ? text === wanted : wanted?.test(text));
    assert.ok(option, `${wanted} in ${line.text}`);
    await h.choose(f, option);
  }
  return clicks;
}

/** The player's tile; for a `random` landing the one named, where it is either of the two. */
function landing(f, trip) {
  const [x, y, z] = place(f);
  return trip.random && x === trip.to[0] - 1 ? [x + 1, y, z] : [x, y, z];
}

const spent = (f, trip) => [CARRIED - amount(f, COINS), ...(trip.item ? [(trip.items ?? []).filter((id) => id === trip.item[0]).length - amount(f, trip.item[0])] : [])];

for (const [name, trip] of Object.entries(TRIPS)) {
  test(name, async (t) => {
    const plain = traveller(t, trip);
    const from = place(plain);
    const clicks = await click(plain, trip);
    h.ticks(plain, trip.ticks ?? 30);
    if (trip.to) assert.deepEqual(landing(plain, trip), trip.to);
    else assert.notDeepEqual(place(plain), from);
    assert.deepEqual(spent(plain, trip), [trip.cost ?? 0, ...(trip.item ? [trip.item[1]] : [])]);

    for (const [state, set] of Object.entries(STATES)) {
      const f = traveller(t, trip);
      let stood;
      await click(f, trip, (n) => {
        if (stood) return false;
        if (n === clicks - 1) { set(f); stood = place(f); }
      });
      h.ticks(f, trip.ticks ?? 30);
      assert.deepEqual(place(f), stood, state);
      assert.deepEqual(spent(f, trip), spent(f, trip).map(() => 0), state);
      assert.ok(!showing(f), `${state}: the talk or menu is closed`);
    }

    // An NPC who has gone off while the player reads is no matter either.
    if (trip.npc) {
      const alone = traveller(t, trip), [, x, y, z] = trip.npc;
      await click(alone, trip, (n) => {
        if (n === clicks - 1) alone.npc.moveTo(new h.core.Location(x + 8, y, z));
      });
      h.ticks(alone, trip.ticks ?? 30);
      assert.deepEqual([landing(alone, trip), spent(alone, trip)], [landing(plain, trip), spent(plain, trip)], "he has gone off");
    }

    // A freeze is no matter, as for the click that opened it.
    const frozen = traveller(t, trip);
    await click(frozen, trip, (n) => {
      if (n === clicks - 1) frozen.player.getTimers().registers(h.core.TimerKey.FREEZE, 200);
    });
    h.ticks(frozen, trip.ticks ?? 30);
    assert.deepEqual([landing(frozen, trip), spent(frozen, trip)], [landing(plain, trip), spent(plain, trip)], "frozen");
  });
}

/** The NPC walks, a tile a tick, to the nearest tile `apart` from the player. */
function walkOff(f, apart = 6) {
  const { Location, RegionManager } = h.core;
  const at = f.player.getLocation(), start = f.npc.getLocation().clone();
  const paths = [[start]], seen = new Set([`${start.getX()},${start.getY()}`]);
  let path = null;
  while (!path && paths.length) {
    const next = paths.shift(), last = next.at(-1);
    if (Math.max(Math.abs(last.getX() - at.getX()), Math.abs(last.getY() - at.getY())) >= apart) { path = next; break; }
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const tile = new Location(last.getX() + dx, last.getY() + dy, last.getZ()), key = `${tile.getX()},${tile.getY()}`;
      if (seen.has(key) || !RegionManager.canMovestart(last, tile, 1, 1, null)) continue;
      seen.add(key);
      paths.push([...next, tile]);
    }
  }
  assert.ok(path, "somewhere to walk to");
  const queue = f.npc.getMovementQueue().setBlockMovement(false);
  for (const tile of path.slice(1)) {
    queue.walkStep(tile.getX() - f.npc.getLocation().getX(), tile.getY() - f.npc.getLocation().getY());
    h.tick(f);
    queue.process();
  }
  assert.ok(f.npc.getLocation().equals(path.at(-1)), "he has walked off");
  queue.setBlockMovement(true);
}

/** How far the player is from where the talk began, and whether the trip still goes. */
const AWAY = [["stays put", [0, 0, 0], true], ["is a tile further", [1, 0, 0], true], ["is somewhere else", [20, 0, 0], false], ["is a floor up", [0, 0, 1], false]];
for (const name of ["Mosol Rei", "Abyss, Mage of Zamorak", "Dwarven Ferryman", "Mountain Guide", "Elkoy"]) {
  for (const [where, [dx, dy, dz], goes] of AWAY) {
    // Mosol Rei's menu closes by itself when the player is moved.
    if (name === "Mosol Rei" && (dx || dz)) continue;
    test(`${name} walks off while his menu is up, the player ${where}`, async (t) => {
      const trip = TRIPS[name], f = traveller(t, trip), picks = [...trip.picks];
      await open(f, trip);
      while (h.shown(f).who !== "menu") await h.continueLine(f);
      walkOff(f);
      const [x, y, z] = place(f), stood = [x + dx, y + dy, z + dz];
      if (dx || dy || dz) f.player.moveTo(new h.core.Location(...stood));
      for (let line = h.shown(f); line && place(f).join() === stood.join(); line = h.shown(f)) {
        if (line.who !== "menu") { await h.continueLine(f); continue; }
        const wanted = picks.shift();
        await h.choose(f, line.text.split("|").find((text) => typeof wanted === "string" ? text === wanted : wanted.test(text)));
      }
      h.ticks(f, trip.ticks ?? 30);
      assert.deepEqual(spent(f, trip), [goes ? trip.cost ?? 0 : 0]);
      if (!goes) assert.deepEqual([place(f), f.messages.some(({ text }) => text === "I can't reach that!")], [stood, true]);
      else if (trip.to) assert.deepEqual(landing(f, trip), trip.to);
      else assert.notDeepEqual(place(f), stood);
    });
  }
}

test("the same tile in another copy of the map is another place", (t) => {
  const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
  const f = traveller(t, TRIPS["Mosol Rei"]);
  const from = tileOf(f.player), here = f.player.getArea(), copy = new (class extends PrivateArea {})([]);
  const beside = { npc: f.npc, from }, menu = { from };
  assert.deepEqual([maySetOff(f.player, beside), maySetOff(f.player, menu)], [true, true]);
  f.player.setArea(copy);
  assert.deepEqual([maySetOff(f.player, beside), maySetOff(f.player, menu)], [false, false]);
  f.player.setArea(here);
  assert.deepEqual([maySetOff(f.player, beside), maySetOff(f.player, menu)], [true, true]);
});
