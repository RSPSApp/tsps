// Run after `yarn build`: node --test tests/pete-kayers-fights.test.cjs
//
// The two fights with Pete himself: every plugin loaded, real clicks, and each tick in the server's own order: the
// challenge's task (Pete's own turn), then the hits that land on him, then the player's (clicks, timers, combat).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-fights");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Completion = require("../plugins/minigames/petekayer/Completion.PeteKayer");
const Fight = require("../plugins/minigames/petekayer/Fight.PeteKayer");
const Freeze = require("../plugins/minigames/petekayer/Freeze.PeteKayer");
const Loadouts = require("../plugins/minigames/petekayer/Loadouts.PeteKayer");
const Rival = require("../plugins/minigames/petekayer/Rival.PeteKayer");

const { data } = Common;
const { fights } = data;
const { ask, overhead, arena } = fights;
const [MEDIUM, EXPERT] = Fight.NAMES;
const BESIDE_PETE = [3139, 3631];
const INVENTORY = 149;
const OPTIONS = 219;
const TALK_TO = 1;
const SEEDS = "Mithril seeds";

let core;
let cycle = 1000;
let next = 7300;
const D = () => core.CacheDefinitions;
const id = (name) => {
  const itemId = D().getObjId(name);
  assert.ok(itemId > 0, `the cache has an item called ${name}`);
  return itemId;
};

let realProcessCycle;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...BESIDE_PETE);
  PM.emitServerStartup({});
  new NpcDefinitionLoader().load(); // As GameBuilder does: it has his levels, and calls him aggressive.
  realProcessCycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
});
after(() => {
  if (realProcessCycle) core.World.getProcessCycle = realProcessCycle;
  PM.emitServerShutdown({});
});

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("fightqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
  p.setNeedsPlacement(false);
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const { sendMessage, sendTypedMessage } = p.getPacketSender();
  p.getPacketSender().sendMessage = function (text, ...rest) {
    messages.push(text);
    return sendMessage.call(this, text, ...rest);
  };
  p.getPacketSender().sendTypedMessage = function (type, text, ...rest) {
    messages.push(text);
    return sendTypedMessage.call(this, type, text, ...rest);
  };
  t.after(() => {
    Session.end(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, inv: p.getInventory(), sender: p.getPacketSender(), messages };
}

const freezeBy = (npc, player) => core.CombatFactory.freezeTicks(player, fights.freezeTicks, null, npc, "ice");
const varbit = (f, name) => f.sender.getVarbit(D().getVarbitId(name));
const box = (f) => f.sender.getChatboxGroupId();
const kindOf = (name) => fights.kinds[name];
const damageShown = (f) => varbit(f, fights.damage);
const npcName = (npc) => D().getNpc(npc.getNpcTransformationId?.() > 0 ? npc.getNpcTransformationId() : npc.getId());
const at = (session, tile) => session.area.at(tile);
const gap = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

function begin(f, name) {
  const session = Session.start(f.p, Common.row(name), Fight.begin);
  f.p.setNeedsPlacement(false);
  return session;
}

/** One server tick; `clicks` are made in the player's own turn, after Pete's. */
async function tick(f, session, ...clicks) {
  core.TaskManager.process();
  const world = core.World.getNpcs();
  for (const npc of core.World.getRemoveNPCQueue().splice(0)) world.remove(npc);
  f.p.setNeedsPlacement(false);
  cycle++;
  for (const npc of [...session.npcs]) npc.process();
  for (const click of clicks) {
    await f.c.dispatch([click(f)]);
    f.c.processTurnPackets();
  }
  f.p.process();
  world.releaseHeldSlots(); // As a cycle ends: every plugin's NPCs come and go meanwhile, and the slots would run out.
}

async function wait(f, session, times) {
  for (let i = 0; i < times; i++) await tick(f, session);
}

/** Ticks until `done()`, or fails after `most`. */
async function until(f, session, done, most = 40) {
  for (let i = 0; !done(); i++) {
    assert.ok(i < most, "it never came");
    await tick(f, session);
  }
}

const heal = (f) => f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, true);
const npcOption = (npc, clickType) => () => ({ type: "npc_option", index: npc.getIndex(), clickType });
/** By the name the player reads: the kits have copies of their own of some items. */
const held = (f, name) => f.inv.getItems().findIndex((item) => item?.getId() > 0 && D().getItem(item.getId()).name === name);
const use = (name, action) => (f) => {
  const slot = held(f, name);
  assert.notEqual(slot, -1, `${name} is carried`);
  const itemId = f.inv.getItems()[slot].getId();
  const op = D().getItem(itemId).inventoryActions.indexOf(action);
  return { type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: op + 2, slot, itemId };
};
const cast = (name) => () => {
  const widgetId = D().getComponentId(`magic_spellbook:${name}`);
  return { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, slot: -1, itemId: -1 };
};
const wear = (f, slot, name) => {
  f.p.getEquipment().setItem(slot, new core.Item(id(name), 1));
  core.WeaponInterfaceManager.assign(f.p);
  core.BonusManager.update(f.p);
};
const WEAPON = 3;
const CAPE = 1;

/** Fighting, a tick after "Start!". */
async function fighting(f, name, { loose = false } = {}) {
  const session = begin(f, name);
  f.sender.sendInterfaceRemoval();
  Fight._test.getReady(session);
  await until(f, session, () => session.rival);
  if (!loose) session.rival.due = Infinity;
  return session;
}

/** Everything he says over his head from here on, the one talked to and the one fought. */
function overheads(session) {
  const said = [];
  for (const npc of [session.pete, session.rival?.npc]) if (npc) npc.forceChat = (text) => said.push(text);
  return said;
}

const PLAYER = "player";
/** Clicks through what is being said, up to a choice. */
async function listen(f) {
  const heard = [];
  for (let i = 0; i < 12 && box(f) >= 0 && box(f) !== OPTIONS; i++) {
    const line = f.p.getDialogueManager().getCurrent();
    const isPlayer = line instanceof core.PlayerDialogue;
    heard.push([isPlayer ? PLAYER : line.getNpcId(), line.getText()]);
    await f.c.dispatch([{ type: "dialogue_continue", widgetId: (box(f) << 16) | (isPlayer ? 6 : 5), childIndex: -1 }]);
    f.c.processTurnPackets();
  }
  return heard;
}
const lines = (talk) => talk.filter(([, , where]) => where !== "overhead").map(([who, text]) => [who === PLAYER ? PLAYER : D().getNpcId(who), text]);

async function choose(f, text) {
  assert.equal(box(f), OPTIONS);
  const index = f.p.getDialogueManager().getCurrent().getOptions().indexOf(text);
  assert.notEqual(index, -1, text);
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: index + 1 }]);
  f.c.processTurnPackets();
}

/** A chance of `share` for everything left to chance. */
function luck(t, share) {
  const { random } = Math;
  Math.random = () => share;
  t.after(() => { Math.random = random; });
}

test("each fight is in the room with the portals, with the player's own load-out for it and its spellbook", (t) => {
  for (const name of Fight.NAMES) {
    const f = actor(t);
    f.inv.setItem(3, new core.Item(core.ItemIdentifiers.SHARK, 2));
    const session = begin(f, name);
    assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [at(session, arena.player).getX(), at(session, arena.player).getY()]);
    assert.equal(session.pete.getId(), D().getNpcId(fights.host));
    const { worn, inventory } = Loadouts.kit(f.p, kindOf(name).loadout);
    for (const [slot, item] of worn) assert.equal(f.p.getEquipment().getItems()[slot].getId(), item);
    for (const [slot, item] of inventory) assert.equal(f.inv.getItems()[slot].getId(), item);
    // One of each, but for what the cache's kit of either fight has by the hundred or thousand.
    const amounts = new Map(Fight.NAMES.flatMap((fight) => Common.row(fight).items.map(([, , item, amount]) => [item, amount])));
    for (const item of [...f.p.getEquipment().getItems(), ...f.inv.getItems()]) if (item?.getId() > 0) assert.equal(item.getAmount(), amounts.get(item.getId()) ?? 1);
    assert.equal(core.MagicSpellbook[fights.spellbooks[Loadouts.spellbook(f.p, kindOf(name).loadout)]] === f.p.getSpellbook(), true);
    assert.equal(damageShown(f), 0);
    Session.end(f.p);
    assert.deepEqual([f.inv.getItems()[3].getId(), f.inv.getItems()[3].getAmount()], [core.ItemIdentifiers.SHARK, 2]);
    assert.deepEqual(f.p.getEquipment().getItems().filter((item) => item?.getId() > 0).length, 0);
  }
});

test("Pete greets the player, and starts when told or when his Fight option is used", async (t) => {
  const f = actor(t);
  const session = begin(f, MEDIUM);
  assert.deepEqual(await listen(f), kindOf(MEDIUM).hello.map(([who, text]) => [D().getNpcId(who), text]));
  f.p.setLocation(session.pete.getLocation().transform(0, -1));
  await tick(f, session, npcOption(session.pete, TALK_TO));
  await wait(f, session, 2);
  const said = overheads(session);
  await choose(f, ask.ready);
  assert.deepEqual(said, [overhead.ready]);
  await wait(f, session, fights.getReadyTicks - 1);
  assert.equal(session.rival === null, true);
  await wait(f, session, 1);
  assert.equal(session.rival.npc.getLocation().equals(at(session, arena.opponent)), true);
  assert.equal(session.pete === null, true);

  const g = actor(t);
  const other = begin(g, EXPERT);
  await listen(g);
  g.p.setLocation(other.pete.getLocation().transform(0, -1));
  const actions = other.pete.getDefinition().getActions?.() ?? D().getNpc(other.pete.getId()).actions;
  await tick(g, other, npcOption(other.pete, actions.indexOf("Fight") + 1));
  await until(g, other, () => other.rival, fights.getReadyTicks + 3);
});

test("asked, Pete explains each fight, and lets a player who hasn't won yet think about leaving", async (t) => {
  for (const name of Fight.NAMES) {
    const f = actor(t);
    const session = begin(f, name);
    await listen(f);
    session.talkTo(session);
    await choose(f, ask.explain);
    assert.deepEqual(await listen(f), [["player", ask.explain], ...kindOf(name).explain].map(([who, text]) => [who === PLAYER ? PLAYER : D().getNpcId(who), text]));
    session.talkTo(session);
    await choose(f, ask.leave);
    await listen(f);
    await choose(f, ask.no);
    assert.equal(session.over, false);
    session.talkTo(session);
    await choose(f, ask.leave);
    await listen(f);
    await choose(f, ask.yes);
    assert.equal(session.over, true);

    Common.saveVarbit(f.p, data.challenges[name].complete, 1);
    const again = begin(f, name);
    await listen(f);
    again.talkTo(again);
    await choose(f, ask.leave);
    assert.deepEqual((await listen(f)).at(-1), [D().getNpcId(fights.host), kindOf(name).farewell]);
    assert.equal(again.over, true);
  }
});

test("a portal is a way out, before the fight and in the middle of it", async (t) => {
  const portal = () => D().getLocId(fights.portal);
  for (const [x, edge] of [[2773, 0], [2793, 2]]) {
    const f = actor(t);
    const session = await fighting(f, EXPERT);
    const object = { getLocation: () => at(session, [x, arena.portalRow]) };
    const event = { player: f.p, objectId: portal(), object };
    PM.emitObjectRoute?.(event);
    const beside = at(session, [arena.room[edge], arena.portalRow]);
    assert.deepEqual([event.destination.x, event.destination.y], [beside.getX(), beside.getY()]);
    assert.equal(core.MapObjects.get(portal(), new core.Location(x, arena.portalRow, 0), null)?.getId(), portal(), "the room has the portal there");
    f.p.setLocation(beside);
    await tick(f, session, () => ({ type: "object_option", id: portal(), x: at(session, [x, arena.portalRow]).getX(), y: arena.portalRow - arena.player[1] + at(session, arena.player).getY(), clickType: 1 }));
    await wait(f, session, 3);
    assert.equal(session.over, true, `the portal at ${x}`);
    assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], data.exit);
  }
});

test("every prayer can be used in a challenge, learnt or not, as the client draws them, and none outside", (t) => {
  for (const name of Fight.NAMES) {
    const f = actor(t);
    const { PrayerData, PrayerHandler } = core;
    const learnt = ["PIETY", "RIGOUR", "AUGURY", "PRESERVE"];
    const flags = ["prayer_rigour_unlocked", "prayer_augury_unlocked", "prayer_preserve_unlocked"];
    const usable = () => learnt.filter((prayer) => PrayerHandler.canUse(f.p, PrayerData[prayer], false));
    const shown = () => flags.map((flag) => varbit(f, flag));
    assert.deepEqual(usable(), []);
    begin(f, name);
    assert.deepEqual(usable(), learnt, name);
    assert.deepEqual(shown(), [1, 1, 1], name);
    assert.equal(PrayerHandler.bookPrayer(f.p, PrayerHandler.PIETY), PrayerHandler.ZEAL);
    PrayerHandler.activatePrayerPrayerId(f.p, PrayerHandler.RIGOUR);
    assert.equal(PrayerHandler.isActivated(f.p, PrayerHandler.RIGOUR), true);
    Session.end(f.p);
    f.p.getSkillManager().setMaxLevels(core.Skill.PRAYER, 99, false);
    f.p.getSkillManager().setMaxLevels(core.Skill.DEFENCE, 99, false);
    assert.equal(PrayerHandler.isActivated(f.p, PrayerHandler.RIGOUR), false, "it doesn't stay on outside");
    assert.deepEqual(usable(), [], "back to what the account has learnt");
    assert.deepEqual(shown(), [0, 0, 0], name);
    assert.equal(PrayerHandler.bookPrayer(f.p, PrayerHandler.PIETY), PrayerHandler.PIETY);
  }
});

test("the box shows what the player dealt, and Pete's own healing doesn't lower it", async (t) => {
  const f = actor(t);
  const session = await fighting(f, MEDIUM);
  const { rival } = session;
  rival.npc.setHitpoints(rival.npc.getHitpoints() - 70);
  await tick(f, session);
  assert.equal(session.dealt, 70);
  assert.equal(damageShown(f), 70);
  await wait(f, session, 12);
  assert.ok(rival.npc.getHitpoints() > 45, "he ate");
  assert.equal(damageShown(f), 70);

  // A blow that lands in the very tick he eats counts whole.
  rival.npc.setHitpoints(40);
  await wait(f, session, fights.eatEvery);
  const shown = damageShown(f);
  rival.npc.setHitpoints(40);
  rival.hitpoints = 40;
  rival.fed = -Infinity;
  await tick(f, session);
  assert.equal(rival.fed, session.tick);
  rival.npc.setHitpoints(rival.npc.getHitpoints() - 15);
  await tick(f, session);
  assert.equal(damageShown(f), shown + 15);
});

test("he eats what the Wiki's totals allow and no more: about 650 and 1,000 to beat him", async (t) => {
  for (const [name, total] of [[MEDIUM, 650], [EXPERT, 1000]]) {
    const f = actor(t);
    const session = await fighting(f, name);
    const { rival } = session;
    const { npc } = rival;
    let ate = 0;
    for (let quiet = 0; quiet < 20 && !session.down;) {
      const before = Object.values(rival.food).reduce((sum, left) => sum + left, 0);
      npc.setHitpoints(Math.min(npc.getHitpoints(), 30));
      await tick(f, session);
      heal(f);
      const eaten = before - Object.values(rival.food).reduce((sum, left) => sum + left, 0);
      ate += eaten;
      quiet = eaten ? 0 : quiet + 1;
    }
    assert.deepEqual(Object.values(rival.food), [0, 0, 0], name);
    const heals = Object.entries(kindOf(name).food).reduce((sum, [food, count]) => sum + count * fights.food[food].heals, 0);
    const all = npc.getMaxHitpoints() + heals;
    assert.ok(all > total * 0.85 && all <= total, `${name}: ${all} without Blood Barrage`);
    assert.equal(ate, Object.values(kindOf(name).food).reduce((sum, count) => sum + count, 0));
  }
});

test("a meal puts off his next blow: 3 ticks, and 5 at full strength", async (t) => {
  for (const [name, delay] of [[MEDIUM, 3], [EXPERT, 5]]) {
    const f = actor(t);
    const session = await fighting(f, name);
    const { rival } = session;
    rival.due = session.tick + 2;
    rival.npc.setHitpoints(50);
    const [struck] = [rival.struck];
    await tick(f, session);
    assert.equal(rival.fed, session.tick);
    assert.equal(rival.due, session.tick + delay);
    assert.equal(rival.plan === null, true);
    await wait(f, session, delay - 1);
    assert.equal(rival.struck, struck);
  }
});

test("he is seen in the outfit of a weapon before he strikes with it", async (t) => {
  for (const name of Fight.NAMES) {
    const f = actor(t);
    const session = await fighting(f, name, { loose: true });
    const { rival } = session;
    const { outfits } = kindOf(name);
    const allowed = (weapon) => {
      const { form, mistake } = outfits[fights.weapons[weapon].outfit];
      return [form, mistake?.[0]].filter(Boolean);
    };
    const used = new Set();
    let last = rival.form;
    for (let i = 0; i < 400 && used.size < 5; i++) {
      heal(f);
      f.p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, true);
      const { struck, plan } = rival;
      await tick(f, session);
      if (rival.struck !== struck) {
        const landed = rival.lastBlow ?? plan?.name;
        assert.ok(allowed(landed).includes(last), `${landed} in ${last}`);
        used.add(landed);
      }
      last = rival.form;
    }
    assert.ok(used.size >= 4, [...used].join());
  }
});

test("he changes a tick before he strikes, also when his blow is overdue", async (t) => {
  for (const name of Fight.NAMES) {
    const f = actor(t);
    const session = await fighting(f, name);
    const { rival } = session;
    let struck = 0;
    for (let i = 0; i < 25; i++) {
      heal(f);
      f.p.setLocation(rival.npc.getLocation().transform(0, i % 2 ? 1 : -1));
      const before = rival.struck;
      Object.assign(rival, { plan: null, due: session.tick, food: { shark: 0, karambwan: 0, brew: 0 } });
      rival.npc.setHitpoints(99);
      await tick(f, session);
      assert.equal(rival.struck, before, "not in the tick he settles on it");
      await wait(f, session, 2);
      if (rival.struck !== before) struck++;
      rival.due = Infinity;
    }
    assert.ok(struck > 20, `${name}: ${struck}`);
  }
});

const STYLE_PRAYERS = { MELEE: "PROTECT_FROM_MELEE", RANGED: "PROTECT_FROM_MISSILES", MAGIC: "PROTECT_FROM_MAGIC" };

test("when he notices the player's prayer he attacks with another style, and when he doesn't, with any", async (t) => {
  const { random } = Math;
  t.after(() => { Math.random = random; });
  for (const name of Fight.NAMES) {
    const f = actor(t);
    const session = await fighting(f, name);
    f.p.setLocation(session.rival.npc.getLocation().transform(0, -1));
    /** The styles of 300 choices, the first roll of each (whether he notices) given. */
    const styles = (first) => {
      const seen = new Set();
      for (let i = 0; i < 300; i++) {
        let rolls = 0;
        Math.random = () => (rolls++ === 0 ? first : random());
        seen.add(fights.weapons[Rival._test.choose(session, session.rival)].style);
      }
      Math.random = random;
      return seen;
    };
    for (const [style, prayer] of Object.entries(STYLE_PRAYERS)) {
      core.PrayerHandler.deactivatePrayers(f.p);
      core.PrayerHandler.activatePrayerPrayerId(f.p, core.PrayerHandler[prayer]);
      assert.equal(styles(0).has(style), false, `${name}: noticed ${prayer}`);
      assert.equal(styles(0.999).has(style), true, `${name}: missed ${prayer}`);
    }
  }
});

test("a special costs him the energy the player would pay, and he has none without it", async (t) => {
  for (const name of Fight.NAMES) {
    const f = actor(t);
    const session = await fighting(f, name);
    const { rival } = session;
    const { special } = kindOf(name);
    const { energy } = fights.weapons[special];
    f.p.setLocation(rival.npc.getLocation().transform(0, -1));
    const chosen = () => Array.from({ length: 300 }, () => Rival._test.choose(session, rival)).includes(special);
    rival.energy = energy - 1;
    assert.equal(chosen(), false, name);
    rival.energy = energy;
    assert.equal(chosen(), true, name);
    rival.energy = 100;
    struckWith(session, special);
    assert.equal(rival.energy, 100 - energy);
    rival.due = Infinity;
    await wait(f, session, fights.energy.everyTicks);
    assert.equal(rival.energy, 100 - energy + fights.energy.each);
  }
});

test("he prays against what the player holds, a few ticks after it is drawn", async (t) => {
  for (const name of Fight.NAMES) {
    const f = actor(t);
    const session = await fighting(f, name);
    const { npc } = session.rival;
    const prays = (style) => core.PrayerHandler.isActivated(npc, core.PrayerHandler[style]) === true;
    const { reaction } = kindOf(name);
    for (const [weapon, prayer] of [["xbows_crossbow_dragon", "PROTECT_FROM_MISSILES"], ["sotd", "PROTECT_FROM_MAGIC"], ["abyssal_tentacle", "PROTECT_FROM_MELEE"]]) {
      await wait(f, session, 6);
      wear(f, WEAPON, weapon);
      assert.equal(prays(prayer), false);
      await wait(f, session, reaction - 1);
      assert.equal(prays(prayer), false, `${name}: ${weapon} is still new`);
      await wait(f, session, 2);
      assert.equal(prays(prayer), true, `${name}: ${weapon}`);
    }
  }
});

test("the Voidwaker is feared for its special only while there is energy for one", async (t) => {
  const f = actor(t);
  const session = await fighting(f, EXPERT);
  wear(f, WEAPON, "voidwaker");
  assert.equal(Rival._test.feared(f.p) === core.CombatType.MAGIC, true);
  f.p.setSpecialPercentage(40);
  assert.equal(Rival._test.feared(f.p) === core.CombatType.MELEE, true);
  assert.equal(session.over, false);
});

test("a protection prayer takes 40% off his blows, and his Voidwaker's special never misses", async (t) => {
  const f = actor(t);
  const session = await fighting(f, EXPERT);
  const { rival } = session;
  const { voidwakerSpecial } = fights.weapons;
  luck(t, 0.999);
  const took = async (prayer) => {
    core.PrayerHandler.deactivatePrayers(f.p);
    if (prayer) core.PrayerHandler.activatePrayerPrayerId(f.p, core.PrayerHandler[prayer]);
    heal(f);
    f.p.setLocation(rival.npc.getLocation().transform(0, -1));
    const before = f.p.getHitpoints();
    Rival._test.wear(rival, voidwakerSpecial.outfit);
    rival.plan = { name: "voidwakerSpecial", from: rival.outfit, wornAt: session.tick - 1, look: null };
    Rival._test.strike(session, rival);
    await wait(f, session, 2);
    rival.due = Infinity;
    return before - f.p.getHitpoints();
  };
  const open = await took(null);
  Rival._test.wear(rival, voidwakerSpecial.outfit);
  assert.equal(open, Math.floor(Rival._test.maximum(rival, voidwakerSpecial) * 1.5));
  assert.equal(await took("PROTECT_FROM_MAGIC"), Math.floor(open * 0.6));
  assert.equal(await took("PROTECT_FROM_MELEE"), open);
});

for (const name of Fight.NAMES) {
  test(`his Ice Barrage freezes, and says so once: ${name}`, async (t) => {
    const f = actor(t);
    const session = await fighting(f, name);
    session.rival.due = Infinity;
    luck(t, 0);
    struckWith(session, "iceBarrage");
    await until(f, session, () => Freeze.frozen(f.p), 8);
    assert.deepEqual(f.messages.filter((text) => text.includes("frozen")), ["<col=ef1020>You have been frozen!</col>"]);
  });
}

test("at full strength he walks under a frozen player and steps out to strike", async (t) => {
  const f = actor(t);
  const session = await fighting(f, EXPERT);
  const { rival } = session;
  freezeBy(rival.npc, f.p);
  await until(f, session, () => rival.npc.getLocation().equals(f.p.getLocation()), 6);
  await wait(f, session, 3);
  assert.equal(rival.npc.getLocation().equals(f.p.getLocation()), true);
  rival.plan = { name: "voidwaker", from: rival.outfit, wornAt: null, look: null };
  rival.due = session.tick + 2;
  const { struck } = rival;
  let from = rival.npc.getLocation().clone();
  await until(f, session, () => {
    if (rival.struck !== struck) return true;
    from = rival.npc.getLocation().clone();
    return false;
  }, 6);
  assert.equal(gap(from, f.p.getLocation()), 1, "he struck from beside the player");

  const g = actor(t);
  const other = await fighting(g, MEDIUM);
  freezeBy(other.rival.npc, g.p);
  for (let i = 0; i < 12; i++) {
    await tick(g, other);
    assert.equal(other.rival.npc.getLocation().equals(g.p.getLocation()), false);
  }
});

test("a player frozen with Pete under them can plant a mithril seed and step off", async (t) => {
  const f = actor(t);
  const session = await fighting(f, EXPERT);
  const { rival } = session;
  freezeBy(rival.npc, f.p);
  await until(f, session, () => rival.npc.getLocation().equals(f.p.getLocation()), 6);
  const from = f.p.getLocation().clone();
  f.p.getLocalNpcs().push(rival.npc); // as the player's update does once he is in view
  await tick(f, session, use(SEEDS, "Plant"));
  await wait(f, session, 1);
  assert.equal(gap(from, f.p.getLocation()), 1);
  assert.ok(core.ObjectManager.objectsAt(from).some((object) => object.getId() === core.ObjectIdentifiers[fights.flower]));
});

test("frozen himself, he stays where he is, and strikes only with what reaches", async (t) => {
  const f = actor(t);
  const session = await fighting(f, MEDIUM);
  const { rival } = session;
  const from = rival.npc.getLocation().clone();
  core.CombatFactory.freezeTicks(rival.npc, 32, "", f.p, "ice");
  f.p.setLocation(from.transform(0, -5));
  for (let i = 0; i < 200; i++) assert.notEqual(fights.weapons[Rival._test.choose(session, rival)].style, "MELEE");
  await wait(f, session, 10);
  assert.equal(rival.npc.getLocation().equals(from), true);
});

test("a blow lands from the side only, a halberd's from two tiles, and none through a wall or from the player's own tile", async (t) => {
  const f = actor(t);
  const session = await fighting(f, EXPERT);
  const { tentacle, halberd, zaryteCrossbow } = fights.weapons;
  const reaches = (weapon, dx, dy) => Rival._test.inReach(session, weapon, f.p.getLocation().transform(dx, dy));
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert.equal(reaches(tentacle, dx, dy), true, `${dx},${dy}`);
  for (const [dx, dy] of [[1, 1], [-1, 1], [2, 0], [0, 0]]) assert.equal(reaches(tentacle, dx, dy), false, `${dx},${dy}`);
  for (const [dx, dy, lands] of [[1, 1, true], [2, 0, true], [3, 0, false], [0, 0, false]]) assert.equal(reaches(halberd, dx, dy), lands, `halberd ${dx},${dy}`);
  assert.equal(reaches(zaryteCrossbow, 0, 4), true);
  const [, , east] = fights.arena.room;
  f.p.setLocation(at(session, [east, fights.arena.portalRow]));
  assert.equal(reaches(tentacle, 1, 0), false, "the wall between them");
});

test("only Pete's own blows land: none from the engine, which the monster data tells he is aggressive", async (t) => {
  for (const name of Fight.NAMES) {
    for (const outfit of Object.values(kindOf(name).outfits)) assert.equal(core.NpcDefinition.forId(D().getNpcId(outfit.form)).isAggressive(), true);
    const f = actor(t);
    const session = await fighting(f, name);
    const { npc } = session.rival;
    f.p.setLocation(npc.getLocation().transform(0, -1));
    f.p.setAttribute("dev:mortal", true);
    f.p.getLocalNpcs().push(npc); // as the player's update does once he is in view
    for (let i = 0; i < 20; i++) {
      await tick(f, session);
      assert.equal(npc.getCombat().getTarget() === null, true, `${name}: he took the player on by himself`);
      assert.equal(f.p.getHitpoints(), 99, name);
    }
  }
});

test("a player who never stands still is struck too: he strikes on the tick he steps up, and only within reach", async (t) => {
  for (const [name, weapon] of [[MEDIUM, "tentacle"], [EXPERT, "voidwaker"]]) {
    const f = actor(t);
    const session = await fighting(f, name);
    const { rival } = session;
    assert.equal(fights.weapons[weapon].reach, 1);
    const start = f.p.getLocation().clone();
    const spots = [start, start.transform(1, 0)];
    let struck = 0;
    for (let i = 1; i <= 40; i++) {
      heal(f);
      if (i % 4 === 0) Object.assign(rival, { plan: { name: weapon, from: rival.outfit, wornAt: session.tick - 1, look: null }, due: session.tick });
      const before = rival.struck;
      const to = f.p.getLocation().clone();
      const next = spots[i % 2];
      await tick(f, session, () => ({ type: "move", worldX: next.getX(), worldY: next.getY(), modifierFlags: 0, run: false }));
      assert.equal(f.p.getLocation().equals(next), true, "the player is never still");
      if (rival.struck === before) continue;
      struck++;
      const at = rival.npc.getLocation();
      assert.equal(Math.abs(at.getX() - to.getX()) + Math.abs(at.getY() - to.getY()), 1);
    }
    assert.equal(struck >= 8, true, `${name}: ${struck} of 10`);
  }
});

test("frozen beside the player, Pete at full strength may plant a seed and step away, once a tile", async (t) => {
  const f = actor(t);
  const session = await fighting(f, EXPERT);
  const { rival } = session;
  const { npc } = rival;
  const freezePete = () => core.CombatFactory.freezeTicks(npc, 32, "", f.p, "ice");
  const flowersAt = (tile) => core.ObjectManager.objectsAt(tile).filter((object) => object.getId() === core.ObjectIdentifiers[fights.flower] && object.getPrivateArea() === session.area).length;
  luck(t, 0);
  freezePete();
  const from = npc.getLocation().clone();
  f.p.setLocation(from.transform(0, -3));
  await wait(f, session, 3);
  assert.equal(flowersAt(from), 0, "nobody is beside him");
  f.p.setLocation(from.transform(0, -1));
  await wait(f, session, 1);
  assert.equal(flowersAt(from), 1);
  Math.random = () => 0.999;
  await wait(f, session, 3);
  assert.equal(gap(npc.getLocation(), from), 1);
  assert.equal(Freeze.frozen(npc), true, "it lets him take one step, and no more");
  Math.random = () => 0;
  const next = npc.getLocation().clone();
  core.ObjectManager.register(new core.GameObject(core.ObjectIdentifiers[fights.flower], next.clone(), 10, 0, session.area), true);
  f.p.setLocation(next.transform(0, -1));
  await wait(f, session, 5);
  assert.equal(npc.getLocation().equals(next), true, "not on flowers");

  // Nor along the walls, where the player's own seeds don't take either.
  const [west, south] = arena.room;
  for (const tile of [[west, south], [west, south + 5], [west + 5, south]]) {
    const h = actor(t);
    const third = await fighting(h, EXPERT);
    const wall = at(third, tile);
    const stuck = third.rival.npc;
    stuck.setLocation(wall.clone());
    core.CombatFactory.freezeTicks(stuck, 32, "", h.p, "ice");
    h.p.setLocation(wall.clone());
    await wait(h, third, 5);
    assert.equal(stuck.getLocation().equals(wall), true, "he can't");
    const seeds = () => h.inv.getAmount(h.inv.getItems()[held(h, SEEDS)].getId());
    const had = seeds();
    await tick(h, third, use(SEEDS, "Plant"));
    assert.deepEqual([seeds(), h.messages.at(-1)], [had, "You can't plant your flowers here."]);
  }

  const g = actor(t);
  const other = await fighting(g, MEDIUM);
  const stays = other.rival.npc.getLocation().clone();
  core.CombatFactory.freezeTicks(other.rival.npc, 32, "", g.p, "ice");
  g.p.setLocation(stays.transform(0, -1));
  await wait(g, other, 10);
  assert.equal(other.rival.npc.getLocation().equals(stays), true, "in the Penultimate he has none");
});

test("winning counts, earns vouchers up to 25 in all, and Pete can be fought again", async (t) => {
  for (const [name, each] of [[MEDIUM, 2], [EXPERT, 5]]) {
    const f = actor(t);
    const { complete, wins } = data.challenges[name];
    const session = await fighting(f, name);
    await win(f, session);
    assert.equal(varbit(f, complete), 1);
    assert.equal(varbit(f, wins), 1);
    assert.equal(varbit(f, fights.vouchers.earned), each);
    assert.equal(f.p.getHitpoints(), 99);
    assert.deepEqual(await listen(f), kindOf(name).won.map(([who, text]) => [D().getNpcId(who), text]));
    assert.equal(session.pete.getId(), D().getNpcId(fights.host));
    for (let count = 2; count <= 14; count++) Completion.win(f.p, name);
    assert.equal(varbit(f, wins), 14);
    assert.equal(varbit(f, fights.vouchers.earned), Math.min(25, 14 * each));
    Fight._test.getReady(session);
    await until(f, session, () => session.rival);
    assert.equal(damageShown(f), 0);
    assert.deepEqual(session.rival.food, kindOf(name).food);
  }
});

/** Pete's last hitpoints taken, until he is back to be talked to. */
async function win(f, session) {
  session.rival.npc.setHitpoints(0);
  await tick(f, session);
  assert.equal(session.down, fights.downTicks);
  await until(f, session, () => session.pete, fights.downTicks + 1);
}

test("losing puts the player back with everything they started with, and a word on how close it was", async (t) => {
  for (const name of Fight.NAMES) {
    const { lost } = kindOf(name);
    for (const [index, [from, line]] of lost.entries()) {
      const f = actor(t);
      const session = begin(f, name);
      const things = () => [f.inv, f.p.getEquipment()].map((where) => where.getItems().map((item) => (item?.getId() > 0 ? [item.getId(), item.getAmount()] : null)));
      const started = things();
      f.sender.sendInterfaceRemoval();
      Fight._test.getReady(session);
      await until(f, session, () => session.rival);
      session.rival.due = Infinity;
      session.dealt = from;
      const shark = f.inv.getItems()[held(f, "Shark")].getId();
      f.inv.deleteNumber(shark, 4);
      f.p.getEquipment().setItem(WEAPON, new core.Item(-1, 0));
      assert.notDeepEqual(things(), started);
      f.p.getSkillManager().setCurrentLevel(core.Skill.ATTACK, 60, true);
      f.p.setSpecialPercentage(0);
      f.p.setHasVengeance(true);
      Session.deal(f.p, 200, "MELEE");
      await until(f, session, () => session.pete, 4);
      assert.deepEqual(await listen(f), [[D().getNpcId(fights.host), line], [D().getNpcId(fights.host), fights.leaving]], `${name} ${index}`);
      assert.equal(f.p.getLocation().equals(at(session, arena.player)), true);
      assert.deepEqual([f.p.getHitpoints(), f.p.getSkillManager().getCurrentLevel(core.Skill.ATTACK), f.p.getSpecialPercentage()], [99, 99, 100]);
      assert.equal(f.p.hasVengeanceReturn(), false);
      assert.deepEqual(things(), started);
      assert.equal(Common.saved(f.p, data.challenges[name].wins), 0);
      assert.equal(session.over, false);
    }
  }
});

test("a special left ready and prayers left on go out between fights, won or lost", async (t) => {
  for (const name of Fight.NAMES) {
    for (const won of [true, false]) {
      const f = actor(t);
      const session = await fighting(f, name);
      f.p.setSpecialActivated(true);
      core.PrayerHandler.activatePrayerPrayerId(f.p, core.PrayerHandler.PROTECT_FROM_MELEE);
      if (won) await win(f, session);
      else {
        Session.deal(f.p, 200, "MELEE");
        await until(f, session, () => session.pete, 4);
      }
      assert.equal(f.p.isSpecialActivated(), false);
      assert.equal(core.PrayerHandler.isActivated(f.p, core.PrayerHandler.PROTECT_FROM_MELEE), false);
      f.sender.sendInterfaceRemoval();
      Fight._test.getReady(session);
      await until(f, session, () => session.rival);
      session.rival.due = Infinity;
      f.p.setLocation(session.rival.npc.getLocation().transform(0, -1));
      await tick(f, session, npcOption(session.rival.npc, 2));
      await wait(f, session, 3);
      assert.equal(f.p.getSpecialPercentage(), 100, `${name}, ${won ? "won" : "lost"}`);
    }
  }
});

test("if both fall at the same time, the player has won", async (t) => {
  const f = actor(t);
  const session = await fighting(f, MEDIUM);
  const { rival } = session;
  rival.food = { shark: 0, karambwan: 0, brew: 0 };
  rival.npc.setHitpoints(5);
  f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 10, true);
  f.p.setHasVengeance(true);
  f.p.setLocation(rival.npc.getLocation().transform(0, -1));
  luck(t, 0.3);
  rival.plan = { name: "tentacle", from: rival.outfit, wornAt: session.tick - 1, look: null };
  Rival._test.strike(session, rival);
  await until(f, session, () => session.down || session.pete, 5);
  assert.equal(Common.saved(f.p, data.challenges[MEDIUM].wins), 1);
  await until(f, session, () => session.pete, 6);
  assert.deepEqual((await listen(f))[0], [D().getNpcId(fights.host), kindOf(MEDIUM).won[0][1]]);
  assert.equal(f.p.getHitpoints(), 99);
});

test("a player who falls while no fight is on isn't left at 0 hitpoints", async (t) => {
  const fall = async (f, session) => {
    f.p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
    await tick(f, session);
    assert.equal(f.p.getHitpoints(), 0);
    await tick(f, session);
    assert.equal(f.p.getHitpoints(), 99);
  };
  for (const name of Fight.NAMES) {
    const f = actor(t);
    const session = begin(f, name);
    f.sender.sendInterfaceRemoval();
    await fall(f, session); // Beside Pete.
    Fight._test.getReady(session);
    await fall(f, session); // "Get Ready..."
    await until(f, session, () => session.rival);
    session.rival.due = Infinity;
    const shark = f.inv.getItems().filter((item) => item?.getId() > 0).length;
    f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 50, true);
    await tick(f, session, use("Shark", "Eat"));
    assert.equal(f.p.getHitpoints(), 70, "their clicks count again");
    assert.equal(f.inv.getItems().filter((item) => item?.getId() > 0).length, shark - 1);
    assert.equal(Session.sessionOf(f.p), session);
  }
});

test("flowers and dropped supplies are gone before the next fight", async (t) => {
  const f = actor(t);
  const session = await fighting(f, EXPERT);
  const tile = f.p.getLocation().clone();
  await tick(f, session, use(SEEDS, "Plant"));
  await wait(f, session, 2);
  const shark = f.inv.getItems()[held(f, "Shark")].getId(); // the kit's own, a copy
  core.ItemOnGroundManager.registerLocation(f.p, new core.Item(shark, 1), f.p.getLocation().clone());
  assert.equal(Session.onTheGround(f.p, session.area).length, 1);
  const flowers = () => core.ObjectManager.objectsAt(tile).filter((object) => object.getId() === core.ObjectIdentifiers[fights.flower] && object.getPrivateArea() === session.area).length;
  assert.equal(flowers(), 1);
  await win(f, session);
  assert.equal(flowers(), 0);
  assert.equal(Session.onTheGround(f.p, session.area).length, 0);
});

test("Ice and Blood Barrage take no runes in a fight, and Vengeance none once Taste Vengeance is done", async (t) => {
  const f = actor(t);
  const session = await fighting(f, MEDIUM);
  const cost = (spell) => {
    const event = { player: f.p, spell, items: [new core.Item(core.ItemIdentifiers.DEATH_RUNE, 4)] };
    PM.emitCustomEvent("magic:spell-cost", event);
    return event.items.length;
  };
  const { CombatSpells, EffectSpells } = core;
  for (const name of ["ICE_BARRAGE", "BLOOD_BARRAGE"]) assert.equal(cost(CombatSpells[name].getSpell()), 0, name);
  for (const name of ["ICE_BLITZ", "FIRE_SURGE"]) assert.equal(cost(CombatSpells[name].getSpell()), 1, name);
  assert.equal(cost(EffectSpells.VENGEANCE), 1);
  Common.saveVarbit(f.p, fights.vengeanceNeeds, 1);
  assert.equal(cost(EffectSpells.VENGEANCE), 0);
  Session.end(f.p);
  assert.equal(cost(CombatSpells.ICE_BARRAGE.getSpell()), 1);
  assert.equal(session.over, true);
});

test("Pete hands over the vouchers that are due and one ancient fabric, once each", async (t) => {
  const f = actor(t);
  for (const skill of core.Skill.values()) f.p.getSkillManager().setMaxLevel?.(skill, 60);
  assert.ok(f.p.getSkillManager().getTotalLevel() >= data.claimTotalLevel);
  Completion.win(f.p, MEDIUM);
  Completion.claim(f.p);
  assert.equal(f.inv.getAmount(id(fights.vouchers.item)), 2);
  Completion.claim(f.p);
  assert.equal(f.inv.getAmount(id(fights.vouchers.item)), 2);
  Completion.win(f.p, EXPERT);
  Completion.claim(f.p);
  Completion.claim(f.p);
  assert.equal(f.inv.getAmount(id(fights.vouchers.item)), 7);
  assert.equal(f.inv.getAmount(id("pvptut_fabric")), 1);
  assert.equal(f.messages.includes("You receive 1x Ancient fabric."), true);
  for (let i = 0; i < 6; i++) Completion.win(f.p, EXPERT);
  Completion.claim(f.p);
  assert.equal(f.inv.getAmount(id(fights.vouchers.item)), 25);
});

test("flowers grown in a fight stay behind, picked or not", async (t) => {
  const f = outsider(t);
  const session = await fighting(f, EXPERT);
  const flowers = new Set(fights.picked.map(id));
  const picked = () => f.inv.getItems().filter((item) => flowers.has(item?.getId())).length;
  await tick(f, session, use("Shark", "Eat")); // room for one
  await tick(f, session, use(SEEDS, "Plant"));
  await choose(f, "Pick the flowers.");
  assert.equal(picked(), 1);
  await tick(f, session, use(SEEDS, "Plant"));
  WAYS_OUT["being moved elsewhere"](f);
  assert.equal(session.over, true);
  ownAgain(f, "moved out with the menu open");
  assert.equal(box(f), -1, "the move ended the menu");
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: 1 }]);
  f.c.processTurnPackets();
  ownAgain(f, "chosen outside");
});

test("leaving in the middle of a fight gives back exactly what the player came with", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(id("shark"), 1));
  f.p.getEquipment().setItem(CAPE, new core.Item(id("cape_of_legends"), 1));
  const session = await fighting(f, EXPERT, { loose: true });
  await wait(f, session, 30);
  Session.end(f.p);
  const own = [...f.inv.getItems(), ...f.p.getEquipment().getItems()].filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]);
  assert.deepEqual(own, [[id("shark"), 1], [id("cape_of_legends"), 1]]);
  assert.equal(session.over, true);
});

const MOST_WINS = 65535;
const OWN_ENERGY = 40;
/** A new player's. */
const OWN_HITPOINTS = 10;
const things = (...containers) => containers.map((items) => items.filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]));
function outsider(t) {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(core.ItemIdentifiers.COAL, 3));
  f.p.getEquipment().setItem(WEAPON, new core.Item(core.ItemIdentifiers.DRAGON_DAGGER, 1));
  f.p.setSpecialPercentage(OWN_ENERGY);
  return f;
}
/** What the player came with, and nothing of the fight. */
function ownAgain(f, what) {
  assert.deepEqual(things(f.inv.getItems(), f.p.getEquipment().getItems()), [[[core.ItemIdentifiers.COAL, 3]], [[core.ItemIdentifiers.DRAGON_DAGGER, 1]]], what);
  assert.deepEqual([f.p.getSpecialPercentage(), f.p.isSpecialActivated(), f.p.hasVengeanceReturn(), f.p.getHitpoints()], [OWN_ENERGY, false, false, OWN_HITPOINTS], what);
  assert.equal(f.p.getCombat().getTarget() === null, true, what);
  assert.equal(Freeze.frozen(f.p), false, what);
}
/** Pete strikes with this now, from where he stands. */
function struckWith(session, name) {
  const { rival } = session;
  rival.plan = { name, from: rival.outfit, wornAt: session.tick - 1, look: null };
  Rival._test.strike(session, rival);
}

/** Moments to leave a fight at. */
const HALF_WAY = {
  "as Pete gets ready": async (f, name) => {
    const session = begin(f, name);
    await listen(f);
    Fight._test.getReady(session);
    await wait(f, session, 2);
    assert.equal(session.rival === null, true);
    return session;
  },
  "with a bolt of Pete's on its way": async (f, name) => {
    const session = await fighting(f, name);
    luck(f.t, 0.01);
    struckWith(session, kindOf(name).attacks.RANGED[0]);
    assert.equal(f.p.getHitpoints(), 99, "it hasn't landed");
    return session;
  },
  "frozen, with Vengeance up and a special lit": async (f, name) => {
    const session = await fighting(f, name);
    freezeBy(session.rival.npc, f.p);
    f.p.setHasVengeance(true);
    f.p.setSpecialActivated(true);
    assert.equal(Freeze.frozen(f.p), true);
    return session;
  },
  "at no hitpoints": async (f, name) => {
    const session = await fighting(f, name);
    Session.deal(f.p, 200, "MELEE");
    for (let i = 0; i < 4 && f.p.getHitpoints() > 0; i++) await tick(f, session);
    assert.deepEqual([f.p.getHitpoints(), session.over], [0, false]);
    return session;
  },
  "as Pete falls": async (f, name) => {
    const session = await fighting(f, name);
    session.rival.npc.setHitpoints(0);
    await tick(f, session);
    assert.equal(session.down, fights.downTicks);
    return session;
  },
};
const WAYS_OUT = {
  "the portal": (f) => { assert.equal(Session.end(f.p), true); },
  "a logout": (f) => f.p.onLogout(),
  "being moved elsewhere": (f) => { f.p.moveTo(new core.Location(3222, 3218, 0)); core.AreaManager.process(f.p); },
};

for (const [moment, get] of Object.entries(HALF_WAY)) {
  test(`left ${moment}, a fight ends there, and another can be fought`, async (t) => {
    for (const name of Fight.NAMES) {
      const { wins } = data.challenges[name];
      for (const [way, leave] of Object.entries(WAYS_OUT)) {
        const what = `${name} left ${moment}, by ${way}`;
        const f = outsider(t);
        f.t = t;
        const session = await get(f, name);
        const won = moment === "as Pete falls" ? 1 : 0;
        const left = [...session.npcs];
        await leave(f, session);
        assert.equal(session.over, true, what);
        if (way !== "a logout") ownAgain(f, what);
        for (let i = 0; i < 8; i++) {
          core.TaskManager.process();
          f.p.setNeedsPlacement(false);
          cycle++;
          for (const npc of left) npc.process();
          if (way !== "a logout") f.p.process();
        }
        const g = way === "a logout" ? actor(t) : f;
        if (g !== f) PlayerSave.fromPlayer(f.p).applyToPlayer(g.p);
        ownAgain(g, `${what}, a while later`);
        assert.deepEqual([Common.saved(g.p, wins), Common.saved(g.p, fights.vouchers.earned)], [won, won * (name === EXPERT ? 5 : 2)], what);

        g.p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
        const again = await fighting(g, name);
        assert.deepEqual([again === session, damageShown(g), again.rival.npc.getHitpoints() === again.rival.npc.getMaxHitpoints(), g.p.getSpecialPercentage()], [false, 0, true, 100], what);
        await win(g, again);
        assert.equal(Common.saved(g.p, wins), won + 1, what);
        Session.end(g.p);
        ownAgain(g, `${what}, the second time`);
      }
    }
  });
}

test("the same click again, at once or on every tick, gains nothing and breaks nothing", async (t) => {
  const f = outsider(t);
  const { wins } = data.challenges[EXPERT];
  const session = begin(f, EXPERT);
  const here = () => [...core.World.getNpcs()].filter((npc) => npc?.getPrivateArea() === session.area).length;
  assert.equal(begin(f, EXPERT) === null, true, "a second start");
  await listen(f);

  // Pete's Fight option twice at once, and on every tick until he is there: one Pete, after as long as ever.
  f.p.setLocation(session.pete.getLocation().transform(0, -1));
  const actions = D().getNpc(session.pete.getId()).actions;
  const fight = npcOption(session.pete, actions.indexOf("Fight") + 1);
  await tick(f, session, fight, fight);
  await until(f, session, () => session.starts !== null, 3);
  const { starts } = session;
  while (!session.rival) {
    await tick(f, session, fight);
    assert.ok(session.tick <= starts);
  }
  assert.equal(session.tick, starts);
  await tick(f, session);
  assert.deepEqual([session.npcs.size, here()], [1, 1]);
  session.rival.due = Infinity;

  // A mithril seed on every tick: one flower on a tile, and one seed for each.
  const before = f.inv.getAmount(f.inv.getItems()[held(f, SEEDS)].getId());
  const seed = f.inv.getItems()[held(f, SEEDS)].getId();
  const tiles = new Set();
  for (let i = 0; i < 6; i++) {
    if (held(f, SEEDS) < 0) break;
    await tick(f, session, use(SEEDS, "Plant"), use(SEEDS, "Plant"));
  }
  await wait(f, session, 2);
  const [west, south, east, north] = arena.room;
  for (let x = west; x <= east; x++) for (let y = south; y <= north; y++) {
    const count = core.ObjectManager.objectsAt(at(session, [x, y])).filter((object) => object.getPrivateArea() === session.area && object.getId() === core.ObjectIdentifiers[fights.flower]).length;
    assert.ok(count <= 1, "one on a tile");
    if (count) tiles.add(`${x},${y}`);
  }
  assert.equal(tiles.size, before - f.inv.getAmount(seed));
  assert.equal(tiles.size >= 1, true);

  // Pete attacked on every tick as he falls and after: one win.
  const { npc } = session.rival;
  npc.setHitpoints(0);
  for (let i = 0; i < fights.downTicks + 1 && !session.pete; i++) await tick(f, session, npcOption(npc, 2), npcOption(npc, 2));
  await until(f, session, () => session.pete, 3);
  assert.deepEqual([Common.saved(f.p, wins), Common.saved(f.p, fights.vouchers.earned)], [1, 5]);
  await wait(f, session, 1);
  assert.equal(here(), 1);
  assert.equal(Session.end(f.p), true);
  assert.equal(Session.end(f.p), false, "a second way out");
  ownAgain(f, "at the end");
});

test("the lowest and highest hitpoints, energy, damage and wins are all fine", async (t) => {
  for (const name of Fight.NAMES) {
    const { wins } = data.challenges[name];
    const f = outsider(t);
    const session = await fighting(f, name);
    const { rival } = session;
    const most = rival.npc.getMaxHitpoints();

    // One hitpoint each: Pete eats, the player goes on.
    rival.npc.setHitpoints(1);
    f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 1, true);
    await tick(f, session);
    assert.equal(rival.npc.getHitpoints() > 1 && rival.npc.getHitpoints() <= most, true);
    assert.deepEqual([session.down, session.over, f.p.getHitpoints()], [0, false, 1]);

    // More than full, as after an anglerfish, and energy at both ends.
    f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 121, true);
    for (const energy of [0, 100]) {
      f.p.setSpecialPercentage(energy);
      rival.energy = energy;
      await wait(f, session, 2);
      assert.equal(rival.energy >= 0 && rival.energy <= fights.energy.full, true);
    }

    // No food left: he is beaten at last, and the box shows more damage than any fight should take.
    rival.food = Object.fromEntries(Object.keys(rival.food).map((food) => [food, 0]));
    rival.npc.setHitpoints(most);
    await tick(f, session);
    session.dealt = 1500;
    rival.npc.setHitpoints(most - 1);
    await tick(f, session);
    assert.equal(damageShown(f), 1501);

    // The most wins the client has room for, and one more.
    Common.saveVarbit(f.p, wins, MOST_WINS);
    await win(f, session);
    assert.deepEqual([Common.saved(f.p, wins), varbit(f, wins)], [MOST_WINS, MOST_WINS]);
    Session.end(f.p);
    ownAgain(f, name);
  }
});

test("the wins and vouchers are kept across a login", (t) => {
  const f = actor(t);
  Completion.win(f.p, EXPERT);
  const saved = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.p)));
  const text = JSON.stringify(saved);
  for (const name of [data.challenges[EXPERT].wins, data.challenges[EXPERT].complete, fights.vouchers.earned]) assert.ok(text.includes(Common.savedKey(name)), name);
});

test("a damaged count in the save is none, or as many as there can be, and costs nothing else", (t) => {
  const { complete, wins, claimed } = data.challenges[EXPERT];
  const { earned, claimed: handedOut, most, item } = fights.vouchers;
  const bits = (name) => {
    const { startBit, endBit } = core.CacheDefinitions.getVarbit(core.CacheDefinitions.getVarbitId(name));
    return endBit - startBit + 1;
  };
  // Making a number of the first one throws, since neither of the two is a function.
  const none = [{ toString: 1, valueOf: 1 }, [{ toString: 1 }], {}, [], [3], "3", "x", "", true, null, 2.5, -3];
  const sound = { [complete]: 1, [wins]: 7, [earned]: 12, [handedOut]: 5, [claimed]: 0 };
  const loggedIn = (values) => {
    const save = PlayerSave.fromPlayer(actor(t).p);
    for (const [name, value] of Object.entries(values)) save.attributes[Common.savedKey(name)] = JSON.parse(JSON.stringify(value));
    const f = actor(t);
    save.applyToPlayer(f.p);
    for (const skill of core.Skill.values()) f.p.getSkillManager().setMaxLevel?.(skill, 60);
    PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
    return f;
  };
  const claim = (f) => {
    Completion.claim(f.p);
    return [f.inv.getAmount(id(item)), f.inv.getAmount(id("pvptut_fabric"))];
  };
  assert.deepEqual(claim(loggedIn(sound)), [7, 1], "control");

  const told = [complete, wins, earned, handedOut];
  for (const name of [...told, claimed]) {
    for (const value of [...none, 1e9, 1e21]) {
      const what = `${name}: ${JSON.stringify(value)}`;
      const high = typeof value === "number" && value > 1e8;
      const f = loggedIn({ ...sound, [name]: value });
      const read = (other) => (other !== name ? sound[other] : high ? 2 ** bits(name) - 1 : 0);
      assert.deepEqual(told.map((other) => varbit(f, other)), told.map(read), `${what}: the login sends the others`);

      const left = Math.max(0, Math.min(most, read(earned)) - read(handedOut));
      const fabric = (name === claimed ? !high : read(complete) > 0) ? 1 : 0;
      assert.deepEqual(claim(f), [left, fabric], what);
      Completion.win(f.p, EXPERT);
      assert.deepEqual([varbit(f, wins), varbit(f, complete)], [Math.min(65535, read(wins) + 1), 1], `${what}: a win counts`);
      const [vouchers] = claim(f);
      assert.ok(vouchers <= most, `${what}: ${vouchers} vouchers`);
      assert.deepEqual(claim(f)[0], vouchers, `${what}: once`);
    }
  }
});
