"use strict";

// The crew in hazardous waters (rsprox 3834, 940, 944 and others; Wiki, Sailing hazards): they
// panic, dropping their jobs, and take no orders until the boat is out. The side panel shows it
// (position 1, every crew slot), those at a salvaging hook say why, and a while in some wave or
// cry. As the boat picks up speed outside they are idle again: their orders are gone.
// In icy seas and the eternal cold they freeze instead, at once and without a word (1029, 951).
// Ours: when each starts waving or crying (2 to 9 ticks in, as the two or three recorded did) and which.
const common = require("../crew/Common.Crew");
const lines = require("../crew/Lines.Crew");
const assign = require("../crew/Assign.Crew");
const salvageCrew = require("../crew/Salvage.Crew");
const { SPOTANIM_FROZEN } = require("./Kinds.Hazards");

const { POSITION, VARBIT } = common;
/** The first faster tick out of the waters, the second safe one, finds them calm (rsprox 940, 3467). */
const CALM_TICKS = 2;
const EMOTES = [863, 860]; // emote_wave, emote_cry
const EMOTE_TICKS = [2, 9];

/** Each panicking boat: { since, safeFor, emotes: member -> tick }. */
const panics = new Map();

function isPanicking(boat) {
  return panics.has(boat);
}

/** Live's crew slots all change together, whoever is in them and aboard. */
function sendPositions(player, boat, position) {
  const sender = player.getPacketSender();
  for (let slot = 0; slot < common.MAX_SLOTS; slot++) sender.sendVarbit(VARBIT.SLOT0_POSITION + slot, position);
  for (const { slot } of common.crewAboard(boat)) sender.sendVarbit(VARBIT.SIDEPANEL_SLOT0_POSITION + slot, position);
}

function atHook(owned, member) {
  return member.position >= POSITION.HOTSPOT0
    && assign.jobAt(owned, member.position)?.kind === salvageCrew.CREW_FACILITY_HOOK;
}

/** Frozen where they stand. */
function freeze(member) {
  const { Animation, Graphic } = common.core();
  member.npc.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  member.npc.performGraphic(new Graphic(SPOTANIM_FROZEN));
}

/** The boat is in hazardous waters this tick: anyone still at work panics, or freezes where it's that cold. */
function panic(player, owned, boat, frozen = false) {
  const calm = common.crewAboard(boat).filter((member) => member.position !== POSITION.PANIC);
  let state = panics.get(boat);
  if (!state || calm.length) {
    const started = state?.ticks ?? 0;
    state ??= { ticks: 0, safeFor: 0, emotes: new Map() };
    panics.set(boat, state);
    for (const member of calm) {
      const hook = atHook(owned, member);
      assign.stopJob(player, boat, member);
      member.position = POSITION.PANIC;
      if (frozen) {
        freeze(member);
        continue;
      }
      if (hook) lines.sayUnsafe(member.npc, member.crew);
      const [low, high] = EMOTE_TICKS;
      state.emotes.set(member, started + low + Math.floor(Math.random() * (high - low + 1)));
    }
    // What is saved is what they come back to: nothing to do.
    common.update(player, (crew) => crew.positions.fill(POSITION.IDLE), false);
    sendPositions(player, boat, POSITION.PANIC);
  }
  state.safeFor = 0;
  state.ticks++;
  for (const member of common.crewAboard(boat)) {
    if (state.emotes.get(member) !== state.ticks) continue;
    member.npc.performAnimation(new (common.core().Animation)(EMOTES[Math.floor(Math.random() * EMOTES.length)]));
  }
}

/** The boat is in safe waters this tick: the crew calm down a few ticks after it got there. */
function settle(player, boat) {
  const state = panics.get(boat);
  if (!state || ++state.safeFor < CALM_TICKS) return;
  calm(player, boat);
}

function calm(player, boat) {
  if (!panics.delete(boat)) return;
  const { Animation } = common.core();
  for (const member of common.crewAboard(boat)) {
    if (member.position !== POSITION.PANIC) continue;
    member.position = POSITION.IDLE;
    member.npc.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  }
  sendPositions(player, boat, POSITION.IDLE);
}

/** Panicking crew ignore the captain (Wiki). */
function canOrder(event) {
  const boat = common.core().Sailing.instanceAboard(event.player);
  if (boat && isPanicking(boat)) event.allowed = false;
}

/** The boat was left: nobody aboard to panic. */
function boatLeft({ player, boat }) {
  calm(player, boat);
}

function attach(api) {
  api.onCustomEvent("sailing:can-order-crew", canOrder);
  api.onCustomEvent("sailing:left", boatLeft);
}

module.exports = { attach, panic, settle, isPanicking, CALM_TICKS };
