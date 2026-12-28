/**
 * The Blood Moon Rises: Lowerniel's two pre-final fights — First Blood with Vanescula and Veliaf, and the
 * hideout siege with Efaritay. Both use the one-wing ("lame wing") Drakan moveset. The recordings send
 * one game message from the fights, the red line when his blood orb bursts on the player (4288 t2730,
 * t2769; p1 t2145); every other cue below is an animation, spotanim, projectile, map graphic
 * or overhead line from the recordings.
 *
 * Sources: First Blood — rsprox `other-submissions/Blood_moon_rises_p1.txt` (attempts at ticks 7273-7283,
 * 7675-8348, 8473-8619, 8694-8987) and `unlabelled/rsprox-4288-rev239.txt` ticks 18695-19443 (death, then the
 * recorded success ending in the escape teleport at 19445). Siege — p3 ticks 392-1666 and 4288 ticks
 * 24227-26114. Wiki: "The Blood Moon Rises" guide (First Blood and siege sections) and its transcript
 * ("Fighting Drakan", "Getting hit by the spear attack too many times", "Fighting Lowerniel").
 *
 * Recorded in both fights:
 * - The spear combo: telegraph (14318) two ticks, ready (14320) on the third with spotanims 3934/3943 and
 *   sound 11579, then a jab a tick (14322 left, 14324 right), a slam spin (14326) ending longer combos.
 *   A swing only lands on a player within three tiles who did not roll (myq6_strafe, 14239) on its tick or
 *   the one before: 4288 ticks 19206-19226 show the roll on the jab tick each time.
 * - First Blood's sparkle cycle rides on that combo: at the ready tick two sparkling tiles (map graphics
 *   3834+) appear in a line away from Drakan, the nearer one a single roll away; the roll onto it on the
 *   jab tick dodges, and the sparkle id climbs 3834, 3835, ... as dodges land, stopping at 3840. In both
 *   4288 attempts the first damage he takes comes right after the fourth dodged cycle (Wiki: "3-5"). The
 *   sparkles also stop below 2,900 HP (Wiki), after which the telegraph is the only cue.
 * - Stab (telegraph 14328, strike 14330 with spotanim 3891, 2 or 4 ticks later) down the facing line, and
 *   swipe (14334, then 14336 two ticks later) in a semicircle, in clusters with the combo (4288 siege, e.g.
 *   25663-25681). Single blood orbs (14312,
 *   spotanims 3867-3872, projectiles 3874-3879) at range.
 * - Vanescula's overheads: "You're supposed to avoid the spear!" after every third spear hit taken (Wiki:
 *   hit by the spear attack too many times; 4288 tick 19208 follows the third jab hit), and coaching lines
 *   through the fight: "Keep him busy!", "Keep dodging! I have an angle...", "I can't do this alone! put up
 *   a fight!", "Almost there..." (Wiki transcript) plus "One of you needs to start pulling your weight!" and
 *   "Maybe if you weren't so busy eating, I could make us an opening!" (p1 only).
 * - Efaritay (myq6_efaritay_combat, at 3167,7851) casts her hallowed attack (projectile 3844, impact spotanim
 *   3845) at the boss about every six ticks; every recorded splat from it is a 0, so it is a visual only here.
 *   "Hallowed judgement!" about every 51 ticks (4288 siege: 25669, 25720, 25771, ...), the first 5-15 ticks into
 *   each attempt, and "Create some distance for me, <player>!" when he is on top of her (Wiki). Two ticks after
 *   the judgement the player and she glow (3991) and the player is healed 19, over the maximum too (99 to 118 at
 *   24632, 25095 and 25671): all 33 of them, each with sound 11733 at her tile.
 * - Veliaf's battleaxe shout, "Raarrrrrgggggghhhhhhh!" (4288 19321 and 19435): rampage 1056, sound 2538, and the
 *   player shouts and glows (2112) with him. None of the player's levels changes.
 *
 * Random in the recordings (rolled here inside the recorded ranges):
 * - Which attack comes next and the gaps between them, combo length and jab order, stab versus swipe, where
 *   the safe sparkles fall, and every damage roll: First Blood swings 6-16, stab 12-18, swipe 14-23, orbs
 *   1-20 (Wiki); siege specials start at 12-19 and grow to about 40-50 by 58% HP (Wiki), scaled here
 *   between those ends.
 *
 * Ours (no source pins these down; kept minimal):
 * - Vanescula's coaching lines cycle on a timer (their exact triggers are not in the Wiki), the spear line
 *   fires on every third spear hit, Veliaf's shout comes 83-150 ticks after Drakan can be hurt and 114-150 after
 *   the last one (83 and 114 recorded, and none in the 145 ticks of the lost attempt), the one-tile roll is recognised from the player's walk click, and the
 *   scripted melee tick (chip 1-3 through Protect from Melee, 7-20 without) stands in for his engine melee.
 */
const ANIM = Object.freeze({
  melee: 14310, magic: 14312, telegraph: 14318, ready: 14320,
  jabLeft: 14322, jabRight: 14324, spin: 14326,
  stabTelegraph: 14328, stab: 14330, swipeTelegraph: 14334, swipe: 14336, roll: 14239,
});
const SPOT = Object.freeze({
  stabHit: 3891, ready: 3934, jabLeft: 3938, jabRight: 3936, spin: 3940, underglow: 3943,
  comboParticles: [3909, 3910], comboParticlesSlow: [3919, 3920],
  boltSpawn: [3867, 3868, 3869, 3870, 3871, 3872],
});
const PROJECTILE = Object.freeze({ orb: [3874, 3875, 3876, 3877, 3878, 3879], hallow: 3844 });
const SPARKLE = Object.freeze({ first: 3834, last: 3840 });
const ARENAS = Object.freeze({
  "first-blood": { minX: 2688, maxX: 2735, minY: 7810, maxY: 7880, z: 0 },
  siege: { minX: 3155, maxX: 3181, minY: 7823, maxY: 7863, z: 1 },
});
const STEP = Object.freeze({ north: [0, 1], east: [1, 0], south: [0, -1], west: [-1, 0] });
const COACHING = Object.freeze([
  "Keep him busy!", "Keep dodging! I have an angle...", "I can't do this alone! put up a fight!",
  "Almost there...", "One of you needs to start pulling your weight!",
  "Maybe if you weren't so busy eating, I could make us an opening!",
]);
const JUDGEMENT = Object.freeze({ anim: 14062, spot: 3846, spotSlot: 20, glow: 3991, glowSlot: 11, heal: 19,
  splat: Object.freeze({ mine: 6, others: 6 }), healDelay: 2, every: 51, sound: 11733, soundDelay: 10, soundRange: 11, soundSize: 2 });
const RAMPAGE = Object.freeze({ anim: 1056, glow: 2112, glowSlot: 2, sound: 2538, line: "Raarrrrrgggggghhhhhhh!" });
const SPEAR_LINE = "You're supposed to avoid the spear!";
const DODGES_TO_UNLOCK = 4; // 4288: first damage right after the fourth dodged cycle in both attempts (Wiki 3-5)

const roll = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

module.exports = function createLowernielEarly({ api, hit }) {
  const { Animation, Graphic, Location, PrayerHandler, Projectile, World } = api.core;

  function state(fight) {
    fight.lwEarly ??= {
      nextAt: World.getProcessCycle() + 3, meleeAt: 0, combo: null, aoe: null, orb: null,
      rolledAt: -99, spearHits: 0, coachAt: World.getProcessCycle() + 120, coachIndex: 0,
      lastLineAt: -999, spotSlot: 9,
      hallowAt: World.getProcessCycle() + 6, judgementAt: World.getProcessCycle() + roll(5, 15), healAt: 0,
      distanceLineAt: 0, rampageAt: 0,
    };
    return fight.lwEarly;
  }
  function cleanup(fight) {
    if (fight) fight.lwEarly = null;
  }
  function arena(fight) { return ARENAS[fight.mode] ?? ARENAS.siege; }
  function tile(fight, x, y) { return new Location(x, y, arena(fight).z); }
  function prayerOn(player, prayer) { return (player.getPrayerActive?.() ?? [])[prayer] === true; }
  function anim(npc, id) { npc.performAnimation?.(new Animation(id)); }
  function spotOn(fight, npc, id, delay = 0) {
    const lw = state(fight);
    lw.spotSlot = lw.spotSlot >= 99 ? 10 : lw.spotSlot + 1;
    npc.performGraphicInSlot?.(lw.spotSlot, delay ? Graphic.delayed(id, delay) : new Graphic(id));
  }
  function graphicAt(fight, id, x, y) {
    fight.player.getPacketSender?.()?.sendGraphic?.(new Graphic(id), tile(fight, x, y));
  }
  function footprint(boss) {
    const loc = boss.getLocation();
    return { x: loc.getX(), y: loc.getY(), size: boss.getSize?.() ?? 2 };
  }
  function distanceTo(px, py, fp) {
    const dx = px < fp.x ? fp.x - px : px > fp.x + fp.size - 1 ? px - (fp.x + fp.size - 1) : 0;
    const dy = py < fp.y ? fp.y - py : py > fp.y + fp.size - 1 ? py - (fp.y + fp.size - 1) : 0;
    return Math.max(dx, dy);
  }
  function playerDistance(fight) {
    const p = fight.player.getLocation();
    return distanceTo(p.getX(), p.getY(), footprint(fight.boss));
  }
  function facing(fight) {
    const fp = footprint(fight.boss), p = fight.player.getLocation();
    const dx = p.getX() - (fp.x + (fp.size - 1) / 2), dy = p.getY() - (fp.y + (fp.size - 1) / 2);
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "east" : "west";
    return dy >= 0 ? "north" : "south";
  }
  /** Siege specials grow from 12-19 at 2,550 HP to about 40-50 at 1,740 (Wiki); ours interpolates between. */
  function siegeScale(fight) {
    const hp = fight.boss.getHitpoints();
    const grown = Math.min(1, Math.max(0, (2550 - hp) / 810));
    return 1 + grown * 1.1;
  }
  function scaled(fight, min, max) {
    return fight.mode === "siege" ? Math.round(roll(min, max) * siegeScale(fight)) : roll(min, max);
  }
  function approach(fight) {
    const boss = fight.boss, p = fight.player.getLocation(), fp = footprint(boss);
    if (distanceTo(p.getX(), p.getY(), fp) <= 1) return;
    const cx = fp.x + (fp.size - 1) / 2, cy = fp.y + (fp.size - 1) / 2;
    boss.getMovementQueue?.().walkStep?.(Math.sign(p.getX() - cx), Math.sign(p.getY() - cy));
  }

  // --- Vanescula's coaching (First Blood) ---
  function say(fight, now, npc, text) {
    const lw = state(fight);
    if (!npc || now - lw.lastLineAt < 60) return;
    lw.lastLineAt = now;
    npc.forceChat?.(text);
  }
  function spearHit(fight, now) {
    const lw = state(fight);
    lw.spearHits++;
    if (fight.mode !== "first-blood" || lw.spearHits % 3 !== 0) return;
    say(fight, now, fight.allies?.[0], SPEAR_LINE);
  }
  function coaching(fight, now) {
    const lw = state(fight);
    if (fight.mode !== "first-blood" || now < lw.coachAt) return;
    say(fight, now, fight.allies?.[0], COACHING[lw.coachIndex++ % COACHING.length]);
    lw.coachAt = now + roll(90, 140);
  }

  // --- Veliaf's battleaxe shout (First Blood) ---
  function rampage(fight, now) {
    const lw = state(fight), veliaf = fight.veliaf, player = fight.player;
    if (!veliaf || fight.mode !== "first-blood" || !fight.damageUnlocked) return;
    if (!lw.rampageAt) lw.rampageAt = now + roll(83, 150);
    if (now < lw.rampageAt) return;
    lw.rampageAt = now + roll(114, 150);
    anim(veliaf, RAMPAGE.anim);
    const at = veliaf.getLocation();
    player.getPacketSender?.()?.sendAreaSound?.(RAMPAGE.sound, at.getX(), at.getY(), at.getZ(), 1, 0, 5);
    for (const who of [veliaf, player]) {
      who.forceChat?.(RAMPAGE.line);
      who.performGraphicInSlot?.(RAMPAGE.glowSlot, new Graphic(RAMPAGE.glow));
    }
  }

  // --- the spear combo ---
  function sparklesShown(fight) {
    return fight.mode === "first-blood" && !fight.damageUnlocked &&
      fight.boss.getHitpoints() > 2900 && (fight.lungesDodged ?? 0) < SPARKLE.last - SPARKLE.first + 1;
  }
  /**
   * The sparkling pair: one roll from the player, away from Drakan where the ground allows (Wiki: "at least one
   * tile back"). Ours: against a wall it falls back to a sideways roll, then to any open tile, so a cornered player
   * is never left without a sparkle (the gate would otherwise never open).
   */
  function safeTiles(fight) {
    const a = arena(fight), playerLoc = fight.player.getLocation(), fp = footprint(fight.boss);
    let awayX = Math.sign(playerLoc.getX() - (fp.x + (fp.size - 1) / 2));
    let awayY = Math.sign(playerLoc.getY() - (fp.y + (fp.size - 1) / 2));
    if (!awayX && !awayY) awayX = 1;
    const dot = ([dx, dy]) => dx * awayX + dy * awayY;
    const candidates = [[awayX, awayY], [awayX, 0], [0, awayY],
      [-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]]
      .filter(([dx, dy], i, all) => (dx || dy) && all.findIndex(([x, y]) => x === dx && y === dy) === i)
      .map((step, order) => ({ step, order, rank: dot(step) > 0 ? 0 : dot(step) === 0 ? 1 : 2 }))
      .sort((p, q) => p.rank - q.rank || p.order - q.order)
      .map(({ step }) => step);
    const region = api.core.RegionManager;
    for (const [dx, dy] of candidates) {
      const x = playerLoc.getX() + dx, y = playerLoc.getY() + dy;
      if (x < a.minX || x > a.maxX || y < a.minY || y > a.maxY) continue;
      if (region.blocked(tile(fight, x, y), fight.area)) continue;
      if (!region.canMove(playerLoc.getX(), playerLoc.getY(), x, y, a.z, 1, 1, fight.area)) continue;
      const farX = x + dx, farY = y + dy;
      const far = farX >= a.minX && farX <= a.maxX && farY >= a.minY && farY <= a.maxY &&
        !region.blocked(tile(fight, farX, farY), fight.area) ? [farX, farY] : null;
      return { near: [x, y], far, dx, dy };
    }
    return null;
  }
  function startCombo(fight, now) {
    const boss = fight.boss;
    let swings;
    if (sparklesShown(fight)) swings = [Math.random() < 0.5 ? "left" : "right"];
    else {
      const count = fight.mode === "siege" ? roll(2, 3) : (boss.getHitpoints() >= 2700 ? 2 : roll(2, 3));
      swings = Array.from({ length: count }, () => (Math.random() < 0.5 ? "left" : "right"));
      if (Math.random() < 0.3) swings.push("spin");
    }
    state(fight).combo = {
      swings, at: now, safe: null, pending: null, tookHit: false, dodgedAny: false,
    };
  }
  function registerDodge(fight) {
    fight.lungesDodged = (fight.lungesDodged ?? 0) + 1;
    if (!fight.damageUnlocked && fight.lungesDodged >= DODGES_TO_UNLOCK) {
      fight.damageUnlocked = true;
      fight.boss.setFlag?.("combat:no-retaliate", false);
      fight.boss.getCombat?.()?.attack?.(fight.player);
    }
  }
  function processCombo(fight, now) {
    const lw = state(fight), combo = lw.combo, boss = fight.boss;
    if (!combo) return false;
    const step = now - combo.at;
    if (step <= 1) {
      approach(fight);
      anim(boss, ANIM.telegraph);
      if (step === 0) {
        const [left, right] = SPOT.comboParticles;
        spotOn(fight, boss, combo.swings[0] === "right" ? right : left);
        spotOn(fight, boss, combo.swings[1] === "right" ? right : left, 20);
      }
      return true;
    }
    if (step === 2) {
      anim(boss, ANIM.ready);
      spotOn(fight, boss, SPOT.ready);
      spotOn(fight, boss, SPOT.underglow);
      if (combo.swings.includes("spin")) for (const id of SPOT.comboParticlesSlow) spotOn(fight, boss, id, 10);
      const loc = boss.getLocation();
      fight.player.getPacketSender?.()?.sendAreaSound?.(11579, loc.getX(), loc.getY(), arena(fight).z, 1, 0, 15);
      if (sparklesShown(fight)) {
        combo.safe = safeTiles(fight);
        if (combo.safe) {
          const id = Math.min(SPARKLE.last, SPARKLE.first + (fight.lungesDodged ?? 0));
          graphicAt(fight, id, combo.safe.near[0], combo.safe.near[1]);
          if (combo.safe.far) graphicAt(fight, id, combo.safe.far[0], combo.safe.far[1]);
        }
      }
      return true;
    }
    resolveSwing(fight, now);
    const swing = combo.swings.shift();
    if (swing) {
      if (swing === "spin") { anim(boss, ANIM.spin); spotOn(fight, boss, SPOT.spin); }
      else {
        anim(boss, swing === "left" ? ANIM.jabLeft : ANIM.jabRight);
        spotOn(fight, boss, swing === "left" ? SPOT.jabLeft : SPOT.jabRight);
      }
      combo.pending = now;
      return true;
    }
    if (combo.safe && combo.dodgedAny && !combo.tookHit) registerDodge(fight);
    lw.combo = null;
    lw.nextAt = now + (fight.mode === "siege" ? roll(2, 5) : roll(3, 6));
    return true;
  }
  /**
   * Live rolls on the swing's own tick (4288 19214, 19220, 19226). Here NPCs run before players, so a click
   * reaching the server that tick moves the player after the swing animates: the swing is judged a tick
   * later, on a roll that tick or the one before, onto the near sparkle when there is one.
   */
  function resolveSwing(fight, now) {
    const lw = state(fight), combo = lw.combo, swungAt = combo.pending;
    if (swungAt === undefined || swungAt === null) return;
    combo.pending = null;
    const p = fight.player.getLocation();
    const onSafe = !combo.safe || (p.getX() === combo.safe.near[0] && p.getY() === combo.safe.near[1]);
    if (lw.rolledAt >= swungAt - 1 && onSafe) combo.dodgedAny = true;
    else if (playerDistance(fight) <= 3) {
      combo.tookHit = true;
      hit(fight, scaled(fight, 6, 16));
      spearHit(fight, now);
    }
  }

  // --- stab (facing line) and swipe (semicircle) ---
  function startCleave(fight, now, kind) {
    anim(fight.boss, kind === "stab" ? ANIM.stabTelegraph : ANIM.swipeTelegraph);
    // 4288 siege: the stab strikes 2 or 4 ticks after its telegraph (25663/65, 25707/11), the swipe 2 (25676/78).
    const delay = kind === "stab" && Math.random() < 0.5 ? 4 : 2;
    state(fight).aoe = { kind, at: now + delay, face: facing(fight) };
  }
  function processCleave(fight, now) {
    const lw = state(fight), aoe = lw.aoe;
    if (!aoe || now < aoe.at) return false;
    const boss = fight.boss, fp = footprint(boss), p = fight.player.getLocation();
    const [fx, fy] = STEP[aoe.face];
    if (aoe.kind === "stab") {
      anim(boss, ANIM.stab);
      spotOn(fight, boss, SPOT.stabHit, 7);
      const vertical = fx === 0;
      const inLine = vertical ? p.getX() >= fp.x && p.getX() < fp.x + fp.size
        : p.getY() >= fp.y && p.getY() < fp.y + fp.size;
      if (inLine && playerDistance(fight) <= 5) { hit(fight, scaled(fight, 12, 18)); spearHit(fight, now); }
    } else {
      anim(boss, ANIM.swipe);
      spotOn(fight, boss, SPOT.underglow);
      const cx = fp.x + (fp.size - 1) / 2, cy = fp.y + (fp.size - 1) / 2;
      if ((p.getX() - cx) * fx + (p.getY() - cy) * fy >= 0 && playerDistance(fight) <= 2)
        hit(fight, scaled(fight, 14, 23));
    }
    lw.aoe = null;
    lw.nextAt = now + (fight.mode === "siege" ? roll(2, 5) : roll(3, 6));
    return true;
  }

  // --- blood orbs ---
  function startOrb(fight, now) {
    anim(fight.boss, ANIM.magic);
    spotOn(fight, fight.boss, SPOT.boltSpawn[roll(0, 5)]);
    state(fight).orb = { at: now, fired: false };
  }
  function processOrb(fight, now) {
    const lw = state(fight), orb = lw.orb;
    if (!orb) return false;
    if (!orb.fired && now >= orb.at + 1) {
      orb.fired = true;
      const b = fight.boss.getLocation(), p = fight.player.getLocation();
      const from = new Location(b.getX() + 1, b.getY() + 1, arena(fight).z);
      new Projectile(from, tile(fight, p.getX(), p.getY()), fight.player,
        PROJECTILE.orb[roll(0, 5)], 17, 43, 40, 20, fight.area).sendProjectile?.();
      return true;
    }
    if (now < orb.at + 3) return true;
    if (!prayerOn(fight.player, PrayerHandler.PROTECT_FROM_MAGIC)) {
      hit(fight, roll(1, 20));
      fight.player.sendMessage("<col=ff3045>You're badly hurt by the exploding blood orb!</col>");
    }
    lw.orb = null;
    lw.nextAt = now + (fight.mode === "siege" ? roll(2, 5) : roll(3, 6));
    return true;
  }

  // --- Efaritay (siege) ---
  function processEfaritay(fight, now) {
    const ef = fight.efaritay;
    if (!ef || fight.mode !== "siege") return;
    const lw = state(fight), boss = fight.boss;
    if (boss.getHitpoints() > 0 && now >= lw.hallowAt) {
      lw.hallowAt = now + 6;
      const from = ef.getLocation(), to = boss.getLocation();
      new Projectile(from, to, boss, PROJECTILE.hallow, 17, 60, 40, 20, fight.area).sendProjectile?.();
      spotOn(fight, boss, 3845, 17);
    }
    if (now >= lw.judgementAt) {
      lw.judgementAt = now + JUDGEMENT.every;
      lw.healAt = now + JUDGEMENT.healDelay;
      ef.forceChat?.("Hallowed judgement!");
      anim(ef, JUDGEMENT.anim);
      ef.performGraphicInSlot?.(JUDGEMENT.spotSlot, new Graphic(JUDGEMENT.spot));
    }
    if (lw.healAt && now >= lw.healAt) {
      lw.healAt = 0;
      const player = fight.player, hp = player.getHitpoints();
      for (const who of [ef, player]) who.performGraphicInSlot?.(JUDGEMENT.glowSlot, new Graphic(JUDGEMENT.glow));
      const ceiling = player.getSkillManager().getMaxLevel(api.core.Skill.HITPOINTS) + JUDGEMENT.heal;
      player.setHitpoints(Math.max(hp, Math.min(ceiling, hp + JUDGEMENT.heal)));
      player.showHitsplat(JUDGEMENT.heal, JUDGEMENT.splat);
      const at = ef.getLocation();
      player.getPacketSender?.()?.sendAreaSound?.(JUDGEMENT.sound, at.getX(), at.getY(), at.getZ(), 1, JUDGEMENT.soundDelay, JUDGEMENT.soundRange, JUDGEMENT.soundSize);
    }
    if (now >= lw.distanceLineAt) {
      const el = ef.getLocation(), fp = footprint(boss);
      if (distanceTo(el.getX(), el.getY(), fp) <= 2) {
        ef.forceChat?.(`Create some distance for me, ${fight.player.getDisplayName?.() ?? fight.player.getUsername?.()}!`);
        lw.distanceLineAt = now + 120;
      }
    }
  }

  function processFight(fight, now) {
    const lw = state(fight), player = fight.player, boss = fight.boss;
    if (!boss || boss.getHitpoints?.() <= 0 || !player || player.getHitpoints?.() <= 0) return;
    coaching(fight, now);
    rampage(fight, now);
    processEfaritay(fight, now);
    if (processCombo(fight, now) || processCleave(fight, now) || processOrb(fight, now)) return;
    // Ours: a scripted melee tick stands in for his engine melee (the area resets his attack timer).
    if (playerDistance(fight) <= 1 && now >= lw.meleeAt) {
      lw.meleeAt = now + 4;
      anim(boss, ANIM.melee);
      hit(fight, prayerOn(player, PrayerHandler.PROTECT_FROM_MELEE) ? roll(1, 3) : roll(7, 20));
      return;
    }
    if (now < lw.nextAt) return;
    const pick = roll(1, 100), dist = playerDistance(fight);
    if (fight.mode === "siege") {
      if (pick < 55) startCombo(fight, now);
      else if (pick < 70) startCleave(fight, now, "stab");
      else if (pick < 85) startCleave(fight, now, "swipe");
      else if (pick < 95 && dist > 2) startOrb(fight, now);
      else lw.nextAt = now + 2;
    } else {
      if (pick < 50) startCombo(fight, now);
      else if (pick < 65) startCleave(fight, now, "stab");
      else if (pick < 75) startCleave(fight, now, "swipe");
      else if (pick < 85 && dist > 2) startOrb(fight, now);
      else lw.nextAt = now + 2;
    }
    processCombo(fight, now); // the first telegraph tick is the start tick
  }

  /**
   * The player's one-tile roll (myq6_strafe) is a walk click in this server: during a combo, note it for the
   * dodge check and play the roll animation. Ordinary movement is left alone.
   */
  function onWalkRoute(event, fight) {
    if (!fight || !["first-blood", "siege"].includes(fight.mode) || fight.finished || fight.ending) return false;
    if (!fight.lwEarly?.combo) return false;
    const player = event?.player, dest = event?.destination;
    if (!player || player !== fight.player || !dest) return false;
    const x = Number(dest.x ?? dest.getX?.()), y = Number(dest.y ?? dest.getY?.()), z = Number(dest.z ?? dest.getZ?.());
    const cur = player.getLocation();
    if (![x, y, z].every(Number.isInteger) || z !== arena(fight).z) return false;
    if (Math.max(Math.abs(x - cur.getX()), Math.abs(y - cur.getY())) !== 1) return false;
    state(fight).rolledAt = World.getProcessCycle();
    player.performAnimation?.(new Animation(ANIM.roll));
    return false;
  }

  return { process: processFight, onWalkRoute, cleanup, state };
};
