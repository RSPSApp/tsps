/**
 * A cat follower's "Interact" menu: Stroke, Chase Vermin, Guess age (kittens) and Shoo away.
 *
 * rsprox captures: the user's revision 242 Gertrude's Cat run (GertrudesCat.bin, ticks 918-964:
 * a kitten's Stroke, Chase Vermin, Guess age and a refused Shoo away), rsprox.net 3219 (revision
 * 232: a kitten's accepted Shoo away, tick 23992-24012) and 3216 (an adult cat's menu and Stroke,
 * tick 5486). Words follow the Wiki's cat transcripts; a player who understands cats hears each kind's own
 * after a stroke and before "Shoo cat!" (CatTalk's STROKE and SHOO).
 *
 * - **Menu:** "Interact with kitten" (Stroke|Chase Vermin|Guess age|Shoo away); an adult cat's
 *   "Interact with cat" has no Guess age (3216).
 * - **Stroke:** "You softly stroke your cat.", the player's `human_pickupfloor` and the cat's
 *   `cat_rollingover` as it is chosen; 3 ticks later the cat's "Purr...purr..." overhead with the
 *   `purr` sound and the player's line (chathap1). BUSY until that is continued.
 * - **Guess age:** the player's "I wonder how old you are..." (chatneu1), then the age in a
 *   message box; BUSY until it is continued.
 * - **Shoo away:** "Are you sure you want to shoo away the cat?" (Yes I am.|No I'm not.). No:
 *   "You choose not to shoo away the cat." (spam). Yes: the player's "Shoo cat!" overhead, and a
 *   tick later "The cat has run away.", the cat's "Meeeooow!" with the `kittens_mew` sound, and
 *   the follower is gone.
 *
 * Ours: an adult cat stroked without catspeak gets the kitten's line, which names "that cat"; none is recorded.
 */
const CatTalk = require("./CatTalk.Pets");
let api, services;

const BUSY_VARBIT = 12393; // busy
const PICKUP_SEQ = "human_pickupfloor";
const ROLL_SEQ = "cat_rollingover";
const PURR_SOUND = 340; // purr
const MEW_SOUND = 339; // kittens_mew
const HAPPY_HEAD = 567; // chathap1
const NEUTRAL_HEAD = 588; // chatneu1
/** The purr and the player's line come 3 ticks after the stroke (capture ticks 920-923). */
const STROKE_LINE_TICKS = 3;
/** "The cat has run away." and its mew come a tick after "Shoo cat!" (3219 ticks 24007-24008). */
const SHOO_RUN_TICKS = 1;

const STROKED = "You softly stroke your cat.";
const PURR = "Purr...purr...";
const STROKE_LINE = "That cat sure loves to be stroked.";
const WONDER = "I wonder how old you are...";
const SHOO_PROMPT = "Are you sure you want to shoo away the cat?";
const SHOO_REFUSED = "You choose not to shoo away the cat.";
const SHOO = "Shoo cat!";
const RUN_MEW = "Meeeooow!";
const RAN_AWAY = "The cat has run away.";

const KITTEN_STAGES = new Set(["kitten", "hellkitten"]);
/** player -> the stroke or line that last set BUSY; only it clears BUSY, and only its line may open. */
const busyOwners = new WeakMap();
/** player -> the item use whose delayed reactions may still play; a newer use replaces it. */
const itemOwners = new WeakMap();
const isKitten = (info) => KITTEN_STAGES.has(info?.stage);

function attach(pluginApi, petServices) {
  api = pluginApi;
  services = petServices;
}

const seq = (name) => api.core.CacheDefinitions.getSeqId(name);
const later = (player, ticks, fn) => api.core.TaskManager.submit(new api.core.CountdownTask(player, ticks, () => {
  if (player.isRegistered?.() !== false) fn();
}));

function setBusy(player) {
  const token = {};
  busyOwners.set(player, token);
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  return token;
}

function clearBusy(player, token) {
  if (busyOwners.get(player) !== token) return;
  busyOwners.delete(player);
  if (player.isRegistered?.() !== false) player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
}

/** BUSY while the player watches a stroke or an age guess, cleared when it ends however it ends. */
function busyChain(player, entries, token = setBusy(player), after = null) {
  const { DialogueChainBuilder, ActionDialogue } = api.core;
  const packets = player.getPacketSender();
  const created = entries.map((make, index) => make(index));
  created.push(new ActionDialogue(created.length, { execute: () => {
    packets.sendInterfaceRemoval();
    clearBusy(player, token);
    after?.();
  } }));
  const chain = new DialogueChainBuilder();
  created.forEach((entry) => chain.add(entry));
  const manager = player.getDialogueManager();
  manager.startDialogues(chain);
  const mine = new Set(created);
  // Closed some other way (a walk, a teleport, another conversation): BUSY still clears.
  api.core.TaskManager.submit(new (class extends api.core.Task {
    constructor() { super(1, player, false); }
    execute() {
      if (player.isRegistered?.() === false) return this.stop();
      if (mine.has(manager.getCurrent?.())) return;
      this.stop();
      clearBusy(player, token);
    }
  })());
}

/** One dialogue entry maker per spoken [who, words, face]. */
const spoken = (npc, lines, face) => lines.map(([who, words, own = face]) => (index) => (who === "player"
  ? new api.core.PlayerDialogue(index, words, own)
  : new api.core.NpcDialogue(index, npc.getId(), words, undefined, own)));

function stroke(player, npc, entry) {
  const info = services.catInfoOf(entry);
  if (!services.strokeCat(player, npc)) return;
  player.sendMessage(STROKED);
  api.emitCustomEvent("cat:stroked", { player, npcId: npc.getId() });
  player.performAnimation(new api.core.Animation(seq(PICKUP_SEQ)));
  npc.performAnimation(new api.core.Animation(seq(ROLL_SEQ)));
  const token = setBusy(player);
  const from = player.getLocation().clone();
  later(player, STROKE_LINE_TICKS, () => {
    // Live's capture has no input in these ticks. Ours: anything the player did since (a walk, another
    // conversation or interface, a second stroke, the cat picked up or gone) keeps it and drops the line.
    if (busyOwners.get(player) !== token) return;
    const stillHere = player.getLocation().equals?.(from) ?? true;
    const stillOut = npc.isRegistered?.() !== false && player.getAttribute?.(services.currentAttribute) === npc;
    const chatOpen = player.getDialogueManager().getCurrent?.() || api.core.MultiChatboxPrompt?.getPending?.(player)
      || (player.getPacketSender().getChatboxGroupId?.() ?? -1) >= 0;
    if (!stillHere || !stillOut || chatOpen || player.busy?.()) {
      clearBusy(player, token);
      return;
    }
    npc.forceChat(PURR);
    player.getPacketSender().sendSoundEffect(PURR_SOUND, 1, 0);
    const lines = CatTalk.understands(player) ? CatTalk.STROKE[info.stage] : [["player", STROKE_LINE]];
    // A wily or lazy cat only purrs (Wiki).
    if (!lines.length) return clearBusy(player, token);
    busyChain(player, spoken(npc, lines, HAPPY_HEAD), token);
  });
}

/**
 * Plays an item-on-cat reaction the way the captures do: the player's reach down and facing the
 * cat at once, then each step on its tick. A walk, another conversation, a second use or losing
 * the cat inside the delays drops the rest, as the stroke's line does.
 */
function playItemResponse(player, npc, steps) {
  const token = {};
  itemOwners.set(player, token);
  const from = player.getLocation().clone();
  player.performAnimation(new api.core.Animation(seq(PICKUP_SEQ)));
  player.setPositionToFace(npc.getLocation());
  for (const { at, run } of steps) {
    later(player, at, () => {
      if (itemOwners.get(player) !== token) return;
      const stillHere = player.getLocation().equals?.(from) ?? true;
      const stillOut = npc.isRegistered?.() !== false && player.getAttribute?.(services.currentAttribute) === npc;
      const chatOpen = player.getDialogueManager().getCurrent?.() || api.core.MultiChatboxPrompt?.getPending?.(player)
        || (player.getPacketSender().getChatboxGroupId?.() ?? -1) >= 0;
      if (!stillHere || !stillOut || chatOpen || player.busy?.()) {
        itemOwners.delete(player);
        return;
      }
      run();
    });
  }
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * "2 hours 58 minutes", "1 hour 13 minutes", "28 minutes", "0 minutes" (captures); a whole number of
 * hours reads "3 hours  00 minutes" (GertrudesCat.bin tick 944, 3219 tick 22698).
 */
function duration(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return plural(minutes, "minute");
  return `${plural(hours, "hour")} ${minutes ? plural(minutes, "minute") : " 00 minutes"}`;
}

/** The kitten's age and time to adulthood, in minutes, from its growth count (one per 90 seconds; 120 to adult). */
function kittenAge(state) {
  const growth = Math.max(0, Number(state?.growth) || 0);
  return { age: Math.floor(growth * 1.5), left: Math.floor(Math.max(0, services.kittenGrowth - growth) * 1.5) };
}

function ageText(state) {
  const { age, left } = kittenAge(state);
  return `After taking a good look at your kitten you guess that its age is: ${duration(age)}. And approximate time until fully adult: ${duration(left)}, assuming you look after it.`;
}

function guessAge(player) {
  const state = services.getCatState(player);
  if (!state || !KITTEN_STAGES.has(state.stage)) return;
  const { PlayerDialogue, StatementDialogue } = api.core;
  busyChain(player, [
    (index) => new PlayerDialogue(index, WONDER, NEUTRAL_HEAD),
    (index) => new StatementDialogue(index, ageText(state)),
  ]);
}

function shooAway(player, withCurrentCat) {
  const shoo = withCurrentCat(() => {
    player.forceChat(SHOO);
    // The follower then (a recall or growth in between replaces the NPC), as the menu's own choices do.
    later(player, SHOO_RUN_TICKS, withCurrentCat((current) => {
      player.sendMessage(RAN_AWAY);
      current.forceChat(RUN_MEW);
      player.getPacketSender().sendSoundEffect(MEW_SOUND, 1, 0);
      services.shooCat(player, current);
    }));
  });
  api.sendMultiChatboxPrompt(
    player,
    SHOO_PROMPT,
    "Yes I am.", withCurrentCat((cat, entry) => {
      player.getPacketSender().sendInterfaceRemoval();
      if (!CatTalk.understands(player)) return shoo();
      // With catspeak they have words first (3219 ticks 23995-24007); breaking them off keeps the cat.
      busyChain(player, spoken(cat, CatTalk.SHOO[services.catInfoOf(entry).stage]), undefined, shoo);
    }),
    "No I'm not.", () => player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, SHOO_REFUSED),
  );
}

function open(player, npc, pet) {
  if (!services.catInfoOf(pet)) return false;
  if (typeof api?.sendMultiChatboxPrompt !== "function") return true;
  // Recall and growth replace the NPC while this non-interrupting prompt stays
  // open. Keep the logical cat session, then resolve its live follower per choice.
  const state = services.getCatState(player);
  const withCurrentCat = (action) => () => {
    const current = player.getAttribute?.(services.currentAttribute);
    const entry = services.getPetByNpcId(current?.getId?.());
    if (!current?.isRegistered?.() || !current.isPet?.() || current.getOwner?.() !== player
        || services.removing(current) || !services.catInfoOf(entry)
        || services.getCatState(player) !== state || (!state && current !== npc)) return;
    action(current, entry);
  };
  const kitten = isKitten(services.catInfoOf(pet));
  const options = [
    "Stroke", withCurrentCat((current, entry) => stroke(player, current, entry)),
    "Chase Vermin", withCurrentCat((current, entry) => services.chaseVermin(player, current, entry)),
    ...(kitten ? ["Guess age", withCurrentCat(() => guessAge(player))] : []),
    "Shoo away", withCurrentCat(() => shooAway(player, withCurrentCat)),
  ];
  const opened = api.sendMultiChatboxPrompt(player, `Interact with ${kitten ? "kitten" : "cat"}`, ...options);
  return opened !== false;
}

module.exports = {
  attach,
  open,
  playItemResponse,
  duration,
  kittenAge,
  _test: { ageText, duration, STROKED, PURR, STROKE_LINE, WONDER, SHOO_PROMPT, SHOO_REFUSED, SHOO, RAN_AWAY, RUN_MEW },
};
