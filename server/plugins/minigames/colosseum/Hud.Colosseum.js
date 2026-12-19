"use strict";

const Shared = require("./Shared.Colosseum");

// RSProx 237/1150 (Leagues VI): landing at t14765, first phase line at t14797 and kill at t14991.
// Normal world (243/930008, 231/911282): the bar opens at t4924 / t10961 and, until the killing
// hit (t5357 / t11387), its colours and open script are re-sent on every fight tick except most
// ticks that send a refresh (2887) - 409 of 434 and 410 of 427 ticks.
const SHOW_DELAY = 2;
const PHASE_REFRESH_TICKS = 5;
const KILL_REFRESH_TICKS = 8;
const KILL_FADE_DELAY = 13;

function landed(run) {
  const fight = run.solFight;
  Shared.later(run, SHOW_DELAY, () => {
    if (run.stage !== "wave" || run.dying || run.solFight !== fight) return;
    const current = fight.npc.getHitpoints();
    if (current <= 0) return;
    fight.hud = { current };
    Shared.api().emitCustomEvent("boss-hud:show", {
      player: run.player,
      npcId: fight.npc.getId(),
      current,
      maximum: fight.npc.getMaxHitpoints(),
      fadeIn: false,
    });
  });
}

function update(run, hitpoints = run.solFight.npc.getHitpoints()) {
  const hud = run.solFight.hud;
  if (!hud) return;
  const current = Math.max(0, hitpoints);
  if (hud.current === current) return;
  hud.current = current;
  Shared.api().emitCustomEvent("boss-hud:update", { player: run.player, current });
}

/**
 * Every fight tick while the bar is up: the hitpoints if they changed, then either the phase
 * change's refresh (2887) or the colours and open script again - a refresh tick re-sends nothing
 * else in 243/930008 (25 of 28 refresh ticks; t4988, t4989) and most of 231/911282's (17 of 28).
 */
function tick(run) {
  const hud = run.solFight?.hud;
  if (!hud) return;
  update(run);
  if (hud.phaseRefresh > 0) {
    hud.phaseRefresh -= 1;
    Shared.api().emitCustomEvent("boss-hud:fade", { player: run.player, fadeIn: true });
    return;
  }
  Shared.api().emitCustomEvent("boss-hud:reopen", { player: run.player });
}

/** Send each hit, including hits that share a game tick. The fight tick covers healing. */
function damageApplied({ target }) {
  const run = target?.__colosseumRun;
  if (run && run.solFight?.npc === target) update(run);
}

function refresh(run, hud, remaining) {
  hud.refresh?.stop();
  hud.refresh = Shared.repeat(run, 1, () => {
    if (run.solFight?.hud !== hud) return false;
    Shared.api().emitCustomEvent("boss-hud:fade", { player: run.player, fadeIn: true });
    remaining -= 1;
    return remaining > 0;
  });
}

/** The phase line comes on his attack, after the fight tick: the refresh starts on the next one. */
function phaseChanged(run) {
  const hud = run.solFight.hud;
  if (hud) hud.phaseRefresh = PHASE_REFRESH_TICKS;
}

/**
 * On the kill-message tick (one tick after the killing hit): the refresh from +0 to +8, nine sends
 * (243/930008 t5358-5366, 231/911282 t11388-11396), then the fade at +13.
 */
function defeated(run) {
  const fight = run.solFight;
  const hud = fight.hud;
  if (!hud) return;
  update(run, 0);
  hud.phaseRefresh = 0;
  Shared.api().emitCustomEvent("boss-hud:fade", { player: run.player, fadeIn: true });
  refresh(run, hud, KILL_REFRESH_TICKS);
  Shared.later(run, KILL_FADE_DELAY, () => {
    if (run.solFight?.hud !== hud) return;
    fight.hud = null;
    Shared.api().emitCustomEvent("boss-hud:hide", { player: run.player, clearContainer: true });
  });
}

function drop(run) {
  const fight = run.solFight;
  if (!fight?.hud) return;
  fight.hud.refresh?.stop();
  fight.hud = null;
  Shared.api().emitCustomEvent("boss-hud:hide", { player: run.player, fade: false, afterTicks: 0 });
}

module.exports = { landed, update, tick, damageApplied, phaseChanged, defeated, drop };
