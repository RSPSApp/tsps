// Run after `yarn build`: node --test tests/construction-build-hammering.test.cjs
// The furniture build flow's hammering, as the rsprox captures of poh_furniture_creation show it:
// prayed pieces (guards, the oubliette floor) with no hammer sound, the dungeon's wall pieces,
// the nail loop's sounds, the materials box and the workbench's flatpacks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, House, Data, Workbench;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  House = require("../plugins/skills/construction/House.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
  Workbench = require("../plugins/skills/construction/Workbench.Construction")._test;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const seq = (name) => core.CacheDefinitions.getSeqId(name);
let nextIndex = 9300;

function builder(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const index = nextIndex++;
  p.setIndex(index); p.setUsername(`hammer${index}`); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  const log = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendSound", (id) => { log.push(["sound", id]); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text) => { log.push(["spam", text]); return sender; });
  t.mock.method(p, "performAnimation", (animation) => log.push(["anim", animation.getId()]));
  for (const id of [core.ItemIdentifiers.HAMMER, core.ItemIdentifiers.SAW]) p.getInventory().add(new core.Item(id, 1), false);
  // A high level, so no level-up joins the build.
  p.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, 99, false).setExperiences(core.Skill.CONSTRUCTION, 13034431, false).setCurrentLevel(core.Skill.CONSTRUCTION, 99, false);
  return { p, log, t };
}

/** Runs the world's tasks one tick at a time, returning what each tick sent. */
function ticks(f, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    f.log.length = 0;
    core.TaskManager.process();
    out.push([...f.log]);
  }
  return out;
}

test("guards and the oubliette's floor pieces are prayed into place, with no hammer sound", () => {
  const pray = seq("human_pray");
  const keys = ["SPIKES", "TENTACLE_POOL", "FLAME_PIT", "ROCNAR", "SKELETON_GUARD", "GUARD_DOG", "HOBGOBLIN", "BABY_RED_DRAGON",
    "HUGE_SPIDER", "TROLL_GUARD", "HELLHOUND", "DEMON", "KALPHITE_SOLDIER", "TOK_XIL", "DAGANNOTH", "STEEL_DRAGON", "RUNE_DRAGON"];
  for (const key of keys) {
    const buildable = Data.BUILDABLE_BY_KEY.get(key);
    assert.equal(buildable.buildAnimationId, pray, key);
    assert.equal(buildable.buildSound, false, key);
  }
  // Every piece bought with coins alone is one of them, or a throne room trap.
  const coinsOnly = [...Data.BUILDABLE_BY_KEY.values()].filter((b) => b.materials.length && b.materials.every((m) => m.itemId === core.ItemIdentifiers.COINS));
  for (const buildable of coinsOnly) assert.ok(keys.includes(buildable.key) || /_TRAP$|TANGLE_VINE/.test(buildable.key), buildable.key);
});

test("hammer() plays the animation, with the sound unless told not to", (t) => {
  const f = builder(t);
  House.hammer(f.p, seq("human_pray"), false);
  assert.deepEqual(f.log, [["anim", seq("human_pray")]]);
  f.log.length = 0;
  House.hammer(f.p);
  assert.deepEqual(f.log, [["anim", seq("human_poh_build")], ["sound", 938]]);
});

test("the dungeon's cages, lights and decorations are built with the wall animation", () => {
  const wall = seq("human_poh_build_wall");
  for (const key of ["OAK_CAGE", "OAK_AND_STEEL_CAGE", "STEEL_CAGE", "SPIKED_CAGE", "BONE_CAGE", "CANDLES", "TORCH", "SKULL_TORCH",
    "DECORATIVE_BLOOD", "DECORATIVE_PIPE", "HANGING_SKELETON"]) {
    const buildable = Data.BUILDABLE_BY_KEY.get(key);
    assert.equal(buildable.buildAnimationId, wall, key);
    assert.notEqual(buildable.buildSound, false, key);
  }
});

test("a flame pit uses up its twenty tinderboxes as a material", (t) => {
  const pit = Data.BUILDABLE_BY_KEY.get("FLAME_PIT");
  assert.deepEqual(pit.materials.map((m) => [m.itemId ?? m.source, m.amount]),
    [[core.ItemIdentifiers.TINDERBOX, 20], [core.ItemIdentifiers.COINS, 125000]]);
  const f = builder(t);
  f.p.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, 99, false).setCurrentLevel(core.Skill.CONSTRUCTION, 99, false);
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 125000), false);
  const refused = House.getBuildMaterials(f.p, {}, null, pit);
  assert.match(refused.messageBox, /^You don't have the right materials:<br><col=ef1020>20 x Tinderbox<\/col>, [^<]*Coins$/);
});

test("the materials box breaks the line after the colon and keeps each amount with its name", (t) => {
  const f = builder(t);
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.PLANK, 2), false);
  const chair = Data.BUILDABLE_BY_KEY.get("CRUDE_WOODEN_CHAIR");
  assert.equal(House.getBuildMaterials(f.p, {}, null, chair).messageBox,
    "You don't have the right materials:<br>2 x Plank, <col=ef1020>2 x Nails</col>");
});

function nailedPiece(nails) {
  return { key: "TEST", buildAnimationId: seq("human_poh_build"), materials: [{ itemId: core.ItemIdentifiers.PLANK, amount: 1 }, { source: "NAILS", amount: nails }] };
}

test("each nail is hammered a tick apart, with the sound on every second nail and on the last", (t) => {
  for (const [nails, sounded] of [[2, [2]], [3, [2, 3]], [6, [2, 4, 6]]]) {
    const f = builder(t);
    f.p.getInventory().add(new core.Item(core.ItemIdentifiers.IRON_NAILS, nails), false);
    let completed = 0;
    House.hammerNails(f.p, nailedPiece(nails), { building: () => true, rest: () => new Map(), complete: () => completed++ });
    const sent = ticks(f, nails + 1);
    assert.deepEqual(sent.map((tick, i) => tick.some(([kind]) => kind === "sound") ? i + 1 : 0).filter(Boolean), sounded, `${nails} nails`);
    assert.ok(sent.slice(0, nails).every((tick) => tick.some(([kind, text]) => kind === "spam" && text === "You use a nail.")));
    assert.equal(completed, 1);
    assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.IRON_NAILS), 0);
  }
});

// rsprox 268 (ticks 2487-2490, shelves), 265 (ticks 733-735, a cat basket) and 2851 (ticks 1547-1555, a shuttered window).
test("the nails before the last play the hammering animation, the last one the piece's own", (t) => {
  const hammering = seq("human_poh_build");
  for (const key of ["WOODEN_SHELVES_1", "CAT_BASKET", "SHUTTERED_WINDOWS"]) {
    const f = builder(t);
    const piece = Data.BUILDABLE_BY_KEY.get(key);
    const nails = House.nailsOf(piece);
    f.p.getInventory().add(new core.Item(core.ItemIdentifiers.IRON_NAILS, nails), false);
    House.hammerNails(f.p, piece, { building: () => true, rest: () => new Map(), complete() {} });
    const played = ticks(f, nails + 1).flat().filter(([kind]) => kind === "anim").map(([, id]) => id);
    assert.notEqual(piece.buildAnimationId, hammering, key);
    assert.deepEqual(played, [...Array(nails - 1).fill(hammering), piece.buildAnimationId], key);
  }
});

// The first tick each piece's build is recorded at: [key, recording, tick]. 75, 85 and 910466 are rev 227, 2856 and up
// rev 230, the rest rev 229.
const RECORDED_BUILDS = {
  human_poh_build: [["STONE_FIREPLACE", 261, 80], ["MARBLE_FIREPLACE", 910466, 20202], ["FIREPIT", 269, 1045], ["FIREPIT_WITH_HOOK", 269, 1201],
    ["ROPE_BELL_PULL", 274, 4201], ["BELL_PULL", 274, 5126], ["POSH_BELL_PULL", 274, 5265],
    ["CLAY_ATTACK_STONE", 2761, 80], ["LIMESTONE_ATTACK_STONE", 2761, 3285], ["MARBLE_ATTACK_STONE", 2761, 4485],
    ["LESSER_MAGICAL_BALANCE", 75, 15536], ["MEDIUM_MAGICAL_BALANCE", 85, 277], ["GREATER_MAGICAL_BALANCE", 2746, 9309]],
  human_poh_build_floor: [["BOXING_RING", 2770, 113], ["FENCING_RING", 2772, 571], ["RANGING_PEDESTALS", 2771, 197], ["BALANCE_BEAM", 2773, 2915],
    ["SIMPLE_ARENA", 2777, 1055], ["ADVANCED_ARENA", 2777, 2347], ["GLORIOUS_ARENA", 2777, 2759],
    ["GRASSLAND_HABITAT", 2791, 1948], ["FOREST_HABITAT", 2791, 6750], ["DESERT_HABITAT", 2792, 42],
    ["POLAR_HABITAT", 2792, 1258], ["VOLCANIC_HABITAT", 2792, 2020],
    ["FLOOR_DECORATION", 2857, 104], ["STEEL_CAGE_TRAP", 2857, 1347], ["TRAP_TRAPDOOR", 2858, 867],
    ["LESSER_MAGIC_CAGE", 2859, 100], ["GREATER_MAGIC_CAGE", 2859, 1982], ["OAK_TRAPDOOR", 2864, 48]],
  human_poh_build_wall: [["BOUNDARY_STONES", 2856, 3773], ["WOODEN_FENCE", 2856, 4220], ["MARBLE_WALL", 2876, 1012],
    ["REDWOOD_FENCE", 2876, 323], ["OAK_DOOR", 2881, 296]],
};
// Not recorded themselves; the pieces above that go in the same space are, and every recorded space has one animation.
const SAME_SPACE = {
  STONE_FIREPLACE: ["CLAY_FIREPLACE"], FIREPIT: ["FIREPIT_WITH_POT"],
  OAK_TRAPDOOR: ["TEAK_TRAPDOOR", "MAHOGANY_TRAPDOOR"], OAK_DOOR: ["STEEL_PLATED_DOOR", "MARBLE_DOOR"],
  BOUNDARY_STONES: ["STONE_WALL", "IRON_RAILINGS", "PICKET_FENCE", "GARDEN_FENCE"], REDWOOD_FENCE: ["OBSIDIAN_FENCE"],
};

test("pieces are built with the animation recorded for them, or for their space", () => {
  for (const [name, builds] of Object.entries(RECORDED_BUILDS)) {
    for (const [recorded, recording, tick] of builds) {
      for (const key of [recorded, ...(SAME_SPACE[recorded] ?? [])]) {
        assert.equal(Data.BUILDABLE_BY_KEY.get(key).buildAnimationId, seq(name), `${key} (${recording}, tick ${tick})`);
      }
    }
  }
  for (const key of ["ROUND_SHIELD", "SQUARE_SHIELD", "KITE_SHIELD"]) { // The throne room's wall decoration space.
    assert.equal(Data.BUILDABLE_BY_KEY.get(key).buildAnimationId, seq("human_poh_build_wall"), key);
  }
});

// The player stays in the bench's house (houseFor) for the whole test; the materials are all carried. The bench's
// oak stool is on the tile south of it, and the player stands east of the stool.
const BENCH_AT = { x: 3000, y: 3000, z: 0 };
const STOOL_AT = { x: 3000, y: 2999, z: 0 };
const BESIDE_STOOL = { x: 3001, y: 2999, z: 0 };
const at = ({ x, y, z }) => new core.Location(x, y, z);

function workbench(f, buildable) {
  if (!f.bench) {
    const stool = new core.GameObject(core.CacheDefinitions.getLocId("poh_stool_2"), at(STOOL_AT), 10, 0, null);
    const { PlayerHouseInstance } = require("../plugins/skills/construction/Instance.Construction");
    const house = Object.assign(Object.create(PlayerHouseInstance.prototype),
      { furnitureObjects: [stool], extraObjects: [], standIns: new Set(), save: { rooms: [] }, allocation: { baseX: 0, baseY: 0 }, getPlayers: () => [f.p] });
    f.bench = { house, limit: 99, location: BENCH_AT, stool };
    f.p.setLocation(at(BESIDE_STOOL));
    f.t.mock.method(f.p, "getPrivateArea", () => house);
    f.t.mock.method(f.p.getPacketSender(), "sendObject", (object) => { f.log.push(["loc", object.getId()]); return f.p.getPacketSender(); });
    f.t.mock.method(House, "houseFor", () => f.bench.house);
    f.t.mock.method(House, "getBuildMaterials", (player, house, target, piece) =>
      new Map(piece.materials.filter((m) => m.itemId != null).map((m) => [m.itemId, m.amount])));
  }
  Workbench.makeFlatpack(f.p, f.bench, buildable);
}

function flatpackWith(f, nails) {
  const [key, flatpack] = [...Workbench.FLATPACK_OF.entries()].find(([k]) => House.nailsOf(Data.BUILDABLE_BY_KEY.get(k)) === nails);
  const buildable = Data.BUILDABLE_BY_KEY.get(key);
  for (const m of buildable.materials) if (m.itemId != null) f.p.getInventory().add(new core.Item(m.itemId, m.amount), false);
  if (nails) f.p.getInventory().add(new core.Item(core.ItemIdentifiers.MITHRIL_NAILS, nails), false);
  return { buildable, flatpack };
}

const SAT_DOWN = () => [["anim", seq("chair_sit")]];
const AT_WORK = () => [["anim", seq("human_use_workbench_stool_2")], ["loc", core.CacheDefinitions.getLocId("poh_invisible_stool_2")]];

test("a flatpack without nails: the player sits on the stool on the pick, works the tick after, the flatpack after 8 ticks", (t) => {
  const f = builder(t);
  const { buildable, flatpack } = flatpackWith(f, 0);
  const xp = f.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
  workbench(f, buildable);
  assert.deepEqual(f.log, SAT_DOWN(), "no hammer sound");
  assert.ok(f.p.getLocation().equals(at(STOOL_AT)), "on the stool");
  assert.equal(f.p.getSkillAnimation(), seq("chair_sit_ready_stool_2"), "the stool's seated pose");
  assert.ok(f.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION) > xp);
  assert.ok(buildable.materials.every((m) => f.p.getInventory().getAmount(m.itemId) === 0), "materials on the pick");
  assert.deepEqual(ticks(f, 1)[0], AT_WORK(), "works at the bench, the stool drawn empty under them");
  ticks(f, Workbench.FLATPACK_TICKS - 2);
  assert.equal(f.p.getInventory().getAmount(flatpack), 0);
  ticks(f, 1);
  assert.equal(f.p.getInventory().getAmount(flatpack), 1);
});

test("a nailed flatpack hammers nail by nail, then the player sits down in place of the last nail's hammer", (t) => {
  const f = builder(t);
  const { buildable, flatpack } = flatpackWith(f, 3);
  const xp = f.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
  workbench(f, buildable);
  assert.deepEqual(f.log, [["anim", seq("human_poh_build")], ["sound", 938]]);
  const sent = ticks(f, 4).map((tick) => tick.filter(([kind]) => kind !== "spam"));
  assert.deepEqual(sent[0], [["anim", seq("human_poh_build")]]);
  assert.deepEqual(sent[1], [["anim", seq("human_poh_build")], ["sound", 938]]);
  assert.deepEqual(sent[2], SAT_DOWN(), "the last nail: silent");
  assert.deepEqual(sent[3], AT_WORK());
  assert.ok(f.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION) > xp, "XP with the last nail");
  ticks(f, Workbench.FLATPACK_TICKS - 4 - 1);
  assert.equal(f.p.getInventory().getAmount(flatpack), 0);
  ticks(f, 1);
  assert.equal(f.p.getInventory().getAmount(flatpack), 1, "8 ticks after the pick");
});

test("seated at the bench, the next flatpack is worked at once, its nails with the hammer's sound only", (t) => {
  const f = builder(t);
  workbench(f, flatpackWith(f, 0).buildable);
  ticks(f, 1);
  f.log.length = 0;
  workbench(f, flatpackWith(f, 0).buildable);
  assert.deepEqual(f.log, [["anim", seq("human_use_workbench_stool_2")]], "no second sit");
  f.log.length = 0;
  workbench(f, flatpackWith(f, 3).buildable);
  assert.deepEqual(f.log, [["sound", 938]]);
  const sent = ticks(f, 3).map((tick) => tick.filter(([kind]) => kind !== "spam"));
  assert.deepEqual(sent, [[], [["sound", 938]], [["anim", seq("human_use_workbench_stool_2")]]]);
  assert.ok(f.p.getLocation().equals(at(STOOL_AT)), "still on the stool");
});

test("the seated player gets up when they walk away, or back off the stool when they leave the house", (t) => {
  const f = builder(t);
  const house = () => f.bench.house;
  workbench(f, flatpackWith(f, 0).buildable);
  ticks(f, 1);
  Workbench.processSeat(f.p, house());
  assert.ok(f.p.getLocation().equals(at(STOOL_AT)), "sitting stays put");
  house().furnitureObjects = [new core.GameObject(f.bench.stool.getId(), at(STOOL_AT), 10, 0, null)];
  t.mock.method(f.p, "getAnimation", () => core.Animation.DEFAULT_RESET_ANIMATION);
  f.log.length = 0;
  Workbench.processSeat(f.p, house());
  assert.deepEqual(f.log, [], "a furniture redraw or an animation reset doesn't get them up");
  f.log.length = 0;
  const walking = t.mock.method(f.p.getMovementQueue(), "hasPendingWork", () => true);
  Workbench.processSeat(f.p, house());
  assert.deepEqual(f.log, [["loc", core.CacheDefinitions.getLocId("poh_stool_2")], ["anim", seq("chair_get_up")]], "the stool back, and up");
  assert.equal(f.p.getSkillAnimation(), 0, "the seated pose ends");
  assert.ok(f.p.getLocation().equals(at(STOOL_AT)), "the walk goes on from the stool");
  f.log.length = 0;
  Workbench.processSeat(f.p, house());
  assert.deepEqual(f.log, [], "once");

  walking.mock.restore();
  f.p.setLocation(at(BESIDE_STOOL));
  workbench(f, flatpackWith(f, 0).buildable);
  ticks(f, 1);
  f.log.length = 0;
  Workbench.standUp(f.p);
  assert.ok(f.p.getLocation().equals(at(BESIDE_STOOL)), "stepped back off the stool");
  assert.deepEqual(f.log, [["loc", core.CacheDefinitions.getLocId("poh_stool_2")], ["anim", seq("chair_get_up")]]);
  assert.equal(f.p.getSkillAnimation(), 0);
});

test("whoever comes in while the player sits, or is there for a redraw, is sent the empty stool after the furniture", (t) => {
  const f = builder(t), visitor = builder(t);
  workbench(f, flatpackWith(f, 0).buildable);
  ticks(f, 1);
  const { house } = f.bench;
  const sent = [];
  t.mock.method(visitor.p.getPacketSender(), "sendObject", (object) => { sent.push(object.getId()); return visitor.p.getPacketSender(); });
  const [full, empty] = ["poh_stool_2", "poh_invisible_stool_2"].map((name) => core.CacheDefinitions.getLocId(name));
  house.refreshFurniture(visitor.p);
  assert.deepEqual(sent.splice(0), [full, empty]);
  const drawn = house.furnitureObjects;
  house.furnitureObjects = [new core.GameObject(full, at(BESIDE_STOOL), 10, 0, null)];
  house.refreshFurniture(visitor.p);
  assert.deepEqual(sent.splice(0), [full], "not once the stool is taken away");
  house.furnitureObjects = drawn;
  Workbench.standUp(f.p);
  house.refreshFurniture(visitor.p);
  assert.deepEqual(sent, [full], "nor once they are up");
});

test("a flatpack still on its way is handed over on logout, and cancelling the player's tasks doesn't lose it", (t) => {
  const f = builder(t);
  const [key, flatpack] = [...Workbench.FLATPACK_OF.entries()].find(([k]) => House.nailsOf(Data.BUILDABLE_BY_KEY.get(k)) === 0);
  const buildable = Data.BUILDABLE_BY_KEY.get(key);
  for (const m of buildable.materials) f.p.getInventory().add(new core.Item(m.itemId, m.amount * 2), false);
  workbench(f, buildable);
  workbench(f, buildable);
  core.TaskManager.cancelTasks(f.p);
  ticks(f, Workbench.FLATPACK_TICKS);
  assert.equal(f.p.getInventory().getAmount(flatpack), 2, "both, after a task cancel");
  for (const m of buildable.materials) f.p.getInventory().add(new core.Item(m.itemId, m.amount), false);
  workbench(f, buildable);
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  assert.equal(f.p.getInventory().getAmount(flatpack), 3, "handed over on logout");
  ticks(f, Workbench.FLATPACK_TICKS);
  assert.equal(f.p.getInventory().getAmount(flatpack), 3, "and only once");
});
