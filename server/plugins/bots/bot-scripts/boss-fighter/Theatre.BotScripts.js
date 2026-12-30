"use strict";

// The Theatre of Blood (`boss.theatre`): a party made at the notice board, then six rooms one after the other (theatre/), each entered
// through its barrier and left by its passage, the chest of the vault and the crystal out. Whoever dies waits in the room's cells until
// the others have won it.

const Chest = require("./raid/Chest.BotScripts");
const Cues = require("./Cues.BotScripts");
const Party = require("./raid/Party.BotScripts");
const Stage = require("./raid/Stage.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const ROOMS = Object.freeze({
  maiden: require("./theatre/Maiden.BotScripts"), bloat: require("./theatre/Bloat.BotScripts"), nylocas: require("./theatre/Nylocas.BotScripts"),
  sotetseg: require("./theatre/Sotetseg.BotScripts"), xarpus: require("./theatre/Xarpus.BotScripts"), verzik: require("./theatre/Verzik.BotScripts"),
});
/** How long the one that goes first waits for the last of the party at a barrier. */
const LAST_TICKS = 100;
const TALK_TICKS = 6;
const CHAT_LINES = 60;
const GATHER_TILES = 3;
const BAG_SLOTS = 28;
const SHOP_TICKS = 60;
const LEAST_RESTORES = 9;

const { PASS_TICKS, SIGHT, plain } = Party;
const rowsOf = ({ box }, at) => at.z === box.z && Stage.inside(box, at);

/** What it says yes to on the way: being ready, going on and leaving. */
const saysOf = ({ party, yes, rooms }) => [party.ready, ...yes, rooms.rewards.leave];
const partyNames = (client, { party }) => Party.namesOf(client, party);

/** From the notice board into the theatre with the whole party. */
const goIn = (ctx, boss, fight, lookAfter) => Party.goIn(ctx, boss, { party: boss.theatre.party, says: saysOf(boss.theatre) }, fight, lookAfter);

/** The room has been won, by the line the game writes for it since the player came in. */
const winsTold = (sdk, { won }) => Cues.told(sdk, CHAT_LINES).filter(({ text }) => plain(text).startsWith(won.starts) && text.includes(won.says));
const isWon = (sdk, theatre, since) => winsTold(sdk, theatre).some(({ tick }) => tick >= since);

/** Whether a room the script was started in had been won before that: the last win told of is this one's, and nothing is left in it. */
const wasWon = (sdk, theatre, room) => !!winsTold(sdk, theatre).at(-1)?.text.includes(`'${room.wave}'`)
  && !sdk.client.read.getNearbyNpcs({ radius: SIGHT }).some((npc) => Stage.inside(room.box, npc));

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

/** In the vault: the player's own chest, all of it to the bank, then the crystal out. The raid counts once nothing is left in the chest. */
function collect(ctx, boss, fight, room, tick) {
  const { sdk, state, log } = ctx;
  const { read, write } = sdk.client;
  const { visit } = state;
  if (visit.killedAt === -Infinity) visit.killedAt = tick;
  if (Party.answer(sdk.client, saysOf(boss.theatre))) return;
  if (read.isInterfaceOpen(room.loot.interface)) {
    Chest.empty(sdk, room.loot, visit, tick, fight, "the Theatre's");
    return;
  }
  visit.emptied ||= Chest.saysEmpty(sdk, room.loot, visit.killedAt);
  if (!visit.emptied) {
    const chest = room.chests.find(({ varbit }) => room.mine.includes(read.getVarbit(varbit)));
    if (chest) go(sdk.client, visit, fight, [chest.id, ...room.opened], chest, ["Open", "Search"], tick);
    return;
  }
  if (!visit.leaving) {
    state.kills += 1;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  visit.leaving ??= ctx.params.kills > 0 && state.kills >= ctx.params.kills ? fight.DONE : fight.KILLED;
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
  const name = Object.keys(theatre.rooms).find((id) => rowsOf(theatre.rooms[id], me) || (theatre.rooms[id].realm && me.z === theatre.rooms[id].realm.z));
  if (!name) return;
  const room = theatre.rooms[name];
  if (name === "rewards") {
    collect(ctx, boss, fight, room, tick);
    return;
  }
  const startedHere = !visit.cameIn && !visit.rooms;
  visit.rooms ??= {};
  const known = visit.rooms[name] ??= { since: tick, startedHere };
  known.won ||= isWon(sdk, theatre, known.since) || (known.startedHere && !known.fought && wasWon(sdk, theatre, room));
  // In a cell there is nothing to do, and no bag to reach into.
  if (!known.won && room.cells.some((cell) => cell.x === me.x && cell.y === me.y)) return;
  const within = Stage.inside(room.floor, me) || (room.realm && me.z === room.realm.z);
  if (known.won) {
    if (!known.told) log(`Cleared: ${name}`);
    known.told = true;
    fight.pray(sdk, state, { style: null, fighting: false }, "melee", skill);
    if (Party.answer(sdk.client, saysOf(theatre))) return;
    if (room.chest && !within && !known.shopped && buys(ctx, fight, theatre.supplies, known, tick)) return;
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
  if (Party.answer(sdk.client, saysOf(theatre))) return;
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

module.exports = { goIn, turn };
