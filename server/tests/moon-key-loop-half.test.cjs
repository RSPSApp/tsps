// Run after `yarn build`: node --test tests/moon-key-loop-half.test.cjs
// The moon key's loop half (Wiki: Loop half of key (moon key)), found while mining, chopping and fishing in Varlamore: every
// plugin loaded, real rocks, trees, stars and spots, every click a client's. Only the key's own roll is fixed.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
if (process.platform === "win32") {
  delete process.env.TSPS_WORLD_ADMIN_SOCKET;
  process.env.WORLD_ADMIN_PORT = "0";
}
const Star = require("../plugins/skills/shootingstars/Star.ShootingStars");
const { DATA } = require("../plugins/skills/shootingstars/Common.ShootingStars");

const HALF = 30107;
const LINE = "You find a key half!";
const PER_CHANCE = 150;
const { random } = Math;
/** Where each is gathered: the tile the player starts on, and the loc. */
const WILLOW = { tile: [1380, 3318], loc: 10829, at: [1379, 3316], tool: "DRAGON_AXE", event: "woodcutting:success" };
const IRON = { tile: [1226, 3045], loc: 11365, at: [1226, 3046], tool: "DRAGON_PICKAXE", event: "mining:success" };
const CAM_TORUM_MITHRIL = { tile: [1505, 9543, 1], loc: 11373, at: [1504, 9544], tool: "DRAGON_PICKAXE", event: "mining:success" };
/** The Custodia Mountains, north of the league map's last square. */
const CUSTODIA_IRON = { tile: [1285, 3412], loc: 11364, at: [1284, 3412], tool: "DRAGON_PICKAXE", event: "mining:success" };
const LUMBRIDGE = [3222, 3218];
const COAST = [1771, 2967];
const COAST_SPOT = [4476, [1771, 2966], "Harpoon"];
const PARK = [1738, 3100];
const PARK_SPOT = [1738, 3101];
/** The northernmost of Varlamore's sites, in the Custodia Mountains. */
const STAR_SITE = DATA.sites.findIndex(({ name }) => name === "Custodia Mountains mine");
let core, api, keyRoll;
const caught = [];

before(async () => {
  // The fixture lands a real star and records its discoverer. Keep both off the world's noticeboard.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  const star = DATA.sites[STAR_SITE];
  ({ core, api } = await World.start([WILLOW.tile, IRON.tile, CAM_TORUM_MITHRIL.tile, CUSTODIA_IRON.tile, LUMBRIDGE, COAST, PARK, [star.x, star.y]]));
  for (const name of ["mining:success", "woodcutting:success", "fishing:success"]) {
    api.onCustomEvent(name, (event) => caught.push({ name, player: event.player, petBase: event.petBase }));
  }
  Math.random = () => {
    const { stack } = new Error();
    // The pond's own table: no jewel, house keys, and its own loop half missed.
    return /LoopHalf\.KeyChests/.test(stack) ? keyRoll : /\brollTable\b/.test(stack) ? 1 - 1e-9 : random();
  };
});
after(() => { Math.random = random; World.stop(); });

function gatherer(t, tile, tool, roll) {
  const it = World.player(t, tile);
  for (const skill of ["MINING", "WOODCUTTING", "FISHING"]) {
    it.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  it.getInventory().adds(core.ItemIdentifiers[tool], 1);
  keyRoll = roll;
  World.tick(1);
  return it;
}
const halves = (it) => it.getInventory().getAmount(HALF);
/** Clicks, again when the session ended without one, until the player has gathered once. The event's petBase. */
async function gatherOnce(it, click) {
  const from = caught.length;
  const got = () => caught.slice(from).find(({ player }) => player === it);
  for (let tries = 0; tries < 6 && !got(); tries++) {
    await click();
    World.until(got, 40);
  }
  assert.ok(got(), `nothing gathered: ${it.messages.slice(-3)}`);
  return got();
}
const clickLoc = (it, { loc, at }) => () => World.send(it, { type: "object_option", id: loc, x: at[0], y: at[1], clickType: 1 });

for (const [what, place] of [["a willow", WILLOW], ["an iron rock", IRON], ["mithril down in Cam Torum's mine", CAM_TORUM_MITHRIL],
  ["an iron rock in the Custodia Mountains", CUSTODIA_IRON]]) {
  test(`${what}: 1 in its base over 150, floored`, async (t) => {
    const won = gatherer(t, place.tile, place.tool, 0);
    const { name, petBase } = await gatherOnce(won, clickLoc(won, place));
    assert.equal(name, place.event);
    assert.equal(halves(won), 1);
    assert.equal(won.messages.filter((line) => line === LINE).length, 1);

    const chance = Math.floor(petBase / PER_CHANCE);
    const just = gatherer(t, place.tile, place.tool, 1 / chance - 1e-9);
    await gatherOnce(just, clickLoc(just, place));
    assert.equal(halves(just), 1, `just under 1/${chance}`);
    const missed = gatherer(t, place.tile, place.tool, 1 / chance);
    await gatherOnce(missed, clickLoc(missed, place));
    assert.deepEqual([halves(missed), missed.messages.includes(LINE)], [0, false]);
  });
}

/** One of the map's own fishing spots, with the option that `tool` answers. */
function spotAt(t, id, [x, y], option) {
  let npc = World.npcs((each) => each.getId() === id && each.getLocation().getX() === x && each.getLocation().getY() === y)[0];
  if (!npc) {
    npc = core.NPC.create(id, new core.Location(x, y, 0));
    core.World.getNpcs().add(npc);
    t.after(() => core.World.getNpcs().remove(npc));
  }
  const clickType = core.NpcDefinition.forId(id).getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${id} has no ${option}`);
  return (it) => () => World.send(it, { type: "npc_option", index: npc.getIndex(), clickType });
}

test("fishing off the coast gives it too, and once a catch", async (t) => {
  const fish = spotAt(t, ...COAST_SPOT);
  const it = gatherer(t, COAST, "DRAGON_HARPOON", 0);
  const { name, petBase } = await gatherOnce(it, fish(it));
  assert.equal(name, "fishing:success");
  assert.ok(Math.floor(petBase / PER_CHANCE) > 1);
  assert.equal(halves(it), caught.filter(({ player }) => player === it).length);
});

test("a crashed star counts as mining", async (t) => {
  const site = DATA.sites[STAR_SITE];
  const star = Star.land(site, 1, STAR_SITE);
  t.after(() => Star.remove(star));
  assert.ok(World.until(() => Star.isLanded(star), DATA.landingTicks + 5));
  const it = gatherer(t, [site.x - 1, site.y], "DRAGON_PICKAXE", 0);
  const { petBase } = await gatherOnce(it, clickLoc(it, { loc: star.object.getId(), at: [star.x, star.y] }));
  assert.equal(petBase, DATA.mining.petBase);
  assert.ok(halves(it) >= 1);
});

test("the park pond keeps the chance on its own table: this roll never adds a second", async (t) => {
  const fish = spotAt(t, core.NpcIdentifiers.FISHING_SPOT_101, PARK_SPOT, "Cast");
  const it = gatherer(t, PARK, "BIG_FISHING_NET", 0);
  await fish(it)();
  assert.ok(World.until(() => it.getInventory().getAmount(core.ItemIdentifiers.HOUSE_KEYS) >= 2, 300), "two catches, which stack");
  assert.equal(halves(it), 0);
});

test("nothing outside Varlamore", async (t) => {
  const it = gatherer(t, LUMBRIDGE, "DRAGON_AXE", 0);
  const tree = new core.GameObject(core.ObjectIdentifiers.TREE, new core.Location(LUMBRIDGE[0] + 1, LUMBRIDGE[1], 0), 10, 0, null);
  core.ObjectManager.register(tree, true);
  t.after(() => core.ObjectManager.deregister(tree, true));
  await gatherOnce(it, clickLoc(it, { loc: core.ObjectIdentifiers.TREE, at: [LUMBRIDGE[0] + 1, LUMBRIDGE[1]] }));
  assert.deepEqual([halves(it), it.messages.includes(LINE)], [0, false]);
});

test("Varlamore reaches the Border Guard's bridge, and Vatrachos Island and Kourend's coast are not in it", () => {
  const { inVarlamore } = require("../plugins/skills/Varlamore");
  const at = (x, y) => inVarlamore(new core.Location(x, y, 0));
  assert.ok(at(1294, 3412), "the mountains' yews");
  assert.ok(at(1188, 3415), "the Stranglewood's north");
  assert.ok(at(1270, 3442), "the Border Guard");
  assert.equal(at(1270, 3443), false);
  assert.equal(at(1504, 3419), false, "Land's End");
  assert.equal(at(1893, 2970), false, "Vatrachos Island");
});

/** Fills every slot but one, which the log or ore takes. */
function leaveOneSlot(it) {
  const inventory = it.getInventory();
  while (inventory.getFreeSlots() > 1) inventory.adds(core.ItemIdentifiers.BUCKET, 1);
}
const dropped = (it) => core.ItemOnGroundManager.ownedBy(it.getUsername()).filter((stack) => stack.getItem().getId() === HALF);

test("with a full inventory it falls at the player's feet", async (t) => {
  const it = gatherer(t, IRON.tile, IRON.tool, 0);
  leaveOneSlot(it);
  await gatherOnce(it, clickLoc(it, IRON));
  assert.equal(halves(it), 0);
  assert.equal(it.messages.filter((line) => line === LINE).length, 1);
  const [stack] = dropped(it);
  assert.ok(stack.getPosition().equals(it.getLocation()));
});

test("so does the pond's own, and with room it goes into the inventory; both with the same line", (t) => {
  const Fishing = require("../plugins/skills/Fishing.plugin");
  const { FISH, TOOLS } = Fishing;
  for (const full of [false, true]) {
    const it = gatherer(t, PARK, "BIG_FISHING_NET", 1);
    if (full) leaveOneSlot(it);
    Fishing.landCatch(it, TOOLS.PARK_NET, Fishing.findTool(it, TOOLS.PARK_NET), [FISH.PARK_HOUSE_KEYS, FISH.PARK_LOOP_HALF]);
    assert.deepEqual([halves(it), dropped(it).length], full ? [0, 1] : [1, 0]);
    assert.equal(it.messages.filter((line) => line === LINE).length, 1);
  }
});
