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
  // A kill's fade leaves 15065 set; the next fight's first special clears it as it teleports (ordinary-world
  // run 835 -> 925).
  Common.setVisited(fight, false);
  fight.specialAt = null;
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
  Object.assign(special, { active: true, switchAllowed: true, activeAge: special.age, left: kind === 'souls' ? fight.awakened?.soulTicks ?? 18 : kind === 'seeds' ? 40 : 12 });
  if (kind === 'souls')
    Common.sound(fight.player, Common.data.sounds.soulsCall);
  if (kind === 'seeds') {
    Common.setSeedPerfect(fight, true);
    const pattern = Common.random(0, 3);
    // The pattern of twelve light seeds runs shorter awakened (3299, timer 76, 73, 69).
    if (fight.awakened)
      special.left = pattern === 0 ? fight.awakened.seedTicksTwelveLight : fight.awakened.seedTicks;
    special.span = special.left;
    special.seeds = seedLayout(pattern).map(({ dx, dy, light }) => ({ x: x + 1 + dx, y: y + 1 + dy, light, active: true, materialX: x + 1 + dx + (fight.shadow ? Common.data.site.realmOffset : 0), objects: {} }));
    special.clean = true;
  }
  else if (kind === 'screech') {
    special.blasts = fight.awakened?.screechBlasts ?? 3;
    // West to east. A normal set is one 60, one to four 40s and 20s. Awakened has its 80 and 100 on fixed spots
    // (3299 15610, 15758, 15899; 3285 23264) and rolls the other six, one of them 60 and one to three 40s.
    const fixed = fight.awakened?.fixedColumns ?? [];
    const open = [...Array(8).keys()].filter(index => !fixed.some(([at]) => at === index));
    const health = Array(8).fill(20);
    for (const [index, hp] of fixed)
      health[index] = hp;
    const strongest = open[Common.random(0, open.length - 1)];
    health[strongest] = 60;
    const others = () => open.filter(index => health[index] === 20);
    const forty = fixed.length ? others() : [strongest === 7 ? 6 : strongest + 1];
    health[forty[forty.length > 1 ? Common.random(0, forty.length - 1) : 0]] = 40;
    for (let i = 0, extra = Common.random(0, fixed.length ? 2 : 3); i < extra; i++) {
      const candidates = others();
      health[candidates[Common.random(0, candidates.length - 1)]] = 40;
    }
    const maximum = fight.awakened?.columnMaximum ?? Common.data.specials.columnHeadbar.maximum;
    const looks = Common.data.models.columnNormal;
    special.columns = Common.data.specials.columns.map(([columnX, columnY], index) => {
      const hp = health[index];
      const worldX = columnX - (fight.shadow ? Common.data.site.realmOffset : 0);
      const npc = fight.session.spawn(Common.data.npcs.column, worldX, columnY);
      npc.setMaxHitpoints(maximum);
      npc.setHitpoints(hp);
      // Live never shows the default hitpoints bar on a column: only the Shadow Realm's headbar 2 (3285 20990).
      npc.setHealthBarVisible(false);
      // Capture 3285 20976/20981: a 2x2 blocking safespot loc (47577) on each column tile in both realms.
      const offset = Common.data.site.realmOffset;
      const safes = {
        normal: Common.registerObject(fight.session.area, Common.data.objects.screechSafe, columnX, columnY),
        shadow: Common.registerObject(fight.session.area, Common.data.objects.screechSafe, columnX - offset, columnY),
      };
      // Capture 3281: every column rises with 10226 and graphic 2450 on its 2x2 footprint.
      npc.performAnimation(new Common.core.Animation(Common.data.animations.columnSpawn));
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]])
        Common.graphicAt(fight.player, Common.data.graphics.columnSpawn, worldX + dx, columnY + dy);
      return { materialX: columnX, x: worldX, y: columnY, hp, maximum, active: true, npc, safes, look: looks[Common.random(0, looks.length - 1)] };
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
  Common.sound(fight.player, Common.data.sounds.soulsLanding);
  for (const soul of fight.special.souls) {
    const npc = fight.session.spawn(fight.shadow ? Common.data.npcs.soulShadow : Common.data.npcs.soul, soul.materialX - (fight.shadow ? Common.data.site.realmOffset : 0), soul.y);
    if (!npc)
      continue;
    npc.setMaxHitpoints(1);
    npc.setHitpoints(1);
    npc.__whispererFight = fight;
    npc.__whispererSoul = soul.group;
    npc.performAnimation(new Common.core.Animation(Common.data.animations.soulSpawn));
    // They appear facing her (9/9 chants).
    Common.faceAt(npc, Common.core.Projectile.centreOf(fight.boss));
    soul.coloured = setSoulColour(npc, soul.group, fight.shadow);
    soul.npc = npc;
  }
}
/** The lost soul's set colours in the Shadow Realm (3281 2919: 12212 added with the destination colours of
 *  Oratio, Sanitas and Mors; Vita keeps the cache ones). 12211 in the normal realm has none. */
function setSoulColour(npc, group, shadow) {
  const dest = shadow ? Common.data.soulRecolours.groups[group] : null;
  if (!dest)
    return false;
  npc.setTypeCustomisation?.({ recolours: Common.data.soulRecolours.sources.map((from, index) => ({ from, to: dest[index] })) });
  return true;
}
/** Registered loc objects survive the scene rebuild a realm jump causes: the gateway drops a loc sent before
 *  the rebuild in the same tick, and ObjectManager.onRegionChange re-sends what is registered after it. */
function syncSeedObjects(fight, special) {
  const offset = Common.data.site.realmOffset;
  for (const seed of special.seeds) {
    seed.objects ??= {};
    for (const shadow of [false, true]) {
      const key = shadow ? 'shadow' : 'normal';
      if (!seed.active) {
        removeSeedObjects(fight, seed);
        continue;
      }
      if (seed.objects[key])
        continue;
      const id = shadow ? (seed.light ? Common.data.objects.seedLight : Common.data.objects.seedDark) : Common.data.objects.seedReal;
      // Capture 3285: every seed is a centrepiece (shape 10). Their loc types carry no shape list,
      // so the client draws them as nothing at any other shape.
      seed.objects[key] = Common.registerObject(fight.session.area, id, seed.materialX - (shadow ? offset : 0), seed.y);
    }
  }
}
function removeSeedObjects(fight, seed) {
  for (const key of ['normal', 'shadow']) {
    if (seed.objects?.[key]) {
      Common.leaveLoc(fight.session, Common.data.objects.blank, seed.objects[key].getLocation());
      seed.objects[key] = null;
    }
  }
}
/** A column that falls leaves the fallen loc until the special ends; then, as one still standing, the blank one. */
function removeColumn(fight, column, fallen = false) {
  Common.remove(column.npc);
  const { screechFallen, blank } = Common.data.objects;
  for (const key of ['normal', 'shadow']) {
    if (column.safes?.[key]) {
      const left = Common.leaveLoc(fight.session, fallen ? screechFallen : blank, column.safes[key].getLocation());
      column.safes[key] = fallen ? left : null;
    }
  }
}
function render(fight) {
  const special = fight.special;
  if (!special?.active)
    return;
  if (special.kind === 'seeds') {
    for (const seed of special.seeds)
      seed.x = seed.materialX - (fight.shadow ? Common.data.site.realmOffset : 0);
    syncSeedObjects(fight, special);
  }
  if (special.kind === 'screech')
    for (const column of special.columns) {
      if (!column.active)
        continue;
      const x = column.materialX - (fight.shadow ? Common.data.site.realmOffset : 0);
      column.x = x;
      // Capture 3285 20981: keep the column in view across the realm jump, as the boss does.
      column.npc.telejump(new Common.core.Location(x, column.y, 0));
      column.npc.setNpcTransformationId(fight.shadow ? Common.data.npcs.columnShadow : Common.data.npcs.column);
      columnHealth(fight, column);
    }
  if (special.kind === 'souls')
    for (const soul of special.souls) {
      if (soul.dead || !soul.npc)
        continue;
      const p = soul.npc.getLocation(), x = soul.materialX - (fight.shadow ? Common.data.site.realmOffset : 0);
      // Capture 3281 2919: the souls appear at the new tiles on the teleport tick, coloured by their set.
      soul.npc.telejump(new Common.core.Location(x, p.getY(), 0));
      soul.npc.setNpcTransformationId(fight.shadow ? Common.data.npcs.soulShadow : Common.data.npcs.soul);
      const coloured = setSoulColour(soul.npc, soul.group, fight.shadow);
      if (soul.coloured && !coloured)
        soul.npc.setTypeCustomisation?.(null);
      soul.coloured = coloured;
    }
}
/** Shadow columns show their HP in the headbar and the model (49311/49308/49309 for
 * 60/40/20, capture 3281); normal columns keep one of three looks for the whole special. */
function columnHealth(fight, column) {
  const bar = Common.data.specials.columnHeadbar;
  if (fight.shadow) {
    column.npc.showHeadbar(bar.id, { fill: Math.ceil(column.hp * bar.width / column.maximum) });
    // Full, over half, or less (3281; 3299 15610: 100 as 60, 80 and 60 as 40, 40 and 20 as 20).
    const hp = column.hp >= column.maximum ? 60 : column.hp > column.maximum / 2 ? 40 : 20;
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
  const awakenedSpan = fight.awakened && { souls: fight.awakened.soulTicks - 1, seeds: special.span }[special.kind];
  const start = special.activeAge + (special.kind === 'souls' ? 1 : 0), span = awakenedSpan || timer.ticks[special.kind];
  if (special.age <= start || special.timerDone)
    return;
  const remaining = start + span - special.age;
  if (remaining <= 0) {
    if (!special.timerDone) {
      // Live shows fill 0 on the last tick and removes the bar with it (3285 20965, 20987); the removal
      // follows a tick later, since a shown bar and its removal cannot share one update.
      fight.boss.showHeadbar(timer.headbar, { fill: 0 });
      special.timerDone = true;
      Common.later(1, () => {
        fight.boss.removeHeadbar(timer.headbar);
        fight.boss.setHealthBarVisible(true);
      });
    }
    return;
  }
  special.timerShown = true;
  // Her health bar is away while the timer shows (19 removed on every tick 35 is sent).
  fight.boss.setHealthBarVisible(false);
  fight.boss.removeHeadbar(Common.data.healthBar.id);
  fight.boss.showHeadbar(timer.headbar, { fill: Math.round(timer.width * remaining / span) });
}
/** `holdTicks`: ticks from the special's end until the realm exit (data.shadowExitTicks). The visited varbit (15065)
 * clears at hold - 1, with the fade out when the player is in the Shadow Realm; the teleport and fade in land at
 * hold (ordinary-world run 527/528, 602/603, 954/955; 3281 2939/2940), even when the player has already switched
 * back manually (varbit only: 698, 1033, 1103). The bind cast, or the next special, follows at hold + 1. */
function finish(fight, result, holdTicks = 0) {
  const kind = fight.special?.kind, hold = holdTicks;
  // Recorded: the depletion (58) and both "deter" lines are spam; "Leeches from the shadows hatch..." is a game message.
  if (!fight.special?.depleted)
    spam(fight.player, Common.data.messages.deplete);
  if (result === "seedsPerfect" || result === "seedsDone")
    spam(fight.player, Common.data.messages[result]);
  else if (result)
    fight.player.sendMessage(Common.data.messages[result]);
  clear(fight);
  fight.completed++;
  // A screech ends with 10254 four ticks after the last blast (ordinary-world run 152, 598, 1029).
  if (kind === 'screech')
    fight.at(1, () => fight.alive() && fight.boss.performAnimation(new Common.core.Animation(Common.data.animations.binding)));
  if (hold > 0) {
    // Hold the fight until the realm exit; the end effects play for the realm the player is in.
    fight.transitionUntil = fight.tick + hold;
    fight.nextAttack = fight.transitionUntil + 16;
    fight.exitFade = false;
    fight.at(hold - 1, () => {
      Common.setVisited(fight, false);
      if (fight.alive() && fight.shadow && fight.playerInRealm()) {
        fight.exitFade = true;
        Common.realmFadeOut(fight);
      }
      // Her stance goes now, or with the teleport when there is one (ordinary-world runs 197, 275, 356, 4033).
      else
        Common.stance(fight, null);
    });
    fight.at(hold, () => {
      const fading = fight.exitFade;
      fight.exitFade = false;
      if (fading && fight.playerInRealm()) {
        fight.setShadow(false);
        Common.realmFadeIn(fight);
      }
      Common.stance(fight, null);
      resume(fight);
    });
    return;
  }
  resume(fight);
}
function resume(fight) {
  fight.nextAttack = fight.tick + 16;
  // A crossed health threshold replaces the bind with the next special, on the teleport tick itself.
  if (fight.startedSpecials < fight.thresholds.length && fight.boss.getHitpoints() <= fight.thresholds[fight.startedSpecials]) {
    fight.nextAttack = fight.tick;
    return;
  }
  // The bind casts a tick after the exit (ordinary-world run 529, 604, 700, 956, 1035, 1105; 3299 15299 -> 15300).
  fight.at(1, () => {
    if (fight.alive() && !fight.special)
      fight.bind();
  });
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
    fight.player.sendMessage(Common.data.messages[fight.awakened && result === 'soulsPartial' ? 'soulsPartialAwakened' : result]);
    chantImpact(fight, result, special.rewarded);
    chantOutcome(fight, special, result);
    if (words.length)
      fight.player.getPacketSender().sendTypedMessage(Common.core.ChatType.NPC_SAY, `${whisper.from}| ${words.join(' ')}.`);
  }, true);
}
/**
 * The chant's result lands with its message: the impact and an area sound at the Whisperer (ordinary-world runs 252,
 * 352, 695, 734, 1100, 1110, 1432, 4030, 4517). Older failed chants also show it on her (rsprox 234/03285, 21479,
 * 21924 and 22144); the newer run shows the player alone (4030).
 */
function chantImpact(fight, result, rewarded) {
  const impact = Common.data.graphics.soulImpact, graphic = impact[realm(fight)];
  // Whom it lands on: the player for a failed chant or a set that gives them something (Vita, Oratio, Sanitas),
  // her for Mors, which hurts her.
  if (result !== 'soulsPartial' || fight.awakened || [0, 1, 2].some(group => rewarded.has(group)))
    fight.player.performGraphicInSlot(impact.slot, new Common.core.Graphic(graphic));
  // Awakened, she is healed by a Vita set left alive.
  if (result === 'soulsFull' || rewarded.has(3) || fight.awakened && !rewarded.has(0))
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
  const { rewarded } = special;
  if (fight.awakened && result !== 'soulsFull')
    turnedSets(fight, rewarded);
  else if (result === 'soulsFailed') {
    Common.damage(fight, 40, 40);
    // The player's hits of this tick have landed already, as at a volley's impact.
    player.getCombat().getHitQueue().landDueNow(Common.core.World.getProcessCycle());
    healBoss(fight, 75);
    return;
  }
  if (rewarded.has(0))
    player.heal(Math.floor(skills.getMaxLevel(Skill.HITPOINTS) * .2));
  if (rewarded.has(1))
    skills.setCurrentLevel(Skill.PRAYER, Math.min(skills.getMaxLevel(Skill.PRAYER), skills.getCurrentLevel(Skill.PRAYER) + Math.floor(skills.getMaxLevel(Skill.PRAYER) * .2)), true);
  if (rewarded.has(2))
    Common.sanityGain(fight, 15);
  if (rewarded.has(3))
    hurtBoss(fight, result === 'soulsFull' ? 75 : 50);
}
function healBoss(fight, amount) {
  const splat = Common.data.healSplat;
  fight.boss.heal(amount);
  fight.boss.showHitsplat?.(amount, { mine: splat, others: splat });
}
/** Awakened: every set left alive works for her (Wiki). Sanitas, Mors and Oratio as recorded with only Vita finished
 *  (3285 23359: 30 and 30 sanity, then 63, from a world that takes 15% off; prayer 73 to 33); Vita's heal is the Wiki's. */
function turnedSets(fight, rewarded) {
  const { player, awakened } = fight, skills = player.getSkillManager(), { Skill } = Common.core;
  if (!rewarded.has(1))
    skills.setCurrentLevel(Skill.PRAYER, Math.max(0, skills.getCurrentLevel(Skill.PRAYER) - awakened.soulFailPrayer), true);
  if (!rewarded.has(2))
    Common.damage(fight, awakened.soulFailSanity, awakened.soulFailSanity);
  if (!rewarded.has(3))
    Common.damage(fight, awakened.soulFailDamage);
  player.getCombat().getHitQueue().landDueNow(Common.core.World.getProcessCycle());
  if (!rewarded.has(0))
    healBoss(fight, awakened.soulFailHeal);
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
      removeColumn(fight, column, true);
      delete column.removeAt;
    }
  if (special.finishAt === special.age) {
    finish(fight, null, Common.data.shadowExitTicks.screech);
    return true;
  }
  if (pending)
    resolveBlast(fight, special, pending);
  return false;
}
/** The shot at the covering column (or the sanity of an uncovered player) a tick after the blast, the hitpoints and
 *  the columns' wear a tick after that. Both come a tick sooner for a player within 7 tiles of her centre. */
function resolveBlast(fight, special, pending) {
  const blastDamage = fight.awakened?.screechDamage ?? 45;
  const step = special.age - pending.castAge + pending.lead;
  if (step === 1) {
    if (pending.cover) {
      const { Projectile, Location } = Common.core, geometry = Common.data.specials.screechProjectile;
      fight.player.getPacketSender().sendProjectile(Projectile.centreOf(fight.boss), new Location(pending.cover.x, pending.cover.y, 0), 0, geometry.cycles, Common.data.projectiles.screech, geometry.startHeight, geometry.endHeight, 0, 0, geometry.angle, geometry.progress);
    }
    else
      // Capture 3285 20989: sanity and its 71 splat at the blast's +1, hitpoints at +2.
      Common.sanityLoss(fight, blastDamage);
    return;
  }
  if (step !== 2)
    return;
  if (!pending.cover) {
    // Capture 3285 20990: the hitpoints splat lands with the column hits on +2, not a tick later.
    Common.damage(fight, blastDamage, 0, true, 'screech');
    Common.landNow(fight);
  }
  for (const column of special.columns)
    if (column.active) {
      // Wiki: 20 a screech; the covering column loses all it has left (ordinary-world run 3943: 40 on a 40).
      const wear = column === pending.cover ? column.hp : 20;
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
    Common.faceAt(fight.boss, fight.player.getLocation());
    // Capture 3281: the announcement goes with the appearance, a tick after the teleport.
    fight.player.sendMessage(Common.data.messages[special.kind]);
  }
  if (special.age === 3) {
    animate(special.kind === 'souls' ? Common.data.animations.soulChant : special.kind === 'seeds' ? Common.data.animations.seeds : Common.data.animations.screech);
    if (special.kind === 'souls')
      Common.stance(fight, Common.data.animations.soulChant);
    if (special.kind === 'screech')
      Common.sounds(fight.player, Common.data.sounds.screechCharge);
  }
  if (special.kind === 'seeds' && special.age === 8)
    animate(Common.data.animations.screech);
  if (special.kind === 'seeds' && special.age === 10) {
    animate(Common.data.animations.screechHold);
    Common.stance(fight, Common.data.animations.screechHold);
  }
  if (!special.active) {
    if (special.age === ACTIVATION[special.kind]) {
      activate(fight, special.kind);
      if (special.kind === 'screech') {
        animate(Common.data.animations.screechHold);
        Common.stance(fight, Common.data.animations.screechHold);
      }
    }
    return;
  }
  if (special.kind === 'souls' && special.age === special.activeAge + 1)
    spawnSouls(fight);
  specialTimer(fight, special);
  if (special.kind === 'screech' && special.age === (fight.awakened?.screechSwitchTicks ?? 14)) {
    special.switchAllowed = false;
    Common.fragment(fight, false);
    // Recorded at +14 (3281: 2685), not when the last blast lands.
    spam(fight.player, Common.data.messages.deplete);
    special.depleted = true;
  }
  // She draws breath four ticks after each blast that is not the last.
  if (special.kind === 'screech' && special.blasts && special.age > 17 && (special.age - 21) % 6 === 0)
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
      removeSeedObjects(fight, seed);
      const last = seed.light && special.seeds.every(s => !s.light || !s.active);
      // The stomp that ends the special shows the hatch instead (3281: 2668, 3285: 21848).
      if (!last) {
        // Capture 3285 20938/20943: light 2460 normal / 2463 shadow, dark 2461 normal (2464 shadow is ours).
        const stomp = seed.light ? Common.data.graphics.seedStomp[realm(fight)] : Common.data.graphics.seedDarkStomp[realm(fight)];
        Common.graphicAt(fight.player, stomp, seed.x, seed.y);
        Common.sound(fight.player, Common.data.sounds.seedStomp);
      }
      if (!seed.light) {
        special.clean = false;
        Common.setSeedPerfect(fight, false);
        // Capture 3285 20943: the dark seed's hit lands on the stomp tick.
        Common.damage(fight, Common.random(...(fight.awakened?.darkSeed ?? [15, 25])));
        Common.landNow(fight);
      }
      if (last) {
        if (special.clean)
          Common.sanityGain(fight, 15);
        seedsEnd(fight, special, seed);
        finish(fight, special.clean ? 'seedsPerfect' : 'seedsDone', Common.data.shadowExitTicks.seeds);
        return;
      }
    }
    if (special.left <= 0) {
      Common.damage(fight, 75, 75);
      Common.setSeedPerfect(fight, false);
      seedsEnd(fight, special);
      finish(fight, 'seedsFailed', Common.data.shadowExitTicks.seeds);
    }
  }
  else if (special.kind === 'screech' && special.left <= 0) {
    animate(Common.data.animations.screechBlast);
    Common.sounds(fight.player, Common.data.sounds.screechBlast);
    fight.boss.performGraphic(new Common.core.Graphic(Common.data.graphics.screech, 0, fight.awakened?.screechBlastHeight ?? 125));
    screechWave(fight, special);
    const p = fight.player.getLocation();
    // Boss is south: cover consists of the 2x2 immediately north of a 2x2 column.
    const cover = special.columns.find(c => c.active && p.getX() >= c.x && p.getX() < c.x + 2 && p.getY() >= c.y + 2 && p.getY() < c.y + 4);
    const at = Common.core.Projectile.centreOf(fight.boss);
    const near = Math.max(Math.abs(p.getX() - at.getX()), Math.abs(p.getY() - at.getY())) <= 7;
    special.pendingBlast = { castAge: special.age, cover, lead: near ? 1 : 0 };
    special.left = --special.blasts ? 6 : Infinity;
    // The exit keeps its place after the last blast, near or far.
    if (!special.blasts)
      special.finishAt = special.age + 3;
    if (near)
      resolveBlast(fight, special, special.pendingBlast);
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
      fight.boss.performAnimation(new Common.core.Animation(Common.data.animations.soulResolve, Common.data.animations.soulResolveDelay));
      const result = special.souls.every(soul => soul.dead) ? 'soulsFull' : special.rewarded.size ? 'soulsPartial' : 'soulsFailed';
      soulsEnd(fight, special, result);
      finish(fight, null, Common.data.shadowExitTicks.souls);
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
  // No source: live shows Mors' hit as hitsplat 17 (other), not the player's 16 (ordinary-world run 253: 17, 50).
  const hit = new Common.core.HitDamage(amount, Common.core.HitMask.RED);
  fight.boss.getCombat().getHitQueue().addPendingDamage([hit]);
}
function clear(fight) {
  const special = fight.special;
  if (!special)
    return;
  for (const seed of special.seeds ?? [])
    removeSeedObjects(fight, seed);
  for (const column of special.columns ?? [])
    removeColumn(fight, column);
  for (const soul of special.souls ?? [])
    Common.remove(soul.npc);
  if (special.timerShown && !special.timerDone) {
    fight.boss.removeHeadbar(Common.data.specialTimer.headbar);
    fight.boss.setHealthBarVisible(true);
  }
  fight.special = null;
  Common.fragment(fight, false);
}
module.exports = { start, process, render, clear, soulDied, seedLayout, ACTIVATION };
