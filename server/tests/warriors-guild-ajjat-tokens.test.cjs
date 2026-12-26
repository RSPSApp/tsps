// Run after `yarn build`: node --test tests/warriors-guild-ajjat-tokens.test.cjs
// Ajjat of the Warriors' Guild, asked for the player's tokens. A whole world: every plugin loaded, a real Player, the native client
// packets and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("warriors-guild-ajjat-tokens");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const FULL_STACK = 2147483647;
const plain = (text) => String([text].flat().join(" ")).replace(/<br>/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

let core, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { at, attributes }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`tokens${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  for (const [key, value] of Object.entries(attributes)) p.setAttribute(key, value);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  const sender = p.getPacketSender();
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  const pack = p.getInventory();
  const connection = new ClientConnection(channel);
  connection.player = p;
  p.getSession().setPlayer(p);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  const ticks = (count = 1) => {
    for (let tick = 0; tick < count; tick++) {
      connection.processTurnPackets();
      core.World.process();
      p.needsPlacement = false;
    }
  };
  ticks(2);
  const f = {
    p,
    held: (id) => pack.getAmount(id),
    pack: () => pack.getItems().filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]),
    fill: () => { while (!pack.isFull()) pack.adds(I.LOGS, 1); },
    /** `packets` in one tick, then the world runs `count` ticks. */
    async send(packets, count = 1) { await connection.dispatch([packets].flat()); ticks(count); },
    menu: () => MultiChatboxPrompt.getPending(p)?.options?.map(plain) ?? p.getDialogueManager().getCurrent()?.getOptions?.()?.map(plain),
    page: () => { const page = p.getDialogueManager().getCurrent(); return page && plain(page.getText?.() ?? page.text); },
    /** Reads the open talk to its end, or to the first menu that `choices` has no answer for; gives every page and menu. */
    async read(...choices) {
      const shown = [];
      for (let page = 0; page < 60; page++) {
        const menu = f.menu();
        if (!menu && !f.page()) break;
        shown.push(menu ? menu.join(" | ") : f.page());
        let answer = -1;
        if (menu) {
          const choice = choices.shift();
          if (!choice) break;
          answer = menu.findIndex((option) => option.includes(choice)) + 1;
          assert.ok(answer > 0, `${choice} in ${menu}`);
        }
        const group = sender.getChatboxGroupId();
        const widgetId = menu ? MultiChatboxPrompt.OPTIONS_WIDGET_ID : ((group < 0 ? 231 : group) << 16) | (group === 231 || group === 217 ? 5 : 0);
        await f.send({ type: "dialogue_continue", widgetId, childIndex: answer });
      }
      return shown;
    },
  };
  return f;
}

function npcAt(t, id, at) {
  core.RegionManager.loadMapFiles(at[0], at[1]);
  const npc = core.NPC.create(id, new core.Location(...at));
  npc.setScriptedMovement(true);
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

test("Ajjat keeps the tokens when the pack has no room, and hands them over when it has", async (t) => {
  const Guild = require("../plugins/areas/warriors-guild/Common.WarriorsGuild");
  const TOKEN = Guild.ITEMS.TOKEN, ASK = "May I claim my tokens please?", REFUSED = "You don't have space to carry them.";
  const at = [2869, 3546, 0];
  for (const attack of [70, 99]) {
    for (const [name, owed, fill, room] of [
      ["a full pack", 90, (f) => f.fill(), false],
      ["a full stack of tokens", 90, (f) => { f.p.getInventory().setItem(0, new core.Item(TOKEN, FULL_STACK)); f.fill(); }, false],
      ["a stack with room for all but one", 90, (f) => f.p.getInventory().setItem(0, new core.Item(TOKEN, FULL_STACK - 89)), false],
      ["a stack with room for them all", 90, (f) => { f.p.getInventory().setItem(0, new core.Item(TOKEN, FULL_STACK - 90)); f.fill(); }, true],
      ["one free slot", 1, (f) => { f.fill(); f.p.getInventory().deleteAtSlot(27, 1); }, true],
    ]) {
      const label = `${name}, ${attack} Attack`;
      const f = actor(t, { at, attributes: { [Guild.LEDGER_ATTRIBUTE]: owed } });
      f.p.getSkillManager().setMaxLevels(core.Skill.ATTACK, attack, false).setCurrentLevels(core.Skill.ATTACK, attack, false);
      fill(f);
      const had = f.held(TOKEN), pack = f.pack();
      const ajjat = npcAt(t, Guild.NPCS.AJJAT, [2870, 3546, 0]);
      const slot = ajjat.getCurrentDefinition(f.p).getActions().indexOf("Talk-to") + 1;
      await f.send({ type: "npc_option", index: ajjat.getIndex(), clickType: slot }, 2);
      const shown = await f.read(ASK);
      const paid = shown.some((page) => page.includes("Here you go, you've earned"));
      assert.deepEqual([paid, shown.includes(REFUSED)], [room, !room], `${label}: ${shown.join(" / ")}`);
      assert.equal(shown.filter((page) => page === ASK).length, 1, `${label}: asked once`);
      assert.deepEqual([f.held(TOKEN) - had, Guild.ledger(f.p)], room ? [owed, 0] : [0, owed], label);
      if (!room) assert.deepEqual(f.pack(), pack, label);
    }
  }
});
