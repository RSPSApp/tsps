"use strict";

// sdk.plan.brain: the plan's side of a bot's model. A plan decides which bots may think with a model, with which persona, tools
// and limits, and which provider answers; that is all it does. It never calls the model and never acts as a bot: the bot's own
// script asks (sdk.llm, a saved script only), and the model acts through that bot's client groups. The agent MCP and plan rows
// (`brain`) use it; a script never gets sdk.plan.

const Llm = require("./Llm.PlayerSdk");

/** Lets a bot's saved script use a model: policy { persona, tools, model, limits } (or the old row `brain` shapes). */
function grant(player, policy) {
  return Llm.grant(player, policy);
}

/** Takes the model away; a run asking after this is refused. */
function revoke(player) {
  return Llm.revoke(player);
}

/** The bot's policy, or null when it has none. */
function policy(player) {
  return Llm.grantOf(player);
}

/** Tokens and calls a bot has used, or every granted bot's. */
function usage(player) {
  return Llm.usage(player);
}

/** Which model answers: a provider object, "env" for the one the environment names, or null for none. Returns its name. */
function useProvider(provider) {
  return Llm.useProvider(provider === "env" ? Llm.providerFromEnv() : provider);
}

/** The name of the provider that answers, or null. */
function provider() {
  return Llm.providerName();
}

module.exports = { grant, revoke, policy, usage, useProvider, provider };
