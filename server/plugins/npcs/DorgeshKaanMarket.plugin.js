/**
 * Dorgesh-Kaan market trading (OSRS Wiki: Dorgesh-Kaan market trading).
 *
 * Gourmets (2304-2307) buy surface food, paying a price the player names; Lurgon (2314)
 * estimates food and runs the general store. A random Dorgesh-Kaan councillor grants the
 * world's selling permission (varbits 3455/3456 on varp 987).
 *
 * Captures: rsprox 1885 (rev 227, Leagues V) for the whole sale flow, rewards, repeated
 * gourmet refusal, every price band and the world-wide overselling discount; 3192 (rev 232)
 * for Lurgon naming Ur-vass. Words absent from the recordings come from the OSRS/RS3
 * Dorgesh-Kaan dialogue pages.
 */
const DATA = require("./data/dorgesh-market.json");

const GOURMETS = new Set([2304, 2305, 2306, 2307]);
const LURGON_ID = 2314;

const COUNCILLOR_BY_VALUE = Object.freeze({
  1: { id: 2315, name: "Ur-tag" },
  2: { id: 2289, name: "Ur-meg" },
  3: { id: 2287, name: "Ur-vass" },
  4: { id: 2290, name: "Ur-lun" },
  5: { id: 2291, name: "Ur-pel" },
  6: { id: 2288, name: "Ur-taal" },
  7: { id: 2286, name: "Ur-zek" },
});
const COUNCILLORS = Object.freeze(Object.fromEntries(
  Object.values(COUNCILLOR_BY_VALUE).map((councillor) => [councillor.name, councillor])
));

const WORLDS = 1; // this world, as players' permissions are already saved; no client script reads the varbit
const VARBIT_LAST_WORLD = 3455; // dorgesh_food_market_last_world, varp 987 bits 17-26
const VARBIT_COUNCILLOR = 3456; // dorgesh_food_market_councillor_to_ask, bits 27-29
const PERMISSION_ATTRIBUTE = "dorgesh-market:last-world";
const LAST_GOURMET_ATTRIBUTE = "dorgesh-market:last-gourmet";

const TICKS_PER_MINUTE = 100;
const CRAZE_TICKS = 2000; // 20 minutes
const CRAZE_CHANCE = 0.01;
const REWARD_CHANCE = 6 / 20;

const PERMISSION_OPTION_ID = "dorgesh-market-permission";
const PERMISSION_OPTION_TEXT = "May I have permission to sell food in the market?";
const PERMISSION_LINE = "Of course you can.";
const PERMISSION_LINES = Object.freeze({
  player: PERMISSION_OPTION_TEXT,
  npc: PERMISSION_LINE,
});

const SHOW_FOOD_LINE = "You show the food to the gourmet.";
const ASK_PRICE_LINE = "How much do want for each one?";
const REPEAT_GOURMET_LINE = "Didn't I just buy some food from you? I need to shop for something else!";
const ONLY_HAVE_LINE = (held) => `I only have ${held}.`;
const TAKE_WHAT_YOU_HAVE_LINE = "Well, I'll take what you have then.";
const PERMISSION_REQUIRED_LINE = (name) =>
  `You'll need to get permission from the council before you can sell food in the market. ` +
  `The councillor in charge of giving permission at the moment is ${name}.`;

const ITEM_VARIANT_SUFFIX = Object.freeze({
  nonFood: "non-food",
  disgusting: "disgusting-food",
  dorgeshuun: "dorgeshuun-food",
});

/** Gourmet reactions, least to most positive; multiplierX2 keeps the 0.5 steps integral. */
const REACTIONS = Object.freeze([
  { multiplierX2: 2, line: "Yuck, that looks horrid. What is it?" },
  { multiplierX2: 3, line: "Eww, what's that?" },
  { multiplierX2: 4, line: "So what's that then?" },
  { multiplierX2: 5, line: "That smells nice; what is it?" },
  { multiplierX2: 6, line: "Mmm, that smells good... What is it?" },
]);

const NOVELTY_LINES = Object.freeze([
  [0, 0, "Ooh, I've never had that before. How exciting!"],
  [1, 10, "Oh, I think I've heard people talking about that."],
  [11, 20, "Oh, of course. I've had that occasionally."],
  [21, 40, "Oh, we have that all the time."],
  [41, Infinity, "That again?"],
]);

const CRAZE_START_LINE = "Mmm, this is good stuff! I'm going to tell all my friends about this!";
const CRAZE_REACTION_LINE = "Oooh! Is that what I think it is?";
const CRAZE_NOVELTY_LINE = "This is what everyone has been talking about!";

const PRICE_LINES = Object.freeze({
  pass: "Hmm...if you're selling them that cheaply there must be something wrong with them. I think I'll pass.",
  five: "That sounds like a great deal to me. I'll take five!",
  four: "That sounds like a great deal to me. I'll take four!",
  three: "That sounds like a good deal to me. I'll take three!",
  two: "That sounds like a good deal to me. I'll take two!",
  fair: "That's fair. I'll take one.",
  okay: "Hmm, okay. I'll buy one.",
  tooMuch: "That's a bit much for me.",
  absurd: "Don't be absurd - it's clearly not worth that!",
  goodness: "Goodness! We don't deal in sums of money that big in the marketplace.",
});
const SELL_PROMPT_TITLE = "Sell food to the gourmet?";
const MAX_OFFER = 2147483647;

const PRICES = new Map(Object.entries(DATA.prices).map(([id, price]) => [Number(id), price]));
const FISH_IDS = new Set(DATA.fishIds);
const DISGUSTING = new Set(DATA.disgusting.map((name) => name.toLowerCase()));
const DORGESHUUN = new Set(DATA.dorgeshuun.map((name) => name.toLowerCase()));
const NON_FOOD = new Set(DATA.nonFood.map((name) => name.toLowerCase()));

let api = null;
let core = null;
let councillorValue = 1;
/** Race-proof session data, plus attribute fallback for test doubles without attributes. */
const states = new WeakMap();
const attributeFallback = new WeakMap();
/** World-wide overselling counts: canonical item id -> { count, lastTick }. */
const sold = new Map();
/** World-wide current crazes: canonical item id -> expiry tick. */
const crazes = new Map();

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  resetWorld();
}

function resetWorld() {
  councillorValue = randomCouncillor();
  sold.clear();
  crazes.clear();
  // Player attributes are per player; a test's existing players keep their own permission.
}

function randomCouncillor() {
  return 1 + Math.floor(Math.random() * 7);
}

function nowTicks() {
  const cycle = core?.World?.getProcessCycle?.();
  if (Number.isFinite(cycle)) return cycle;
  return Math.floor(Date.now() / 600);
}

function getAttribute(player, key, fallback) {
  try {
    const value = player?.getAttribute?.(key);
    if (value !== undefined && value !== null) return value;
  } catch {}
  const values = attributeFallback.get(player);
  return values?.has(key) ? values.get(key) : fallback;
}

function setAttribute(player, key, value) {
  try { player?.setAttribute?.(key, value); } catch {}
  let values = attributeFallback.get(player);
  if (!values) {
    values = new Map();
    attributeFallback.set(player, values);
  }
  values.set(key, value);
}

function stateOf(player) {
  let state = states.get(player);
  if (!state) {
    state = { pending: null };
    states.set(player, state);
  }
  return state;
}

function savedPermissionWorld(player) {
  const value = Number(getAttribute(player, PERMISSION_ATTRIBUTE, 0));
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function hasPermission(player) {
  return savedPermissionWorld(player) === WORLDS;
}

function worldCouncillor() {
  return COUNCILLOR_BY_VALUE[councillorValue] ?? COUNCILLOR_BY_VALUE[1];
}

function askingCouncillor(player) {
  return hasPermission(player) ? null : worldCouncillor();
}

function syncVarbits(player) {
  const sender = player?.getPacketSender?.();
  if (!sender?.sendVarbit) return;
  if (hasPermission(player)) {
    sender.sendVarbit(VARBIT_COUNCILLOR, 0);
    sender.sendVarbit(VARBIT_LAST_WORLD, WORLDS);
  } else {
    sender.sendVarbit(VARBIT_LAST_WORLD, 0);
    sender.sendVarbit(VARBIT_COUNCILLOR, councillorValue);
  }
}

function grantPermission(player) {
  setAttribute(player, PERMISSION_ATTRIBUTE, WORLDS);
  syncVarbits(player);
}

function questComplete(player) {
  const stage = Number(player?.getAttribute?.("quest.death_to_the_dorgeshuun.stage"));
  if (Number.isFinite(stage) && stage >= 14) return true;
  const request = { player, key: "death_to_the_dorgeshuun", complete: false };
  api?.emitCustomEvent?.("quest:is-complete", request);
  return request.complete === true;
}

/** The canonical item definition name and id (a noted item's noteId points back to its base in this cache). */
function itemInfo(itemId) {
  const definition = core?.ItemDefinition?.forId?.(itemId);
  const name = String(definition?.getName?.() ?? "");
  const canonicalId = definition?.isNoted?.() ? Number(definition.unNote?.() ?? itemId) : itemId;
  return { definition, name, canonicalId };
}

function classificationOf(itemId) {
  const info = itemInfo(itemId);
  const key = info.name.toLowerCase();
  if (DISGUSTING.has(key)) return { ...info, kind: "disgusting" };
  if (DORGESHUUN.has(key)) return { ...info, kind: "dorgeshuun" };
  const price = PRICES.get(info.canonicalId);
  if (!NON_FOOD.has(key) && price !== undefined) return { ...info, kind: "food", price };
  return { ...info, kind: "nonFood" };
}

function reactionFor(roll) {
  const index = Math.max(0, Math.min(REACTIONS.length - 1, Math.floor(Number(roll) * REACTIONS.length)));
  return REACTIONS[index] ?? REACTIONS[0];
}

function noveltyLineFor(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return NOVELTY_LINES.find(([min, max]) => n >= min && n <= max)?.[2] ?? NOVELTY_LINES[NOVELTY_LINES.length - 1][2];
}

function discountFor(count) {
  return Math.min(50, Math.max(0, Math.floor(Number(count) || 0)));
}

function currentSold(canonicalId, now = nowTicks()) {
  const entry = sold.get(canonicalId);
  if (!entry) return 0;
  const elapsed = Math.max(0, now - entry.lastTick);
  const minutes = Math.floor(elapsed / TICKS_PER_MINUTE);
  if (minutes > 0) {
    entry.count = Math.max(0, entry.count - minutes);
    entry.lastTick += minutes * TICKS_PER_MINUTE;
    if (entry.count === 0) {
      sold.delete(canonicalId);
      return 0;
    }
  }
  return entry.count;
}

function addSold(canonicalId, amount, now = nowTicks()) {
  const count = currentSold(canonicalId, now);
  const entry = sold.get(canonicalId) ?? { count: 0, lastTick: now };
  entry.count = count + Math.max(0, Math.floor(amount));
  sold.set(canonicalId, entry);
  return entry.count;
}

function crazeActive(canonicalId, now = nowTicks()) {
  const expiry = crazes.get(canonicalId);
  if (expiry === undefined) return false;
  if (now < expiry) return true;
  crazes.delete(canonicalId);
  return false;
}

function startCraze(canonicalId, now = nowTicks()) {
  crazes.set(canonicalId, now + CRAZE_TICKS);
}

/**
 * The offer answer. `offer` is coins per item, `basePrice` the Dorgeshuun price, `multiplierX2`
 * twice the reaction multiplier (2..6) and `discount` the 0..50 overselling percentage.
 */
function priceAnswer(offer, basePrice, multiplierX2, discount) {
  const price = Math.max(0, Math.floor(Number(offer) || 0));
  if (price > 5000) return { kind: "goodness", buyCount: 0, line: PRICE_LINES.goodness };
  const scaledValue = Math.max(0, Number(basePrice) || 0) * Math.max(0, Number(multiplierX2) || 0)
    * (100 - discountFor(discount)); // = effective value * 200
  if (price * 200 > scaledValue) return { kind: "absurd", buyCount: 0, line: PRICE_LINES.absurd };
  if (price * 20000 <= scaledValue * 10) return { kind: "pass", buyCount: 0, line: PRICE_LINES.pass };
  if (price * 20000 <= scaledValue * 25) return { kind: "five", buyCount: 5, line: PRICE_LINES.five };
  if (price * 20000 <= scaledValue * 35) return { kind: "four", buyCount: 4, line: PRICE_LINES.four };
  if (price * 20000 <= scaledValue * 40) return { kind: "three", buyCount: 3, line: PRICE_LINES.three };
  if (price * 20000 <= scaledValue * 45) return { kind: "two", buyCount: 2, line: PRICE_LINES.two };
  if (price * 20000 <= scaledValue * 50) return { kind: "fair", buyCount: 1, line: PRICE_LINES.fair };
  if (price * 20000 <= scaledValue * 60) return { kind: "okay", buyCount: 1, line: PRICE_LINES.okay };
  return { kind: "tooMuch", buyCount: 0, line: PRICE_LINES.tooMuch };
}

function rollReward() {
  if (Math.random() >= REWARD_CHANCE) return null;
  const rewards = DATA.rewards;
  return rewards[Math.floor(Math.random() * rewards.length)] ?? rewards[0];
}

function npcDefinition(definition, npcId) {
  return definition ?? core?.NpcDefinition?.forId?.(npcId) ?? { getName: () => "" };
}

function startDialogue(player, npc, npcId, definition, steps) {
  const { startDialogue: play } = require("./NpcDialogues.plugin.js");
  play(api, { player, npc, npcId, definition: npcDefinition(definition, npcId) }, steps, {}, {});
}

function showNpcLine(player, npc, npcId, definition, line) {
  startDialogue(player, npc, npcId, definition, [{ npc: line }]);
}

function npcTarget(event) {
  return event.target ?? event.npc ?? null;
}

/** Plays a generated npc-dialogue variant (item-on-NPC refusals and Lurgon estimates). */
function startVariant(event, variant) {
  api.emitCustomEvent("npc-dialogue:start", {
    player: event.player, npc: npcTarget(event), npcId: event.npcId, definition: event.definition,
    variant, exact: true, handled: false,
  });
}

function isLurgon(event) {
  return event.npcId === LURGON_ID || event.definition?.getName?.() === "Lurgon";
}

function isGourmet(event) {
  return GOURMETS.has(event.npcId) || event.definition?.getName?.() === "Gourmet";
}

function originalItemId(event) {
  return Number.isInteger(event.itemId) ? event.itemId : event.item?.getId?.() ?? -1;
}

function onItemOnNpc(event) {
  if (!isLurgon(event) && !isGourmet(event)) return;
  event.handled = true;
  const itemId = originalItemId(event);
  const info = classificationOf(itemId);
  stateOf(event.player).estimatePrice = null;

  if (isLurgon(event)) {
    if (info.kind !== "food") {
      startVariant(event, `using-items-on-lurgon-${ITEM_VARIANT_SUFFIX[info.kind]}`);
      return;
    }
    stateOf(event.player).estimatePrice = info.price;
    startVariant(event, FISH_IDS.has(info.canonicalId) ? "using-items-on-lurgon-fish" : "using-items-on-lurgon-other-food");
    return;
  }

  if (info.kind !== "food") {
    startVariant(event, `using-items-on-them-${ITEM_VARIANT_SUFFIX[info.kind]}`);
    return;
  }
  if (!hasPermission(event.player)) {
    showNpcLine(event.player, npcTarget(event), event.npcId, event.definition,
      PERMISSION_REQUIRED_LINE(worldCouncillor().name));
    return;
  }

  const lastGourmet = getAttribute(event.player, LAST_GOURMET_ATTRIBUTE, null);
  const gourmetKey = event.targetIndex !== undefined ? `${event.npcId}:${event.targetIndex}` : String(event.npcId);
  if (lastGourmet !== null && lastGourmet !== undefined && String(lastGourmet) === gourmetKey) {
    showNpcLine(event.player, npcTarget(event), event.npcId, event.definition, REPEAT_GOURMET_LINE);
    return;
  }

  const now = nowTicks();
  const count = currentSold(info.canonicalId, now);
  const hadCraze = crazeActive(info.canonicalId, now);
  let reaction;
  let noveltyLine;
  if (hadCraze) {
    reaction = { multiplierX2: 6, line: CRAZE_REACTION_LINE };
    noveltyLine = CRAZE_NOVELTY_LINE;
  } else if (count === 0 && Math.random() < CRAZE_CHANCE) {
    startCraze(info.canonicalId, now);
    reaction = { multiplierX2: 6, line: REACTIONS[4].line };
    noveltyLine = CRAZE_START_LINE;
  } else {
    reaction = reactionFor(Math.random());
    noveltyLine = noveltyLineFor(count);
  }

  const state = {
    player: event.player,
    itemId,
    canonicalId: info.canonicalId,
    basePrice: info.price,
    multiplierX2: reaction.multiplierX2,
    npc: npcTarget(event),
    npcId: event.npcId,
    definition: event.definition,
    gourmetKey,
    offer: 0,
    pending: true,
  };
  stateOf(event.player).pending = state;

  const { DialogueChainBuilder, NpcDialogue, StatementDialogue, ActionDialogue } = core;
  const chain = new DialogueChainBuilder();
  chain.add(new NpcDialogue(0, event.npcId, reaction.line));
  chain.add(new StatementDialogue(1, SHOW_FOOD_LINE));
  chain.add(new NpcDialogue(2, event.npcId, noveltyLine));
  chain.add(new NpcDialogue(3, event.npcId, ASK_PRICE_LINE));
  chain.add(new ActionDialogue(4, { execute() { askPrice(event.player, state); } }));
  event.player.getDialogueManager().startDialogues(chain);
}

function askPrice(player, state) {
  const pstate = stateOf(player);
  if (pstate.pending !== state) return;
  const action = {
    execute(amount) {
      if (pstate.pending !== state) return;
      pstate.pending = null;
      const value = Math.max(0, Math.min(MAX_OFFER, Math.floor(Number(amount) || 0)));
      onPriceEntered(player, state, value);
    },
    cancel() {
      if (pstate.pending === state) pstate.pending = null;
    },
  };
  player.setEnteredAmountAction?.(action);
  player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
}

function onPriceEntered(player, state, amount) {
  state.pending = false;
  state.offer = amount;
  const now = nowTicks();
  const answer = priceAnswer(amount, state.basePrice, state.multiplierX2, currentSold(state.canonicalId, now));
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, OptionDialogue } = core;
  const chain = new DialogueChainBuilder();
  let index = 0;
  chain.add(new PlayerDialogue(index++, `${amount} coins.`));
  chain.add(new NpcDialogue(index++, state.npcId, answer.line));

  if (answer.buyCount > 0) {
    const inventory = player.getInventory();
    const held = inventory.getAmount(state.itemId);
    if (held < answer.buyCount) {
      chain.add(new PlayerDialogue(index++, ONLY_HAVE_LINE(held)));
      chain.add(new NpcDialogue(index++, state.npcId, TAKE_WHAT_YOU_HAVE_LINE));
    }
    const maxSell = Math.min(answer.buyCount, held);
    if (maxSell > 0) {
      const choices = [{ label: `Sell one for ${amount}gp`, amount: 1 }];
      if (maxSell > 1) choices.push({ label: `Sell ${maxSell} for ${amount * maxSell}gp`, amount: maxSell });
      choices.push({ label: "Don't sell", amount: 0 });
      const optionDialogue = new OptionDialogue(index++, {
        executeOption(option) {
          const choice = choices[Number(option) - 1];
          finishPrompt(player);
          if (!choice || choice.amount <= 0) return;
          sellFood(player, state, choice.amount);
        },
      }, ...choices.map((choice) => choice.label)).setTitle(SELL_PROMPT_TITLE);
      chain.add(optionDialogue);
    }
  }
  player.getDialogueManager().startDialogues(chain);
}

function finishPrompt(player) {
  player.getDialogueManager()?.reset?.();
  player.getPacketSender().sendInterfaceRemoval();
}

function sellFood(player, state, amount) {
  const inventory = player.getInventory();
  const held = inventory.getAmount(state.itemId);
  if (amount <= 0 || held < amount) return false;
  const total = amount * state.offer;
  inventory.deleteNumber(state.itemId, amount);
  if (total > 0) inventory.adds(core.ItemIdentifiers.COINS ?? 995, total);
  inventory.refreshItems?.();
  setAttribute(player, LAST_GOURMET_ATTRIBUTE, state.gourmetKey);
  addSold(state.canonicalId, amount, nowTicks());

  const reward = rollReward();
  if (!reward) return true;
  // Skip the reward (no item, drop or line) when full: full-inventory wording is unrecorded.
  if (inventory.getAddableAmount(new core.Item(reward.item, 1)) < 1) return true;
  inventory.adds(reward.item, 1);
  inventory.refreshItems?.();
  api.emitCustomEvent?.("collection-log:obtain", { player, itemId: reward.item, amount: 1 });
  showNpcLine(player, state.npc, state.npcId, state.definition, reward.line);
  return true;
}

function answerCondition(event) {
  const { player, npcId, text } = event;
  if (!player) return null;
  if (npcId === LURGON_ID || event.definition?.getName?.() === "Lurgon") {
    if (text === "Before receiving temporary permission from the council:" || event.stepId === "HUnz-_") {
      return !hasPermission(player);
    }
    if (text === "After receiving temporary permission from the council:" || event.stepId === "w7IFMB") {
      return hasPermission(player);
    }
  }
  const match = /^If (Ur-[A-Za-z]+) is the councillor currently giving permission:$/.exec(String(text ?? ""));
  if (match) {
    const asking = askingCouncillor(player);
    return asking?.name === match[1] && questComplete(player);
  }
  return null;
}

function selectVariant({ player, npcId, definition }) {
  const isUrZek = npcId === 2286 || definition?.getName?.() === "Ur-zek";
  if (!isUrZek) return null;
  const asking = askingCouncillor(player);
  if (asking?.name === "Ur-zek" && questComplete(player)) {
    return "if-ur-zek-is-currently-giving-market-permission";
  }
  return null;
}

function fillCouncillor(event) {
  if (!event || typeof event.text !== "string") return;
  if (event.npcId !== LURGON_ID && event.definition?.getName?.() !== "Lurgon") return;
  if (!/\[councillor(?:'s name)?\]/.test(event.text)) return;
  event.text = event.text.replace(/\[councillor(?:'s name)?\]/g, worldCouncillor().name);
}

function fillEstimatePrice(event) {
  if (!event || typeof event.text !== "string") return;
  if (event.npcId !== LURGON_ID && event.definition?.getName?.() !== "Lurgon") return;
  if (!event.text.includes("[X]")) return;
  const state = stateOf(event.player);
  if (!Number.isFinite(state.estimatePrice)) return;
  event.text = event.text.replace(/\[X\]/g, String(state.estimatePrice));
  state.estimatePrice = null;
}

function permissionOption() {
  return {
    text: PERMISSION_OPTION_TEXT,
    id: PERMISSION_OPTION_ID,
    steps: [{ player: PERMISSION_LINES.player }, { npc: PERMISSION_LINES.npc }],
  };
}

function menuPermissionOption(event) {
  if (!event?.player || !Array.isArray(event.options)) return;
  if (event.history?.length) return;
  const npcId = event.npcId;
  const name = event.definition?.getName?.() ?? COUNCILLORS_BY_ID.get(npcId);
  const councillor = COUNCILLORS[name];
  if (!councillor) return;
  const asking = askingCouncillor(event.player);
  if (!asking || asking.name !== name || !questComplete(event.player)) return;
  if (event.options.some((option) => /permission to sell food/i.test(String(option?.text ?? "")))) return;
  // Replace the notice's list, never the transcript's own options array: other players and
  // other councillors must not inherit this option.
  event.options = [...event.options, permissionOption()];
}

const COUNCILLORS_BY_ID = new Map(Object.values(COUNCILLOR_BY_VALUE).map((c) => [c.id, c.name]));

/** Ur-taal and Ur-vass have no menu in their transcripts, so add the choice after their lines. */
function talkToCouncillorWithNoMenu(event) {
  const { player, npcId, definition } = event;
  const name = definition?.getName?.() ?? COUNCILLORS_BY_ID.get(npcId);
  const councillor = COUNCILLORS[name];
  if (!councillor) return false;
  const asking = askingCouncillor(player);
  if (!asking || asking.name !== name || !questComplete(player)) return false;
  const data = require("../../data/definitions/npc-dialogues.json")[name];
  if (!data || !Array.isArray(data.steps)) return false;
  const steps = data.steps.map((step) => (step && typeof step === "object" ? { ...step } : step));
  steps.push({
    type: "choice",
    options: [
      permissionOption(),
      { text: "Goodbye.", steps: [{ player: "Goodbye." }] },
    ],
  });
  startDialogue(player, npcTarget(event), npcId, definition, steps);
  event.handled = true;
  return true;
}

function choiceSelected(event) {
  const { player, npcId, definition, option } = event;
  if (!player || !/permission to sell food/i.test(String(option ?? ""))) return;
  const name = definition?.getName?.() ?? COUNCILLORS_BY_ID.get(npcId);
  const asking = askingCouncillor(player);
  if (!asking || asking.name !== name) return;
  if (!questComplete(player)) return;
  grantPermission(player);
}

function register(pluginApi) {
  init(pluginApi);
  api.persistAttribute?.(PERMISSION_ATTRIBUTE, 0);
  api.onPlayerLogin?.(({ player }) => syncVarbits(player));
  api.onItemOnNpc(onItemOnNpc);
  api.onNpcDialogueVariant?.(selectVariant);
  api.onNpcDialogueCondition?.(answerCondition);
  api.onCustomEvent?.("npc-dialogue:line", fillCouncillor);
  api.onCustomEvent?.("npc-dialogue:line", fillEstimatePrice);
  api.onCustomEvent?.("npc-dialogue:menu", menuPermissionOption);
  api.onCustomEvent?.("npc-dialogue:choice", choiceSelected);
  // Ur-taal and Ur-vass: only override their Talk-to while they are the current councillor.
  for (const name of ["Ur-taal", "Ur-vass"]) {
    api.onNpcInteraction?.(name, { "Talk-to": talkToCouncillorWithNoMenu });
  }
}

module.exports = {
  name: "DorgeshKaanMarket",
  description: "Dorgesh-Kaan market trading: councillor permission, Lurgon's price estimates, and the gourmets buying surface food.",
  members: true,
  _test: {
    DATA, GOURMETS, LURGON_ID, COUNCILLOR_BY_VALUE, COUNCILLORS, WORLDS,
    VARBIT_LAST_WORLD, VARBIT_COUNCILLOR, PERMISSION_ATTRIBUTE, LAST_GOURMET_ATTRIBUTE,
    PRICE_LINES, REACTIONS, NOVELTY_LINES, SELL_PROMPT_TITLE, CRAZE_TICKS, REWARD_CHANCE,
    resetWorld, setCouncillorValue: (value) => { councillorValue = value; }, getCouncillorValue: () => councillorValue,
    hasPermission, grantPermission, syncVarbits, worldCouncillor, askingCouncillor,
    classificationOf, reactionFor, noveltyLineFor, discountFor, currentSold, addSold,
    crazeActive, startCraze, priceAnswer, rollReward, questComplete,
    onItemOnNpc, onPriceEntered, sellFood, answerCondition, selectVariant, fillCouncillor,
    menuPermissionOption, choiceSelected, talkToCouncillorWithNoMenu, askPrice,
  },
  register,
};
