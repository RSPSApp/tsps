"use strict";

/**
 * What an AI bot can do, as tools the model calls. The list is the same for every bot (so
 * the prompt prefix caches); what a bot can do right now (levels, who is nearby, an open
 * trade) is in its situation, and each call is checked again before it runs.
 *
 * Schemas stay flat and fully `required` so every backend's tool calling can express them;
 * lengths and amounts are enforced in validate(), not in the schema.
 */
const MAX_CHAT_LENGTH = 80;
const MAX_TRADE_ITEMS = 8;
const MAX_CODE_LENGTH = 4000;

const object = (properties = {}) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const string = (description) => ({ type: "string", description });

// Trading stays on these tools: AiBotTrade (Trade.PlayerBots) holds the line on what a bot may
// give away, and a player talking to the bot must not get around it by asking for code.
const TRADE_TOOLS = [
  {
    name: "trade_request",
    description: "Send a nearby player a trade request, or accept the one they sent you.",
    parameters: object({ player: string("Their name.") }),
  },
  {
    name: "trade_offer",
    description: "Put items from your inventory into the open trade.",
    parameters: object({
      items: {
        type: "array",
        description: `Up to ${MAX_TRADE_ITEMS} items.`,
        items: object({
          item: string("Item name, as in your inventory."),
          amount: { type: "integer", description: "How many." },
        }),
      },
    }),
  },
  {
    name: "trade_accept",
    description: "Accept the open trade as it stands now. Changes to the offer undo it.",
    parameters: object(),
  },
  {
    name: "trade_decline",
    description: "Close the open trade.",
    parameters: object(),
  },
];

/**
 * A mind drives its bot as the agent MCP drives a player: it chooses the bot's routine (a bot
 * script with parameters, or a built-in routine), changes a running script's parameters, or
 * writes code against the player SDK, which runs sandboxed in place of the routine until it ends.
 */
function buildTools({ routineIds }) {
  return [
    {
      name: "say",
      description: `Say something in public chat (everyone nearby sees it). At most ${MAX_CHAT_LENGTH} characters.`,
      parameters: object({ text: string("The message.") }),
    },
    {
      name: "reply_private",
      description: "Answer a private message. Only to a player who private messaged you.",
      parameters: object({ player: string("Their name."), text: string("The message.") }),
    },
    {
      name: "set_routine",
      description:
        "Choose what you do from now on, until you choose again: a bot script (see Scripts, with " +
        "its parameters as JSON) or a routine. It starts where you are.",
      parameters: object({
        routine: { type: "string", enum: routineIds, description: "The script or routine id." },
        params: string("The script's parameters as a JSON object, or {}."),
      }),
    },
    {
      name: "set_params",
      description: "Change the parameters of the script you are running (JSON object of the ones to change). It carries on with them.",
      parameters: object({ params: string("JSON object.") }),
    },
    {
      name: "execute_code",
      description:
        `Do something no script does: JavaScript, an async function body, with sdk (reads, clicks, waits) and bot (walkTo, ` +
        `interactNpc, talkTo, openBank, withdrawItem, attack, eatFood, chopTree, ...) in scope, plus log, params and state. ` +
        `It runs instead of your routine until it returns, then the routine goes on; what it returns comes back to you. ` +
        `At most ${MAX_CODE_LENGTH} characters. Trading is not available from code: use the trade tools.`,
      parameters: object({ code: string("The function body.") }),
    },
    {
      name: "interject",
      description: "Run a short piece of code beside what you are doing (eat, look something up) without stopping it.",
      parameters: object({ code: string("The function body.") }),
    },
    {
      name: "stop_code",
      description: "Stop the code you started and go back to your routine.",
      parameters: object(),
    },
    ...TRADE_TOOLS,
    {
      name: "remember",
      description: "Keep a short note for later sessions: a goal, someone you met, a promise.",
      parameters: object({ note: string("The note, one short sentence.") }),
    },
  ];
}

const isText = (value) => typeof value === "string" && value.trim().length > 0;
const clean = (value, max) => String(value).replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Checks one call against its schema. Returns { name, input } with cleaned input, or
 * { error } for a call that can't run (unknown tool, missing fields, a value off the lists).
 */
function parseParams(text) {
  if (text === undefined || text === null || text === "") return {};
  const value = typeof text === "string" ? JSON.parse(text) : text;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("params must be a JSON object");
  return value;
}

/**
 * Checks one call against its schema. Returns { name, input } with cleaned input, or
 * { error } for a call that can't run (unknown tool, missing fields, a value off the lists).
 */
function validateCall(call, { routineIds = [] } = {}) {
  const input = call?.input && typeof call.input === "object" ? call.input : {};
  switch (call?.name) {
    case "say":
      return isText(input.text) ? { name: "say", input: { text: clean(input.text, MAX_CHAT_LENGTH) } } : { error: "say needs text" };
    case "reply_private":
      return isText(input.player) && isText(input.text)
        ? { name: "reply_private", input: { player: clean(input.player, 12), text: clean(input.text, MAX_CHAT_LENGTH) } }
        : { error: "reply_private needs a player and text" };
    case "set_routine":
    case "set_params": {
      if (call.name === "set_routine" && !routineIds.includes(input.routine)) return { error: `unknown routine ${input.routine}` };
      try {
        return { name: call.name, input: { routine: input.routine, params: parseParams(input.params) } };
      } catch (error) {
        return { error: `${call.name}: ${error.message}` };
      }
    }
    case "execute_code":
    case "interject":
      if (!isText(input.code)) return { error: `${call.name} needs code` };
      if (input.code.length > MAX_CODE_LENGTH) return { error: `${call.name}: code longer than ${MAX_CODE_LENGTH} characters` };
      return { name: call.name, input: { code: input.code } };
    case "trade_request":
      return isText(input.player) ? { name: call.name, input: { player: clean(input.player, 12) } } : { error: `${call.name} needs a player` };
    case "trade_offer": {
      const items = (Array.isArray(input.items) ? input.items : [])
        .filter((entry) => isText(entry?.item) && Number.isInteger(entry?.amount) && entry.amount > 0)
        .slice(0, MAX_TRADE_ITEMS)
        .map((entry) => ({ item: clean(entry.item, 60), amount: entry.amount }));
      return items.length > 0 ? { name: "trade_offer", input: { items } } : { error: "trade_offer needs items" };
    }
    case "stop_code":
    case "trade_accept":
    case "trade_decline":
      return { name: call.name, input: {} };
    case "remember":
      return isText(input.note) ? { name: "remember", input: { note: clean(input.note, 120) } } : { error: "remember needs a note" };
    default:
      return { error: `unknown tool ${call?.name}` };
  }
}

// What a mind's code may not call: trading goes through the guarded trade tools.
const MIND_BLOCKED_CALLS = Object.freeze([
  "sendTradeRequest", "sendOfferItem", "sendRetractItem", "sendAcceptTrade", "sendDeclineTrade",
  "tradeWith", "offerTradeItems", "acceptTrade", "declineTrade", "trade", "serveTrades",
]);

module.exports = { MAX_CHAT_LENGTH, MAX_CODE_LENGTH, MIND_BLOCKED_CALLS, buildTools, validateCall };
