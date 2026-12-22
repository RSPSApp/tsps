// Run after `yarn build`: node --test tests/league-nmz-points.test.cjs
// Trailblazer: Dominic Onion sells Nightmare Zone points at 1 coin each (Wiki). Real engine, real Players.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 9820;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("rules" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  if (type) { p.setProfile("league"); p.setAttribute("league:type", type); }
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}
const asked = (name, payload) => { PM.emitCustomEvent(name, payload); return payload; };

test("a Trailblazer character buys reward points at a coin each", (t) => {
  const Dominic = require("../plugins/minigames/nightmarezone/Dominic.NightmareZone");
  const Common = require("../plugins/minigames/nightmarezone/Common.NightmareZone");
  assert.equal(asked("nightmare-zone:point-price", { player: character(t, 2), coins: null }).coins, 1);
  assert.equal(asked("nightmare-zone:point-price", { player: character(t, 4), coins: null }).coins, null);
  const player = character(t, 2);
  player.getInventory().add(new core.Item(995, 500));
  player.setLocation(new core.Location(2608, 3115, 0));
  Dominic.talkTo({ player });
  const manager = player.getDialogueManager();
  for (let i = 0; i < 5 && !(manager.getCurrent() instanceof core.OptionDialogue) && !core.MultiChatboxPrompt.getPending(player); i++) manager.advance();
  const prompt = core.MultiChatboxPrompt.getPending(player);
  const options = prompt?.options ?? manager.getCurrent().getOptions();
  assert.equal(options[0], "Can I buy reward points?");
  if (prompt) core.MultiChatboxPrompt.answer?.(player, 1);
  else manager.handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, 1);
  const next = () => {
    for (let i = 0; i < 5 && !(manager.getCurrent() instanceof core.OptionDialogue) && !core.MultiChatboxPrompt.getPending(player); i++) manager.advance();
  };
  const press = () => {
    if (core.MultiChatboxPrompt.getPending(player)) core.MultiChatboxPrompt.answer?.(player, 1);
    else manager.handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, 1);
  };
  manager.advance(); // past the refund warning, to the amount prompt
  player.getEnteredAmountAction().execute(200);
  next();
  assert.equal(Common.points(player), 0, "nothing moves before the Yes");
  press();
  assert.deepEqual([Common.points(player), player.getInventory().getAmount(995)], [200, 300]);
});
