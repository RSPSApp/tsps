"use strict";

// How a team of raiders gets in together: a party made on the board outside, whoever is first by name makes it and the others ask to
// join, and then through the door, whoever leads first.

const Cues = require("../Cues.BotScripts");
const Chest = require("./Chest.BotScripts");
const { gap } = require("./Stage.BotScripts");

const SIGHT = 32;
const CHAT_LINES = 60;
/** How long making a party may take, and how long the way in after that. */
const PARTY_TICKS = 600;
/** The same with guests to wait for: they come when they come. */
const GUEST_TICKS = 3000;
const STRAGGLER_TICKS = 300;
const ENTER_TICKS = 100;
/** Between two clicks on the board's lists, and how long an application is given. */
const LIST_TICKS = 4;
const APPLIED_TICKS = 40;
/** Whoever should make the party and has not done so for this long is passed over: not everyone by the board is there for a raid. */
const PATIENCE_TICKS = 20;
const PASS_TICKS = 5;
/** So near the middle of the last room everything in it shows. */
const GATHER_TILES = 5;

/** So near the way in a click on it is no walk any more. */
const DOOR_TILES = 4;

const plain = (text) => String(text).replace(/<[^>]*>/g, "").replaceAll("\u00a0", " ").trim();

/** How many go in together: the team, and those who join it on their own. */
const sizeOf = ({ party, guests = 0 }) => party + guests;
const keyOf = (name) => plain(name).toLowerCase();

/**
 * Who among `names` is of its team and who is a guest. The plan's briefing tells them apart, and its other bots are neither;
 * without one (a player who runs the script) anybody counts. `whole`: all of both are there. `wants(name)`: there is a place for them.
 */
function rosterOf({ party, guests = 0, briefing }, names, me) {
  const others = [...new Set(names.map(keyOf))].filter((name) => name !== keyOf(me));
  if (!Array.isArray(briefing?.team)) return { mates: others, guests: [], whole: others.length + 1 >= party + guests, wants: () => true };
  const team = new Set(briefing.team.map(keyOf));
  const bots = new Set((briefing.bots ?? []).map(keyOf));
  const mates = others.filter((name) => team.has(name));
  const strangers = others.filter((name) => !team.has(name) && !bots.has(name));
  return {
    mates, guests: strangers, whole: mates.length + 1 >= party && strangers.length >= guests,
    wants: (name) => (team.has(keyOf(name)) ? mates.length + 1 < party : !bots.has(keyOf(name)) && strangers.length < guests),
  };
}
/** Whether its plan would have this one along at all, a place left or not. */
const isOurs = ({ guests = 0, briefing }, name) => !Array.isArray(briefing?.team) || briefing.team.some((mate) => keyOf(mate) === keyOf(name))
  || (guests > 0 && !(briefing.bots ?? []).some((bot) => keyOf(bot) === keyOf(name)));
/** Whether it is a guest at most: with guests to come, anybody its plan does not name. */
const isGuest = ({ guests = 0, briefing }, name) => guests > 0 && !(briefing?.team ?? []).some((mate) => keyOf(mate) === keyOf(name));
const isMate = ({ briefing }, name) => !Array.isArray(briefing?.team) || briefing.team.some((mate) => keyOf(mate) === keyOf(name));

/** How long those in a room wait there for the last of the party (`ticks` among themselves): people take longer. */
const waitOf = ({ guests = 0 }, ticks) => (guests > 0 ? STRAGGLER_TICKS : ticks);
const patienceOf = ({ guests = 0 }) => (guests > 0 ? GUEST_TICKS : PARTY_TICKS);

/** Answers what is asked on the way: the first of these it can say, and reads on past the rest. True when something was asked. */
function answer({ read, write }, says) {
  const dialog = read.getDialog();
  if (!dialog) return false;
  const options = (dialog.options ?? []).map(plain);
  if (!options.length) write.continueDialog();
  else {
    const said = says.find((text) => options.includes(text));
    if (said) write.clickDialog(options.indexOf(said));
  }
  return true;
}

/** A click on one of the board's lists: they are buttons that resume what the server waits for. */
const press = ({ write }, widgetId, slot) => write.send({ type: "dialogue_continue", widgetId, childIndex: slot });

const namesOf = ({ read }, party) => plain(String(read.getWidgetText(party.names) ?? "").replaceAll(/<br>/g, "|")).split("|").map((name) => name.trim()).filter((name) => name && name !== "-");

/** The parties on the open list, by its scripts: `{ row, leader, size, mode }`. */
function listed({ read }, { list, mode }, since) {
  const rows = new Map();
  for (const { scriptId, args, tick } of read.getWidgetScripts()) if (scriptId === list.script && tick >= since) rows.set(args[0], String(args[1]).split("|"));
  return [...rows].filter(([, texts]) => plain(texts[0])).map(([row, texts]) => ({ row, leader: plain(texts[0]), size: Number(texts[list.size]), mode: mode && texts[mode.column] }));
}

/** Whether the party on the open screen is of the mode it plays; where there is only one it is. */
function rightMode({ read }, { mode }) {
  const shown = mode && read.getWidgetScripts().findLast(({ scriptId }) => scriptId === mode.script);
  return !shown || shown.args[mode.argument] === mode.index;
}

function openBoard({ read, write }, { board, option }) {
  const loc = read.getNearbyLocs({ radius: SIGHT }).find(({ id }) => id === board);
  if (loc) write.interactLoc(loc.x, loc.y, loc.id, option);
}

/** The party it is in: `whole` as the roster says, and whether its guests are in sight (`here`): they stay in it after a raid, wherever they are. */
function gathered({ sdk, params }, party) {
  const { read } = sdk.client;
  const near = new Set(read.getNearbyPlayers({ radius: SIGHT }).map(({ name }) => keyOf(name)));
  const roster = rosterOf(params, namesOf(sdk.client, party), read.getPlayer().name);
  const guests = roster.guests.length || !params.guests ? roster.guests : roster.mates;
  return { ...roster, here: guests.every((name) => near.has(name)) };
}

/** At the board: makes a party, or joins the one of whoever of its team has. True once it is whole. */
function make({ sdk, params }, party, memory) {
  const { read, write } = sdk.client;
  const tick = read.tick();
  const me = read.getPlayer();
  const due = (every = LIST_TICKS) => {
    if (tick - (memory.clicked ?? -Infinity) < every) return false;
    memory.clicked = tick;
    return true;
  };
  for (const { name } of read.getNearbyPlayers({ radius: SIGHT })) if (isOurs(params, name)) memory.team.add(plain(name));
  if (read.getVarbit(party.state) > 0) {
    const names = namesOf(sdk.client, party);
    const roster = gathered({ sdk, params }, party);
    const whole = roster.whole && (roster.here || read.getVarbit(party.state) === party.inside);
    // Whoever leads is named first: also in a party that was there before.
    if (names[0] === plain(me.name)) memory.leads = true;
    if (!memory.leads && party.mode?.tag) return whole && rightMode(sdk.client, party);
    if (!memory.leads && !party.mode) return whole;
    const asked = party.mode && read.getDialog()?.options?.map(plain).indexOf(party.mode.says);
    if (asked >= 0) {
      write.clickDialog(asked);
      return false;
    }
    if (!read.isInterfaceOpen(party.details.interface)) {
      if (due()) openBoard(sdk.client, party);
      if (read.isInterfaceOpen(party.list.interface)) press(sdk.client, party.list.buttons, party.list.make);
      return false;
    }
    // Whoever leads can still change it, and where only this screen tells the others, they keep it open.
    if (!memory.leads) return whole && rightMode(sdk.client, party);
    if (!due()) return false;
    if (!rightMode(sdk.client, party)) {
      press(sdk.client, party.details.buttons, party.mode.choose);
      return false;
    }
    if (whole) return true;
    const applied = read.getWidgetScripts().filter(({ scriptId, tick: at }) => scriptId === party.details.applicant && at >= (memory.refreshed ?? 0)).map(({ args }) => plain(String(args[0]).split("|")[0]));
    const wanted = applied.findIndex((name) => memory.team.has(name) && roster.wants(name));
    memory.refreshed = tick + 1;
    press(sdk.client, party.details.buttons, wanted >= 0 ? party.details.accept + wanted : party.details.refresh);
    return false;
  }
  if (memory.appliedAt !== undefined) {
    if (tick - memory.appliedAt < APPLIED_TICKS) return false;
    // Somebody who does not let it in is there with a party of their own: no guest of this one.
    if (isGuest(params, memory.asked)) memory.strangers.add(memory.asked);
    memory.appliedAt = undefined;
  }
  if (read.getDialog()) {
    write.continueDialog();
    return false;
  }
  if (memory.asks && read.isInterfaceOpen(party.details.interface)) {
    memory.asks = false;
    // Its leader may have chosen another mode since the list was drawn.
    if (!rightMode(sdk.client, party)) return false;
    press(sdk.client, party.details.buttons, party.details.apply);
    memory.appliedAt = tick;
    return false;
  }
  if (!read.isInterfaceOpen(party.list.interface)) {
    if (due()) openBoard(sdk.client, party);
    return false;
  }
  if (!due()) return false;
  const theirs = listed(sdk.client, party, memory.refreshed ?? 0).find((row) => memory.team.has(row.leader) && !memory.strangers.has(row.leader) && row.size < party.most && row.mode === party.mode?.name);
  memory.refreshed = tick + 1;
  if (theirs) {
    memory.asks = true;
    memory.asked = theirs.leader;
    press(sdk.client, party.list.rows, theirs.row);
    return false;
  }
  const first = [...memory.team].filter((name) => isMate(params, name) && !memory.passed.has(name)).sort()[0];
  if (!first || plain(me.name) < first) {
    memory.leads = true;
    press(sdk.client, party.list.buttons, party.list.make);
    return false;
  }
  memory.waitsSince ??= tick;
  if (tick - memory.waitsSince >= PATIENCE_TICKS) {
    memory.passed.add(first);
    memory.waitsSince = tick;
  }
  press(sdk.client, party.list.buttons, party.list.refresh);
  return false;
}

/** Whether the others may follow whoever leads in: null until their own party's raid has begun, false when what the game said of that is another mode. Of raids of other parties, or before this one, the chat may still tell. Where the game does not say which mode, their party's own screen does. */
function mayFollow(sdk, party, since) {
  const { mode } = party;
  if (sdk.client.read.getVarbit(party.state) !== party.inside) return null;
  const begins = `${namesOf(sdk.client, party)[0]} ${mode.begins}`;
  const begun = Cues.told(sdk, CHAT_LINES).findLast(({ text, tick }) => tick >= since && plain(text).startsWith(begins));
  if (!begun) return null;
  return mode.tag ? plain(begun.text).includes(mode.tag) : rightMode(sdk.client, party);
}

/** From the board into the raid with the whole party; `says`: what it answers at the door. "stop" when it did not come to that. */
async function goIn(ctx, boss, { party, says }, fight, lookAfter) {
  const { sdk, state, params, log } = ctx;
  const { read, write, actions } = sdk.client;
  const memory = { team: new Set(), passed: new Set(), strangers: new Set() };
  let whole = null;
  for (let tick = 0; tick < patienceOf(params) + ENTER_TICKS; tick++) {
    lookAfter(ctx);
    if (state.diedAt !== null) return undefined;
    if (fight.inLair(sdk, boss)) {
      state.visit = { ...fight.newVisit(), cameIn: true };
      state.wentIn = read.tick();
      return undefined;
    }
    if (whole === null && make(ctx, party, memory)) {
      whole = tick;
      if (memory.leads || !party.mode || party.mode.tag) await actions.closeInterface();
    }
    // Until its raid has begun anyone can still leave, or log out: then it is back to the board.
    const now = whole === null || read.getVarbit(party.state) === party.inside ? null : gathered(ctx, party);
    if (now && !now.whole) {
      whole = null;
      // What the door asks is not for the board to answer: a yes there would begin the raid without them.
      await actions.closeInterface();
    }
    // The raid before this one was begun before it went in there.
    const follows = whole === null || memory.leads || !party.mode || mayFollow(sdk, party, (state.wentIn ?? -Infinity) + 1);
    if (follows === false) {
      log(`The party has gone into ${boss.name} in another mode than the one it plays`);
      return "stop";
    }
    if (whole !== null && follows && read.isInterfaceOpen(party.details.interface)) await actions.closeInterface();
    // A guest out of sight is waited for at the way in, not left behind.
    const ready = whole !== null && follows && (!now || now.here || !params.guests);
    if (ready && !answer(sdk.client, says) && (tick - whole) % PASS_TICKS === 0) {
      const door = read.getNearbyLocs({ radius: SIGHT }).find(({ id }) => id === party.door.id);
      // Clicked from afar the door would open however many had left on the way.
      const far = params.guests > 0 && gap({ x: party.door.tile[0], y: party.door.tile[1] }, read.getPlayer()) > DOOR_TILES;
      if (door && !far) write.interactLoc(door.x, door.y, door.id, "Enter");
      else write.walk(party.door.tile[0], party.door.tile[1], true);
    }
    await actions.waitForTicks(1);
  }
  log(`Could not get a party into ${boss.name}`);
  return "stop";
}

/** Clicks what leads on: the nearest thing or person of these, wherever it shows, or the thing on the tile `at`. */
function follow({ read, write }, visit, fight, { npc, locs, loc, at = null, option, options = [option] }, tick) {
  const me = read.getPlayer();
  if (npc) {
    const who = read.getNearbyNpcs({ radius: SIGHT }).filter(({ id }) => [npc].flat().includes(id)).sort((a, b) => gap(a, me) - gap(b, me))[0];
    const says = who && options.find((name) => who.options.includes(name));
    if (says && fight.clickDue(visit, "pass", tick, PASS_TICKS)) write.interactNpc(who.index, says);
    return !!who;
  }
  const way = read.getNearbyLocs({ radius: SIGHT }).filter(({ id, name, x, y }) => (locs ? locs.includes(id) : name === loc) && (!at || (x === at.x && y === at.y))).sort((a, b) => gap(a, me) - gap(b, me))[0];
  // One the raid put there itself shows no options before it is clicked.
  const says = way && (way.options?.length ? options.find((name) => way.options.includes(name)) : options[0]);
  if (says && fight.clickDue(visit, "pass", tick, PASS_TICKS)) write.interactLoc(way.x, way.y, way.id, says);
  return !!way;
}

/** In the last room: what the player won (`chest()`: the way into it, null once it holds nothing), all of it to the bank, then the way out, once nothing `waits`. The raid counts once nothing is left; `whose` names it. */
function collect({ sdk, state, params, log }, boss, fight, { landing, loot, on }, tick, chest, says, whose, waits = null) {
  const { read, write } = sdk.client;
  const { visit } = state;
  if (visit.killedAt === -Infinity) visit.killedAt = tick;
  // One that was emptied before the script was started again says so instead of opening.
  visit.emptied ||= !!loot.empty && plain(read.getDialog()?.text ?? "") === loot.empty;
  if (answer(sdk.client, says)) return;
  // The chests are out of sight from where a party arrives.
  visit.within ||= gap(read.getPlayer(), landing) <= GATHER_TILES;
  if (!visit.within) {
    write.walk(landing.x, landing.y);
    return;
  }
  if (read.isInterfaceOpen(loot.interface)) {
    Chest.empty(sdk, loot, visit, tick, fight, whose);
    return;
  }
  visit.emptied ||= Chest.saysEmpty(sdk, loot, visit.killedAt);
  const way = visit.emptied ? null : chest();
  if (way) {
    follow(sdk.client, visit, fight, way, tick);
    return;
  }
  if (!visit.won) {
    state.kills += 1;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  // It has won, but only leaves once it is out: the way there may be a walk.
  visit.won ??= params.kills > 0 && state.kills >= params.kills ? fight.DONE : fight.KILLED;
  if (!waits?.()) follow(sdk.client, visit, fight, on, tick);
}

module.exports = { PASS_TICKS, SIGHT, answer, collect, follow, goIn, isMate, isOurs, namesOf, patienceOf, plain, rosterOf, sizeOf, waitOf };
