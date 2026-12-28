/**
 * Varlamore's hidden tokens (Wiki, Token (Varlamore)): the seven red ones, the Collector who trades them for a nice key, the
 * chest that key opens and Cobado's reward for having every token. docs/varlamore-tokens.md has the sources and what is ours.
 */
const Common = require("./varlamoretokens/Common.VarlamoreTokens");
const Sources = require("./varlamoretokens/Sources.VarlamoreTokens");
const Collector = require("./varlamoretokens/Collector.VarlamoreTokens");
const Cobado = require("./varlamoretokens/Cobado.VarlamoreTokens");
const Chest = require("./varlamoretokens/Chest.VarlamoreTokens");

module.exports = {
  name: "VarlamoreTokens",
  description: "The seven red tokens hidden around Varlamore by day and name length, the Collector's nice key for them, the chest it opens and Cobado's reward.",
  members: true,
  register(api) {
    Common.init(api);
    Sources.attach(api);
    Collector.attach(api);
    Cobado.attach(api);
    Chest.attach(api);
  },
};
