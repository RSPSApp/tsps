// From server/: node --test tests/superior-slayer-leaves.test.cjs (after yarn build).
//
// A superior Slayer monster waits for its player, and leaves when they ignore it or are gone (docs/slayer.md,
// Superiors waiting and leaving). Every plugin, real logins and logouts, World.process ticks, and each superior
// brought by a kill on the task.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Data = require("../plugins/skills/slayer/Data.Slayer");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const { isSuperior } = require("../plugins/skills/slayer/Superiors.Slayer");
const { unlockBit } = require("../plugins/skills/data/slayer-superiors.json");

const ROCK_HAMMER = 4162;
const AT = [3222, 3218, 0];
const FAR = [3222, 3318, 0];
let core, World, api;
let chance = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  World = core.World;
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("SuperiorLeavesTest");
  api.onCustomEvent("slayer:superior-spawn", (rule) => { rule.chance = chance; });
  for (const [x, y] of [AT, FAR]) core.RegionManager.loadMapFiles(x, y, true);
});
after(() => PM.emitServerShutdown({}));

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };

function login(t, name, at = AT) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  player.getSession().setPlayer(player);
  player.setLocation(new core.Location(...at));
  World.getAddPlayerQueue().push(player);
  ticks(1);
  assert.ok(player.isRegistered(), "logged in");
  PM.emitPlayerLogin({ player, username: name });
  for (const skill of ["HITPOINTS", "SLAYER", "ATTACK", "STRENGTH", "DEFENCE"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  player.setAutoRetaliate(false);
  t.after(() => {
    for (const npc of superiors(player)) PM.removeNpc(npc);
    if (player.isRegistered()) logout(player);
  });
  return player;
}

function logout(player) {
  player.getCombat().reset();
  player.requestLogout();
  for (let i = 0; i < 40 && player.isRegistered(); i++) ticks(1);
  assert.equal(player.isRegistered(), false, "logged out");
}

function onTask(player, task) {
  const id = [...Data.get().taskById.values()].find((entry) => entry.displayName === task).id;
  for (const [name, value] of [["slayer_target", id], ["slayer_count", 10], ["slayer_count_original", 10]]) {
    player.getPacketSender().sendConfig(CacheDefinitions.getVarpId(name), value);
  }
  require("../plugins/skills/slayer/Rewards.Slayer").setUnlockBit(player, unlockBit, true);
}

const strike = (player, npc, damage, delay = 0) => CombatFactory.addPendingHit(new core.PendingHit(player, npc, CombatFactory.getMethod(player),
  { delay, damage, rollAccuracy: false }));

const superiors = (player) => World.getNpcsOwnedBy(player).filter((npc) => isSuperior(npc) && npc.isRegistered() && !npc.isDyingFunction());

/** The player kills one of the task's monsters. */
function kill(t, player, name) {
  const id = Array.from({ length: CacheDefinitions.getCounts().npcs }, (_, i) => i).find((each) => {
    const type = CacheDefinitions.getNpc(each);
    return type?.name === name && (type.actions ?? []).includes("Attack");
  });
  const at = player.getLocation();
  const npc = PM.spawnNpc({ id, x: at.getX() + 1, y: at.getY(), z: at.getZ(), wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  t.after(() => { if (npc.isRegistered()) PM.removeNpc(npc); });
  ticks(1);
  strike(player, npc, npc.getHitpoints());
  for (let i = 0; i < 20 && npc.isRegistered(); i++) {
    ticks(1);
    if (npc.isDyingFunction() || !player.getInventory().contains(ROCK_HAMMER)) continue;
    UseItemPacketListener.itemOnNpc(player, 0, npc.getIndex(), ROCK_HAMMER, player.getInventory().getSlotForItemId(ROCK_HAMMER));
  }
  assert.ok(!npc.isRegistered(), `${name} killed`);
}

/** Its superior, `wait` ticks after it appeared. */
function superiorOf(t, player, { name = "Crawling Hand", task = "Crawling Hands", superior = "Crushing hand", wait = 10 } = {}) {
  chance = 1;
  onTask(player, task);
  let since = null;
  t.mock.method(player, "sendMessage", (line) => { if (/A superior foe has appeared/.test(line)) since = World.getProcessCycle(); });
  kill(t, player, name);
  assert.ok(since != null, "a superior appeared");
  const found = superiors(player);
  assert.deepEqual(found.map((npc) => npc.getDefinition().getName()), [superior]);
  const age = () => World.getProcessCycle() - since;
  ticks(Math.max(0, wait - age()));
  return { npc: found[0], age };
}

/** Ticks until it is gone. */
function goneAt({ npc, age }, most = 260) {
  while (npc.isRegistered() && age() < most) ticks(1);
  assert.ok(!npc.isRegistered(), `still there ${age()} ticks after it appeared`);
  return age();
}

test("ignored, it never attacks and leaves after 200 ticks", (t) => {
  const player = login(t, "supignore");
  const superior = superiorOf(t, player);
  let attacked = false;
  t.mock.method(player.getCombat(), "setUnderAttack", () => { attacked = true; });
  assert.equal(goneAt(superior), 200);
  assert.equal(attacked, false);
});

test("a fight starts the 200 ticks again, and it fights back", (t) => {
  const player = login(t, "supfight");
  const superior = superiorOf(t, player, { wait: 150 });
  strike(player, superior.npc, 1);
  ticks(1);
  const hit = superior.age() - superior.npc.getCombat().ticksSinceAttackedByPlayer();
  ticks(3);
  assert.ok(superior.npc.getCombat().getTarget() === player, "it turns on the player");
  player.setHitpoints(99);
  while (superior.npc.isRegistered() && superior.age() < 400) { player.setHitpoints(99); ticks(1); }
  assert.equal(superior.age(), hit + 200);
});

for (const [name, task, superior] of [["Kurask", "Kurask", "King kurask"], ["Elder custodian stalker", "Custodian Stalkers", "Ancient Custodian"],
  ["Basilisk Knight", "Basilisks", "Basilisk Sentinel"]]) {
  test(`${superior} starts no fight either`, (t) => {
    const player = login(t, "suppassive");
    player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.LEAF_BLADED_BATTLEAXE, 1)); // all that hurts a kurask
    const { npc } = superiorOf(t, player, { name, task, superior });
    player.moveTo(new core.Location(npc.getLocation().getX() - 1, npc.getLocation().getY(), 0));
    for (let i = 0; i < 30; i++) {
      ticks(1);
      assert.ok(npc.getCombat().getTarget() == null, `it waits, tick ${i}`);
    }
  });
}

test("another player's superior is refused with its own line", (t) => {
  const { npc } = superiorOf(t, login(t, "supowner"));
  const other = login(t, "supother");
  const lines = [];
  t.mock.method(other, "sendMessage", (line) => { lines.push(line); });
  other.getCombat().attack(npc);
  ticks(2);
  assert.equal(lines[0], "That is not your superior creature.");
  assert.equal(npc.getCombat().ticksSinceAttackedByPlayer(), Infinity);
});

test("the Dreadborn Araxyte attacks first", (t) => {
  const player = login(t, "suparaxyte");
  const { npc } = superiorOf(t, player, { name: "Araxyte", task: "Araxytes", superior: "Dreadborn Araxyte", wait: 0 });
  assert.ok(npc.getCombat().getTarget() === player);
});

for (const [when, age, far] of [["it would leave ignored", 198, false], ["its player is found gone", 48, true]]) {
  test(`a killing hit on its way when ${when} still kills it`, (t) => {
    const player = login(t, "supinair");
    const superior = superiorOf(t, player, { wait: age });
    strike(player, superior.npc, superior.npc.getHitpoints(), 4);
    if (far) player.moveTo(new core.Location(...FAR));
    ticks(3);
    assert.ok(superior.npc.isRegistered() && !superior.npc.isDyingFunction(), "the hit has not landed");
    ticks(2);
    assert.ok(superior.npc.isDyingFunction(), "killed");
  });
}

test("a hit on its way that does not kill it buys no more time once its player is gone", (t) => {
  const player = login(t, "supweak");
  const superior = superiorOf(t, player, { wait: 48 });
  strike(player, superior.npc, 1, 4);
  player.moveTo(new core.Location(...FAR));
  const gone = goneAt(superior);
  assert.ok(gone > 50 && gone <= 54, `gone at ${gone}`);
});

test("its player logs out: gone at the next 30-second check, and another player's stays", (t) => {
  const player = login(t, "supleaves");
  const other = login(t, "supstays", FAR);
  const superior = superiorOf(t, player);
  const theirs = superiorOf(t, other, { wait: 0 });
  logout(player);
  assert.equal(goneAt(superior), 50);
  assert.ok(theirs.npc.isRegistered());
  assert.ok(theirs.npc.getOwner() === other);
});

test("back before the check, they find it still theirs", (t) => {
  const superior = superiorOf(t, login(t, "suprelog"));
  logout(superior.npc.getOwner());
  assert.ok(superior.npc.isRegistered(), "it waits for the check");
  const back = login(t, "suprelog");
  assert.ok(superior.npc.getOwner() === back);
  ticks(60);
  assert.ok(superior.npc.isRegistered(), "it found its player");
  const before = superior.npc.getHitpoints();
  back.getCombat().attack(superior.npc);
  for (let i = 0; i < 60 && superior.npc.getHitpoints() === before; i++) ticks(1);
  assert.ok(superior.npc.getHitpoints() < before, "and they can fight it");
});

test("its player teleports or dies: gone at the next check", (t) => {
  const player = login(t, "supaway");
  const left = superiorOf(t, player);
  player.moveTo(new core.Location(...FAR));
  assert.equal(goneAt(left), 50);

  const died = superiorOf(t, player);
  player.setHitpoints(0);
  assert.equal(goneAt(died), 50);
  assert.ok(player.getHitpoints() > 0 && player.getLocation().getDistance(new core.Location(...FAR)) > 50, "back at their respawn point");
});

test("one left at 0 hitpoints for its hammer leaves too", (t) => {
  const player = login(t, "supgargoyle");
  player.getInventory().add(new core.Item(ROCK_HAMMER, 1), false);
  const superior = superiorOf(t, player, { name: "Gargoyle", task: "Gargoyles", superior: "Marble gargoyle" });
  strike(player, superior.npc, superior.npc.getHitpoints());
  ticks(3);
  assert.equal(superior.npc.getHitpoints(), 0);
  logout(player);
  assert.equal(goneAt(superior), 50);
});

test("no other comes while one stands", (t) => {
  const player = login(t, "supone");
  const superior = superiorOf(t, player);
  kill(t, player, "Crawling Hand");
  assert.equal(superiors(player).length, 1);
  PM.removeNpc(superior.npc);
  ticks(2);
  kill(t, player, "Crawling Hand");
  assert.equal(superiors(player).length, 1, "the next one, once it is gone");
  PM.removeNpc(superiors(player)[0]);
});
