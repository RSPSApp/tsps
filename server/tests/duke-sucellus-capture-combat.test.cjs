const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const Harness = require("./helpers/duke-sucellus.cjs");
const Hazards = require("../plugins/bosses/dukesucellus/Hazards.DukeSucellus");

before(Harness.initialize);

for(const style of ['melee','magic']) test(`Duke ${style} strike triggers one actual Elysian reaction`,t=>{
  const h=Harness.harness(t);h.enter();h.step(40);h.fight.wake();h.fight.nextAttack=Infinity;
  const graphics=[];
  h.p.getEquipment().set(h.core.Equipment.SHIELD_SLOT,new h.core.Item(h.core.ItemIdentifiers.ELYSIAN_SPIRIT_SHIELD));
  t.mock.method(h.p,'performGraphic',graphic=>{if(graphic.getId()===321)graphics.push(321);});
  t.mock.method(Math,'random',()=>.5);
  h.C.strike(h.fight,style,40);h.step();
  assert.equal(h.p.getHitpoints(),84,'one 25-percent reduction of the rolled 20');
  assert.deepEqual(graphics,[321]);
});

for(const terminal of ['stop','fell']) test(`Duke ${terminal} cancels strike retaliation as well as displayed damage`,t=>{
  const h=Harness.harness(t);h.enter();h.step(40);h.fight.wake();h.fight.nextAttack=Infinity;
  t.mock.method(Math,'random',()=>.999);
  h.p.setHasVengeance(true);
  h.p.getEquipment().set(h.core.Equipment.RING_SLOT,new h.core.Item(h.core.ItemIdentifiers.RING_OF_RECOIL));
  const boss=h.fight.boss,hp=boss.getHitpoints();
  h.C.strike(h.fight,'melee',40);
  h.fight[terminal]();h.step();boss.getCombat().getHitQueue().process(h.core.World.getProcessCycle());
  assert.equal(h.p.getHitpoints(),99);
  assert.equal(h.p.hasVengeanceReturn(),true,'a cancelled zero hit must not consume Vengeance');
  assert.equal(h.p.getAttribute(h.core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE),undefined);
  assert.equal(boss.getHitpoints(),hp);
});

test('a late Duke strike after stop cannot damage the player or consume retaliation',t=>{
  const h=Harness.harness(t);h.enter();h.step(40);h.fight.wake();h.fight.nextAttack=Infinity;
  h.p.setHasVengeance(true);h.fight.stop();
  t.mock.method(Math,'random',()=>.999);
  h.C.strike(h.fight,'melee',40);h.step();
  assert.equal(h.p.getHitpoints(),99);
  assert.equal(h.p.hasVengeanceReturn(),true);
});

test('protected Duke magic keeps its selected range and reflects only damage after Elysian reduction',t=>{
  const h=Harness.harness(t);h.enter();h.step(40);h.fight.wake();h.fight.nextAttack=Infinity;
  h.p.getPrayerActive()[h.core.PrayerHandler.PROTECT_FROM_MAGIC]=true;
  h.p.setHasVengeance(true);
  h.p.getEquipment().set(h.core.Equipment.SHIELD_SLOT,new h.core.Item(h.core.ItemIdentifiers.ELYSIAN_SPIRIT_SHIELD));
  h.p.getEquipment().set(h.core.Equipment.RING_SLOT,new h.core.Item(h.core.ItemIdentifiers.RING_OF_RECOIL));
  t.mock.method(Math,'random',()=>.5);
  const boss=h.fight.boss,hp=boss.getHitpoints(),rolled=Math.floor((h.C.data.normal.protectedMagic+1)*.5),taken=Math.floor(rolled*.75);
  h.C.strike(h.fight,'magic',h.C.data.normal.protectedMagic,{evenZero:true});h.step();
  boss.getCombat().getHitQueue().process(h.core.World.getProcessCycle());
  assert.ok(taken>0);assert.equal(h.p.getHitpoints(),99-taken);
  assert.equal(h.p.hasVengeanceReturn(),false);
  assert.equal(h.p.getAttribute(h.core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE),Math.floor(taken/10)+1);
  assert.equal(boss.getHitpoints(),hp-Math.floor(taken*.75)-Math.floor(taken/10)-1);
  assert.equal(h.fight.perfect,false);
});

test('Duke raw hazards retain their non-reflecting damage path',t=>{
  const h=Harness.harness(t);h.enter();h.step(40);h.fight.wake();h.fight.nextAttack=Infinity;
  h.p.setHasVengeance(true);
  h.p.getEquipment().set(h.core.Equipment.RING_SLOT,new h.core.Item(h.core.ItemIdentifiers.RING_OF_RECOIL));
  const boss=h.fight.boss,hp=boss.getHitpoints();
  h.C.hurt(h.fight,20,{min:20});h.step();boss.getCombat().getHitQueue().process(h.core.World.getProcessCycle());
  assert.equal(h.p.getHitpoints(),79);assert.equal(boss.getHitpoints(),hp);
  assert.equal(h.p.hasVengeanceReturn(),true);
  assert.equal(h.p.getAttribute(h.core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE),undefined);
});

test("gaze warning and successful avoidance use the rev 227+ colours and resolve four ticks later", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.move([3035, 6451]);
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  h.fight.gaze();
  assert.ok(h.messages.includes("<col=a53fff>Duke Sucellus turns his gaze upon you..."));
  const synths = () => h.packets.filter(([name]) => name === "sendSoundEffect").map(([, id]) => id);
  assert.ok(synths().includes(7215), "gaze start sound");
  h.step(3);
  assert.equal(h.spam.length, 0);
  h.step();
  assert.ok(h.spam.includes("<col=229628>You manage to avoid Duke Sucellus' gaze."));
  assert.ok(synths().includes(168), "gaze resolved sound");
  assert.equal(h.p.getHitpoints(), 99);
});

test("magic sends its delayed impact with the cast and applies the hit four ticks later", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.move([3039, 6440]);
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  const impacts = [], strikes = [];
  t.mock.method(h.p, "performGraphicInSlot", (slot, graphic) => impacts.push({ slot, graphic }));
  t.mock.method(h.C, "strike", (...args) => strikes.push({ tick: h.session.tick, args }));
  h.fight.auto();
  const projectile = h.packets.find(([name]) => name === "sendProjectile");
  assert.equal(projectile[4], 120, "projectile end cycle");
  assert.equal(projectile[6], 87.5, "projectile start height");
  assert.equal(projectile[7], 25, "projectile end height");
  assert.equal(projectile[9], 50, "projectile start cycle");
  assert.equal(impacts.length, 1, "the impact is scheduled at cast time");
  assert.equal(impacts[0].slot, 2);
  assert.equal(impacts[0].graphic.getId(), 2435);
  assert.equal(impacts[0].graphic.getDelay(), 120);
  h.step(3);
  assert.equal(strikes.length, 0);
  h.step();
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].args[1], "magic");
  assert.equal(impacts.length, 1, "the delayed impact is not re-sent when damage applies");
});

test("melee uses the seven front-row tile visuals without invented chip and main effects", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.move([3039, 6451]);
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  h.fight.auto();
  assert.equal(h.session.boss.getGraphic().getId(), 2439);
  const graphics = h.packets.filter(([name]) => name === "sendGraphic");
  assert.equal(graphics.length, 7);
  assert.deepEqual(graphics.map(([, graphic]) => graphic.getId()), [2440, 2441, 2442, 2443, 2442, 2441, 2440]);
  assert.deepEqual(graphics.map(([, , tile]) => h.C.source(h.session, tile)).sort((a, b) => a[0] - b[0]),
    Array.from({ length: 7 }, (_, offset) => [3036 + offset, 6451]));
});

test("prison eyes animate their original locs instead of replacing them with awake locs", (t) => {
  const h = Harness.harness(t);
  const session = h.enter();
  h.move([3039, 6437]);
  h.packets.length = 0;
  const placements = [];
  const place = session.place.bind(session);
  t.mock.method(session, "place", (...args) => { placements.push(args); return place(...args); });
  h.step(h.C.data.timing.eyeCycle);
  const animations = h.packets.filter(([name]) => name === "sendObjectAnimation");
  assert.ok(animations.length >= 2);
  const eyeIds = new Set(h.C.data.extremities.map((eye) => eye.id));
  assert.ok(animations.every(([, object]) => eyeIds.has(object.getId())));
  assert.ok(!placements.some(([id]) => h.C.data.extremities.some((eye) => id === eye.id + 3)));
});

test("a failed gaze shows its line and spotanim, then freezes and hurts a tick later (1751)", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.move([3039, 6451]);
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  t.mock.method(Math, "random", () => 0.5);
  const graphics = [];
  t.mock.method(h.p, "performGraphicInSlot", (slot, graphic) => graphics.push([slot, graphic.getId()]));
  h.fight.gaze();
  h.step(4);
  assert.ok(h.spam.includes("<col=ff3045>You failed to avoid Duke Sucellus' gaze."));
  assert.deepEqual(graphics, [[2, 369]]);
  assert.equal(h.p.getHitpoints(), 99);
  assert.equal(h.messages.includes("<col=ef1020>You have been frozen!</col>"), false);
  h.step();
  assert.ok(h.messages.includes("<col=ef1020>You have been frozen!</col>"));
  assert.ok(h.p.getTimers().has(h.core.TimerKey.FREEZE), "the failed gaze freezes the player");
  h.step();
  assert.ok(h.p.getHitpoints() < 99);
  assert.equal(h.C.data.normal.gaze, 101, "one quest hit of 70 is not the normal-mode maximum");
});

test("gas holder uses the captured visual phases and never hurts before the active phase", (t) => {
  const h = Harness.harness(t);
  const session = h.enter();
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  const spawned = [], damageTicks = [];
  const spawn = h.api.spawnNpc.bind(h.api);
  t.mock.method(h.api, "spawnNpc", (definition) => { const npc = spawn(definition); spawned.push(npc); return npc; });
  t.mock.method(h.C, "hurt", () => damageTicks.push(session.tick));
  h.move(h.C.data.vents[0]);
  t.mock.method(Math, "random", () => 0);
  h.fight.ignite(h.C.data.vents[0]);
  h.step(2);
  const vent = spawned[0];
  assert.deepEqual(h.C.source(session, vent.getLocation()), [3035, 6441], "the 3x3 holder origin surrounds the vent centre");
  assert.equal(vent.getGraphic().getId(), 2431);
  assert.equal(vent.getGraphic().getDelay(), 30);
  h.step();
  assert.deepEqual(damageTicks, []);
  h.step(2);
  assert.equal(vent.getGraphic().getId(), 2432);
  h.step(9);
  assert.equal(vent.getGraphic().getId(), 2433);
  assert.deepEqual(damageTicks, [4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  h.step(3);
  assert.equal(vent.__removed, undefined);
  h.step();
  assert.equal(vent.__removed, true);
});

test("waking swaps the extremities to their awake locs and frozen feedback uses its captured slots", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.packets.length = 0;
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  const animations = () => h.packets.filter(([name]) => name === "sendObjectAnimation");
  assert.deepEqual(animations().map(([, , animation]) => animation.getId()), new Array(6).fill(10186));
  const placed = [];
  t.mock.method(h.session, "place", (id) => placed.push(id));
  h.step();
  assert.deepEqual(placed, h.C.data.extremities.map((eye) => eye.id + 3), "1751/3285: locs 47547-47549 a tick after waking");
  const graphics = [];
  t.mock.method(h.p, "performGraphicInSlot", (slot, graphic) => graphics.push({ slot, id: graphic.getId(), height: graphic.getHeight(), delay: graphic.getDelay() }));
  h.fight.freeze(5, "eye");
  assert.ok(h.messages.includes("<col=ff3045>You've been frozen in place!"));
  assert.ok(h.packets.some(([name, id]) => name === "sendSoundEffect" && id === 7200));
  assert.ok(h.packets.some(([name, id]) => name === "sendSoundEffect" && id === 171));
  assert.deepEqual(graphics, [
    { slot: 4, id: 1575, height: 124, delay: 0 },
    { slot: 2, id: 369, height: 0, delay: 0 },
  ]);
});

test("gas visuals belong to private vent NPCs and are cleaned up when the encounter stops", (t) => {
  const h = Harness.harness(t);
  const session = h.enter();
  const spawned = [], removed = [];
  const spawn = h.api.spawnNpc.bind(h.api), remove = h.api.removeNpc.bind(h.api);
  t.mock.method(h.api, "spawnNpc", (definition) => { const npc = spawn(definition); spawned.push(npc); return npc; });
  t.mock.method(h.api, "removeNpc", (npc) => { removed.push(npc); return remove(npc); });
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  h.fight.ignite(h.C.data.vents[0]);
  h.step(2);
  assert.equal(spawned.length, 1);
  const vent = spawned[0];
  assert.equal(vent.getId(), 12198);
  assert.equal(vent.getOwner(), h.p);
  assert.equal(vent.getPrivateArea(), session.area);
  assert.ok(!h.packets.some(([name, graphic]) => name === "sendGraphic" && [2431, 2432, 2433].includes(graphic.getId())));
  h.fight.stop();
  assert.ok(removed.includes(vent));
});

test("the kill closes the extremities, plays its loot effect and music, and the respawn restores them (1751/91/3285)", (t) => {
  const h = Harness.harness(t);
  const session = h.enter();
  h.move([3035, 6451]);
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  h.step(2);
  const fight = h.fight, placed = [];
  const place = session.place.bind(session);
  t.mock.method(session, "place", (id, ...rest) => { placed.push(id); return place(id, ...rest); });
  h.packets.length = 0;
  const eyeAnimations = () => h.packets.filter(([name]) => name === "sendObjectAnimation").map(([, , animation]) => animation.getId());
  fight.fell();
  assert.deepEqual(eyeAnimations(), [], "the lethal hit's tick keeps the idle loop");
  h.step();
  assert.deepEqual(eyeAnimations(), new Array(6).fill(10190), "10190 with his death animation, the tick after the lethal hit");
  h.step();
  assert.deepEqual(eyeAnimations(), new Array(12).fill(10190), "10190 is sent on two ticks");
  assert.deepEqual(placed, []);
  h.step();
  assert.deepEqual(placed, h.C.data.extremities.map((eye) => eye.id + 6), "dead locs 47550-47552 two ticks after his death animation (72 of 72 kills)");
  h.step();
  fight.won(h.p);
  assert.ok(h.messages.includes("Fight duration: <col=ff0000>0:03.60</col> (new personal best)"), "six ticks from wake to the kill count message");
  const loot = h.packets.find(([name, graphic]) => name === "sendGraphic" && graphic.getId() === 85);
  assert.ok(loot, "spotanim 85 on the loot tile");
  assert.equal(loot[1].getHeight(), 16);
  assert.deepEqual(h.C.source(session, loot[2]), [3039, 6451]);
  assert.ok(h.packets.some(([name, id]) => name === "sendSong" && id === 759), "Prison Break at the kill");
  placed.length = 0;
  h.packets.length = 0;
  h.step(24 - 4);
  assert.notEqual(h.fight, fight, "asleep again 23 ticks after his death animation, 24 after the lethal hit (67 of 67 respawns)");
  assert.deepEqual(placed.filter((id) => h.C.data.extremities.some((eye) => eye.id === id)), h.C.data.extremities.map((eye) => eye.id));
  assert.equal(session.boss.getAnimation()?.getId(), 10182);
  assert.ok(h.packets.some(([name, id]) => name === "sendSong" && id === 763), "Eye See You again at respawn");
  const shows = h.emitted.filter(([name, event]) => name === "boss-hud:show" && event.npcId === 12167);
  assert.deepEqual(shows.at(-1)[1].maximum, 200, "the HUD shows the sleeping poison meter");
});

test("combat sends its recorded sounds: magic impact, gas spit and the slam area sound", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  h.move([3039, 6440]);
  h.fight.auto();
  assert.ok(h.packets.some(([name, id, , delay]) => name === "sendSoundEffect" && id === 7197 && delay === 120));
  h.move([3039, 6451]);
  h.fight.auto();
  const slam = h.packets.find(([name, id]) => name === "sendAreaSound" && id === 2707);
  assert.ok(slam, "melee slam area sound");
  assert.equal(slam[7], 10, "radius");
  const row = h.session.tile([3039, 6452]);
  assert.deepEqual(slam.slice(2, 4), [row.getX(), row.getY()], "1751/1827/1703: on the boss row, not the slam row");
  h.fight.gas();
  assert.ok(h.packets.some(([name, id]) => name === "sendSoundEffect" && id === 5002));
  h.step(2);
  assert.ok(h.packets.some(([name, id, , , , , , radius]) => name === "sendAreaSound" && id === 2041 && radius === 3), "vent spawn");
});

test("the extremities' idle loop goes out on every tick from the one after waking until the kill (555, 3285)", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.packets.length = 0;
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  const ids = () => h.packets.filter(([name]) => name === "sendObjectAnimation").map(([, , animation]) => animation.getId());
  assert.deepEqual(ids(), new Array(6).fill(10186), "the wake tick sends the wake animation only");
  for (let tick = 1; tick <= 3; tick++) {
    h.packets.length = 0;
    h.step();
    assert.deepEqual(ids(), new Array(6).fill(10185), `idle on tick ${tick} after waking`);
  }
  h.packets.length = 0;
  h.fight.fell();
  h.step();
  assert.deepEqual(ids(), new Array(6).fill(10190), "his death animation's tick sends the closing animation and no idle");
});

test("the lethal hit's tick has the idle loop, his death animation's tick only the closing one (91, 555, 1751, 1827, 3285: 72 of 72)", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  h.step();
  const ids = () => h.packets.filter(([name]) => name === "sendObjectAnimation").map(([, , animation]) => animation.getId());
  // The world runs the session task before the hit queue: the idle goes out, then the lethal hit lands.
  h.packets.length = 0;
  h.step();
  h.fight.boss.setHitpoints(0);
  assert.equal(h.fight.over, true, "the death hook ran with the lethal hit");
  assert.deepEqual(ids(), new Array(6).fill(10185), "the lethal hit's tick: the idle loop only");
  h.packets.length = 0;
  h.step();
  assert.deepEqual(ids(), new Array(6).fill(10190), "the death animation's tick: the closing animation only");
});

test("he plays one positioned hit sound on his own tile on every tick the player's hit lands (5 captures, 657 of 657 hit ticks)", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  const areaSounds = () => h.packets.filter(([name, id]) => name === "sendAreaSound" && id === 7181);
  h.packets.length = 0;
  for (let hit = 0; hit < 3; hit++)
    h.dispatch("onCombatHitResolved", { attacker: h.p, target: h.fight.boss, hit: {} });
  assert.equal(areaSounds().length, 1, "a scythe's three hits on one tick make one sound");
  const tile = h.session.tile([3039, 6455, 0]);
  assert.deepEqual(areaSounds()[0].slice(2), [tile.getX(), tile.getY(), tile.getZ(), 1, 0, 9]);
  h.step();
  h.dispatch("onCombatHitResolved", { attacker: h.p, target: h.fight.boss, hit: {} });
  assert.equal(areaSounds().length, 2, "the next tick's hit sounds again");
  h.packets.length = 0;
  h.step();
  h.dispatch("onCombatHitResolved", { attacker: {}, target: h.fight.boss, hit: {} });
  assert.equal(areaSounds().length, 0, "only the fighting player's hits make it");
});

test("a splash on him makes no hit sound, an accurate spell does (the engine's rule, rsprox 226/01696)", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  const { CombatType } = h.core;
  const spell = (accurate) => ({ getCombatType: () => CombatType.MAGIC, isAccurate: () => accurate });
  const areaSounds = () => h.packets.filter(([name, id]) => name === "sendAreaSound" && id === 7181).length;
  h.packets.length = 0;
  h.dispatch("onCombatHitResolved", { attacker: h.p, target: h.fight.boss, hit: spell(false) });
  assert.equal(areaSounds(), 0, "splash");
  h.dispatch("onCombatHitResolved", { attacker: h.p, target: h.fight.boss, hit: spell(true) });
  assert.equal(areaSounds(), 1, "a spell that lands, even for 0");
});

test("the kill count, duration, drop and music come four ticks after the death animation (73 of 73 captured kills)", () => {
  assert.equal(Harness.core.NpcDefinition.forId(12191).getDeathTicks(), 4);
});

/** The first tick, counted from `from`, of each room clock: eye rouse, icefall warning, icefall impact, vents. */
function firstClockTicks(h, session, from, ticks) {
  const count = (pick) => h.packets.filter(pick).length;
  const seen = {
    eye: () => count(([name, , animation]) => name === "sendObjectAnimation" && [10187, 10188, 10189].includes(animation.getId())),
    warning: () => count(([name, graphic]) => name === "sendGraphic" && graphic.getId() === 1447),
    impact: () => count(([name, graphic]) => name === "sendGraphic" && graphic.getId() === 538),
    vent: () => [...session.passive].filter((npc) => npc.getId() === 12198).length,
  };
  h.packets.length = 0;
  const first = { eye: null, warning: null, impact: null, vent: null };
  while (session.tick - from < ticks) {
    h.step();
    for (const key of Object.keys(first))
      if (first[key] === null && seen[key]() > 0) first[key] = session.tick - from;
  }
  return first;
}

test("the room's eye, icefall and vent clocks start at +4, +6 (impact +10) and +17 after the arrival's rebuild (16 of 16 captured entries)", (t) => {
  const h = Harness.harness(t);
  const session = h.enter();
  h.move([3039, 6434]);
  t.mock.method(Math, "random", () => 0);
  assert.deepEqual(firstClockTicks(h, session, 0, 20), { eye: 4, warning: 6, impact: 10, vent: 17 });
});

test("a respawn restarts the clocks from his sleep animation: eyes +2, icefall +9 (impact +13), vents +20 (101 of 101 respawns in 1751 and 1827)", (t) => {
  const h = Harness.harness(t);
  const session = h.enter();
  h.move([3039, 6434]);
  t.mock.method(Math, "random", () => 0);
  // Any phase the arrival's clocks were at: 37 ticks in, they would next fire at other offsets.
  h.step(37);
  session.reset(true);
  const sleptAt = session.tick;
  assert.deepEqual(firstClockTicks(h, session, sleptAt, 22), { eye: 2, warning: 9, impact: 13, vent: 20 });
});

test("the room's mushrooms, vats, salt and tools are placed two ticks after the arrival's rebuild (6 of 6 captured entries)", (t) => {
  const h = Harness.harness(t);
  const session = h.enter();
  const placed = [];
  const place = session.place.bind(session);
  t.mock.method(session, "place", (id, ...rest) => { placed.push(id); return place(id, ...rest); });
  h.step();
  assert.equal(placed.length, 0, "nothing at +1");
  h.step();
  assert.ok(placed.includes(h.C.data.objects.arder), "the room is placed at +2");
  assert.ok(placed.includes(h.C.data.objects.vat));
});

test("Duke is in the client's NPC range from the room's entrance, and the world's range returns afterwards (6 of 6 captured entries)", (t) => {
  const h = Harness.harness(t);
  const before = h.p.getNpcViewDistance();
  const session = h.enter();
  const entrance = h.p.getLocation();
  const duke = session.boss.getLocation();
  const far = Math.max(Math.abs(entrance.getX() - duke.getX()), Math.abs(entrance.getY() - duke.getY()));
  assert.ok(far > before, "he is out of the default range from the entrance");
  assert.ok(h.p.getNpcViewDistance() >= far, "the player's range covers him");
  session.end();
  assert.ok(h.p.getNpcViewDistance() === before, "restored when the session ends");
});

test("leaving puts the player back on the world's NPC range, as it is when they leave, and keeps another area's own range", (t) => {
  const h = Harness.harness(t);
  const World = h.core.WorldDefinition;
  const session = h.enter();
  t.mock.method(World, "getNpcViewDistance", () => 20);
  session.end();
  assert.equal(h.p.getNpcViewDistance(), 20, "the operator's new world range, not the one saved on entry");
  t.mock.restoreAll();
  h.p.setNpcViewDistance(24);
  h.enter().end();
  assert.equal(h.p.getNpcViewDistance(), 24, "a range another area set is put back as it was");
});

/** Freeze effects and the tick `hurt` is called on, for one preparation hazard run from `start`. */
function watchFreeze(t, h) {
  const seen = { graphics: [], hurts: [] };
  t.mock.method(h.p, "performGraphicInSlot", (slot, graphic) => seen.graphics.push([slot, graphic.getId()]));
  const hurt = h.C.hurt;
  t.mock.method(h.C, "hurt", (...args) => { seen.hurts.push(h.session.tick); return hurt(...args); });
  seen.sounds = () => h.packets.filter(([name]) => name === "sendSoundEffect").map(([, id]) => id);
  seen.frozen = () => h.messages.filter((m) => m === "<col=ff3045>You've been frozen in place!").length;
  return seen;
}

test("an extremity catches four ticks after it rouses, with the ice barrage impact and the beam's sounds, and hurts a tick later (5 of 5 live catches)", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.step(3);
  h.move([3030, 6446]);
  const seen = watchFreeze(t, h);
  h.packets.length = 0;
  const roused = h.session.tick;
  Hazards.eye(h.fight, 0);
  h.step(3);
  assert.equal(seen.frozen(), 0);
  h.step();
  assert.equal(h.session.tick - roused, 4);
  assert.equal(seen.frozen(), 1, "caught at +4");
  assert.deepEqual(seen.graphics, [[4, 1575], [2, 369]]);
  assert.deepEqual(seen.sounds().filter((id) => [7200, 171, 2727].includes(id)), [7200, 171]);
  assert.deepEqual(seen.hurts, []);
  h.step();
  assert.deepEqual(seen.hurts, [roused + 5], "the damage a tick after the freeze");
  const sleep = h.packets.filter(([name, , animation]) => name === "sendObjectAnimation" && animation.getId() === 10184);
  assert.ok(sleep.length > 0, "the eye falls asleep again at +5");
});

test("icefall on the player's tile stuns without the ice barrage impact, with the stun sound only, and hurts a tick later (8 of 8 live hits)", (t) => {
  const h = Harness.harness(t);
  h.enter();
  h.step(3);
  h.move([3045, 6436]);
  const seen = watchFreeze(t, h);
  h.packets.length = 0;
  const warned = h.session.tick;
  Hazards.ice(h.fight, [3045, 6436]);
  h.step(4);
  assert.equal(h.session.tick - warned, 4);
  assert.equal(seen.frozen(), 1, "frozen on the impact tick");
  assert.deepEqual(seen.graphics, [[4, 1575]]);
  assert.deepEqual(seen.sounds().filter((id) => [7200, 171, 2727].includes(id)), [2727]);
  assert.deepEqual(seen.hurts, []);
  h.step();
  assert.deepEqual(seen.hurts, [warned + 5], "the damage a tick after the freeze");
});

test("the vent groups keep their order across a respawn: the first after a kill is the one after the last before it (1751, 1827)", (t) => {
  const h = Harness.harness(t);
  const session = h.enter();
  h.move([3039, 6434]);
  const group = () => [...session.passive].filter((npc) => npc.getId() === 12198).map((npc) => h.C.source(session, npc.getLocation()));
  h.step(17);
  const first = group();
  h.step(25);
  const second = group().filter((tile) => !first.some((seen) => seen[0] === tile[0] && seen[1] === tile[1]));
  assert.equal(second.length, 3, "a second group 25 ticks on");
  session.reset(true);
  h.step(20);
  const afterRespawn = group().filter((tile) => !first.concat(second).some((seen) => seen[0] === tile[0] && seen[1] === tile[1]));
  assert.equal(afterRespawn.length, 3, "the first vents after the respawn are the third group, not the first again");
});

test("he turns into his dead form on the tick of his death animation, and the kill still comes four ticks after it (73 of 73 kills)", (t) => {
  const h = Harness.harness(t);
  const session = h.enter();
  h.fight.wake();
  h.fight.nextAttack = Infinity;
  const animation = { npc: session.boss, npcId: session.boss.getId(), location: {} };
  h.dispatch("onNpcDeathAnimation", animation);
  assert.equal(session.boss.getNpcTransformationId(), h.C.data.npcs.awake, "nothing before the lethal hit");
  h.fight.fell();
  h.dispatch("onNpcDeathAnimation", animation);
  assert.equal(session.boss.getNpcTransformationId(), h.C.data.npcs.dead, "12192 with his death animation (1751 tick 4175)");
  assert.equal(Harness.core.NpcDefinition.forId(h.C.data.npcs.dead).getDeathTicks(), 4, "the death task reads its delay from the dead form");
  h.fight.won(h.p);
  assert.equal(session.boss.getNpcTransformationId(), h.C.data.npcs.dead);
});

test("the quest's dead Duke keeps the four ticks to the kill count, as the death task reads them from it (1703 ticks 11231, 11235)", () => {
  assert.equal(Harness.core.NpcDefinition.forId(12196).getDeathTicks(), 4);
});
