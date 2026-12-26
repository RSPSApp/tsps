/**
 * The Blood Moon Rises: the final Lowerniel duel on the castle roof in Vampyrium.
 *
 * Source: rsprox `other-submissions/Blood_moon_rises_p6.txt`, five attempts (ticks 98-252, 301-1487, 1553-2904,
 * 2970-4192, 4294-5621; the player dies in each, so no attempt shows the kill), and the Wiki's "Night of the Blood
 * Moon" phase sections. The recording carries no chat, overhead or game message from Drakan or the fight, so this
 * script sends none: every cue is an animation, spotanim, projectile, map graphic or area sound of the recording.
 *
 * Deterministic in every attempt:
 * - Phase 2 starts the first tick Drakan is below 2,100 HP: the obliterate (14347), twelve portals the tick after,
 *   phase-out five ticks after the obliterate (689/694, 1930/1935, 3422/3427, 4710/4715).
 * - The wave clocks, counted from each phase-out: south portals fire every 6 ticks from +12, north every 8 from +14,
 *   east every 11 from +17 in the first cycle; +8/+10/+13 in later ones. The "pincers" are just south and north
 *   coinciding. Drakan returns at about +65 (first cycle) or +37 (later).
 * - On every return: the sacrifice and the strike volley one tick after the phase-in, the strikes land four ticks
 *   later, the three-swing follow-up combo telegraphs on the next tick, and he phases out again five ticks after its
 *   last swing. A first-cycle sacrifice costs him 150-155 HP; every later one 76-87.
 * - Wave cycles repeat while he is at 1,800 HP or more after the follow-up (cycles ended at 1,797, 1,746, 1,681,
 *   1,744; continued at 1,897, 1,863, 1,876); lunge cycles while he is at 600 or more (ended at 550, 557, 577, 513;
 *   continued at 796, 641, 761, 762, 702). So a perfect follow-up dodge (the Wiki's 155 / 80 punish hit) usually ends
 *   the sequence early, as the Wiki says. Either way the phase ends with a phase-out and a phase-in three ticks later
 *   on (2512, 7839), and the portals despawn in between. The Wiki's cap of three cycles is kept.
 * - Combo timing: telegraph (14317) on two ticks, ready (14319) on the third, then one swing a tick (14321 left,
 *   14323 right, 14325 the slam). Stab (14327) strikes four ticks after its telegraph, swipe (14333) five.
 * - A lunge's afterimages appear on one tick and the strike (3893) lands two ticks later.
 * - He heals half (floored) of every hit he lands; the melee chip through Protect from Melee is 2-3.
 *
 * Random in the recording (rolled here inside the recorded ranges):
 * - Combo length (2 swings at the start; 2-3 without the slam through the blood-magic phase until about
 *   1,500 HP; 3-4 with the slam after — Wiki), left/right order, stab versus swipe and when either is used
 *   (first seen at 2,624 / 2,577 / 2,570 / 2,525 HP), single orbs in phase 2 (Wiki: until about 1,500),
 *   the spacing between attacks, where he phases back in.
 * - Lunges per cycle (3-6 recorded, the Wiki says four), the gap between them (4-13 ticks), the first lunge 10-15
 *   ticks after the phase-out, the phase-in 5-9 after the last; the first appearance's side and which way the three
 *   appearances turn through 90 degrees (Wiki) to the attacking side.
 * - Every damage roll: swings 9-21, stab 16-24, swipe 17-23, waves 14-16 (recorded); lunges 20-30 and orbs up to 20
 *   (Wiki). Ours: the strike volley's 80-109 (Wiki "80+") and pool/lightning 20-30, unprotected melee 7-31, pool
 *   lifetime, hazard frequency and where they land.
 * - Waves, pools and lightning disable overhead prayers only (Wiki). A wave is crossed by running straight past it
 *   by four tiles (Wiki); Ours: that is judged three ticks after it fires, within a tile of the straight line.
 * - The punish (Wiki 155 / 80) goes to the player's next damaging hit only, and an unspent one is dropped when he
 *   phases out.
 */
const ANIM = Object.freeze({
  melee: 14309, magic: 14311, phaseOut: 14313, phaseIn: 14314,
  telegraph: 14317, ready: 14319, jabLeft: 14321, jabRight: 14323, spin: 14325,
  stabTelegraph: 14327, stab: 14329, swipeTelegraph: 14333, swipe: 14335,
  obliterate: 14347, portalSpawn: 14173, portalDespawn: 14175, roll: 14238,
});
const SPOT = Object.freeze({
  turnLeft: 3882, turnRight: 3883, turnBack: 3884, stabHit: 3892, lungeHit: 3893,
  comboParticles: [3909, 3910], comboParticlesSlow: [3921, 3922, 3923, 3924, 3925, 3926, 3927, 3928],
  phaseOut: 3929, phaseIn: 3930, telegraphReady: 3933, jabRight: 3935, jabLeft: 3937, spin: 3939,
  underglow: 3943, boltSpawn: [3867, 3868, 3869, 3870, 3871, 3872],
});
const PROJECTILE = Object.freeze({ wave: 1784, bolt: [3874, 3875, 3876, 3877, 3878, 3879] });
const GRAPHIC = Object.freeze({
  poolSpawn: 3856, poolBurst: 3859, poolDespawn: 3860, lightningShadow: 1447, lightning: 1794, slamDust: 2953,
});
const SOUND = Object.freeze({
  comboTelegraph: [11756, 11753, 11756, 11757], slam: 11749, portalFire: 11654, thunder: [11979, 11980],
});
const PORTAL_ID = 16206; // drakan_final_portal
const AFTERIMAGE_ID = 16208; // lowerniel_drakan_afterimage_holder
// Portal tiles from the adds at 690-692; each fires from its centre (+1, +1) at four tiles of the arena's edge.
const PORTALS = Object.freeze({
  south: [[2496, 7850], [2500, 7850], [2504, 7850], [2508, 7850]],
  north: [[2496, 7825], [2500, 7825], [2504, 7825], [2508, 7825]],
  east: [[2515, 7832], [2515, 7836], [2515, 7840], [2515, 7844]],
});
const WAVES = Object.freeze({
  period: { south: 6, north: 8, east: 11 },
  first: { south: 12, north: 14, east: 17, lastLaunch: 62, back: 65 },
  later: { south: 8, north: 10, east: 13, lastLaunch: 35, back: 37 },
});
const ARENA = Object.freeze({ minX: 2495, maxX: 2514, minY: 7823, maxY: 7853, z: 3 });
const RETURN_TILE = Object.freeze([2512, 7839]);
const DIRECTIONS = Object.freeze(["north", "east", "south", "west"]);
const STEP = Object.freeze({ north: [0, 1], east: [1, 0], south: [0, -1], west: [-1, 0] });
const HP = Object.freeze({ max: 3000, phase2: 2100, phase3: 900, cleaves: 2700, orbsEnd: 1500, cleavesReturn: 1250,
  waveRepeat: 1800, lungeRepeat: 600 });
const MAX_CYCLES = 3;

const roll = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

module.exports = function createLowerniel({ api, hit }) {
  const { Animation, Graphic, Location, PrayerHandler, Projectile, World } = api.core;
  const tile = (x, y) => new Location(x, y, ARENA.z);
  const prayerOn = (player, prayer) => (player.getPrayerActive?.() ?? [])[prayer] === true;

  function state(fight) {
    fight.lw ??= {
      nextSpecialAt: 0, meleeAt: 0, combo: null, aoe: null, orb: null, followup: false,
      waves: null, waveCycle: 0, waveImmuneUntil: 0, portals: [],
      lunge: null, lungesLeft: 0, nextLungeAt: 0, afterimages: [],
      pools: [], poolAt: 0, lightning: [], lightningAt: 0,
      punish: 0, untargetable: false, spotSlot: 9, volley: null, step: null,
    };
    return fight.lw;
  }

  function cleanup(fight) {
    const lw = fight?.lw;
    if (!lw) return;
    for (const npc of [...lw.portals.map(portal => portal.npc), ...lw.afterimages]) api.removeNpc(npc);
    lw.portals = [];
    lw.afterimages = [];
  }

  // --- helpers ---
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
  function inArena(x, y) {
    return x >= ARENA.minX && x <= ARENA.maxX && y >= ARENA.minY && y <= ARENA.maxY;
  }
  function blocked(fight, x, y) {
    return api.core.RegionManager.blocked(tile(x, y), fight.area);
  }
  function damage(fight, amount) {
    hit(fight, amount);
    const boss = fight.boss;
    if (!state(fight).untargetable) boss.setHitpoints(Math.min(HP.max, boss.getHitpoints() + Math.floor(amount / 2)));
  }
  // Wiki (phase 2 waves, phase 3 pools/lightning): the hit disables overhead prayers only.
  function deactivateOverheads(player) {
    for (const prayer of PrayerHandler.OVERHEAD_PRAYERS ?? []) PrayerHandler.deactivatePrayer?.(player, prayer);
  }
  function anim(npc, id) { npc.performAnimation?.(new Animation(id)); }
  function spotOn(fight, npc, id, delay = 0) {
    const lw = state(fight);
    lw.spotSlot = lw.spotSlot >= 99 ? 10 : lw.spotSlot + 1;
    npc.performGraphicInSlot?.(lw.spotSlot, delay ? Graphic.delayed(id, delay) : new Graphic(id));
  }
  function graphicAt(fight, id, x, y, delay = 0) {
    fight.player.getPacketSender()?.sendGraphic?.(delay ? Graphic.delayed(id, delay) : new Graphic(id), tile(x, y));
  }
  function areaSound(fight, id, x, y, delay = 0, range = 15) {
    fight.player.getPacketSender()?.sendAreaSound?.(id, x, y, ARENA.z, 1, delay, range);
  }
  function approach(fight) {
    const boss = fight.boss, p = fight.player.getLocation(), fp = footprint(boss);
    if (distanceTo(p.getX(), p.getY(), fp) <= 1) return;
    const cx = fp.x + (fp.size - 1) / 2, cy = fp.y + (fp.size - 1) / 2;
    boss.getMovementQueue?.().walkStep?.(Math.sign(p.getX() - cx), Math.sign(p.getY() - cy));
  }
  function phaseOut(fight) {
    anim(fight.boss, ANIM.phaseOut);
    spotOn(fight, fight.boss, SPOT.phaseOut);
    fight.boss.fade?.(255, { from: 0, startCycles: 15, endCycles: 18 });
    state(fight).punish = 0; // an unspent punish does not carry across the phase change
    state(fight).untargetable = true;
  }
  function phaseIn(fight, at) {
    fight.boss.moveTo?.(tile(at[0], at[1]));
    anim(fight.boss, ANIM.phaseIn);
    spotOn(fight, fight.boss, SPOT.phaseIn);
    fight.boss.fade?.(0, { from: 255, endCycles: 30 });
    state(fight).untargetable = false;
  }
  /** Ours: where he phases back in for a volley, four to six tiles from the player (the recording varies). */
  function nearPlayer(fight) {
    const p = fight.player.getLocation();
    for (let tries = 0; tries < 20; tries++) {
      const dir = STEP[DIRECTIONS[roll(0, 3)]], reach = roll(4, 6);
      const x = p.getX() + dir[0] * reach, y = p.getY() + dir[1] * reach;
      if (inArena(x, y) && inArena(x + 1, y + 1) && !blocked(fight, x, y)) return [x, y];
    }
    return RETURN_TILE;
  }

  // --- the spear combo ---
  function startCombo(fight, now, swings, followup = false) {
    const lw = state(fight);
    lw.combo = { swings: [...swings], at: now, tick: 0, perfect: true, rolledAt: -1 };
    lw.followup = followup;
    fight.special = followup ? "follow-up" : "combo";
  }
  function comboSwings(fight) {
    const hp = fight.boss.getHitpoints();
    // Wiki: two swings to start; two or three without the slam through the phase-2 blood-magic phase
    // (until about 1,500 HP); three or four with the slam after.
    const count = hp >= HP.cleaves ? 2 : hp >= HP.orbsEnd ? roll(2, 3) : roll(3, 4);
    const swings = Array.from({ length: count }, () => (Math.random() < 0.5 ? "left" : "right"));
    if (count === 4) swings[roll(1, 2)] = "spin";
    return swings;
  }
  function processCombo(fight, now) {
    const lw = state(fight), combo = lw.combo;
    if (!combo || now < combo.at) return false;
    const boss = fight.boss, step = now - combo.at;
    if (step <= 1) {
      // Two telegraph ticks (rsprox 306-307: 14317 delays 20 then 10).
      approach(fight);
      anim(boss, ANIM.telegraph);
      if (step === 0) {
        const [left, right] = SPOT.comboParticles;
        spotOn(fight, boss, combo.swings[0] === "right" ? right : left);
        spotOn(fight, boss, combo.swings[1] === "right" ? right : left, 20);
        const loc = boss.getLocation();
        SOUND.comboTelegraph.forEach((id, i) => areaSound(fight, id, loc.getX(), loc.getY(), i * 20));
      }
      return true;
    }
    if (step === 2) {
      anim(boss, ANIM.ready);
      spotOn(fight, boss, SPOT.telegraphReady);
      spotOn(fight, boss, SPOT.underglow);
      if (combo.swings.includes("spin")) for (const id of SPOT.comboParticlesSlow) spotOn(fight, boss, id, 10);
      return true;
    }
    const swing = combo.swings.shift();
    if (swing === "spin") {
      anim(boss, ANIM.spin);
      spotOn(fight, boss, SPOT.spin);
      const fp = footprint(boss);
      for (const [x, y] of [[fp.x, fp.y], [fp.x + 1, fp.y], [fp.x, fp.y + 1], [fp.x + 1, fp.y + 1]])
        graphicAt(fight, GRAPHIC.slamDust, x, y, 10);
      areaSound(fight, SOUND.slam, fp.x, fp.y, 20);
    } else {
      anim(boss, swing === "left" ? ANIM.jabLeft : ANIM.jabRight);
      spotOn(fight, boss, swing === "left" ? SPOT.jabLeft : SPOT.jabRight);
    }
    // Recorded: a swing lands on a player within three tiles who did not roll this tick or the one before.
    if (combo.rolledAt < now - 1 && playerDistance(fight) <= 3) {
      damage(fight, roll(9, 21));
      combo.perfect = false;
    }
    if (combo.swings.length === 0) finishCombo(fight, now);
    return true;
  }
  function finishCombo(fight, now) {
    const lw = state(fight), perfect = lw.combo.perfect;
    lw.combo = null;
    if (!lw.followup) {
      fight.special = null;
      lw.nextSpecialAt = now + (fight.phase === 1 ? roll(7, 12) : roll(5, 9));
      return;
    }
    lw.followup = false;
    lw.punish = perfect ? (fight.phase === 3 ? 80 : 155) : 0;
    fight.special = "regroup";
    lw.step = { at: now + 5 }; // phase-out five ticks after the last swing (777, 834, 1330, 1400, 1460)
  }

  // --- stab (front/back) and swipe (semicircle) ---
  function startCleave(fight, now, kind) {
    anim(fight.boss, kind === "stab" ? ANIM.stabTelegraph : ANIM.swipeTelegraph);
    state(fight).aoe = { kind, at: now + (kind === "stab" ? 4 : 5), face: facing(fight) };
    fight.special = "cleave";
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
      const inLine = vertical ? p.getX() >= fp.x && p.getX() < fp.x + fp.size : p.getY() >= fp.y && p.getY() < fp.y + fp.size;
      if (inLine && playerDistance(fight) <= 5) damage(fight, roll(16, 24));
    } else {
      anim(boss, ANIM.swipe);
      spotOn(fight, boss, SPOT.underglow);
      const cx = fp.x + (fp.size - 1) / 2, cy = fp.y + (fp.size - 1) / 2;
      if ((p.getX() - cx) * fx + (p.getY() - cy) * fy >= 0 && playerDistance(fight) <= 2) damage(fight, roll(17, 23));
    }
    lw.aoe = null;
    // Wiki: from about 1,250 HP in phase 2 the cleave is followed by two orbs on one side.
    if (fight.phase === 2 && boss.getHitpoints() < HP.cleavesReturn) castOrbs(fight, now + 1, 2);
    else { fight.special = null; lw.nextSpecialAt = now + roll(4, 6); }
    return true;
  }

  // --- blood magic: single orbs in phase 2, and the strike volley after each return ---
  function boltsAt(fight, delays, speedTo) {
    const boss = fight.boss, p = fight.player.getLocation(), b = boss.getLocation();
    const from = new Location(b.getX() + 1, b.getY() + 1, ARENA.z);
    for (const delay of delays) {
      new Projectile(from, tile(p.getX(), p.getY()), fight.player, PROJECTILE.bolt[roll(0, 5)], delay,
        speedTo - delay, 40, 20, fight.area).sendProjectile?.();
    }
  }
  function castOrbs(fight, at, count) {
    const lw = state(fight);
    lw.orb = { count, at, hitAt: at + 3 };
    fight.special = "orb";
  }
  function processOrb(fight, now) {
    const lw = state(fight), orb = lw.orb;
    if (!orb || now < orb.at) return false;
    if (now === orb.at) {
      anim(fight.boss, ANIM.magic);
      spotOn(fight, fight.boss, SPOT.boltSpawn[roll(0, 5)]);
      return true;
    }
    if (now === orb.at + 1) { boltsAt(fight, orb.count > 1 ? [17, 20] : [17], 60); return true; }
    if (now < orb.hitAt) return true;
    if (!prayerOn(fight.player, PrayerHandler.PROTECT_FROM_MAGIC)) damage(fight, roll(1, 20) * (orb.count > 1 ? 2 : 1));
    lw.orb = null;
    fight.special = null;
    lw.nextSpecialAt = now + roll(4, 8);
    return true;
  }
  function startVolley(fight, at, amount) {
    state(fight).volley = { at, amount };
    fight.special = "volley";
  }
  function processVolley(fight, now) {
    const lw = state(fight), volley = lw.volley, boss = fight.boss;
    if (!volley || now < volley.at) return false;
    const step = now - volley.at;
    if (step === 0) {
      // 762: the cast, six bolt spawns and four sacrifice splats (82 over 17), all on one tick.
      anim(boss, ANIM.magic);
      [9, 12, 0, 15, 3, 18].forEach((delay, i) => spotOn(fight, boss, SPOT.boltSpawn[i], delay));
      const parts = [40, 37, 37, 36].map(part => Math.max(1, Math.round(part * volley.amount / 150)));
      for (const part of parts) boss.showHitsplat?.(part, { mine: 82, others: 82 });
      boss.setHitpoints(Math.max(1, boss.getHitpoints() - volley.amount));
    } else if (step === 1) boltsAt(fight, [17, 20, 26, 29], 91);
    else if (step === 2) boltsAt(fight, [2, 5], 63);
    else if (step === 4) {
      if (!prayerOn(fight.player, PrayerHandler.PROTECT_FROM_MAGIC)) damage(fight, roll(80, 109));
      lw.volley = null;
      // The follow-up always alternates over three swings (L R L at 770-772, R L R at 2069-2071).
      const first = Math.random() < 0.5 ? "left" : "right", other = first === "left" ? "right" : "left";
      startCombo(fight, now + 1, [first, other, first], true);
    }
    return true;
  }

  // --- phase 2: the blood waves ---
  function spawnPortals(fight) {
    const lw = state(fight);
    for (const [side, tiles] of Object.entries(PORTALS)) for (const [x, y] of tiles) {
      const npc = api.spawnNpc({ id: PORTAL_ID, x, y, z: ARENA.z, wanderRadius: 0, owner: fight.player, ownerOnly: true });
      if (!npc) continue;
      npc.setScriptedMovement?.(true);
      fight.area.enter?.(npc);
      anim(npc, ANIM.portalSpawn);
      lw.portals.push({ npc, side, x, y });
    }
  }
  function startWaves(fight, now) {
    const lw = state(fight);
    lw.waveCycle++;
    const plan = lw.waveCycle === 1 ? WAVES.first : WAVES.later;
    lw.waves = {
      out: now, plan, marked: [],
      next: { south: now + plan.south, north: now + plan.north, east: now + plan.east },
    };
    fight.special = "waves";
  }
  function fireWave(fight, side, now) {
    const lw = state(fight);
    for (const portal of lw.portals) {
      if (portal.side !== side) continue;
      const sx = portal.x + 1, sy = portal.y + 1;
      for (let i = 0; i < 4; i++) {
        const [tx, ty] = side === "south" ? [portal.x - 1 + i, sy - 4]
          : side === "north" ? [portal.x - 1 + i, sy + 3] : [sx - 3, portal.y - 2 + i];
        new Projectile(tile(sx, sy), tile(tx, ty), null, PROJECTILE.wave, 0, 90, 155, 0, fight.area)
          .withAngle?.(127).withProgress?.(0).sendProjectile?.();
      }
      areaSound(fight, SOUND.portalFire, portal.x, portal.y, 0, 30);
    }
    const p = fight.player.getLocation();
    lw.waves.marked.push({ side, x: p.getX(), y: p.getY(), at: now + 3 });
  }
  function processWaves(fight, now) {
    const lw = state(fight), waves = lw.waves;
    const p = fight.player.getLocation();
    // Wiki: crossing a wave means running straight at it, about four tiles past; diagonal, standing or running
    // away is hit; a hit gives a short grace in which other waves do no damage.
    waves.marked = waves.marked.filter(mark => {
      if (now < mark.at) return true;
      const dx = p.getX() - mark.x, dy = p.getY() - mark.y;
      const crossed = mark.side === "south" ? dy >= 4 && Math.abs(dx) <= 1
        : mark.side === "north" ? dy <= -4 && Math.abs(dx) <= 1 : dx >= 4 && Math.abs(dy) <= 1;
      if (!crossed && now >= lw.waveImmuneUntil) {
        damage(fight, roll(14, 16));
        deactivateOverheads(fight.player);
        lw.waveImmuneUntil = now + 3;
      }
      return false;
    });
    const sinceOut = now - waves.out;
    if (sinceOut <= waves.plan.lastLaunch) {
      for (const side of ["south", "north", "east"]) {
        if (now < waves.next[side]) continue;
        fireWave(fight, side, now);
        waves.next[side] += WAVES.period[side];
      }
    }
    if (sinceOut >= waves.plan.back && waves.marked.length === 0) {
      lw.waves = null;
      phaseIn(fight, nearPlayer(fight));
      const first = lw.waveCycle === 1;
      startVolley(fight, now + 1, first ? roll(150, 155) : roll(76, 87));
    }
  }

  // --- phase 3: the lunges ---
  function spawnAfterimage(fight, x, y, spot, delay) {
    const npc = api.spawnNpc({ id: AFTERIMAGE_ID, x, y, z: ARENA.z, wanderRadius: 0, owner: fight.player, ownerOnly: true });
    if (!npc) return;
    npc.setScriptedMovement?.(true);
    fight.area.enter?.(npc);
    spotOn(fight, npc, spot, delay);
    state(fight).afterimages.push(npc);
  }
  function clampToArena(x, y) {
    return [Math.min(ARENA.maxX, Math.max(ARENA.minX, x)), Math.min(ARENA.maxY, Math.max(ARENA.minY, y))];
  }
  function startLunge(fight, now) {
    const lw = state(fight);
    const first = roll(0, 3), turn = Math.random() < 0.5 ? 1 : 3; // clockwise or anticlockwise by 90 degrees
    const last = (first + turn) % 4;
    const p = fight.player.getLocation();
    const [ax, ay] = STEP[DIRECTIONS[first]], [bx, by] = STEP[DIRECTIONS[last]];
    // Recorded: three afterimages on one tick, the turn shown by spotanim delays 5, 13 and 21 (e.g. 1276).
    const turnSpot = turn === 1 ? SPOT.turnLeft : SPOT.turnRight;
    spawnAfterimage(fight, ...clampToArena(p.getX() + ax * 3, p.getY() + ay * 3), turnSpot, 5);
    spawnAfterimage(fight, ...clampToArena(p.getX() + (ax + bx) * 2, p.getY() + (ay + by) * 2), turnSpot, 13);
    spawnAfterimage(fight, ...clampToArena(p.getX() + bx * 3, p.getY() + by * 3), SPOT.turnBack, 21);
    fight.warning = "lunge-appearances";
    fight.lungeDirection = DIRECTIONS[last];
    fight.lungeRolled = false;
    fight.markedX = p.getX();
    fight.markedY = p.getY();
    fight.impactAt = now + 2;
    lw.lunge = { strikeAt: now + 2 };
    fight.special = "lunges";
  }
  function processLunges(fight, now) {
    const lw = state(fight);
    if (lw.lunge) {
      if (now === lw.lunge.strikeAt - 1) fight.warning = "lunge";
      if (now < lw.lunge.strikeAt) return;
      const strikeFrom = lw.afterimages[lw.afterimages.length - 1];
      if (strikeFrom) spotOn(fight, strikeFrom, SPOT.lungeHit);
      const p = fight.player.getLocation();
      const vertical = fight.lungeDirection === "north" || fight.lungeDirection === "south";
      const dx = p.getX() - fight.markedX, dy = p.getY() - fight.markedY;
      const across = vertical ? Math.abs(dx) : Math.abs(dy), along = vertical ? Math.abs(dy) : Math.abs(dx);
      // Wiki: a 3x5 area, dodged by moving two to five tiles across the attack (some diagonal tolerated).
      const dodged = fight.lungeRolled || (across >= 2 && across <= 5 && along <= 1);
      if (!dodged) damage(fight, roll(20, 30));
      for (const npc of lw.afterimages) api.removeNpc(npc);
      lw.afterimages = [];
      lw.lunge = null;
      fight.warning = null;
      fight.impactAt = 0;
      fight.lungeRolled = false;
      lw.lungesLeft--;
      lw.nextLungeAt = lw.lungesLeft > 0 ? now + roll(4, 11) : 0;
      if (lw.lungesLeft <= 0) lw.step = { at: now + roll(5, 9), phaseIn: true };
      return;
    }
    if (lw.step?.phaseIn && now >= lw.step.at) {
      lw.step = null;
      fight.lungeCycles = (fight.lungeCycles ?? 0) + 1;
      phaseIn(fight, nearPlayer(fight));
      startVolley(fight, now + 1, roll(76, 87));
      return;
    }
    if (lw.nextLungeAt && now >= lw.nextLungeAt) {
      lw.nextLungeAt = 0;
      startLunge(fight, now);
    }
  }
  function startLungeCycle(fight, now) {
    const lw = state(fight);
    phaseOut(fight);
    lw.lungesLeft = roll(3, 6);
    lw.nextLungeAt = now + roll(10, 15);
    fight.special = "lunges";
  }

  // --- phase 3 hazards (Wiki; the spawn rate and lifetime are ours) ---
  function processHazards(fight, now) {
    const lw = state(fight), player = fight.player, p = player.getLocation();
    if (now >= lw.poolAt) {
      lw.poolAt = now + 2;
      const x = roll(ARENA.minX, ARENA.maxX), y = roll(ARENA.minY, ARENA.maxY);
      if (!blocked(fight, x, y)) {
        lw.pools.push({ x, y, until: now + 30 });
        graphicAt(fight, GRAPHIC.poolSpawn, x, y, 14);
      }
    }
    lw.pools = lw.pools.filter(pool => {
      if (now > pool.until) { graphicAt(fight, GRAPHIC.poolDespawn, pool.x, pool.y); return false; }
      if (p.getX() !== pool.x || p.getY() !== pool.y) return true;
      graphicAt(fight, GRAPHIC.poolBurst, pool.x, pool.y);
      damage(fight, roll(20, 30));
      deactivateOverheads(player);
      return false;
    });
    if (now >= lw.lightningAt) {
      lw.lightningAt = now + 1;
      const [x, y] = clampToArena(p.getX() + roll(-4, 4), p.getY() + roll(-4, 4));
      graphicAt(fight, GRAPHIC.lightningShadow, x, y);
      graphicAt(fight, GRAPHIC.lightning, x, y, 120);
      lw.lightning.push({ x, y, at: now + 4 });
    }
    lw.lightning = lw.lightning.filter(strike => {
      if (now < strike.at) return true;
      areaSound(fight, SOUND.thunder[roll(0, 1)], strike.x, strike.y, 0, 20);
      if (p.getX() === strike.x && p.getY() === strike.y) {
        damage(fight, roll(20, 30));
        deactivateOverheads(player);
      }
      return false;
    });
  }

  // --- the phase-ending return to (2512, 7839) and the regroup after a follow-up combo ---
  function processStep(fight, now) {
    const lw = state(fight), step = lw.step;
    if (!step || now < step.at) return false;
    if (fight.special === "regroup") {
      const hp = fight.boss.getHitpoints();
      if (fight.phase === 2 && hp >= HP.waveRepeat && lw.waveCycle < MAX_CYCLES) {
        lw.step = null; phaseOut(fight); startWaves(fight, now);
      } else if (fight.phase === 3 && hp >= HP.lungeRepeat && (fight.lungeCycles ?? 0) < MAX_CYCLES) {
        lw.step = null; startLungeCycle(fight, now);
      } else {
        phaseOut(fight);
        lw.step = { at: now + 3, back: true };
        fight.special = "returning";
        if (lw.portals.length) for (const portal of lw.portals) anim(portal.npc, ANIM.portalDespawn);
      }
      return true;
    }
    if (step.back) {
      lw.step = null;
      for (const portal of lw.portals) api.removeNpc(portal.npc);
      lw.portals = [];
      phaseIn(fight, RETURN_TILE);
      fight.special = null;
      lw.nextSpecialAt = now + roll(4, 6);
      return true;
    }
    return false;
  }

  function processMelee(fight, now) {
    const lw = state(fight);
    if (now < lw.meleeAt || playerDistance(fight) > 1) return;
    lw.meleeAt = now + 4;
    anim(fight.boss, ANIM.melee);
    damage(fight, prayerOn(fight.player, PrayerHandler.PROTECT_FROM_MELEE) ? roll(2, 3) : roll(7, 31));
  }

  function chooseAttack(fight, now) {
    const hp = fight.boss.getHitpoints();
    if (fight.phase === 2 && hp >= HP.orbsEnd && Math.random() < 0.5) { castOrbs(fight, now, 1); return; }
    const cleaves = fight.phase === 1 ? hp < HP.cleaves : fight.phase === 2 && hp < HP.cleavesReturn;
    if (cleaves && Math.random() < 0.45) startCleave(fight, now, Math.random() < 0.5 ? "stab" : "swipe");
    else startCombo(fight, now, comboSwings(fight));
  }

  function process(fight, now) {
    const lw = state(fight);
    if (fight.finished || fight.ending || fight.deathConfirmed || fight.boss.getHitpoints() <= 0) return;
    const hp = fight.boss.getHitpoints();
    if (fight.phase === 3) processHazards(fight, now);
    const free = fight.special === null || fight.special === undefined;
    if (free && fight.phase === 1 && hp < HP.phase2) {
      fight.phase = 2;
      fight.special = "obliterate";
      anim(fight.boss, ANIM.obliterate);
      lw.step = { at: now + 1, portals: true };
      return;
    }
    if (free && fight.phase === 2 && hp < HP.phase3) {
      fight.phase = 3;
      fight.lungeCycles = 0;
      startLungeCycle(fight, now);
      return;
    }
    switch (fight.special) {
      case "obliterate":
        if (lw.step?.portals && now >= lw.step.at) { spawnPortals(fight); lw.step = { at: now + 4 }; }
        else if (lw.step && !lw.step.portals && now >= lw.step.at) { lw.step = null; phaseOut(fight); startWaves(fight, now); }
        return;
      case "waves": processWaves(fight, now); return;
      case "lunges": processLunges(fight, now); return;
      case "volley": processVolley(fight, now); return;
      case "follow-up": processCombo(fight, now); return;
      case "regroup": case "returning": processStep(fight, now); return;
      case "combo": processCombo(fight, now); return;
      case "cleave": processCleave(fight, now); return;
      case "orb": processOrb(fight, now); return;
      default:
        processMelee(fight, now);
        if (now < lw.nextSpecialAt) { approach(fight); return; }
        chooseAttack(fight, now);
        // The attack's first tick is this one (a combo's first telegraph, an orb's cast).
        if (fight.special === "combo") processCombo(fight, now);
        else if (fight.special === "orb") processOrb(fight, now);
    }
  }

  /**
   * The combo dodge: a click two tiles away while a combo is telegraphing or swinging is the recorded roll
   * (myq6_wyrd_roll and a two-tile exactmove, e.g. 321-322); anything else walks normally.
   */
  function onWalkRoute(event, fight) {
    const combo = fight?.lw?.combo;
    if (!combo || fight.mode === "first-blood" || fight.finished || fight.ending) return false;
    const player = event?.player, dest = event?.destination;
    if (!player || player !== fight.player || !dest) return false;
    const x = Number(dest.x ?? dest.getX?.()), y = Number(dest.y ?? dest.getY?.()), z = Number(dest.z ?? dest.getZ?.());
    const cur = player.getLocation();
    if (![x, y, z].every(Number.isInteger) || z !== ARENA.z) return false;
    if (Math.max(Math.abs(x - cur.getX()), Math.abs(y - cur.getY())) !== 2) return false;
    if (!inArena(x, y) || blocked(fight, x, y)) return false;
    combo.rolledAt = World.getProcessCycle();
    event.handled = true;
    player.moveTo(tile(x, y));
    player.performAnimation?.(new Animation(ANIM.roll));
    return true;
  }

  return { process, cleanup, onWalkRoute, state };
};
