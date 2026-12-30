"use strict";

// Clan Wars, played as players play it, through the SDK only. Two chat-channels fight each other:
// - a `captain` switches their own chat-channel on, joins it and calls for fighters in public chat ("Clan Wars team 1: join my
//   chat-channel"); with enough in it, they challenge the other team's captain and accept the terms as they stand;
// - a `fighter` who reads a call for their team (or for any, team 0) joins that captain's chat-channel. One who is in a
//   chat-channel already fights for it;
// - told that a battle is agreed, everyone takes the Challenge portal; the wall gone, they fight whoever is not in their channel;
// - it logs how the battle ended; then it ends, or waits for the next battle with `again`.
// The hall, the portal, the screens and the lines are sdk.data.server.bossFight("Clan Wars").

const M = require("./Minigame.BotScripts");

const HOLD_MS = 60 * 1000;
const CLICK_EVERY_MS = 3000;
/** Between two public calls, and two challenges. */
const CALL_EVERY_MS = 15 * 1000;
const CHALLENGE_EVERY_MS = 9 * 1000;
/** A captain with somebody in the channel does not wait for a full team longer than this. */
const PATIENCE_MS = 3 * 60 * 1000;
const NEAR = 20;
/** This near a place on its round, it goes on to the next. */
const ARRIVED = 6;
/** What a captain without a chat-channel of their own is told, and anyone who joins one that is not there. */
const NO_CHANNEL = /^The channel you tried to join does not exist/;
/** The other answers to one who cannot join a channel. */
const SHUT_OUT = /^You are not allowed to join this user's chat-channel|^You are temporarily banned from this chat-channel|^You do not have a high enough rank to join this chat-channel|^This chat-channel is currently full/;
const CALL = /^clan wars team (\d): join my chat-channel/i;

const factsOf = (sdk) => sdk.data.server.bossFight("Clan Wars");
const varbit = (sdk, name) => Number(sdk.client.read.getVarbit(sdk.data.cache.varbit(name))) || 0;
const plain = (text) => String(text).replace(/<[^>]+>/g, "");
const sameName = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const shows = (sdk, component) => sdk.client.read.isInterfaceOpen(sdk.data.cache.component(component) >>> 16);

/** Whether the click named `what` may go out now (once every `everyMs`). */
function due(memo, what, nowMs, everyMs = CLICK_EVERY_MS) {
  memo.next ??= {};
  if (nowMs < (memo.next[what] ?? 0)) return false;
  memo.next[what] = nowMs + everyMs;
  return true;
}

function press(ctx, component, nowMs) {
  const { sdk } = ctx;
  if (due(ctx.minigame.memo, component, nowMs)) sdk.client.write.clickComponent(sdk.data.cache.component(component), 1);
  return { do: "wait" };
}

/** What the chat box said since: calls for a team, a challenge, a battle agreed, a chat-channel that isn't there. */
function listen(ctx, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const { challenge, agreed } = factsOf(sdk);
  memo.calls ??= {}; // by captain: the team, and the number of the line they last called in
  for (const line of sdk.client.read.getNewChat()) {
    const text = plain(line.text);
    const call = line.type === "public" && CALL.exec(text);
    if (call) memo.calls[line.from] = { team: Number(call[1]), serial: line.serial };
    else if (line.type === "public") continue;
    else if (text.includes(agreed)) memo.agreed = true;
    else if (text.includes(challenge.received)) memo.challenger = { name: text.slice(0, text.indexOf(challenge.received)).trim(), untilMs: nowMs + PATIENCE_MS };
    else if (/^Your chat-channel has now been enabled/.test(text)) Object.assign(memo, { noChannel: false, named: false });
    else if (NO_CHANNEL.test(text) || SHUT_OUT.test(text)) {
      if (NO_CHANNEL.test(text)) memo.noChannel = true;
      // That captain is gone until they call again.
      delete memo.calls[memo.joining];
    }
  }
}

/** The captain's chat-channel: switched on (its Setup screen's prefix), and joined. */
function ownChannel(ctx, name, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const channel = sdk.client.read.getChatChannel();
  if (channel && !sameName(channel.owner, name)) {
    if (due(memo, "leave", nowMs)) sdk.client.write.friendsChatAction({ action: "leave" });
    return null;
  }
  if (channel) return channel;
  if (!memo.noChannel) {
    if (due(memo, "join", nowMs)) sdk.client.write.friendsChatAction({ action: "join", name });
  } else if (memo.named) {
    return null; // typed: the server says when the channel is on
  } else if (sdk.client.read.getPrompt()?.kind === "text") {
    sdk.client.write.textDialog("Clan Wars");
    memo.named = true;
  } else if (shows(sdk, "chatchannel_setup:opt_prefix")) press(ctx, "chatchannel_setup:opt_prefix", nowMs);
  else press(ctx, "chatchannel_current:setup", nowMs);
  return null;
}

/** The player to challenge: who challenged this captain, else another team's captain in view. */
function rival(ctx, self, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const around = M.playersAround(sdk, self);
  const named = (name) => around.find((other) => sameName(sdk.client.read.name(other), name));
  if (memo.challenger && nowMs < memo.challenger.untilMs) return named(memo.challenger.name) ?? null;
  return Object.keys(memo.calls).filter((name) => memo.calls[name].team !== ctx.params.team).map(named).find(Boolean) ?? null;
}

function lead(ctx, self, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const { challenge, terms } = factsOf(sdk);
  const channel = ownChannel(ctx, sdk.client.read.name(self), nowMs);
  if (!channel) return { do: "wait" };
  if (shows(sdk, "chatchannel_setup:opt_prefix")) {
    sdk.client.write.closeModal();
    return { do: "wait" };
  }
  for (const component of [terms.setup, terms.confirm]) {
    if (shows(sdk, component)) return varbit(sdk, "clanwars_accept") === 1 ? { do: "wait" } : press(ctx, component, nowMs);
  }
  const fighters = channel.members.length - 1;
  memo.leadingSince ??= nowMs;
  if (fighters < ctx.params.size) {
    if (due(memo, "call", nowMs, CALL_EVERY_MS)) sdk.client.write.say(`Clan Wars team ${ctx.params.team}: join my chat-channel`);
    if (fighters < 1 || nowMs - memo.leadingSince < PATIENCE_MS) return { do: "wait" };
  }
  const other = rival(ctx, self, nowMs);
  if (!other) {
    // The other captain has to know this one: they call until somebody answers.
    if (due(memo, "call", nowMs, CALL_EVERY_MS)) sdk.client.write.say(`Clan Wars team ${ctx.params.team}: join my chat-channel`);
  } else if (due(memo, "challenge", nowMs, CHALLENGE_EVERY_MS)) sdk.client.write.interactPlayer(sdk.client.read.index(other), challenge.option);
  return { do: "wait" };
}

function enlist(ctx, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  if (sdk.client.read.getChatChannel()) return { do: "wait" };
  // Whoever called last is there still.
  const [captain] = Object.keys(memo.calls).filter((name) => ctx.params.team === 0 || memo.calls[name].team === ctx.params.team).sort((a, b) => memo.calls[b].serial - memo.calls[a].serial);
  if (!captain || !due(memo, "join", nowMs)) return { do: "wait" };
  memo.joining = captain;
  sdk.client.write.friendsChatAction({ action: "join", name: captain });
  return { do: "wait" };
}

/** Into the agreed battle by the portal, and its screen of terms answered. */
function enter(ctx, nowMs) {
  const { sdk } = ctx;
  const { portal, terms } = factsOf(sdk);
  if (shows(sdk, terms.confirm)) return press(ctx, terms.confirm, nowMs);
  const loc = sdk.client.read.findNearbyLoc(new RegExp(`^${portal}$`), { radius: NEAR });
  if (!loc || !due(ctx.minigame.memo, "portal", nowMs)) return { do: "wait" };
  return { do: "object", id: loc.id, x: loc.x, y: loc.y, z: loc.z, option: 1 };
}

/** The arena they stand in: only the captains' screens name it, so it is known by its map, as a player knows it. */
function arenaOf(sdk, { x, y, z }) {
  const at = sdk.client.read.getTemplateTile(x, y, z) ?? { x, y };
  const far = ({ middle: [mx, my] }) => M.tileDistance(at, { x: mx, y: my });
  return factsOf(sdk).grounds.reduce((best, ground) => (far(ground) < far(best) ? ground : best));
}

/** Nobody in view: to the other side's start, back by the middle to their own, and round again until somebody is. */
function search(ctx, here) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const { landings, middle } = arenaOf(sdk, here);
  const side = varbit(sdk, "clanwars_myteam") - 1;
  const round = [middle, landings[1 - side], middle, landings[side]];
  memo.leg ??= 0;
  const spot = () => sdk.client.read.getInstanceTile(...round[memo.leg % round.length]);
  if (M.tileDistance(here, spot()) <= ARRIVED) memo.leg += 1;
  const there = spot();
  return there ? { do: "travel", x: there.x, y: there.y, z: there.z, tolerance: ARRIVED } : { do: "wait" };
}

function battle(ctx, self, here, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  if (memo.fell || varbit(sdk, "clanwars_countdown") > 0) return { do: "wait" };
  const mates = new Set((sdk.client.read.getChatChannel()?.members ?? []).map(({ name }) => name.toLowerCase()));
  const enemies = M.playersAround(sdk, self).filter((other) => !mates.has(sdk.client.read.name(other).toLowerCase()) && sdk.client.queries.canAttack(self, other));
  const distance = (other) => M.tileDistance(here, sdk.client.read.location(other));
  const target = enemies.find((other) => other === memo.target) ?? enemies.sort((a, b) => distance(a) - distance(b))[0];
  memo.target = target ?? null;
  if (target) return { do: "fight", target, holdMs: HOLD_MS };
  return search(ctx, here);
}

/** The result screen's line, as its script was told. */
function result(sdk) {
  const { resultScript } = factsOf(sdk);
  const shown = sdk.client.read.getClientEvents({ method: "sendClientScript" }).filter(({ args }) => args[0] === resultScript).at(-1);
  return shown ? String(shown.args[2]) : "left it";
}

function play(ctx, nowMs) {
  const { sdk } = ctx;
  const self = sdk.client.read.self();
  const memo = ctx.minigame.memo;
  listen(ctx, nowMs);
  const down = sdk.client.read.healthRatio(self) <= 0 || sdk.client.read.dying(self);
  if (varbit(sdk, "clanwars_myteam") > 0) {
    memo.fighting = true;
    if (down) memo.fell = true;
    return down ? { do: "wait" } : battle(ctx, self, sdk.client.read.location(self), nowMs);
  }
  if (down) return { do: "wait" };
  if (memo.fighting) {
    memo.battles = (memo.battles ?? 0) + 1;
    ctx.log(`Battle ${memo.battles}${memo.fell ? ", fell" : ""}: ${result(sdk)}`);
    Object.assign(memo, { fighting: false, fell: false, agreed: false, challenger: null, leadingSince: null, target: null, leg: 0 });
    sdk.client.write.closeModal();
    return ctx.params.again === true ? { do: "wait" } : "stop";
  }
  const here = sdk.client.read.location(self);
  const { hall } = factsOf(sdk);
  // A walk still under way would close the screens it opens here, so it walks to its end first.
  if (!M.inBox(here, hall, 0) || ctx.minigame.travel) return { do: "travel", x: Math.round((hall[0] + hall[2]) / 2), y: Math.round((hall[1] + hall[3]) / 2), z: 0, tolerance: 3 };
  if (memo.agreed) return enter(ctx, nowMs);
  return ctx.params.role === "captain" ? lead(ctx, self, nowMs) : enlist(ctx, nowMs);
}

const clanWars = M.defineMinigameScript({
  id: "clan_wars",
  name: "Clan Wars",
  description:
    "Fights a Clan Wars battle for a chat-channel. A captain opens their own channel, calls for fighters and challenges the other captain; " +
    "a fighter joins the captain who calls for their team, or fights for the channel they are in.",
  activity: "clan-wars",
  params: {
    role: { type: "choice", label: "Role", choices: ["fighter", "captain"], default: "fighter" },
    team: { type: "number", label: "Team (0: any)", default: 0, min: 0, max: 9 },
    size: { type: "number", label: "Fighters a captain waits for", default: 4, min: 1, max: 99 },
    again: { type: "boolean", label: "Fight again after a battle", default: false },
  },
  play,
});

module.exports = { clanWars, _test: { play, listen, enlist } };
