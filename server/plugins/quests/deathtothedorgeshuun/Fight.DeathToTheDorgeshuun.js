/**
 * Sigmund and his three guards in the water mill's cellar (the copy Mill.DeathToTheDorgeshuun opens).
 *
 * Captured: where everyone stands, the guard who takes on Zanik while the others go for the player, her shots that
 * never hurt them, Sigmund swinging twice and then leaving the player to his guards, his Protect from Missiles three ticks after the last guard falls, and his escape.
 * The Wiki: before that he prays against the style he is hit with, which doesn't stop the damage ("Sigmund's
 * protection prayers do not work"), and only he has to be beaten.
 */
const { STAGE } = require("./Script.DeathToTheDorgeshuun");

const SIGMUND_TILE = [2000, 5086, 0];
const GUARDS = [[2000, 5087, 0], [2000, 5085, 0], [1999, 5086, 0]];
const ZANIK_TILE = [2003, 5086, 0];
/** Captured: he speaks up as the player comes running to within four tiles. */
const CONFRONT_RANGE = 4;
const PRAYER_DELAY = 3;
/** Captured: he swings on ticks 2 and 6 of the fight, then not again until his guards are dead. */
const SIGMUND_TICKS = 7;
const SONG_AFTER = 46; // Harmony 2
const ANIM = { SLASH: 390, DEFEND: 388, ZANIK_SHOT: 5998, ZANIK_BLOCK: 6008 };
const GFX = { BOLT: 696, VANISH: 691 };
const SOUND = { PROTECT: 2676, GUARD: 2516, ZANIK_HIT: 1087, BOW: 1081, VANISH: 200 };
const INVISIBLE = 716;
const GUARDS_DEAD_VARBIT = 2283;
const ZANIK_COOLDOWN = 4;
const GUARD_MAX_HIT = 3;
const CONFRONTING = "showdown-with-sigmund-confronting-sigmund";
const DEFEATING = "showdown-with-sigmund-defeating-sigmund";

function createFight(api, ctx, cellarOf) {
  const { CombatType, Graphic, HitDamage, HitMask, NpcIdentifiers: N } = api.core;
  const { script: S, stagehand, follower } = ctx;
  const { Scenes } = stagehand;
  /** Sigmund's forms by the prayer over his head, and what he says as he takes it up. */
  const PRAYERS = {
    melee: { id: N.SIGMUND_2, words: "attacking-sigmund-with-melee" },
    ranged: { id: N.SIGMUND_3, words: "attacking-sigmund-with-ranged" },
    magic: { id: N.SIGMUND_4, words: "attacking-sigmund-with-magic" },
    zanik: { id: N.SIGMUND_5, words: "when-zanik-attacks-sigmund" },
  };

  const here = (mobile) => {
    const at = Scenes.toSource(mobile);
    return { x: at.getX(), y: at.getY() };
  };
  const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const alive = (npc) => npc?.isRegistered?.() === true && npc.getHitpoints() > 0;
  const sync = (player) => {
    const dead = ctx.millGuards(player);
    player.getPacketSender().sendVarbit(GUARDS_DEAD_VARBIT, GUARDS.filter((_, index) => dead & (1 << index)).length);
  };

  function place(player, state) {
    const sigmund = stagehand.actor(state, "sigmund", PRAYERS.melee.id, SIGMUND_TILE, [2005, 5086]);
    sigmund?.setNpcTransformationId(N.SIGMUND);
    GUARDS.forEach((tile, index) => {
      if (!(ctx.millGuards(player) & (1 << index))) stagehand.actor(state, `guard${index}`, N.GUARD, tile, [2005, 5086]);
    });
  }

  const fighters = (state) => [state.cast.zanik, state.cast.sigmund, ...GUARDS.map((_, index) => state.cast[`guard${index}`])];

  /** The guard fighting Zanik: the first still standing. */
  const opponent = (state) => GUARDS.map((_, index) => state.cast[`guard${index}`]).find(alive) ?? null;

  function mayAttack(state, attacker, target) {
    if (!state.fighting) return false;
    const { zanik } = state.cast;
    if (attacker === zanik || target === zanik) return false;
    return attacker === opponent(state) ? false : null;
  }

  function tick(player, state) {
    if (state.busy || player.getHitpoints() <= 0) return;
    const { sigmund, zanik } = state.cast;
    if (!sigmund) return;
    if (!state.fighting) {
      if (apart(here(player), here(sigmund)) <= CONFRONT_RANGE && !S.chatOpen(player)) confront(player, state);
      return;
    }
    const foe = opponent(state);
    if (foe) {
      if (foe.getCombat().getTarget()) foe.getCombat().reset();
    } else if (!state.alone && ++state.sinceGuards >= PRAYER_DELAY) {
      pray(player, state, "zanik");
      state.alone = true;
    }
    // Ours: he still answers a player who goes for him first.
    const standsOff = foe && ++state.sinceStart > SIGMUND_TICKS && player.getCombat().getTarget() !== sigmund;
    if (standsOff && sigmund.getCombat().getTarget()) sigmund.getCombat().reset();
    for (const npc of [...(standsOff ? [] : [sigmund]), ...GUARDS.map((_, index) => state.cast[`guard${index}`])]) {
      if (npc !== foe && alive(npc) && !npc.getCombat().getTarget()) npc.getCombat().attack(player);
    }
    const target = foe ?? (state.alone ? sigmund : null);
    if (zanik && alive(target)) zanikFights(player, state, zanik, target, target === foe);
  }

  /** Zanik and her opponent, a shot and a swing in turn every four ticks. */
  function zanikFights(player, state, zanik, target, struck) {
    const distance = apart(here(zanik), here(target));
    if (struck && distance > 1) {
      if (!target.getMovementQueue().isMovings()) target.getMovementQueue().addCheckpoint(zanik.getLocation());
      return;
    }
    const beat = state.beat = ((state.beat ?? -1) + 1) % ZANIK_COOLDOWN;
    const from = here(zanik), to = here(target);
    if (beat === 0) {
      const end = 41 + 5 * Math.max(1, distance);
      zanik.setPositionToFace(target.getLocation());
      stagehand.anim(zanik, ANIM.ZANIK_SHOT);
      stagehand.anim(target, ANIM.DEFEND, end);
      stagehand.areaSound(player, SOUND.BOW, [from.x, from.y, 0]);
      stagehand.projectile(player, {
        id: GFX.BOLT, from: [from.x, from.y, 0], to: [to.x, to.y, 0], start: 41, end, startHeight: 110, endHeight: 146, angle: 15, progress: 11,
      });
    } else if (beat === 1 && struck) {
      target.setPositionToFace(zanik.getLocation());
      stagehand.anim(target, ANIM.SLASH);
      stagehand.anim(zanik, ANIM.ZANIK_BLOCK);
      stagehand.areaSound(player, SOUND.GUARD, [to.x, to.y, 0]);
    } else if (beat === 2) {
      strike(target, 0);
      if (!struck) return;
      strike(zanik, Math.floor(Math.random() * (GUARD_MAX_HIT + 1)));
      stagehand.areaSound(player, SOUND.ZANIK_HIT, [from.x, from.y, 0]);
    }
  }

  function strike(npc, damage) {
    const dealt = Math.min(damage, Math.max(0, npc.getHitpoints() - 1));
    npc.getCombat().getHitQueue().addPendingDamage([new HitDamage(dealt, dealt > 0 ? HitMask.RED : HitMask.BLUE)]);
  }

  function confront(player, state) {
    const { sigmund, zanik } = state.cast;
    state.busy = true;
    fighters(state).forEach((npc) => stagehand.solid(npc, true));
    if (zanik) {
      zanik.setFollowing(null);
      zanik.moveTo(Scenes.tileFor(player, ZANIK_TILE));
      zanik.setNpcTransformationId(N.ZANIK_10);
      zanik.setPositionToFace(Scenes.tileFor(player, SIGMUND_TILE));
      follower.sync(player);
    }
    stagehand.speak(player, state, N.SIGMUND, S.variant(CONFRONTING), () => {
      ctx.advance(player, STAGE.MILL);
      state.busy = false;
      state.fighting = true;
      state.sinceGuards = 0;
      state.sinceStart = 0;
      pray(player, state, "melee");
      sigmund.getCombat().attack(player);
    });
  }

  function pray(player, state, style) {
    const { sigmund } = state.cast;
    if (!alive(sigmund) || state.prayer === style) return;
    state.prayer = style;
    sigmund.setNpcTransformationId(PRAYERS[style].id);
    sigmund.forceChat(S.variant(`${CONFRONTING}-${PRAYERS[style].words}`)[0].text);
    stagehand.sound(player, SOUND.PROTECT);
  }

  function sceneOfNpc(npc) {
    const player = npc?.__questSceneOwner;
    const state = player ? cellarOf(player) : null;
    return state && Object.values(state.cast).includes(npc) ? { player, state } : null;
  }

  function hitTaken({ npc, hit }) {
    const found = sceneOfNpc(npc);
    if (!found || npc !== found.state.cast.sigmund || found.state.alone || !found.state.fighting) return;
    const type = hit?.getCombatMethod?.()?.type?.();
    const style = type === CombatType.MAGIC ? "magic" : type === CombatType.RANGED ? "ranged" : type === CombatType.MELEE ? "melee" : null;
    if (style) pray(found.player, found.state, style);
  }

  /** Neither Zanik nor Sigmund dies here: his ring of life takes him away. */
  function dying(event) {
    const found = sceneOfNpc(event.npc);
    if (!found) return;
    const { player, state } = found;
    if (event.npc !== state.cast.sigmund && event.npc !== state.cast.zanik) return;
    event.preventDeath = true;
    event.npc.setHitpoints(1);
    if (event.npc === state.cast.sigmund && state.fighting) beaten(player, state);
  }

  function guardDied({ npc }) {
    const found = sceneOfNpc(npc);
    const index = found ? GUARDS.findIndex((_, i) => found.state.cast[`guard${i}`] === npc) : -1;
    if (index < 0) return;
    delete found.state.cast[`guard${index}`];
    ctx.setMillGuards(found.player, ctx.millGuards(found.player) | (1 << index));
  }

  function beaten(player, state) {
    const { sigmund, zanik } = state.cast;
    state.fighting = false;
    state.busy = true;
    ctx.advance(player, STAGE.SIGMUND_DEFEATED);
    player.getCombat().reset();
    sigmund.getCombat().reset();
    // Ours: the guards go with him, for a player who went straight for Sigmund.
    GUARDS.forEach((_, index) => stagehand.remove(state, `guard${index}`));
    stagehand.speak(player, state, N.SIGMUND, [
      S.pick(DEFEATING, "Curse you"),
      S.run(() => {
        stagehand.song(player, SONG_AFTER);
        stagehand.at(player, state, 1, () => vanish(player, state));
      }),
      S.pick(DEFEATING, "What happened?"), S.pick(DEFEATING, "He must have had a ring of life!"),
      S.pick(DEFEATING, "The important thing is we stopped him!"),
    ], () => {
      vanish(player, state);
      state.busy = false;
      stagehand.solid(zanik, false);
      zanik?.setFollowing(player);
    });
  }

  function vanish(player, state) {
    const { sigmund } = state.cast;
    if (!sigmund || state.vanished) return;
    state.vanished = true;
    const at = here(sigmund);
    sigmund.performGraphic(new Graphic(GFX.VANISH));
    sigmund.setNpcTransformationId(INVISIBLE);
    stagehand.areaSound(player, SOUND.VANISH, [at.x, at.y, 0]);
    stagehand.at(player, state, 3, () => stagehand.remove(state, "sigmund"));
  }

  return { place, tick, mayAttack, sync, hitTaken, dying, guardDied };
}

module.exports = { createFight };
