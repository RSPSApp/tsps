// Run after `yarn build`: node --test tests/dialogue-offers.test.cjs
// What NPCs offer or refuse by a condition on their page, played through their real dialogue data with native clicks:
// Mairin's breathing gear, Count Check's one teleport, the skill masters' free hoods.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const MISTHALIN = 1; // the league area
let core, next = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, id, profile = null) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("offers" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  if (profile) { player.setProfile(profile); player.setAttribute("league:type", 5); player.setAttribute("league:areas", [MISTHALIN]); }
  player.setLocation(new core.Location(3240, 3199, 0)); player.needsPlacement = false;
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = PM.spawnNpc({ id, x: 3239, y: 3199, z: 0, wanderRadius: 0 }, "DialogueOffersTest");
  const sender = player.getPacketSender(), manager = player.getDialogueManager(), said = [], messages = [];
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { messages.push(message); return sendMessage(message); };
  t.after(() => {
    manager.reset(); player.setRegistered(false); core.TaskManager.cancelTasks(player);
    core.World.getRemoveNPCQueue().push(npc);
  });
  const send = async (packet) => {
    await connection.dispatch([packet]);
    for (let i = 0; i < 2; i++) { core.TaskManager.process(); connection.processTurnPackets(); }
  };
  /** Continues to the next menu (its options), or null once the talk is over. */
  async function menu() {
    for (let i = 0; i < 40; i++) {
      const pending = core.MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!manager.isActive()) return null;
      const text = manager.getCurrent()?.getText?.()?.replace(/<br>/g, " ");
      if (text && said.at(-1) !== text) said.push(text);
      const group = sender.getChatboxGroupId();
      const box = group === 193; // an item box
      await send({ type: "dialogue_continue", widgetId: (group << 16) | (box ? 0 : group === 229 ? 4 : 5), childIndex: box ? 0 : -1 });
    }
    return assert.fail(`still talking: ${said.slice(-4).join(" | ")}`);
  }
  async function talk(clickType = 1) {
    assert.equal(PM.emitNpcInteraction({ player, npc, npcId: id, clickType, handled: false }), true);
    return menu();
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(options?.includes(option), `${option} in ${JSON.stringify(options)}`);
    await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(option) + 1 });
    return menu();
  }
  return { player, inv: player.getInventory(), said, messages, talk, choose };
}

const MAIRIN = 7784, COUNT_CHECK = 7414, SININA = 3249;
const COMPLAINT = "Oh! Take that horrid thing off your head immediately!";
const BOWL = "You're not going into deeper water with that bowl.";
const OTHER_JOBS = "Do you do anything else apart from checking?";
const HOOD = "May I have another hood for my cape?";

test("Mairin talks to a player without a helmet, and sends off one who wears it (231/00712)", async (t) => {
  const { FISHBOWL_HELMET, MEDALLION_OF_THE_DEEP } = core.ItemIdentifiers;
  const f = actor(t, MAIRIN);
  const { HEAD_SLOT, AMULET_SLOT } = core.Equipment;
  const wear = (slot, id) => f.player.getEquipment().setItem(slot, new core.Item(id, id === -1 ? 0 : 1));
  const talk = async () => { f.said.length = 0; const menu = await f.talk(); return { menu: menu?.[0] ?? null, said: f.said.slice(1) }; };
  const open = { menu: "Who are you?", said: [] };

  assert.deepEqual(await talk(), open, "no gear: her menu");
  await f.choose("Bye.");
  wear(HEAD_SLOT, FISHBOWL_HELMET);
  assert.deepEqual(await talk(), { menu: null, said: [COMPLAINT] });

  wear(HEAD_SLOT, -1); f.inv.adds(FISHBOWL_HELMET, 1);
  const carried = await talk();
  assert.equal(carried.menu, "Who are you?");
  assert.equal(carried.said[0], BOWL, "no thanks while it is still carried (tick 2520)");
  await f.choose("Bye.");
  f.inv.deleteNumber(FISHBOWL_HELMET, 1);
  assert.deepEqual(await talk(), open, "nor after the talk about the bowl (tick 4065)");
  await f.choose("Bye.");

  wear(HEAD_SLOT, FISHBOWL_HELMET); await talk(); wear(HEAD_SLOT, -1);
  assert.deepEqual(await talk(), { menu: "Who are you?", said: ["Thank you."] });
  await f.choose("Bye.");
  assert.deepEqual(await talk(), open, "thanked once");
  await f.choose("Bye.");

  wear(AMULET_SLOT, MEDALLION_OF_THE_DEEP);
  assert.deepEqual(await talk(), { menu: null, said: [COMPLAINT] });
  wear(AMULET_SLOT, -1);
  assert.deepEqual(await talk(), open, "the thanks are for a helmet");
});

test("Count Check offers no teleport on a main game world", async (t) => {
  const f = actor(t, COUNT_CHECK);
  await f.talk();
  const menu = await f.choose(OTHER_JOBS);
  assert.ok(f.said.includes("No!"));
  assert.ok(menu.includes("Yes please."), JSON.stringify(menu));
});

test("Count Check teleports a league character once, three ticks after the click, and never one who has been inside", async (t) => {
  const f = actor(t, COUNT_CHECK, "league");
  const at = () => [f.player.getLocation().getX(), f.player.getLocation().getY()];
  await f.talk();
  assert.deepEqual(await f.choose(OTHER_JOBS), ["Yes.", "No."]);
  await f.choose("Yes.");
  for (let i = 0; i < 6; i++) core.TaskManager.process();
  assert.deepEqual(at(), [3081, 3421]);

  f.player.setLocation(new core.Location(3240, 3199, 0));
  f.said.length = 0;
  await f.talk();
  await f.choose(OTHER_JOBS);
  assert.ok(f.said.includes("No!"));

  const visitor = actor(t, COUNT_CHECK, "league");
  require("../plugins/areas/strongholdofsecurity/Travel.StrongholdOfSecurity").enter({ player: visitor.player, object: { getId: () => 20790 } });
  assert.equal(visitor.player.getLocation().getY(), 5243, "through the entrance");
  visitor.player.getDialogueManager().reset();
  visitor.player.setLocation(new core.Location(3240, 3199, 0));
  await visitor.talk();
  await visitor.choose(OTHER_JOBS);
  assert.ok(visitor.said.includes("No!"));
});

test("Count Check offers the trip in Grid Master too (234/03275)", async (t) => {
  const f = actor(t, COUNT_CHECK);
  const query = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => { query(name, event); if (name === "gridmaster:is-playing") event.playing = true; });
  await f.talk();
  assert.deepEqual(await f.choose(OTHER_JOBS), ["Yes.", "No."]);
});

test("Wizard Sinina's free hood is for the owner of a Magic cape", async (t) => {
  const { CacheDefinitions } = core;
  const cape = CacheDefinitions.getObjId("skillcape_magic"), hood = CacheDefinitions.getObjId("skillcape_magic_hood");
  const f = actor(t, SININA);
  assert.ok(!(await f.talk()).includes(HOOD), "not offered without the cape");
  await f.choose("No thank you.");

  // The cape is gone between the menu and the click.
  f.inv.adds(cape, 1);
  assert.ok((await f.talk()).includes(HOOD));
  f.inv.deleteNumber(cape, 1);
  await f.choose(HOOD).catch(() => {});
  assert.equal(f.inv.getAmount(hood), 0);
  f.player.getDialogueManager().reset();

  f.inv.adds(cape, 1);
  await f.talk();
  assert.equal(await f.choose(HOOD), null);
  assert.equal(f.said.at(-1), "The store owner hands you another hood for your skillcape.");
  assert.equal(f.inv.getAmount(hood), 1);

  while (f.inv.getFreeSlots() > 0) f.inv.adds(1925, 1);
  core.World.processCycle += 10;
  await f.talk(); await f.choose(HOOD);
  assert.equal(f.inv.getAmount(hood), 1);
  assert.equal(f.messages.at(-1), "You don't have enough inventory space.");
});

test("a skill master's hood comes when his item box is continued, not before (232/03129, 232/03131)", async (t) => {
  const masters = [
    ["the Head chef", "COOKING", 2658, ["Yes please.", "Hood"]], // his page lists the hood before the message
    ["Martin", "FARMING", 5832, ["Ask about the Skillcape of Farming.", "Hood"]], // and his after it
    ["Wizard Sinina", "MAGIC", SININA, [HOOD]],
  ];
  for (const [name, skill, id, options] of masters) {
    const { CacheDefinitions, Skill } = core;
    const key = `skillcape_${skill.toLowerCase()}`;
    const cape = CacheDefinitions.getObjId(key), hood = CacheDefinitions.getObjId(`${key}_hood`);
    /** Asks for the hood: how many the player held as the box opened, and at the end. `close` shuts the box unread. */
    const ask = async (close) => {
      const f = actor(t, id);
      f.player.getSkillManager().setMaxLevel(Skill[skill], 99);
      f.inv.adds(cape, 1);
      const push = f.said.push.bind(f.said);
      let atBox = null;
      f.said.push = (text) => {
        if (/another hood for your skillcape/.test(text)) {
          atBox = f.inv.getAmount(hood);
          if (close) f.player.getDialogueManager().reset();
        }
        return push(text);
      };
      await f.talk();
      for (const option of options) await f.choose(option);
      return [atBox, f.inv.getAmount(hood)];
    };
    assert.deepEqual(await ask(false), [0, 1], `${name}: one hood, on the continue`);
    assert.deepEqual(await ask(true), [0, 0], `${name}: none when the box is closed`);
  }
});
