"use strict";

// The Theatre of Blood (`boss.theatre`): a party made at the notice board, then six rooms one after the other (theatre/), each entered
// through its barrier and left by its passage, the chest of the vault and the crystal out. Whoever dies waits in the room's cells until
// the others have won it.

const Stage = require("./theatre/Stage.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const ROOMS = Object.freeze({
  maiden: require("./theatre/Maiden.BotScripts"), bloat: require("./theatre/Bloat.BotScripts"), nylocas: require("./theatre/Nylocas.BotScripts"),
  sotetseg: require("./theatre/Sotetseg.BotScripts"), xarpus: require("./theatre/Xarpus.BotScripts"), verzik: require("./theatre/Verzik.BotScripts"),
});
const SIGHT = 32;
/** How long making a party may take, and how long the way in after that. */
const PARTY_TICKS = 600;
const ENTER_TICKS = 100;
/** Between two clicks on the board's lists, and how long an application is given. */
const LIST_TICKS = 4;
const APPLIED_TICKS = 40;
/** Whoever should make the party and has not done so for this long is passed over. */
const PATIENCE_TICKS = 60;
/** How long the one that goes first waits for the last of the party at a barrier. */
const LAST_TICKS = 100;
const PASS_TICKS = 5;
const TALK_TICKS = 6;
const CHAT_LINES = 60;
const GATHER_TILES = 3;
const BAG_SLOTS = 28;
const SHOP_TICKS = 60;
const LEAST_RESTORES = 4;

const plain = (text) => String(text).replace(/<[^>]*>/g, "").replaceAll("\u00a0", " ").trim();
const rowsOf = ({ box }, at) => at.z === box.z && Stage.inside(box, at);

/** Answers what is asked on the way: yes to going on, and reads on past the rest. True when it did. */
function answer({ read, write }, theatre) {
  const dialog = read.getDialog();
  if (!dialog) return false;
  const options = dialog.options ?? [];
  if (!options.length) write.continueDialog();
  else {
    const yes = options.findIndex((option) => [theatre.party.ready, ...theatre.yes, theatre.rooms.rewards.leave].includes(plain(option)));
    if (yes >= 0) write.clickDialog(yes);
  }
  return true;
}

/** A click on one of the board's lists: they are buttons that resume what the server waits for. */
const press = ({ write }, widgetId, slot) => write.send({ type: "dialogue_continue", widgetId, childIndex: slot });

const partyNames = ({ read }, { party }) => plain(String(read.getWidgetText(party.names) ?? "").replaceAll(/<br>/g, "|")).split("|").map((name) => name.trim()).filter((name) => name && name !== "-");

/** The parties on the open list, by its scripts: `{ row, leader, size }`. */
function listed({ read }, { list }, since) {
  const rows = new Map();
  for (const { scriptId, args, tick } of read.getWidgetScripts()) if (scriptId === list.script && tick >= since) rows.set(args[0], String(args[1]).split("|"));
  return [...rows].filter(([, texts]) => plain(texts[0])).map(([row, texts]) => ({ row, leader: plain(texts[0]), size: Number(texts[5]) }));
}

/** At the notice board: makes a party, or joins the one of whoever of its team has. True once it is whole. */
function makeParty(ctx, { theatre }, memory) {
  const { sdk, params } = ctx;
  const { read, write, actions } = sdk.client;
  const { party } = theatre;
  const tick = read.tick();
  const me = read.getPlayer();
  const size = Math.min(party.most, params.party);
  const due = (every = LIST_TICKS) => {
    if (tick - (memory.clicked ?? -Infinity) < every) return false;
    memory.clicked = tick;
    return true;
  };
  for (const { name } of read.getNearbyPlayers({ radius: SIGHT })) memory.team.add(plain(name));
  if (read.getVarbit(party.state) > 0) {
    if (partyNames(sdk.client, theatre).length >= size) return true;
    if (!memory.leads) return false;
    if (!read.isInterfaceOpen(party.details.interface)) {
      if (due()) openBoard(sdk.client, party);
      if (read.isInterfaceOpen(party.list.interface)) press(sdk.client, party.list.buttons, party.list.make);
      return false;
    }
    if (!due()) return false;
    const applied = read.getWidgetScripts().filter(({ scriptId, tick: at }) => scriptId === party.details.applicant && at >= (memory.refreshed ?? 0)).map(({ args }) => plain(String(args[0]).split("|")[0]));
    const wanted = applied.findIndex((name) => memory.team.has(name));
    memory.refreshed = tick + 1;
    press(sdk.client, party.details.buttons, wanted >= 0 ? party.details.accept + wanted : party.details.refresh);
    return false;
  }
  if (memory.appliedAt !== undefined && tick - memory.appliedAt < APPLIED_TICKS) return false;
  if (read.getDialog()) {
    write.continueDialog();
    return false;
  }
  if (memory.asks && read.isInterfaceOpen(party.details.interface)) {
    press(sdk.client, party.details.buttons, party.details.apply);
    Object.assign(memory, { asks: false, appliedAt: tick });
    return false;
  }
  if (!read.isInterfaceOpen(party.list.interface)) {
    if (due()) openBoard(sdk.client, party);
    return false;
  }
  if (!due()) return false;
  const theirs = listed(sdk.client, party, memory.refreshed ?? 0).find((row) => memory.team.has(row.leader) && row.size < party.most);
  memory.refreshed = tick + 1;
  if (theirs) {
    memory.asks = true;
    press(sdk.client, party.list.rows, theirs.row);
    return false;
  }
  const first = [...memory.team].filter((name) => !memory.passed.has(name)).sort()[0];
  if (!first || plain(me.name) < first) {
    memory.leads = true;
    press(sdk.client, party.list.buttons, party.list.make);
    return false;
  }
  memory.waitsSince ??= tick;
  if (tick - memory.waitsSince > PATIENCE_TICKS) {
    memory.passed.add(first);
    memory.waitsSince = tick;
  }
  press(sdk.client, party.list.buttons, party.list.refresh);
  void actions;
  return false;
}

function openBoard({ read, write }, { board }) {
  const loc = read.getNearbyLocs({ radius: SIGHT }).find(({ id }) => id === board);
  if (loc) write.interactLoc(loc.x, loc.y, loc.id, "Read");
}

/** From the notice board into the theatre with the whole party. "stop" when it did not come to that. */
async function goIn(ctx, boss, fight, lookAfter) {
  const { sdk, state, log } = ctx;
  const { read, write, actions } = sdk.client;
  const { theatre } = boss;
  const { party } = theatre;
  const memory = { team: new Set(), passed: new Set() };
  let whole = null;
  for (let tick = 0; tick < PARTY_TICKS + ENTER_TICKS; tick++) {
    lookAfter(ctx);
    if (state.diedAt !== null) return undefined;
    if (fight.inLair(sdk, boss)) {
      state.visit = fight.newVisit();
      return undefined;
    }
    if (whole === null && makeParty(ctx, boss, memory)) {
      whole = tick;
      await actions.closeInterface();
    }
    if (whole !== null && !answer(sdk.client, theatre) && (tick - whole) % PASS_TICKS === 0) {
      const door = read.getNearbyLocs({ radius: SIGHT }).find(({ id }) => id === party.door.id);
      if (door) write.interactLoc(door.x, door.y, door.id, "Enter");
      else write.walk(party.door.tile[0], party.door.tile[1], true);
    }
    await actions.waitForTicks(1);
  }
  log("Could not get a party into the Theatre of Blood");
  return "stop";
}

/** The room has been won, by the line the game writes for it since the player came in. */
const isWon = ({ read }, { won }, since) => read.getChat({ limit: CHAT_LINES }).some(({ text, tick }) => tick >= since && plain(text).startsWith(won.starts) && text.includes(won.says));

/** Clicks the nearest of these to a tile; true while it is there. */
function go({ read, write }, visit, fight, ids, at, options, tick) {
  const me = read.getPlayer();
  const locs = read.getNearbyLocs({ radius: SIGHT }).filter(({ id }) => ids.includes(id)).sort((a, b) => Stage.gap(a, at) - Stage.gap(b, at));
  const loc = locs[0];
  if (!loc || Stage.gap(me, at) > SIGHT / 2) {
    if (fight.clickDue(visit, "way", tick, 2)) write.walk(at.x, at.y, true);
    return;
  }
  // One the theatre put there itself shows no options before it is clicked.
  const option = loc.options?.length ? options.find((name) => loc.options.includes(name)) : options[0];
  if (option && fight.clickDue(visit, "pass", tick, PASS_TICKS)) write.interactLoc(loc.x, loc.y, loc.id, option);
}

/** In the vault: the player's own chest, all of it to the bank, then the crystal out. */
function collect(ctx, boss, fight, room, tick) {
  const { sdk, state, log } = ctx;
  const { read, write } = sdk.client;
  const { visit } = state;
  if (visit.killedAt === -Infinity) {
    visit.killedAt = tick;
    state.kills += 1;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  if (answer(sdk.client, boss.theatre)) return;
  if (read.isInterfaceOpen(room.interface)) {
    if (fight.clickDue(visit, "bank", tick)) write.clickComponent(room.bankAll);
    visit.opened = (visit.opened ?? 0) + 1;
    if (visit.opened > PASS_TICKS) write.closeModal();
    return;
  }
  const chest = room.chests.find(({ varbit }) => room.mine.includes(read.getVarbit(varbit)));
  if (chest && !visit.opened) {
    go(sdk.client, visit, fight, [chest.id, ...room.opened], chest, ["Open", "Search"], tick);
    return;
  }
  visit.leaving = ctx.params.kills > 0 && state.kills >= ctx.params.kills ? fight.DONE : fight.KILLED;
  go(sdk.client, visit, fight, [room.crystal], room.on, ["Use"], tick);
}

/** One tick inside the theatre. */
function turn(ctx, boss, skill, fight) {
  const { sdk, state, log } = ctx;
  const { read, write } = sdk.client;
  const { visit } = state;
  const { theatre } = boss;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  // Dead is only until the others have won the room.
  state.diedAt = null;
  if (read.getVarbit(theatre.slots + read.getVarbit(theatre.mySlot) - 1) === theatre.dead) return;
  const name = Object.keys(theatre.rooms).find((id) => rowsOf(theatre.rooms[id], me) || (theatre.rooms[id].realm && me.z === theatre.rooms[id].realm.z));
  if (!name) return;
  const room = theatre.rooms[name];
  if (name === "rewards") {
    collect(ctx, boss, fight, room, tick);
    return;
  }
  visit.rooms ??= {};
  const known = visit.rooms[name] ??= { since: tick };
  known.won ||= isWon(sdk.client, theatre, known.since);
  const within = Stage.inside(room.floor, me) || (room.realm && me.z === room.realm.z);
  if (known.won) {
    if (!known.told) log(`Cleared: ${name}`);
    known.told = true;
    fight.pray(sdk, state, { style: null, fighting: false }, "melee", skill);
    if (answer(sdk.client, theatre)) return;
    if (room.chest && !within && !known.shopped && buys(ctx, fight, theatre.supplies, known, tick)) return;
    if (room.skeleton && !within && takesStaff(ctx, fight, room.skeleton, tick)) return;
    if (within && room.gate) go(sdk.client, visit, fight, [theatre.barrier], room.out, ["Pass"], tick);
    else go(sdk.client, visit, fight, theatre.passages, room.on, ["Quick-Enter", "Quick-enter", "Enter"], tick);
    return;
  }
  const stage = Stage.stage(ctx, room, known, { skill, fight, safeHitpoints: boss.safeHitpoints });
  // She of the last room sits further off than can be seen from its door.
  const fights = room.forms && stage.npcs.some(({ id }) => id !== room.forms.waiting && Object.values(room.forms).includes(id));
  const started = room.gate ? within : known.fought || fights;
  if (started) {
    known.fought = true;
    ROOMS[name].turn(stage);
    return;
  }
  if (answer(sdk.client, theatre)) return;
  // Whoever leads goes first, once everyone is there; the others are told to wait and try again.
  // Without a barrier they gather before the host, where each of them sees the fight begin.
  const gathered = (at) => room.gate ? rowsOf(room, { ...at, z: me.z }) : Stage.gap(at, room.landing) <= GATHER_TILES;
  known.gathered ||= gathered(me);
  if (!known.gathered) {
    write.walk(room.landing.x, room.landing.y);
    return;
  }
  const here = stage.players.filter(gathered).length + 1;
  if (here < partyNames(sdk.client, theatre).length && tick - known.since < LAST_TICKS) return;
  if (me.hitpoints < me.maxHitpoints * 0.75) Supplies.eat(sdk);
  if (room.gate) go(sdk.client, visit, fight, [theatre.barrier], room.gate, ["Pass"], tick);
  else if (Stage.rank(stage) === 0 && fight.clickDue(visit, "talk", tick, TALK_TICKS)) {
    const host = stage.npcs.find(({ id }) => id === room.forms.waiting);
    if (host) write.interactNpc(host.index, "Talk-to");
  }
}

/** What to spend the points of the chest on: what is running out first, then what heals. */
function wish({ data: { server }, client: { read } }, stock, points) {
  const has = (kind) => read.getInventory().filter(({ id }) => server.potionName(id) === kind).length;
  const affordable = stock.filter(({ cost }) => cost <= points);
  const potion = (kind) => affordable.find(({ id }) => server.potionName(id) === kind);
  const wanted = has("Super restore") < LEAST_RESTORES ? ["Super restore", "Saradomin brew"] : ["Saradomin brew", "Super restore"];
  return potion(wanted[0]) ?? potion(wanted[1]) ?? affordable.filter(({ id }) => server.isFood(id)).sort((a, b) => b.cost - a.cost)[0] ?? null;
}

/** Spends the party's points at the open chest, as far as the bag has room; true while it is at that. */
function buys({ sdk, state: { visit } }, fight, supplies, known, tick) {
  const { read, write } = sdk.client;
  const points = read.getVarbit(supplies.points);
  const item = read.getInventory().length < BAG_SLOTS ? wish(sdk, supplies.stock, points) : null;
  known.shops ??= tick;
  if (!item || tick - known.shops > SHOP_TICKS) {
    known.shopped = true;
    if (read.isInterfaceOpen(supplies.interface)) write.closeModal();
    return false;
  }
  if (read.isInterfaceOpen(supplies.interface)) write.clickComponentWithOption(supplies.items, supplies.buy, item.slot, item.id);
  else {
    const chest = read.getNearbyLocs({ radius: SIGHT }).find(({ id }) => id === supplies.open || id === supplies.closed);
    if (!chest) return false;
    if (fight.clickDue(visit, "chest", tick, PASS_TICKS)) write.interactLoc(chest.x, chest.y, chest.id, chest.id === supplies.open ? "Search" : "Open");
  }
  return true;
}

/** The first of the party takes the staff the skeleton holds; true while it is at that. */
function takesStaff({ sdk: { client }, state: { visit } }, fight, { id, item }, tick) {
  const { read, write } = client;
  const has = read.getInventory().some((held) => held.id === item);
  const skeleton = read.getNearbyLocs({ radius: SIGHT }).find((loc) => loc.id === id);
  const first = read.getNearbyPlayers({ radius: SIGHT }).every(({ index }) => index > read.getPlayer().index);
  if (has || !first || !skeleton || (visit.searches ?? 0) >= 4) return false;
  if (fight.clickDue(visit, "skeleton", tick, PASS_TICKS)) {
    visit.searches = (visit.searches ?? 0) + 1;
    write.interactLoc(skeleton.x, skeleton.y, skeleton.id, "Search");
  }
  return true;
}

module.exports = { goIn, turn };
