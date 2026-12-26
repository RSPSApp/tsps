"use strict";

// The PvP Arena's ranked duels at the Emir's Arena, played as a player plays them, through the SDK only:
// - on the arena's grounds it opens the PvP Arena panel from the Grouping tab, finds the official 1v1 Duels group and
//   signs up, then waits for an opponent (varbits pvpa_affinitystatus, pvpa_upfront_paid);
// - invited, it takes the staging area steps in the hospital, and says it is ready at the supply chest;
// - in the duel it waits for the count, fights on the PvP engine with the week's build, and leaves by its way out;
// - it logs what the duel did to its rank and its points; then it ends, or signs up again with `again`.
// The panel, the steps, the chest and the lines are sdk.data.server.bossFight("PvP Arena").

const M = require("./Minigame.BotScripts");

const HOLD_MS = 30 * 60 * 1000;
/** Between two clicks on the same thing: the panel, the chest and the steps answer a few ticks later. */
const CLICK_EVERY_MS = 3000;
const NEAR = 20;
const REACH = 12;
/** pvpa_affinitystatus once signed up; clan_guest_affinitystatus once it looks at a group; pvpa_battlearea_status in a duel. */
const SIGNED_UP = 3;
const LOOKING = 3;
const DUELLING = 1;

const factsOf = (sdk) => sdk.data.server.bossFight("PvP Arena");
const varbit = (sdk, name) => Number(sdk.client.read.getVarbit(sdk.data.cache.varbit(name))) || 0;

/** Whether a click may go out now (one every few ticks). */
function due(memo, nowMs) {
  if (nowMs < (memo.clickAt ?? 0)) return false;
  memo.clickAt = nowMs + CLICK_EVERY_MS;
  return true;
}

/** The nearest of the locs with these names, clicked; null when none is in view. */
function clickLoc(ctx, names, nowMs) {
  const { sdk } = ctx;
  const ids = new Set(names.map((name) => sdk.data.cache.loc(name)));
  const loc = sdk.client.read.getNearbyLocs({ radius: NEAR }).filter((each) => ids.has(each.id)).sort((a, b) => a.distance - b.distance)[0];
  if (!loc) return null;
  return due(ctx.minigame.memo, nowMs) ? { do: "object", id: loc.id, x: loc.x, y: loc.y, z: loc.z, option: 1 } : { do: "wait" };
}

function press(ctx, component, nowMs) {
  if (due(ctx.minigame.memo, nowMs)) ctx.sdk.client.write.clickComponent(ctx.sdk.data.cache.component(component), 1);
  return { do: "wait" };
}

const shows = (sdk, component) => sdk.client.read.isInterfaceOpen(sdk.data.cache.component(component) >>> 16);

/** Outside: find the group, sign up, and wait to be invited. */
function recruit(ctx, here, nowMs) {
  const { sdk } = ctx;
  const { grounds, outside, panel, steps } = factsOf(sdk);
  if (M.answerDialog(sdk, [panel.group])) return { do: "wait" };
  const entrance = { do: "travel", x: outside[0], y: outside[1], z: 0, tolerance: 3 };
  if (!M.inBox(here, grounds, 0)) return entrance;
  if (varbit(sdk, "pvpa_upfront_paid") === 1) return clickLoc(ctx, steps, nowMs) ?? entrance;
  if (varbit(sdk, "pvpa_affinitystatus") === SIGNED_UP) return M.tileDistance(here, { x: outside[0], y: outside[1] }) > REACH ? entrance : { do: "wait" };
  if (!shows(sdk, panel.find)) return press(ctx, panel.open, nowMs);
  return press(ctx, varbit(sdk, "clan_guest_affinitystatus") === LOOKING ? panel.signUp : panel.find, nowMs);
}

/** Upstairs: ready at the chest, once. */
function prepare(ctx, nowMs) {
  const { sdk } = ctx;
  const { staging } = factsOf(sdk);
  if (varbit(sdk, "pvpa_stagingarea_iamready") === 1) return { do: "wait" };
  if (shows(sdk, staging.ready)) return press(ctx, staging.ready, nowMs);
  return clickLoc(ctx, [staging.chest], nowMs);
}

function duel(ctx, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const { ways } = factsOf(sdk);
  if (varbit(sdk, "pvpa_battlearea_status") !== DUELLING) return clickLoc(ctx, [ways.loser], nowMs) ?? { do: "wait" };
  if (memo.result || memo.drawn) return clickLoc(ctx, [ways.winner], nowMs) ?? { do: "wait" };
  const foe = memo.begun ? M.playersAround(sdk, sdk.client.read.self())[0] : null;
  return foe ? { do: "fight", target: foe, holdMs: HOLD_MS } : { do: "wait" };
}

/** What the chat box said since: a duel starts (whatever an earlier one said is over), its count is over, or the duel is. */
function listen(ctx) {
  const memo = ctx.minigame.memo;
  const { entered, begun, ending } = factsOf(ctx.sdk);
  for (const line of ctx.sdk.client.read.getNewChat({ types: ["game"] })) {
    const text = line.text.replace(/<[^>]+>/g, "");
    if (text.startsWith(entered)) Object.assign(memo, { begun: false, result: null, drawn: false });
    if (text === begun) memo.begun = true;
    if (text === ending.drawn) memo.drawn = true;
    if (text.startsWith(ending.won) || text.startsWith(ending.lost)) memo.result = text;
  }
}

function play(ctx, nowMs) {
  const { sdk } = ctx;
  const self = sdk.client.read.self();
  const memo = ctx.minigame.memo;
  listen(ctx);
  if (sdk.client.read.healthRatio(self) <= 0 || sdk.client.read.dying(self)) return { do: "wait" };
  if (varbit(sdk, "pvpa_battlearea_status") > 0) {
    memo.duelled = true;
    return duel(ctx, nowMs);
  }
  if (memo.duelled) {
    memo.duels = (memo.duels ?? 0) + 1;
    ctx.log(`Duel ${memo.duels}: ${memo.result ?? "a draw"}`);
    Object.assign(memo, { duelled: false, begun: false, result: null, drawn: false });
    if (ctx.params.again !== true) return "stop";
  }
  return prepare(ctx, nowMs) ?? recruit(ctx, sdk.client.read.location(self), nowMs);
}

const pvpArena = M.defineMinigameScript({
  id: "pvp_arena",
  name: "PvP Arena",
  description:
    "Plays ranked 1v1 duels at the Emir's Arena: signs up in the Duels group, takes the staging area steps when invited, says it is " +
    "ready, fights with the week's build and leaves. Two signed-up players are needed for a duel.",
  activity: "pvp-arena",
  params: { again: { type: "boolean", label: "Sign up again after a duel", default: false } },
  play,
});

module.exports = { pvpArena, _test: { play } };
