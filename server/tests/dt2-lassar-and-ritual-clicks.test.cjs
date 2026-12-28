// Run after `yarn build`: node --test tests/dt2-lassar-and-ritual-clicks.test.cjs
// Desert Treasure II: a second click on the ritual site's rocks starts nothing while Vardorvis's scene plays, a login in
// Lassar's Shadow Realm has the sanity HUD, and a puddle doesn't take a player who is elsewhere by the tick it moves them.
// The two scenes as recorded in rsprox_transcripts/226/01703.txt; it has no login in Lassar, so the HUD after one is inferred.
// Real engine: every plugin loaded, real logins, logouts, clicks, saves and World ticks; only the socket is fake.
// Supplied, not played: the account, its quest progress and where it stands.
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("dt2-lassar-and-ritual-clicks");
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
const { planSetup, applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");

const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7, PREFIX = "desert-treasure-ii:", LASSAR = `${PREFIX}lassar`;
const OVERLAY = (161 << 16) | 1, SANITY_HUD = 834, MINIMAP_STATE = 6719;
const PUDDLE = 48199, BY_PUDDLE = [2617, 6405, 0], IN_SHADOW = [2362, 6406, 0], ODD_FIGURE = 12203;
const ROCKS = 49495, BY_ROCKS = [1117, 3429, 0], CUTSCENE_VARDORVIS = 12228;
const ELSEWHERE = [3213, 3424, 0];
let core, I, next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; },
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** Enters the world on the saved character (a new one the first time). */
function login(name) {
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  let queued = [];
  player.getSession().setTurnPacketProcessor(() => { const now = queued; queued = []; for (const action of now) action(); });
  const v = {
    name, player,
    ticks(count) {
      for (let i = 0; i < count; i++) {
        if (player.getHitpoints() > 0) player.setHitpoints(99);
        World.process();
      }
    },
    /** One tick with `action` as the player's click in it. */
    click(action) { queued.push(action); v.ticks(1); },
    clickObject(id, x, y, option) { v.click(() => new ObjectActionPacketListener().executeAction(player, id, x, y, 1, option)); },
    move(at) { player.moveTo(new core.Location(...at)); },
    at() { const at = player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; },
    overlay: () => player.getPacketSender().getSubInterfaceAt(OVERLAY)?.groupId,
    minimapHidden: () => (player.getPacketSender().getVarbit(MINIMAP_STATE) ?? 0) !== 0,
    lassar: () => player.getAttribute(LASSAR),
  };
  v.ticks(3);
  return v;
}

/** A new account in the quest's chapters, standing at `at`. */
function enter(t, at, attributes) {
  const v = login(`dtl${next++}`);
  t.after(() => { const player = World.getPlayerByName(v.name); if (player) World.removeNow(player); });
  applySetup(v.player, planSetup({ skills: { hitpoints: 99 }, quests: { all: "complete", [QUEST]: CHAPTERS_STAGE } }, core), core);
  for (const [key, value] of Object.entries(attributes)) v.player.setAttribute(PREFIX + key, value);
  v.move(at);
  v.ticks(2);
  return v;
}

/** Out by the logout button, saved, and in again. */
async function relog(v) {
  v.player.requestLogout();
  for (let i = 0; i < 20 && World.getPlayerByName(v.name); i++) World.process();
  assert.ok(!World.getPlayerByName(v.name), "logged out");
  await GameConstants.PLAYER_PERSISTENCE.flush();
  return login(v.name);
}

const LASSAR_STATE = { rope: true, ropeTied: true, entered: true, inShadow: false, cameTo: true };
function byPuddle(t) {
  const v = enter(t, BY_PUDDLE, { lassar: LASSAR_STATE });
  v.player.getInventory().adds(I.BLACKSTONE_FRAGMENT, 1);
  return v;
}
const usePuddle = (v) => v.clickObject(PUDDLE, 2618, 6404, "Use");
const FRAGMENT_OPTION = 2;
const useFragment = (v) => v.click(() => {
  const slot = v.player.getInventory().getItems().findIndex((item) => item?.getId() === I.BLACKSTONE_FRAGMENT);
  ItemActionPacketListener.handleAction(v.player, core.Inventory.INTERFACE_ID, I.BLACKSTONE_FRAGMENT, slot, FRAGMENT_OPTION, "Activate");
});

test("a login in the Shadow Realm has the sanity HUD, and it goes as the player leaves Lassar", async (t) => {
  let v = byPuddle(t);
  usePuddle(v);
  v.ticks(8);
  assert.deepEqual(v.at(), IN_SHADOW);
  assert.equal(v.overlay(), SANITY_HUD);
  v = await relog(v);
  assert.deepEqual(v.at(), IN_SHADOW, "still in the Shadow Realm");
  assert.equal(v.lassar().inShadow, true);
  assert.equal(v.overlay(), SANITY_HUD, "the HUD is back");
  v.ticks(10);
  assert.equal(v.overlay(), SANITY_HUD, "and stays");
  v.move(ELSEWHERE);
  v.ticks(2);
  assert.equal(v.overlay(), undefined, "it is gone outside Lassar");
  v = await relog(v);
  assert.equal(v.overlay(), undefined, "and a login there has none");
});

test("a login in the material Lassar has no sanity HUD", async (t) => {
  const v = await relog(byPuddle(t));
  assert.deepEqual(v.at(), BY_PUDDLE);
  assert.equal(v.overlay(), undefined);
});

test("a lost connection in the Whisperer's quest fight ends it: the login has no fight, and the next one has its HUD", async (t) => {
  const { sessionOf } = require("../plugins/bosses/whisperer/Site.Whisperer");
  let v = enter(t, [2655, 6374, 0], { lassar: { ...LASSAR_STATE, cathedralTentacles: true, cathedralEntered: true } });
  v.player.getInventory().adds(I.BLACKSTONE_FRAGMENT, 1);
  const disturb = () => {
    const figure = [...World.getNpcs()].find((npc) => npc?.getId?.() === ODD_FIGURE);
    assert.ok(figure, "the Odd Figure is there");
    const index = figure.getCurrentDefinition(v.player).getActions().findIndex((action) => action === "Disturb") + 1;
    v.click(() => new NPCOptionPacketListener().executeOption(v.player, figure.getIndex(), index));
    v.ticks(8);
  };
  disturb();
  assert.ok(sessionOf(v.player), "the fight is on");
  assert.equal(v.overlay(), SANITY_HUD);
  v.player.getForcedLogoutTimer().start(0);
  v.player.getSession().getChannel().close();
  for (let i = 0; i < 120 && World.getPlayerByName(v.name); i++) v.ticks(1);
  assert.ok(!World.getPlayerByName(v.name), "gone");
  await GameConstants.PLAYER_PERSISTENCE.flush();
  v = login(v.name);
  assert.ok(!sessionOf(v.player));
  assert.equal(v.overlay(), undefined, "no fight, no HUD");
  v.move([2655, 6374, 0]);
  v.ticks(1);
  disturb();
  assert.ok(sessionOf(v.player), "the figure can be disturbed again");
  assert.equal(v.overlay(), SANITY_HUD);
});

test("the puddle and the fragment take a player who stays there and back", (t) => {
  const v = byPuddle(t);
  usePuddle(v);
  v.ticks(8);
  assert.deepEqual(v.at(), IN_SHADOW);
  assert.equal(v.minimapHidden(), false);
  useFragment(v);
  v.ticks(8);
  assert.deepEqual(v.at(), [2618, 6406, 0]);
  assert.equal(v.lassar().inShadow, false);
});

// Ticks counted from the fragment's click, as recorded in 226/01703.
/** Into the Shadow Realm and out again, `sanity` left; then the HUD and the sanity of each tick after the click's own. */
function backWith(t, sanity, sinceLoss = 0) {
  const v = byPuddle(t);
  usePuddle(v);
  v.ticks(8);
  v.player.setAttribute(LASSAR, { ...v.lassar(), sanity: sanity + 1 });
  if (sinceLoss) {
    v.ticks(1);
    // A shadow blocker beside the player holds the drain (devices are kept by their material tile).
    v.player.setAttribute(LASSAR, { ...v.lassar(), placed: { "2619,6406": I.SHADOW_BLOCKER } });
    v.ticks(sinceLoss - 1);
  }
  useFragment(v);
  v.watch = (ticks) => Array.from({ length: ticks }, () => { v.ticks(1); return [v.overlay() === SANITY_HUD, v.lassar().sanity]; });
  return v;
}
const from = (seen, tick) => seen.slice(tick - 1).map(([, sanity]) => sanity);
const hudTicks = (seen) => seen.flatMap(([up], i) => up ? [i + 1] : []);
const span = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => first + i);

test("the Shadow Realm takes the first sanity the tick after the HUD is up", (t) => {
  // Used on tick 14584, the HUD up on 14588, 99 on 14589 and one less on each tick after.
  const v = byPuddle(t);
  usePuddle(v);
  const seen = [];
  for (let i = 1; i <= 8; i++) { v.ticks(1); seen.push([v.overlay() === SANITY_HUD, v.lassar().sanity ?? 100]); }
  assert.deepEqual(from(seen, 1), [100, 100, 100, 100, 99, 98, 97, 96]);
  assert.deepEqual(hudTicks(seen), span(4, 8));
});

test("back from the Shadow Realm sanity returns by tens and the HUD closes three ticks after it is full", (t) => {
  // 262004-263059: used at 24 on tick 12520, the HUD back on 12524, 34 on 12529, 100 on 12536, closed on 12539.
  const v = backWith(t, 24);
  assert.equal(v.lassar().sanity, 24);
  const seen = v.watch(24);
  assert.deepEqual(from(seen, 1).slice(0, 8), Array(8).fill(24));
  assert.deepEqual(from(seen, 9).slice(0, 9), [34, 44, 54, 64, 74, 84, 94, 100, 100]);
  assert.deepEqual(hudTicks(seen), span(4, 18));
  assert.equal(v.overlay(), undefined);
});

test("sanity the realm has left alone for a while returns as the HUD does", (t) => {
  // 309171-309778: used at 64 on tick 14856, ten ticks after the last loss: 74 on 14860, 100 on 14863, closed on 14866.
  const seen = backWith(t, 64, 10).watch(14);
  assert.deepEqual(from(seen, 1).slice(0, 8), [64, 64, 64, 74, 84, 94, 100, 100]);
  assert.deepEqual(hudTicks(seen), span(4, 9));
});

test("a puddle used before the HUD has closed keeps it for the second trip", (t) => {
  // 266717-267325: full on tick 12657, the puddle used on 12659, the HUD back on 12664.
  const v = backWith(t, 74);
  v.watch(12);
  assert.equal(v.lassar().sanity, 100);
  assert.equal(v.overlay(), SANITY_HUD);
  v.move(BY_PUDDLE);
  v.ticks(1);
  usePuddle(v);
  const seen = v.watch(20);
  assert.deepEqual(v.at(), IN_SHADOW);
  assert.deepEqual(hudTicks(seen), span(4, 20), "nothing closes it in the Shadow Realm");
});

test("the HUD goes with a player who leaves Lassar while sanity returns, and stays gone", (t) => {
  // 234/03281 and two more close it on the tick of the teleport's landing, 226/01703 as the house loads.
  const v = backWith(t, 24);
  v.watch(10);
  assert.equal(v.overlay(), SANITY_HUD);
  v.move(ELSEWHERE);
  v.ticks(1);
  assert.equal(v.overlay(), undefined);
  assert.deepEqual(hudTicks(v.watch(15)), []);
});

test("a login with sanity still returning goes on without the HUD", async (t) => {
  let v = backWith(t, 24);
  v.watch(10);
  v = await relog(v);
  assert.equal(v.lassar().inShadow, false);
  v.ticks(12);
  assert.equal(v.lassar().sanity, 100);
  assert.equal(v.overlay(), undefined);
});

for (const [name, start, inShadow] of [
  ["the puddle", (t) => { const v = byPuddle(t); usePuddle(v); return v; }, false],
  ["the fragment's way back", (t) => { const v = byPuddle(t); usePuddle(v); v.ticks(8); useFragment(v); return v; }, true],
]) test(`${name} leaves a player be who was moved elsewhere before its move, or after it`, (t) => {
  for (const wait of [0, 1, 2, 3]) {
    const v = start(t);
    const from = v.at();
    v.ticks(wait);
    v.move(ELSEWHERE);
    v.ticks(1);
    assert.deepEqual(v.at(), ELSEWHERE, `moved after ${wait}`);
    v.ticks(7);
    assert.deepEqual(v.at(), ELSEWHERE, `moved after ${wait}: not taken back`);
    if (wait === 0) assert.equal(v.lassar().inShadow, inShadow, `the realm they left from ${from}`);
    assert.equal(v.overlay(), undefined, `moved after ${wait}: the screen is open`);
    assert.equal(v.minimapHidden(), false, `moved after ${wait}: their minimap is back`);
    assert.equal(v.player.getMovementQueue().isMovementBlocked(), false, `moved after ${wait}: they can walk`);
    v.move(BY_PUDDLE);
    v.player.setAttribute(LASSAR, { ...v.lassar(), inShadow: false });
    v.ticks(1);
    usePuddle(v);
    v.ticks(8);
    assert.deepEqual(v.at(), IN_SHADOW, `moved after ${wait}: the puddle takes them again`);
    World.removeNow(v.player);
  }
});

/** The rocks clicked for the first time, and what the scene does from then on. */
function atRocks(t) {
  const v = enter(t, BY_ROCKS, { "vardorvis-progress": 16 });
  v.entered = 0;
  v.fades = 0;
  v.pans = 0;
  v.actors = 0;
  PM.createApi(`ritual-${v.name}`).onCustomEvent("vardorvis:quest-enter", ({ player }) => { if (player === v.player) v.entered++; });
  const sender = v.player.getPacketSender();
  const open = sender.mountSubInterface.bind(sender), arc = sender.sendCameraMoveArc.bind(sender);
  sender.mountSubInterface = (...args) => { if (args[1] === 174) v.fades++; return open(...args); };
  sender.sendCameraMoveArc = (...args) => { v.pans++; return arc(...args); };
  v.rocks = () => v.clickObject(ROCKS, 1118, 3428, "Climb-into");
  v.count = () => [...World.getNpcs()].filter((npc) => npc?.getId?.() === CUTSCENE_VARDORVIS && npc.getOwner?.() === v.player).length;
  v.inside = () => v.player.getPrivateArea() !== null;
  /** Ticks until they are in the site, the most of the scene's Vardorvises seen meanwhile kept. */
  v.untilInside = (limit) => { let n = 0; for (; n < limit && !v.inside(); n++) { v.ticks(1); v.actors = Math.max(v.actors, v.count()); } return n; };
  v.rocks();
  return v;
}

test("a second click on the ritual site's rocks starts nothing while the scene plays", (t) => {
  const once = atRocks(t);
  const length = once.untilInside(40);
  once.ticks(6);
  assert.ok(once.inside());
  const scene = [once.entered, once.pans, once.actors, once.fades];
  assert.deepEqual(scene.slice(0, 3), [1, 1, 1]);
  for (const gap of [0, 1, 2, 3, 8, 20]) {
    const v = atRocks(t);
    v.ticks(gap);
    v.rocks();
    assert.equal(v.untilInside(40) + gap + 1, length, `clicked again after ${gap}: on time`);
    v.ticks(6);
    assert.deepEqual([v.entered, v.pans, v.actors, v.fades], scene, `clicked again after ${gap}: one scene`);
    assert.equal(v.count(), 0);
    assert.equal(v.minimapHidden(), false);
  }
});

test("the ritual site's rocks take a player again who left the scene, at once", (t) => {
  for (const wait of [0, 1, 5, 20]) {
    const v = atRocks(t);
    v.ticks(wait);
    v.move(ELSEWHERE);
    v.move(BY_ROCKS);
    v.ticks(1);
    v.rocks();
    v.untilInside(40);
    v.ticks(6);
    assert.ok(v.inside(), `left after ${wait}: let in again`);
    assert.equal(v.entered, 1);
    assert.equal(v.count(), 0);
  }
});