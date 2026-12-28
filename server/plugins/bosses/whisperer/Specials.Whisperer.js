const Common = require('./Common.Whisperer');

/** A spam line (filterable), as these are in the recordings. */
function spam(player, text) {
  player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, text);
}
const centre = fight => [Common.data.site.boss[0] - (fight.shadow ? Common.data.site.realmOffset : 0), Common.data.site.boss[1]];
/** Ticks after the teleport (10247) at which each special pulses the fragment.
 * Capture 3281: seeds +6, screech +5, souls +3 (with 10257 and the soul projectiles). */
const ACTIVATION = { seeds: 6, screech: 5, souls: 3 };
/** Tile-grid transcription of the four route diagrams on the Wiki strategy page.
 * The first layout's camera is rotated: transform its diagonal grid into world tiles.
 * Normal capture3285 corroborates every tile/color of all four Wiki patterns. */
function seedLayout(pattern) {
  if (pattern < 2) {
    const grid = [[0, 0], [1, -1], [2, -2], [0, 1], [1, 0], [0, 2], [1, 1], [2, 0], [4, -2], [1, 2], [1, 3], [2, 2], [4, 0], [5, -1], [5, 0], [2, 4], [4, 2], [5, 1], [6, 0], [5, 2], [6, 1], [4, 4], [5, 3], [6, 2]];
    const light = new Set(pattern === 0 ? [0, 2, 5, 7, 8, 11, 12, 15, 16, 18, 21, 23] : [0, 1, 2, 5, 7, 8, 10, 11, 12, 13, 15, 16, 18, 21, 22, 23]);
    return grid.map(([x, y], index) => ({ dx: (x - 3) - (y - 1), dy: (x - 3) + (y - 1), light: light.has(index) }));
  }
  const seeds = [];
  for (const y of [-6, -4, 4, 6])
    for (const x of [-1, 0, 1])
      seeds.push({ dx: x, dy: y, light: x !== 0 && (Math.abs(y) === 4 || pattern === 3) });
  for (const y of [-2, 2])
    for (const x of [-5, -3, 3, 5])
      seeds.push({ dx: x, dy: y, light: Math.abs(x) === 3 || pattern === 2 });
  for (const x of [-6, -5, -4, -3, 3, 4, 5, 6])
    seeds.push({ dx: x, dy: 0, light: Math.abs(x) === 5 });
  return seeds;
}
function start(fight, kind) {
  clear(fight);
  fight.special = { kind, age: 0, active: false, switchAllowed: false };
  if (fight.boss.getNpcTransformationId() === fight.npcs.melee)
    fight.boss.setNpcTransformationId(fight.npcs.boss);
  fight.boss.performAnimation(new Common.core.Animation(Common.data.animations.teleport));
  Common.fragment(fight, false);
}
function soulProjectile(fight, from, to, geometry, id) {
  fight.player.getPacketSender().sendProjectile(from, to, 0, geometry.cycles, id, geometry.startHeight, geometry.endHeight, 0, 0, geometry.angle, geometry.progress);
}
function activate(fight, kind) {
  const [x, y] = centre(fight);
  const special = fight.special;
  Object.assign(special, { active: true, switchAllowed: true, activeAge: special.age, left: kind === 'souls' ? fight.awakened?.soulTicks ?? 18 : kind === 'seeds' ? fight.awakened?.seedTicks ?? 40 : 12 });
  if (kind === 'seeds') {
    const pattern = Common.random(0, 3);
    special.seeds = seedLayout(pattern).map(({ dx, dy, light }) => ({ x: x + 1 + dx, y: y + 1 + dy, light, active: true, materialX: x + 1 + dx + (fight.shadow ? Common.data.site.realmOffset : 0), object: null }));
    special.clean = true;
  }
  else if (kind === 'screech') {
    special.blasts = fight.awakened?.screechBlasts ?? 3;
    const health = Array(8).fill(20), strongest = Common.random(0, 7);
    health[strongest] = 60;
    health[strongest === 7 ? 6 : strongest + 1] = 40;
    for (let i = 0; i < Common.random(0, 2); i++) {
      const candidates = health.flatMap((hp, index) => hp === 20 ? [index] : []);
      health[candidates[Common.random(0, candidates.length - 1)]] = 40;
    }
    const looks = Common.data.models.columnNormal;
    special.columns = Common.data.specials.columns.map(([columnX, columnY], index) => {
      const hp = health[index];
      const worldX = columnX - (fight.shadow ? Common.data.site.realmOffset : 0);
      const npc = fight.session.spawn(Common.data.npcs.column, worldX, columnY);
      npc.setMaxHitpoints(60);
      npc.setHitpoints(hp);
      // Capture 3281: every column rises with 10226 and graphic 2450 on its 2x2 footprint.
      npc.performAnimation(new Common.core.Animation(Common.data.animations.columnSpawn));
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]])
        Common.graphicAt(fight.player, Common.data.graphics.columnSpawn, worldX + dx, columnY + dy);
      return { materialX: columnX, x: worldX, y: columnY, hp, active: true, npc, look: looks[Common.random(0, looks.length - 1)] };
    });
  }
  else {
    special.souls = [];
    special.rewarded = new Set();
    // Awakened: one more soul to each set, 16 in all (Wiki).
    const groups = Common.data.soulSets.flatMap((set, group) => Array(set.size + (fight.awakened ? 1 : 0)).fill(group));
    for (let index = groups.length - 1; index > 0; index--) {
      const other = Common.random(0, index);
      [groups[index], groups[other]] = [groups[other], groups[index]];
    }
    // Capture 3281: the souls fly out of the boss on 668 now and appear next tick.
    const from = Common.core.Projectile.centreOf(fight.boss);
    [...Common.data.specials.souls, ...(fight.awakened?.extraSouls ?? [])].forEach(([soulX, soulY], index) => {
      const tileX = soulX - (fight.shadow ? Common.data.site.realmOffset : 0);
      soulProjectile(fight, from, new Common.core.Location(tileX, soulY, 0), Common.data.soulProjectiles.spawn, Common.data.projectiles.soulSpawn);
      special.souls.push({ npc: null, group: groups[index], materialX: soulX, y: soulY, dead: false });
    });
  }
  fight.player.sendMessage(Common.data.messages.pulse);
  Common.sound(fight.player, Common.data.sounds.pulse);
  Common.fragment(fight, true);
  render(fight);
  if (kind === 'seeds')
    for (const seed of special.seeds)
      Common.graphicAt(fight.player, Common.data.graphics.seedSpawn, seed.x, seed.y);
}
function spawnSouls(fight) {
  for (const soul of fight.special.souls) {
    const npc = fight.session.spawn(fight.shadow ? Common.data.npcs.soulShadow : Common.data.npcs.soul, soul.materialX - (fight.shadow ? Common.data.site.realmOffset : 0), soul.y);
    if (!npc)
      continue;
    npc.setMaxHitpoints(1);
    npc.setHitpoints(1);
    npc.__whispererFight = fight;
    npc.__whispererSoul = soul.group;
    npc.performAnimation(new Common.core.Animation(Common.data.animations.soulSpawn));
    soul.npc = npc;
  }
}
function render(fight) {
  const special = fight.special;
  if (!special?.active)
    return;
  if (special.kind === 'seeds')
    for (const seed of special.seeds) {
      if (seed.object)
        fight.player.getPacketSender().sendObjectRemoval(seed.object);
      seed.x = seed.materialX - (fight.shadow ? Common.data.site.realmOffset : 0);
      if (!seed.active)
        continue;
      const id = fight.shadow ? (seed.light ? Common.data.objects.seedLight : Common.data.objects.seedDark) : Common.data.objects.seedReal;
      // Capture 3285: every seed is a centrepiece (shape 10). Their loc types carry no shape list,
      // so the client draws them as nothing at any other shape.
      seed.object = new Common.core.GameObject(id, new Common.core.Location(seed.x, seed.y, 0), 10, 0, fight.session.area);
      fight.player.getPacketSender().sendObject(seed.object);
    }
  if (special.kind === 'screech')
    for (const column of special.columns) {
      if (!column.active)
        continue;
      const x = column.materialX - (fight.shadow ? Common.data.site.realmOffset : 0);
      column.x = x;
      column.npc.moveTo(new Common.core.Location(x, column.y, 0));
      column.npc.setNpcTransformationId(fight.shadow ? Common.data.npcs.columnShadow : Common.data.npcs.column);
      columnHealth(fight, column);
    }
  if (special.kind === 'souls')
    for (const soul of special.souls) {
      if (soul.dead || !soul.npc)
        continue;
      const p = soul.npc.getLocation(), x = soul.materialX - (fight.shadow ? Common.data.site.realmOffset : 0);
      soul.npc.moveTo(new Common.core.Location(x, p.getY(), 0));
      soul.npc.setNpcTransformationId(fight.shadow ? Common.data.npcs.soulShadow : Common.data.npcs.soul);
    }
}
/** Shadow columns show their HP in the headbar and the model (49311/49308/49309 for
 * 60/40/20, capture 3281); normal columns keep one of three looks for the whole special. */
function columnHealth(fight, column) {
  const bar = Common.data.specials.columnHeadbar;
  if (fight.shadow) {
    column.npc.showHeadbar(bar.id, { fill: Math.ceil(column.hp * bar.width / bar.maximum) });
    const hp = column.hp >= 60 ? 60 : column.hp >= 40 ? 40 : 20;
    Common.models(column.npc, [Common.data.models.columnShadowByHp[hp]]);
  }
  else {
    column.npc.removeHeadbar(bar.id);
    if (column.look)
      Common.models(column.npc, [column.look]);
  }
}
/** The boss's countdown bar for the active special (headbar 35, 80 wide), recorded every
 * tick from the pulse: seeds 40 ticks, screech 11, souls 17 starting a tick later. */
function specialTimer(fight, special) {
  const timer = Common.data.specialTimer;
  const awakenedSpan = { souls: fight.awakened && fight.awakened.soulTicks - 1, seeds: fight.awakened?.seedTicks }[special.kind];
  const start = special.activeAge + (special.kind === 'souls' ? 1 : 0), span = awakenedSpan || timer.ticks[special.kind];
  if (special.age <= start || special.timerDone)
    return;
  const remaining = start + span - special.age;
  if (remaining <= 0) {
    fight.boss.removeHeadbar(timer.headbar);
    special.timerDone = true;
    return;
  }
  special.timerShown = true;
  fight.boss.showHeadbar(timer.headbar, { fill: Math.round(timer.width * remaining / span) });
}
/** `exitTicks`: how long the player stays in the Shadow Realm after the special ends.
 * Recorded: seeds 2 (3281: 2668 -> 2670), souls timeout 7 (2933 -> 2940).
 * `normalTicks`: how long she waits when the player is in the normal realm: 8 after the souls, until her bind's cast
 * (3281: 3803 -> 3811, 5456 -> 5464) or the next special's teleport (3299: 15709 -> 15717, 15853 -> 15861). */
function finish(fight, result, exitTicks = 0, normalTicks = 0) {
  const hold = fight.shadow ? exitTicks : normalTicks;
  // Recorded: the depletion (58) and both "deter" lines are spam; "Leeches from the shadows hatch..." is a game message.
  if (!fight.special?.depleted)
    spam(fight.player, Common.data.messages.deplete);
  if (result === "seedsPerfect" || result === "seedsDone")
    spam(fight.player, Common.data.messages[result]);
  else if (result)
    fight.player.sendMessage(Common.data.messages[result]);
  clear(fight);
  fight.completed++;
  if (hold > 0) {
    // Hold the fight until the realm exit; the end effects play for the realm the player is in.
    fight.transitionUntil = fight.tick + hold;
    fight.nextAttack = fight.transitionUntil + 15;
    fight.at(hold, () => resume(fight));
    return;
  }
  resume(fight);
}
function resume(fight) {
  fight.nextAttack = fight.tick + 15;
  fight.setShadow(false);
  // A crossed health threshold replaces the bind with the next special.
  if (fight.startedSpecials < fight.thresholds.length && fight.boss.getHitpoints() <= fight.thresholds[fight.startedSpecials]) {
    fight.nextAttack = fight.tick;
    return;
  }
  fight.bind();
}
function realm(fight) {
  return fight.shadow ? 'shadow' : 'normal';
}
/** A light seed that hatches: hatch graphic and a leech (2456) flying from it into the player. */
function hatch(fight, seed) {
  const { Location } = Common.core, geometry = Common.data.soulProjectiles.hatch;
  Common.graphicAt(fight.player, Common.data.graphics.seedsHatch[realm(fight)], seed.x, seed.y);
  const from = new Location(seed.x, seed.y, fight.player.getLocation().getZ());
  fight.player.getPacketSender().sendProjectile(from, fight.player.getLocation(), 0, geometry.cycles, Common.data.projectiles.leechHatch, geometry.startHeight, geometry.endHeight, fight.player, geometry.delay, geometry.angle, geometry.progress);
}
/** Seeds end: the boss blasts (10252). Standing dark seeds vanish; light seeds still standing
 * at the timeout hatch, and so does the last light seed when its stomp ends the special.
 * Ids depend on the player's realm: shadow 2461/2462 + sound 7311 (3281: 2668, 3285: 23397),
 * normal 2464/2465 + sound 7480 (3285: 20965, 21848). Each hatch sends leech projectile 2456. */
function seedsEnd(fight, special, last = null) {
  fight.boss.performAnimation(new Common.core.Animation(Common.data.animations.screechBlast));
  for (const seed of special.seeds) {
    if (!seed.active)
      continue;
    if (seed.light)
      hatch(fight, seed);
    else
      Common.graphicAt(fight.player, Common.data.graphics.seedsVanish[realm(fight)], seed.x, seed.y);
  }
  if (last)
    hatch(fight, last);
  Common.sound(fight.player, Common.data.sounds.seedsEnd[realm(fight)]);
}
/** The chant always runs its time, also once every soul is down (3299: the last falls 5 ticks before it ends at 15709, 10
 * before 15853), and all it brings lands three ticks later, with its message: the sets' rewards (3299: sanity 44 to 59 at
 * 15712) or a failed chant's damage and heal (rsprox 229/911000, 181 -> 184).
 * Chant timeout (capture 3281, 2933): the souls still standing go quiet, fade (5542) and fly
 * into the boss: 2458 in the Shadow Realm, 2457 in the normal realm (3285: 21476, 3299: 15330). They leave three ticks later, with the result message and the
 * Strange Whisper naming the sets the player didn't finish.
 * rsprox 226/01703 (world 367, the quest fight, Shadow Realm, partial result): the timeout tick
 * (16105) plays synths 7297, 7415 and 7312 (delay 76); the result tick (16108) puts the soul
 * impact 2469 on the player in graphic slot 2 and plays area sound 7310 (range 15) at the boss
 * centre. The normal-realm impact graphic has no normal-world recording, so none is sent there. */
function soulsEnd(fight, special, result) {
  const target = Common.core.Projectile.centreOf(fight.boss);
  // The first goes with the souls that fly: neither full result (3299) has it.
  if (result !== 'soulsFull')
    Common.sounds(fight.player, Common.data.sounds.soulsAbsorb);
  Common.sounds(fight.player, Common.data.sounds.soulsTimeout);
  for (const soul of special.souls) {
    if (soul.dead || !soul.npc)
      continue;
    const npc = soul.npc;
    npc.forceChat('');
    npc.performAnimation(new Common.core.Animation(Common.data.animations.soulFade));
    soulProjectile(fight, npc.getLocation(), target, Common.data.soulProjectiles.absorb, Common.data.projectiles.soulAbsorb[realm(fight)]);
    npc.__whispererSoul = null;
    soul.npc = null;
    Common.later(Common.data.whisper.delayTicks, () => Common.remove(npc));
  }
  const whisper = Common.data.whisper;
  const words = whisper.order.filter(group => !special.rewarded.has(group)).map(group => whisper.words[group]);
  fight.at(whisper.delayTicks, () => {
    fight.player.sendMessage(Common.data.messages[result]);
    chantImpact(fight, result);
    chantOutcome(fight, special, result);
    if (words.length)
      fight.player.getPacketSender().sendTypedMessage(Common.core.ChatType.NPC_SAY, `${whisper.from}| ${words.join(' ')}.`);
  }, true);
}
/**
 * The chant's result lands with its message: the impact on the player (slot 2) and an area sound at the Whisperer.
 * A failed or fully disturbed chant also puts the impact on her: rsprox 229/911000 tick 184 (normal world, failed,
 * Shadow Realm 2469), 3285 ticks 21479, 21924 and 22144 (failed, 2468) and 3299 ticks 15712 and 15856 (full, 2468).
 * The normal realm's 2468 is in Grid Master recordings only (3281, 3285, 3299), which can't change a graphic.
 */
function chantImpact(fight, result) {
  const impact = Common.data.graphics.soulImpact, graphic = impact[realm(fight)];
  fight.player.performGraphicInSlot(impact.slot, new Common.core.Graphic(graphic));
  if (result !== 'soulsPartial')
    fight.boss.performGraphic(new Common.core.Graphic(graphic));
  const at = Common.core.Projectile.centreOf(fight.boss), [sound, range] = Common.data.sounds.soulImpactArea;
  fight.player.getPacketSender().sendAreaSound(sound, at.getX(), at.getY(), at.getZ(), 1, 0, range);
}
/** What the chant brings. Wiki (The Whisperer/Strategies): each set's reward, the Mors set's 50 damage being 75 when no
 * soul is left. When no set was finished the player loses 40 hitpoints and as much sanity and she heals 75, all on the message's
 * tick (rsprox 229/911000, 184; 234/03285, 21479, 21924 and 22144; the Wiki has 50 and 100). The awakened 75 damage is the
 * Wiki's; that it costs as much sanity is ours. */
function chantOutcome(fight, special, result) {
  const { player } = fight, skills = player.getSkillManager(), { Skill } = Common.core;
  if (result === 'soulsFailed') {
    const lost = fight.awakened?.soulFailDamage ?? 40, healed = 75, splat = Common.data.healSplat;
    Common.damage(fight, lost, lost);
    // The player's hits of this tick have landed already, as at a volley's impact.
    player.getCombat().getHitQueue().landDueNow(Common.core.World.getProcessCycle());
    fight.boss.heal(healed);
    fight.boss.showHitsplat?.(healed, { mine: splat, others: splat });
    return;
  }
  const { rewarded } = special;
  if (rewarded.has(0))
    player.heal(Math.floor(skills.getMaxLevel(Skill.HITPOINTS) * .2));
  if (rewarded.has(1))
    skills.setCurrentLevel(Skill.PRAYER, Math.min(skills.getMaxLevel(Skill.PRAYER), skills.getCurrentLevel(Skill.PRAYER) + Math.floor(skills.getMaxLevel(Skill.PRAYER) * .2)), true);
  if (rewarded.has(2))
    fight.changeSanity(15);
  if (rewarded.has(3))
    hurtBoss(fight, result === 'soulsFull' ? 75 : 50);
}
function screechWave(fight, special) {
  const { Graphic, Location, Projectile } = Common.core;
  const origin = Projectile.centreOf(fight.boss);
  // Native water fills this cathedral footprint except the standing columns'
  // footprints and their 2x2 cover. All 21 normal captured waves agree.
  for (const [dy, minimum, maximum] of Common.data.specials.screechWaveRows)
    for (let dx = minimum; dx <= maximum; dx++) {
      const x = origin.getX() + dx, y = origin.getY() + dy;
      if (special.columns.some(c => c.active && x >= c.x && x < c.x + 2 && y >= c.y && y < c.y + 4))
        continue;
      const graphic = new Graphic(Common.data.graphics.screechWater);
      // Set the public delay explicitly: the overloaded constructor treats
      // a delay of 50 as GraphicHeight.MIDDLE instead.
      graphic.delay = Math.max(5, 5 + 3 * (Math.abs(dx) + Math.abs(dy) - 2));
      fight.player.getPacketSender().sendGraphic(graphic, new Location(x, y, 0));
    }
}
function screechImpact(fight, special) {
  const pending = special.pendingBlast;
  for (const column of special.columns)
    if (column.removeAt === special.age) {
      Common.remove(column.npc);
      delete column.removeAt;
    }
  if (special.finishAt === special.age) {
    finish(fight);
    return true;
  }
  if (!pending)
    return false;
  if (special.age === pending.castAge + 1 && pending.cover) {
    const { Projectile, Location } = Common.core, geometry = Common.data.specials.screechProjectile;
    fight.player.getPacketSender().sendProjectile(Projectile.centreOf(fight.boss), new Location(pending.cover.x, pending.cover.y, 0), 0, geometry.cycles, Common.data.projectiles.screech, geometry.startHeight, geometry.endHeight, 0, 0, geometry.angle, geometry.progress);
  }
  if (special.age !== pending.castAge + 2)
    return false;
  if (!pending.cover)
    Common.damage(fight, fight.awakened?.screechDamage ?? 45, fight.awakened?.screechDamage ?? 45);
  for (const column of special.columns)
    if (column.active) {
      const wear = 20; // Wiki: every screech, both modes
      column.hp -= wear;
      column.npc.setHitpoints(Math.max(0, column.hp));
      column.npc.addTickHit(new Common.core.HitDamage(wear, Common.core.HitMask.RED));
      if (column === pending.cover || column.hp <= 0) {
        column.active = false;
        column.removeAt = special.age + 1;
      }
      if (fight.shadow && column.active)
        columnHealth(fight, column);
      else if (fight.shadow)
        column.npc.showHeadbar(Common.data.specials.columnHeadbar.id, { fill: 0 });
    }
  special.pendingBlast = null;
  if (!special.blasts)
    special.finishAt = special.age + 1;
  return false;
}
function process(fight) {
  const special = fight.special;
  if (!special)
    return;
  special.age++;
  const animate = id => fight.boss.performAnimation(new Common.core.Animation(id));
  if (special.age === 1) {
    const [x, y] = centre(fight);
    // Capture 3285: a telejump, so it stays in view; a plain moveTo hides it for a tick.
    fight.boss.telejump(new Common.core.Location(x, special.kind === 'screech' ? Common.data.specials.screechY : y, 0));
    animate(special.kind === 'souls' ? Common.data.animations.souls : Common.data.animations.appear);
    // Capture 3281: the announcement goes with the appearance, a tick after the teleport.
    fight.player.sendMessage(Common.data.messages[special.kind]);
  }
  if (special.age === 3) {
    animate(special.kind === 'souls' ? Common.data.animations.soulChant : special.kind === 'seeds' ? Common.data.animations.seeds : Common.data.animations.screech);
    if (special.kind === 'screech')
      Common.sounds(fight.player, Common.data.sounds.screechCharge);
  }
  if (special.kind === 'seeds' && special.age === 8)
    animate(Common.data.animations.screech);
  if (special.kind === 'seeds' && special.age === 10)
    animate(Common.data.animations.screechHold);
  if (!special.active) {
    if (special.age === ACTIVATION[special.kind]) {
      activate(fight, special.kind);
      if (special.kind === 'screech')
        animate(Common.data.animations.screechHold);
    }
    return;
  }
  if (special.kind === 'souls' && special.age === special.activeAge + 1)
    spawnSouls(fight);
  specialTimer(fight, special);
  if (special.kind === 'screech' && special.age === 14) {
    special.switchAllowed = false;
    Common.fragment(fight, false);
    // Recorded at +14 (3281: 2685), not when the last blast lands.
    spam(fight.player, Common.data.messages.deplete);
    special.depleted = true;
  }
  if (special.kind === 'screech' && [21, 27].includes(special.age))
    animate(Common.data.animations.screech);
  if (special.kind === 'screech' && fight.shadow)
    for (const column of special.columns)
      if (column.active)
        columnHealth(fight, column);
  if (special.kind === 'screech' && screechImpact(fight, special))
    return;
  special.left--;
  if (special.kind === 'seeds') {
    const p = fight.player.getLocation();
    const run = fight.player.getRunningDirection();
    const tiles = run.getId() >= 0 ? [[p.getX() - run.getX(), p.getY() - run.getY()], [p.getX(), p.getY()]] : [[p.getX(), p.getY()]];
    for (const [x, y] of tiles) {
      const seed = special.seeds.find(s => s.active && s.x === x && s.y === y);
      if (!seed)
        continue;
      seed.active = false;
      if (seed.object)
        fight.player.getPacketSender().sendObjectRemoval(seed.object);
      const last = seed.light && special.seeds.every(s => !s.light || !s.active);
      // The stomp that ends the special shows the hatch instead (3281: 2668, 3285: 21848).
      if (!last) {
        Common.graphicAt(fight.player, Common.data.graphics.seedStomp, seed.x, seed.y);
        Common.sound(fight.player, Common.data.sounds.seedStomp);
      }
      if (!seed.light) {
        special.clean = false;
        Common.damage(fight, Common.random(...(fight.awakened?.darkSeed ?? [15, 25])));
      }
      if (last) {
        if (special.clean)
          fight.changeSanity(15);
        seedsEnd(fight, special, seed);
        finish(fight, special.clean ? 'seedsPerfect' : 'seedsDone', Common.data.shadowExitTicks.seeds);
        return;
      }
    }
    if (special.left <= 0) {
      Common.damage(fight, 75, 75);
      seedsEnd(fight, special);
      finish(fight, 'seedsFailed', Common.data.shadowExitTicks.seeds);
    }
  }
  else if (special.kind === 'screech' && special.left <= 0) {
    animate(Common.data.animations.screechBlast);
    Common.sounds(fight.player, Common.data.sounds.screechBlast);
    fight.boss.performGraphic(new Common.core.Graphic(Common.data.graphics.screech, 0, 125));
    screechWave(fight, special);
    const p = fight.player.getLocation();
    // Boss is south: cover consists of the 2x2 immediately north of a 2x2 column.
    const cover = special.columns.find(c => c.active && p.getX() >= c.x && p.getX() < c.x + 2 && p.getY() >= c.y + 2 && p.getY() < c.y + 4);
    special.pendingBlast = { castAge: special.age, cover };
    special.left = --special.blasts ? 6 : Infinity;
  }
  else if (special.kind === 'souls') {
    // Capture 3281: shadow souls chant every three ticks (2922/2925/2928/2931) with 5545.
    const since = special.age - special.activeAge;
    if (fight.shadow && since >= 4 && since % 3 === 1)
      for (const soul of special.souls)
        if (!soul.dead && soul.npc) {
          soul.npc.forceChat(Common.data.soulSets[soul.group].phrase);
          soul.npc.performAnimation(new Common.core.Animation(Common.data.animations.soulChantSay));
        }
    if (special.left <= 0) {
      animate(Common.data.animations.soulResolve);
      const result = special.souls.every(soul => soul.dead) ? 'soulsFull' : special.rewarded.size ? 'soulsPartial' : 'soulsFailed';
      soulsEnd(fight, special, result);
      finish(fight, null, Common.data.shadowExitTicks.souls, Common.data.soulsNormalTicks);
    }
  }
}
function soulDied(fight, npc) {
  const special = fight.special;
  if (!special?.active || special.kind !== 'souls')
    return;
  const soul = special.souls.find(s => s.npc === npc);
  if (!soul || soul.dead)
    return;
  soul.dead = true;
  npc.performAnimation(new Common.core.Animation(Common.data.animations.soulFade));
  const group = soul.group;
  if (special.souls.some(s => s.group === group && !s.dead) || special.rewarded.has(group))
    return;
  special.rewarded.add(group);
}
function hurtBoss(fight, amount) {
  const hit = new Common.core.HitDamage(amount, Common.core.HitMask.RED);
  hit.setSource(fight.player);
  hit.onApplied(() => Common.bossHitSound(fight));
  fight.boss.getCombat().getHitQueue().addPendingDamage([hit]);
}
function clear(fight) {
  const special = fight.special;
  if (!special)
    return;
  for (const seed of special.seeds ?? [])
    if (seed.object)
      fight.player.getPacketSender().sendObjectRemoval(seed.object);
  for (const column of special.columns ?? [])
    Common.remove(column.npc);
  for (const soul of special.souls ?? [])
    Common.remove(soul.npc);
  if (special.timerShown && !special.timerDone)
    fight.boss.removeHeadbar(Common.data.specialTimer.headbar);
  fight.special = null;
  Common.fragment(fight, false);
}
module.exports = { start, process, render, clear, soulDied, seedLayout, ACTIVATION };
