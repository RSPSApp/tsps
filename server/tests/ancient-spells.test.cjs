// Run after `yarn build`: node --test tests/ancient-spells.test.cjs
//
// Wiki (Ice/Blood Barrage): "The spell's accuracy rolls for each opponent individually against
// their magic defence, unlike chinchompas" (whose primary roll decides the whole blast). So a
// splash on the target still rolls every other victim of a burst or barrage, and each caught
// victim is hit by the spell in its own right: its impact graphic and sound as well as its damage.
// The area holds "up to nine targets", so the target plus eight, however many share the tiles.
//
// Casting speed: 5 ticks for the combat spells of all three books (Ice Burst, Fire Surge, Ghostly
// Grasp and Dark Demonbane infoboxes, among others), and the spell's own speed is what the combat
// cycle uses: a staff's 4-tick melee speed must not leak into the first cast of a session, which
// has no previous cast to read.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
const { MagicCombatMethod } = require("../dist/game/content/combat/method/impl/MagicCombatMethod");
const { Sounds } = require("../dist/game/Sounds");
const { Sound } = require("../dist/game/Sound");
const { Projectile } = require("../dist/game/model/Projectile");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { Item } = require("../dist/game/model/Item");
const { Skill } = require("../dist/game/model/Skill");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { CombatSpells } = require("../dist/game/content/combat/magic/CombatSpells");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
});

let next = 4600;
function player(t, weaponId) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("ancient" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new Location(3279, 3156, 0)); p.needsPlacement = false;
  p.getSkillManager().setMaxLevel(Skill.MAGIC, 99).setCurrentLevels(Skill.MAGIC, 99, false);
  p.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(weaponId, 1));
  WeaponInterfaceManager.assign(p);
  t.after(() => { TaskManager.cancelTasks(p.getIndex()); p.setRegistered(false); });
  return p;
}

function scene(t, spell = CombatSpells.ICE_BARRAGE, extraVictims = 0, { casterAt = [3279, 3156], victimAt = [3280, 3156] } = {}) {
  const p = player(t, ItemIdentifiers.KODAI_WAND);
  p.setLocation(new Location(casterAt[0], casterAt[1], 0));
  const target = NPC.create(NpcIdentifiers.GIANT_BAT, new Location(3279, 3156, 0));
  const victims = [];
  for (let i = 0; i <= extraVictims; i++) {
    victims.push(NPC.create(NpcIdentifiers.GIANT_BAT, new Location(victimAt[0], victimAt[1], 0)));
  }
  for (const npc of [target, ...victims]) {
    World.getNpcs().add(npc, true);
    t.after(() => World.getNpcs().remove(npc));
  }
  const local = new Map([[1, target], ...victims.map((npc, i) => [2 + i, npc])]);
  t.mock.method(p, "getLocalNpcs", () => local);
  t.mock.method(AreaManager, "inMulti", () => true);
  t.mock.method(CombatFactory, "canAttackByPolicy", () => CanAttackResponse.CAN_ATTACK);
  p.getCombat().setCastSpell(spell);
  return { p, target, bystander: victims[0], victims, method: CombatFactory.MAGIC_COMBAT };
}

/** Everything each NPC is sent: graphics, animations, and the area sounds at its tile. */
function watch(t, npcs) {
  const seen = new Map(npcs.map((npc) => [npc, { graphics: [], animations: [], sounds: [] }]));
  for (const npc of npcs) {
    // Giant bats have no block animation; the ankous of the capture use human_unarmed_def (425).
    t.mock.method(npc, "getBlockAnim", () => 425);
    const [graphic, animation] = [npc.performGraphic.bind(npc), npc.performAnimation.bind(npc)];
    t.mock.method(npc, "performGraphic", (g) => { seen.get(npc).graphics.push([g.getId(), g.getDelay(), g.getHeight()]); graphic(g); });
    t.mock.method(npc, "performAnimation", (a) => { seen.get(npc).animations.push([a.getId(), a.getDelay()]); animation(a); });
  }
  const at = (x, y) => npcs.find((npc) => npc.getLocation().getX() === x && npc.getLocation().getY() === y);
  t.mock.method(Sounds, "playAreaSound", (o) => seen.get(o.source ?? at(o.x, o.y))?.sounds.push([o.soundId, o.delay, o.radius]));
  t.mock.method(Sounds, "playAreaSoundAt", (npc, sound, radius) => seen.get(npc)?.sounds.push([sound.getId(), sound.getDelay(), radius]));
  const clear = () => { for (const v of seen.values()) { v.graphics.length = 0; v.animations.length = 0; v.sounds.length = 0; } };
  return { seen, clear };
}

/** Roll each victim as told; anything else hits. */
function rolls(t, accuracy) {
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", (_attacker, victim) => accuracy.get(victim) ?? true);
}

test("a barrage that splashes on its target still rolls the bystander in multicombat", (t) => {
  const { p, target, bystander, method } = scene(t);
  rolls(t, new Map([[target, false], [bystander, true]]));
  const hits = method.hits(p, target);
  assert.deepEqual(hits.map((hit) => hit.getTarget()), [target, bystander], "the splash does not cancel the area");
  assert.equal(hits[0].isAccurate(), false, "the target splashed");
  assert.equal(hits[1].isAccurate(), true, "the bystander's own roll hit");
  assert.equal(hits[0].isPrimaryTarget(), true);
  assert.equal(hits[1].isPrimaryTarget(), false, "the bystander is an area victim, not the cast's target");
});

// Live (revision 243 captures): every victim's landing goes out on the cast tick, delayed to 46 + 10 client cycles
// a tile from the caster to the primary target: the impact graphic, the block animation and the impact area sound at
// its tile. An Ice Barrage that landed on five ankous 1 tile away sent all three to each of them with delay 56.
test("a barrage sends every victim's impact, block and sound at the cast, delayed to its landing", (t) => {
  const { p, target, bystander, method } = scene(t, CombatSpells.ICE_BARRAGE, 0, { casterAt: [3279, 3153] });
  rolls(t, new Map([[target, true], [bystander, true]]));
  const { seen, clear } = watch(t, [target, bystander]);
  const hits = method.hits(p, target);
  const landing = 46 + 10 * 3;
  const ice = CombatSpells.ICE_BARRAGE;
  for (const npc of [target, bystander]) {
    const who = npc === target ? "the primary target" : "the caught victim";
    assert.deepEqual(seen.get(npc).graphics, [[ice.endGraphic().getId(), landing, ice.endGraphic().getHeight()]], `${who}'s ice`);
    assert.deepEqual(seen.get(npc).animations, [[npc.getBlockAnim(), landing]], `${who}'s block`);
    assert.deepEqual(seen.get(npc).sounds, [[ice.impactSound().getId(), landing, MagicCombatMethod.IMPACT_SOUND_RADIUS]], `${who}'s impact sound`);
  }

  // The landing sends none of them again.
  clear();
  for (const hit of hits) CombatFactory.executeHit(hit);
  for (const npc of [target, bystander]) {
    assert.deepEqual(seen.get(npc).graphics, [], "no second graphic at the landing");
    assert.deepEqual(seen.get(npc).sounds, [], "no second sound at the landing");
    assert.deepEqual(seen.get(npc).animations.filter(([id]) => id === npc.getBlockAnim()), [], "no second block at the landing");
  }
});

// A live capture of an Ice Barrage that missed all five victims: each one gets the splash graphic (85, height 124),
// its block and the spellfail area sound (227, range 10) at its own tile, all delayed to the landing.
test("a missed victim's splash goes out at the cast too", (t) => {
  const { p, target, bystander, method } = scene(t, CombatSpells.ICE_BARRAGE, 0, { casterAt: [3279, 3155] });
  rolls(t, new Map([[target, true], [bystander, false]]));
  const { seen } = watch(t, [target, bystander]);
  method.hits(p, target);
  assert.deepEqual(seen.get(bystander).graphics, [[85, 56, 124]], "the splash graphic, not the ice");
  assert.deepEqual(seen.get(bystander).sounds, [[Sound.SPELL_FAIL_SPLASH.getId(), 56, MagicCombatMethod.IMPACT_SOUND_RADIUS]]);
  assert.equal(Sound.SPELL_FAIL_SPLASH.getId(), 227);
  assert.deepEqual(seen.get(bystander).animations, [[bystander.getBlockAnim(), 56]], "it still blocks");
});

// Live: 45 of 45 caught victims whose own distance would give another tick land with the primary target.
test("caught victims land on the primary target's tick, whatever their own distance", (t) => {
  // The target 4 tiles away (2 ticks), the victim 5 (3 ticks on its own).
  const { p, target, bystander, method } = scene(t, CombatSpells.BLOOD_BARRAGE, 0, { casterAt: [3279, 3152], victimAt: [3279, 3157] });
  rolls(t, new Map());
  assert.notEqual(MagicCombatMethod.hitDelay(p, bystander, CombatSpells.BLOOD_BARRAGE), MagicCombatMethod.hitDelay(p, target, CombatSpells.BLOOD_BARRAGE));
  const hits = method.hits(p, target);
  assert.equal(hits.length, 2);
  assert.equal(hits[1].getDelay(), hits[0].getDelay());
});

// A live capture of all sixteen Ancient combat spells cast on an ankou a tile away: [impact graphic, its height,
// travel projectile or null, whether it falls from the target's own tile, its end height on the wire]. Every
// projectile is launched at cycle 51, lands with the impact (56 there) and starts at height 172 on the wire.
// PacketSender.sendProjectile sends a projectile's heights x4 (a tsps capture of 172 set here showed 688).
const LIVE = {
  SMOKE_RUSH: [385, 124, 384, false, 124], SHADOW_RUSH: [379, 0, 378, false, 0], BLOOD_RUSH: [373, 0, null], ICE_RUSH: [361, 0, 360, false, 0],
  SMOKE_BURST: [389, 124, 388, true, 124], SHADOW_BURST: [382, 0, null], BLOOD_BURST: [376, 0, null], ICE_BURST: [363, 0, 366, true, 0],
  SMOKE_BLITZ: [387, 124, 386, false, 124], SHADOW_BLITZ: [381, 0, 380, false, 0], BLOOD_BLITZ: [375, 0, 374, false, 0], ICE_BLITZ: [367, 0, null],
  SMOKE_BARRAGE: [391, 124, 390, true, 124], SHADOW_BARRAGE: [383, 0, null], BLOOD_BARRAGE: [377, 0, null], ICE_BARRAGE: [369, 0, 368, true, 0],
};

test("each Ancient spell sends the impact graphic and travel projectile live does", (t) => {
  const sent = [];
  t.mock.method(Projectile.prototype, "sendProjectile", function () { sent.push(this); });
  const { p, target, method } = scene(t, CombatSpells.ICE_BARRAGE, 0, { casterAt: [3279, 3151] });
  for (const [name, [graphic, height, projectile, fromTarget, endHeight]] of Object.entries(LIVE)) {
    const spell = CombatSpells[name];
    assert.deepEqual([spell.endGraphic().getId(), spell.endGraphic().getHeight()], [graphic, height], `${name}'s impact`);
    sent.length = 0;
    p.getCombat().setCastSpell(spell);
    method.start(p, target);
    if (projectile == null) { assert.equal(sent.length, 0, `${name} sends no projectile`); continue; }
    assert.equal(sent.length, 1, name);
    const [travel] = sent;
    // The bat's south-west tile, which is also its nearest, is 5 tiles off: 46 + 10 x 5, as for the graphics.
    assert.deepEqual([travel.projectileId, travel.getTiming().startCycleOffset, travel.getTiming().endCycleOffset],
      [projectile, 51, 96], `${name}'s projectile and timing`);
    assert.deepEqual([travel.startHeight * 4, travel.endHeight * 4, travel.angle, travel.progress], [172, endHeight, 16, 64], `${name}'s arc on the wire`);
    const from = fromTarget ? target.getLocation() : Projectile.centreOf(p);
    assert.ok(travel.start.equals(from), `${name} starts from ${fromTarget ? "the target's tile" : "the caster"}`);
    assert.equal(travel.lockon, target);
  }
});

// A public capture (rsprox.net 234/3273, Ice Bursts in the Inferno; Jal-ImKot, NPC 7697, is 4x4): a burst or barrage
// projectile starts on its target's south-west tile and ends size >> 1 tiles in (t1897: from (2270, 5351) to (2272, 5353)).
test("a burst or barrage projectile falls from a large target's south-west tile to size >> 1 tiles in", (t) => {
  const sent = [];
  t.mock.method(Projectile.prototype, "sendProjectile", function () { sent.push(this); });
  const { p, method } = scene(t, CombatSpells.ICE_BARRAGE, 0, { casterAt: [3279, 3148] });
  const big = NPC.create(7697, new Location(3279, 3152, 0));
  World.getNpcs().add(big, true);
  t.after(() => World.getNpcs().remove(big));
  assert.ok(big.getSize() >= 3, "a large target");
  for (const name of ["ICE_BURST", "ICE_BARRAGE", "SMOKE_BURST", "SMOKE_BARRAGE"]) {
    sent.length = 0;
    p.getCombat().setCastSpell(CombatSpells[name]);
    method.start(p, big);
    const [travel] = sent;
    assert.ok(travel.start.equals(big.getLocation()), `${name} starts on the south-west tile`);
    assert.ok(travel.end.equals(big.getLocation().transform(2, 2)), `${name} ends 2 tiles in`);
  }
});

// The same capture: a rush or blitz lands like a barrage, its impact graphic, the target's block and the impact
// sound all sent at the cast, delayed 56 cycles a tile away.
test("a single-target Ancient spell lands at the cast too", (t) => {
  const { p, target, method } = scene(t, CombatSpells.SHADOW_RUSH, 0, { casterAt: [3279, 3155] });
  rolls(t, new Map());
  const { seen, clear } = watch(t, [target]);
  const hits = method.hits(p, target);
  assert.equal(hits.length, 1);
  assert.deepEqual(seen.get(target).graphics, [[379, 56, 0]]);
  assert.deepEqual(seen.get(target).animations, [[425, 56]]);
  assert.deepEqual(seen.get(target).sounds, [[179, 56, MagicCombatMethod.IMPACT_SOUND_RADIUS]]);
  clear();
  CombatFactory.executeHit(hits[0]);
  assert.deepEqual([seen.get(target).graphics, seen.get(target).sounds], [[], []], "nothing again at the landing");
});

test("an Ancient spell's first cast uses the spell's 5 ticks, not the staff's melee 4", (t) => {
  const p = player(t, ItemIdentifiers.KODAI_WAND);
  assert.equal(p.getBaseAttackSpeed(), 4, "the wand's own (melee) speed");
  const method = CombatFactory.MAGIC_COMBAT;
  p.getCombat().setCastSpell(CombatSpells.ICE_BARRAGE);
  assert.equal(method.attackSpeed(p), 5, "a manual cast of Ice Barrage");
  p.getCombat().setCastSpell(null);
  p.getCombat().setAutocastSpell(CombatSpells.ICE_BARRAGE);
  assert.equal(method.attackSpeed(p), 5, "an autocast of Ice Barrage");
  p.getCombat().setAutocastSpell(CombatSpells.GHOSTLY_GRASP);
  assert.equal(method.attackSpeed(p), 5, "a Grasp casts in 5 ticks too (Wiki)");
  p.getCombat().setAutocastSpell(CombatSpells.DARK_DEMONBANE);
  assert.equal(method.attackSpeed(p), 5, "and a Demonbane spell");
});

test("a burst or barrage catches at most nine targets, the 3x3's nine tiles (Wiki)", (t) => {
  const { p, target, method, victims } = scene(t, CombatSpells.ICE_BARRAGE, 11);
  assert.ok(victims.length + 1 > 9, "more than nine opponents share the area");
  rolls(t, new Map());
  const hits = method.hits(p, target);
  assert.equal(hits.length, 9, "the target and eight caught victims, however many stand there");
  assert.equal(hits[0].getTarget(), target);
});

test("an NPC caster keeps its own speed unless its content named the spell as the previous cast", (t) => {
  const { target, method } = scene(t);
  t.mock.method(target, "getBaseAttackSpeed", () => 7);
  target.getCombat().setCastSpell(CombatSpells.ICE_BARRAGE);
  assert.equal(method.attackSpeed(target), 7, "the NPC definition's speed, as before");
  target.getCombat().setPreviousCast(CombatSpells.ICE_BARRAGE);
  assert.equal(method.attackSpeed(target), 5, "a content-set previous cast keeps the old rule");
});


test('all ice spells hold each accurate victim at cast time, before delayed damage', t => {
 for(const [spell,ticks] of [[CombatSpells.ICE_RUSH,8],[CombatSpells.ICE_BURST,16],[CombatSpells.ICE_BLITZ,24],[CombatSpells.ICE_BARRAGE,32]]) {
  const f=scene(t,spell,0);
  rolls(t,new Map([[f.target,true],[f.bystander,false]]));
  const hits=f.method.hits(f.p,f.target);
  assert.equal(f.target.getTimers().getTicks(core.TimerKey.FREEZE),ticks);
  if(spell.spellRadius()>0) {
   assert.equal(hits.length,2);
   assert.equal(f.bystander.getTimers().has(core.TimerKey.FREEZE),false,'a secondary splash never freezes');
  }
  f.target.getTimers().process();
  f.method.handleAfterHitEffects(hits[0]);
  assert.equal(f.target.getTimers().getTicks(core.TimerKey.FREEZE),ticks-1,'impact does not renew ice');
 }
});
