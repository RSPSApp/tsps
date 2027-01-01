// Run after `npx tsc --build`: node --test tests/tempoross-stats-board.test.cjs
//
// The Spirit Angler stats board (loc 41314, "Spirit Angler stats": View, interface
// tempoross_stats): a new reader sees zeros and "-", wins driven through the real
// Fight.reward fill the personal rows (a permit-less win improves both fastest rows
// but adds no completion), and the world's rows survive a restart (the totals file
// is re-read), on a real Player with only the network stubbed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, before, beforeEach, after } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');

const Shared = require('../plugins/minigames/tempoross/Shared.Tempoross');
const Records = require('../plugins/minigames/tempoross/Records.Tempoross');
const StatsBoard = require('../plugins/minigames/tempoross/StatsBoard.Tempoross');
const { Fight } = require('../plugins/minigames/tempoross/Fight.Tempoross');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'tempoross-stats-'));
const hooks = { objects: {} };
let INTERFACE, cache;
let index = 1;

before(() => {
  CachePipeline.initialize();
  const api = {
    core: PluginManager.getCoreApi(),
    persistAttribute() {},
    onObjectInteraction: (name, actions) => { (hooks.objects[name] ??= []).push(actions); },
    onPlayerLogin() {},
    onCustomEvent() {},
    emitCustomEvent() {},
  };
  Shared.bind(api);
  Records.attachRecords(api);
  StatsBoard.attachStatsBoard(api);
  cache = api.core.CacheDefinitions;
  INTERFACE = cache.getInterfaceId('tempoross_stats');
});

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

beforeEach(() => StatsBoard._useFile(path.join(scratch, `${Math.random()}.json`)));

/** A real Player with only the network stubbed; the packets it would send are recorded. */
function realPlayer(t) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const p = new Player(new BotPlayerSession());
  p.setIndex(index++);
  p.setRegistered(true);
  const sender = p.getPacketSender();
  p.sent = { interfaces: [], texts: new Map() };
  const original = { sendInterface: sender.sendInterface, sendString: sender.sendString };
  t.mock.method(sender, 'sendInterface', function (id) { p.sent.interfaces.push(id); return original.sendInterface.apply(this, arguments); });
  t.mock.method(sender, 'sendString', function (text, uid) { p.sent.texts.set(uid, text); return original.sendString.apply(this, arguments); });
  return p;
}

/** Fires the board's View option the way the object listener does. */
function view(player) {
  for (const actions of hooks.objects['Spirit Angler stats'] ?? []) {
    if (actions.View?.({ player, objectId: 41314, option: 'view', clickType: 1, handled: false }) === true) return true;
  }
  return false;
}

const text = (p, component) => p.sent.texts.get(cache.getComponentId(`tempoross_stats:${component}`));

test('a new reader sees zeros and "-" on every row', (t) => {
  const p = realPlayer(t);
  assert.equal(view(p), true);
  assert.deepEqual(p.sent.interfaces, [INTERFACE]);
  assert.equal(text(p, StatsBoard.COMPONENT.total), '0');
  assert.equal(text(p, StatsBoard.COMPONENT.fastest), '-');
  assert.equal(text(p, StatsBoard.COMPONENT.bestPoints), '0');
  assert.equal(text(p, StatsBoard.COMPONENT.rewardsClaimed), '0');
  assert.equal(text(p, StatsBoard.COMPONENT.worldTotal), '0');
  assert.equal(text(p, StatsBoard.COMPONENT.worldFastest), '-');
});

test('driven wins fill the rows: a permit-less win improves both fastest rows but adds no completion', (t) => {
  const file = path.join(scratch, 'world.json');
  StatsBoard._useFile(file);
  const p = realPlayer(t);
  // The real reward path: points in the varbit, then Fight's own reward.
  const win = (points, ticks) => {
    p.getPacketSender().sendVarbit(Shared.VARBIT.POINTS, points);
    Fight.prototype.reward.call({ cove: { crew: 1 } }, p, ticks);
  };
  win(3190, 700); // counted: permits earned, so the kill counts
  win(100, 633); // permit-less: no kill, but the fastest time still improves
  Records.addPermitClaimed(p);
  Records.addPermitClaimed(p);
  Records.addPermitClaimed(p);
  assert.equal(view(p), true);
  assert.equal(text(p, StatsBoard.COMPONENT.total), '1', 'only the counted win completes');
  assert.equal(text(p, StatsBoard.COMPONENT.fastest), '6:19.80', '633 ticks at 0.6 s, from the permit-less win');
  assert.equal(text(p, StatsBoard.COMPONENT.bestPoints), '3,190');
  assert.equal(text(p, StatsBoard.COMPONENT.rewardsClaimed), '3');
  assert.equal(text(p, StatsBoard.COMPONENT.worldTotal), '1', 'only the counted win completes, worldwide too');
  assert.equal(text(p, StatsBoard.COMPONENT.worldFastest), '6:19.80', 'the world fastest follows the personal-best rule');

  // A restart: the world records are re-read from the file.
  StatsBoard._useFile(file);
  const fresh = realPlayer(t);
  assert.equal(view(fresh), true);
  assert.equal(text(fresh, StatsBoard.COMPONENT.worldTotal), '1');
  assert.equal(text(fresh, StatsBoard.COMPONENT.worldFastest), '6:19.80');
  assert.equal(text(fresh, StatsBoard.COMPONENT.total), '0', 'personal rows are the reader\u2019s own');
});
