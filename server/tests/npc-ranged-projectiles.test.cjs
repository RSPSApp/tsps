// Run after `yarn build`: node --test tests/npc-ranged-projectiles.test.cjs
// Issue #11845: a ranged npc without its own projectile fired the fallback bronze arrow (spotanim 10). These have one
// recorded on live; each row is that recording as sent to the client: heights in the packet's units, times in client
// cycles. `end` is per tile from the centre of the shooter; `onLanding`: the hit comes on the tick the shot lands in. Sources are beside the entries in npc-combat-defs.json.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ARROW = { start: 41, end: (tiles) => 46 + 5 * tiles, heights: [163, 146], angle: 15, progress: 11 };
const ROCK = { ...ARROW, id: 276, start: 31, end: (tiles) => 46 + tiles, heights: [146, 146], angle: 8, progress: 128, launch: [275, 0] };
const SPEAR = { ...ARROW, id: 1192, heights: [250, 146] };
const AXE = { ...ARROW, id: 1193, start: 26, heights: [350, 146] };
const GNOME = { ...ARROW, id: 9, heights: [100, 146], launch: [18, 48] };
const SPINES = { ...ARROW, id: 294, start: 10, angle: 40, progress: 50, heights: [100, 100] };
const SHOTS = [
  ["thrower trolls", [931, 932, 933, 934, 935, 4135, 4136, 4137, 4138, 4139], ROCK],
  ["ice trolls", [5825, 5830], ROCK],
  ["Weiss ice troll", [1876], { ...ROCK, end: (tiles) => 46 + 10 * tiles, onLanding: true }],
  ["spear aviansies", [3170, 3171, 3172, 3173, 3175, 3178, 3179, 3180, 3181, 3182], SPEAR],
  ["Armadyl spiritual ranger", [3167], SPEAR],
  ["axe aviansies", [3169, 3174, 3176, 3177, 3183], AXE],
  ["Armadyl spiritual warrior and guard", [3166, 6587], AXE],
  ["Saradomin spiritual ranger", [2211], { ...ARROW, id: 15, launch: [24, 96] }],
  ["Zamorak spiritual ranger", [3160], { ...ARROW, id: 15, end: (tiles) => Math.max(60, 41 + 5 * tiles), launch: [24, 96] }],
  ["Bandos spiritual ranger", [2242], { ...ARROW, id: 1197, start: 52 }],
  ["Zaros spiritual ranger", [11291], { ...ARROW, id: 15, end: (tiles) => Math.max(60, 41 + 5 * tiles), heights: [165, 146], progress: 12, launch: [24, 98] }],
  ["level 88 dagannoth", [2259, 5942], SPINES],
  ["level 74 dagannoth", [970, 971, 972], { ...SPINES, heights: [210, 110], angle: 25 }],
  ["waterfiends", [2916, 2917], { ...ARROW, id: 16, start: 51, end: (tiles) => 80 + 5 * tiles, heights: [90, 124], angle: 16, progress: 40, onLanding: true }],
  ["monkey archers", [5272, 5273, 5274], { ...GNOME, heights: [60, 146], launch: [18, 24] }],
  ["gnome troops", [4973, 4974, 5966, 5967], GNOME],
  ["armoured zombies", [12725, 12726, 12727, 12728, 12729, 12735, 12737, 12738, 12739, 12760, 12761, 12762, 12763],
    { ...ARROW, id: 2652, start: 32, end: (tiles) => Math.max(50, 32 + 5 * tiles), heights: [152, 124], angle: 8, progress: 32 }],
  ["Icelord", [852], { ...ARROW, id: 1017, start: 20, progress: 30 }],
  ["poison spider", [11990], { ...ARROW, id: 2362, start: 30, heights: [40, 146] }],
];
const AT = [3200, 3216, 0];

before(() => h.setup([[3200, 3216]], { definitions: true }));
after(h.teardown);

/** A player at AT who keeps the projectiles they are sent, and an npc whose centre is `tiles` east of them. */
function facing(t, id, tiles) {
  const f = h.actor(t, { at: AT });
  const sender = f.player.getPacketSender(), send = sender.sendProjectile;
  f.shots = [];
  sender.sendProjectile = function (from, to, offset, end, projectile, startHeight, endHeight, lockon, start, angle, progress, ...rest) {
    f.shots.push({ tick: f.tick, id: projectile, start, end, heights: [startHeight * 4, endHeight * 4], angle, progress });
    return send.call(this, from, to, offset, end, projectile, startHeight, endHeight, lockon, start, angle, progress, ...rest);
  };
  const size = h.core.NpcDefinition.forId(id).getSize(), centre = (size - 1) >> 1;
  return [f, h.spawn(f, id, [AT[0] + tiles - centre, AT[1] - centre, 0])];
}

for (const [name, ids, { end, launch, onLanding, ...flight }] of SHOTS) test(`${name}: the recorded shot`, (t) => {
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  for (const id of ids) for (const tiles of [2, 3, 4, 5]) {
    const [f, npc] = facing(t, id, tiles), label = `npc ${id} from ${tiles} tiles`;
    const method = npc.getCombatMethod();
    assert.equal(method, CombatFactory.RANGED_COMBAT, `${label} shoots`);
    method.start(npc, f.player);
    assert.deepEqual(f.shots, [{ tick: 0, ...flight, end: end(tiles) }], label);
    const graphic = npc.getGraphic();
    assert.deepEqual(graphic && graphic.getId() > 0 ? [graphic.getId(), graphic.getHeight()] : undefined, launch, `${label}: launch graphic`);
    // The hit shows on the first tick after the shot lands, which is our rule for every npc (#1862).
    const [hit] = method.hits(npc, f.player), landing = end(tiles) / 30;
    assert.equal(hit.getDelay(), onLanding ? Math.floor(landing) : Math.ceil(landing), `${label}: ticks to the hit`);
    h.leave(f); f.npcs = [];
  }
});

/** What a player at AT sees and what the npc does when it shoots at another npc four tiles further east. */
function shotAtNpc(t, id) {
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const [f, npc] = facing(t, id, 2), target = h.spawn(f, 3029, [AT[0] + 6, AT[1], 0]);
  assert.equal(npc.getCombatMethod(), CombatFactory.RANGED_COMBAT, `npc ${id} shoots`);
  CombatFactory.RANGED_COMBAT.start(npc, target);
  const [hit] = CombatFactory.RANGED_COMBAT.hits(npc, target), graphic = npc.getGraphic();
  const seen = { shots: f.shots.map((shot) => shot.id), launch: graphic?.getId() > 0, animation: npc.getAnimation().getId(), delay: hit.getDelay() };
  h.leave(f); f.npcs = [];
  return seen;
}

test("the armies of the God Wars and the frenzied ice trolls shoot at other npcs without a visible shot", (t) => {
  for (const id of [2242, 3166, 3167, 3169, 3170, 3171, 3172, 3173, 3174, 3175, 3176, 3177, 3178, 3179, 3180, 3181, 3182, 3183, 5825]) {
    const { shots, launch } = shotAtNpc(t, id);
    assert.deepEqual({ shots, launch }, { shots: [], launch: false }, `npc ${id}`);
  }
});

test("gnome troops, armoured zombies and the Weiss ice troll show their shot at another npc too", (t) => {
  for (const [id, shot] of [[4974, 9], [12737, 2652], [1876, 276]]) assert.deepEqual(shotAtNpc(t, id).shots, [shot], `npc ${id}`);
});

test("three of them play another attack at an npc than at a player", (t) => {
  for (const [id, atNpc, atPlayer] of [[5825, 284, 1142], [2242, 4320, 6972], [3166, 6955, 6956]]) {
    assert.equal(shotAtNpc(t, id).animation, atNpc, `npc ${id} at an npc`);
    const [f, npc] = facing(t, id, 3);
    npc.getCombatMethod().start(npc, f.player);
    assert.equal(npc.getAnimation().getId(), atPlayer, `npc ${id} at a player`);
    h.leave(f); f.npcs = [];
  }
});
