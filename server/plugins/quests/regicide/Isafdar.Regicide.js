/**
 * Regicide: from Iban's temple to Tyras's camp, as the user's capture "Regicide" (rev 243.1) plays it.
 *
 * - The Well of Voyage (4004): regicide_down_well, the minimap off, a messagebox with no continue, the
 *   portal overlay (634, script 2893) and tob_transition_card (t1030); busy and the player at
 *   (2343,9622,0) the tick after; the minimap back and the overlay's removal script (2894) the next; the
 *   overlay closed and the box again with its continue (t1033).
 * - The cave exit (4007): "You exit the cave..." with no continue, busy, human_longcrawl, a fade to black
 *   and climbing_loop x4 (t1052); the player at (2312,3216,0) facing west two ticks on; the fade back and
 *   the box with its continue two ticks after that (t1056).
 * - Idris (stage 2): he appears two tiles north-east of the player near the exit and walks up (t1087); his
 *   two lines (t1089, t1092); as the second is continued Essyllt and Morvran appear and shoot him
 *   (spotanim 250, human_bow, crystal_bow2, projectile 249: t1095), 28 and 23 land (t1096), he dies
 *   (human_death, t1097) and goes (t1099); the two walk up and Morvran speaks (t1100). Essyllt's last line
 *   continued is stage 3 (Talk); they walk off south-west and go nine ticks later (t1112-t1121).
 * - The old camp's footprints (2004) at stage 6: the box and stage 7 (t1642).
 * - Dense forest (3937-3939, 3998, 3999): busy, the player across the two-tile thicket in one exact move
 *   (30-94 cycles) with the loc's own animation and sound (t1684, t1688, t1692, t1869-t1877). The first
 *   crossing of 3937 at stage 8 brings the old camp guard (639) four ticks later at (2229,3146), shouting
 *   as regicide_seen_guard is set (t1696); killing him is stage 9 (t1795). Crossing 3999 at stage 9 is
 *   stage 10 (t1877).
 * - Leaves (3923-3925): a jump is one exact move over the pit with agilityarena_dive_player and jump
 *   (t1527); a fall stumbles (t1516), drops the player onto the spikes below (2314,9657,0) with "Ouch!",
 *   the hit and human_getup (t1517); the hand holds (3927) climb back out to where they fell from (t1525).
 * - Sticks (3922): a failure counts regicide_spring_count, steps onto them, is knocked back a tile with
 *   human_stumble_back, the trap's woodspring animation and springtrap, and 8 damage the tick after
 *   (t4272-t4275).
 * - Tripwires (3921): a step onto the wire, then human regicide_stepover over it (t1817, t4331); a snag
 *   counts regicide_bow_count, poisons and fires the four arrow traps, 5 and 5 four ticks later
 *   (t1818-t1822); a clean step says so the tick after (t4332).
 * - Log balances (3931): a forced walk along the log, log_balance with each step (t1231-t1236).
 *
 * Wiki: the traps' success charts (Leaves 180-255, Sticks and Tripwire 30-155, out of 256), the leaves'
 * "up to 18" damage, Sticks' 8, the tripwire's poison; dense forest needs 56 Agility.
 *
 * Ours (no capture, no Wiki): Idris appears five ticks after a stage-2 player comes out of the cave or
 * logs in near it (the capture waits 33 ticks, the player standing still); the guard comes back if the
 * player crosses 3937 again at stage 8 with no guard out; a fall's way back is the tile fallen from (the
 * well's exit if the server restarted meanwhile); the Arandar gate's and the forest's refusals (the old
 * plugin's words); the second log balance's ends.
 */
const agilityWaived = require("../../skills/AgilityWaiver");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { died } = require("../../world/Landing");

const TILE = Object.freeze({
  WELL_LANDING: [2343, 9622, 0], // t1031
  EXIT_LANDING: [2312, 3216, 0], // t1054
  EXIT_FACE: [2311, 3216],
  GUARD: [2229, 3146, 0], // t1696
  PIT: [2314, 9657, 0], // t1517
});
/** Around the cave exit, where Idris meets a stage-2 player. */
const GUARD_IDLE_TICKS = 50;
const EXIT_AREA = Object.freeze({ minX: 2296, maxX: 2326, minY: 3200, maxY: 3232 });
const PORTAL = Object.freeze({
  OVERLAY: 634, OPEN_SCRIPT: 2893, REMOVE_SCRIPT: 2894, MODEL: 38742, COLOUR: 16053492,
});
const ATMOSPHERE_UID = (161 << 16) | 1;
const SPOT = Object.freeze({ GLOW_LAUNCH: 250, GLOW_TRAVEL: 249, ARROW: 9 });
const LOC_ANIM = Object.freeze({ WOODSPRING: 1219, ARROWTRIP: 1213 });
const SOUND_EXTRA = Object.freeze({ log_balance: 2470, human_hit_1: 518, tripwire_with_arrows: 1360 });
/** Each thicket's crossing: the loc's animation, sound and its delay (t1684, t1688, t1692). */
const CROSSING = Object.freeze({
  3937: { anim: 839, sound: 1358, delay: 30 }, 3999: { anim: 839, sound: 1358, delay: 30 },
  3938: { anim: 749, sound: 1348, delay: 30 }, 3998: { anim: 749, sound: 1348, delay: 30 },
  3939: { anim: 1237, sound: 1361, delay: 40 },
});
/**
 * Which way through each thicket leads deeper into the forest, away from the Underground Pass exit. Wiki (Regicide,
 * Dense forest): 56 Agility to get through, not to come back. Taken from the map: the number of thickets between
 * each side and the cave exit (2312,3216), counted over walkable tiles; it agrees with every recorded crossing
 * (t1676-t1692 west along y 3148, t1835-t1877 north at x 2216 and south into the camp; back t2038-t2042). A
 * placement missing here (both sides as deep, or out of reach) asks both ways.
 */
const INBOUND = Object.freeze({
  "2187,3163": "south", "2187,3166": "south", "2187,3169": "south",
  "2216,3161": "north", "2216,3164": "north", "2216,3167": "north",
  "2227,3218": "east", "2230,3218": "east", "2233,3218": "west", "2236,3218": "west",
  "2231,3248": "west", "2234,3248": "west", "2237,3248": "west",
  "2232,3148": "west", "2235,3148": "west", "2238,3148": "west",
  "2266,3191": "east", "2272,3191": "west",
  "2278,3223": "north", "2278,3226": "north", "2278,3229": "north",
  "2302,3214": "north", "2302,3217": "north", "2302,3220": "north", "2302,3223": "north",
});
const LOG_BALANCES = Object.freeze({
  // regicide_logbalance1_start at either end (t1231: 2202 -> 2196 along y 3237).
  3931: { y: 3237, ends: [2202, 2196] },
  // Ours: the second log's ends, from the old plugin.
  3932: { y: 3250, ends: [2264, 2258] },
});
const ARANDAR_GATES = new Set([3944, 3945]);
const IDRIS_DELAY = 5;
/** regicide_tree_large, _large2, _large3, _small. */
const ISAFDAR_TREES = new Set([3879, 3881, 3882, 3883]);
const ELVES_LEAVE_TICKS = 9;
const GUARD_DELAY = 4;

/** OSRS's skilling success: 1 + floor(low * (99 - L) / 98 + high * (L - 1) / 98), out of 256. */
function chance(level, low, high) {
  const L = Math.max(1, Math.min(99, level));
  return (1 + Math.floor((low * (99 - L)) / 98 + (high * (L - 1)) / 98)) / 256;
}

function register(api, common, talk) {
  const { STAGE, NPC, LOC, SEQ, SOUND, FADE } = common;
  const { Location, StatementDialogue, Graphic, Animation, Projectile, HitDamage, HitMask, Skill, MapObjects, ObjectManager } = api.core;
  const stage = (player) => common.stage(player);
  const agility = (player) => player.getSkillManager().getCurrentLevel(Skill.AGILITY);
  const xy = (location) => [location.x ?? location.getX(), location.y ?? location.getY(), location.z ?? location.getZ?.() ?? 0];
  function journey(player, text) {
    const owner = {}, sender = player.getPacketSender();
    return {
      show: () => {
        if (common.guard.clear(player)) sender.withChatboxOwner(owner, () => StatementDialogue.send(player, text, false));
      },
      close: () => common.guard.close(player, owner),
      settle: () => {
        if (common.guard.room(player, owner)) common.mesbox(player, text);
        else common.guard.close(player, owner);
      },
    };
  }
  const areaSound = (id, [x, y, z], radius = 5) => api.core.Sounds?.playAreaSound?.({ soundId: id, x, y, level: z, radius });

  // ---- the well and the cave exit ------------------------------------------------------------
  const WELL_TEXT = "You journey through the Well of Voyage.";
  const EXIT_TEXT = "You exit the cave...";

  function travelWell(player) {
    const box = journey(player, WELL_TEXT);
    let portal;
    const sender = player.getPacketSender();
    common.later(player, 1, () => {
      if (stage(player) >= STAGE.STARTED) common.setFlag(player, "DOWN_WELL");
      common.minimap(player, true);
      box.show();
      portal = sender.mountSubInterface(ATMOSPHERE_UID, PORTAL.OVERLAY, 1, { postScripts: [{
        scriptId: PORTAL.OPEN_SCRIPT,
        args: [(PORTAL.OVERLAY << 16) | 1, (PORTAL.OVERLAY << 16) | 2, PORTAL.MODEL, PORTAL.COLOUR, -1, -1],
      }] });
      common.sound(player, SOUND.tob_transition_card);
    });
    common.later(player, 2, () => {
      common.busy(player, true);
      if (!died(player)) common.moveTo(player, TILE.WELL_LANDING);
    });
    common.later(player, 3, () => {
      common.minimap(player, false);
      sender.sendClientScript(PORTAL.REMOVE_SCRIPT, (PORTAL.OVERLAY << 16) | 1, (PORTAL.OVERLAY << 16) | 2, -1, -1);
    });
    common.later(player, 4, () => {
      if (portal) sender.closeSubInterfaceMount(portal);
      common.busy(player, false);
      box.settle();
    });
  }

  function leaveCave(player) {
    const box = journey(player, EXIT_TEXT);
    box.show();
    let fade;
    common.run(player, [
      { anim: SEQ.LONGCRAWL },
      { run: () => { fade = common.fade(player, FADE.TO_BLACK); } },
      { sound: SOUND.climbing_loop, loops: 4, delay: 4 },
      { wait: 2 },
      { tele: TILE.EXIT_LANDING },
      { face: TILE.EXIT_FACE },
      { wait: 2 },
    ], { busyVarbit: true, onFinish: (completed) => {
      // A called-off stop lands the player but skips the remaining run steps.
      const sender = player.getPacketSender();
      if (fade && sender.getSubInterfaceAt(ATMOSPHERE_UID) === fade) common.fade(player, FADE.FROM_BLACK, { close: 2 });
      if (!completed) return box.close();
      box.settle();
      common.later(player, IDRIS_DELAY, () => meetIdris(player));
    } });
  }

  // ---- Idris, Morvran and Essyllt ------------------------------------------------------------
  /** player -> { idris, essyllt, morvran } spawned for them. */
  const elves = new Map();
  const inExitArea = (location) => location.getZ() === 0
    && location.getX() >= EXIT_AREA.minX && location.getX() <= EXIT_AREA.maxX
    && location.getY() >= EXIT_AREA.minY && location.getY() <= EXIT_AREA.maxY;
  function spawn(player, id, [x, y, z = 0]) {
    return api.spawnNpc({ id, x, y, z, wanderRadius: 0, owner: player, ownerOnly: true });
  }
  function removeElves(player) {
    const out = elves.get(player);
    if (!out) return;
    elves.delete(player);
    common.guard.retire(player, Object.values(out));
    for (const npc of Object.values(out)) if (npc?.isRegistered()) api.removeNpc(npc);
  }

  /** t1087: two tiles north-east of the player, walking up to the tile north of them; he speaks two ticks on. */
  function meetIdris(player, anywhere = false) {
    if (stage(player) !== STAGE.STARTED || elves.has(player) || player.isDyingReturn?.() || player.getHitpoints() <= 0) return;
    const at = player.getLocation();
    if (!anywhere && !inExitArea(at)) return;
    const idris = spawn(player, NPC.IDRIS, [at.getX() + 2, at.getY() + 2, 0]);
    if (!idris) return;
    const scene = { idris }, serial = player.getTeleportSerial();
    elves.set(player, scene);
    const watch = () => {
      if (elves.get(player) !== scene || stage(player) !== STAGE.STARTED) return;
      if (player.getTeleportSerial() !== serial) {
        removeElves(player);
        if (inExitArea(player.getLocation())) login({ player });
        return;
      }
      if (!Object.values(scene).every((npc) => !npc || common.present(player, npc))) return removeElves(player);
      common.later(player, 1, watch);
    };
    common.later(player, 1, watch);
    common.walkNpc(idris, [at.getX(), at.getY() + 1]);
    common.later(player, 2, () => {
      common.whenClear(player, idris, {
        on: () => elves.get(player) === scene && !scene.essyllt && stage(player) === STAGE.STARTED,
        gone: () => removeElves(player),
        speak: () => {
          idris.setPositionToFace?.(player.getLocation());
          talk.play(player, NPC.IDRIS, talk.V.ELVES, idris);
        },
      });
    });
  }

  function shoot(from, target, endCycle) {
    from.performGraphic(new Graphic(SPOT.GLOW_LAUNCH, 0, 96));
    from.performAnimation(new Animation(SEQ.BOW));
    areaSound(SOUND.crystal_bow2, xy(from.getLocation()));
    // Heights 163 -> 146 in the capture; the packet carries them in quarters.
    new Projectile(from.getLocation(), target.getLocation(), target, SPOT.GLOW_TRAVEL, 41, endCycle, 41, 37, null)
      .withAngle(15).withProgress(11).sendProjectile();
  }

  /**
   * Talk-to on one of the ambush's elves at stage 2 (raised by Talk). A closed chat leaves the scene where it stood:
   * Idris still up replays his challenge, the scouts after his death replay their part; with no scene left it starts
   * again around the player. Ours: live has no recorded Talk-to here (the elves have the Wiki's lines only in the scene).
   */
  function elvesTalk({ player, npc }) {
    const out = elves.get(player);
    if (!out || !Object.values(out).includes(npc) || (out.idris && out.essyllt)) return;
    if (out.idris) {
      talk.play(player, NPC.IDRIS, talk.V.ELVES, out.idris);
      return;
    }
    if (out?.morvran || out?.essyllt) {
      talk.play(player, NPC.MORVRAN, talk.V.ELVES, out.morvran ?? out.essyllt, (list) => {
        const index = list.findIndex((step) => step.id === talk.STEP.IDRIS_KILLED);
        return index >= 0 ? list.slice(index + 1) : list;
      });
      return;
    }
  }

  /** t1095-t1100, raised by Talk when Idris's second line is continued. */
  function idrisAttacked({ player, npc }) {
    const out = elves.get(player);
    const idris = out?.idris;
    if (!idris || idris !== npc || out.essyllt || !common.present(player, idris)) return;
    const at = player.getLocation();
    const [px, py] = [at.getX(), at.getY()];
    const essyllt = spawn(player, NPC.ESSYLLT, [px - 4, py - 3, 0]);
    const morvran = spawn(player, NPC.MORVRAN, [px + 1, py + 5, 0]);
    Object.assign(out, { essyllt, morvran });
    if (!essyllt || !morvran) return removeElves(player);
    shoot(essyllt, idris, 66);
    shoot(morvran, idris, 71);
    common.later(player, 1, () => {
      if (elves.get(player) !== out) return;
      idris.addTickHit(new HitDamage(28, HitMask.RED));
      idris.addTickHit(new HitDamage(23, HitMask.RED));
      common.walkNpc(essyllt, [px - 1, py + 1]);
      common.walkNpc(morvran, [px - 1, py + 2]);
    });
    common.later(player, 2, () => elves.get(player) === out && idris.performAnimation(new Animation(SEQ.DEATH)));
    common.later(player, 4, () => {
      if (elves.get(player) !== out) return;
      api.removeNpc(idris);
      out.idris = null;
    });
    common.later(player, 5, () => {
      common.whenClear(player, morvran, {
        on: () => elves.get(player) === out && stage(player) === STAGE.STARTED,
        gone: () => removeElves(player),
        speak: () => {
          for (const npc of [essyllt, morvran]) npc.setPositionToFace?.(player.getLocation());
          elvesTalk({ player, npc: morvran });
        },
      });
    });
  }

  /** t1112-t1121: off to the south-west, gone nine ticks later. */
  function elvesBriefed({ player }) {
    const out = elves.get(player);
    if (!out) return;
    // t1113-t1120: each from where they stand, south-west and then west along the path; gone at t1121.
    const from = (npc, ...deltas) => {
      if (!npc) return;
      const [x, y] = [npc.getLocation().getX(), npc.getLocation().getY()];
      common.walkNpc(npc, ...deltas.map(([dx, dy]) => [x + dx, y + dy]));
    };
    from(out.essyllt, [-1, -2], [-3, -4], [-6, -4]);
    from(out.morvran, [-2, -2], [-2, -3], [-3, -3], [-5, -4]);
    common.later(player, ELVES_LEAVE_TICKS, () => elves.get(player) === out && removeElves(player));
  }

  // ---- the footprints -------------------------------------------------------------------------
  function footprints(player) {
    const s = stage(player);
    if (s < STAGE.PENDANT_SHOWN) return common.message(player, "You are unable to make anything of the markings.");
    const text = talk.footprintsText();
    common.advance(player, STAGE.FOOTPRINTS);
    common.mesbox(player, text);
  }

  // ---- dense forest and the old camp guard -----------------------------------------------------
  const guards = new Map();
  function crossForest(event) {
    const { player, objectId, location } = event;
    const s = stage(player);
    if (s < STAGE.FOREST) return common.message(player, "You can see no way to get past this.");
    const crossing = CROSSING[objectId];
    const definition = event.definition ?? event.object?.getDefinition?.();
    const face = event.object?.getFace?.() ?? 0;
    const sizeX = definition?.getSizeX?.() ?? 3;
    const sizeY = definition?.getSizeY?.() ?? 2;
    const width = face % 2 === 0 ? sizeX : sizeY;
    const height = face % 2 === 0 ? sizeY : sizeX;
    const pos = player.getLocation();
    const [px, py, z] = [pos.getX(), pos.getY(), pos.getZ()];
    // Across the thicket's two-tile side, through the middle of its three-tile one.
    let start, end, dir;
    if (width <= height) {
      const mid = location.y + Math.floor(height / 2);
      if (px < location.x) { start = [location.x - 1, mid]; end = [location.x + width, mid]; dir = "east"; }
      else { start = [location.x + width, mid]; end = [location.x - 1, mid]; dir = "west"; }
    } else {
      const mid = location.x + Math.floor(width / 2);
      if (py < location.y) { start = [mid, location.y - 1]; end = [mid, location.y + height]; dir = "north"; }
      else { start = [mid, location.y + height]; end = [mid, location.y - 1]; dir = "south"; }
    }
    const inbound = INBOUND[`${location.x},${location.y}`];
    if ((inbound == null || dir === inbound) && agility(player) < 56) {
      return common.message(player, "You need an Agility level of 56 to get through this.");
    }
    if (s === STAGE.GUARD && objectId === LOC.CROSS_OVER_CAMP[0]) common.advance(player, STAGE.CAMP);
    const onStart = px === start[0] && py === start[1];
    common.run(player, [
      onStart ? null : { walk: [start] },
      { move: [...end, z], from: [...start, z], speed: [30, 94], dir, anim: crossing.anim, delay: crossing.delay, ticks: 0 },
      { tele: [...end, z], preserveForceMovement: true },
      { sound: crossing.sound, delay: crossing.delay },
      { wait: 3 },
    ], { busyVarbit: true, agility: true });
    if (objectId === LOC.CROSS_OVER[0] && s === STAGE.FOREST && !guards.has(player)) {
      common.later(player, GUARD_DELAY + (onStart ? 0 : 1), () => guardAppears(player));
    }
  }

  /** t1696: the guard at (2229,3146), his shout and regicide_seen_guard, then the fight. */
  function guardAppears(player) {
    if (stage(player) !== STAGE.FOREST || guards.has(player)) return;
    const guard = spawn(player, NPC.OLD_CAMP_GUARD, TILE.GUARD);
    if (!guard) return;
    guards.set(player, guard);
    common.setFlag(player, "SEEN_GUARD");
    const shout = talk.guardShout();
    if (shout) guard.forceChat(shout);
    guard.getCombat().attack(player);
    leaveWhenIdle(player, guard);
  }

  /**
   * Wiki (Regicide): the forest guard leaves after a while and comes again on the next crossing. Ours: how long; here
   * once he has been out of combat for two checks GUARD_IDLE_TICKS apart.
   */
  function leaveWhenIdle(player, guard, idle = 0) {
    common.later(player, GUARD_IDLE_TICKS, () => {
      if (guards.get(player) !== guard) return;
      const combat = guard.getCombat?.();
      const fighting = combat?.getTarget?.() != null || combat?.getAttacker?.() != null;
      const next = fighting ? 0 : idle + 1;
      if (next < 2) return leaveWhenIdle(player, guard, next);
      guards.delete(player);
      api.removeNpc(guard);
    });
  }

  function npcDeath(event) {
    const { npc } = event;
    // Wiki (Regicide): the guard by Tyras Camp's entrance can be killed instead of the forest one.
    if (npc?.getId?.() === NPC.CAMP_GUARD) {
      for (const player of new Set([event.killer, event.lastDamager].filter((p) => p?.isPlayer?.()))) {
        if (stage(player) !== STAGE.FOREST) continue;
        const guard = guards.get(player);
        guards.delete(player);
        if (guard) api.removeNpc(guard);
        common.advance(player, STAGE.GUARD);
      }
      return;
    }
    for (const [player, guard] of guards) {
      if (guard !== npc) continue;
      guards.delete(player);
      if (stage(player) === STAGE.FOREST) common.advance(player, STAGE.GUARD);
      return;
    }
  }

  // ---- traps ----------------------------------------------------------------------------------
  /** The leaf pit around a clicked leaf: the 3x3 of leaves it belongs to. */
  function pitBounds(location) {
    const [ox, oy, z] = xy(location);
    const leaf = new Set(LOC.PITFALL);
    const queue = [[ox, oy]];
    const seen = new Set([`${ox},${oy}`]);
    const tiles = [];
    for (let i = 0; i < queue.length && i < 25; i++) {
      const [x, y] = queue[i];
      const tile = new Location(x, y, z);
      const objects = [
        ...(ObjectManager?.objectsAt?.(tile) ?? []),
        ...(MapObjects?.mapObjects?.get?.(MapObjects.getHash(x, y, z)) ?? []),
      ];
      if (!objects.some((object) => leaf.has(object.getId?.()))) continue;
      tiles.push([x, y]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${x + dx},${y + dy}`;
        if (seen.has(key) || Math.abs(x + dx - ox) > 2 || Math.abs(y + dy - oy) > 2) continue;
        seen.add(key);
        queue.push([x + dx, y + dy]);
      }
    }
    if (!tiles.length) return { minX: ox, maxX: ox, minY: oy, maxY: oy };
    return {
      minX: Math.min(...tiles.map(([x]) => x)), maxX: Math.max(...tiles.map(([x]) => x)),
      minY: Math.min(...tiles.map(([, y]) => y)), maxY: Math.max(...tiles.map(([, y]) => y)),
    };
  }
  /** The near edge's first leaf, the pit's far edge and the tile beyond, from where the player stands. */
  function pitCrossing(player, bounds) {
    const pos = player.getLocation();
    const [px, py] = [pos.getX(), pos.getY()];
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    if (px < bounds.minX) return { first: [bounds.minX, clamp(py, bounds.minY, bounds.maxY)], edge: [bounds.maxX, py], beyond: [bounds.maxX + 1, py], dir: "east" };
    if (px > bounds.maxX) return { first: [bounds.maxX, clamp(py, bounds.minY, bounds.maxY)], edge: [bounds.minX, py], beyond: [bounds.minX - 1, py], dir: "west" };
    if (py < bounds.minY) return { first: [clamp(px, bounds.minX, bounds.maxX), bounds.minY], edge: [px, bounds.maxY], beyond: [px, bounds.maxY + 1], dir: "north" };
    if (py > bounds.maxY) return { first: [clamp(px, bounds.minX, bounds.maxX), bounds.maxY], edge: [px, bounds.minY], beyond: [px, bounds.minY - 1], dir: "south" };
    return null;
  }

  /** Where each player fell in from (the hand holds bring them back there). */
  const fellFrom = new WeakMap();
  function jumpLeaves(event) {
    const { player, location } = event;
    const crossing = pitCrossing(player, pitBounds(location));
    if (!crossing) return;
    const z = player.getLocation().getZ();
    if (Math.random() < chance(agility(player), 180, 255)) {
      // t1527: the move ends on the far leaf, the player stands beyond it.
      common.run(player, [
        { move: [...crossing.edge, z], speed: [30, 49], dir: crossing.dir, anim: SEQ.DIVE, delay: 20, ticks: 0 },
        { tele: [...crossing.beyond, z], preserveForceMovement: true },
        { sound: SOUND.jump, delay: 20 },
        { wait: 2 },
        { msg: "You safely jump across." },
        { run: () => api.emitCustomEvent("regicide:trap-passed", { player, trap: "jump" }) },
      ], { busyVarbit: true, agility: true });
      return;
    }
    fellFrom.set(player, xy(player.getLocation()));
    // t1514-t1517: onto the leaves, the stumble, then the spikes.
    fall(player, crossing.first);
  }

  /** A failed jump walks onto the leaves first; a player who walks onto them is already there. */
  function fall(player, onto) {
    common.run(player, [
      onto ? { walk: [onto] } : null,
      { wait: 1 },
      { msg: "It's a trap!" },
      { anim: SEQ.STUMBLE },
      { sound: SOUND.stumble_loop, loops: 3 },
      { wait: 1 },
      { msg: "You fall through and onto some spikes." },
      { tele: TILE.PIT },
      { say: "Ouch!" },
      { hit: [1, 18] },
      { anim: SEQ.GETUP },
      { sound: SOUND.fall_land },
      { sound: SOUND.human_hit_3, delay: 20 },
    ], { busyVarbit: true, agility: true });
  }

  /**
   * Wiki (Regicide, Isafdar): "If you ignore or fail the trap, you will fall through the leaves". Walking onto a
   * leaf tile instead of jumping falls the same way (the leaves do not block movement in the cache); the hand holds
   * then bring the player back to the tile they stepped on from.
   */
  // To y 3270: the northern pit's leaves are at y 3261-3263 (cache; the Wiki's map of the pits).
  const ISAFDAR = { minX: 2180, maxX: 2330, minY: 3130, maxY: 3270 };
  const leafZones = new Set();
  /** Each leaf tile is its own one-tile zone (AGENTS.md rule 7: no hook for every player every tick). */
  function zoneLeaves({ absX, absY }) {
    if (absX + 63 < ISAFDAR.minX || absX > ISAFDAR.maxX || absY + 63 < ISAFDAR.minY || absY > ISAFDAR.maxY) return;
    for (let x = Math.max(absX, ISAFDAR.minX); x <= Math.min(absX + 63, ISAFDAR.maxX); x++) {
      for (let y = Math.max(absY, ISAFDAR.minY); y <= Math.min(absY + 63, ISAFDAR.maxY); y++) {
        const key = `${x},${y}`;
        if (leafZones.has(key)) continue;
        const objects = MapObjects?.mapObjects?.get?.(MapObjects.getHash(x, y, 0)) ?? [];
        if (!objects.some((object) => LOC.PITFALL.includes(object.getId?.()))) continue;
        leafZones.add(key);
        api.onZoneEnter({ minX: x, maxX: x, minY: y, maxY: y, levels: [0] }, walkedOntoLeaves);
      }
    }
  }
  function walkedOntoLeaves({ player }) {
    if (ObstacleRunner.isBusy?.(player)) return;
    // The tile stepped on from: back along this tick's last step.
    const [x, y, z] = xy(player.getLocation());
    const run = player.getRunningDirection?.();
    const step = run && run.getX && (run.getX() || run.getY()) ? run : player.getWalkingDirection?.();
    let back = null;
    if (step?.getX && (step.getX() || step.getY())) {
      back = [x - step.getX(), y - step.getY(), z];
      for (let i = 0; i < 3 && leafZones.has(`${back[0]},${back[1]}`); i++) back = [back[0] - step.getX(), back[1] - step.getY(), z];
    }
    player.getMovementQueue().reset();
    fellFrom.set(player, back ?? TILE.EXIT_LANDING);
    fall(player, null);
  }

  /** t1524-t1525: reach for the hand holds, out the tick after. */
  function climbOut(player) {
    const back = fellFrom.get(player) ?? TILE.EXIT_LANDING;
    fellFrom.delete(player);
    common.run(player, [
      { anim: SEQ.REACH },
      { wait: 1 },
      { msg: "You climb out of the pit." },
      { tele: back },
    ], { busyVarbit: true });
  }

  function passSticks(event) {
    const { player, location } = event;
    const pos = player.getLocation();
    const [px, py, z] = [pos.getX(), pos.getY(), pos.getZ()];
    const definition = event.definition ?? event.object?.getDefinition?.();
    const face = event.object?.getFace?.() ?? 0;
    const sizeX = definition?.getSizeX?.() ?? 3;
    const sizeY = definition?.getSizeY?.() ?? 1;
    const width = face % 2 === 0 ? sizeX : sizeY;
    const height = face % 2 === 0 ? sizeY : sizeX;
    // Along the sticks' long side (t4272: three tiles x 2235-2237, crossed from 2238), towards the end further off.
    const alongX = width >= height;
    const [near, length, at] = alongX ? [location.x, width, px] : [location.y, height, py];
    const forward = at < near + length - 1;
    const tile = (v) => (alongX ? [v, py] : [px, v]);
    const first = tile(forward ? near : near + length - 1);
    // Trees stand against two of them (2203,3169 and 2278,3163): the crossing ends on the sticks' own last tile there.
    const past = forward ? near + length : near - 1;
    const beyond = api.core.RegionManager.blocked(new Location(...tile(past), z), null) ? tile(past + (forward ? -1 : 1)) : tile(past);
    const dir = alongX ? (forward ? "east" : "west") : (forward ? "north" : "south");
    if (Math.random() < chance(agility(player), 30, 155)) {
      const path = [];
      for (let step = 1, [x, y] = [px, py]; step <= 8 && (x !== beyond[0] || y !== beyond[1]); step++) {
        x += Math.sign(beyond[0] - x); y += Math.sign(beyond[1] - y);
        path.push([x, y]);
      }
      common.run(player, [
        { walk: path },
        { msg: "You manage to skillfully pass the trap." },
        // 237/01103 t1152: the league's "Cross a Trap in Isafdar" is awarded with this message.
        { run: () => api.emitCustomEvent("regicide:trap-passed", { player, trap: "pass" }) },
      ], { busyVarbit: true, agility: true });
      return;
    }
    common.count(player, "SPRING_COUNT");
    const trap = event.object;
    common.run(player, [
      { walk: [first] },
      { wait: 1 },
      { msg: "You set off the trap as you pass." },
      // t4274: knocked back a tile, still facing the sticks (angle 512 crossing west).
      { move: [px, py, z], speed: [10, 56], dir, anim: SEQ.STUMBLE_BACK, delay: 10, ticks: 0 },
      { tele: [px, py, z], preserveForceMovement: true },
      { run: () => { if (trap) sendLocAnim(player, trap, LOC_ANIM.WOODSPRING); } },
      { sound: SOUND.springtrap },
      { wait: 1 },
      { hit: 8 },
      { sound: SOUND.human_hit_2, delay: 20 },
    ], { busyVarbit: true, agility: true });
  }

  function sendLocAnim(player, object, id) {
    for (const viewer of [player]) viewer.getPacketSender().sendObjectAnimation(object, new Animation(id));
  }

  /** The four regicide_trap_arrowtrip around the wire shoot at the player (t1818). */
  function fireArrows(player, wire) {
    const { CacheDefinitions } = api.core;
    const trapId = CacheDefinitions.getLocId("regicide_trap_arrowtrip");
    const target = player.getLocation();
    for (let x = wire.x - 1; x <= wire.x + 2; x++) {
      for (let y = wire.y - 1; y <= wire.y + 2; y++) {
        const trap = MapObjects.get(trapId, new Location(x, y, wire.z ?? target.getZ()), null);
        if (!trap) continue;
        sendLocAnim(player, trap, LOC_ANIM.ARROWTRIP);
        new Projectile(trap.getLocation(), target, player, SPOT.ARROW, 0, 40, 4, 35, null).withAngle(45).withProgress(0).sendProjectile();
      }
    }
    common.sound(player, SOUND_EXTRA.tripwire_with_arrows, 20);
  }

  const TRIPWIRE_POST = 3920;

  /** The wire between the two posts: a post is stepped over by its wire (rsprox 230/2972 t20157-20162). */
  function wireOf(object, location, z) {
    if (object?.getId?.() === LOC.TRIPWIRE) return object;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const wire = MapObjects.get(LOC.TRIPWIRE, new Location(location.x + dx, location.y + dy, z), null);
      if (wire) return wire;
    }
    return object;
  }

  /**
   * A post clicked from beside it, off the wire's line, is first walked to (with clipping) the free tile at the end of the
   * wire on the player's own side, so the step never goes through the post. On the line the click is as recorded
   * (230/2972 t20157: the player already stood at the wire's end).
   */
  function routeToWireEnd(event) {
    const at = event.object?.getLocation?.();
    if (!at || !event.sourceLocation) return;
    const z = at.getZ();
    const wire = wireOf(event.object, { x: at.getX(), y: at.getY() }, z);
    const wireAt = wire?.getLocation?.();
    if (!wireAt || wire === event.object) return;
    const alongY = (wire.getFace?.() ?? 0) % 2 === 0;
    const span = wire.getDefinition?.()?.getSizeY?.() ?? 2;
    const { x, y } = event.sourceLocation;
    const [along, across, low] = alongY ? [y, x, wireAt.getY()] : [x, y, wireAt.getX()];
    if (across === (alongY ? wireAt.getX() : wireAt.getY())) return;
    // Both ends are tried and the one the player reaches first is taken: from a dead-end alcove only one of them can be walked
    // to (the row or column alone would pick the other, "I can't reach that!"), as when the wire itself is clicked. A tie goes
    // to the end on the player's own row or column; when neither can be reached the click says so.
    const ends = (along <= low ? [low - 1, low + span] : [low + span, low - 1])
      .map((end) => (alongY ? { x: wireAt.getX(), y: end, z } : { x: end, y: wireAt.getY(), z }));
    const standing = ends.find((end) => end.x === x && end.y === y);
    const player = event.player;
    const steps = standing || !player ? 0 : api.core.PathFinder.calculateRouteToAny(player, ends.map((end) => new Location(end.x, end.y, end.z)));
    const queue = player?.getMovementQueue?.();
    // The route it built ends at the end it chose; the walk below starts afresh.
    const picked = standing ?? (steps > 0 ? ends.find((end) => end.x === queue.lastDestX && end.y === queue.lastDestY) : null);
    event.destination = picked ?? ends[0];
  }

  function stepOverWire(event) {
    const { player } = event;
    const pos = player.getLocation();
    const [px, py, z] = [pos.getX(), pos.getY(), pos.getZ()];
    const wire = wireOf(event.object, event.location, z);
    const at = wire?.getLocation?.();
    const location = at ? { x: at.getX(), y: at.getY(), z } : event.location;
    const face = wire?.getFace?.() ?? 0;
    const span = (wire?.getDefinition?.() ?? event.definition)?.getSizeY?.() ?? 2;
    // The wire's two tiles lie across the path (t1815-t1819: 3152 -> 3153 -> 3154 -> 3155). From one of the two, on over
    // the other (230/2972 t20158-20162: 2251 -> 2252 -> 2253).
    const alongY = face % 2 === 0;
    const [low, high] = alongY ? [location.y, location.y + span - 1] : [location.x, location.x + span - 1];
    const [near, far] = (alongY ? py : px) <= low ? [low, high] : [high, low];
    const after = far + (near < far ? 1 : -1);
    const tile = (v) => (alongY ? [location.x, v] : [v, location.y]);
    const dir = alongY ? (near < far ? "north" : "south") : (near < far ? "east" : "west");
    const snagged = Math.random() >= chance(agility(player), 30, 155);
    common.run(player, [
      { walk: [tile(near)] },
      { wait: 1 },
      { move: [...tile(far), z], speed: [0, 30], dir, anim: SEQ.STEPOVER, ticks: 0 },
      { tele: [...tile(far), z], preserveForceMovement: true },
      { wait: 1 },
      snagged ? { run: () => {
        common.count(player, "BOW_COUNT");
        common.message(player, "You snag the trip wire as you step over it.");
        api.core.CombatFactory.poisonEntity(player, 10);
        fireArrows(player, location);
      } } : { msg: "You successfully step over the tripwire." },
      { walk: [tile(after)] },
      snagged ? { wait: 3 } : null,
      snagged ? { run: () => {
        player.getCombat().getHitQueue().addPendingDamage([new HitDamage(5, HitMask.RED), new HitDamage(5, HitMask.RED)]);
        common.sound(player, SOUND_EXTRA.human_hit_1, 20);
        common.sound(player, SOUND.human_hit_3, 20);
      } } : null,
    ], { busyVarbit: true, agility: true });
    if (!snagged) api.emitCustomEvent("regicide:trap-passed", { player, trap: "tripwire" });
  }

  function crossLog(event) {
    const { player, objectId, location } = event;
    const log = LOG_BALANCES[objectId];
    if (!log || location.y !== log.y) return false;
    if (agility(player) < 45 && !agilityWaived(api.core, player)) {
      common.message(player, "You need an Agility level of 45 to cross this log balance.");
      return true;
    }
    const pos = player.getLocation();
    const [a, b] = log.ends;
    const fromA = Math.abs(pos.getX() - a) <= Math.abs(pos.getX() - b);
    const [from, to] = fromA ? [a, b] : [b, a];
    const step = Math.sign(to - from);
    const steps = [];
    if (pos.getX() !== from || pos.getY() !== log.y) steps.push({ walk: [[from, log.y]] });
    for (let x = from + step; x !== to + step; x += step) {
      steps.push({ walk: [[x, log.y]] }, { sound: SOUND_EXTRA.log_balance });
    }
    common.run(player, steps, { busyVarbit: true, agility: true, render: 762 });
    return true;
  }

  function passArandarGate(event) {
    const { player, location, sourceLocation } = event;
    if (stage(player) < STAGE.SCROLL) {
      common.message(player, "No human may enter Tirannwn. Unless you have the proper documentation, sealed by one of the great houses.");
      return;
    }
    common.message(player, "The guards recognise Lord Iorwerth's seal and let you pass.");
    const sourceY = sourceLocation?.y ?? player.getLocation().getY();
    const pos = player.getLocation();
    common.moveTo(player, [pos.getX(), sourceY < location.y ? location.y + 2 : location.y - 2, pos.getZ()]);
  }

  // ---- routing --------------------------------------------------------------------------------
  function objectRoute(event) {
    if (event.objectId === TRIPWIRE_POST) { routeToWireEnd(event); return; }
    if (!LOC.PITFALL.includes(event.objectId)) {
      // One thicket is reached only from these clear tiles: (2303,3216) inside the small pocket north of it
      // ((2301,3215) and (2301-2304,3216), all that connects to its north landing), (2305,3213) from anywhere else.
      const at = event.object?.getLocation?.();
      if (event.objectId !== LOC.CROSS_OVER[0] || at?.getX() !== 2302 || at?.getY() !== 3214) return;
      const { x, y } = event.sourceLocation;
      const pocket = x >= 2301 && x <= 2304 && y >= 3215 && y <= 3216;
      event.destination = pocket ? { x: 2303, y: 3216, z: at.getZ() } : { x: 2305, y: 3213, z: at.getZ() };
      return;
    }
    const at = event.object?.getLocation?.();
    if (!at) return;
    const bounds = pitBounds(at);
    const from = event.sourceLocation;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    if (from.x < bounds.minX) event.destination = { x: bounds.minX - 1, y: clamp(from.y, bounds.minY, bounds.maxY), z: from.z };
    else if (from.x > bounds.maxX) event.destination = { x: bounds.maxX + 1, y: clamp(from.y, bounds.minY, bounds.maxY), z: from.z };
    else if (from.y < bounds.minY) event.destination = { x: clamp(from.x, bounds.minX, bounds.maxX), y: bounds.minY - 1, z: from.z };
    else if (from.y > bounds.maxY) event.destination = { x: clamp(from.x, bounds.minX, bounds.maxX), y: bounds.maxY + 1, z: from.z };
  }

  function objectInteraction(event) {
    const { player, objectId } = event;
    if (!player || !event.location || ObstacleRunner.isBusy?.(player)) return;
    const option = String(event.option ?? event.definition?.getActions?.()?.[event.clickType - 1] ?? "").toLowerCase();
    // Isafdar's trees (regicide_tree_*): Chop down answers nothing at all (t1136-t1143, t1392, t4221; no axe
    // message either). Ours: the same with an axe, which the capture did not hold.
    if (ISAFDAR_TREES.has(objectId) && option === "chop down") { event.handled = true; return; }
    if (objectId === LOC.WELL) {
      if (stage(player) < STAGE.STARTED) return;
      event.handled = true;
      travelWell(player);
      return;
    }
    if (objectId === LOC.CAVE_EXIT) {
      if (stage(player) < STAGE.STARTED) return;
      event.handled = true;
      leaveCave(player);
      return;
    }
    if (objectId === LOC.FOOTPRINTS) { event.handled = true; footprints(player); return; }
    if (CROSSING[objectId]) { event.handled = true; crossForest(event); return; }
    if (LOC.PITFALL.includes(objectId) && option === "jump") { event.handled = true; jumpLeaves(event); return; }
    if (objectId === LOC.HAND_HOLDS) { event.handled = true; climbOut(player); return; }
    if (objectId === LOC.WOODSPRING && option === "pass") { event.handled = true; passSticks(event); return; }
    if ((objectId === LOC.TRIPWIRE || objectId === TRIPWIRE_POST) && option === "step-over") { event.handled = true; stepOverWire(event); return; }
    if (LOG_BALANCES[objectId] && (!option || /cross|walk/i.test(option))) { if (crossLog(event)) event.handled = true; return; }
    if (ARANDAR_GATES.has(objectId)) { event.handled = true; passArandarGate(event); }
  }

  function login({ player }) {
    if (stage(player) === STAGE.STARTED && common.flag(player, "DOWN_WELL")) common.later(player, IDRIS_DELAY, () => meetIdris(player));
  }
  function logout({ player }) {
    removeElves(player);
    const guard = guards.get(player);
    if (guard) api.removeNpc(guard);
    guards.delete(player);
  }

  api.onObjectInteraction(objectInteraction);
  api.onObjectRoute(objectRoute);
  api.onNpcDeath(npcDeath);
  api.onPlayerLogin(login);
  api.onPlayerLogout(logout);
  api.onRegionLoaded(zoneLeaves);
  api.onCustomEvent("regicide:idris-attacked", idrisAttacked);
  api.onCustomEvent("regicide:elves-talk", elvesTalk);
  // A player who walked off before Idris came meets him on coming back (the well's delay starts it otherwise).
  api.onZoneEnter({ ...EXIT_AREA, levels: [0] }, ({ player }) => {
    if (stage(player) === STAGE.STARTED && common.flag(player, "DOWN_WELL") && !elves.has(player)) {
      common.later(player, IDRIS_DELAY, () => meetIdris(player));
    }
  });
  api.onCustomEvent("regicide:elves-briefed", elvesBriefed);

  return { TILE, meetIdris, chance, pitBounds, elves, guards };
}

module.exports = { register, TILE, chance };
