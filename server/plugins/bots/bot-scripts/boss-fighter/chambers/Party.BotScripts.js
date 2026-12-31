"use strict";

// How a party gets into the Chambers of Xeric: it is a chat-channel. Whoever leads switches their own on, makes a party of it at the
// recruiting board and calls the others into it, then goes in first and begins the raid from its tab once everyone is inside.

const Cues = require("../Cues.BotScripts");
const { SIGHT, answer, isMate, isOurs, patienceOf, plain, rosterOf, sizeOf } = require("../raid/Party.BotScripts");
const { gap } = require("../raid/Stage.BotScripts");

const CALL_TICKS = 15;
const HEARD_TICKS = 2;
/** Who is this near hears it, and whoever gets here soon after it was called goes by it, too. */
const HEARS_TILES = 10;
const RECENT_TICKS = 40;
const CLICK_TICKS = 5;
const PATIENCE_TICKS = 30;
const CHAT_LINES = 40;
const CHANNEL_NAME = "Raids";
const NONE_THERE = "The channel you tried to join does not exist";
const NOW_ON = "Your chat-channel has now been enabled";
const [PROMPT, SETUP] = ["chatchannel_setup:opt_prefix", "chatchannel_current:setup"];

/** Runs what is due at most once in so many ticks; true when it did. */
function every(memory, name, tick, ticks, click) {
  if (tick - (memory.clicks[name] ?? -Infinity) < ticks) return false;
  memory.clicks[name] = tick;
  click();
  return true;
}

/** Who calls for a party aloud nearby: whoever's channel the player is in already, else the last of them. One the game knows no party of is not heard until they call again. */
function callerOf({ read }, party, { since, refused }, me, params) {
  const near = new Set(read.getNearbyPlayers({ radius: SIGHT }).map(({ name }) => plain(name)));
  const callers = read.getChat({ types: ["public"], limit: CHAT_LINES }).map(({ tick, text, from }) => ({ tick, text: plain(text), from: plain(from ?? "") }))
    .filter(({ tick, text, from }) => text === party.says && from !== plain(me.name) && near.has(from) && isOurs(params, from) && tick >= since - RECENT_TICKS && tick > (refused.get(from) ?? -Infinity)).map(({ from }) => from);
  const owner = plain(read.getChatChannel()?.owner ?? "");
  return callers.includes(owner) ? owner : callers.at(-1) ?? null;
}

/** The leader's own chat-channel: joined, and before that switched on. True once in it. */
function ownChannel(sdk, me, memory, tick) {
  const { read, write } = sdk.client;
  const button = (name) => sdk.data.cache.component(name);
  const says = (words) => Cues.told(sdk, CHAT_LINES).some((line) => line.tick >= memory.since && line.text.includes(words));
  const channel = read.getChatChannel();
  if (channel) {
    if (plain(channel.owner) === plain(me.name)) return true;
    every(memory, "leave", tick, CLICK_TICKS, () => write.friendsChatAction({ action: "leave" }));
  } else if (!says(NONE_THERE) || says(NOW_ON)) every(memory, "join", tick, CLICK_TICKS, () => write.friendsChatAction({ action: "join", name: me.name }));
  else if (read.getPrompt()?.kind === "text") write.textDialog(CHANNEL_NAME);
  else if (read.isInterfaceOpen(button(PROMPT) >> 16)) every(memory, "prefix", tick, CLICK_TICKS, () => write.clickComponent(button(PROMPT), 1));
  else every(memory, "setup", tick, CLICK_TICKS, () => write.clickComponent(button(SETUP), 1));
  return false;
}

/** The party made at the board; true once the board shows it. */
function make(sdk, party, memory, tick) {
  const { read, write } = sdk.client;
  if (read.getVarbit(party.leads) === 1) return true;
  if (read.isInterfaceOpen(party.list)) {
    every(memory, "make", tick, CLICK_TICKS, () => write.send({ type: "dialogue_continue", widgetId: party.buttons, childIndex: party.make }));
    return false;
  }
  const board = read.getNearbyLocs({ radius: SIGHT }).filter(({ id }) => id === party.board)[0];
  if (board) every(memory, "board", tick, CLICK_TICKS, () => write.interactLoc(board.x, board.y, board.id, party.option));
  return false;
}

/** One tick outside: true once the player may go in. */
function gather({ sdk, params }, party, memory, tick) {
  const { read, write } = sdk.client;
  const me = read.getPlayer();
  for (const { name } of read.getNearbyPlayers({ radius: SIGHT })) if (isMate(params, name)) memory.team.add(plain(name));
  const caller = memory.leads ? null : callerOf(sdk.client, party, memory, me, params);
  if (caller) {
    const channel = read.getChatChannel();
    if (channel && plain(channel.owner) === caller) return channel.members.length > 0;
    if (channel) every(memory, "leave", tick, CLICK_TICKS, () => write.friendsChatAction({ action: "leave" }));
    else every(memory, "join", tick, CLICK_TICKS, () => write.friendsChatAction({ action: "join", name: caller }));
    return false;
  }
  if (!memory.leads) {
    const first = [...memory.team, plain(me.name)].filter((name) => !memory.passed.has(name)).sort()[0];
    if (params.party > 1 && !memory.team.size) return false;
    if (first !== plain(me.name)) {
      memory.waits ??= tick;
      if (tick - memory.waits < PATIENCE_TICKS) return false;
      memory.passed.add(first);
      memory.waits = null;
      return false;
    }
    memory.leads = true;
  }
  if (!ownChannel(sdk, me, memory, tick) || !make(sdk, party, memory, tick)) return false;
  // They stay in the channel after a raid: all of them are ready only once they are back here, and none comes in before a call.
  const members = new Set(read.getChatChannel().members.map(({ name }) => plain(name)));
  // Whoever heard an earlier call waits at the way in by now. The bank is near neither, and who is there is not ready.
  const door = { x: party.door.tile[0], y: party.door.tile[1] };
  const back = read.getNearbyPlayers({ radius: SIGHT }).filter((player) => Math.min(gap(player, me), gap(player, door)) <= HEARS_TILES).map(({ name }) => plain(name));
  const { whole } = rosterOf(params, back.filter((name) => members.has(name)), me.name);
  if (whole && memory.clicks.call !== undefined && tick - memory.clicks.call >= HEARD_TICKS && memory.all) return true;
  if (whole && !memory.all) {
    memory.all = true;
    delete memory.clicks.call;
  }
  every(memory, "call", tick, CALL_TICKS, () => write.say(party.says));
  return false;
}

/** From the recruiting board into the raid. "stop" when it did not come to that. */
async function goIn(ctx, boss, fight, lookAfter) {
  const { sdk, state, params, log } = ctx;
  const { read, write, actions } = sdk.client;
  const { party, yes } = boss.chambers;
  const memory = { since: read.tick(), team: new Set(), passed: new Set(), refused: new Map(), clicks: {}, leads: false };
  let ready = false;
  for (let waited = 0; waited < patienceOf(params); waited++) {
    lookAfter(ctx);
    if (state.diedAt !== null) return undefined;
    if (fight.inLair(sdk, boss)) {
      state.visit = fight.newVisit();
      return undefined;
    }
    const tick = read.tick();
    if (!ready && gather(ctx, party, memory, tick)) {
      ready = true;
      await actions.closeInterface();
    }
    // Whoever called has no party: anyone can say the words.
    if (ready && !memory.leads && Cues.told(sdk, CHAT_LINES).some((line) => line.tick >= memory.clicks.door && line.text === party.none)) {
      memory.refused.set(plain(read.getChatChannel()?.owner ?? ""), tick);
      delete memory.clicks.door;
      ready = false;
    }
    if (ready && !answer(sdk.client, yes)) {
      every(memory, "door", tick, CLICK_TICKS, () => {
        const door = read.getNearbyLocs({ radius: SIGHT }).find(({ id }) => id === party.door.id);
        if (door) write.interactLoc(door.x, door.y, door.id, "Enter");
        else write.walk(party.door.tile[0], party.door.tile[1], true);
      });
    }
    await actions.waitForTicks(1);
  }
  log(`Could not get a party into ${boss.name}`);
  return "stop";
}

/** In the first room: begins the raid when all are in, for whoever leads it. True once it has begun. */
function begun({ sdk, params }, { begin, yes }, known, tick) {
  const { read, write } = sdk.client;
  if (read.getVarbit(begin.stage) > 0) return true;
  if (read.getVarbit(begin.leads) !== 1 || answer(sdk.client, yes)) return false;
  // A guest who does not come in is not waited for forever.
  known.waits ??= tick;
  // A guest may look around in there; its own team stands where it came in.
  const mates = params.briefing?.team ? rosterOf(params, read.getNearbyPlayers({ radius: SIGHT }).map(({ name }) => name), read.getPlayer().name).mates.length + 1 : params.party;
  const all = (read.getVarbit(begin.players) >= sizeOf(params) && mates >= params.party) || (params.guests > 0 && tick - known.waits >= patienceOf(params));
  if (!all || tick - (known.asked ?? -Infinity) < CLICK_TICKS) return false;
  known.asked = tick;
  write.clickComponent(begin.button, 1);
  return false;
}

module.exports = { goIn, begun };
