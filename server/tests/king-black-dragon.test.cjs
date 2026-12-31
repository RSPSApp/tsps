// Run with: node --test server/tests/king-black-dragon.test.cjs
// The King Black Dragon's own dragonfire table (Wiki Dragonfire/King_Black_Dragon).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { _test } = require("../plugins/bosses/KingBlackDragon.plugin");

const { breathMax, DragonfireProtectionTier: Tier } = _test;

const PROTECTION = {
  none: { shield: false, prayer: false, tier: Tier.NONE },
  shield: { shield: true, prayer: false, tier: Tier.NONE },
  prayer: { shield: false, prayer: true, tier: Tier.NONE },
  shieldPrayer: { shield: true, prayer: true, tier: Tier.NONE },
  antifire: { shield: false, prayer: false, tier: Tier.ANTIFIRE },
  superAntifire: { shield: false, prayer: false, tier: Tier.SUPER_ANTIFIRE },
  shieldAntifire: { shield: true, prayer: false, tier: Tier.ANTIFIRE },
  shieldSuperAntifire: { shield: true, prayer: false, tier: Tier.SUPER_ANTIFIRE },
  prayerAntifire: { shield: false, prayer: true, tier: Tier.ANTIFIRE },
  prayerSuperAntifire: { shield: false, prayer: true, tier: Tier.SUPER_ANTIFIRE },
  shieldPrayerAntifire: { shield: true, prayer: true, tier: Tier.ANTIFIRE },
  shieldPrayerSuperAntifire: { shield: true, prayer: true, tier: Tier.SUPER_ANTIFIRE },
};

const FIERY = {
  none: 65, shield: 15, prayer: 20, shieldPrayer: 15, antifire: 50, superAntifire: 0,
  shieldAntifire: 0, shieldSuperAntifire: 0, prayerAntifire: 5, prayerSuperAntifire: 0,
  shieldPrayerAntifire: 0, shieldPrayerSuperAntifire: 0,
};
const SPECIAL = {
  none: 50, shield: 10, prayer: 15, shieldPrayer: 10, antifire: 50, superAntifire: 50,
  shieldAntifire: 10, shieldSuperAntifire: 10, prayerAntifire: 15, prayerSuperAntifire: 15,
  shieldPrayerAntifire: 10, shieldPrayerSuperAntifire: 10,
};

test("fiery breath maxima match the Wiki table", () => {
  for (const [key, protection] of Object.entries(PROTECTION)) {
    assert.equal(breathMax(false, protection), FIERY[key], key);
  }
});

test("special breath maxima match the Wiki table", () => {
  for (const [key, protection] of Object.entries(PROTECTION)) {
    assert.equal(breathMax(true, protection), SPECIAL[key], key);
  }
});

// The way into the lair (ladder, spider room, lever) and its diary credit are covered in kbd-lair-arrival.test.cjs.

test('Echo KBD renews its claim in the same lair and cancels the timer on exit', () => {
  const hooks={}, events=[], spawned=[], providers=[], levers=[];
  const timers = new Set();
  class Task {
    constructor(delay, key) { this.delay = delay; this.key = key; }
    stop() { timers.delete(this); }
  }
  const TaskManager = {
    submit(task) { if (task.key) timers.add(task); }, // Only the room's respawn timer.
    cancelTasks(key) { for (const task of timers) if (task.key === key) task.stop(); },
  };
  const tick = () => { for (const task of timers) if (--task.delay === 0) task.execute(); };
  class PrivateArea {
    constructor() { this.entities=[]; }
    add(npc) { this.entities.push(npc); }
    enter(player) { player.area=this; }
    destroy() { this.destroyed=true; }
    isDestroyed() { return !!this.destroyed; }
    postLeave() {}
  }
  const makeCombat=()=>({reset(){this.resetCount=(this.resetCount??0)+1;},getHitQueue(){return {clear:()=>{this.cleared=true;}};}});
  const api=new Proxy({
    core:{PrivateArea,Task,TaskManager,Boundary:class{},Location:class{constructor(...args){this.args=args;}},CombatMethod:class{},CombatType:{MAGIC:1,MELEE:2},NpcIdentifiers:{KING_BLACK_DRAGON:239,KING_BLACK_DRAGON_2:2642,KING_BLACK_DRAGON_3:6502},Projectile:{centreOf:n=>n},
      // The spider room's lever, up (the real map's is checked in kbd-lair-arrival.test.cjs).
      MapObjects:{get:(id)=>id===1816?{id:1816}:null}},
    getPrayerHandler:()=>({}),getCombatFactory:()=>({}),
    registerNpcCombatMethodProvider:(ids,method)=>providers.push(method),
    onCustomEvent:(name,fn)=>{hooks[name]=fn;},onNpcDeath:fn=>{hooks.death=fn;},
    onPlayerLogout:fn=>{hooks.logout=fn;},
    spawnNpc:(options)=>{const combat=makeCombat();const npc={id:options.id,getCombat:()=>combat};spawned.push(npc);return npc;},
    // The lever's teleport lands at once here (Levers.plugin.js plays it in game).
    emitCustomEvent(name, event) {
      events.push(name);
      if (name === "echo-boss:configure") event.configured = true;
      if (name === "echo-boss:claim" && event.player.hasOrb) event.token = "session-" + spawned.length;
      if (name === "lever:teleport") { levers.push(event); event.onArrival?.(); }
      if (name === "npc:respawn-ticks") {
        assert.equal(event.ticks, 16);
        event.ticks = 4;
      }
    },
  },{get:(obj,key)=>obj[key]??(()=>{})});
  require('../plugins/bosses/KingBlackDragon.plugin').register(api);
  const normalProviders=providers.length;
  const makePlayer=()=>{const combat=makeCombat();return {hasOrb:true,getPrivateArea(){return this.area;},getHitpoints:()=>99,setAttribute(){},moveTo(){},getCombat:()=>combat,sendMessage(){}};};
  const a=makePlayer(), b=makePlayer();
  hooks['echo-boss:start']({player:a,boss:'king-black-dragon'});
  hooks['echo-boss:start']({player:a,boss:'king-black-dragon'});
  hooks['echo-boss:start']({player:b,boss:'king-black-dragon'});
  assert.equal(spawned.length,2,'duplicate entry cannot spawn another dragon');
  assert.deepEqual(levers.map(l=>[l.player===b?'b':'a',...l.destination.args]),[['a',2271,4680,0],['b',2271,4680,0]],'each Echo entry pulls the lever into the lair, as the normal fight does');
  assert.deepEqual(levers.map(l=>[l.message?.spam,l.landed?.spam]),[["You pull the lever...","... and teleport into the Dragon's lair."],["You pull the lever...","... and teleport into the Dragon's lair."]],'with its recorded lines (rsprox_transcripts/242/900155.txt)');
  assert.ok(levers.every(l=>l.object?.id===1816),'the map\'s own lever is pulled');
  assert.notEqual(a.area,b.area);
  assert.deepEqual(spawned.map(npc=>npc.id),[239,239],'the normal King Black Dragon');
  assert.equal(providers.length,normalProviders,'Echo adds no controller of its own');
  assert.equal(events.filter(e=>e==='echo-boss:configure').length,2);
  hooks.death({npc:spawned[0]});hooks.death({npc:spawned[0]});
  assert.equal(events.filter(e=>e==='echo-boss:completed').length,1);
  hooks.death({npc:{__kbdEchoSession:spawned[1].__kbdEchoSession}});
  assert.equal(events.filter(e=>e==='echo-boss:completed').length,1,'an Echo black dragon of the brood dying does not complete the fight');
  hooks.death({npc:spawned[1]});
  assert.equal(events.filter(e=>e==='echo-boss:completed').length,2,'the King Black Dragon itself does');
  hooks.logout({player:a});hooks.logout({player:a});
  assert.equal(a.getCombat().cleared,true);
  assert.equal(spawned[0].getCombat().cleared,true);
  assert.equal(a.area.destroyed,true);
  assert.equal(timers.size, 1, "only the second room still has a timer");
  const room = b.area;
  const first = spawned[1].__kbdEchoSession;
  const oldToken = first.token;
  tick(); tick(); tick();
  assert.equal(spawned.length, 2);
  tick();
  assert.equal(spawned.length, 3);
  assert.equal(b.area, room);
  assert.ok(room.entities.includes(spawned[2]));
  assert.equal(levers.length, 2, "no second entry");
  const next = spawned[2].__kbdEchoSession;
  assert.notEqual(next, first);
  assert.notEqual(next.token, oldToken);
  assert.equal(first.completed, true, "old breath callbacks remain stopped");
  assert.equal(next.enraged, false);
  assert.equal(next.pools.size, 0);
  assert.equal(events.filter(e => e === "echo-boss:configure").length, 3);
  hooks.death({npc: spawned[1]});
  assert.equal(timers.size, 0, "late death of the old King is ignored");
  hooks.death({npc: spawned[2]});
  assert.equal(events.filter(e => e === "echo-boss:completed").length, 3);
  b.hasOrb = false;
  tick(); tick(); tick(); tick();
  assert.equal(spawned.length, 3, "the player must still carry the orb");
  room.postLeave(b, false);
  assert.equal(next.ended, true);
  assert.equal(room.destroyed, true);
  assert.equal(events.filter(e => e === "echo-boss:release").length, 3);
});

// dragon_ranged_ice_attack is 395 and dragon_ranged_lightning_attack 396 in the cache; 393 is fire, 394 toxic.
test("each breath sends its own projectile", () => {
  let Method = null;
  const sent = [];
  const api = new Proxy({
    core: {
      CombatMethod: class {},
      CombatType: { MAGIC: 1, MELEE: 2 },
      NpcIdentifiers: { KING_BLACK_DRAGON: 239, KING_BLACK_DRAGON_2: 2642, KING_BLACK_DRAGON_3: 6502 },
      Animation: class {},
      PrivateArea: class {},
      Task: class { stop() {} },
      TaskManager: { submit() {} },
      Boundary: class {},
      Location: class {},
      MapObjects: { get: () => null },
      Projectile: {
        arrivalCycles: () => 60,
        createProjectile: (from, to, id) => ({ sendProjectile: () => sent.push(id) }),
      },
    },
    getPrayerHandler: () => ({}),
    getCombatFactory: () => ({}),
    registerNpcCombatMethodProvider: (ids, method) => { Method ||= method; },
  }, { get: (obj, key) => obj[key] ?? (() => {}) });
  require("../plugins/bosses/KingBlackDragon.plugin").register(api);
  const breath = { dragon: 0, ice: 1, poison: 2, shock: 3 };
  for (const [name, projectile] of [["dragon", 393], ["ice", 395], ["poison", 394], ["shock", 396]]) {
    const method = new Method();
    method.currentAttackType = 1;
    method.currentBreath = breath[name];
    method.start({ performAnimation() {} }, {});
    assert.equal(sent.pop(), projectile, name);
  }
});

test("in melee range he bites a third of the time, and only toxic breath poisons", () => {
  let Method = null;
  const rolls = [];
  const poisonHandlers = [];
  const api = new Proxy({
    core: {
      CombatMethod: class {},
      CombatType: { MAGIC: 1, MELEE: 2 },
      NpcIdentifiers: { KING_BLACK_DRAGON: 239, KING_BLACK_DRAGON_2: 2642, KING_BLACK_DRAGON_3: 6502, KING_BLACK_DRAGON_4: 12440 },
      Animation: class {},
      PrivateArea: class {},
      Task: class { stop() {} },
      TaskManager: { submit() {} },
      Boundary: class {},
      Location: class {},
      Misc: { randomInclusive: () => rolls.shift() },
      MapObjects: { get: () => null },
      Projectile: { arrivalCycles: () => 60, createProjectile: () => ({ sendProjectile() {} }) },
    },
    getPrayerHandler: () => ({}),
    getCombatFactory: () => ({}),
    registerNpcCombatMethodProvider: (ids, method) => { Method ||= method; },
    onCustomEvent: (name, fn) => { if (name === "combat:npc-poison") poisonHandlers.push(fn); },
  }, { get: (obj, key) => obj[key] ?? (() => {}) });
  require("../plugins/bosses/KingBlackDragon.plugin").register(api);
  const choose = (distance, ...r) => {
    rolls.push(...r);
    const method = new Method();
    method.finished({ calculateDistance: () => distance }, {});
    return method;
  };
  // Melee range (Wiki, Mod Ash): 1/3 bite, 1/3 fiery breath, 1/3 one of the specials.
  assert.equal(choose(1, 0).currentAttackType, 2, "roll 0 bites");
  const fire = choose(1, 1, 0);
  assert.equal(fire.currentAttackType, 1);
  assert.equal(fire.currentBreath, 0, "fiery breath");
  const special = choose(1, 2, 1, 0);
  assert.equal(special.currentAttackType, 1);
  assert.equal(special.currentBreath, 1, "icy breath");
  // Out of melee range he always breathes, half of it a special.
  const far = choose(5, 1, 2);
  assert.equal(far.currentAttackType, 1);
  assert.equal(far.currentBreath, 3, "shocking breath");
  // Toxic breath's poison (starting at 8) is hits()' own effect; the shared roll for a
  // poisonous definition must not poison on the other breaths or his bite.
  const npc = (id) => ({ getRealId: () => id, getId: () => id });
  const king = { attacker: npc(239), handled: false };
  for (const fn of poisonHandlers) fn(king);
  assert.equal(king.handled, true, "the King does not poison through the shared roll");
  const other = { attacker: npc(6615), handled: false };
  for (const fn of poisonHandlers) fn(other);
  assert.equal(other.handled, false, "Scorpia still poisons through the shared roll");
});