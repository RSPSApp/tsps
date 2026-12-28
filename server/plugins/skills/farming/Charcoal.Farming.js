/**
 * The two charcoal furnaces on Hosidius' beach (Wiki: Charcoal furnace 15201190, Juniper charcoal, Smoggy; docs/farming.md).
 *
 * - Up to 60 juniper logs go in, a tinderbox and Smoggy's 600 coins light them, and each log comes out as 50 charcoal.
 * - The burn starts at 1% and gains 1% on each of the player's 10-minute farming ticks ("farming:growth-clock", the
 *   allotments' own clock and speed), so 99 ticks, logged in or not.
 * - The furnaces are multilocs on farming_transmit_a and _b, which farming patches use too: Patches.Farming shows the
 *   nearest user of each. 0 is the empty furnace, 1 the filled one, 2-101 the burning one and 102-127 the finished one,
 *   so a burn's value is taken to be its percentage plus 2.
 *
 * No recording shows a furnace. Its lines are the Wiki's examines of each state; Smoggy's are his transcript's and
 * recording 1698's. Ours: the counts and percentages after them, a use putting in every log that fits, the fee taken
 * when the furnace is lit, and no animation, sound or XP.
 */
const core = require("./Core.Farming");

const STATE_ATTRIBUTE = "charcoal-furnaces";
const MOST_LOGS = 60;
const CHARCOAL_PER_LOG = 50;
const FEE = 600;
const CYCLE_MINUTES = 10;
const START_PERCENT = 1;
const DONE_PERCENT = 100;
const VALUE = Object.freeze({ EMPTY: 0, FILLED: 1, BURNING: 2 });
const MOST_STACKED = 2 ** 31 - 1;
const SMOGGY = 7069; // lovakengj_charcoal_keeper
const SMOGGY_CONTACT = 14; // his contact_id in the cache's npc_contact table
const TEXT = Object.freeze({
    empty: "For making juniper charcoal.",
    filled: "Some juniper logs have been placed in here.",
    burning: "Logs are being reduced to juniper charcoal.",
    done: "Your juniper charcoal is ready.",
    noTinderbox: "You need a tinderbox to light fires.",
    noSpace: "You don't have enough inventory space.",
    // Transcript:Smoggy, "Tell me about juniper charcoal."
    fee: "To make juniper charcoal, put some juniper logs in my furnaces, then set them alight. I'll keep an eye on it for a fee of 600 coins.",
    // RSProx 1698, his Astral Contact answer.
    contactNothing: "No, I've got nothing for you in either of my burners.",
});
/** charcoal_maker_1 and _2 as the farming patches' own entries: loc, varbit and the 3x3 tiles it covers. */
const FURNACES = Object.freeze([
    { furnace: "west", id: 14837, varbit: 4771, x: 1714, y: 3470, z: 0, maxX: 1716, maxY: 3472 },
    { furnace: "east", id: 14838, varbit: 4772, x: 1718, y: 3470, z: 0, maxX: 1720, maxY: 3472 },
]);
const online = new Set();
/** Online player -> when their next furnace gains a percent. */
const due = new Map();
/** Player -> the value each furnace was last drawn with. */
const drawn = new WeakMap();

function stateOf(player) {
    const state = player.getAttribute(STATE_ATTRIBUTE);
    return state && typeof state === "object" && !Array.isArray(state) ? state : {};
}
/** `{ logs }` filled, plus `percent`, `nextAt` and `period` burning, plus `percent` 100 alone when done; null when empty. */
const entryOf = (player, furnace) => stateOf(player)[furnace.furnace] ?? null;
const isDone = (entry) => entry?.percent >= DONE_PERCENT;
const isBurning = (entry) => entry?.percent !== undefined && !isDone(entry);

function save(player, furnace, entry) {
    const state = { ...stateOf(player) };
    if (entry) state[furnace.furnace] = entry;
    else delete state[furnace.furnace];
    player.setAttribute(STATE_ATTRIBUTE, Object.keys(state).length ? state : null);
}

/** The first of the player's 10-minute farming ticks after `at`, and the time between them. */
function growthClock(player, at) {
    const request = { player, at, minutes: CYCLE_MINUTES, nextAt: null, period: null };
    core.PluginManager.emitCustomEvent("farming:growth-clock", request);
    return request;
}

/** Brings both furnaces up to `now`. A burn lit at another growth speed takes this one, overdue time included, as brews do. */
function settle(player, now = Date.now()) {
    let next = Infinity;
    for (const furnace of FURNACES) {
        const entry = entryOf(player, furnace);
        if (!isBurning(entry)) continue;
        const { period } = growthClock(player, now);
        let { nextAt, percent } = entry;
        if (entry.period !== period) nextAt = now + (nextAt - now) * period / entry.period;
        const ticks = nextAt <= now ? Math.min(DONE_PERCENT - percent, Math.floor((now - nextAt) / period) + 1) : 0;
        percent += ticks;
        nextAt += ticks * period;
        if (percent >= DONE_PERCENT) {
            save(player, furnace, { logs: entry.logs, percent: DONE_PERCENT });
            continue;
        }
        if (ticks || entry.period !== period) save(player, furnace, { logs: entry.logs, percent, nextAt, period });
        next = Math.min(next, nextAt);
    }
    if (!online.has(player) || next === Infinity) due.delete(player);
    else due.set(player, next);
}

function valueOf(entry) {
    if (!entry) return VALUE.EMPTY;
    return entry.percent === undefined ? VALUE.FILLED : VALUE.BURNING + entry.percent;
}

/** Sends the furnace's varbit and redraws it. Patches.Farming calls this while it is the nearest user of the varbit. */
function show(player, furnace) {
    const value = valueOf(entryOf(player, furnace));
    const sender = player.getPacketSender();
    let values = drawn.get(player);
    if (!values) drawn.set(player, values = new Map());
    if (values.get(furnace) === value && sender.getVarbit(furnace.varbit) === value) return;
    values.set(furnace, value);
    sender.sendVarbit(furnace.varbit, value);
    const object = core.MapObjects.get(furnace.id, new core.Location(furnace.x, furnace.y, furnace.z), player.getPrivateArea());
    if (!object) return;
    sender.sendObjectRemoval(object);
    sender.sendObject(object);
}

const start = (player, dialogue) => player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(dialogue));
const box = (player, text) => start(player, new core.StatementDialogue(0, text));
const smoggy = (player, text) => start(player, new core.NpcDialogue(0, SMOGGY, text));

function describe(entry) {
    if (!entry) return TEXT.empty;
    if (entry.percent === undefined) return `${TEXT.filled} (${entry.logs}/${MOST_LOGS})`;
    return isDone(entry) ? TEXT.done : `${TEXT.burning} (${entry.percent}%)`;
}

function addLogs(player, furnace, entry) {
    const { JUNIPER_LOGS } = core.ItemIdentifiers;
    const logs = entry?.logs ?? 0;
    const added = Math.min(MOST_LOGS - logs, player.getInventory().getAmount(JUNIPER_LOGS));
    if (entry?.percent !== undefined || added <= 0) return box(player, describe(entry));
    player.getInventory().deleteNumber(JUNIPER_LOGS, added);
    save(player, furnace, { logs: logs + added });
    show(player, furnace);
}

function light(player, furnace, entry) {
    const { COINS, TINDERBOX } = core.ItemIdentifiers;
    if (!entry || entry.percent !== undefined) return box(player, describe(entry));
    const inventory = player.getInventory();
    if (!inventory.contains(TINDERBOX)) return player.sendMessage(TEXT.noTinderbox);
    if (inventory.getAmount(COINS) < FEE) return smoggy(player, TEXT.fee);
    const { nextAt, period } = growthClock(player, Date.now());
    inventory.deleteNumber(COINS, FEE);
    save(player, furnace, { logs: entry.logs, percent: START_PERCENT, nextAt, period });
    settle(player);
    show(player, furnace);
}

function empty(player, furnace, entry) {
    if (!isDone(entry)) return box(player, describe(entry));
    const { JUNIPER_CHARCOAL } = core.ItemIdentifiers;
    const inventory = player.getInventory();
    const amount = entry.logs * CHARCOAL_PER_LOG;
    const held = inventory.getAmount(JUNIPER_CHARCOAL);
    if ((held === 0 && inventory.getFreeSlots() <= 0) || held + amount > MOST_STACKED) return player.sendMessage(TEXT.noSpace);
    save(player, furnace, null);
    inventory.adds(JUNIPER_CHARCOAL, amount);
    show(player, furnace);
    core.PluginManager.emitCustomEvent("items:made", { player, itemId: JUNIPER_CHARCOAL, amount });
}

const OPTIONS = { Check: (player, _furnace, entry) => box(player, describe(entry)), Light: light, Empty: empty };

function use(event, act) {
    const furnace = FURNACES.find(({ id }) => id === event.objectId);
    if (!furnace || !act) return;
    event.handled = true;
    settle(event.player);
    act(event.player, furnace, entryOf(event.player, furnace));
}

function objectInteraction(event) {
    use(event, OPTIONS[event.definition?.getActions?.()?.[(event.clickType ?? 1) - 1]]);
}

function itemOnObject(event) {
    const { JUNIPER_LOGS, TINDERBOX } = core.ItemIdentifiers;
    use(event, { [JUNIPER_LOGS]: addLogs, [TINDERBOX]: light }[event.itemId]);
}

/**
 * Astral Contact: "to see the percentage of progress" (Wiki, Smoggy). Only his line for nothing in the burners is recorded.
 * Ours: he says it of logs nobody has lit too, and shows the Check text of what burns or is done.
 */
function contacted(event) {
    if (event.contactId !== SMOGGY_CONTACT || event.handled) return;
    event.handled = true;
    settle(event.player);
    const lit = FURNACES.map((furnace) => entryOf(event.player, furnace)).filter((entry) => entry?.percent !== undefined);
    if (lit.length) box(event.player, lit.map(describe).join("<br>"));
    else smoggy(event.player, TEXT.contactNothing);
}

/** Every farming tick: burns whose percent is due. Returns the players to redraw. */
function tick(now = Date.now()) {
    const changed = [];
    for (const [player, at] of due) {
        if (at > now) continue;
        settle(player, now);
        changed.push(player);
    }
    return changed;
}

function login({ player }) {
    online.add(player);
    drawn.delete(player);
    settle(player);
}

function logout({ player }) {
    online.delete(player);
    due.delete(player);
}

/** agent:advance-time, passed on by Patches.Farming. */
function advanceTime(player, ms) {
    for (const furnace of FURNACES) {
        const entry = entryOf(player, furnace);
        if (isBurning(entry)) save(player, furnace, { ...entry, nextAt: entry.nextAt - ms });
    }
    settle(player);
}

/** Goes before Patches.Farming's, whose login draws what is near. */
function attach(api) {
    api.persistAttribute(STATE_ATTRIBUTE, null);
    api.onPlayerLogin(login);
    api.onPlayerLogout(logout);
    api.onObjectInteraction(objectInteraction);
    api.onItemOnObject(itemOnObject, { noted: false });
    api.onCustomEvent("magic:npc-contact-selected", contacted);
}

module.exports = { FURNACES, STATE_ATTRIBUTE, TEXT, attach, advanceTime, settle, show, tick };
