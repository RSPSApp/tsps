"use strict";

// Plays the "2024 Halloween event" transcript with Marika. The words are the transcript's (Transcript.PumpkinByNumbers.js
// writes out its conversations); this module decides which one plays and what its lines and steps do.
const Progress = require("./Progress.PumpkinByNumbers");
const Scene = require("./Scene.PumpkinByNumbers");
const Actors = require("./Actors.PumpkinByNumbers");
const Cutscene = require("./Cutscene.PumpkinByNumbers");
const Rewards = require("./Rewards.PumpkinByNumbers");
const EventEnding = require("./EventEnding");
const Transcript = require("./Transcript.PumpkinByNumbers");
const { understands: understandsCats } = require("../../npcs/pets/CatTalk.Pets");
const { sounds, heads, plant: PLANT, rewards: EVENT } = require("./data/halloween-2024-scene.json");
const { STAGE, MAP, SEEDS } = Progress, { PAGE, VARIANTS } = Transcript;
const DOG_PAGE = "Stray dog (pumpkin costume)", MARIKA = "hw24_marika", NO_ROOM = "MFC_FA";
/** The two onions of the 2026 event, which had this dog again, and the ordinary one. */
const ONIONS = ["onion", "hw26_onion", "hw26_candy_onion"];
const MASTER_VOLUME = 3796, EFFECTS_VOLUME = 169;
const sessions = new WeakMap();

function clear({ player }) { sessions.get(player)?.cancel?.(); sessions.delete(player); }
function cancelAll(api) { for (const player of api.core.World.getPlayers()) if (player && sessions.has(player)) clear({ player }); }

/** Starts one variant; `select` picks or replaces its steps, `npc` is null for what Marika calls across the field. */
function start(api, { player, npc = null, variant, page = PAGE, select }) {
  if (!Scene.active() || !player.isRegistered()) return false;
  const previous = sessions.get(player), session = { npc, page, variant };
  sessions.set(player, session);
  const request = { player, npc, npcId: npc?.getCurrentDefinition(player)?.getId() ?? null, variant: { page, variant }, exact: true };
  if (select) request.select = select;
  api.emitCustomEvent("npc-dialogue:start", request);
  if (!request.handled) {
    if (previous) sessions.set(player, previous); else sessions.delete(player);
    return false;
  }
  previous?.cancel?.();
  session.cancel = request.cancel;
  return true;
}
/** The pumpkin Marika sees in the pack: "carved", "uncarved" or null. */
function carried(api, player) {
  const held = player.getInventory().getItems().map(item => item && Progress.pumpkin(api, item.getId())).filter(Boolean);
  return held.some(pumpkin => pumpkin.face) ? "carved" : held.length ? "uncarved" : null;
}
/** Marika's conversation for the player's progress. */
function talk(api, player) {
  const { stage } = Progress.read(player), { variant, steps } = Transcript.talk(stage, carried(api, player));
  // No line covers the late tradeables: they are handed over with the ordinary one, or the box for no room follows it.
  const late = stage === STAGE.COMPLETE, room = !late || !Rewards.shortage(api, player);
  if (late && room) Rewards.claimTradeables(api, player);
  return start(api, { player, npc: Actors.marika(), variant, select: () => room ? steps : [...steps, noRoomStep()] });
}
function noRoomStep() { return Transcript.conversation(VARIANTS.READY).find(step => step.type === "condition").steps[0]; }
/** A text box of the event's scenery, with an item beside it if `symbol` names one. */
function box({ core }, player, text, symbol) {
  const { DialogueChainBuilder, StatementDialogue, ItemStatementDialogue, CacheDefinitions } = core;
  const shown = symbol ? new ItemStatementDialogue(0, CacheDefinitions.getObjId(symbol), text) : new StatementDialogue(0, text);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(shown));
}

function free(player) { return player.isRegistered() && player.getHitpoints() > 0 && !player.busy(); }
/** onBeforeNpcInteraction: Talk-to on Marika and Pet on the dog. */
function interact(api, event) {
  const { player, npc } = event;
  if (!Scene.active()) return;
  if (Cutscene.active(player)) return void (event.handled = true);
  const part = Actors.part(npc), option = npc.getCurrentDefinition(player)?.getActions()?.[event.clickType - 1];
  if (!(part === "marika" && option === "Talk-to") && !(part === "dog" && option === "Pet")) return;
  event.handled = true;
  if (!free(player)) return;
  if (part === "marika") talk(api, player);
  else start(api, { player, npc, page: DOG_PAGE, variant: "petting-the-dog" });
}

/** onItemOnNpc: an onion on the dog. The Wiki gives no year for the line. */
function itemOnNpc(api, event) {
  const { player, target: npc, itemId } = event;
  if (!Scene.active() || Actors.part(npc) !== "dog" || !ONIONS.some(symbol => api.core.CacheDefinitions.getObjId(symbol) === itemId)) return;
  event.handled = true;
  if (free(player)) start(api, { player, npc, page: DOG_PAGE, variant: "using-an-onion-or-candy-onion-on-the-dog" });
}

function session(event) {
  const current = sessions.get(event.player), { playing } = event;
  return current && playing?.page === current.page && playing.variant === current.variant ? current : null;
}

function muted(player) { const audio = player.getAudioSettings(); return audio[MASTER_VOLUME] === 0 || audio[EFFECTS_VOLUME] === 0; }
/** A ghostspeak amulet or, as anywhere one is needed, Morytania legs 2 or better (Wiki, Ghostspeak amulet). */
function understandsGhosts({ core }, player) {
  const { Equipment, ItemIdentifiers: I } = core, worn = slot => player.getEquipment().get(slot)?.getId();
  return [I.GHOSTSPEAK_AMULET, I.GHOSTSPEAK_AMULET_2, I.GHOSTSPEAK_AMULET_3, I.GHOSTSPEAK_AMULET_4].includes(worn(Equipment.AMULET_SLOT)) ||
    [I.MORYTANIA_LEGS_2, I.MORYTANIA_LEGS_3, I.MORYTANIA_LEGS_4].includes(worn(Equipment.LEG_SLOT));
}
function understandsGhostCats(api, player) { return understandsGhosts(api, player) && understandsCats(player); }
/** Someone who has begun either gnome's training knows of the restaurant's deliveries. */
function knowsRestaurant(player) {
  return ["aluft", "blurberry"].some(gnome => player.getAttribute("gnome-restaurant:tutorial-" + gnome) > 0);
}
/** Which of the two the player still carries. */
function carries(api, player, map, seeds) { return Progress.holds(api, player, MAP) === map && Progress.holds(api, player, SEEDS) === seeds; }

function condition(api, event) {
  const current = session(event);
  if (!current) return undefined;
  const { player } = event, owns = symbol => Progress.owns(api, player, symbol), fits = symbol => Progress.fits(api, player, symbol);
  switch (event.stepId) {
    case "WfjfOg": case "KSdxA6": case "MliivK": return !fits(MAP);
    case "-bjIIS": return fits(MAP);
    case "CKWNpL": case "QaifDr": return owns(MAP);
    case "F4vwef": case "oev3wj": return !owns(MAP);
    case "9ICF_h": return !owns(MAP) && !fits(MAP);
    case "y9JBCa": return !owns(MAP);
    case "P1iP8k": case "cqH6If": return !fits(SEEDS);
    case "M868RF": return owns(MAP) && owns(SEEDS);
    case "4cIF7r": return !owns(SEEDS);
    case "mYSWd4": return current.gave === true;
    case "pWOYPM": case "9Jr5GD": return carries(api, player, false, false);
    case "1UJG1d": case "2sdqq6": return carries(api, player, true, true);
    case "hz288y": case "uSxMTR": return carries(api, player, true, false);
    case "cMs7Zb": case "ao5vqW": return carries(api, player, false, true);
    case "N7IM3a": case "Jh8mUK": return !muted(player);
    case "cLcPP-": case "4_0CaZ": return muted(player);
    case "4dA8Kj": case "ByT9CI": case "_23bA8": return !understandsGhostCats(api, player);
    case "wXJFq7": case "T0RjP3": case "PM-8YD": return understandsGhostCats(api, player);
    case "uvx8lt": return knowsRestaurant(player);
    case "ish87q": return !knowsRestaurant(player);
    case "YN3fUS": return Rewards.shortage(api, player) !== null;
    case "rxJWoS": return true; // The dog's page, "In 2024:".
    // Every other condition on these pages is another event's.
    default: return false;
  }
}

const to = (from, stage) => (api, player) => Progress.advance(api, player, from, stage);
const names = symbol => (_api, _player, current) => { current.offered = symbol; };
const takes = symbol => (api, player) => Progress.take(api, player, symbol);
/** Marika hands over what she last spoke of. */
function handOver(api, player, current) {
  if (!Progress.give(api, player, current.offered)) return;
  current.gave = true;
  if (current.offered === MAP) Progress.advance(api, player, STAGE.STARTED, STAGE.HARVESTING);
  else Progress.advance(api, player, STAGE.SEEDS, STAGE.PLANTING);
}
function begin(api, player) {
  if (Progress.advance(api, player, STAGE.NEW, STAGE.STARTED)) EventEnding.started(player, EVENT);
}
function decline(api, player) { Progress.advance(api, player, STAGE.NEW, STAGE.DECLINED); }
function grow(api, player) {
  if (Progress.advance(api, player, STAGE.PLANTED, STAGE.GROWN)) player.getPacketSender().sendSound(sounds.grow, 1, 0);
}
function mew(_api, player) { player.getPacketSender().sendSound(sounds.mew, 1, 0); }
/** What happens as a line shows, by how it starts; the first that matches. */
const SHOWS = Object.entries({
  "Count me in!": begin, "I'd love to help, but": decline,
  "I have a map here": names(MAP), "First, you'll need a map": names(MAP), "You'll need a map": names(MAP), "Now we have the seeds": names(MAP),
  "Second, you'll need the seeds": names(SEEDS), "You'll need the seed packets": names(SEEDS), "There you are!": handOver,
  "As long as it keeps": to(STAGE.HARVESTED, STAGE.CARVING), "It would appear so!": to(STAGE.HEAD, STAGE.SEEDLESS),
  "I would leave that up to him": to(STAGE.HEAD, STAGE.PETE),
  "Perfect! First, you won't": takes(SEEDS), "Nor that map.": takes(MAP), "Perfect! You won't": takes(MAP),
  "I'm ready. Does that count?": grow, "Oooh, rewards?": to(STAGE.PLANTED, STAGE.REWARDS), "Can you hear this?": mew, "Here it is again!": mew,
  "Maybe I should take the plunge": to(STAGE.REWARDS, STAGE.READY), "Time for your rewards!": to(STAGE.REWARDS, STAGE.READY),
});
/** What she would otherwise say twice, by what she said before it. */
const REPEATS = Object.entries({ "You'll need a map of the pumpkin field": "You'll need a map", "Now we just need the pumpkins": "Perfect! Now we just need" });
function starts(text) { return ([start]) => text.startsWith(start); }

/** Whether the player can still hear Marika: somebody moved away, dead, or without her there gets nothing more of a talk. */
function present(player) { return player.getHitpoints() > 0 && (Cutscene.active(player) || Actors.onField(player)); }

function line(api, event) {
  const current = session(event);
  if (!current || current.page !== PAGE) return;
  const { player, step } = event, text = String(event.text), said = current.said ??= [];
  const repeats = REPEATS.find(starts(text));
  if (repeats && said.some(earlier => earlier.startsWith(repeats[1]))) return void (event.skip = true);
  said.push(text);
  const scene = Cutscene.line(player, step?.speaker, text), shows = SHOWS.find(starts(text))?.[1];
  if (step?.speaker === "Marika") event.speakerId = scene?.speakerId ?? api.core.CacheDefinitions.getNpcId(MARIKA);
  else if (scene?.speakerId !== undefined) event.speakerId = scene.speakerId;
  if (scene?.side) event.side = scene.side;
  const head = Object.entries(heads).find(([, lines]) => lines.some(start => text.startsWith(start)));
  if (head) event.expression = api.core.CacheDefinitions.getSeqId(head[0]);
  event.before = () => {
    if (!present(player)) return drop(player, current);
    scene?.shows();
    shows?.(api, player, current);
  };
  if (text.startsWith("No, it's not silly")) event.after = () => { if (present(player)) to(STAGE.NEW, STAGE.MET)(api, player); };
}

function action(api, event) {
  const current = session(event);
  if (!current || current.page !== PAGE) return;
  const { player, stepId } = event, stop = () => clear({ player });
  if (!present(player)) return stop();
  const scene = (name, then) => { event.wait = resume => { if (!Cutscene.start(api, player, name, { resume: then ? () => then(resume) : resume, stop })) stop(); }; };
  const pause = (group, then) => { event.wait = resume => Cutscene.pause(player, group, then ? () => then(resume) : resume); };
  const leave = resume => Cutscene.leave(player, resume);
  switch (stepId) {
    case Transcript.TOPICS: event.steps = Transcript.topics(Progress.read(player).stage >= STAGE.STARTED); return;
    case "gulSdP": case "9hwOP9": event.handled = true; return; // Sent as the event starts and as the rewards are given.
    case "kzypSP": return scene("crows", leave);
    case "WpI033": return scene("pete");
    case "-2VN-J": return pause("packets");
    case "zS_Sx8": return pause("field");
    case "fKzseV": event.wait = leave; return;
    case "SQdpzb": case "XkNKcH": case "pdrS-D": case "CA6o0j": case "VED58i": case "_qMZ_m": case "lsKD61": event.steps = Transcript.reunion(); return;
    case "QzlzSS": return scene("cat");
    case "dkix95": return pause("hiss");
    case "dJ1V2d": return pause("gestures", leave);
    case "cOmSC9": event.wait = resume => Actors.lead(api, player, PLANT.walkTo, resume, () => drop(player, current)); return;
    case NO_ROOM: return noRoom(api, event);
    case "4BXdxF": event.wait = resume => finish(api, player, current, resume); return;
    default:
  }
}
/** Ends a conversation its player has left, unless another one took its place. */
function drop(player, current) { if (sessions.get(player) === current) clear({ player }); }
function noRoom(api, event) {
  const { slots, stacks } = Rewards.shortage(api, event.player), text = event.step.styled.replace("[number]", slots);
  event.text = stacks.length ? fullStacks(api, stacks) : slots === 1 ? text.replace("slots", "slot") : text;
  event.box = { statement: true };
}
/** Ours: the Wiki has only the line for too few slots, and free slots don't help a stack that is full. */
function fullStacks({ core }, stacks) {
  const names = stacks.map(id => `noted ${core.ItemDefinition.forId(id).getName().toLowerCase()}s`), last = names.pop();
  return `You can't carry any more ${names.length ? names.join(", ") + " or " : ""}${last}. Put some away to receive your Halloween event rewards.`;
}
/** Gives the rewards and shows the scroll; Marika goes on once it is closed. */
function finish(api, player, current, resume) {
  if (!Rewards.claim(api, player)) return clear({ player });
  Rewards.show(api, player);
  const { Task, TaskManager } = api.core, scroll = player.getInterfaceId(), at = player.getLocation().clone();
  TaskManager.submit(new (class AfterScroll extends Task {
    constructor() { super(1, player, false); }
    execute() {
      const here = player.isRegistered() && sessions.get(player) === current && player.getHitpoints() > 0;
      if (here && player.getInterfaceId() === scroll) return;
      this.stop();
      if (here && !player.busy() && player.getLocation().equals(at)) resume(); else drop(player, current);
    }
  })());
}
/** Whether the player has a window, a conversation, a menu or an input box open. */
function occupied(player) {
  const sender = player.getPacketSender();
  return player.busy() || sender.getChatboxGroupId() >= 0 || sender.hasInputPrompt();
}

module.exports = { clear, cancelAll, start, talk, box, occupied, interact, itemOnNpc, condition, line, action };
