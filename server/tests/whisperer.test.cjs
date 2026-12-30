const assert = require('node:assert/strict');
const { test, before, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const Common = require('../plugins/bosses/whisperer/Common.Whisperer');
const { Fight, canFreeze, beforeDeath, modifyHit, dropContext, bindingCounter } = require('../plugins/bosses/whisperer/Fight.Whisperer');
const Specials = require('../plugins/bosses/whisperer/Specials.Whisperer');
const Site = require('../plugins/bosses/whisperer/Site.Whisperer');
const { withRolls } = require('./helpers/roll-hit.cjs');
let core;
const scoreboardFile = path.resolve(__dirname,'../data/saves/whisperer-scoreboard.json');
beforeEach(t => {
    const read = fs.readFileSync, write = fs.writeFileSync, mkdir = fs.mkdirSync;
    const owns = file => typeof file === 'string' && path.resolve(file) === scoreboardFile;
    t.mock.method(fs,'readFileSync',(file,...args)=>owns(file)?'{}':read(file,...args));
    t.mock.method(fs,'writeFileSync',(file,...args)=>{if(!owns(file))return write(file,...args);});
    t.mock.method(fs,'mkdirSync',(directory,...args)=>{if(path.resolve(directory)!==path.dirname(scoreboardFile))return mkdir(directory,...args);});
});
before(async () => {
    await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
    new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load(); // the monsters' own stats and bonuses, as the server loads them
    core = PluginManager.getCoreApi();
    core.RegionManager.init();
    Common.init({ core, emitCustomEvent() { }, removeNpc() { } });
});
function fixture(spellbook) {
    const player = new Player(null);
    player.setUsername('whisperer-test');
    if (spellbook) player.setSpellbook(spellbook);
    player.isRegistered = () => true;
    const sender = new Proxy({}, { get: () => () => sender });
    player.getPacketSender = () => sender;
    player.sendMessage = () => { };
    player.getLocation().setX(2656);
    player.getLocation().setY(6380);
    player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99);
    player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false);
    player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99);
    const area = new (class extends core.PrivateArea {
        canFreeze(character, source) { return canFreeze(character, source); }
    })();
    const session = {
        player, area, ended: false,
        entranceSets: new Map(),
        setEntrance(id, shadow = false, rotation = null) {
            const key = shadow ? 'shadow' : 'normal';
            const current = this.entranceSets.get(key);
            if (current?.id === id) return;
            if (current) for (const object of current.objects) Common.deregisterObject(object);
            const offset = shadow ? Common.data.site.realmOffset : 0;
            const objects = Common.data.objects.entrance.map(([x, y, stored]) => Common.registerObject(this.area, id, x - offset, y, rotation ?? stored));
            this.entranceSets.set(key, { id, objects });
        },
        spawn(id, x, y) {
            const npc = core.NPC.create(id, new core.Location(x, y, 0));
            npc.isRegistered = () => true;
            npc.performAnimation = () => { };
            npc.forceChat = () => { };
            npc.setOwner(player);
            area.add(npc);
            return npc;
        },
    };
    area.add(player);
    const boss = session.spawn(Common.data.npcs.boss, 2655, 6369);
    boss.setMaxHitpoints(900);
    boss.setHitpoints(900);
    const fight = session.fight = new Fight(session, boss);
    boss.__whispererFight = fight;
    // Real PendingHits use the absolute World cycle; do not process them on an
    // unrelated test clock after achievement fixtures advance that cycle.
    let cycle = Math.max(100, core.World.getProcessCycle());
    const apply = () => player.getCombat().getHitQueue().process(++cycle);
    return { player, session, boss, fight, apply };
}
/** Disturbs and runs the tick she waits for the pickup before waking. */
function disturb(event) {
    const later = Common.later, queued = [];
    Common.later = (ticks, action) => queued.push(action);
    try { return Site.disturb(event); }
    finally { Common.later = later; for (const action of queued) action(); }
}
function startSpecial(fight,kind) {
    Specials.start(fight,kind);
    const preparation={seeds:6,screech:5,souls:4}[kind];
    for(let tick=0;tick<preparation;tick++) Specials.process(fight);
}

test('the three-tile Whisperer can follow the recorded diagonal pursuit steps with its whole footprint', t => {
    const f = fixture();
    assert.equal(f.boss.getSize(),3);
    f.boss.setNpcTransformationId(Common.data.npcs.melee);
    assert.equal(f.boss.getSize(),3);
    f.boss.setNeedsPlacement(false);
    f.boss.setScriptedMovement(true);
    // RSProx3285, normal actor12205:23066→23067→23068. The player stays
    // at2649,6369; the boss walks2655,6360→2654,6361→2653,6362.
    f.boss.setLocation(new core.Location(2655,6360,0));
    f.player.setLocation(new core.Location(2649,6369,0));
    const queue=f.boss.getMovementQueue();
    queue.reset();
    queue.addStep(2649,6369);
    let cycle=23066;
    t.mock.method(core.World,'getProcessCycle',()=>cycle);
    for(const [x,y] of [[2654,6361],[2653,6362]]) {
        cycle++;
        queue.beginCycle();
        queue.process();
        assert.deepEqual([f.boss.getLocation().getX(),f.boss.getLocation().getY()],[x,y]);
    }
});

test('a blocked outer footprint corner makes the Whisperer square the diagonal instead of clipping through it', () => {
    const f=fixture();
    f.boss.setNeedsPlacement(false);
    f.boss.setScriptedMovement(true);
    f.boss.setLocation(new core.Location(2655,6360,0));
    // This tile is inside the proposed3x3 northwest footprint, outside the
    // starting footprint and outside the safe west-only fallback footprint.
    const corner=new core.Location(2654,6363,0);
    f.session.area.setClip(corner,core.RegionManager.BLOCKED_TILE);
    assert.equal(core.RegionManager.blocked(corner,f.session.area),true);
    const queue=f.boss.getMovementQueue();
    queue.reset();
    queue.addStep(2649,6369);
    queue.beginCycle();
    queue.process();
    assert.deepEqual([f.boss.getLocation().getX(),f.boss.getLocation().getY()],[2654,6360]);
});


function pursuitWorldPasses(t,f) {
    let cycle=0;
    t.mock.method(core.World,'getProcessCycle',()=>cycle);
    f.player.setNeedsPlacement(false);
    f.boss.setNeedsPlacement(false);
    f.boss.setScriptedMovement(true);
    return () => {
        cycle++;
        // World.process runs NPC mechanics before player timers and area.
        f.boss.getTimers().process();
        f.boss.getMovementQueue().beginCycle();
        f.boss.getMovementQueue().process();
        f.player.getTimers().process();
        f.fight.process();
    };
}

test('normal binding takes its first actual pursuit step at cast plus five, not one movement pass later',t=>{
    const f=fixture(),step=pursuitWorldPasses(t,f);
    const origin=f.boss.getLocation().clone();
    f.fight.bind();
    for(let n=0;n<4;n++)step();
    assert.ok(f.boss.getLocation().equals(origin),'no first step through cast+4');
    step();
    assert.equal(f.fight.tick,5);
    assert.equal(f.boss.getLocation().equals(origin),false,'recorded NPC firstWALK+5 must reach the movement queue in time');
});

test('preparing pursuit a movement pass earlier does not advance already-adjacent melee',t=>{
    const f=fixture(),step=pursuitWorldPasses(t,f),melee=[];
    f.player.setLocation(new core.Location(2656,6372,0));
    const original=f.fight.melee.bind(f.fight);
    t.mock.method(f.fight,'melee',()=>{melee.push(f.fight.tick);original();});
    f.fight.bind();
    for(let n=0;n<4;n++)step();
    assert.deepEqual(melee,[]);
    step();
    assert.deepEqual(melee,[5]);
});

test('a counter cast four ticks after the bind lets her walk on until it takes hold',t=>{
    const f=fixture(),step=pursuitWorldPasses(t,f);
    const origin=f.boss.getLocation().clone();
    f.fight.bind();
    for(let n=0;n<4;n++)step();
    assert.ok(f.boss.getMovementQueue().hasPendingWork(),'next NPC pass has a prepared pursuit route');
    counterCast(f);
    step();
    assert.ok(!f.boss.getLocation().equals(origin),'she takes her first step with the spell on its way');
    for(let n=0;n<4;n++)step();
    const held=f.boss.getLocation().clone();
    step();
    assert.ok(f.boss.getLocation().equals(held),'the counter stops her');
    assert.equal(f.fight.boundUntil,0);
});

/** A freeze from the fight's own player, as an ice spell's cast makes it. */
const counterCast = f => core.CombatFactory.freezeTicks(f.boss, 32, null, f.player, 'ice');
const passTicks = (f, n) => { for (let i = 0; i < n; i++) f.fight.process(); };

test('generic pre-rolled hits retain ordinary prayer blocking unless explicit mitigation bypass is requested', () => {
    for(const bypassProtectionPrayer of [false,true]) {
        const f=fixture();
        f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MELEE]=true;
        const method=new(class extends core.CombatMethod {type(){return core.CombatType.MELEE;}hits(){return[];}})();
        const hit=new core.PendingHit(f.boss,f.player,method,{damage:28,rollAccuracy:false,bypassProtectionPrayer});
        assert.equal(hit.getTotalDamage(),28,'the roll is made before the overhead is read');
        core.CombatFactory.applyHitTimeDefences(hit);
        assert.equal(hit.getTotalDamage(),bypassProtectionPrayer?28:0,'the overhead is read when the hit lands');
    }
});

for (const protectedMelee of [false, true]) test(`paired melee supports rearmed real Vengeance with protected=${protectedMelee}`, t => {
    const f = fixture();
    t.mock.method(Math, 'random', () => 0.999);
    f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MELEE] = protectedMelee;
    const damage = protectedMelee ? 28 : 42, returned = Math.floor(damage * .75);
    f.player.setHasVengeance(true);
    f.fight.melee();
    f.apply();
    assert.equal(f.player.getHitpoints(), 99 - damage);
    assert.equal(f.player.hasVengeanceReturn(), false, 'first impact consumes Vengeance');
    f.boss.getCombat().getHitQueue().process(101);
    assert.equal(f.boss.getHitpoints(), 900 - returned);
    // A second successful cast between impacts must trigger on the second hit.
    f.player.setHasVengeance(true);
    f.fight.process();
    f.apply();
    f.boss.getCombat().getHitQueue().process(102);
    assert.equal(f.player.getHitpoints(), 99 - damage * 2);
    assert.equal(f.player.hasVengeanceReturn(), false);
    assert.equal(f.boss.getHitpoints(), 900 - returned * 2);
    assert.equal(f.fight.perfectKill, protectedMelee);
});

test('both real melee impacts expend recoil according to the applied paired damage', t => {
    const f = fixture();
    t.mock.method(Math, 'random', () => 0.999);
    f.player.getEquipment().set(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_RECOIL));
    f.fight.melee();
    f.apply();
    f.boss.getCombat().getHitQueue().process(101);
    assert.equal(f.boss.getHitpoints(), 895);
    assert.equal(f.player.getAttribute(core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE), 5);
    f.fight.process();
    f.apply();
    f.boss.getCombat().getHitQueue().process(102);
    assert.equal(f.boss.getHitpoints(), 890);
    assert.equal(f.player.getAttribute(core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE), 10);
});

test('physical melee applies the actual Elysian reaction only once per impact', t => {
    const f=fixture(),graphics=[];
    f.player.getEquipment().set(core.Equipment.SHIELD_SLOT,new core.Item(core.ItemIdentifiers.ELYSIAN_SPIRIT_SHIELD));
    t.mock.method(Math,'random',()=>0);
    t.mock.method(f.player,'performGraphic',graphic=>graphics.push(graphic.getId()));
    f.fight.melee();f.apply();
    assert.equal(f.player.getHitpoints(),78,'28 reduced by one 25-percent shield reaction');
    assert.deepEqual(graphics,[321]);
    f.fight.process();f.apply();
    assert.equal(f.player.getHitpoints(),57);
    assert.deepEqual(graphics,[321,321]);
});

test('lethal melee reflection follows player HP and cancels the second strike in real NPC-before-player order', t => {
    let cycle=100;
    t.mock.method(core.World,'getProcessCycle',()=>cycle);
    const f=fixture();
    t.mock.method(Math,'random',()=>.999);
    t.mock.method(PluginManager,'emitNpcBeforeDeath',event=>{beforeDeath(event);return event.preventDeath;});
    f.player.getEquipment().set(core.Equipment.RING_SLOT,new core.Item(core.ItemIdentifiers.RING_OF_RECOIL));
    f.fight.enraged=true;f.fight.nextAttack=Infinity;f.fight.startedSpecials=3;
    f.boss.setHitpoints(5);
    // The player's HP pass has already run when its area queues this melee.
    f.player.getCombat().getHitQueue().process(cycle);
    f.fight.melee();
    assert.equal(f.player.getHitpoints(),99);
    cycle++;
    f.boss.getCombat().getHitQueue().process(cycle);
    f.player.getCombat().getHitQueue().process(cycle);
    f.fight.process(); // Queue the second strike after the HP pass.
    assert.equal(f.player.getHitpoints(),57);
    assert.equal(f.boss.getHitpoints(),5,'reflection waits for the next NPC pass');
    assert.equal(f.fight.perfectKill,false);
    assert.equal(f.fight.over,false);
    cycle++;
    f.boss.getCombat().getHitQueue().process(cycle);
    assert.equal(f.boss.getHitpoints(),0);
    assert.equal(f.fight.over,true);
    assert.equal(f.fight.perfectKill,false,'lethal grade includes the actual preceding damage');
    assert.equal(f.fight.elapsedTicks,2);
    f.player.getCombat().getHitQueue().process(cycle);
    assert.equal(f.player.getHitpoints(),57,'the queued second strike cannot land after victory');
});

for(const terminal of ['finish','stop']) test(`queued physical melee does not consume retaliation after ${terminal}`, t=>{
    const f=fixture();
    f.player.setHasVengeance(true);
    f.player.getEquipment().set(core.Equipment.RING_SLOT,new core.Item(core.ItemIdentifiers.RING_OF_RECOIL));
    f.fight.melee();
    assert.equal([...f.fight.pendingDamage][0].getSource(),f.boss);
    f.fight[terminal]();
    f.apply();f.boss.getCombat().getHitQueue().process(101);
    assert.equal(f.player.getHitpoints(),99);
    assert.equal(f.boss.getHitpoints(),900);
    assert.equal(f.player.hasVengeanceReturn(),true);
    assert.equal(f.player.getAttribute(core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE),undefined);
    assert.equal(f.fight.perfectKill,true);
});

test('ordinary hazard damage retains its non-reflecting path', () => {
    const f=fixture();
    f.player.setHasVengeance(true);
    f.player.getEquipment().set(core.Equipment.RING_SLOT,new core.Item(core.ItemIdentifiers.RING_OF_RECOIL));
    Common.damage(f.fight,20,20);
    f.apply();f.boss.getCombat().getHitQueue().process(101);
    assert.equal(f.player.getHitpoints(),79);
    assert.equal(f.boss.getHitpoints(),900);
    assert.equal(f.player.hasVengeanceReturn(),true);
    assert.equal(f.player.getAttribute(core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE),undefined);
    assert.equal(f.fight.sanity,80);
});
test('cache identities distinguish spawn, boss, soul, effect and animation', () => {
    assert.equal(core.CacheDefinitions.getNpc(Common.data.npcs.boss).name, 'The Whisperer');
    assert.equal(core.CacheDefinitions.getNpc(Common.data.npcs.figure).name, 'Odd Figure');
    assert.equal(core.CacheDefinitions.getSeqName(Common.data.animations.tentacleSpawn), 'npc_whisperer_tentacle_01_spawn_01');
    for (const name of ['appear','screech','screechHold','screechBlast','seeds','souls','soulChant','soulResolve'])
        assert.match(core.CacheDefinitions.getSeqName(Common.data.animations[name]), /whisperer/, name);
    assert.equal(core.CacheDefinitions.getInterfaceId('sanity'), 834);
    assert.equal(core.CacheDefinitions.getVarbitId('sanity'), 15064);
});
test('volley patterns progress by completed specials and enrage starts ranged in pairs', () => {
    const { fight } = fixture();
    assert.deepEqual(fight.pattern('magic'), ['magic', 'magic', 'magic']);
    fight.completed = 1;
    assert.deepEqual(fight.pattern('ranged'), ['ranged', 'ranged', 'magic']);
    fight.completed = 3;
    assert.deepEqual(fight.pattern('magic'), ['magic', 'ranged', 'magic']);
    fight.enraged = true;
    assert.deepEqual([0, 1, 2, 3].map(n => { fight.attacks = n; return fight.pattern()[0]; }), ['ranged', 'ranged', 'magic', 'magic']);
});

test('normal volleys animate each handed shot with fixed three-tick flight and captured packet geometry', t => {
    const f = fixture(), animations = [], impacts = [], packets = [], waves = [];
    f.player.moveTo(new core.Location(2656,6378,0));
    t.mock.method(Math, 'random', () => 0);
    t.mock.method(f.boss, 'performAnimation', animation => animations.push([f.fight.tick,animation.getId()]));
    t.mock.method(f.fight, 'impact', style => impacts.push([f.fight.tick,style]));
    t.mock.method(f.fight, 'spawnTentacles', () => waves.push(f.fight.tick));
    const sender = new Proxy({}, { get: (_,key) => key === 'sendProjectile' ? (...args) => packets.push(args) : () => sender });
    f.player.getPacketSender = () => sender;
    f.fight.volley();
    for (let tick = 0; tick < 6; tick++) f.fight.process();
    assert.deepEqual(animations, [[1,10237],[2,10238],[3,10237]]);
    assert.deepEqual(impacts, [[4,'ranged'],[5,'ranged'],[6,'ranged']]);
    assert.deepEqual(waves, [5]);
    assert.equal(packets.length,3);
    for (const packet of packets) assert.deepEqual([packet[3],packet[4],packet[5]*4,packet[6]*4,packet[8],packet[9],packet[10]], [90,2444,350,100,30,254,128]);
});

test('enrage pairs alternate handed animations and launch one tentacle with each shot', t => {
    const f = fixture(), animations = [], waves = [];
    f.player.moveTo(new core.Location(2656,6378,0)); f.fight.enraged = true;
    t.mock.method(f.boss,'performAnimation',animation=>animations.push(animation.getId()));
    t.mock.method(f.fight,'spawnTentacles',()=>waves.push(f.fight.tick));
    t.mock.method(f.fight,'impact',()=>{});
    f.fight.volley();
    for (let tick = 0; tick < 7; tick++) f.fight.process();
    assert.deepEqual(animations,[10237,10238,10243,10244]);
    assert.deepEqual(waves,[1,3,5,7]);
});
test('actual applied damage spoils perfect context; immune and zero hits do not', () => {
    const f = fixture();
    Common.damage(f.fight, 0);
    f.apply();
    assert.equal(f.fight.perfectKill, true);
    Common.damage(f.fight, 5);
    f.apply();
    assert.equal(f.player.getHitpoints(), 94);
    assert.equal(f.fight.perfectKill, false);
    f.fight.over = true;
    f.boss.setHitpoints(0);
    const context = {};
    dropContext({ player: f.player, npc: f.boss, context });
    assert.equal(context.perfectKill, false);
});
test('sanity drains and recovers on the session grid, and zero sanity ramps every two ticks', t => {
    const f = fixture(), varbits = [], messages = [], dam = [];
    let cycle = 1000;
    t.mock.method(core.World, 'getProcessCycle', () => cycle);
    t.mock.method(Common, 'damage', (fight, amount) => dam.push([cycle, amount]));
    t.mock.method(Common, 'landNow', () => {});
    f.player.getPacketSender = () => new Proxy({}, { get: (_, key) => (...args) => {
        if (key === 'sendVarbit') varbits.push(args);
        return undefined;
    } });
    f.player.sendMessage = text => messages.push([cycle, text]);
    f.session.startedAt = 1000;
    f.fight.shadow = true;
    f.fight.sanity = 50;
    for (cycle of [1000, 1001, 1002, 1003])
        f.fight.sanityTick();
    assert.equal(f.fight.sanity, 47);
    assert.equal(f.player.getSkillManager().getCurrentLevel(core.Skill.PRAYER), 96);
    assert.deepEqual(varbits.filter(([id]) => id === 15069), [[15069, 1000]], '15069 marks the loss');
    f.fight.shadow = false;
    for (cycle of [1004, 1008])
        f.fight.sanityTick();
    assert.equal(f.fight.sanity, 47, '8 ticks since the loss: no recovery yet');
    cycle = 1012;
    f.fight.sanityTick();
    assert.equal(f.fight.sanity, 48);
    assert.deepEqual(varbits.filter(([id]) => id === 15069), [[15069, 1000]], 'a gain leaves 15069 alone');
    f.fight.nextAttack = Infinity;
    cycle = 1020;
    f.fight.changeSanity(-f.fight.sanity);
    assert.deepEqual(messages, [[1020, Common.data.messages.insanity]], 'the darkness line lands with sanity zero');
    assert.deepEqual(varbits.filter(([id]) => id === 15069).at(-1), [15069, 1020]);
    for (let i = 1; i <= 6; i++) {
        cycle = 1020 + i;
        f.fight.process();
    }
    assert.deepEqual(dam, [[1023, 10], [1025, 20]], 'first hit at +3, then every 2 ticks, 10% of max HP per step');
});
test('normal lethal blow enters 140 HP enrage and only final lethal damage ends fight', () => {
    const f = fixture();
    const event = { npc: f.boss, preventDeath: false };
    beforeDeath(event);
    assert.equal(event.preventDeath, true);
    assert.equal(f.boss.getHitpoints(), 140);
    assert.equal(f.fight.enraged, true);
    assert.equal(f.fight.shadow, false, 'realm transfer waits for the phase transition');
    const end = { npc: f.boss, preventDeath: false };
    beforeDeath(end);
    assert.equal(end.preventDeath, false);
    assert.equal(f.fight.over, true);
    assert.equal(f.fight.sanity, 100);
});
test('the enrage keeps her 900 maximum and the combat XP bonus that goes with it', () => {
    const f = fixture();
    assert.equal(f.boss.getCombatXpMultiplier(), 1.825, 'the formula on her 900 hitpoints');
    beforeDeath({ npc: f.boss, preventDeath: false });
    assert.equal(f.boss.getMaxHitpoints(), 900, 'the HUD reads 140/900');
    assert.equal(f.boss.getHitpoints(), 140);
    assert.equal(f.boss.getCombatXpMultiplier(), 1.825);
});
test('special incoming damage reduction uses current realm and soul vulnerability', () => {
    const f = fixture();
    f.fight.special = { kind: 'seeds' };
    const hit = withRolls({ parts: [new core.HitDamage(100, core.HitMask.RED)], getHits() { return this.parts; }, updateTotalDamage() { } });
    modifyHit({ npc: f.boss, hit });
    assert.equal(hit.parts[0].getDamage(), 30);
    f.fight.shadow = true;
    hit.parts[0].setDamage(100);
    modifyHit({ npc: f.boss, hit });
    assert.equal(hit.parts[0].getDamage(), 40);
});
test('seeds finish on all light tiles; dark tile hurts and timeout deals 75', () => {
    const f = fixture();
    startSpecial(f.fight, 'seeds');
    const seeds = [...f.fight.special.seeds];
    const dark = seeds.find(seed => !seed.light);
    f.player.moveTo(new core.Location(dark.x, dark.y, 0));
    Specials.process(f.fight);
    f.apply();
    assert.ok(f.player.getHitpoints() < 99);
    for (const seed of seeds.filter(seed => seed.light)) {
        f.player.moveTo(new core.Location(seed.x, seed.y, 0));
        Specials.process(f.fight);
    }
    assert.equal(f.fight.special, null);
    assert.equal(f.fight.completed, 1);
    const late = fixture();
    startSpecial(late.fight, 'seeds');
    late.fight.special.left = 1;
    Specials.process(late.fight);
    late.apply();
    assert.equal(late.player.getHitpoints(), 24);
});
test('screech cover is exactly the 2x2 behind a column and each blast weakens all columns', () => {
    const f = fixture();
    startSpecial(f.fight, 'screech');
    assert.equal(f.fight.special.columns.length, 8);
    const column = f.fight.special.columns.find(c => c.hp === 20);
    f.player.moveTo(new core.Location(column.x, column.y + 2, 0));
    f.fight.special.left = 1;
    Specials.process(f.fight);
    Specials.process(f.fight);
    Specials.process(f.fight);
    f.apply();
    assert.equal(f.player.getHitpoints(), 99);
    assert.equal(column.active, false);
    assert.ok(f.fight.special.columns.some(c => c.active && c.hp === 40));
    assert.ok(f.fight.special.columns.every(c => !c.active || [20, 40].includes(c.hp)));
});
test('all four published seed patterns contain their full light and dark layouts', () => {
    assert.deepEqual([0, 1, 2, 3].map(pattern => {
        const seeds = Specials.seedLayout(pattern);
        return [seeds.length, seeds.filter(s => s.light).length];
    }), [[24, 12], [24, 16], [28, 14], [28, 14]]);
});

test('the first two seed layouts use the ordinary-game tile grid rather than the rotated screenshot grid', () => {
    // Wiki alternate-view tile diagram; corroborated by normal level791 capture3285 ticks20931/21824.
    const positions = [[-2,0],[-2,4],[-4,2],[-4,0],[-3,-1],[2,0],[2,4],[4,2],[0,2],[4,0],[0,4],[1,3],[3,3],[3,1],[2,2],[-2,-4],[-4,-2],[-1,-3],[-3,-3],[-2,-2],[2,-4],[4,-2],[0,-2],[0,-4]];
    const lights = [[-2,0],[-2,4],[-4,2],[2,0],[2,4],[4,2],[0,2],[-2,-4],[-4,-2],[2,-4],[4,-2],[0,-2]];
    const sorted = values => values.map(value => value.join(',')).sort();
    for (const pattern of [0, 1]) {
        const seeds = Specials.seedLayout(pattern);
        assert.deepEqual(sorted(seeds.map(s => [s.dx,s.dy])), sorted(positions));
        assert.deepEqual(sorted(seeds.filter(s => s.light).map(s => [s.dx,s.dy])),
            sorted(pattern ? [...lights,[-4,0],[4,0],[0,4],[0,-4]] : lights));
    }
});

test('normal seed centre and all eight screech columns occupy the captured cathedral tiles in both realms', t => {
    const f = fixture(); t.mock.method(Math, 'random', () => 0);
    startSpecial(f.fight, 'seeds');
    assert.deepEqual([f.boss.getLocation().getX(),f.boss.getLocation().getY()], [2655,6368]);
    assert.ok(f.fight.special.seeds.some(s => s.light && s.x === 2654 && s.y === 6369));
    startSpecial(f.fight, 'screech');
    assert.deepEqual([f.boss.getLocation().getX(),f.boss.getLocation().getY()], [2655,6356]);
    const expected = [[2646,6365],[2648,6361],[2651,6363],[2654,6364],[2657,6364],[2660,6363],[2663,6361],[2665,6365]];
    assert.deepEqual(f.fight.special.columns.map(c => [c.x,c.y]), expected);
    f.fight.setShadow(true);
    assert.deepEqual(f.fight.special.columns.map(c => [c.x+256,c.y]), expected);
});

test('the boss stays in view through its special reposition and both realm swaps, as captured', t => {
    // Capture 3285: every one of the boss's moves (61) is a telejump: the special's reposition and
    // each realm swap. A plain moveTo drops it from the player's NPCs for the tick.
    const f = fixture(); t.mock.method(Math, 'random', () => 0);
    const { World } = require('../dist/game/World');
    delete f.boss.isRegistered; // the fixture's stand-in; the view check needs the world's list
    assert.equal(World.getNpcs().add(f.boss), true);
    t.after(() => { if (World.getNpcs().get(f.boss.getIndex()) === f.boss) World.getNpcs().remove(f.boss); });
    const inView = () => {
        World.updateLocalNpcs(f.player, [f.boss]);
        const seen = f.player.getLocalNpcs().includes(f.boss);
        f.boss.resetUpdating();
        f.boss.setNeedsPlacement(false);
        return seen;
    };
    f.player.setLocation(new core.Location(2655, 6364, 0)); // mid-cathedral, within 15 of both rows
    f.boss.setNeedsPlacement(false);
    assert.ok(inView(), 'in view before the special');
    startSpecial(f.fight, 'screech');
    assert.deepEqual([f.boss.getLocation().getX(),f.boss.getLocation().getY()], [2655,6356]);
    World.updateLocalNpcs(f.player, [f.boss]);
    assert.ok(f.player.getLocalNpcs().includes(f.boss), 'in view after the special reposition');
    f.boss.resetUpdating(); f.boss.setNeedsPlacement(false);
    f.fight.setShadow(true);
    assert.equal(f.boss.getLocation().getX(), 2655 - 256, 'into the Shadow Realm');
    assert.ok(inView(), 'in view after the swap into the Shadow Realm');
    f.fight.setShadow(false);
    assert.equal(f.boss.getLocation().getX(), 2655, 'back to the real world');
    assert.ok(inView(), 'in view after the swap back');
});

test('a swap or reposition on a tick the boss stepped re-adds it instead of sending the step', t => {
    // Review of #7686: NPC movement runs before the fragment and the fight pass, so the boss can have
    // stepped this tick. A walk direction left on it went out as a one-tile walk ahead of the
    // telejump, and clients kept it where it was (in the other realm, 256 tiles away).
    const { createNpcSyncState, encodeNpcSync } = require('../dist/net/protocol/ClientProtocol');
    const { PlayerSession } = require('../dist/net/PlayerSession');
    const direction = dir => PlayerSession.prototype.clientDirection.call(null, dir);
    const firstEntry = (f, move) => {
        const boss = f.boss, local = { x:2655, y:6382, level:0 };
        const view = () => ({ index:9, typeId:boss.getId(), rotation:0, x:boss.getLocation().getX(), y:boss.getLocation().getY(), level:0,
            walkDirection:direction(boss.getWalkingDirection()), runDirection:direction(boss.getRunningDirection()) });
        const state = createNpcSyncState();
        encodeNpcSync(1, local, [view()], state);
        move();
        const body = encodeNpcSync(2, local, [view()], state).subarray(3).subarray(11);
        return { update:(body[1] >> 7) & 1, type:(body[1] >> 5) & 3, at:[boss.getLocation().getX(), boss.getLocation().getY()] };
    };
    const step = f => {
        const from = f.boss.getLocation().clone();
        f.boss.getMovementQueue().addStep(from.getX(), from.getY() + 1);
        f.boss.getMovementQueue().process();
        assert.ok(f.boss.getWalkingDirection().getId() >= 0, 'the boss stepped this tick');
    };
    const swap = fixture(); t.mock.method(Math, 'random', () => 0);
    swap.player.setLocation(new core.Location(2655, 6382, 0));
    assert.deepEqual(firstEntry(swap, () => { step(swap); swap.fight.setShadow(true); }), { update:1, type:3, at:[2399,6370] },
        'the swap into the Shadow Realm is a re-add there');
    const reposition = fixture();
    reposition.player.setLocation(new core.Location(2655, 6382, 0));
    step(reposition); reposition.boss.resetUpdating();
    Specials.start(reposition.fight, 'screech');
    assert.deepEqual(firstEntry(reposition, () => { step(reposition); Specials.process(reposition.fight); }), { update:1, type:3, at:[2655,6356] },
        'the screech reposition is a re-add on the row');
});

test('normal souls occupy twelve fixed cathedral tiles with independently shuffled chant roles', t => {
    const expected = [[2650,6375],[2650,6373],[2648,6373],[2660,6375],[2662,6373],[2648,6366],[2650,6364],[2652,6362],[2662,6362],[2662,6364],[2664,6364],[2664,6371]];
    const assignments = [];
    for (const random of [0, .99]) {
        const f = fixture(); t.mock.method(Math, 'random', () => random);
        startSpecial(f.fight, 'souls');
        assert.deepEqual(f.fight.special.souls.map(s => [s.npc.getLocation().getX(),s.npc.getLocation().getY()]), expected);
        assert.deepEqual([0,1,2,3].map(group => f.fight.special.souls.filter(s => s.group === group).length), [2,3,3,4]);
        assignments.push(f.fight.special.souls.map(s => s.group));
        f.fight.setShadow(true);
        assert.deepEqual(f.fight.special.souls.map(s => [s.npc.getLocation().getX()+256,s.npc.getLocation().getY()]), expected);
    }
    assert.notDeepEqual(assignments[0], assignments[1]);
});
test('soul sets remain attackable only in shadow and timeout with no full set damages and heals', () => {
    const f = fixture();
    startSpecial(f.fight, 'souls');
    assert.equal(f.fight.special.souls.length, 12);
    const hit = { parts: [new core.HitDamage(10, core.HitMask.RED)], getHits() { return this.parts; }, updateTotalDamage() { } };
    modifyHit({ npc: f.fight.special.souls[0].npc, hit });
    assert.equal(hit.parts[0].getDamage(), 0);
    f.fight.special.left = 1;
    f.boss.setHitpoints(500);
    Specials.process(f.fight);
    f.apply();
    assert.equal(f.player.getHitpoints(), 99, 'nothing until the result');
    for (let tick = 0; tick < 3; tick++) f.fight.process();
    f.apply();
    assert.equal(f.player.getHitpoints(), 59);
    assert.equal(f.fight.sanity, 60);
    assert.equal(f.boss.getHitpoints(), 575);
});
test('final death cancels queued encounter damage instead of hitting after the kill', () => {
    const f = fixture();
    Common.damage(f.fight, 20, 20);
    f.fight.finish();
    f.apply();
    assert.equal(f.player.getHitpoints(), 99);
});
test('a kill in the Shadow Realm fades out with script 1833 and leaves the realm a tick later, before the kill count (rsprox 3281 2755-2761)', t => {
    const f = fixture();
    const scripts = [], sounds = [];
    const sender = new Proxy({}, { get: (_target, key) => (...args) => {
        if (key === 'sendClientScript') scripts.push(args);
        if (key === 'sendSoundEffect') sounds.push(args[0]);
        return sender;
    } });
    f.player.getPacketSender = () => sender;
    f.fight.setShadow(true);
    const shadowX = f.player.getLocation().getX();
    const queued = [];
    t.mock.method(Common, 'later', (ticks, action) => queued.push([ticks, action]));
    f.fight.finish();
    const { onDeathAnimation } = require('../plugins/bosses/whisperer/Fight.Whisperer');
    f.boss.getCurrentDefinition = () => ({ getDeathTicks: () => 6 });
    onDeathAnimation({ npc: f.boss });
    assert.deepEqual(scripts, [], 'no fade on the lethal hit or the death animation (2754, 2755)');
    assert.deepEqual(queued.map(([after]) => after), [4], 'the fade is two ticks before the kill count (2759, 2761)');
    queued[0][1]();
    assert.deepEqual(scripts[0], [1833, 0, 255, 0, 0, 20]);
    assert.ok(sounds.includes(3963));
    assert.equal(f.fight.shadow, true, 'still in the Shadow Realm behind the fade');
    assert.equal(f.player.getLocation().getX(), shadowX);
    const [ticks, action] = queued.find(([after]) => after === 1) ?? [];
    assert.equal(ticks, 1);
    action();
    assert.equal(f.fight.shadow, false);
    assert.equal(f.player.getLocation().getX(), shadowX + Common.data.site.realmOffset);
    assert.deepEqual(scripts.at(-1), [1833, 0, 0, 0, 255, 20]);
});
test('projectile prayer is checked at scheduled impact and correct protection prevents recoil too', t => {
    const f = fixture();
    t.mock.method(core.CombatFactory, 'applyStyleDamage', hit => { hit.getHits()[0].setDamage(20); hit.updateTotalDamage(); });
    const hits = [];
    t.mock.method(core.CombatFactory, 'executeHit', hit => {
        hits.push(hit.getTotalDamage());
        f.player.getCombat().getHitQueue().addPendingDamage(hit.getHits());
    });
    f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MAGIC] = true;
    f.fight.impact('magic');
    f.apply();
    assert.deepEqual(hits, [0]);
    assert.equal(f.player.getHitpoints(), 99);
    f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MAGIC] = false;
    f.fight.impact('magic');
    f.apply();
    assert.deepEqual(hits, [0, 20]);
    assert.equal(f.player.getHitpoints(), 79);
    assert.equal(f.fight.perfectKill, false);
});
test('tentacles remain at their three-tile origins and strike static four-tile rays after three ticks', t => {
    const f = fixture(), graphics = [];
    f.player.moveTo(new core.Location(2656,6376,0));
    t.mock.method(Math,'random',()=>0);
    t.mock.method(f.fight,'validTentacleTile',()=>true);
    const sender = new Proxy({}, {get:(_,key)=>key==='sendGraphic' ? (g,p)=>graphics.push([g.getId(),g.getDelay(),p.getX(),p.getY()]) : ()=>sender});
    f.player.getPacketSender=()=>sender;
    f.fight.spawnTentacles();
    assert.deepEqual(f.fight.tentacles.map(t=>[t.npc.getLocation().getX(),t.npc.getLocation().getY()]),[[2651,6371],[2659,6371],[2659,6379],[2651,6379]]);
    const origin=f.fight.tentacles[0].npc.getLocation();
    const originTile=[origin.getX(),origin.getY()];
    f.player.moveTo(new core.Location(2653,6373,0));
    for(let tick=1;tick<=2;tick++){f.fight.tick=tick;f.fight.processTentacles();f.apply();assert.equal(f.player.getHitpoints(),99);}
    assert.deepEqual(graphics.slice(0,4),[[2447,5,2653,6373],[2448,10,2654,6374],[2449,15,2655,6375],[2450,20,2656,6376]]);
    assert.deepEqual([origin.getX(),origin.getY()],originTile);
    f.fight.setShadow(true);
    f.fight.tick=3;f.fight.processTentacles();f.apply();assert.equal(f.player.getHitpoints(),79);
    f.fight.processTentacles();f.apply();assert.equal(f.player.getHitpoints(),79,'one hit per wave');
    f.fight.tick=4;f.fight.processTentacles();assert.equal(f.fight.tentacles.length,0);
});
test('soul rewards count a lethal hit before its delayed death event', () => {
    const f = fixture();
    startSpecial(f.fight, 'souls');
    const vita = f.fight.special.souls.filter(s => s.group === 0);
    f.player.setHitpoints(50);
    for (const soul of vita)
        beforeDeath({ npc: soul.npc, preventDeath: false });
    assert.ok(f.fight.special.rewarded.has(0));
    assert.equal(f.player.getHitpoints(), 50, 'the reward waits for the result');
    while (f.fight.special) Specials.process(f.fight);
    for (let tick = 0; tick < 3; tick++) f.fight.process();
    assert.equal(f.player.getHitpoints(), 69, '20 percent of the base hitpoints level');
});
test('postquest entry needs a fragment, owns both realms and cleans actors and UI on leave', t => {
    const f = fixture();
    const removed = [];
    let questComplete = false;
    Common.init({ core,
        emitCustomEvent(name, event) {
            if (name === 'quest:is-complete')
                event.complete = questComplete;
        },
        removeNpc(npc) { removed.push(npc); },
        spawnNpc({ id, x, y, z }) { return f.session.spawn(id, x, y); },
    });
    const figure = f.session.spawn(Common.data.npcs.figure, 2655, 6369);
    assert.equal(disturb({ player: f.player, npc: figure }), false);
    questComplete = true;
    assert.equal(disturb({ player: f.player, npc: figure }), true);
    assert.equal(Site.sessionOf(f.player), undefined, 'missing fragment does not allocate an area');
    f.player.getInventory().adds(core.ItemIdentifiers.BLACKSTONE_FRAGMENT, 1);
    // Walking out with the awakening prompt open: Yes must not start the fight or spend the orb.
    const orb = Common.data.items.awakenerOrb;
    let yes;
    Common.api.sendMultiChatboxPrompt = (player, question, first, accept) => { yes = accept; };
    f.player.getInventory().adds(orb, 1);
    const stood = f.player.getLocation().clone();
    f.player.moveTo(new core.Location(2655, 6370, 0));
    disturb({ player: f.player, npc: figure });
    f.player.moveTo(new core.Location(3213, 3428, 0));
    yes();
    assert.equal(Site.sessionOf(f.player), undefined, 'no fight from afar');
    assert.equal(f.player.getInventory().getAmount(orb), 1, 'orb kept');
    f.player.getInventory().delete(orb, 1);
    f.player.moveTo(stood);
    disturb({ player: f.player, npc: figure });
    const session = Site.sessionOf(f.player);
    assert.ok(session);
    const fight = session.fight;
    assert.equal(f.player.getInventory().contains(28357), true, 'entry normalizes a stale glowing fragment from the earlier implementation');
    assert.equal(f.player.getInventory().contains(28356), false);
    assert.equal(session.area.canAttack(f.player, fight.boss), false, 'waking Odd Figure is not attackable');
    for(let i=0;i<5;i++)fight.process();
    assert.equal(session.area.canAttack(f.player, fight.boss), true);
    assert.equal(session.area.canAttack(new Player(null), fight.boss), false);
    startSpecial(fight, 'seeds');
    const event = { player: f.player, itemId: core.ItemIdentifiers.BLACKSTONE_FRAGMENT_2, option: 'Activate' };
    const queued = [];
    t.mock.method(Common, 'later', (ticks, action) => queued.push([ticks, action]));
    assert.equal(Site.fragmentAction(event), true);
    assert.equal(event.handled, true);
    assert.equal(f.player.getLocation().getX(), 2656, 'the click fades out; the jump waits a tick (3281 2638 -> 2639)');
    assert.deepEqual(queued.map(([ticks]) => ticks), [1]);
    queued.shift()[1]();
    assert.equal(f.player.getLocation().getX(), 2400);
    startSpecial(fight,'screech');
    assert.equal(fight.shadow,true);
    for(let tick=6;tick<=14;tick++)Specials.process(fight);
    assert.equal(f.player.getInventory().contains(28357),true,'screech window normalizes fragment');
    Site.fragmentAction(event);
    assert.equal(fight.shadow,true,'deactivated fragment cannot exit Shadow Realm mid-screech');
    const grave = { player: f.player };
    Site.grave(grave);
    assert.deepEqual(grave.tile, { x: 2922, y: 5826, z: 0 });
    assert.equal(grave.feeMultiplier, .25);
    Site.leave({ player: f.player });
    assert.equal(session.ended, true);
    assert.equal(fight.stopped, true);
    assert.equal(Site.sessionOf(f.player), undefined);
    assert.equal(f.player.getPrivateArea(), null, 'leaving detaches the player from the destroyed private area');
    assert.equal(f.player.getAttribute(Common.INSIDE_ATTRIBUTE), false);
    assert.equal(f.player.getLocation().getX(), 2656);
    assert.equal(f.player.getLocation().getY(), 6393);
});
test('Desert Treasure II disturbs into the ordinary fight without the orb, and its kill hands the death tile to the quest', () => {
    const f = fixture();
    const events = [];
    let eligible = false;
    Common.init({ core,
        emitCustomEvent(name, event) {
            events.push([name, event]);
            if (name === 'quest:is-complete')
                event.complete = false;
            if (name === 'whisperer:quest-eligible')
                event.allow = eligible;
        },
        removeNpc() { },
        spawnNpc({ id, x, y }) { return f.session.spawn(id, x, y); },
    });
    const messages = [];
    f.player.sendMessage = message => messages.push(message);
    const figure = f.session.spawn(Common.data.npcs.figure, 2655, 6369);
    f.player.getInventory().adds(core.ItemIdentifiers.BLACKSTONE_FRAGMENT_2, 1);
    f.player.getInventory().adds(Common.data.items.awakenerOrb, 1);
    assert.equal(disturb({ player: f.player, npc: figure }), false, 'outside the chapter the quest player is not let in');
    eligible = true;
    let prompted = false;
    Common.api.sendMultiChatboxPrompt = () => { prompted = true; };
    assert.equal(disturb({ player: f.player, npc: figure }), true);
    const session = Site.sessionOf(f.player);
    assert.ok(session?.quest, 'the quest kill is a session of the boss plugin');
    assert.equal(prompted, false, 'no awakener orb offer in the quest fight');
    assert.equal(session.awakened, false);
    const fight = session.fight;
    fight.boss.moveTo(new core.Location(2652 - Common.data.site.realmOffset, 6364, 0));
    fight.finish();
    fight.boss.moveTo(new core.Location(2652 - Common.data.site.realmOffset, 6364, 0));
    const { onDeath } = require('../plugins/bosses/whisperer/Fight.Whisperer');
    onDeath({ npc: fight.boss });
    const kill = events.find(([name]) => name === 'whisperer:quest-kill')?.[1];
    assert.deepEqual(kill && { x: kill.x, y: kill.y, z: kill.z }, { x: 2652, y: 6364, z: 0 },
        'the shadow death tile is handed over as its material twin');
    assert.equal(events.some(([name]) => name === 'boss:personal-best'), false, 'no personal best for the quest kill');
    assert.equal(messages.some(message => /Fight duration/.test(message)), false, 'rsprox 1703, 16251: only the kill count');
    session.end();
});
test('the placeholder fragment is not accepted and a real fragment glows only during specials', () => {
    const f = fixture();
    assert.ok(core.CacheDefinitions.getItem(core.ItemIdentifiers.BLACKSTONE_FRAGMENT_3).placeholderTemplate >= 0);
    assert.deepEqual(Site.fragments(), [28356, 28357]);
    assert.equal(core.ItemDefinition.forId(28356).getExamine(), "It's vibrating with energy!");
    assert.equal(core.ItemDefinition.forId(28357).getExamine(), 'A strange shard of dark stone with various modifications.');
    f.player.getInventory().adds(28357, 1);
    startSpecial(f.fight, 'seeds');
    assert.equal(f.player.getInventory().contains(28356), true);
    Specials.clear(f.fight);
    assert.equal(f.player.getInventory().contains(28357), true);
});



test('both melee hits grade the damage-roll prayer snapshot and protected chip remains perfect', t => {
    t.mock.method(Math, 'random', () => 0);
    for (const protectedMelee of [false, true]) {
        const f = fixture();
        const prayer = f.player.getPrayerActive();
        prayer[core.PrayerHandler.PROTECT_FROM_MELEE] = protectedMelee;
        f.fight.melee();
        prayer[core.PrayerHandler.PROTECT_FROM_MELEE] = !protectedMelee;
        f.apply();
        const first = 99 - f.player.getHitpoints();
        assert.ok(first > 0, 'protected melee still deals chip');
        assert.equal(f.fight.perfectKill, protectedMelee);
        f.fight.events.shift().action();
        f.apply();
        assert.equal(99 - f.player.getHitpoints(), first * 2);
        assert.equal(f.fight.perfectKill, protectedMelee);
    }
    const cancelled = fixture();
    cancelled.fight.melee();
    Common.cancelDamage(cancelled.fight);
    cancelled.apply();
    assert.equal(cancelled.player.getHitpoints(), 99);
    assert.equal(cancelled.fight.perfectKill, true);
});

test('crossing the next special threshold replaces the post-special bind', () => {
    for (const [kind, started, threshold, next] of [['screech', 1, 495, 'souls'], ['souls', 2, 270, 'seeds']]) {
      for (const [hp, skipsBind] of [[threshold, true], [threshold - 1, true], [threshold + 1, false]]) {
        const f = fixture();
        f.fight.startedSpecials = started;
        f.fight.completed = started - 1;
        f.fight.rotation = ['screech', 'souls', 'seeds'];
        f.boss.setHitpoints(hp);
        startSpecial(f.fight, kind);
        if (kind === 'souls')
            for (const soul of f.fight.special.souls.filter(soul => soul.group === 0)) Specials.soulDied(f.fight, soul.npc);
        const projectiles = [];
        const sender = f.player.getPacketSender();
        f.player.getPacketSender = () => new Proxy(sender, { get: (target, key) => key === 'sendProjectile' ? (...args) => { if (args[4] === Common.data.projectiles.bind) projectiles.push(args); } : target[key] });
        while (f.fight.special) f.fight.process();
        // The special's hold, then the resume tick's bind or next special.
        for (const hold of [Common.data.shadowExitTicks[kind]]) for (let tick = 1; tick <= hold + 1; tick++) f.fight.process();
        assert.equal(projectiles.length, skipsBind ? 0 : 1, `HP ${hp}`);
        if (skipsBind) {
            assert.equal(f.fight.boundUntil, 0);
            assert.equal(f.fight.special.kind, next);
            assert.equal(f.fight.startedSpecials, started + 1);
        }
      }
    }
});

test('melee protection mitigates roughly one third and mirrors the protected amount', t => {
    t.mock.method(Math, 'random', () => 0.999999);
    const f = fixture();
    f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MELEE] = true;
    f.fight.melee();
    f.apply();
    assert.equal(f.player.getHitpoints(), 71, 'a max 42 melee hit is reduced to 28');
    f.fight.events.shift().action();
    f.apply();
    assert.equal(f.player.getHitpoints(), 43);
    assert.equal(f.fight.perfectKill, true);
});

test('a threshold crossed mid-volley waits for the next attack and keeps launched impacts', t => {
    const f = fixture();
    f.player.moveTo(new core.Location(2656, 6378, 0));
    let impacts = 0;
    t.mock.method(f.fight, 'impact', () => impacts++);
    t.mock.method(core.Projectile, 'arrivalTicks', () => 2);
    f.fight.volley();
    f.fight.process();
    f.boss.setHitpoints(720);
    f.fight.process();
    assert.equal(f.fight.special === null, true);
    for (let tick = 3; tick <= 9; tick++) f.fight.process();
    assert.equal(impacts, 3);
    assert.equal(f.fight.special === null, true);
    f.fight.process();
    assert.ok(f.fight.special);
    assert.equal(f.fight.startedSpecials, 1);
});

test('only pursuit after the third special stops below 100 HP and leaves the remaining bind', t => {
    for (const [completed, hp, cancelled] of [[2, 99, false], [3, 100, false], [3, 99, true]]) {
        const f = fixture();
        f.fight.completed = completed;
        f.fight.boundUntil = 14;
        f.boss.setHitpoints(hp);
        f.player.getTimers().registers(core.TimerKey.FREEZE, 12);
        let steps = 0, resets = 0;
        t.mock.method(f.boss.getMovementQueue(), 'addStep', () => steps++);
        t.mock.method(f.boss.getMovementQueue(), 'reset', () => resets++);
        f.fight.pursueBound();
        assert.equal(f.fight.boundUntil, 14, 'the existing bind window still permits a later freeze counter');
        assert.equal(steps, cancelled ? 0 : 1);
        assert.equal(resets, cancelled ? 1 : 0);
        assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE), true);
    }
});
test('neither of the map\'s own Whisperers spawns in a cathedral, and unrelated spawns are untouched', () => {
    for (const [npcId, x, expected] of [[12204, 2655, false], [12206, 2399, false], [12206, 3000, null], [12204, 3000, null], [12234, 2399, null]]) {
        const event = { npcId, location: new core.Location(x, 6369, 0), allow: null };
        Site.suppressSpawn(event);
        assert.equal(event.allow, expected);
    }
});
test('ice and standard binding spells are guaranteed during pursuit and boss freeze releases the player', () => {
    const f = fixture();
    f.fight.boundUntil = 14;
    f.player.getCombat().setCastSpell(core.CombatSpells.ICE_BARRAGE);
    const event = { attacker: f.player, target: f.boss, combatType: core.CombatType.MAGIC, forceAccurate: false };
    bindingCounter(event);
    assert.equal(event.forceAccurate, true);
    f.player.getTimers().registers(core.TimerKey.FREEZE, 12);
    f.fight.holdUntil = 12;
    f.fight.boundAt = -3;
    counterCast(f);
    f.fight.nextAttack = Infinity;
    passTicks(f, 5);
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE), false);
    assert.equal(f.fight.boundUntil, 0);
});

test('existing marked Undead Grasp bind releases the player during Whisperer pursuit', t => {
    t.mock.method(Math, 'random', () => .99);
    for (const [marked, lowHealth] of [[false, false], [true, false], [true, true]]) {
        const f = fixture();
        f.fight.boundUntil = 14;
        if (lowHealth) { f.fight.completed = 3; f.boss.setHitpoints(99); }
        f.player.getTimers().registers(core.TimerKey.FREEZE, 12);
        f.fight.holdUntil = 12;
        f.fight.boundAt = -3;
        f.fight.nextAttack = Infinity;
        if (marked) core.ArceuusSpells.placeMark(f.player);
        assert.equal(core.ArceuusSpells.hasMark(f.player), marked);
        const spell = core.CombatSpells.UNDEAD_GRASP;
        const context = { spell, tick: 0, data: new Map() };
        let effectApplied = true;
        const hit = { isAccurate: () => true, getAttacker: () => f.player, getTarget: () => f.boss, getTotalDamage: () => 0, getSpellContext: () => context, spellEffectApplied: () => effectApplied, setSpellEffectApplied: value => { effectApplied = value; } };
        spell.onHitCalc(hit);
        spell.finishCast(f.player, f.boss, true, 0, context);
        assert.equal(f.boss.getTimers().has(core.TimerKey.FREEZE), false, 'it takes hold later');
        passTicks(f, 5);
        assert.equal(f.boss.getTimers().has(core.TimerKey.FREEZE), marked);
        assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE), !marked);
        assert.equal(f.fight.boundUntil, marked ? 0 : 14);
    }
});

test('low-health pursuit cancellation preserves the launched bind and a later freeze counter', t => {
    const f = fixture();
    f.fight.completed = f.fight.startedSpecials = 3;
    f.boss.setHitpoints(99);
    f.fight.nextAttack = Infinity;
    f.player.moveTo(new core.Location(2656, 6378, 0));
    t.mock.method(f.boss.getMovementQueue(), 'addStep', () => assert.fail('pursuit must stop'));
    f.fight.bind();
    for(let i=0;i<5;i++)f.fight.process();
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE), false);
    f.fight.process();
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE), true);
    counterCast(f);
    passTicks(f, 5);
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE), false);
});
test('running across a seed consumes the intermediate tile as well as the destination', () => {
    const f=fixture();startSpecial(f.fight,'seeds');
    const seed=f.fight.special.seeds.find(s=>s.light);
    f.player.moveTo(new core.Location(seed.x+1,seed.y,0));
    f.player.setRunningDirection(core.Direction.EAST);
    Specials.process(f.fight);
    assert.equal(seed.active,false);
});
test('the boss approaches targets outside ten tiles before launching another volley', t => {
    const f=fixture();f.player.moveTo(new core.Location(2656,6384,0));f.fight.nextAttack=0;
    t.mock.method(f.fight,'volley',()=>{f.fight.attacks++;});
    f.fight.process();assert.equal(f.fight.attacks,0);
});
test('tentacles cannot originate on blocked arena tiles or inside the boss', () => {
    const f=fixture();
    const tile=new core.Location(2652,6376,0);
    f.session.area.setClip(tile,core.RegionManager.BLOCKED_TILE);
    assert.equal(f.fight.validTentacleTile(tile.getX(),tile.getY()),false);
    assert.equal(f.fight.validTentacleTile(2656,6370),false);
});
test('existing Combat Achievements counts a normal kill once and restores the canonical boss key', () => {
    const Data=require('../plugins/achievements/combatachievements/Data.CombatAchievements');
    const Kills=require('../plugins/achievements/combatachievements/Kills.CombatAchievements');
    Data({core});
    assert.equal(Data.monsterNamed('Whisperer, The').byEvent,true);
    const f=fixture(), listeners=new Map(), deaths=[];
    const api=new Proxy({core,
        onNpcDeath(handler){deaths.push(handler);},
        onCustomEvent(name,handler){if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(handler);},
        emitCustomEvent(name,event){for(const handler of listeners.get(name)||[])handler(event);},
    },{get:(object,key)=>object[key]??(()=>{})});
    Common.init(api);Kills(api);Site.attach(api);require('../plugins/bosses/whisperer/Fight.Whisperer').attach(api);
    f.fight.finish();
    for(const handler of deaths)handler({killer:f.player,npc:f.boss,npcId:12204});
    assert.equal(Kills.counts(f.player)['Whisperer, The'],1);
    assert.equal(f.player.getAttribute(Common.KILLS_ATTRIBUTE),1);
    const restore={player:f.player,counts:{}};api.emitCustomEvent('combat-achievements:kill-count',restore);
    assert.equal(restore.counts['Whisperer, The'],1);
    f.player.setAttribute(Common.BEST_ATTRIBUTE,123);
    const pb={player:f.player,monster:'Whisperer, The'};api.emitCustomEvent('combat-achievements:personal-best',pb);
    assert.equal(pb.best,123);
});
test('ordinary postquest rope and activated teleporter reach the cathedral without a debug teleport', () => {
    const f=fixture(),vars=new Map(),menus=[];let completed=false;
    const sender=new Proxy({}, {get:(_,key)=>key==='getVarbit'?(id=>vars.get(id)||0):key==='sendVarbit'?((id,value)=>{vars.set(id,value);return sender;}):(()=>sender)});
    f.player.getPacketSender=()=>sender;
    Common.init({core,emitCustomEvent(name,event){if(name==='quest:is-complete')event.complete=completed;},
        sendMultiChatboxPrompt(_player,_title,...choices){menus.push(choices);}});
    const entrance={player:f.player,objectId:49477,option:'climb-rope',location:{x:2922,y:5827,z:0},handled:false};
    assert.equal(Site.travel(entrance),false,'the quest retains its incomplete route');
    completed=true;Site.travel(entrance);
    assert.equal(entrance.handled,true);assert.equal(f.player.getLocation().getX(),2587);
    assert.equal(f.player.getLocation().getY(),6435,'the cache rope tile is blocked; arrive beside it');
    f.player.moveTo(new core.Location(2593,6423,0));
    const portal={player:f.player,objectId:49479,option:'activate',location:{x:2593,y:6424,z:0},handled:false};
    Site.travel(portal);assert.equal(vars.get(15088),1);
    vars.set(15090,1);Site.travel({...portal,option:'use'});
    const menu=menus.at(-1), index=menu.findIndex(choice=>choice==='Cathedral');
    assert.ok(index>=0);menu[index+1]();
    // The teleporter tile is solid; the tile south of it has only a wall edge, so it is the landing.
    assert.equal(f.player.getLocation().getX(),2652);assert.equal(f.player.getLocation().getY(),6404,'the teleporter tile is blocked; arrive beside it');
    const exit={player:f.player,objectId:48198,option:'climb-up',location:{x:2587,y:6436,z:0},handled:false};
    Site.travel(exit);assert.equal(exit.handled,true);
    assert.equal(f.player.getLocation().getX(),2922);assert.equal(f.player.getLocation().getY(),5826);
});
test('lethal damage freezes PB before the death animation and repeated death delivery cannot count twice', t => {
    let cycle=100;t.mock.method(core.World,'getProcessCycle',()=>cycle);
    const f=fixture(),hooks=[];
    const api=new Proxy({core,emitCustomEvent(){},onNpcDeath(handler){hooks.push(handler);}}, {get:(o,key)=>o[key]??(()=>{})});
    Common.init(api);require('../plugins/bosses/whisperer/Fight.Whisperer').attach(api);
    cycle=150;f.fight.finish();cycle=155;
    for(const handler of hooks){handler({npc:f.boss,killer:f.player});handler({npc:f.boss,killer:f.player});}
    assert.equal(f.player.getAttribute(Common.BEST_ATTRIBUTE),50);
    assert.equal(f.player.getAttribute(Common.KILLS_ATTRIBUTE),1);
});
test('postquest teleporter activations restore after quest login varbits are synchronized', t => {
    const Travel=require('../plugins/bosses/whisperer/Travel.Whisperer'),f=fixture(),vars=new Map(),tasks=[];
    f.player.setAttribute(Travel.TELEPORTERS_ATTRIBUTE,[0]);
    f.player.getPacketSender=()=>({sendVarbit:(id,value)=>vars.set(id,value)});
    Common.init({core,emitCustomEvent(name,event){if(name==='quest:is-complete')event.complete=true;}});
    t.mock.method(core.TaskManager,'submit',task=>tasks.push(task));
    Travel.restore({player:f.player});
    vars.set(15088,0); // Existing DT2 login hook runs later with its own saved discovery state.
    for(const task of tasks)task.execute();
    assert.equal(vars.get(15088),1);
});

function achievementFixture(t, { spellbook = core.MagicSpellbook.ARCEUUS, onTask = false } = {}) {
    let cycle = 100;
    t.mock.method(core.World, 'getProcessCycle', () => cycle);
    const awards = [], deaths = [], attacks = [];
    const api = new Proxy({ core,
        emitCustomEvent(name, event) {
            if (name === 'combat-achievements:complete') awards.push(event.task);
            if (name === 'slayer:on-task') event.onTask = onTask;
        },
        onNpcDeath(handler) { deaths.push(handler); },
        onCombatHitRoll(handler) { attacks.push(handler); },
    }, { get: (object, key) => object[key] ?? (() => {}) });
    Common.init(api);
    const f = fixture(spellbook);
    require('../plugins/bosses/whisperer/Fight.Whisperer').attach(api);
    const death = () => { for (const handler of deaths) handler({ npc: f.boss, killer: f.player }); };
    return Object.assign(f, { awards, death,
        kill(ticks = 400, beforeDeath = () => {}) { cycle = f.fight.startCycle + ticks; f.boss.setHitpoints(0); f.fight.finish(); beforeDeath(); death(); },
        setOnTask(value) { onTask = value; },
        attack() { for (const handler of attacks) handler({ attacker: f.player, target: f.boss, forceAccurate: false }); },
        nextFight() {
            f.boss = f.session.spawn(Common.data.npcs.boss, 2655, 6369);
            f.boss.setMaxHitpoints(900); f.boss.setHitpoints(900);
            f.fight = f.session.fight = new Fight(f.session, f.boss);
            f.boss.__whispererFight = f.fight;
        },
    });
}

test('normal speed achievements use current cache limits, strict lethal times and no Slayer task', t => {
    const Data = require('../plugins/achievements/combatachievements/Data.CombatAchievements'); Data({ core });
    for (const [rank, text, before, boundary] of [['Trialist', '3:00', 299, 300], ['Chaser', '2:25', 241, 242], ['Runner', '2:05', 208, 209]]) {
        const name = `Whisperer Speed-${rank}`;
        assert.ok(Data.taskNamed(name).description.includes(text));
        for (const [ticks, onTask, expected] of [[before, false, true], [boundary, false, false], [before, true, false]]) {
            const f = achievementFixture(t, { onTask }); f.kill(ticks);
            assert.equal(f.awards.includes(name), expected, `${name}, ticks=${ticks}, onTask=${onTask}`);
        }
    }
});

test('Tentacular tracks Arceuus throughout the fight including a changed-away-and-back spellbook', t => {
    const valid = achievementFixture(t); valid.kill(); assert.ok(valid.awards.includes('Tentacular'));
    const switched = achievementFixture(t);
    switched.fight.nextAttack = Infinity;
    switched.player.setSpellbook(core.MagicSpellbook.NORMAL); switched.fight.process();
    switched.player.setSpellbook(core.MagicSpellbook.ARCEUUS); switched.kill();
    assert.equal(switched.awards.includes('Tentacular'), false);
    const late = achievementFixture(t, { spellbook: core.MagicSpellbook.NORMAL });
    late.player.setSpellbook(core.MagicSpellbook.ARCEUUS); late.kill();
    assert.equal(late.awards.includes('Tentacular'), false);
    const cast = achievementFixture(t);
    cast.player.setSpellbook(core.MagicSpellbook.NORMAL); cast.attack();
    cast.player.setSpellbook(core.MagicSpellbook.ARCEUUS); cast.kill();
    assert.equal(cast.awards.includes('Tentacular'), false, 'an off-book cast between process ticks is tracked');
});

test('speed eligibility is frozen before a lethal Slayer kill can clear the task', t => {
    const f = achievementFixture(t, { onTask: true });
    f.kill(100, () => f.setOnTask(false));
    assert.equal(f.awards.some(name => name.startsWith('Whisperer Speed-')), false);
});

test('Dark Memories counts fewer than ten pre-enrage Shadow Realm ticks and ignores enrage', t => {
    for (const [ticks, expected] of [[9, true], [10, false]]) {
        const f = achievementFixture(t);
        f.fight.nextAttack = Infinity; f.fight.startedSpecials = 3;
        f.fight.setShadow(true);
        for (let tick = 0; tick < ticks; tick++) f.fight.process();
        beforeDeath({ npc: f.boss, preventDeath: false });
        f.fight.nextAttack = Infinity;
        for (let tick = 0; tick < 20; tick++) f.fight.process();
        f.kill(); assert.equal(f.awards.includes('Dark Memories'), expected);
    }
});

test('five perfect kills can include an imperfect kill, count once and never carry into another session', t => {
    const f = achievementFixture(t);
    for (const [index, perfect] of [true, true, false, true, true, true].entries()) {
        if (index) f.nextFight();
        f.fight.perfectKill = perfect; f.kill();
        assert.equal(f.awards.includes('Perfect Whisperer'), index === 5);
    }
    const before = f.awards.length; f.death(); assert.equal(f.awards.length, before);
    const fresh = achievementFixture(t); fresh.kill();
    assert.equal(fresh.awards.includes('Perfect Whisperer'), false);
});

test('enrage tentacles choose all eight cardinal and diagonal origins', t => {
    const f=fixture();f.fight.enraged=true;f.player.moveTo(new core.Location(2656,6376,0));
    t.mock.method(f.fight,'validTentacleTile',()=>true);
    const expected=[[-4,-4],[0,-4],[4,-4],[4,0],[4,4],[0,4],[-4,4],[-4,0]];
    for(let index=0;index<8;index++){
        const random=t.mock.method(Common,'random',()=>index);
        f.fight.spawnTentacles(); const tentacle=f.fight.tentacles.at(-1);
        assert.deepEqual([tentacle.x-2656,tentacle.y-6376],expected[index]);random.mock.restore();
    }
});

test('special preparation and screech fragment window follow normal packet phases',()=>{
    for(const [kind,delay] of [['seeds',6],['screech',5],['souls',3]]){
        const f=fixture();Specials.start(f.fight,kind);
        assert.equal(f.fight.special.active,false);assert.equal(f.fight.special.switchAllowed,false);
        for(let tick=1;tick<delay;tick++){Specials.process(f.fight);assert.equal(f.fight.special.active,false);}
        Specials.process(f.fight);assert.equal(f.fight.special.active,true);assert.equal(f.fight.special.switchAllowed,true);
        if(kind==='screech'){
            for(let tick=6;tick<=14;tick++)Specials.process(f.fight);
            assert.equal(f.fight.special.switchAllowed,false);assert.equal(f.fight.special.blasts,3);
            for(let tick=15;tick<=17;tick++)Specials.process(f.fight);
            assert.equal(f.fight.special.blasts,2);
            for(let tick=18;tick<=23;tick++)Specials.process(f.fight);
            assert.equal(f.fight.special.blasts,1);
            for(let tick=24;tick<29;tick++)Specials.process(f.fight);
            assert.equal(f.fight.special.blasts,1);
            Specials.process(f.fight);assert.ok(f.fight.special);
            for(let tick=30;tick<=31;tick++){Specials.process(f.fight);assert.ok(f.fight.special);}
            Specials.process(f.fight);assert.equal(f.fight.special,null);
        }
        if(kind==='seeds'||kind==='souls'){
            const remaining=kind==='seeds'?40:18;
            assert.equal(f.fight.special.left,remaining);
            for(let tick=1;tick<remaining;tick++)Specials.process(f.fight);
            assert.ok(f.fight.special,'special remains active until its deadline');
            Specials.process(f.fight);assert.equal(f.fight.special,null);
        }
    }
});


test('normal lethal damage delays enrage appearance, realm transfer and first shot while retaining launched impacts', t => {
    const f = fixture(), animations = [], impacts = [];
    f.player.moveTo(new core.Location(2656,6378,0));
    t.mock.method(Math,'random',()=>0);
    t.mock.method(f.boss,'performAnimation',a=>animations.push([f.fight.tick,a.getId()]));
    t.mock.method(f.fight,'impact',style=>impacts.push([f.fight.tick,style]));
    f.fight.volley();
    f.fight.process();
    beforeDeath({npc:f.boss,preventDeath:false});
    assert.equal(f.fight.shadow,false);
    for(let i=0;i<4;i++)f.fight.process();
    assert.deepEqual(animations,[[1,10237]]);
    assert.deepEqual(impacts,[[4,'ranged']]);
    assert.equal(f.fight.shadow,false);
    f.fight.process();
    assert.equal(f.fight.shadow,false,'the appearance and fade are at heal +4');
    assert.deepEqual(animations,[[1,10237],[6,10248]]);
    f.fight.process();
    assert.equal(f.fight.shadow,true,'the realm changes at heal +5');
    f.fight.process();f.fight.process();
    assert.deepEqual(animations,[[1,10237],[6,10248],[9,10237]],'the first shot is at heal +7');
});

test('enrage entered in the Shadow Realm retains the realm without an appearance animation', t => {
    const f=fixture(), animations=[];
    f.player.moveTo(new core.Location(2656,6378,0));f.fight.setShadow(true);
    t.mock.method(f.boss,'performAnimation',a=>animations.push([f.fight.tick,a.getId()]));
    beforeDeath({npc:f.boss,preventDeath:false});
    for(let i=0;i<8;i++)f.fight.process();
    assert.equal(f.fight.shadow,true);
    assert.deepEqual(animations,[[8,10237]]);
});


test('wake holds the Odd Figure, unattackable, until four ticks after the wake tick and launches the first shot at wake plus eight', t => {
    const f=fixture(), animations=[], forms=[];
    f.player.moveTo(new core.Location(2656,6378,0));
    t.mock.method(f.boss,'performAnimation',a=>animations.push([f.fight.tick,a.getId()]));
    t.mock.method(f.boss,'setNpcTransformationId',id=>forms.push([f.fight.tick,id]));
    const ops=[];
    t.mock.method(f.boss,'setEnabledOps',mask=>ops.push([f.fight.tick,mask]));
    f.fight.wake();
    assert.equal(f.fight.waking,true);
    for(let i=0;i<4;i++)f.fight.process();
    assert.equal(f.fight.waking,true);
    assert.deepEqual(forms,[[0,12203]]);
    f.fight.process();
    assert.equal(f.fight.waking,false);
    assert.deepEqual(forms,[[0,12203],[5,12204]]);
    assert.deepEqual(ops,[[0,0],[5,2]]);
    for(let i=0;i<4;i++)f.fight.process();
    assert.deepEqual(animations.map(([tick,id])=>[tick,id]),[[0,10227],[5,65535],[9,10237]]);
});


test('binding retains captured packet constants and prepares its route before the fifth-tick NPC movement pass', t => {
    const f=fixture(), packets=[], steps=[];
    const sender=new Proxy({}, {get:(_,key)=>key==='sendProjectile'?((...args)=>packets.push(args)):(()=>sender)});
    f.player.getPacketSender=()=>sender;
    f.player.moveTo(new core.Location(2659,6378,0));
    t.mock.method(f.boss.getMovementQueue(),'addStep',()=>steps.push(f.fight.tick));
    f.fight.bind();
    assert.equal(packets.length,1);
    const packet=packets[0];
    assert.deepEqual([packet[3],packet[4],packet[5]*4,packet[6]*4,packet[8],packet[9],packet[10]], [170,2467,580,0,80,16,150]);
    assert.deepEqual([packet[0].getX(),packet[0].getY(),packet[1].getX(),packet[1].getY()],[2656,6370,2659,6378]);
    f.player.moveTo(new core.Location(2660,6379,0));
    assert.equal(packet[1].getX(),2659,'flight endpoint is the cast-time snapshot');
    for(let i=0;i<3;i++)f.fight.process();
    assert.deepEqual(steps,[]);
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),false);
    f.fight.process();
    assert.deepEqual(steps,[4]);
    f.fight.process();
    assert.deepEqual(steps,[4,5]);
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),false);
    f.fight.process();
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),true);
    assert.equal(f.fight.boundUntil,14,'existing provisional phase duration is retained');
});

test('an uncountered bind releases after seven ticks', () => {
    const f = fixture();
    f.fight.bind();
    for (let tick = 0; tick < 6; tick++) f.fight.process();
    const timers = f.player.getTimers();
    for (let tick = 0; tick < 6; tick++) timers.process();
    assert.equal(timers.has(core.TimerKey.FREEZE), true);
    timers.process();
    assert.equal(timers.has(core.TimerKey.FREEZE), false);
});

test('binding visibly casts in the melee form and returns to the normal form after a counter or expiry', t => {
    for (const countered of [false, true]) {
        const f = fixture(), animations = [];
        t.mock.method(f.boss, 'performAnimation', animation => animations.push(animation.getId()));
        f.fight.bind();
        assert.equal(f.boss.getNpcTransformationId(), 12205);
        assert.deepEqual(animations, [10254]);
        if (countered) {
            f.fight.nextAttack = 100;
            passTicks(f, 3);
            counterCast(f);
            passTicks(f, 5);
        } else {
            f.fight.nextAttack = 100;
            while (f.fight.tick < 14) f.fight.process();
        }
        assert.equal(f.boss.getNpcTransformationId(), 12204);
    }
});

test('special and enrage transitions leave the binding melee form', () => {
    for (const transition of ['seeds', 'screech', 'souls', 'enrage']) {
        const f = fixture();
        f.fight.bind();
        if (transition === 'enrage') beforeDeath({ npc: f.boss, preventDeath: false });
        else Specials.start(f.fight, transition);
        assert.equal(f.boss.getNpcTransformationId(), 12204, transition);
    }
});

test('binding impact shows its target graphic once at the scheduled impact, countered or not', t => {
    for (const countered of [false, true]) {
        const f = fixture(), graphics = [];
        t.mock.method(f.player, 'performGraphic', graphic => graphics.push([f.fight.tick, graphic.getId()]));
        f.fight.bind();
        for (let tick = 0; tick < 5; tick++) f.fight.process();
        assert.deepEqual(graphics, []);
        if (countered) {
            counterCast(f);
        }
        f.fight.process();
        f.fight.process();
        assert.deepEqual(graphics, [[6, 2466]]);
    }
});

test('a binding melee attack retains its form through both hits and restores before its following volley', () => {
    const f = fixture();
    f.player.moveTo(new core.Location(2655, 6372, 0));
    // Complete the setup teleport before the real combat resolver accepts hits.
    f.player.setNeedsPlacement(false);
    f.fight.bind();
    for (let tick = 0; tick < 5; tick++) f.fight.process();
    f.apply();
    const first = 99 - f.player.getHitpoints();
    assert.ok(first > 0);
    assert.equal(f.boss.getNpcTransformationId(), 12205);
    f.fight.process();
    f.apply();
    assert.equal(99 - f.player.getHitpoints(), first * 2);
    assert.equal(f.boss.getNpcTransformationId(), 12205);
    f.player.moveTo(new core.Location(2655, 6378, 0));
    const nextVolley = f.fight.nextAttack;
    while (f.fight.tick < nextVolley) f.fight.process();
    assert.equal(f.boss.getNpcTransformationId(), 12204);
});

test('ordinary Disturb preserves each adjacent approach tile when entering the private cathedral', () => {
    for (const [x, y] of [[2656,6371], [2656,6367], [2654,6369], [2658,6369]]) {
        const f = fixture();
        f.session.area.remove(f.player);
        f.player.moveTo(new core.Location(x, y, 0));
        f.player.getInventory().adds(core.ItemIdentifiers.BLACKSTONE_FRAGMENT_2, 1);
        Common.init({core,
            emitCustomEvent(name, event) { if (name === 'quest:is-complete') event.complete = true; },
            removeNpc() {},
            spawnNpc({id,x,y,z,owner}) {
                const npc = core.NPC.create(id, new core.Location(x,y,z));
                npc.setOwner(owner);
                return npc;
            },
        });
        const beforeClip = core.RegionManager.getClipping(x,y,0,null);
        const figure = core.NPC.create(Common.data.npcs.figure, new core.Location(2655,6368,0));
        disturb({player:f.player,npc:figure});
        const session = Site.sessionOf(f.player);
        assert.ok(session);
        assert.equal(f.player.getPrivateArea(),session.area);
        assert.deepEqual([f.player.getLocation().getX(),f.player.getLocation().getY()],[x,y]);
        assert.equal(core.RegionManager.getClipping(x,y,0,session.area),beforeClip);
        assert.equal(beforeClip & 0x200100,0,'the real cache approach tile is walkable');
        assert.equal(session.area.canAttack(f.player,session.fight.boss),false);
        Site.leave({player:f.player});
    }
    Common.init({core,emitCustomEvent(){},removeNpc(){}});
});

test('shadow columns use clean native forty-pixel health bars and remove them outside the realm', () => {
    const f = fixture();
    f.fight.setShadow(true);
    startSpecial(f.fight,'screech');
    const fills = {20:14,40:27,60:40};
    for (const column of f.fight.special.columns) {
        assert.deepEqual(column.npc.getTickHits(),[],'revealing health does not create a blue zero hitsplat');
        assert.deepEqual(column.npc.getHeadbars(),[{id:2,fill:fills[column.hp],endFill:fills[column.hp],duration:0,delay:0}]);
        column.npc.resetUpdating();
    }
    Specials.process(f.fight);
    assert.ok(f.fight.special.columns.every(column=>column.npc.getHeadbars().length===1),'shadow bars refresh without hits each tick');
    const strongest = f.fight.special.columns.find(column=>column.hp===60);
    while (f.fight.special.age<19) Specials.process(f.fight);
    assert.equal(strongest.hp,40);
    assert.deepEqual(strongest.npc.getHeadbars(),[{id:2,fill:27,endFill:27,duration:0,delay:0}]);
    for(const column of f.fight.special.columns)column.npc.resetUpdating();
    f.fight.setShadow(false);
    for (const column of f.fight.special.columns.filter(column=>column.active)) {
        assert.deepEqual(column.npc.getTickHits(),[]);
        assert.deepEqual(column.npc.getHeadbars(),[{id:2,remove:true}]);
    }
});

test('normal north and south wake approaches use the native three-tile two-tick flyback', t => {
    const tasks = [];
    t.mock.method(core.TaskManager,'submit',task=>{task.setRunning(true);tasks.push(task);});
    for (const [y,dy,direction] of [[6371,3,2],[6367,-3,0]]) {
        const f = fixture();
        f.boss.moveTo(new core.Location(2655,6368,0));
        f.player.moveTo(new core.Location(2656,y,0));
        f.fight.wake();
        const movement = f.player.getForceMovement();
        assert.ok(movement,'wake immediately starts the native flyback');
        assert.deepEqual([movement.getStart().getX(),movement.getStart().getY(),movement.getEnd().getX(),movement.getEnd().getY()],[2656,y,0,dy]);
        assert.deepEqual([movement.getSpeed(),movement.getReverseSpeed(),movement.getDirection(),movement.getAnimation()],[0,60,direction,9799]);
        const task = tasks.at(-1);
        task.tick();
        assert.equal(f.player.getLocation().getY(),y);
        task.tick();
        assert.equal(f.player.getLocation().getY(),y+dy);
        assert.equal(f.player.getForceMovement(),null);
        f.fight.stop();
    }
});

test('leaving during wake cancels its flyback task instead of returning the player to the cathedral', t => {
    let task;
    t.mock.method(core.TaskManager,'submit',value=>{task=value;task.setRunning(true);});
    const f = fixture();
    f.boss.moveTo(new core.Location(2655,6368,0));
    f.player.moveTo(new core.Location(2656,6371,0));
    f.fight.wake();
    assert.ok(f.player.getForceMovement());
    f.player.moveTo(new core.Location(2656,6386,0));
    f.fight.stop();
    assert.equal(f.player.getForceMovement(),null);
    task.tick();task.tick();
    assert.equal(f.player.getLocation().getY(),6386);
});

function recordBoard() {
    const f=fixture(), hooks={before:[],death:[],npcDeath:[],objects:new Map(),attributes:[]}, interfaces=[], strings=new Map();
    let complete=true,canonical=0;
    const sender=new Proxy({}, {get:(_,name)=>name==='sendInterface'?id=>interfaces.push(id):name==='sendString'?(text,uid)=>strings.set(uid&65535,text):()=>sender});
    f.player.getPacketSender=()=>sender;
    const api=new Proxy({core,
        persistAttribute:(...args)=>hooks.attributes.push(args),
        onBeforeObjectInteraction:fn=>hooks.before.push(fn),
        onPlayerDeath:fn=>hooks.death.push(fn),
        onNpcDeath:fn=>hooks.npcDeath.push(fn),
        onObjectInteraction:(name,actions)=>hooks.objects.set(name,actions),
        emitCustomEvent(name,event){if(name==='quest:is-complete')event.complete=complete;if(name==='combat-achievements:count')event.total=canonical;},
        spawnNpc({id,x,y,z,owner}){const npc=core.NPC.create(id,new core.Location(x,y,z));npc.setOwner(owner);return npc;},
    },{get:(object,key)=>object[key]??(()=>{})});
    Common.init(api);Site.attach(api);
    return {...f,hooks,interfaces,strings,api,setComplete:value=>complete=value,setCanonical:value=>canonical=value};
}

test('owned Whisperer boss, columns and souls retain scripted HP through the real idle NPC regeneration clock',t=>{
    const h=recordBoard(),session=new Site.Session(h.player);
    t.after(()=>session.end());
    let cycle=1;t.mock.method(core.World,'getProcessCycle',()=>cycle);
    session.start();
    const boss=session.fight.boss;boss.isRegistered=()=>true;boss.setHitpoints(300);
    startSpecial(session.fight,'screech');
    const columns=session.fight.special.columns;
    for(const column of columns){column.npc.isRegistered=()=>true;column.npc.setHitpoints(column.hp);column.npc.getCombat().getLastAttack().reset();}
    boss.getCombat().getLastAttack().reset();
    cycle=100;
    for(let tick=0;tick<5;tick++){
        cycle++;boss.process();for(const column of columns)column.npc.process();
    }
    assert.equal(boss.getHitpoints(),300,'idle NPC healing must not refill the boss between scripted phases');
    for(const column of columns)assert.equal(column.npc.getHitpoints(),column.hp,'the native headbar HP must not regenerate');
    const soul=session.spawn(Common.data.npcs.soul,2656,6364);soul.isRegistered=()=>true;
    soul.setMaxHitpoints(10);soul.setHitpoints(1);soul.getCombat().getLastAttack().reset(1);
    soul.process();assert.equal(soul.getHitpoints(),1,'owned soul HP is scripted too');
});

test('normal and shadow Whisperer scoreboard parents Read the native statistics interface and existing personal records', () => {
    const h=recordBoard(), read=h.hooks.objects.get('Scoreboard')?.Read;
    assert.equal(typeof read,'function');
    h.player.setAttribute(Common.KILLS_ATTRIBUTE,12);h.player.setAttribute(Common.BEST_ATTRIBUTE,123);h.setCanonical(25);
    for(const id of [46092,49474]){
        const event={player:h.player,objectId:id,clickType:1,handled:false};
        for(const hook of h.hooks.before)hook(event);
        assert.equal(event.handled,true);
    }
    assert.deepEqual(h.interfaces,[830,830]);
    assert.equal(h.strings.get(9),'25');
    assert.equal(h.strings.get(11),'0 (recorded)');
    assert.equal(h.strings.get(13),'1:13.80');
    for(const id of [47580,47581,47582,47583])assert.equal(read({player:h.player,objectId:id}),true);
    assert.equal(read({player:h.player,objectId:47588}),false,'other bosses are not handled');
    assert.equal(read({player:h.player,objectId:48174}),false,'the broken normal transform has no Read action');
    const nonRead={player:h.player,objectId:46092,clickType:2,handled:false};
    for(const hook of h.hooks.before)hook(nonRead);
    assert.equal(nonRead.handled,false);
    h.setComplete(false);
    assert.equal(read({player:h.player,objectId:47582}),false);
});

test('Whisperer records only active fight deaths once and completed kills once', () => {
    const h=recordBoard();
    require('../plugins/bosses/whisperer/Fight.Whisperer').attach(h.api);
    const read=()=>h.hooks.objects.get('Scoreboard').Read({player:h.player,objectId:47582});
    read();
    const beforeKills=Number(h.strings.get(15).replace(/[^0-9]/g,''));
    assert.equal(h.hooks.death.length,1);
    const death=()=>h.hooks.death[0]({player:h.player});
    death();
    assert.equal(Number(h.player.getAttribute(Common.DEATHS_ATTRIBUTE))||0,0,'staging is excluded');
    h.player.moveTo(new core.Location(2656,6371,0));
    h.player.getInventory().adds(core.ItemIdentifiers.BLACKSTONE_FRAGMENT_2,1);
    disturb({player:h.player,npc:core.NPC.create(12203,new core.Location(2655,6368,0))});
    const session=Site.sessionOf(h.player), fight=session.fight;
    death();death();
    assert.equal(h.player.getAttribute(Common.DEATHS_ATTRIBUTE),1);
    assert.equal(session.ended,false,'recording does not interfere with the existing death/gravestone cleanup');
    Site.leave({player:h.player});death();
    assert.equal(h.player.getAttribute(Common.DEATHS_ATTRIBUTE),1,'departure is excluded');
    h.fight.elapsedTicks=100;
    for(const hook of h.hooks.npcDeath)hook({npc:h.boss});
    assert.equal(Number(h.player.getAttribute(Common.KILLS_ATTRIBUTE))||0,0,'non-final death is excluded');
    h.fight.finish();
    for(let repeat=0;repeat<2;repeat++)for(const hook of h.hooks.npcDeath)hook({npc:h.boss});
    assert.equal(h.player.getAttribute(Common.KILLS_ATTRIBUTE),1);
    read();assert.equal(Number(h.strings.get(15).replace(/[^0-9]/g,'')),beforeKills+1,'the world kill also counts once');
    const completed=recordBoard();
    completed.player.moveTo(new core.Location(2656,6371,0));
    completed.player.getInventory().adds(core.ItemIdentifiers.BLACKSTONE_FRAGMENT_2,1);
    disturb({player:completed.player,npc:core.NPC.create(12203,new core.Location(2655,6368,0))});
    Site.sessionOf(completed.player).fight.finish();
    completed.hooks.death[0]({player:completed.player});
    assert.equal(Number(completed.player.getAttribute(Common.DEATHS_ATTRIBUTE))||0,0,'completed fights are excluded');
    Site.leave({player:completed.player});
});

test('Whisperer recorded world totals and best survive a memory-only save reload without historical backfill', t => {
    const filename=require.resolve('../plugins/bosses/whisperer/Records.Whisperer');
    const previous=require.cache[filename];
    let saved=JSON.stringify({kills:7,deaths:3,bestTicks:80}), writes=0;
    const read=fs.readFileSync,write=fs.writeFileSync;
    t.mock.method(fs,'readFileSync',(file,...args)=>typeof file==='string'&&path.resolve(file)===scoreboardFile?saved:read(file,...args));
    t.mock.method(fs,'writeFileSync',(file,value,...args)=>{if(typeof file==='string'&&path.resolve(file)===scoreboardFile){saved=String(value);writes++;return;}return write(file,value,...args);});
    try {
        delete require.cache[filename];
        let records=require(filename);
        const h=recordBoard();h.player.setAttribute(Common.KILLS_ATTRIBUTE,999);
        records.won({elapsedTicks:100});records.won({elapsedTicks:40});records.died(h.player);
        assert.equal(writes,3);
        assert.deepEqual(JSON.parse(saved),{kills:9,deaths:4,bestTicks:40});
        delete require.cache[filename];records=require(filename);
        records.read({player:h.player,objectId:47582});
        assert.equal(h.strings.get(9),'999','existing personal KC remains canonical');
        assert.equal(h.strings.get(15),'9 (recorded)');assert.equal(h.strings.get(17),'4 (recorded)');assert.equal(h.strings.get(19),'0:24.00');
        assert.equal(h.player.getAttribute(Common.DEATHS_ATTRIBUTE),1);
    } finally {delete require.cache[filename];if(previous)require.cache[filename]=previous;}
});

test('Whisperer statistics write failures retain memory totals without interrupting final rewards', t => {
    const h=recordBoard(),messages=[],logs=[];
    const read=()=>h.hooks.objects.get('Scoreboard').Read({player:h.player,objectId:47582});
    read();const beforeKills=Number(h.strings.get(15).replace(/[^0-9]/g,'')),beforeDeaths=Number(h.strings.get(17).replace(/[^0-9]/g,''));
    h.player.sendMessage=message=>messages.push(message);
    h.api.log=(...args)=>logs.push(args);
    require('../plugins/bosses/whisperer/Fight.Whisperer').attach(h.api);
    const write=fs.writeFileSync;
    t.mock.method(fs,'writeFileSync',(file,...args)=>{if(typeof file==='string'&&path.resolve(file)===scoreboardFile)throw new Error('controlled statistics failure');return write(file,...args);});
    h.fight.finish();
    assert.doesNotThrow(()=>{for(const hook of h.hooks.npcDeath)hook({npc:h.boss});});
    assert.ok(messages.some(message=>message.startsWith('Fight duration:')),'completion continues after recording');
    assert.equal(h.player.getAttribute(Common.KILLS_ATTRIBUTE),1);
    assert.equal(h.session.perfectKills,1,'the final reward callback still executes');
    assert.doesNotThrow(()=>require('../plugins/bosses/whisperer/Records.Whisperer').died(h.player));
    assert.equal(h.player.getAttribute(Common.DEATHS_ATTRIBUTE),1);
    read();
    assert.equal(Number(h.strings.get(15).replace(/[^0-9]/g,'')),beforeKills+1);
    assert.equal(Number(h.strings.get(17).replace(/[^0-9]/g,'')),beforeDeaths+1);
    assert.equal(logs.length,2);
});

test('screech snapshots cover at the wave and applies column damage two ticks later', t => {
    const f=fixture(),packets=[],graphics=[];
    const sender=f.player.getPacketSender();
    f.player.getPacketSender=()=>new Proxy(sender,{get:(target,key)=>key==='sendProjectile'?(...args)=>packets.push(args):target[key]});
    t.mock.method(f.boss,'performGraphic',graphic=>graphics.push(graphic));
    startSpecial(f.fight,'screech');
    const special=f.fight.special,column=special.columns.find(c=>c.hp===60),initial=special.columns.map(c=>c.hp);
    f.player.moveTo(new core.Location(column.x,column.y+2,0));
    while(special.age<17)Specials.process(f.fight);
    assert.deepEqual(special.columns.map(c=>c.hp),initial,'the wave has not reached the columns');
    assert.equal(graphics.at(-1).getId(),2470);
    assert.equal(graphics.at(-1).getHeight(),125);
    f.player.moveTo(new core.Location(2656,6379,0));
    Specials.process(f.fight);
    assert.equal(packets.length,1,'the snapshotted cover receives its projectile after one tick');
    const args=packets[0];
    assert.deepEqual([args[3],args[4],args[5],args[6],args[8],args[9],args[10]],[40,2471,100,10,0,127,128]);
    assert.deepEqual([args[1].getX(),args[1].getY()],[column.x,column.y]);
    assert.deepEqual(special.columns.map(c=>c.hp),initial);
    Specials.process(f.fight);f.apply();
    assert.equal(f.player.getHitpoints(),99,'moving after the wave retains the launch cover');
    assert.equal(column.active,false,'a covered column falls regardless of its original health');
    assert.ok(special.columns.every(c=>c.npc.getTickHits().length===1 && c.npc.getTickHits()[0].getDamage()===(c===column?60:20)),'the covering column loses all it had left, the others 20');
    assert.ok(special.columns.some(c=>c.hp!==initial[special.columns.indexOf(c)]));
});

test('entering screech cover after the wave does not evade its delayed ordinary damage', () => {
    const f=fixture();startSpecial(f.fight,'screech');
    const special=f.fight.special,column=special.columns.find(c=>c.hp===60);
    f.player.moveTo(new core.Location(2656,6379,0));
    while(special.age<17)Specials.process(f.fight);
    f.apply();assert.equal(f.player.getHitpoints(),99);
    f.player.moveTo(new core.Location(column.x,column.y+2,0));
    Specials.process(f.fight);f.apply();assert.equal(f.player.getHitpoints(),99);
    Specials.process(f.fight);f.apply();
    assert.equal(f.player.getHitpoints(),54);
    assert.equal(f.fight.sanity,55);
    assert.equal(f.fight.perfectKill,false);
});

test('the third screech remains active through impact and stop cancels unresolved column damage', () => {
    const f=fixture();startSpecial(f.fight,'screech');
    const special=f.fight.special;
    while(special.age<29)Specials.process(f.fight);
    assert.ok(f.fight.special===special,'the third launch does not overwrite its own animation with bind');
    Specials.process(f.fight);assert.ok(f.fight.special===special);
    Specials.process(f.fight);assert.ok(f.fight.special===special,'the damage update remains visible before removal');
    Specials.process(f.fight);assert.equal(f.fight.special,null);
    const cancelled=fixture();startSpecial(cancelled.fight,'screech');
    const old=cancelled.fight.special;
    while(old.age<17)Specials.process(cancelled.fight);
    const health=old.columns.map(c=>c.hp);
    cancelled.fight.stop();
    Specials.process(cancelled.fight);Specials.process(cancelled.fight);cancelled.apply();
    assert.deepEqual(old.columns.map(c=>c.hp),health);
    assert.equal(cancelled.player.getHitpoints(),99);
});

test('native screech water waves fill the source footprint while active columns shelter their two-by-four rectangles', t => {
    t.mock.method(Math,'random',()=>0);
    for(const shadow of [false,true]) {
        const f=fixture(),waves=[];
        const sender=f.player.getPacketSender();
        f.player.getPacketSender=()=>new Proxy(sender,{get:(target,key)=>key==='sendGraphic'?(graphic,location)=>{if(graphic.getId()===Common.data.graphics.screechWater)waves.push({graphic,location});}:target[key]});
        f.fight.setShadow(shadow);startSpecial(f.fight,'screech');
        f.player.moveTo(new core.Location(shadow?2400:2656,6379,0));
        const counts=[];
        for(const age of [17,23,29]) {
            while(f.fight.special.age<age)Specials.process(f.fight);
            counts.push(waves.length-counts.reduce((sum,n)=>sum+n,0));
        }
        assert.deepEqual(counts,[311,356,364]);
        const offset=shadow?256:0;
        assert.ok(waves.every(({graphic})=>graphic.getId()===2451 && graphic.getHeight()===0));
        for(const {graphic,location} of waves) {
            const distance=Math.abs(location.getX()+offset-2656)+Math.abs(location.getY()-6357);
            assert.equal(graphic.getDelay(),Math.max(5,5+3*(distance-2)));
        }
        assert.ok(waves.some(({graphic})=>graphic.getDelay()===50),'a delay equal to GraphicHeight.MIDDLE stays a delay');
        assert.ok(waves.some(({location})=>location.getX()+offset===2656 && location.getY()===6376));
        const first=waves.slice(0,counts[0]);
        assert.ok(first.every(({location})=>!f.fight.special.columns.some(c=>location.getX()>=c.x && location.getX()<c.x+2 && location.getY()>=c.y && location.getY()<c.y+4)));
        f.fight.stop();
    }
});

test('normal binding selects its observed flight from Chebyshev distance and lands at the matching tick', t => {
    for(const [dx,dy,cycles,impact] of [[3,3,200,7],[4,0,180,6],[0,-4,180,6],[-5,0,170,6],[-8,11,170,6]]) {
        const f=fixture(),packets=[],casts=[];
        f.boss.moveTo(new core.Location(2655,6368,0));
        f.player.moveTo(new core.Location(2656+dx,6369+dy,0));
        const sender=f.player.getPacketSender();
        f.player.getPacketSender=()=>new Proxy(sender,{get:(target,key)=>key==='sendProjectile'?(...args)=>packets.push(args):target[key]});
        t.mock.method(f.boss,'performGraphic',graphic=>casts.push(graphic));
        f.fight.bind();
        assert.equal(packets[0][3],cycles,`initial offset ${dx},${dy}`);
        assert.deepEqual(casts.map(graphic=>[graphic.getId(),graphic.getHeight()]),[[177,120]]);
        for(let tick=1;tick<impact;tick++)f.fight.process();
        assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),false);
        f.fight.process();
        assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),true);
        f.fight.stop();
    }
});

test('a counter during the bind flight leaves the impact and releases the player four ticks after its cast', t => {
    const f=fixture(),graphics=[];
    f.boss.moveTo(new core.Location(2655,6368,0));
    f.player.moveTo(new core.Location(2659,6372,0));
    t.mock.method(f.player,'performGraphic',graphic=>graphics.push(graphic.getId()));
    f.fight.bind();
    f.fight.nextAttack=Infinity;
    passTicks(f,4);
    counterCast(f);
    passTicks(f,4);
    assert.deepEqual(graphics,[2466]);
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),true);
    f.fight.process();
    assert.equal(f.fight.boundUntil,0);
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),false);
    assert.equal(f.boss.getTimers().has(core.TimerKey.FREEZE),true);
});

test('below one hundred after the third special resumes autos two ticks after cancellation while its bind still lands', t => {
    const f=fixture(),shots=[];
    f.fight.completed=f.fight.startedSpecials=3;
    f.boss.moveTo(new core.Location(2655,6368,0));
    f.player.moveTo(new core.Location(2659,6372,0));
    f.boss.setHitpoints(100);
    const sender=f.player.getPacketSender();
    f.player.getPacketSender=()=>new Proxy(sender,{get:(target,key)=>key==='sendProjectile'?(...args)=>{if(args[4]!==2467)shots.push(f.fight.tick);}:target[key]});
    t.mock.method(f.fight,'impact',()=>{});
    f.fight.bind();f.fight.process();
    assert.equal(f.boss.getNpcTransformationId(),12205,'one hundred is not below the cancellation threshold');
    f.boss.setHitpoints(99);
    f.fight.process();const cancelledAt=f.fight.tick;
    assert.equal(f.boss.getNpcTransformationId(),12204);
    assert.ok(f.fight.boundUntil>f.fight.tick,'the launched bind retains its own deadline');
    f.fight.process();assert.deepEqual(shots,[]);
    f.fight.process();assert.deepEqual(shots,[cancelledAt+2]);
    while(f.fight.tick<7)f.fight.process();
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),true);
    counterCast(f);
    passTicks(f,5);
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),false,'a real later counter still releases the player');
});

test('melee after low-health pursuit cancellation cannot erase the launched bind projectile', () => {
    const f=fixture();f.fight.completed=f.fight.startedSpecials=3;
    f.boss.moveTo(new core.Location(2655,6368,0));f.player.moveTo(new core.Location(2659,6372,0));
    f.boss.setHitpoints(99);f.fight.bind();f.fight.process();
    f.fight.melee();
    while(f.fight.tick<7)f.fight.process();
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),true);
});


// Capture-review regressions retained alongside the later mechanics tests.


test('normal recording volleys animate each projectile and use fixed flight cycles', t => {
    const f = fixture(), animations = [], projectiles = [], impacts = [];
    t.mock.method(f.boss,'getIndex',()=>5);
    const {PacketSender}=require('../dist/net/packet/PacketSender');
    const sender=new PacketSender(f.player);
    f.player.getSession=()=>({sendClientPacket(packet){projectiles.push(packet);return true;},write(){}});
    f.player.getPacketSender=()=>sender;
    t.mock.method(core.World,'forEachNetworkPlayer',visit=>visit(f.player));
    t.mock.method(f.boss, 'performAnimation', animation => animations.push(animation.getId()));
    t.mock.method(f.fight, 'impact', style => impacts.push(style));
    t.mock.method(Math, 'random', () => 0);
    f.fight.volley();
    assert.deepEqual(animations, []);
    f.fight.process(); f.fight.process(); f.fight.process();
    assert.deepEqual(animations, [10237, 10238, 10237]);

    const packets=projectiles.filter(packet=>packet.length>=31).map(packet=>packet.subarray(packet.length-29));
    assert.equal(packets.length,3);
    for (const entry of packets) {
        assert.deepEqual([entry.readUInt16BE(7),entry.readUInt16BE(14),entry.readUInt16BE(19),entry.readUInt16BE(21)],[350,100,30,90]);
        assert.equal(entry.readUInt16BE(2),2656,'projectiles originate at the 3x3 boss centre');
        assert.equal(entry[23],0,'captured tile projectiles have no source actor');
    }
    assert.deepEqual(impacts, []);
    f.fight.process();
    assert.deepEqual(impacts, ['ranged']);
});

test('Ketla replacement uses her generated conversation and grants the plain fragment at its handout', () => {
    const f = fixture(), variants = [], actions = [], npcHooks = [];
    const api = new Proxy({core,
        emitCustomEvent(name, event) {if(name==='quest:is-complete') event.complete=true;},
        getItemOnGroundManager: () => core.ItemOnGroundManager,
        onNpcDialogueVariant(handler) {variants.push(handler);},
        onCustomEvent(name, handler) {if(name==='npc-dialogue:action')actions.push(handler);},
        onNpcInteraction(name, handlers) {npcHooks.push({name,handlers});},
    }, {get:(target,name)=>target[name]??(()=>{})});
    Common.init(api); Site.attach(api);
    assert.ok(!npcHooks.some(h=>h.name==='Ketla'&&h.handlers['Talk-to']));
    const variant=variants.map(fn=>fn({player:f.player,npcId:12232})).find(Boolean);
    assert.equal(variant.variant, 'the-whisperer-talking-to-ketla-with-the-ring-of-visibility-reclaiming-the-blackstone-fragment');
    assert.equal(f.player.getInventory().getAmount(28357),0,'talking does not grant an item immediately');
    const event={player:f.player,npcId:12232,stepId:'5mQjA2',kind:'message'};
    for(const fn of actions)fn(event);
    assert.equal(f.player.getInventory().getAmount(28357),1);
    assert.deepEqual(event.box.items,[28357]);
    for(const fn of actions)fn(event);
    assert.equal(f.player.getInventory().getAmount(28357),1,'duplicate handout delivery cannot duplicate the fragment');
});

test('capture messages accompany special activation, depletion and bind impact', t => {
    const f=fixture(), messages=[],sounds=[],graphics=[];
    f.player.sendMessage=text=>messages.push(text);
    const sender=new Proxy({}, {get:(_,name)=>(...args)=>{if(name==='sendSoundEffect')sounds.push(args[0]);if(name==='sendTypedMessage')messages.push(args[0]===core.ChatType.SPAM?`spam:${args[1]}`:args[1]);return sender;}});
    f.player.getPacketSender=()=>sender;
    f.player.performGraphic=graphic=>graphics.push(graphic.getId());
    startSpecial(f.fight,'seeds');
    assert.deepEqual(messages,[Common.data.messages.seeds,Common.data.messages.pulse]);
    assert.deepEqual(sounds,[1664]);
    f.fight.special.left=1;
    Specials.process(f.fight);
    // Recorded: the depletion is spam (58); the failed-seeds line is a game message.
    assert.ok(messages.includes(`spam:${Common.data.messages.deplete}`));
    assert.ok(messages.includes(Common.data.messages.seedsFailed));
    for(let tick=0;tick<10;tick++)f.fight.process();
    assert.ok(messages.includes(Common.data.messages.bind));
    assert.deepEqual(graphics,[2466]);
});

test('named interaction hooks match the cache display forms and leave global hooks unused', () => {
    const hooks=[],items=[];
    const api=new Proxy({core,onObjectInteraction(name,actions){hooks.push({name,actions});},onItemAction(name,actions){items.push({name,actions});},
        onBeforeObjectInteraction(handler){assert.equal(handler.name,'parentRead','only unnamed scoreboard parents need a fallback');}}, {get:(o,key)=>o[key]??(()=>{})});
    Common.init(api);Site.attach(api);
    for(const [id,name,action] of [[48197,'Rock','Climb-rope'],[48198,'Rope','Climb-up'],[48201,'Teleporter','Activate'],[48202,'Teleporter','Use']]) {
        const definition=core.CacheDefinitions.getObject(id);
        assert.equal(definition.name,name);
        assert.ok(definition.actions.includes(action));
        assert.equal(typeof hooks.find(h=>h.name===name).actions[action],'function');
    }
    assert.deepEqual(items.map(h=>h.name),['Blackstone fragment']);
});

test('leaving during the intro cancels flyback and the delayed boss spawn', t => {
    const f=fixture(),tasks=[];
    t.mock.method(core.TaskManager,'submit',task=>tasks.push(task));
    Common.init({core,emitCustomEvent(){},spawnNpc({id,x,y}){return f.session.spawn(id,x,y);},removeNpc(){}});
    const session=new Site.Session(f.player);
    session.area.enter(f.player);session.begin();
    session.end();f.player.moveTo(Common.location(Common.data.site.outside));
    for(const task of tasks)task.execute();
    assert.equal(session.fight,null);
    assert.equal(f.player.getLocation().getY(),6393);
});

function doorwayFixture(t, complete = true) {
    const tasks = [], songs = [], opened = [], varbits = new Map();
    t.mock.method(core.TaskManager, 'submit', task => tasks.push(task));
    const player = new Player(null);
    player.setUsername('whisperer-doorway');
    player.isRegistered = () => true;
    const sender = new Proxy({}, { get: (_, key) => key === 'sendSong' ? id => songs.push(id) : key === 'sendSubInterface' ? (uid, id) => opened.push([uid, id]) : key === 'sendVarbit' ? (id, value) => { varbits.set(id, value); return sender; } : () => sender });
    player.getPacketSender = () => sender;
    player.sendMessage = () => { };
    player.moveTo(new core.Location(2656, 6385, 0));
    const spawned = [];
    Common.init({ core, emitCustomEvent(name, event) { if (name === 'quest:is-complete') event.complete = complete; }, removeNpc() { },
        spawnNpc({ id, x, y }) { const npc = core.NPC.create(id, new core.Location(x, y, 0)); npc.isRegistered = () => true; npc.performAnimation = () => { }; spawned.push(npc); return npc; } });
    const step = (x, y) => {
        const previous = player.getLocation().clone(), location = new core.Location(x, y, 0);
        player.moveTo(location);
        Site.doorway({ player, previous, location });
    };
    const run = () => { while (tasks.length) tasks.shift().execute(); };
    return { player, tasks, songs, opened, spawned, step, run, varbits };
}
test('rsprox 20261209T204010: the doorway step fades a completed player into a cathedral of their own', t => {
    const d = doorwayFixture(t);
    d.step(2656, 6384);
    assert.equal(d.player.getLocation().getY(), 6385, 'the doorway tile is never stood on');
    assert.equal(Site.sessionOf(d.player), undefined, 'nothing moves before the fade');
    assert.equal(d.tasks.length, 4, 'minimap, move, fade in, close');
    d.step(2656, 6384);
    assert.equal(d.tasks.length, 4, 'a second step during the fade starts no second entry');
    d.run();
    const session = Site.sessionOf(d.player);
    assert.ok(session);
    assert.equal(d.player.getPrivateArea(), session.area);
    assert.equal(d.player.getAttribute(Common.INSIDE_ATTRIBUTE), true);
    assert.deepEqual([d.player.getLocation().getX(), d.player.getLocation().getY()], [2656, 6382]);
    assert.equal(session.figure, d.spawned[0], 'the Odd Figure asleep in it');
    assert.equal(session.figure.getNpcTransformationId(), Common.data.npcs.figure);
    assert.deepEqual([session.figure.getLocation().getX(), session.figure.getLocation().getY()], [2655, 6368]);
    assert.deepEqual(d.songs, [], 'the silence track comes from the area music, not a one-off song packet');
    assert.equal(session.area.getMusicTrack(d.player), 147);
    assert.equal(d.player.getArea(), session.area, 'PlayerSession resolves the music from this area');
    assert.ok(d.opened.some(([uid, id]) => uid === Common.data.sanity.helper && id === Common.data.sanity.interface), 'sanity overlay as the fade closes');
    session.end();
});
test('the doorway opens the sanity bar full, before she is woken', t => {
    const d = doorwayFixture(t);
    d.step(2656, 6384);
    d.run();
    assert.equal(Site.sessionOf(d.player).fight ?? null, null, 'she is still asleep');
    assert.equal(d.varbits.get(Common.data.sanity.varbit), 100);
    Site.sessionOf(d.player).end();
});
test('rsprox 20261209T204010: the exit tentacle Leave fades out to 2656,6393; other steps and quest players are untouched', t => {
    const d = doorwayFixture(t);
    d.step(2656, 6384); d.run();
    const session = Site.sessionOf(d.player);
    assert.equal(Site.leaveByTentacle({ player: d.player }), true);
    assert.equal(Site.sessionOf(d.player), session, 'still inside behind the fade');
    d.run();
    assert.equal(session.ended, true);
    assert.equal(d.player.getPrivateArea(), null);
    assert.deepEqual([d.player.getLocation().getX(), d.player.getLocation().getY()], [2656, 6393]);
    d.player.moveTo(new core.Location(2651, 6385, 0));
    d.step(2651, 6384);
    d.player.moveTo(new core.Location(2656, 6384, 0));
    d.step(2656, 6383);
    assert.equal(d.tasks.length, 0, 'outside the doorway, or already past it');
    const quest = doorwayFixture(t, false);
    quest.step(2656, 6384);
    assert.equal(quest.tasks.length, 0);
    assert.equal(quest.player.getLocation().getY(), 6384, 'the quest walks into the open cathedral');
});

test('a teleport from the north to the Earth Altar, south of the doorway in its columns, is no step through it', t => {
    const d = doorwayFixture(t);
    d.player.moveTo(new core.Location(3622, 9505, 0));
    d.step(2655, 4830);
    assert.equal(d.tasks.length, 0, 'no fade into the cathedral');
    assert.deepEqual([d.player.getLocation().getX(), d.player.getLocation().getY()], [2655, 4830]);
    d.player.moveTo(new core.Location(2656, 6386, 0));
    d.step(2656, 6384);
    assert.equal(d.tasks.length, 4, 'a run over two tiles still goes in');
});

test('entry fade blocks movement and skips the move if the player teleports away before tick +2', t => {
    const d = doorwayFixture(t);
    d.step(2656, 6384);
    assert.equal(d.player.getMovementQueue().isMovementBlocked(), true, 'held during the fade');
    d.player.moveTo(new core.Location(3222, 3218, 0));
    d.run();
    assert.equal(Site.sessionOf(d.player), undefined, 'no cathedral session after teleporting away');
    assert.deepEqual([d.player.getLocation().getX(), d.player.getLocation().getY()], [3222, 3218]);
    assert.equal(d.player.getMovementQueue().isMovementBlocked(), false, 'movement released when fade ends');
});

test('rsprox 20261210T060035: magic impact plays spotanim 2446 and drains damage on the same tick after HitQueue.process', t => {
    const f = fixture(), graphics = [];
    t.mock.method(f.player, 'performGraphic', g => graphics.push(g.getId()));
    t.mock.method(core.CombatFactory, 'applyStyleDamage', hit => {
        for (const part of hit.getHits()) part.setDamage(20);
        hit.updateTotalDamage();
    });
    const cycle = core.World.getProcessCycle();
    f.player.getCombat().getHitQueue().process(cycle);
    const before = f.player.getHitpoints();
    f.fight.impact('magic');
    assert.ok(graphics.includes(2446), 'whisperer_magic_impact played on magic hit');
    assert.equal(f.player.getHitpoints(), before - 20, 'splat lands on the impact tick rather than the next');
});

test('melee recovery retains launched volley impacts and removes future shots; exit cancels all', t => {
    const f=fixture(),impacts=[];
    t.mock.method(f.fight,'impact',style=>impacts.push([f.fight.tick,style]));
    t.mock.method(Common,'damage',()=>{});
    f.fight.volley();
    f.fight.process();
    assert.equal(f.fight.events.filter(event=>event.launched).length,1);
    f.fight.melee();
    for(let tick=0;tick<3;tick++)f.fight.process();
    assert.equal(impacts.length,1,'the launched shot lands at its original tick');
    assert.equal(impacts[0][0],4);
    const g=fixture();
    t.mock.method(g.fight,'impact',()=>assert.fail('a stopped encounter cannot deliver its queued shot'));
    g.fight.volley();g.fight.process();g.fight.stop();
    for(let tick=0;tick<5;tick++)g.fight.process();
    assert.equal(g.fight.events.length,0);
});

test('Ketla reclaims a lost blackstone fragment, but not while one is banked', () => {
    Common.init({ core, emitCustomEvent(name, request) { if (name === 'quest:is-complete') request.complete = true; }, removeNpc() { }, getItemOnGroundManager: () => core.ItemOnGroundManager });
    try {
        const reclaimAt = (player) => {
            const event = { player, npcId: core.NpcIdentifiers.KETLA, stepId: '5mQjA2', handled: false };
            Site.reclaim(event);
            return event;
        };
        const someone = () => {
            const p = new Player(null);
            p.getSession = () => ({ sendClientPacket: () => true, write: () => true });
            return p;
        };
        const banked = someone();
        banked.getBank(0).add(new core.Item(Common.data.items.fragment, 1), false);
        assert.equal(reclaimAt(banked).handled, true, 'Ketla has nothing to give');
        assert.equal(banked.getInventory().contains(Common.data.items.fragment), false);
        const lost = someone();
        reclaimAt(lost);
        assert.equal(lost.getInventory().contains(Common.data.items.fragment), true, 'a lost one comes back');
        const placeholder = someone();
        placeholder.getBank(1).add(new core.Item(Common.data.items.fragment, 0), false);
        reclaimAt(placeholder);
        assert.equal(placeholder.getInventory().contains(Common.data.items.fragment), true, 'a bank placeholder owns nothing');
    } finally {
        Common.init({ core, emitCustomEvent() { }, removeNpc() { } });
    }
});

function recordingFixture() {
    const f=fixture(), messages=[], typed=[], sounds=[], graphics=[], objects=[], projectiles=[];
    f.player.sendMessage=text=>messages.push(text);
    const sender=new Proxy({}, {get:(_,name)=>(...args)=>{
        if(name==='sendSoundEffect')sounds.push([args[0],args[2]]);
        if(name==='sendTypedMessage')typed.push([args[0],args[1]]);
        if(name==='sendGraphic')graphics.push([args[0].getId(),args[1].getX(),args[1].getY()]);
        if(name==='sendObject')objects.push([args[0].getId(),args[0].getLocation().getX(),args[0].getLocation().getY(),args[0].getFace()]);
        if(name==='sendProjectile')projectiles.push(args[4]);
        return sender;}});
    f.player.getPacketSender=()=>sender;
    return Object.assign(f,{messages,typed,sounds,graphics,objects,projectiles});
}
test('capture 3285: the seeds are sent as centrepiece locs (shape 10) in both realms, the only shape their types draw', () => {
    const f=fixture();
    startSpecial(f.fight,'seeds');
    const ids=Common.data.objects;
    const seeds=()=>core.World.getObjects().filter(o=>o.getPrivateArea()===f.session.area&&[ids.seedReal,ids.seedLight,ids.seedDark].includes(o.getId()));
    assert.ok(seeds().length>0,'the normal realm seeds are registered');
    assert.ok(seeds().some(o=>o.getId()===ids.seedReal));
    f.fight.setShadow(true);
    assert.ok(seeds().some(o=>o.getId()===ids.seedLight||o.getId()===ids.seedDark),'the shadow realm seeds are registered too');
    assert.deepEqual([...new Set(seeds().map(o=>`${o.getType()}/${o.getFace()}`))],['10/0']);
});
test('capture 3281: special announcements go with the appearance and the pulse follows at the recorded tick', () => {
    for (const [kind, pulse] of [['seeds',6],['screech',5],['souls',3]]) {
        const f=recordingFixture();
        Specials.start(f.fight,kind);
        Specials.process(f.fight);
        assert.deepEqual(f.messages,[Common.data.messages[kind]]);
        for(let age=2;age<pulse;age++)Specials.process(f.fight);
        assert.equal(f.messages.length,1);
        Specials.process(f.fight);
        assert.deepEqual(f.messages,[Common.data.messages[kind],Common.data.messages.pulse]);
    }
});
test('capture 3281: the boss shows the special countdown on headbar 35 and removes it', () => {
    const f=recordingFixture();
    startSpecial(f.fight,'seeds');
    Specials.process(f.fight);
    const bar=()=>f.boss.getHeadbars().find(b=>b.id===35);
    assert.equal(bar().fill,78);
    Specials.process(f.fight);
    assert.equal(bar().fill,76);
    Specials.clear(f.fight);
    assert.equal(bar().remove,true);
});
test('capture 3281: screech depletes the fragment at +14 and not again when it ends', () => {
    const f=recordingFixture();
    startSpecial(f.fight,'screech');
    const depletions=()=>f.typed.filter(([,text])=>text===Common.data.messages.deplete).length;
    for(let age=6;age<14;age++)Specials.process(f.fight);
    assert.equal(depletions(),0);
    Specials.process(f.fight);
    assert.equal(depletions(),1);
    while(f.fight.special)Specials.process(f.fight);
    assert.equal(depletions(),1);
});
test('capture 3281: souls spawn on 668 a tick after the pulse, chant every three ticks and end with the Strange Whisper', t => {
    const f=recordingFixture();
    Specials.start(f.fight,'souls');
    for(let age=1;age<=3;age++)Specials.process(f.fight);
    assert.equal(f.projectiles.filter(id=>id===668).length,12);
    assert.ok(f.fight.special.souls.every(s=>s.npc===null));
    Specials.process(f.fight);
    assert.ok(f.fight.special.souls.every(s=>s.npc));
    f.fight.setShadow(true);
    const said=[];
    for(const soul of f.fight.special.souls)soul.npc.forceChat=text=>said.push([f.fight.special.age,text]);
    for(let age=5;age<=13;age++)Specials.process(f.fight);
    assert.deepEqual([...new Set(said.map(([age])=>age))],[7,10,13]);
    // Finish the Vita set only.
    for(const soul of f.fight.special.souls.filter(s=>s.group===0)){soul.npc.setHitpoints(0);Specials.soulDied(f.fight,soul.npc);}
    while(f.fight.special)Specials.process(f.fight);
    assert.ok(f.typed.some(([,text])=>text===Common.data.messages.deplete));
    assert.ok(!f.messages.includes(Common.data.messages.soulsPartial),'the result waits three ticks');
    assert.equal(f.projectiles.filter(id=>id===2458).length,10);
    for(let tick=0;tick<3;tick++)f.fight.process();
    assert.ok(f.messages.includes(Common.data.messages.soulsPartial));
    assert.ok(f.typed.some(([type,text])=>type===core.ChatType.NPC_SAY&&text==='Strange Whisper| Sanitas Mors Oratio.'));
});
test('rsprox 226/01703: the chant timeout plays 7297/7415/7312 and the result tick puts soul impact 2469 (slot 2) and area sound 7310 on the player', () => {
    const f=recordingFixture(), area=[], slotted=[];
    const sender=f.player.getPacketSender();
    f.player.getPacketSender=()=>new Proxy(sender,{get:(target,name)=>name==='sendAreaSound'?(...args)=>{area.push(args);return target;}:target[name]});
    f.player.performGraphicInSlot=(slot,graphic)=>slotted.push([slot,graphic.getId()]);
    Specials.start(f.fight,'souls');
    for(let age=1;age<=4;age++)Specials.process(f.fight);
    f.fight.setShadow(true);
    for(const soul of f.fight.special.souls.filter(s=>s.group===0)){soul.npc.setHitpoints(0);Specials.soulDied(f.fight,soul.npc);}
    while(f.fight.special)Specials.process(f.fight);
    assert.deepEqual(f.sounds.slice(-3),[[7297,0],[7415,0],[7312,76]]);
    assert.deepEqual(slotted,[]);
    assert.deepEqual(area,[]);
    for(let tick=0;tick<3;tick++)f.fight.process();
    assert.ok(f.messages.includes(Common.data.messages.soulsPartial));
    assert.deepEqual(slotted,[[2,2469]]);
    const centre=core.Projectile.centreOf(f.boss);
    assert.deepEqual(area,[[7310,centre.getX(),centre.getY(),0,1,0,15]]);
});
test('ordinary-world run 4030: a failed chant puts its soul impact on the player (slot 2) alone', () => {
    const f=recordingFixture(), slotted=[], boss=[];
    f.player.performGraphicInSlot=(slot,graphic)=>slotted.push([slot,graphic.getId()]);
    f.boss.performGraphic=(graphic)=>boss.push(graphic.getId());
    Specials.start(f.fight,'souls');
    for(let age=1;age<=4;age++)Specials.process(f.fight);
    f.fight.setShadow(true);
    while(f.fight.special)Specials.process(f.fight);
    assert.deepEqual(boss,[]);
    for(let tick=0;tick<3;tick++)f.fight.process();
    assert.ok(f.messages.includes(Common.data.messages.soulsFailed));
    assert.deepEqual(slotted,[[2,2469]]);
    assert.deepEqual(boss,[]);
});
test('rsprox 226/01703: a partial result puts no soul impact on the Whisperer', () => {
    const f=recordingFixture(), boss=[];
    f.boss.performGraphic=(graphic)=>boss.push(graphic.getId());
    Specials.start(f.fight,'souls');
    for(let age=1;age<=4;age++)Specials.process(f.fight);
    f.fight.setShadow(true);
    for(const soul of f.fight.special.souls.filter(s=>s.group===0)){soul.npc.setHitpoints(0);Specials.soulDied(f.fight,soul.npc);}
    while(f.fight.special)Specials.process(f.fight);
    for(let tick=0;tick<3;tick++)f.fight.process();
    assert.ok(f.messages.includes(Common.data.messages.soulsPartial));
    assert.deepEqual(boss,[]);
});
/** Every chant result effect, by kind. */
function chantEffects(f) {
    const seen={player:[],boss:[],area:[]}, sender=f.player.getPacketSender();
    f.player.getPacketSender=()=>new Proxy(sender,{get:(target,name)=>name==='sendAreaSound'?(...args)=>{seen.area.push(args);return target;}:target[name]});
    f.player.performGraphicInSlot=(slot,graphic)=>seen.player.push([slot,graphic.getId()]);
    f.boss.performGraphic=(graphic)=>seen.boss.push([0,graphic.getId()]);
    f.boss.performGraphicInSlot=(slot,graphic)=>seen.boss.push([slot,graphic.getId()]);
    return seen;
}
test('capture 3299: a full disturb waits for the chant to end, then its rewards, soul impact 2468 and area sound 7310 come with its message three ticks later', () => {
    const f=recordingFixture(), seen=chantEffects(f), hits=[];
    f.boss.getCombat().getHitQueue().addPendingDamage=(parts)=>hits.push(...parts.map(part=>part.getDamage()));
    f.fight.sanity=44;
    f.player.getSkillManager().setMaxLevel(core.Skill.PRAYER,99).setCurrentLevel(core.Skill.PRAYER,50);
    f.player.setHitpoints(50);
    const standing=()=>[f.fight.sanity,f.player.getSkillManager().getCurrentLevel(core.Skill.PRAYER),f.player.getHitpoints(),...hits];
    Specials.start(f.fight,'souls');
    for(let age=1;age<=4;age++)Specials.process(f.fight);
    f.fight.setShadow(true);
    for(const soul of f.fight.special.souls){soul.npc.setHitpoints(0);Specials.soulDied(f.fight,soul.npc);}
    assert.equal(f.fight.special?.kind,'souls','the chant runs on once the last soul is down');
    f.fight.setShadow(false);
    while(f.fight.special)Specials.process(f.fight);
    assert.deepEqual(f.sounds.slice(-2),[[7415,0],[7312,76]]);
    assert.ok(!f.sounds.some(([id])=>id===7297),'no soul is left to fly');
    f.fight.sanityTick=()=>{};
    for(let tick=0;tick<2;tick++)f.fight.process();
    assert.ok(!f.messages.includes(Common.data.messages.soulsFull));
    assert.deepEqual(standing(),[44,50,50]);
    f.fight.process();
    assert.ok(f.messages.includes(Common.data.messages.soulsFull));
    assert.deepEqual(standing(),[59,69,69,75]);
    const centre=core.Projectile.centreOf(f.boss);
    assert.deepEqual(seen,{player:[[2,2468]],boss:[[0,2468]],area:[[7310,centre.getX(),centre.getY(),0,1,0,15]]});
    for(let tick=4;tick<8;tick++)f.fight.process();
    assert.equal(f.fight.boundUntil,0,'she casts her bind on the eighth tick');
    f.fight.process();
    assert.ok(f.fight.boundUntil>f.fight.tick);
});
test('captures 3281/3285: outside the Shadow Realm a partial or failed chant shows soul impact 2468', () => {
    for(const [result,boss] of [['soulsPartial',[]],['soulsFailed',[]]]){
        const f=recordingFixture(), seen=chantEffects(f);
        Specials.start(f.fight,'souls');
        for(let age=1;age<=4;age++)Specials.process(f.fight);
        if(result==='soulsPartial')
            for(const soul of f.fight.special.souls.filter(s=>s.group===0)){soul.npc.setHitpoints(0);Specials.soulDied(f.fight,soul.npc);}
        while(f.fight.special)Specials.process(f.fight);
        for(let tick=0;tick<3;tick++)f.fight.process();
        assert.ok(f.messages.includes(Common.data.messages[result]));
        assert.deepEqual([seen.player,seen.boss.filter(([,id])=>id!==177)],[[[2,2468]],boss]);
    }
});
test('capture 3281: shadow columns carry their HP model and normal columns a recorded look', () => {
    const f=recordingFixture();
    startSpecial(f.fight,'screech');
    for(const column of f.fight.special.columns)
        assert.ok(Common.data.models.columnNormal.includes(column.npc.getModelCustomisationForUpdate()[0].modelId));
    assert.equal(f.graphics.filter(([id])=>id===2450).length,32);
    f.fight.setShadow(true);
    for(const column of f.fight.special.columns)
        assert.equal(column.npc.getModelCustomisationForUpdate()[0].modelId,Common.data.models.columnShadowByHp[column.hp]);
});
test('capture 3281: realm changes swap the boss model and the entrance tentacles', () => {
    const f=recordingFixture();
    f.fight.wake();
    assert.deepEqual(f.session.entranceSets.get('normal').objects.map(o=>o.getId()),Array(9).fill(47584));
    f.fight.setShadow(true);
    assert.deepEqual(f.boss.getModelCustomisationForUpdate(),[{slot:0,modelId:49220}]);
    assert.deepEqual(f.session.entranceSets.get('shadow').objects.map(o=>[o.getId(),o.getLocation().getX()+256]),Common.data.objects.entrance.map(([x])=>[47585,x]));
    f.fight.setShadow(false);
    assert.deepEqual(f.boss.getModelCustomisationForUpdate(),[]);
    assert.equal(f.session.entranceSets.get('normal').id,47584);
});
test('capture 3281: a real kill sends all nine exit tentacles with rotation 0', t => {
    const f=achievementFixture(t);
    f.kill();
    const set=f.session.entranceSets.get('normal');
    assert.equal(set.id,47586);
    assert.deepEqual(set.objects.map(o=>[o.getId(),o.getFace()]),Array(9).fill([47586,0]));
});
test('capture 3281: volley impacts, melee and binding send their recorded sounds', () => {
    const f=recordingFixture();
    f.fight.impact('ranged');f.fight.impact('magic');
    assert.deepEqual(f.sounds.map(([id])=>id),[7316,7343]);
    f.sounds.length=0;
    f.fight.melee();
    assert.deepEqual(f.sounds,[[7359,0],[7444,30]]);
    f.sounds.length=0;
    f.fight.bind();
    assert.deepEqual(f.sounds.map(([id])=>id),[151]);
});
test('captures 3281/3285: seed endings use the player realm ids and hatch the light seeds left standing', () => {
    for (const [shadow, vanish, hatched, sound] of [[false,2464,2465,7480],[true,2461,2462,7311]]) {
        const f=recordingFixture();
        f.player.moveTo(new core.Location(2640,6385,0));
        startSpecial(f.fight,'seeds');
        if(shadow)f.fight.setShadow(true);
        const seeds=f.fight.special.seeds, light=seeds.filter(s=>s.light).length, dark=seeds.length-light;
        f.fight.special.left=1;
        Specials.process(f.fight);
        assert.equal(f.fight.special,null);
        assert.equal(f.graphics.filter(([id])=>id===vanish).length,dark);
        assert.equal(f.graphics.filter(([id])=>id===hatched).length,light);
        assert.equal(f.projectiles.filter(id=>id===2456).length,light,'each hatch sends a leech');
        assert.ok(f.sounds.some(([id])=>id===sound));
    }
});
test('captures 3281/3285: the stomp that clears the last light seed hatches it instead of the stomp burst', () => {
    const f=recordingFixture();
    startSpecial(f.fight,'seeds');
    f.fight.setShadow(true);
    const seeds=f.fight.special.seeds, last=seeds.find(s=>s.light);
    for(const seed of seeds)if(seed.light&&seed!==last)seed.active=false;
    f.player.moveTo(new core.Location(last.x,last.y,0));
    Specials.process(f.fight);
    assert.equal(f.fight.special,null);
    assert.deepEqual(f.graphics.filter(([id])=>id===2462),[[2462,last.x,last.y]]);
    assert.equal(f.graphics.filter(([id])=>id===2463).length,0);
    assert.equal(f.graphics.filter(([id])=>id===2461).length,seeds.filter(s=>!s.light).length);
});
test('captures 3281/3285/3299: souls flying into the boss use 2457 in the normal realm', () => {
    const f=recordingFixture();
    startSpecial(f.fight,'souls');
    const souls=f.fight.special.souls.length;
    while(f.fight.special)Specials.process(f.fight);
    assert.equal(f.projectiles.filter(id=>id===2457).length,souls);
    assert.equal(f.projectiles.filter(id=>id===2458).length,0);
});
test('the player stays in the Shadow Realm until the exit: 3 ticks after seeds and 7 after a souls timeout', () => {
    for (const [kind, hold] of [['seeds',Common.data.shadowExitTicks.seeds],['souls',Common.data.shadowExitTicks.souls]]) {
        const f=recordingFixture();
        f.player.moveTo(new core.Location(2640,6385,0));
        startSpecial(f.fight,kind);
        f.fight.setShadow(true);
        f.fight.special.left=1;
        while(f.fight.special)Specials.process(f.fight);
        for(let tick=1;tick<hold;tick++){
            f.fight.process();
            assert.equal(f.fight.shadow,true,`${kind}: still inside at +${tick}`);
            assert.equal(f.player.getLocation().getX(),2640-256);
        }
        f.fight.process();
        assert.equal(f.fight.shadow,false,`${kind}: out at +${hold}`);
        assert.equal(f.player.getLocation().getX(),2640);
    }
});
test('the Odd Figure returns 15 ticks after the kill count, as every recorded kill shows', () => {
    assert.equal(Common.data.respawnTicks,15);
});
test('awakened: five shots, eight special thresholds, 16 souls, five screeches and its own kill count', () => {
    const f = fixture();
    f.session.awakened = true;
    f.boss.setMaxHitpoints(2700);
    f.boss.setHitpoints(2700);
    const fight = f.session.fight = new Fight(f.session, f.boss);
    f.boss.__whispererFight = fight;
    assert.equal(fight.thresholds.length, 8);
    assert.equal(fight.rotation.length, 8);
    assert.deepEqual(fight.pattern('ranged'), ['ranged', 'ranged', 'ranged', 'magic', 'magic']);
    fight.completed = 2;
    assert.deepEqual(fight.pattern('ranged'), ['ranged', 'magic', 'magic', 'ranged', 'ranged']);
    fight.completed = 7;
    assert.deepEqual(fight.pattern('ranged'), ['ranged', 'magic', 'ranged', 'magic', 'ranged']);
    fight.sanity = 50;
    fight.shadow = false;
    fight.sanityTick();
    assert.equal(fight.sanity, 50, 'no recovery in the awakened fight outside the Shadow Realm');
    startSpecial(fight, 'souls');
    assert.equal(fight.special.souls.length, 16);
    startSpecial(fight, 'screech');
    assert.equal(fight.special.blasts, 5);
    startSpecial(fight, 'seeds');
    assert.ok([23, 27].includes(fight.special.left));
    Specials.clear(fight);
    f.boss.showHitsplat = () => {};
    fight.enraged = true;
    fight.attacks = 0;
    assert.deepEqual(fight.pattern(), ['magic']);
    fight.attacks = 1;
    assert.deepEqual(fight.pattern(), ['ranged']);
    fight.enraged = false;
    const awarded = [], rules = [];
    Common.init({ core, emitCustomEvent(name, event) { if (name === 'combat-achievements:complete') awarded.push(event.task); assert.notEqual(name, 'combat-achievements:kill', 'not a normal kill'); }, removeNpc() { } });
    fight.entrance = () => {};
    fight.over = true;
    require('../plugins/bosses/whisperer/Fight.Whisperer').attach({
        registerNpcCombatMethodProvider() {}, onNpcBeforeDeath() {}, onNpcDeathAnimation() {}, onNpcHitModify() {}, onCombatHitRoll() {},
        onCustomEvent(name, handler) { if (name === 'npc-drops:chance') handler({ npc: f.boss, rules }); },
        onNpcDeath(handler) { handler({ npc: f.boss }); },
    });
    assert.equal(f.player.getAttribute('whisperer:awakened-kills'), 1);
    assert.equal(f.player.getAttribute('whisperer:kills') ?? 0, 0);
    assert.deepEqual(awarded, ['Whispered']);
    assert.equal(rules[0].multiplier, 3);
    Common.init({ core, emitCustomEvent() { }, removeNpc() { } });
});
test('an awakened fight starts with her awakened levels over her own bonuses', t => {
    const h = recordBoard(), session = new Site.Session(h.player);
    t.after(() => session.end());
    session.awakened = true;
    session.start();
    const boss = session.fight.boss;
    assert.equal(boss.getMaxLevel(core.Skill.ATTACK), Common.data.awakened.stats[0]);
    assert.equal(boss.getDefenceBonus(1), 300, 'her slash defence, not the 0 of a levels-only override');
    assert.equal(boss.getCombatXpMultiplier(), 2.5, 'the combat XP formula on her 2,700 hitpoints and bonuses');
});
test('the awakened enrage keeps her own bonuses under the awakened levels', () => {
    const f = fixture();
    f.session.awakened = true;
    f.boss.setCombatOverride({ stats: Common.awakenedStats(Common.data.awakened) });
    f.boss.setMaxHitpoints(Common.data.awakened.hitpoints);
    f.boss.setHitpoints(Common.data.awakened.hitpoints);
    const fight = f.session.fight = new Fight(f.session, f.boss);
    f.boss.__whispererFight = fight;
    f.boss.showHitsplat = () => {};
    assert.equal(f.boss.getCombatXpMultiplier(), 2.5, 'the formula on her 2,700 hitpoints');
    const event = { npc: f.boss, preventDeath: false };
    beforeDeath(event);
    assert.equal(event.preventDeath, true);
    assert.equal(f.boss.getHitpoints(), Common.data.awakened.enrageHitpoints);
    assert.equal(f.boss.getMaxHitpoints(), Common.data.awakened.hitpoints);
    assert.equal(f.boss.getMaxLevel(core.Skill.ATTACK), Common.data.awakened.stats[0]);
    assert.equal(f.boss.getDefenceBonus(1), 300, 'her slash defence, not the 0 of a levels-only override');
    // The enrage keeps the bonus of her full 2,700 hitpoints; the formula on its 250 would give
    // 1.625, and without her bonuses it gives 1.
    assert.equal(f.boss.getCombatXpMultiplier(), 2.5);
});
test('captures 3281/3285: realm changes fade out, jump a tick later, and fade in with script 1834 three ticks later', t => {
    const f=fixture(), scripts=[], sounds=[], varbits=[];
    f.player.getPacketSender=()=>new Proxy({}, {get:(_,name)=>(...args)=>{
        if(name==='sendClientScript')scripts.push(args);
        if(name==='sendSoundEffect')sounds.push(args[0]);
        if(name==='sendVarbit')varbits.push(args);
        return undefined;
    }});
    const queued=[]; t.mock.method(Common,'later',(ticks,action)=>queued.push([ticks,action]));
    assert.equal(f.fight.switchRealm(true),true);
    assert.equal(f.fight.shadow,false,'still in the normal realm on the click tick');
    assert.deepEqual(scripts,[[1833,0,255,0,0,20]]);
    assert.ok(sounds.includes(3963));
    assert.ok(varbits.some(([id,value])=>id===Common.data.sanity.visitedVarbit&&value===1));
    assert.deepEqual(queued.map(([ticks])=>ticks),[1]);
    queued.shift()[1]();
    assert.equal(f.fight.shadow,true);
    assert.deepEqual(scripts.at(-1),[1833,0,0,0,255,20]);
    assert.deepEqual(queued.map(([ticks])=>ticks),[3]);
    queued.shift()[1]();
    assert.deepEqual(scripts.at(-1),[1834]);
});
test('captures 3285 20989/20990: screech sanity drains at blast +1 with its 71 splat and hitpoints land at +2 with the columns', t => {
    const f=fixture(), splats=[], lands=[];
    f.player.showHitsplat=(...args)=>splats.push(args);
    t.mock.method(Common,'landNow',fight=>lands.push(fight));
    startSpecial(f.fight,'screech');
    f.player.moveTo(new core.Location(2656,6379,0));
    const special=f.fight.special;
    for(let age=0;!special.pendingBlast&&age<40;age++)Specials.process(f.fight);
    assert.ok(special.pendingBlast,'a blast was cast');
    Specials.process(f.fight);
    assert.equal(f.fight.sanity,55);
    assert.deepEqual(splats,[[45,{mine:71,others:71},false]]);
    assert.equal(f.player.getHitpoints(),99,'hitpoints wait for the blast +2');
    Specials.process(f.fight);
    assert.equal(lands.length,1,'the player hit is landed on +2, with the column hits');
    assert.ok(f.fight.special.columns.every(c=>c.npc.getTickHits().length===1));
    f.apply();
    assert.equal(f.player.getHitpoints(),54);
});
test('captures 3285 20938-20943: seed stomps use the realm light/dark ids and a dark seed lands on the stomp tick', t => {
    for(const [shadow,light,dark] of [[false,2460,2461],[true,2463,2464]]){
        const f=recordingFixture(), lands=[];
        t.mock.method(Common,'landNow',fight=>lands.push(fight));
        startSpecial(f.fight,'seeds');
        if(shadow)f.fight.setShadow(true);
        const seeds=f.fight.special.seeds, lightSeed=seeds.find(s=>s.light);
        assert.ok(seeds.filter(s=>s.light).length>1,'another light seed remains, so this is a stomp');
        f.player.moveTo(new core.Location(lightSeed.x,lightSeed.y,0));
        Specials.process(f.fight);
        assert.equal(f.graphics.filter(([id])=>id===light).length,1);
        const darkSeed=seeds.find(s=>!s.light);
        f.player.moveTo(new core.Location(darkSeed.x,darkSeed.y,0));
        Specials.process(f.fight);
        assert.equal(f.graphics.filter(([id])=>id===dark).length,1);
        assert.equal(lands.length,1,'the dark seed damage lands now');
        Specials.clear(f.fight);
    }
});
test('capture 3281 2668: a perfect seed ending gains sanity with its 72 splat', () => {
    const f=fixture(), splats=[];
    f.player.showHitsplat=(...args)=>splats.push(args);
    startSpecial(f.fight,'seeds');
    f.fight.sanity=70;
    const seeds=f.fight.special.seeds, last=seeds.find(s=>s.light);
    for(const seed of seeds)if(seed.light&&seed!==last)seed.active=false;
    f.player.moveTo(new core.Location(last.x,last.y,0));
    Specials.process(f.fight);
    assert.equal(f.fight.sanity,85);
    assert.deepEqual(splats,[[15,{mine:72,others:72},false]]);
});
test('captures 3285 20966/1703 15857: a sanity loss shows its 71 splat before the hitpoints splat', () => {
    const f=fixture();
    Common.damage(f.fight,20,20);
    f.apply();
    const hits=f.player.getTickHits().map(hit=>[hit.getSplatType(true)??16,hit.getDamage(),hit.getHealthLost()]);
    assert.deepEqual(hits,[[71,20,0],[16,20,20]]);
    assert.equal(f.fight.sanity,80);
    assert.equal(f.player.getHitpoints(),79);
});
test('capture 3285 20976/20981: columns hide the default hitpoints bar and register the blocking 47577 safespot in both realms', () => {
    const f=recordingFixture();
    startSpecial(f.fight,'screech');
    const offset=Common.data.site.realmOffset;
    const safes=()=>core.World.getObjects().filter(o=>o.getPrivateArea()===f.session.area&&o.getId()===Common.data.objects.screechSafe);
    assert.equal(safes().length,16);
    for(const column of f.fight.special.columns){
        assert.equal(column.npc.isHealthBarVisible(),false);
        assert.equal(core.RegionManager.blocked(new core.Location(column.materialX,column.y,0),f.session.area),true);
        assert.equal(core.RegionManager.blocked(new core.Location(column.materialX-offset,column.y,0),f.session.area),true);
    }
    Specials.clear(f.fight);
    assert.equal(safes().length,0);
});
test('captures 3281/3285: the screech rolls one 60, one to four 40s and the rest 20 hitpoint columns', t => {
    t.mock.method(Math,'random',()=>0.999);
    const f=fixture();
    startSpecial(f.fight,'screech');
    const hp=f.fight.special.columns.map(c=>c.hp).sort((a,b)=>a-b);
    assert.deepEqual(hp,[20,20,20,40,40,40,40,60]);
});
test('capture 3281 2919: shadow souls take their chant set colours and lose them back in the normal realm', () => {
    const f=recordingFixture();
    startSpecial(f.fight,'souls');
    const souls=f.fight.special.souls, table=Common.data.soulRecolours;
    assert.ok(souls.every(s=>!s.npc.getTypeCustomisationForUpdate()?.recolours));
    f.fight.setShadow(true);
    for(const soul of souls){
        const custom=soul.npc.getTypeCustomisationForUpdate();
        if(soul.group===0)assert.equal(custom?.recolours,undefined,'Vita keeps the cache colours');
        else assert.deepEqual(custom.recolours,table.sources.map((from,index)=>({from,to:table.groups[soul.group][index]})));
    }
    f.fight.setShadow(false);
    for(const soul of souls.filter(s=>s.group!==0))
        assert.equal(soul.npc.getTypeCustomisationForUpdate()?.recolours,undefined);
});
test('ordinary-world run: a screech ending holds 6 ticks: 10254 at +1, varbit and fade at +5, bind at +7', t => {
    for (const inShadow of [true, false]) {
        const f=fixture(), scripts=[], varbits=[], sounds=[], projectiles=[], animations=[];
        t.mock.method(f.boss,'performAnimation',a=>animations.push([f.fight.tick,a.getId()]));
        f.player.getPacketSender=()=>new Proxy({}, {get:(_,name)=>(...args)=>{
            if(name==='sendClientScript')scripts.push([f.fight.tick,...args]);
            if(name==='sendVarbit')varbits.push([f.fight.tick,...args]);
            if(name==='sendSoundEffect')sounds.push([f.fight.tick,args[0]]);
            if(name==='sendProjectile')projectiles.push([f.fight.tick,args[4]]);
            return undefined;
        }});
        Specials.start(f.fight,'screech');
        for(let i=0;i<5;i++)Specials.process(f.fight);
        if(inShadow) f.fight.setShadow(true);
        f.session.visited=true; // the player switched realms during the special (click sets 15065)
        while(f.fight.special)Specials.process(f.fight);
        const at={scripts:scripts.length,varbits:varbits.length,sounds:sounds.length,projectiles:projectiles.length,animations:animations.length};
        for(let i=0;i<7;i++)f.fight.process();
        assert.deepEqual(animations.slice(at.animations).filter(([,id])=>id===10254),[[1,10254],[7,10254]],'+1 ends the screech pose, +7 is the bind cast');
        assert.ok(varbits.slice(at.varbits).some(([tick,id,value])=>tick===5&&id===15065&&value===0));
        const fades=scripts.slice(at.scripts).filter(([,id])=>id===1833).map(([tick,,,alpha])=>[tick,alpha]);
        assert.deepEqual(fades,inShadow?[[5,255],[6,0]]:[],'only a player still in the Shadow Realm fades');
        assert.equal(sounds.slice(at.sounds).some(([tick,id])=>tick===5&&id===3963),inShadow);
        assert.equal(f.player.getLocation().getX(),2656);
        assert.deepEqual(projectiles.slice(at.projectiles),[[7,Common.data.projectiles.bind]]);
    }
});
test('ordinary-world run: a manual switch back leaves 15065 until the special exit, which clears it', t => {
    const f=fixture(), varbits=[], queued=[];
    t.mock.method(Common,'later',(ticks,action)=>queued.push(action));
    f.player.getPacketSender=()=>new Proxy({}, {get:(_,name)=>(...args)=>{
        if(name==='sendVarbit')varbits.push(args);
        return undefined;
    }});
    f.session.visited=true;
    f.fight.shadow=true;
    f.player.moveTo(new core.Location(2400,6380,0));
    assert.equal(f.fight.switchRealm(false),true);
    queued.shift()();
    assert.equal(f.fight.shadow,false);
    assert.equal(f.player.getLocation().getX(),2656);
    assert.ok(!varbits.some(([id,value])=>id===15065&&value===0),'the manual switch leaves 15065 set');
    Specials.start(f.fight,'seeds');
    assert.ok(varbits.some(([id,value])=>id===15065&&value===0),'the next special start clears it');
    assert.equal(f.session.visited,false);
});
test('ordinary-world run 830/1182: the death animation tick freezes the duration and resets sanity', t => {
    const f=fixture(), varbits=[];
    f.player.getPacketSender=()=>new Proxy({}, {get:(_,name)=>(...args)=>{
        if(name==='sendVarbit')varbits.push(args);
        return undefined;
    }});
    const { onDeathAnimation } = require('../plugins/bosses/whisperer/Fight.Whisperer');
    let cycle=1370;
    t.mock.method(core.World,'getProcessCycle',()=>cycle);
    f.fight.startCycle=1000;
    f.fight.sanity=61;
    f.fight.enraged=true;
    f.boss.setHitpoints(0);
    beforeDeath({ npc: f.boss, preventDeath: false });
    assert.equal(f.fight.elapsedTicks,370,'the killing hit itself is not the duration');
    assert.equal(f.fight.sanity,61,'sanity stays until the death animation');
    cycle=1371;
    onDeathAnimation({ npc: f.boss });
    assert.equal(f.fight.elapsedTicks,371,'371 ticks * 0.6 s = 3:42');
    assert.equal(f.fight.sanity,100);
    assert.deepEqual(varbits.filter(([id])=>id===15064),[[15064,100]]);
});
test('ordinary-world run 341: the session end resets sanity to 100 before the overlay closes', () => {
    const f=fixture(), events=[];
    const sender=new Proxy({}, {get:(_,name)=>name==='getSubInterfaceAt'
        ? () => ({ groupId: Common.data.sanity.interface })
        : (...args)=>{
            if(name==='sendVarbit')events.push(['varbit',...args]);
            if(name==='closeSubInterface')events.push(['close',...args]);
            return sender;
        }});
    f.player.getPacketSender=()=>sender;
    const session=new Site.Session(f.player);
    session.fight={sanity:1,stop(){}};
    session.end();
    const reset=events.findIndex(([kind,id,value])=>kind==='varbit'&&id===15064&&value===100);
    const close=events.findIndex(([kind,id])=>kind==='close'&&id===Common.data.sanity.helper);
    assert.ok(reset>=0&&close>reset,'sanity 100 lands before closeSubInterface');
    assert.ok(!events.some(([kind,id])=>kind==='varbit'&&id===15162),'no dt2_lassar_in_shadow_realm varbit');
});
test('ordinary-world run 253: Mors partial reward is a 50 hit without the player as source (splat 17)', () => {
    const f=fixture(), hits=[];
    const queue=f.boss.getCombat().getHitQueue(), add=queue.addPendingDamage.bind(queue);
    queue.addPendingDamage=list=>{for(const hit of list)hits.push([hit.getDamage(),hit.getSource()??null]);return add(list);};
    Specials.start(f.fight,'souls');
    for(let age=1;age<=4;age++)Specials.process(f.fight);
    for(const soul of f.fight.special.souls.filter(s=>s.group===3)){soul.npc.setHitpoints(0);Specials.soulDied(f.fight,soul.npc);}
    while(f.fight.special)Specials.process(f.fight);
    for(let tick=0;tick<3;tick++)f.fight.process();
    assert.deepEqual(hits,[[50,null]]);
});
test('binding flight: 2 tiles is 220 cycles, and awakened casts 140 with pursuit at +3 and a +1 counter volley', t => {
    for(const [dx,dy,cycles,impact] of [[2,2,220,8],[-2,-2,220,8]]) {
        const f=fixture(),packets=[];
        f.boss.moveTo(new core.Location(2655,6368,0));
        f.player.moveTo(new core.Location(2656+dx,6369+dy,0));
        const sender=f.player.getPacketSender();
        f.player.getPacketSender=()=>new Proxy(sender,{get:(target,key)=>key==='sendProjectile'?(...args)=>packets.push(args):target[key]});
        f.fight.bind();
        assert.equal(packets[0][3],cycles,`initial offset ${dx},${dy}`);
        for(let tick=1;tick<impact;tick++)f.fight.process();
        assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),false);
        f.fight.process();
        assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),true);
        f.fight.stop();
    }
    const f=fixture(),packets=[],steps=[];
    f.session.awakened=true;
    f.fight.awakened=Common.data.awakened;
    f.boss.moveTo(new core.Location(2655,6368,0));
    f.player.moveTo(new core.Location(2659,6372,0));
    const sender=f.player.getPacketSender();
    f.player.getPacketSender=()=>new Proxy(sender,{get:(target,key)=>key==='sendProjectile'?(...args)=>packets.push(args):target[key]});
    t.mock.method(f.boss.getMovementQueue(),'addStep',()=>steps.push(f.fight.tick));
    f.fight.bind();
    assert.equal(packets[0][3],140,'awakened binds fly 140 cycles');
    for(let i=0;i<4;i++)f.fight.process();
    assert.deepEqual(steps,[2,3,4],'the awakened pursuit first prepares at +2, walking at +3');
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),false,'140 cycles lands at +5');
    f.fight.process();
    assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE),true);
    counterCast(f);
    passTicks(f,5);
    assert.equal(f.boss.getNpcTransformationId(),Common.data.npcs.boss);
    f.fight.process();
    assert.equal(f.fight.attacks,1,'a countered bind shoots again two ticks after the revert');
    f.fight.stop();
});

/** Runs a chant to its result with the given sets (0 Vita, 1 Oratio, 2 Sanitas, 3 Mors) finished. */
function chantWith(groups) {
    const f=recordingFixture(), seen=chantEffects(f);
    Specials.start(f.fight,'souls');
    for(let age=1;age<=4;age++)Specials.process(f.fight);
    for(const soul of f.fight.special.souls.filter(s=>groups.includes(s.group))){soul.npc.setHitpoints(0);Specials.soulDied(f.fight,soul.npc);}
    while(f.fight.special)Specials.process(f.fight);
    for(let tick=0;tick<3;tick++)f.fight.process();
    return [seen.player.length,seen.boss.filter(([,id])=>id!==177).length];
}

test('a partial chant shows its impact on whom it affects: the player for Vita, Oratio or Sanitas, her for Mors', () => {
    assert.deepEqual(chantWith([3]),[0,1]);
    assert.deepEqual(chantWith([2]),[1,0]);
    assert.deepEqual(chantWith([0,3]),[1,1]);
});

test('volleys come every ten ticks, every eight once two specials are done', () => {
    for(const [completed,cycle] of [[0,10],[1,10],[2,8],[3,8]]){
        const f=fixture();
        f.fight.completed=completed;
        f.fight.volley();
        assert.equal(f.fight.nextAttack-f.fight.tick,cycle);
    }
});

test('a tentacle wave aims at the tile of the tick before', () => {
    const f=fixture();
    f.fight.stoodBefore=new core.Location(2656,6378,0);
    f.player.moveTo(new core.Location(2658,6378,0));
    f.fight.spawnTentacles();
    assert.ok(f.fight.tentacles.length>0);
    assert.ok(f.fight.tentacles.every(t=>Math.abs(t.x-2656)%4===0 && Math.abs(t.y-6378)%4===0));
});

test('she cannot be attacked from the enrage heal until the pull, then only by Attack', () => {
    const f=fixture();
    beforeDeath({npc:f.boss,preventDeath:false});
    assert.equal(f.boss.isUntargetable(),true);
    assert.equal(f.boss.getEnabledOps(),0);
    for(let tick=0;tick<5;tick++)f.fight.process();
    assert.equal(f.boss.isUntargetable(),false);
    assert.equal(f.boss.getEnabledOps(),2);
});

test('the first volley after a melee is four ticks on, the next melee five', () => {
    const f=fixture();
    f.fight.tick=20;
    f.fight.melee();
    assert.deepEqual([f.fight.nextAttack,f.fight.meleeReadyAt],[24,25]);
});

test('the Perfect Whisperer failure names the screech or the tentacles at once, anything else a tick later', t => {
    const told=[], waiting=[];
    t.mock.method(Common,'later',(ticks,action)=>waiting.push([ticks,action]));
    Common.init({core,emitCustomEvent(name,payload){if(name==='combat-achievements:failed')told.push(payload.reason);},removeNpc(){}});
    t.after(()=>Common.init({core,emitCustomEvent(){},removeNpc(){}}));
    const first=fixture();
    Common.failPerfect(first.fight,'screech');
    Common.failPerfect(first.fight,'tentacles');
    assert.deepEqual(told,["You took damage from the Whisperer's screech."],'told once a fight');
    const second=fixture();
    Common.failPerfect(second.fight);
    assert.equal(told.length,1);
    assert.equal(waiting.length,1);
    waiting[0][1]();
    assert.equal(told[1],'You took avoidable damage from the Whisperer.');
});

test('the leeches send 15066 while the special can still be perfect', () => {
    const f=recordingFixture(), sent=[];
    const sender=f.player.getPacketSender();
    f.player.getPacketSender=()=>new Proxy(sender,{get:(target,key)=>key==='sendVarbit'?(id,value)=>{if(id===15066)sent.push(value);return target;}:target[key]});
    startSpecial(f.fight,'seeds');
    assert.deepEqual(sent,[1]);
    const dark=f.fight.special.seeds.find(s=>!s.light);
    f.player.moveTo(new core.Location(dark.x,dark.y,0));
    Specials.process(f.fight);
    assert.deepEqual(sent,[1,0]);
});

test('a chant holds her stance, plays its two sounds and hides her health bar behind the timer', () => {
    const f=recordingFixture(), stances=[];
    f.boss.setBaseAnimations=value=>stances.push(value?.idle??null);
    Specials.start(f.fight,'souls');
    for(let age=1;age<=8;age++)Specials.process(f.fight);
    assert.deepEqual(stances,[10257]);
    assert.ok(f.sounds.some(([id])=>id===7412) && f.sounds.some(([id])=>id===7406));
    assert.equal(f.boss.isHealthBarVisible(),false);
    while(f.fight.special)Specials.process(f.fight);
    for(let tick=0;tick<8;tick++)f.fight.process();
    assert.equal(stances.at(-1),null);
});


test('a freeze cast in the first three ticks of a bind does nothing, and the next one still works', () => {
    const f = fixture();
    f.fight.bind();
    f.fight.nextAttack = Infinity;
    passTicks(f, 1);
    counterCast(f);
    passTicks(f, 2);
    assert.equal(f.boss.getTimers().has(core.TimerKey.FREEZE), false);
    counterCast(f);
    passTicks(f, 4);
    assert.ok(f.fight.boundUntil > f.fight.tick);
    passTicks(f, 1);
    assert.equal(f.fight.boundUntil, 0);
});

test('a chase melee releases the player; in the hold she changes back three ticks on, after it at once', () => {
    for (const [ticks, revert, special] of [[9, 3, 3], [13, 0, 1]]) {
        const f = fixture();
        f.boss.moveTo(new core.Location(2655, 6368, 0));
        f.player.moveTo(new core.Location(2656, 6375, 0));
        f.fight.bind();
        f.fight.nextAttack = Infinity;
        passTicks(f, ticks);
        f.player.moveTo(new core.Location(2656, 6371, 0));
        f.fight.melee();
        const at = f.fight.tick;
        // Nothing runs the player's timers here: only a hold still running is there to cancel.
        assert.equal(f.player.getTimers().has(core.TimerKey.FREEZE), !revert);
        assert.equal(f.fight.specialAt, at + special);
        assert.equal(f.boss.getNpcTransformationId(), revert ? 12205 : 12204);
        passTicks(f, revert);
        assert.equal(f.boss.getNpcTransformationId(), 12204);
    }
});

test('an enraged melee is followed by a shot three ticks on', () => {
    const f = fixture();
    f.fight.enraged = true;
    f.fight.melee();
    assert.equal(f.fight.nextAttack, f.fight.tick + 2);
});

test('a volley fired in full still raises its tentacles after she reaches 0, and standing ones stay', t => {
    const f = fixture();
    const spawned = [];
    t.mock.method(f.fight, 'spawnTentacles', single => spawned.push(single));
    t.mock.method(f.fight, 'impact', () => {});
    f.fight.volley();
    passTicks(f, 3);
    f.fight.tentacles.push({ npc: f.boss, x: 0, y: 0, targetX: 0, targetY: 0, spawned: f.fight.tick, wave: {} });
    t.mock.method(f.fight, 'processTentacles', () => {});
    beforeDeath({ npc: f.boss });
    assert.equal(f.fight.tentacles.length, 1);
    passTicks(f, 3);
    assert.deepEqual(spawned, [false]);
});

test('the awakened "+" is two rows of three and the "X" seven directions', t => {
    for (const [completed, random, expected] of [
        [4, .99, [[-1, -4], [-1, 4], [0, -4], [0, 4], [1, -4], [1, 4]]],
        [0, 0, [[0, -4], [4, -4], [4, 0], [4, 4], [0, 4], [-4, 4], [-4, 0]]],
    ]) {
        const f = fixture();
        f.fight.awakened = f.fight.variant = Common.data.awakened;
        f.fight.completed = completed;
        t.mock.method(Math, 'random', () => random);
        t.mock.method(f.fight, 'validTentacleTile', () => true);
        const p = f.player.getLocation();
        f.fight.spawnTentacles(false);
        const offsets = f.fight.tentacles.map(x => [x.x - p.getX(), x.y - p.getY()]);
        assert.deepEqual(offsets.map(String).sort(), expected.map(String).sort());
        Math.random.mock.restore();
    }
});

test('awakened volleys speed up after the fifth special and the shadow drain takes four prayer', t => {
    const f = fixture();
    f.fight.awakened = f.fight.variant = Common.data.awakened;
    for (const [completed, cycle] of [[2, 10], [4, 10], [5, 8]]) {
        f.fight.completed = completed;
        f.fight.volley();
        assert.equal(f.fight.nextAttack - f.fight.tick, cycle);
    }
    const skills = f.player.getSkillManager(), { Skill } = core;
    skills.setCurrentLevel(Skill.PRAYER, 50, true);
    f.fight.shadow = true;
    f.fight.session.startedAt = core.World.getProcessCycle();
    f.fight.sanityTick();
    assert.equal(skills.getCurrentLevel(Skill.PRAYER), 46);
});

test('awakened columns keep 80 and 100 on their spots and roll the other six', () => {
    for (let roll = 0; roll < 40; roll++) {
        const f = fixture();
        f.fight.awakened = f.fight.variant = Common.data.awakened;
        startSpecial(f.fight, 'screech');
        const health = f.fight.special.columns.map(c => c.npc.getHitpoints());
        const count = hp => health.filter(value => value === hp).length;
        assert.deepEqual([health[4], health[6]], [80, 100]);
        assert.deepEqual([count(80), count(100), count(60)], [1, 1, 1]);
        assert.ok(count(40) >= 1 && count(40) <= 3 && count(20) === 5 - count(40), String(health));
        Specials.clear(f.fight);
    }
});

test('the screech comes a tick sooner for a player within seven tiles of her centre', t => {
    for (const [dy, lead] of [[7, 1], [8, 0]]) {
        const f = fixture();
        startSpecial(f.fight, 'screech');
        const centre = core.Projectile.centreOf(f.boss);
        f.player.moveTo(new core.Location(centre.getX(), centre.getY() + dy, 0));
        for (let i = 0; i < 40 && !f.fight.special.pendingBlast; i++) Specials.process(f.fight);
        assert.equal(f.fight.special.pendingBlast.lead, lead);
        assert.equal(f.fight.sanity, lead ? 55 : 100, 'from near, sanity goes on the blast tick itself');
        Specials.process(f.fight);
        assert.equal(f.fight.sanity, 55, 'from farther, a tick after it');
        Specials.clear(f.fight);
    }
});

test('awakened: each set left alive works for her', t => {
    const f = fixture(), damage = [];
    f.fight.awakened = f.fight.variant = Common.data.awakened;
    f.fight.boss.showHitsplat = () => {};
    f.boss.setMaxHitpoints(2700);
    f.boss.setHitpoints(1000);
    const skills = f.player.getSkillManager(), { Skill } = core;
    skills.setMaxLevels(Skill.PRAYER, 99, false);
    skills.setCurrentLevel(Skill.PRAYER, 73, true);
    t.mock.method(Common, 'damage', (fight, amount, sanity = 0) => damage.push([amount, sanity]));
    startSpecial(f.fight, 'souls');
    for (let i = 0; i < 80 && f.fight.special; i++) Specials.process(f.fight);
    passTicks(f, 3);
    assert.deepEqual(damage, [[35, 35], [75, 0]]);
    assert.equal(skills.getCurrentLevel(Skill.PRAYER), 33);
    assert.equal(f.boss.getHitpoints(), 1100);
});

test('every enraged tentacle shot brings its tentacles, a blocked direction passing to the next, each facing its strike', t => {
    const f=fixture(), faced=[];
    f.fight.enraged=true;
    f.fight.enragedFrom=0;
    f.player.moveTo(new core.Location(2656,6378,0));
    let calls=0;
    t.mock.method(f.fight,'validTentacleTile',()=>calls++>=3);
    const spawn=f.session.spawn.bind(f.session);
    t.mock.method(f.session,'spawn',(...args)=>{const npc=spawn(...args);npc.faceTile=tile=>faced.push([tile.getX(),tile.getY()]);return npc;});
    f.fight.spawnTentacles(true);
    assert.ok(f.fight.tentacles.length>0);
    assert.equal(f.fight.tentacles.length,faced.length);
    assert.deepEqual(faced,f.fight.tentacles.map(tentacle=>[tentacle.targetX,tentacle.targetY]));
});

test('seeds and covers leave live\'s invisible locs, a fallen column its own until the special ends', t => {
    const f=fixture(), added=[], removed=[];
    t.mock.method(core.ObjectManager,'register',object=>added.push(object.getId()));
    t.mock.method(core.ObjectManager,'deregister',object=>removed.push(object.getId()));
    startSpecial(f.fight,'screech');
    const columns=f.fight.special.columns;
    added.length=0;
    columns[0].active=false;
    columns[0].removeAt=f.fight.special.age+1;
    Specials.process(f.fight);
    assert.deepEqual(added,[32545,32545]);
    added.length=0;
    Specials.clear(f.fight);
    assert.deepEqual([...new Set(added)],[29733]);
    assert.equal(added.length,columns.length*2);
    assert.deepEqual(removed.filter(id=>id===47577),[]);
});

/** A fight at zero sanity, and the zero-sanity hits it deals over `ticks` more ticks as [tick, damage]. */
function darkness(t) {
    const f = fixture(), hits = [];
    let cycle = 1000;
    t.mock.method(core.World, 'getProcessCycle', () => cycle);
    t.mock.method(Common, 'damage', (fight, amount) => hits.push([cycle - 1000, amount]));
    t.mock.method(Common, 'landNow', () => {});
    t.mock.method(Common, 'meleeDamage', () => {});
    f.session.startedAt = 1000;
    f.fight.nextAttack = Infinity;
    const run = ticks => { for (let i = 0; i < ticks; i++) { cycle++; f.fight.process(); } };
    return { ...f, hits, run, at: () => cycle - 1000 };
}

test('zero sanity keeps hitting through a melee', t => {
    const f = darkness(t);
    f.fight.changeSanity(-100);
    f.run(4);
    f.fight.melee();
    f.run(4);
    assert.deepEqual(f.hits, [[3, 10], [5, 20], [7, 30]]);
});

test('zero sanity keeps hitting through the enrage', t => {
    const f = darkness(t);
    f.fight.changeSanity(-100);
    f.run(2);
    beforeDeath({ npc: f.boss, preventDeath: false });
    f.run(4);
    assert.deepEqual(f.hits, [[3, 10], [5, 20]]);
});

test('reaching zero sanity again starts one ramp over, not a second beside it', t => {
    const f = darkness(t);
    f.fight.changeSanity(-100);
    f.run(1);
    f.fight.changeSanity(15);
    f.run(1);
    f.fight.changeSanity(-15);
    f.run(7);
    assert.deepEqual(f.hits, [[5, 10], [7, 20], [9, 30]]);
});

/** The fight's client scripts, with what it schedules for later held back. */
function fades(t) {
    const f = fixture(), scripts = [], queued = [];
    f.player.getPacketSender = () => new Proxy({}, { get: (_, key) => (...args) => {
        if (key === 'sendClientScript') scripts.push(args);
        return undefined;
    } });
    t.mock.method(Common, 'later', (ticks, action) => queued.push(action));
    const fadesIn = () => scripts.filter(([id, , , , opacity]) => id === 1833 && opacity === 255).length;
    const fadesOut = () => scripts.filter(([id, , opacity]) => id === 1833 && opacity === 255).length;
    return { ...f, scripts, queued, fadesIn, fadesOut };
}

test('the enrage drops a switch out of the Shadow Realm still waiting, and fades back in', t => {
    const f = fades(t);
    f.fight.setShadow(true);
    assert.equal(f.fight.switchRealm(false), true);
    beforeDeath({ npc: f.boss, preventDeath: false });
    for (const action of f.queued.splice(0)) action();
    assert.equal(f.fight.shadow, true, 'she is fought where she was beaten down');
    assert.equal(f.player.getLocation().getX(), 2400);
    assert.deepEqual([f.fadesOut(), f.fadesIn()], [1, 1]);
});

test('the enrage on the tick a special would move the player back gives the screen back', t => {
    const f = fades(t);
    f.fight.setShadow(true);
    startSpecial(f.fight, 'seeds');
    for (let i = 0; i < 40 && !f.fight.special.active; i++) Specials.process(f.fight);
    f.fight.special.left = 0;
    for (let i = 0; i < 10 && !f.fadesOut(); i++) f.fight.process();
    assert.deepEqual([f.fadesOut(), f.fadesIn()], [1, 0], 'faded out, the move a tick away');
    beforeDeath({ npc: f.boss, preventDeath: false });
    assert.deepEqual([f.fadesOut(), f.fadesIn()], [1, 1]);
    for (let i = 0; i < 10; i++) f.fight.process();
    assert.equal(f.fight.shadow, true);
    assert.equal(f.fadesIn(), 1);
});

test('the sanity HUD leaves the slot alone after a kill once something else is in it', t => {
    for (const [other, expected] of [[false, ['close', 'open']], [true, []]]) {
        const f = achievementFixture(t), sent = [], later = [];
        const { helper, interface: hud } = Common.data.sanity;
        let mounted = hud;
        t.mock.method(Common, 'later', (ticks, action) => later.push([ticks, action]));
        const sender = new Proxy({}, { get: (_, key) => {
            if (key === 'getSubInterfaceAt') return () => mounted === null ? undefined : { groupId: mounted };
            return (uid, id) => {
                if (uid === helper && key === 'closeSubInterface') { sent.push('close'); mounted = null; }
                if (uid === helper && key === 'sendSubInterface') { sent.push('open'); mounted = id; }
                return sender;
            };
        } });
        f.player.getPacketSender = () => sender;
        f.kill();
        if (other) mounted = 174; // the exit tentacle's fade
        for (const [ticks, action] of later.sort((a, b) => a[0] - b[0]))
            if (ticks <= Common.data.sanity.afterKill.reopen) action();
        assert.deepEqual(sent, expected);
    }
});
