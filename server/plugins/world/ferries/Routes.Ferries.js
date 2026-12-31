/**
 * What starts a ferry (plugins/world/data/ferries.json): a ferryman's right-click option, a loc's
 * option (the Fremennik boat to Ungael, rsprox 229/2334, once Dragon Slayer II shows its Travel), a
 * transcript's travel step (or its boarding message, for Jardric's rowboat), a line a ferryman ends on (Veos's and Captain Bentley's talk has no
 * travel step), and `ferries:travel` { player, route, npc | from } from quest plugins that own a crossing.
 *
 * The Monks of Entrana search the player first. Live (rsprox 224/1441, 230/312): Take-boat with a
 * forbidden item plays the transcript's "NO WEAPONS OR ARMOUR are permitted on holy Entrana..."
 * lines; without one, "After a quick search, the monk smiles at you and allows you to board."
 * The transcript's conditions are answered the same way, plus its impling jar and supply crate.
 */
const Common = require("./Common.Ferries");
const { maySetOff, stillThere } = require("../LastClick");
const Voyages = require("./Voyages.Ferries");

const ENTRANA_ROUTE = "entrana";

/** Players who sailed to Entrana this login (the transcript searches only the first time). */
const sailedToEntrana = new WeakSet();
/** The destination each conversation last picked from Veos's menu, for his closing line. */
const picked = new WeakMap();
/** Antonia offers a free crossing at either dock. Keep the choice through the final walk to her. */
const charmed = new WeakSet();
const CHAROS_CONDITION = "If the Ring of Charos(a) is equipped:";

function definitionName(event) {
  return event.definition?.getName?.() ?? "";
}

/**
 * What the monks object to, by the transcript's conditions: the Entrana plugin's item rule
 * ("entrana:check-items"), which the balloon and the monks' dialogue use too, with the Wiki's exceptions such as
 * ice gloves. Nobody answering refuses, as the balloon does.
 */
function contraband(player) {
  const request = { player, allowed: false, reason: null, handled: false };
  Common.api.emitCustomEvent("entrana:check-items", request);
  const reason = request.handled && request.allowed ? null : (request.reason ?? "gear");
  return {
    forbidden: reason === "gear" || reason === "saradomin",
    saradomin: reason === "saradomin",
    implingJar: reason === "jar",
    supplyCrate: reason === "supply",
  };
}

function refused(found) {
  return found.forbidden || found.implingJar || found.supplyCrate;
}

/** The Monk of Entrana's transcript conditions. */
function answerEntrana({ player, definition, text }) {
  if (definition?.getName?.() !== "Monk of Entrana") return null;
  const key = Common.data.entrana.conditions[text];
  if (!key) return null;
  if (key === "firstTrip") return !sailedToEntrana.has(player);
  const found = contraband(player);
  if (key === "allowed") return !refused(found);
  if (key === "forbidden") return found.forbidden && !found.saradomin;
  return found[key];
}

const quickTravelAttribute = (varbit) => `ferries:quick-travel:${varbit}`;

/**
 * A first crossing asked for in the talk puts the route on the ferryman's own menu from then on (a step's `unlocks`, the
 * varbit his multi-NPC shows by): Jarvald's "Waterbirth Island", on the tick the player says yes (docs/fremennik-trials.md).
 */
function unlockQuickTravel(player, varbit) {
  player.setAttribute(quickTravelAttribute(varbit), true);
  syncQuickTravel(player, varbit);
}

function syncQuickTravel(player, varbit) {
  if (!player.getAttribute(quickTravelAttribute(varbit))) return;
  const id = Common.core.CacheDefinitions.getVarbitId(varbit);
  if (id != null) player.getPacketSender().sendVarbit(id, 1);
}

const quickTravelVarbits = () => Object.values(Common.data.steps).map(({ unlocks }) => unlocks).filter(Boolean);
const syncAllQuickTravel = ({ player }) => {
  for (const varbit of quickTravelVarbits()) syncQuickTravel(player, varbit);
};

function sail(player, routeName) {
  if (routeName === ENTRANA_ROUTE) sailedToEntrana.add(player);
  const started = Voyages.travel(player, routeName);
  if (started && routeName === ENTRANA_ROUTE) {
    Common.api.emitCustomEvent("entrana:boarded", { player, route: routeName });
    // The search has passed: the sail counts as Entrana until it lands (or a logout lands it).
    const trip = Common.trips.get(player);
    Common.api.emitCustomEvent("entrana:bound", { player, stillGoing: () => trip !== undefined && Common.trips.get(player) === trip });
  }
  return started;
}

/** Take-boat at Port Sarim: the monk's search, then the boat or his refusal. */
function takeEntranaBoat(player, event) {
  if (!refused(contraband(player))) return sail(player, ENTRANA_ROUTE);
  const steps = (all) => Common.conditionSteps(all, Common.data.entrana.refusalCondition) ?? [];
  Common.playTranscript(player, Common.speaker(event), { variant: "standard-dialogue-port-sarim", exact: true, select: steps });
  return true;
}

/** The ops entry a click matches: the NPC's name and label, then its dock (base gameval or nearest tile). */
function opRoute(event) {
  const label = event.definition?.getActions?.()?.[event.clickType - 1];
  const name = definitionName(event);
  const candidates = Common.data.ops.filter((entry) => entry.npc === name && entry.option === label);
  if (!candidates.length) return null;
  const gameval = Common.npcGameval(event.npc, event.npcId);
  const here = event.npc?.getLocation?.() ?? event.player.getLocation();
  const distance = (entry) => (entry.near ? Math.hypot(here.getX() - entry.near[0], here.getY() - entry.near[1]) : 0);
  return candidates
    .filter((entry) => !entry.from || entry.from.includes(gameval))
    .sort((a, b) => distance(a) - distance(b))[0] ?? null;
}

/** A ferryman's travel option. */
function npcOption(event) {
  const entry = opRoute(event);
  if (!entry) return;
  const { player } = event;
  // A gate without a refusal leaves the click to its quest (Dragon Slayer II owns Jardric's
  // rowboat until it lands the player on Lithkren).
  if (!Common.passes(player, entry.gate) && !Common.data.gates[entry.gate]?.refusal) return;
  event.handled = true;
  if (Common.travelling(player)) return;
  if (!Common.passes(player, entry.gate)) {
    Common.playTranscript(player, Common.speaker(event), { variant: Common.refusal(player, entry.gate, entry.npc), exact: true });
    return;
  }
  if (entry.check === "entrana") {
    takeEntranaBoat(player, event);
    return;
  }
  if (entry.fare) {
    payAndSail(player, event, entry);
    return;
  }
  sail(player, entry.route);
}

/**
 * Takes a ferryman's fare from the inventory; false (nothing taken) when the player carries less. A destination the
 * passenger may not go to refuses before the fare is taken.
 */
function payFare(player, route, fare) {
  if (!Voyages.canGo(player, route)) return false;
  const inventory = player.getInventory();
  const coins = Common.core.ItemIdentifiers.COINS;
  if (inventory.getAmount(coins) < fare) return false;
  inventory.deleteNumber(coins, fare);
  inventory.refreshItems?.();
  return true;
}

/**
 * A paid travel option (ops entry `fare`; Antonia's Travel, 20 coins, Wiki: Antonia): the fare, then the trip. Short
 * of it, the ferryman says the transcript's own line for that (`short`, the condition it sits under, in the variant
 * her dock plays).
 */
function payAndSail(player, event, entry) {
  if (!Voyages.canGo(player, entry.route)) return;
  if (!payFare(player, entry.route, entry.fare)) {
    if (!entry.short) return;
    Common.playTranscript(player, Common.speaker(event), {
      variant: talkVariant({ player, npc: event.npc, npcId: event.npcId, definition: event.definition }),
      exact: true,
      select: (all) => Common.conditionSteps(all, entry.short) ?? [],
    });
    return;
  }
  sail(player, entry.route);
}

/** The locs entry a click matches: the visible loc's name and label, and its base gameval. */
function locRoute(event) {
  const label = event.definition?.getInteractions?.()?.[event.clickType - 1];
  const name = event.definition?.getName?.() ?? "";
  const gameval = Common.locGameval(event.objectId);
  return (Common.data.locs ?? []).find((entry) => entry.loc === name && entry.option === label
    && (!entry.from || entry.from.includes(gameval))) ?? null;
}

/**
 * A loc's travel option. The multiloc shows it only when the player's varbit says so (the
 * Ungael boat's Travel needs ds2_frem 20 or more), and the click carries the variant they see.
 * An entry's gate refuses with the gate's `message` (Ynysdail's rowboat needs Song of the Elves).
 * An entry with a `menu` ([label, route] pairs) asks where to go first (the Great Conch's rowboats).
 */
function locOption(event) {
  const entry = locRoute(event);
  if (!entry) return;
  event.handled = true;
  const { player } = event;
  if (Common.travelling(player)) return;
  if (!Common.passes(player, entry.gate)) {
    player.sendMessage(Common.data.gates[entry.gate].message);
    return;
  }
  if (!entry.menu) {
    sail(player, entry.route);
    return;
  }
  const pairs = entry.menu.flatMap(([label, route]) => [label, () => Common.travelling(player) || sail(player, route)]);
  Common.api.sendMultiChatboxPrompt(player, "Select an option", ...pairs);
}

function stepRoute(step, event) {
  if (typeof step === "string") return { route: step };
  if (step.byNpc) return { route: step.byNpc[Common.npcGameval(event.npc, event.npcId)] };
  return step;
}

/**
 * The last click of a ferryman's talk is one on his travel option: it walks up to him if he has stepped aside, and what
 * stops the option stops it, also if he has wandered further off while the player stayed where the talk began
 * (`startedOn`, as on a dialogue event). Ours: a player further away than that isn't walked back, as the option would do.
 * `stay`: a scene timed from that click starts where the player stands, without the walk. `from`: the tile the player
 * has to be on, where nobody stands by: a boat, or a talk a quest starts itself (its `startedOn` does then too). False
 * when nothing comes of it, as without an NPC or a tile.
 */
function besideFerryman({ player, npc = null, from = null, startedOn = null, stay = !!from || !npc }, action) {
  const place = { npc, from: from ?? startedOn };
  if (stay) {
    if (!maySetOff(player, place)) return false;
    action();
    return true;
  }
  if (player.busy() || !stillThere(player, place)) return false;
  const queue = player.getMovementQueue();
  let there = false;
  queue.walkToEntity(npc, () => {
    there = true;
    if (!player.busy()) action();
  });
  return there || queue.getMobility().canMove();
}

/** A transcript's travel step (or the message that starts the Sailor's and the Gunnars' trips). */
function transcriptStep(event) {
  if (event.handled || !Object.hasOwn(Common.data.steps, event.stepId ?? "")) return;
  const { route, fare, unlocks } = stepRoute(Common.data.steps[event.stepId], event);
  if (!route) return;
  const { player } = event;
  event.handled = true;
  event.end = true;
  besideFerryman(event, () => {
    if (charmed.has(event.startedOn) && !answerCondition({ ...event, text: CHAROS_CONDITION })) return;
    if (sailAsAsked(event, route, fare) && unlocks) unlockQuickTravel(player, unlocks);
  });
}

/** Sails where the talk ended; whether it set off. */
function sailAsAsked(event, route, fare) {
  const { player } = event;
  if (Common.travelling(player)) return false;
  // A ferryman who doesn't take them yet says so in the option's words.
  const option = Common.data.ops.find((entry) => entry.route === route && entry.npc === definitionName(event));
  if (Common.data.gates[option?.gate]?.refusal && !Common.passes(player, option.gate)) {
    Common.playTranscript(player, Common.speaker(event), { variant: Common.refusal(player, option.gate, option.npc), exact: true });
    return false;
  }
  if (fare ? !payFare(player, route, fare) : !Voyages.canGo(player, route)) return false;
  if (option?.check === "entrana") {
    takeEntranaBoat(player, event);
    return false;
  }
  return sail(player, route);
}

/**
 * A transcript's "If not already at X:" (ferries.json `here`, by NPC name): hidden where the
 * ferryman standing at X is the one being talked to.
 */
function answerHere(event) {
  const conditions = Common.data.here?.[definitionName(event)];
  if (!conditions || !Object.hasOwn(conditions, event.text ?? "")) return undefined;
  const gameval = Common.npcGameval(event.npc, event.npcId);
  return gameval ? gameval !== conditions[event.text] : undefined;
}

/**
 * A ferryman's prose conditions (ferries.json `conditions`, by NPC name): `coins` / `coinsBelow` the carried coins
 * against a fare, `wearing` an equipped item by gameval (Antonia's 20 coins and her [Charm] option's ring of charos(a)).
 */
function answerCondition(event) {
  const condition = Common.data.conditions?.[definitionName(event)]?.[event.text ?? ""];
  if (!condition) return undefined;
  const { player } = event;
  const { CacheDefinitions, ItemIdentifiers } = Common.core;
  if (condition.wearing) {
    const id = CacheDefinitions.getObjId(condition.wearing);
    return player.getEquipment().getItems().some((item) => item?.getId?.() === id);
  }
  const carried = player.getInventory().getAmount(ItemIdentifiers.COINS);
  if (condition.coins != null) return carried >= condition.coins;
  if (condition.coinsBelow != null) return carried < condition.coinsBelow;
  return undefined;
}

/** Veos's ordinary Sarim menu remains usable when quest plugins are disabled. */
function answerVeosMembership({ definition, text }) {
  if (definition?.getName?.() !== "Veos") return null;
  if (text === "If the player is on a free-to-play world:") return !Common.core.WorldDefinition.isMembersWorld();
  return null;
}

function lineEntries(event) {
  return Common.data.lines.filter((entry) => entry.npc === definitionName(event));
}

/** Veos's menu picks the port his closing line sails to. */
function rememberChoice(event) {
  if (definitionName(event) === "Antonia" && event.startedOn && event.option.startsWith("[Charm]")) {
    charmed.add(event.startedOn);
  }
  for (const entry of lineEntries(event)) {
    const route = entry.choices?.[event.option];
    if (route && event.startedOn) picked.set(event.startedOn, route);
  }
}

/** Lines a ferryman sails after: Veos's "As you wish...", Captain Bentley's "Sure matey!". */
function sailAfterLine(event) {
  for (const entry of lineEntries(event)) {
    // A quest that sails after this line (Dragon Slayer II's Veos) has already said where.
    if (entry.after !== event.text || event.after) continue;
    const route = entry.route ?? picked.get(event.startedOn);
    if (!route) continue;
    picked.delete(event.startedOn);
    const previous = event.after;
    event.after = () => {
      previous?.();
      besideFerryman(event, () => sail(event.player, route));
    };
  }
}

/**
 * Talk-to at a ferryman whose transcript picks its words by dock (ferries.json `talk`):
 * Jardric's rowboat offers the crossing once Dragon Slayer II is done (231/711), where the
 * transcript's default is his pre-quest introduction.
 */
function talkVariant(event) {
  const entries = Common.data.talk?.[definitionName(event)];
  if (!entries) return undefined;
  const gameval = Common.npcGameval(event.npc, event.npcId);
  // A dock may have several, the first whose gate is open (the Sangvesti scout's first and later talks).
  return entries.find((candidate) => candidate.from === gameval && Common.passes(event.player, candidate.gate))?.variant;
}

/**
 * `ferries:beside` { player, npc | from, startedOn?, stay?, action }: a quest's own trip, asked for with the last click of
 * `npc`'s talk, under the rules of a ferryman's ({@link besideFerryman}). `handled`: false when it doesn't go; `walking`: true while the
 * player is still on the way to the NPC.
 */
function besideEvent(request) {
  if (!request?.player) return;
  let started = false;
  request.handled = besideFerryman(request, () => {
    started = true;
    request.action();
  });
  request.walking = request.handled && !started;
}

/**
 * `ferries:travel` { player, route, npc | from, startedOn? }: a quest plugin hands its crossing over. `handled`: true when it goes, false
 * when it doesn't. The crossing is the last click of a talk, as `ferries:beside`; a boat clicked directly or a quest's scene
 * gives the player's own tile as `from` (tileOf in LastClick.js). Without either it doesn't go.
 */
function travelEvent(request) {
  if (!request?.player) return;
  const { player, npc, from, startedOn, route } = request;
  let sailed = null;
  const trip = { player, npc, from, startedOn, action: () => { sailed = sail(player, route); } };
  besideEvent(trip);
  request.handled = sailed ?? trip.handled;
  request.walking = trip.walking;
}

/** Stop the generic boarding transcript when The Graveyard ferry is locked. */
function lockedGraveyardTalk(event) {
  const gameval = Common.npcGameval(event.npc, event.npcId);
  const dock = Common.data.talk[definitionName(event)]?.find((entry) => entry.from === gameval);
  if (!dock || Common.passes(event.player, dock.gate)) return false;
  event.player.sendMessage("You need to complete The Graveyard to use this ferry.");
  return true;
}

function attach(api) {
  for (const varbit of quickTravelVarbits()) api.persistAttribute(quickTravelAttribute(varbit), false);
  api.onPlayerLogin(syncAllQuickTravel);
  api.onNpcInteraction("Fremennik warrior", { "Talk-to": lockedGraveyardTalk });
  api.onNpcInteraction(npcOption);
  api.onObjectInteraction(locOption);
  api.onNpcDialogueCondition(answerEntrana);
  api.onNpcDialogueCondition(answerHere);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcDialogueCondition(answerVeosMembership);
  api.onNpcDialogueVariant(talkVariant);
  api.onCustomEvent("npc-dialogue:action", transcriptStep);
  api.onCustomEvent("npc-dialogue:choice", rememberChoice);
  api.onCustomEvent("npc-dialogue:line", sailAfterLine);
  api.onCustomEvent("ferries:travel", travelEvent);
  api.onCustomEvent("ferries:beside", besideEvent);
}

module.exports = { attach, besideFerryman, npcOption, talkVariant, locOption, transcriptStep, answerEntrana, answerHere, answerCondition, contraband, sailAfterLine, rememberChoice, travelEvent };
