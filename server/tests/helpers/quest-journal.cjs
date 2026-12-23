"use strict";
// A real player at a quest's part-step, and the journal lines the interface carries there, as Quest Helper reads them.
const path = require("node:path");
const { before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../../dist/plugins/PluginManager");
const { Player } = require("../../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../../dist/net/PlayerSession");
const Runtime = require("../../plugins/quests/QuestRuntime");

const server = path.resolve(__dirname, "../..");
let next = 9900;

function questJournal(key) {
  let quest;
  before(async () => {
    await CachePipeline.initialize(server);
    PM.loadFromDirectory(path.join(server, "plugins"));
    PM.getCoreApi();
    PM.emitServerStartup({});
    quest = Runtime.getRegisteredQuests().findLast((q) => q.key === key);
  });
  after(() => PM.emitServerShutdown({}));

  /** The page at a stage, with the given attributes set and [item, amount] pairs or items carried. */
  function lines(stage, attributes = {}, items = []) {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel));
    p.setIndex(next++);
    p.setUsername("journal" + next);
    p.setRegistered(true);
    p.setAttribute("bot-skip-persistence", true);
    p.needsPlacement = false;
    quest.setStage(p, stage);
    for (const [name, value] of Object.entries(attributes)) p.setAttribute(name, value);
    for (const item of items) p.getInventory().adds(...(Array.isArray(item) ? item : [item, 1]));
    return Runtime.journalWidgets(quest, p)[1].staticChildren.map((l) => l.text);
  }
  /** Colours written short, "{" navy, "[" dark red and "~" struck out: easier to read in a table. */
  const short = (page) => page.map((l) => l.replace(/<col=000080>/g, "{").replace(/<col=800000>/g, "[").replace(/^<str>/, "~"));
  /** The lines that are not struck out: what is left to do. */
  const open = (page) => short(page).filter((l) => l && !l.startsWith("~"));
  return { lines, short, open };
}

module.exports = { questJournal };
