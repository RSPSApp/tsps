// Run after `yarn build`: node --test tests/tutorial-island.test.cjs
// Tutorial Island as recorded on OSRS (docs/tutorial-island.md): progress is the `tutorial` varp,
// hand-outs arrive with the step they complete, tab clicks and the island's own skilling move the
// steps on, and the Ironman tutor's setup sets the mode (plugins/areas/tutorialisland/,
// plugins/modes/ironman/Setup.Ironman.js).
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const ROOT = path.resolve(__dirname, "..");
const ITEM = { NET: 303, AXE: 1351, TINDERBOX: 590, PICKAXE: 1265, AIR: 556, MIND: 558, TUTORIAL_LOGS: 2511, TUTORIAL_RAW_SHRIMPS: 2514 };
const NPC = { SURVIVAL_EXPERT: 8503, MINING_INSTRUCTOR: 3311, MAGIC_INSTRUCTOR: 3309, FISHING_SPOT: 3317, ADAM: 311 };
const PROGRESS = "tutorial-island:progress";
const PROGRESS_VARP = 281;
const INVENTORY_TAB_BUTTON = (161 << 16) | 62;
const IRONMAN_SETUP_HARDCORE = (890 << 16) | 24;
const IRONMAN_SETUP_IRONMAN = (890 << 16) | 22;

let PluginManager, core, Player, NPCClass, TaskManager;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(ROOT);
  ({ PluginManager } = require("../dist/plugins/PluginManager"));
  // A checkout's world.local.json may switch plugins off; drop the switches so every default-on plugin loads.
  PluginManager.loadPluginSwitches = () => ({ switches: new Map() });
  const quiet = [console.log, console.info, console.debug, console.warn];
  console.log = console.info = console.debug = console.warn = () => {};
  try {
    PluginManager.loadFromDirectory(path.join(ROOT, "plugins"));
    core = PluginManager.getCoreApi();
    core.RegionManager.init();
    try { PluginManager.emitServerStartup({ timestamp: Date.now() }); } catch {}
  } finally {
    [console.log, console.info, console.debug, console.warn] = quiet;
  }
  ({ Player } = require("../dist/game/entity/impl/player/Player"));
  ({ NPC: NPCClass } = require("../dist/game/entity/impl/npc/NPC"));
  ({ TaskManager } = require("../dist/game/task/TaskManager"));
});

// Plugin startup leaves world timers running; end the process once the tests are done.
after(() => setImmediate(() => process.exit()));

/** A player on the island at `progress`, recording what is sent to them. */
function tutorialPlayer(progress, x = 3102, y = 3095) {
  const player = new Player(null);
  player.setUsername("tutorial");
  player.setLocation(new core.Location(x, y, 0));
  const sent = { messages: [], varps: new Map(), varbits: new Map(), scripts: [], interfaces: [], texts: [] };
  const sender = new Proxy({}, {
    get: (_, key) => (...args) => {
      // Unset vars read 0: Adam (311) resolves his name through a varbit transform from rev 242.
      if (key === "getVarbit" || key === "getVarp") return 0;
      if (key === "getChatboxGroupId") return -1; // no chatbox tracking here
      if (key === "sendMessage") sent.messages.push(args[0]);
      else sent.texts.push(...args.filter((arg) => typeof arg === "string"));
      if (key === "sendConfig") sent.varps.set(args[0], args[1]);
      if (key === "sendVarbit") sent.varbits.set(args[0], args[1]);
      if (key === "sendClientScript") sent.scripts.push(args);
      if (key === "sendInterface") sent.interfaces.push(args[0]);
      if (key === "sendInterfaceRemoval") sent.interfaces.push(-1);
      return sender;
    },
  });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => sent.messages.push(text);
  player.isRegistered = () => true;
  player.setAttribute(PROGRESS, progress);
  return { player, sent };
}

function dialogueTexts(player) {
  const current = player.getDialogueManager().getCurrent();
  return current ? String(current.getText?.() ?? "") : "";
}

/** Talk-to; `lines` dialogue boxes are clicked through (all of them by default). */
function talk(player, npcId, lines = Infinity, definition = undefined) {
  const npc = new NPCClass(npcId, player.getLocation().clone());
  const event = { player, npc, npcId, npcIndex: 1, clickType: 1, location: { x: npc.getLocation().getX(), y: npc.getLocation().getY(), z: 0 }, handled: false, definition };
  assert.ok(PluginManager.emitNpcInteraction(event), "Talk-to is handled");
  const seen = [];
  const dialogues = player.getDialogueManager();
  for (let i = 0; i < Math.min(lines, 40) && dialogues.isActive(); i++) {
    seen.push(dialogueTexts(player));
    dialogues.advance();
  }
  if (dialogues.isActive()) dialogues.reset();
  return seen;
}

function click(player, buttonId, action = 1) {
  PluginManager.emitInterfaceActionClick({ player, buttonId, action, opId: 1, handled: false });
}

function clickNpc(player, npc, clickType) {
  const at = npc.getLocation();
  PluginManager.emitNpcInteraction({ player, npc, npcId: npc.getId(), npcIndex: 1, clickType, location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false });
}

function ticks(count) {
  for (let i = 0; i < count; i++) TaskManager.process();
}

/** Click a mode button, Proceed on its popup, and enter the new PIN twice through the keypad. */
function chooseModeWithPin(player, child, pin = "1357") {
  click(player, child);
  const popup = player.getEnteredAmountAction();
  assert.ok(popup, "the mode confirmation waits");
  popup.execute(1);
  const first = player.getEnteredAmountAction();
  assert.ok(first, "Proceed asks for the new PIN");
  first.execute(Number(pin));
  ticks(1);
  const second = player.getEnteredAmountAction();
  assert.ok(second, "the keypad asks for the PIN again");
  second.execute(Number(pin));
}

const amount = (player, id) => player.getInventory().getAmount(id);
const progress = (player) => player.getAttribute(PROGRESS);

test("the Survival Expert's net comes with the step it completes", () => {
  const { player, sent } = tutorialPlayer(20);
  talk(player, NPC.SURVIVAL_EXPERT);
  assert.equal(amount(player, ITEM.NET), 1);
  assert.equal(progress(player), 30);
  assert.equal(sent.varps.get(PROGRESS_VARP), 30);
});

test("a first talk closed before the net is handed over leaves the step to replay", () => {
  const { player } = tutorialPlayer(20);
  talk(player, NPC.SURVIVAL_EXPERT, 1);
  assert.equal(amount(player, ITEM.NET), 0);
  assert.equal(progress(player), 20, "the step only moves with the net");
  talk(player, NPC.SURVIVAL_EXPERT);
  assert.equal(amount(player, ITEM.NET), 1);
  assert.equal(progress(player), 30);
});

test("clicking the flashing inventory tab completes the 'open your inventory' step", () => {
  const { player } = tutorialPlayer(30);
  click(player, INVENTORY_TAB_BUTTON);
  assert.equal(progress(player), 40);
});

test("the tutorial pond gives its own raw shrimps after the captured six ticks", () => {
  const { player } = tutorialPlayer(40, 3101, 3093);
  player.getInventory().adds(ITEM.NET, 1);
  const spot = new NPCClass(NPC.FISHING_SPOT, new core.Location(3101, 3092, 0));
  clickNpc(player, spot, 1);
  ticks(5);
  assert.equal(amount(player, ITEM.TUTORIAL_RAW_SHRIMPS), 0, "still fishing");
  ticks(1);
  assert.equal(amount(player, ITEM.TUTORIAL_RAW_SHRIMPS), 1);
  assert.equal(progress(player), 50);
  assert.match(dialogueTexts(player), /You manage to catch some shrimp\./);
});

test("after the skills menu the Survival Expert gives the axe and tinderbox, with the step", () => {
  const { player } = tutorialPlayer(60);
  const seen = talk(player, NPC.SURVIVAL_EXPERT);
  assert.equal(amount(player, ITEM.AXE), 1);
  assert.equal(amount(player, ITEM.TINDERBOX), 1);
  assert.equal(progress(player), 70);
  assert.ok(seen.some((text) => text.includes("gives you a <col=000080>bronze axe") || text.includes("gives you a bronze axe")), "shown as an item box");
});

test("a dropped axe is given back while cutting the tree is the step; only what's missing", () => {
  const { player, sent } = tutorialPlayer(70);
  player.getInventory().adds(ITEM.TINDERBOX, 1);
  talk(player, NPC.SURVIVAL_EXPERT);
  assert.equal(amount(player, ITEM.AXE), 1);
  assert.equal(amount(player, ITEM.TINDERBOX), 1);
  assert.ok(sent.messages.includes("The survival expert gives you a bronze axe."));
});

test("the mining instructor's pickaxe comes with the mining step, and is given back if lost", () => {
  const { player } = tutorialPlayer(260, 3081, 9504);
  talk(player, NPC.MINING_INSTRUCTOR);
  assert.equal(amount(player, ITEM.PICKAXE), 1);
  assert.equal(progress(player), 300);
  player.getInventory().deleteNumber(ITEM.PICKAXE, 1);
  talk(player, NPC.MINING_INSTRUCTOR);
  assert.equal(amount(player, ITEM.PICKAXE), 1);
});

/** Clicks an object and lets the island's own skilling finish. */
function useObject(player, objectId, x, y, wait = 8) {
  const at = new core.Location(x, y, 0);
  const object = new core.GameObject(objectId, at, 10, 0, null);
  PluginManager.emitObjectInteraction({ player, object, objectId, clickType: 1, location: at, handled: false });
  ticks(wait);
}

test("a net lost with the raw shrimps is given back while cooking them is the step", () => {
  const { player } = tutorialPlayer(90);
  player.getInventory().adds(ITEM.AXE, 1);
  player.getInventory().adds(ITEM.TINDERBOX, 1);
  player.getInventory().adds(ITEM.TUTORIAL_RAW_SHRIMPS, 1);
  talk(player, NPC.SURVIVAL_EXPERT);
  assert.equal(amount(player, ITEM.NET), 0, "no net while the shrimps are there to cook");
  player.getInventory().deleteNumber(ITEM.TUTORIAL_RAW_SHRIMPS, 1);
  talk(player, NPC.SURVIVAL_EXPERT);
  assert.equal(amount(player, ITEM.NET), 1);
  clickNpc(player, new NPCClass(NPC.FISHING_SPOT, new core.Location(3101, 3092, 0)), 1);
  ticks(8);
  assert.equal(amount(player, ITEM.TUTORIAL_RAW_SHRIMPS), 1);
  assert.equal(progress(player), 90);
});

test("a pickaxe lost after the ores, the bar or the dagger is given back, so the dagger can be made again", () => {
  const [TIN, COPPER, BAR, HAMMER] = [438, 436, 2349, 2347];
  const { TIN_ROCKS, COPPER_ROCKS, FURNACE_7 } = core.ObjectIdentifiers;
  // Smelting, a bar made, the anvil, the dagger, then on to the combat instructor until it is worn.
  for (const step of [320, 330, 340, 350, 360, 370, 390, 400, 405]) {
    const { player } = tutorialPlayer(step, 3081, 9504);
    talk(player, NPC.MINING_INSTRUCTOR);
    assert.equal(amount(player, ITEM.PICKAXE), 1, `the pickaxe at step ${step}`);
    useObject(player, TIN_ROCKS, 3077, 9504);
    useObject(player, COPPER_ROCKS, 3083, 9501);
    assert.deepEqual([TIN, COPPER].map((id) => amount(player, id)), [1, 1], `the ores at step ${step}`);
    useObject(player, FURNACE_7, 3079, 9496);
    assert.equal(amount(player, BAR), 1, `the bar at step ${step}`);
    talk(player, NPC.MINING_INSTRUCTOR);
    assert.equal(amount(player, HAMMER), 1, `the hammer at step ${step}`);
    assert.equal(amount(player, ITEM.PICKAXE), 1, "one pickaxe is enough");
    assert.ok(progress(player) >= step, "the step never goes back");
  }
});

test("Terrova's runes come with the Wind Strike step, and she tops them up", () => {
  const { player } = tutorialPlayer(640, 3141, 3088);
  talk(player, NPC.MAGIC_INSTRUCTOR);
  assert.ok(amount(player, ITEM.AIR) >= 5 && amount(player, ITEM.MIND) >= 5);
  assert.equal(progress(player), 650);
  player.getInventory().deleteNumber(ITEM.AIR, amount(player, ITEM.AIR));
  talk(player, NPC.MAGIC_INSTRUCTOR);
  assert.ok(amount(player, ITEM.AIR) >= 5);
});

test("a save from before the varp values migrates to the step its stage showed", () => {
  const { player } = tutorialPlayer(undefined);
  player.setAttribute(PROGRESS, undefined);
  player.setAttribute("tutorial.island.stage", 6); // the old SURVIVAL_INV
  talk(player, NPC.SURVIVAL_EXPERT); // anything that reads the progress migrates it
  assert.equal(progress(player), 30);
  assert.equal(player.getAttribute("tutorial.island.stage"), null);
});

test("the Ironman tutor's setup sets the mode after the PIN; off the island Adam only downgrades", () => {
  const { player, sent } = tutorialPlayer(671, 3132, 3085);
  PluginManager.emitCustomEvent("ironman:open-setup", { player, upgrades: true, handled: false });
  click(player, IRONMAN_SETUP_HARDCORE);
  assert.ok(sent.scripts.some((args) => String(args[1]).includes("set a PIN")), "the captured PIN confirmation");
  player.getEnteredAmountAction().execute(1);
  assert.notEqual(player.getAttribute("ironman:mode"), "hardcore", "Proceed waits for the new PIN");
  const first = player.getEnteredAmountAction();
  assert.ok(first, "the PIN keypad opens");
  first.execute(1357);
  ticks(1);
  const second = player.getEnteredAmountAction();
  assert.ok(second, "the keypad asks for the PIN again");
  second.execute(1357);
  assert.equal(player.getAttribute("ironman:mode"), "hardcore");
  assert.ok(String(player.getDialogueManager().getCurrent()?.getText?.()).includes("your new PIN is now in effect"));
  const pin = require("../plugins/interface/bankpin/Common.BankPin");
  assert.equal(pin.hasPin(player), true, "the new PIN is active at once");
  assert.equal(pin.hash(player, "1357"), pin.get(player, "hash"));
  const query = { player, mode: "none" };
  PluginManager.emitCustomEvent("ironman:mode", query);
  assert.equal(query.label, "Hardcore Ironman");

  // Adam (upgrades: false): Ironman is a downgrade from Hardcore and is allowed; back up is not.
  PluginManager.emitCustomEvent("ironman:open-setup", { player, upgrades: false, handled: false });
  click(player, IRONMAN_SETUP_IRONMAN);
  player.getEnteredAmountAction().execute(1);
  assert.equal(player.getAttribute("ironman:mode"), "ironman");
  PluginManager.emitCustomEvent("ironman:open-setup", { player, upgrades: false, handled: false });
  click(player, IRONMAN_SETUP_HARDCORE);
  assert.equal(player.getAttribute("ironman:mode"), "ironman");
  assert.ok(sent.messages.some((text) => text.includes("only switch your restrictions downwards")));
});

test("off the island a Group Ironman never becomes a solo Ironman at Adam's setup", () => {
  const { player, sent } = tutorialPlayer(1000, 3222, 3218);
  PluginManager.emitCustomEvent("ironman:set-mode", { player, mode: "group-hardcore", handled: false });
  PluginManager.emitCustomEvent("ironman:open-setup", { player, upgrades: false, handled: false });
  click(player, IRONMAN_SETUP_IRONMAN);
  assert.equal(player.getEnteredAmountAction?.() ?? null, null, "no confirmation popup");
  assert.equal(player.getAttribute("ironman:mode"), "group-hardcore");
  assert.ok(sent.messages.includes("A Group Ironman can never become a solo Ironman."));
});

test("Adam hands out the mode's armour", () => {
  const { player } = tutorialPlayer(1000, 3229, 3228);
  player.setAttribute("ironman:mode", "hardcore");
  const adam = new NPCClass(NPC.ADAM, new core.Location(3229, 3228, 0));
  clickNpc(player, adam, 3);
  for (const id of [20792, 20794, 20796]) assert.equal(amount(player, id), 1);
});

test("the step data is consistent: ordered values, real follow-up steps, captured hint range", () => {
  const data = require("../plugins/areas/data/tutorial-island.json");
  const values = data.steps.map((step) => step.value);
  assert.deepEqual(values, [...values].sort((a, b) => a - b), "steps are in progress order");
  assert.equal(new Set(values).size, values.length, "no duplicate values");
  for (const step of data.steps) {
    if (step.tabOpens !== undefined) assert.ok(values.includes(step.tabOpens), `${step.name}: tabOpens is a step`);
    if (step.hint !== undefined) assert.ok(step.hint >= 1 && step.hint <= 23, `${step.name}: hint picture 1-23`);
    if (step.text) assert.equal(step.text.length, 2, `${step.name}: title and body`);
  }
  const tutorialNpcs = new Set([3308, 8503, 3317, 3305, 3312, 3311, 3307, 3313, 3310, 3319, 3309, 3316]);
  for (const step of data.steps) {
    if (step.arrow?.npc !== undefined) assert.ok(tutorialNpcs.has(step.arrow.npc), `${step.name}: arrow NPC ${step.arrow.npc}`);
  }
});

test("new accounts answer the past-experience screen first; the answer picks the Magic Instructor's lines", () => {
  const { player } = tutorialPlayer(undefined, 3094, 3104);
  player.setAttribute(PROGRESS, undefined);
  PluginManager.emitPlayerLogin({ player, username: "tutorial", isNewAccount: true });
  assert.equal(progress(player), 1);
  click(player, (929 << 16) | 4, 3); // "I'm an experienced player."
  assert.equal(player.getAttribute("tutorial-island:experience"), "experienced");
  assert.equal(progress(player), 2);

  const ask = (text) => PluginManager.emitNpcDialogueCondition({ player, npcId: NPC.MAGIC_INSTRUCTOR, text });
  const BRAND_NEW = "If the player chose 'I am brand new! This is my first time here.' when talking to the Gielinor Guide and has not chosen to be an Ironman:";
  const RETURNING = "If the player chose 'I've played in the past, but not recently.' or 'I am an experienced player.' when talking to the Gielinor Guide:";
  assert.equal(ask(BRAND_NEW), false);
  assert.equal(ask(RETURNING), true, "experienced players are asked about Ironman");
  player.setAttribute("tutorial-island:experience", "new");
  assert.equal(ask(BRAND_NEW), true);
  assert.equal(ask(RETURNING), false);
});

test("the past-experience answer sets its option defaults, saved like a Settings click", () => {
  const answer = (slot) => {
    const { player, sent } = tutorialPlayer(undefined, 3094, 3104);
    player.setAttribute(PROGRESS, undefined);
    PluginManager.emitPlayerLogin({ player, username: "tutorial", isNewAccount: true });
    sent.varbits.clear();
    click(player, (929 << 16) | 4, slot);
    return { player, varbits: sent.varbits, saved: player.getAttribute("settings:values") ?? {} };
  };
  // Brand new (rsprox local 1001414 / 1001416): the quest list starts filtered and sorted.
  const fresh = answer(1);
  for (const [varbit, value] of [[9619, 2], [13772, 11], [13778, 1], [13779, 1]]) {
    assert.equal(fresh.varbits.get(varbit), value, `new: varbit ${varbit}`);
    assert.equal(fresh.saved[`varbit:${varbit}`], value, `new: varbit ${varbit} saved`);
  }
  assert.equal(fresh.varbits.has(6091), false, "new players keep the alchemy warning");
  // Experienced (a local Tutorial Island HCIM recording, tick 99): the new-player safeguards are turned off.
  const veteran = answer(3);
  for (const [varbit, value] of [[5411, 0], [10971, 0], [11519, 0], [6091, 150000], [624, 1], [2319, 1], [2320, 1], [3939, 1], [4180, 0]]) {
    assert.equal(veteran.varbits.get(varbit), value, `experienced: varbit ${varbit}`);
  }
  assert.equal(veteran.saved["varbit:6091"], 150000);
  assert.equal(veteran.player.getAttribute("accept-aid"), false);
  assert.equal(veteran.varbits.has(13772), false, "experienced players keep the plain quest list");
  // Returning isn't recorded: nothing changes.
  const returning = answer(2);
  assert.equal(returning.varbits.has(13772) || returning.varbits.has(6091) || returning.varbits.has(4180), false);
});

test("a new account skips welcome, sets its name, designs its character and finishes account setup before Past Experience", async t => {
  const fs = require("node:fs");
  const os = require("node:os");
  const nameScreen = require("./helpers/name-screen.cjs");
  const { DisplayNames } = require("../dist/game/entity/impl/player/DisplayNames");
  process.env[DisplayNames.FILE_ENV] = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tutorial-names-")), "display-names.json");
  DisplayNames.reset();
  // New on every world, whatever saves other tests left behind.
  t.mock.method(core.GameConstants.PLAYER_PERSISTENCE, "exists", () => false);
  const { player, sent } = tutorialPlayer(undefined, 3094, 3104);
  player.setAttribute(PROGRESS, undefined);
  const roots = [];
  const subs = [];
  let interfaceId = -1;
  const opened = [];
  const base = player.getPacketSender();
  const sender = new Proxy({}, {
    get: (_, key) => (...args) => {
      if (key === "sendRootInterface") roots.push(args[0]);
      if (key === "sendSubInterface") subs.push(args[1]);
      if (key === "sendInterface") { interfaceId = args[0]; opened.push(args[0]); }
      if (key === "sendInterfaceRemoval") {
        const closed = interfaceId;
        interfaceId = -1;
        if (closed > 0) PluginManager.emitCustomEvent("interface:closed", { player, interfaceId: closed });
      }
      base[key](...args);
      return sender;
    },
  });
  player.getPacketSender = () => sender;
  player.setInterfaceId = (id) => { interfaceId = id; opened.push(id); };
  player.getInterfaceId = () => interfaceId;

  PluginManager.emitPlayerLogin({ player, username: "tutorial", isNewAccount: true, isNewLoginAccount: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(roots, [], "no welcome screen (378)");
  // As captured (rsprox local 1002400 ticks 0-56): the display name screen comes first.
  assert.equal(interfaceId, 558, "the Set display name screen opens");
  PluginManager.emitPlayerProcess({ player });
  assert.ok(sent.scripts.some(([id, text]) => id === 1974 && String(text).includes("Setting your name")));
  assert.notEqual(interfaceId, 929, "the experience screen waits for the name");

  // Closed with no name set, it comes back, without the experience screen in between.
  opened.length = 0;
  sender.sendInterfaceRemoval();
  ticks(1);
  assert.equal(interfaceId, 558);
  assert.ok(!opened.includes(929), `no experience screen meanwhile: ${opened}`);

  sent.scripts.length = 0;
  player.getEnteredSyntaxAction().execute("Tutor Name");
  click(player, nameScreen.uid("look_up_name"));
  ticks(2);
  click(player, nameScreen.uid("set_name"));
  // Closed during Set name's two ticks: the name is set and the design follows, not a blank name screen.
  ticks(1);
  sender.sendInterfaceRemoval();
  ticks(2);
  assert.equal(player.getDisplayName(), "Tutor Name");
  assert.ok(subs.includes(679), "the character design opens");
  assert.equal(interfaceId, 679);
  assert.ok(!sent.messages.some((text) => text.includes("::mm")), "no ::mm hint");
  ticks(1);
  assert.ok(sent.scripts.some(([id, text]) => id === 1974 && String(text).includes("Setting your appearance")));
  assert.notEqual(interfaceId, 929, "the experience screen waits for the design");

  let held = true;
  const emit = PluginManager.emitCustomEvent;
  t.mock.method(PluginManager, "emitCustomEvent", (name, event) => {
    if (name === "account:creation-pending" && event.player === player && held) event.pending = true;
    return emit.call(PluginManager, name, event);
  });
  sender.sendInterfaceRemoval();
  ticks(1);
  assert.notEqual(interfaceId, 929, "account setup can defer Past Experience after appearance");
  held = false;
  PluginManager.emitCustomEvent("account:creation-complete", { player });
  ticks(1);
  assert.equal(interfaceId, 929);
  assert.ok(sent.scripts.some(([id, text]) => id === 1974 && String(text).includes("Past Experience")));
});

test("a newly built chatbox doesn't show the login messages over the step text", () => {
  const ALLOW_MES_OVERLAP = 10690;
  const { player, sent } = tutorialPlayer(30);
  PluginManager.emitPlayerProcess({ player }); // the UI goes up on a new gameframe
  assert.equal(sent.varbits.get(ALLOW_MES_OVERLAP), 0, "not while the chatbox loads");
  ticks(1);
  assert.equal(sent.varbits.get(ALLOW_MES_OVERLAP), 1, "messages show over the step from the next tick");
});

test("an existing player still gets the welcome screen", async () => {
  const { player } = tutorialPlayer(1000, 3222, 3218);
  const roots = [];
  const base = player.getPacketSender();
  player.getPacketSender = () => new Proxy({}, {
    get: (_, key) => (...args) => {
      if (key === "sendRootInterface") roots.push(args[0]);
      return base[key](...args);
    },
  });
  PluginManager.emitPlayerLogin({ player, username: "tutorial", isNewAccount: false });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(roots, [378]);
});

test("the Ironman tutor plays his own transcript (spawned as 7942, he talks as the 7941 he shows as)", () => {
  const { player } = tutorialPlayer(620, 3132, 3085);
  const seen = talk(player, 7941, 1, core.NpcDefinition.forId(7941));
  assert.match(seen[0] ?? "", /I'm Paul, the Ironman tutor/);
});

test("with the chef's flour and water in hand, the step highlights them instead of pointing at the chef", () => {
  const { player, sent } = tutorialPlayer(150, 3075, 3084);
  talk(player, 3305); // "before cooking the dough": he hands both over
  assert.equal(amount(player, 2516), 1);
  assert.equal(amount(player, 1929), 1);
  const highlighted = sent.scripts.filter(([id]) => id === 8461).map(([, item]) => item);
  assert.ok(highlighted.includes(2516) && highlighted.includes(1929));
  assert.ok(sent.scripts.some(([id, text]) => id === 1974 && String(text).includes("click on the flour in your inventory")));
});

test("a player who lost the bread dough gets flour and water from the chef again, and can bake", () => {
  const [FLOUR, WATER, DOUGH, BREAD] = [2516, 1929, 2307, 2309];
  const { player } = tutorialPlayer(160, 3075, 3084); // the dough is made, and gone
  talk(player, 3305);
  assert.deepEqual([FLOUR, WATER].map((id) => amount(player, id)), [1, 1]);
  assert.equal(progress(player), 160);
  const [used, on] = [FLOUR, WATER].map((id) => new core.Item(id, 1));
  PluginManager.emitItemOnItem({ player, usedItem: used, usedItemId: FLOUR, usedItemSlot: 0, usedWithItem: on, usedWithItemId: WATER, usedWithItemSlot: 1, handled: false });
  assert.deepEqual([FLOUR, WATER, DOUGH].map((id) => amount(player, id)), [0, 0, 1]);
  // With the dough in hand he recaps instead, and gives nothing.
  assert.match(talk(player, 3305, 1)[0], /Do you need something\?/);
  assert.deepEqual([FLOUR, WATER].map((id) => amount(player, id)), [0, 0]);
  const at = new core.Location(3075, 3081, 0);
  const range = new core.GameObject(core.ObjectIdentifiers.RANGE_5, at, 10, 0, null);
  PluginManager.emitObjectInteraction({ player, object: range, objectId: range.getId(), clickType: 1, location: at, handled: false });
  ticks(8);
  assert.deepEqual([DOUGH, BREAD].map((id) => amount(player, id)), [0, 1]);
  assert.equal(progress(player), 170);
});

test("the tutorial furnace smelts the bronze bar straight away, without the smelting menu", () => {
  const { player } = tutorialPlayer(320, 3078, 9496);
  player.getInventory().adds(438, 1); // tin ore
  player.getInventory().adds(436, 1); // copper ore
  const at = new core.Location(3078, 9495, 0);
  const object = new core.GameObject(core.ObjectIdentifiers.FURNACE_7, at, 10, 0, null);
  const event = { player, object, objectId: core.ObjectIdentifiers.FURNACE_7, clickType: 1, location: at, handled: false };
  PluginManager.emitObjectInteraction(event);
  assert.ok(event.handled, "the tutorial handles the furnace");
  ticks(3);
  assert.equal(amount(player, 2349), 1, "a bronze bar");
  assert.equal(progress(player), 330);
});

test("asking Adam for armour hands it over with his line", () => {
  const { player } = tutorialPlayer(1000, 3229, 3228);
  player.setAttribute("ironman:mode", "ultimate");
  PluginManager.emitCustomEvent("npc-dialogue:choice", { player, npcId: 311, option: "Have you any armour for me, please?" });
  for (const id of [12813, 12814, 12815]) assert.equal(amount(player, id), 1);
});

test("a tutorial door walks the player through and closes again; the step moves on", () => {
  const { player } = tutorialPlayer(10, 3097, 3107);
  const door = { player, objectId: 9398, location: new core.Location(3098, 3107, 0), handled: false };
  PluginManager.emitCustomEvent("door:toggle", door);
  assert.ok(door.handled, "the tutorial passes its own doors instead of opening them");
  ticks(4);
  assert.equal(player.getLocation().getX(), 3098, "through the doorway");
  assert.equal(progress(player), 20);
});

test("nothing on the island kills, and the Items Kept on Death screen calls it a safe area; off it the screen doesn't", () => {
  const openDeathScreen = require("./helpers/death-screen.cjs");
  const { player } = tutorialPlayer(420);
  assert.match(openDeathScreen(PluginManager, player).message, /^You're in a <col=ff0000>safe area<\/col>\./);
  player.setHitpoints(0);
  assert.ok(!player.isDyingReturn(), "no death began");
  assert.equal(player.getHitpoints(), 1);
  assert.equal(openDeathScreen(PluginManager, tutorialPlayer(1000, 3222, 3218).player).message, "");
});

test("the player can't walk away while fishing", () => {
  const { player } = tutorialPlayer(40, 3101, 3093);
  player.getInventory().adds(ITEM.NET, 1);
  clickNpc(player, new NPCClass(NPC.FISHING_SPOT, new core.Location(3101, 3092, 0)), 1);
  player.getMovementQueue().walkStep(1, 0);
  ticks(2);
  assert.equal(player.getLocation().getX(), 3101, "still at the pond");
  ticks(4);
  assert.equal(amount(player, ITEM.TUTORIAL_RAW_SHRIMPS), 1);
  assert.equal(player.getMovementQueue().blockMovement ?? false, false, "free to move again");
});

test("a door clicked from beside it (not in line with it) still walks out, not in and out", () => {
  // Inside the Gielinor Guide's house, diagonally next to the door (it's on the west edge of 3098,3107).
  const { player } = tutorialPlayer(10, 3097, 3106);
  PluginManager.emitCustomEvent("door:toggle", { player, objectId: 9398, location: new core.Location(3098, 3107, 0), handled: false });
  const visited = [];
  for (let i = 0; i < 4; i++) {
    ticks(1);
    visited.push(`${player.getLocation().getX()},${player.getLocation().getY()}`);
  }
  assert.equal(player.getLocation().getX(), 3098, "ends outside");
  assert.ok(!visited.slice(visited.indexOf("3098,3107") + 1).some((tile) => tile.startsWith("3097")), "never back inside");
});

test("only the player who clicked a door or gate passes it: the doorway stays blocked while its leaves are open", () => {
  const { passages } = require("../plugins/areas/data/tutorial-island.json");
  const SIDE = [[-1, 0], [0, 1], [1, 0], [0, -1]]; // the wall's side of its tile, by rotation
  const blocked = (a, b) => !core.RegionManager.canMove(a[0], a[1], b[0], b[1], 0, 1, 1, null);
  for (const passage of passages.doors) {
    const pairs = passage.closed.map((leaf) => {
      const [dx, dy] = SIDE[leaf.rotation];
      return [leaf.tile, [leaf.tile[0] + dx, leaf.tile[1] + dy]];
    });
    const shut = () => pairs.every(([own, across]) => blocked(own, across) && blocked(across, own));
    const [leaf] = passage.closed;
    const [own, across] = pairs[0];
    core.RegionManager.loadMapFiles(own[0], own[1]);
    const name = `${leaf.id} at ${leaf.tile}`;
    assert.ok(shut(), `${name} starts closed`);

    const { player } = tutorialPlayer(680, own[0], own[1]);
    PluginManager.emitCustomEvent("door:toggle", { player, objectId: leaf.id, location: new core.Location(own[0], own[1], 0), handled: false });
    const open = passage.open[0];
    const leafShown = () => core.MapObjects.get(open.id, new core.Location(open.tile[0], open.tile[1], 0), null) != null;
    assert.ok(leafShown(), `${name} shows its open leaf`);
    assert.ok(shut(), `${name} lets nobody else through while it is open`);
    ticks(1);
    assert.ok(shut(), `${name} lets nobody else through on the next tick`);
    ticks(4);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], across, `${name} walks the player through`);
    assert.ok(!leafShown(), `${name} closes again`);
    assert.ok(shut(), `${name} ends closed`);
    assert.ok(core.MapObjects.get(leaf.id, new core.Location(own[0], own[1], 0), null), `${name} is back`);
  }
});

test("every door and gate leaves the walls around it as they were, use after use", () => {
  const { passages } = require("../plugins/areas/data/tutorial-island.json");
  for (const passage of passages.doors) {
    const [leaf] = passage.closed;
    const [x, y] = leaf.tile;
    core.RegionManager.loadMapFiles(x, y);
    const clips = () => {
      const tiles = {};
      for (let dx = -4; dx <= 4; dx++) {
        for (let dy = -4; dy <= 4; dy++) tiles[`${x + dx},${y + dy}`] = core.RegionManager.getClipping(x + dx, y + dy, 0, null);
      }
      return tiles;
    };
    const shut = clips();
    for (let use = 0; use < 2; use++) {
      const { player } = tutorialPlayer(680, x, y);
      PluginManager.emitCustomEvent("door:toggle", { player, objectId: leaf.id, location: new core.Location(x, y, 0), handled: false });
      ticks(6);
      assert.deepEqual(clips(), shut, `${leaf.id} at ${leaf.tile}`);
    }
  }
});

test("the Wind Strike highlight is cleared once the spell is cast, as captured", () => {
  const { player, sent } = tutorialPlayer(640, 3141, 3088);
  const T = require("../plugins/areas/tutorialisland/Common.TutorialIsland");
  T.setProgress(player, 650);
  assert.ok(sent.scripts.some(([id, , , component]) => id === 8478 && component === ((218 << 16) | 11)), "Wind Strike highlighted");
  T.setProgress(player, 670);
  assert.ok(sent.scripts.some(([id, a, b]) => id === 8484 && a === 3 && b === 3), "ui_highlight_clear 3, 3");
});

test("the combat tab stays locked when a weapon is wielded, then opens (after the flash) at its step", () => {
  const { player } = tutorialPlayer(420, 3106, 9509);
  const calls = [];
  const base = player.getPacketSender();
  const sender = new Proxy({}, {
    get: (_, key) => (...args) => {
      calls.push([key, ...args]);
      base[key](...args);
      return sender;
    },
  });
  player.getPacketSender = () => sender;
  PluginManager.emitPlayerProcess({ player }); // the tutorial UI goes up: the combat tab is locked
  player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT] = new core.Item(1277, 1); // the bronze sword
  calls.length = 0;
  PluginManager.emitPlayerProcess({ player });
  assert.ok(calls.some(([key, uid]) => key === "closeSubInterface" && uid === ((161 << 16) | 76)), "closed again");

  calls.length = 0;
  require("../plugins/areas/tutorialisland/Common.TutorialIsland").setProgress(player, 430);
  const flash = calls.findIndex(([key, id, value]) => key === "sendVarbit" && id === 3756 && value === 1);
  const opened = calls.findIndex(([key, tab]) => key === "sendTabInterface" && tab === 0);
  assert.ok(flash >= 0 && opened > flash, "flash first, then the combat tab opens with its weapon interface");
});

test("arriving in Lumbridge clears the worn items completely: the weapon interface goes back to unarmed", () => {
  const { WeaponInterfaces } = require("../dist/game/content/combat/WeaponInterfaces");
  const { player } = tutorialPlayer(680, 3222, 3218); // the Home Teleport landed off the island
  const equipment = player.getEquipment();
  equipment.getItems()[core.Equipment.WEAPON_SLOT] = new core.Item(841, 1); // shortbow
  equipment.getItems()[core.Equipment.AMMUNITION_SLOT] = new core.Item(882, 47); // bronze arrows
  core.WeaponInterfaceManager.assign(player);
  assert.notEqual(player.getWeapon(), WeaponInterfaces.UNARMED, "the bow's interface while worn");

  PluginManager.emitPlayerProcess({ player });
  assert.equal(progress(player), 1000);
  assert.equal(equipment.getValidItems().length, 0, "nothing worn");
  assert.equal(player.getWeapon(), WeaponInterfaces.UNARMED, "fights unarmed, not with the bow");
});

test("arriving in Lumbridge gives the OSRS starter kit unless the world sets its own", (t) => {
  const BRONZE_AXE = 1351, SHORTBOW = 841, COINS = 995, ABYSSAL_WHIP = 4151;
  const { player: osrs } = tutorialPlayer(680, 3222, 3218);
  PluginManager.emitPlayerProcess({ player: osrs });
  assert.equal(amount(osrs, BRONZE_AXE), 1, "the captured kit by default");
  assert.equal(amount(osrs, SHORTBOW), 1);
  assert.equal(amount(osrs, 882), 25, "25 bronze arrows");

  let kit;
  const readConfig = PluginManager.getPluginConfig.bind(PluginManager);
  t.mock.method(PluginManager, "getPluginConfig", (key, fallback) => key === "TutorialIsland:starterKit" ? kit : readConfig(key, fallback));

  kit = [
    { id: ABYSSAL_WHIP }, { id: "coins", amount: 5000 }, { id: 99999999 }, { id: "NOT_AN_ITEM" }, { id: BRONZE_AXE, amount: 0 },
    { id: null }, { id: true }, { amount: 3 }, // not items 0 and 1
  ];
  const { player: custom } = tutorialPlayer(680, 3222, 3218);
  const warn = console.warn;
  console.warn = () => {};
  try { PluginManager.emitPlayerProcess({ player: custom }); } finally { console.warn = warn; }
  assert.equal(amount(custom, ABYSSAL_WHIP), 1, "amount defaults to 1");
  assert.equal(amount(custom, COINS), 5000, "an ItemIdentifiers name works too");
  assert.equal(amount(custom, BRONZE_AXE), 0, "nothing of the OSRS kit, and bad entries are skipped");
  assert.equal(custom.getInventory().getValidItems().length, 2);
  assert.equal(custom.getBank(0).getAmount(COINS), 25, "the bank coins are still given");

  kit = [{ id: ABYSSAL_WHIP, amount: 30 }];
  const { player: overflow } = tutorialPlayer(680, 3222, 3218);
  PluginManager.emitPlayerProcess({ player: overflow });
  assert.equal(amount(overflow, ABYSSAL_WHIP), 28, "a full inventory");
  assert.equal(overflow.getBank(0).getAmount(ABYSSAL_WHIP), 2, "the rest goes to the bank");

  const LOBSTER = 379, NOTED_LOBSTER = 380;
  kit = [...Array(28).fill({ id: ABYSSAL_WHIP }), { id: NOTED_LOBSTER, amount: 5 }];
  const { player: noted } = tutorialPlayer(680, 3222, 3218);
  PluginManager.emitPlayerProcess({ player: noted });
  assert.equal(noted.getBank(0).getAmount(LOBSTER), 5, "noted overflow is banked un-noted");
  assert.equal(noted.getBank(0).getAmount(NOTED_LOBSTER), 0, "the bank holds no notes");

  kit = [{ id: ABYSSAL_WHIP, amount: 30 }, { id: COINS, amount: 100 }];
  const { player: ultimate } = tutorialPlayer(680, 3222, 3218);
  ultimate.setUsername("tutorial-uim");
  ultimate.setAttribute("ironman:mode", "ultimate");
  PluginManager.emitPlayerProcess({ player: ultimate });
  const dropped = [...core.World.getItems().values()].filter((g) => g && !g.isPendingRemoval() && g.getOwner() === "tutorial-uim");
  assert.equal(ultimate.getBank(0).getAmount(ABYSSAL_WHIP), 0, "an Ultimate Ironman's overflow isn't banked");
  assert.equal(amount(ultimate, ABYSSAL_WHIP), 28);
  assert.deepEqual(dropped.map((g) => [g.getItem().getId(), g.getItem().getAmount()]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    [[COINS, 100 + 25], [ABYSSAL_WHIP + 1, 2]], "dropped at their feet as stacks: the whips noted, the coins with the tutorial's 25");
  for (const g of dropped) assert.ok(core.Location.isSameTile(g.getPosition(), ultimate.getLocation()), "where they arrived");
  for (const g of dropped) core.ItemOnGroundManager.deregister(g);

  kit = [...Array(28).fill({ id: ABYSSAL_WHIP }), { id: COINS, amount: 3000000000 }, { id: COINS, amount: 2147483647 }];
  const { player: huge } = tutorialPlayer(680, 3222, 3218);
  huge.setUsername("tutorial-uim-huge");
  huge.setAttribute("ironman:mode", "ultimate");
  console.warn = () => {};
  try { PluginManager.emitPlayerProcess({ player: huge }); } finally { console.warn = warn; }
  const hugeDrops = [...core.World.getItems().values()].filter((g) => g && !g.isPendingRemoval() && g.getOwner() === "tutorial-uim-huge");
  assert.deepEqual(hugeDrops.map((g) => [g.getItem().getId(), g.getItem().getAmount()]), [[COINS, 2147483647], [COINS, 25]],
    "an amount above the stack limit is skipped; the limit itself is allowed, and the tutorial's coins lie beside it");
  for (const g of hugeDrops) core.ItemOnGroundManager.deregister(g);

  kit = [];
  const { player: empty } = tutorialPlayer(680, 3222, 3218);
  PluginManager.emitPlayerProcess({ player: empty });
  assert.equal(empty.getInventory().getValidItems().length, 0, "an empty list gives nothing");
});

const WELCOME = "Welcome to Old School RuneScape.";
const tile = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];

/** Completes the tutorial after the Home Teleport landed, on a world that spawns at `spawn`. */
function completeWithSpawn(t, spawn, username) {
  const original = core.GameConstants.DEFAULT_LOCATION;
  t.after(() => { core.GameConstants.DEFAULT_LOCATION = original; });
  core.GameConstants.DEFAULT_LOCATION = new core.Location(...spawn);
  const { player, sent } = tutorialPlayer(680, 3222, 3218);
  player.setUsername(username);
  PluginManager.emitPlayerProcess({ player });
  assert.equal(progress(player), 1000);
  assert.equal(sent.varps.get(PROGRESS_VARP), 1000);
  assert.equal(amount(player, ITEM.AXE), 1, "the starter kit");
  assert.ok(sent.messages.includes(WELCOME), "the welcome line");
  return { player, sent };
}

test("a world that spawns outside Lumbridge finishes the tutorial there, without the Lumbridge box (#784)", (t) => {
  const { player } = completeWithSpawn(t, [3089, 3524, 0], "tutorial-edgeville");
  assert.deepEqual(tile(player), [3089, 3524, 0], "the world's spawn");
  assert.doesNotMatch(dialogueTexts(player), /Welcome to Lumbridge!/);
});

test("a world that spawns in Lumbridge finishes the tutorial with the Lumbridge box", (t) => {
  const { player } = completeWithSpawn(t, [3222, 3218, 0], "tutorial-lumbridge");
  assert.deepEqual(tile(player), [3222, 3218, 0]);
  assert.match(dialogueTexts(player), /^Welcome to Lumbridge!/);
});

test("a mode's own destination outside Lumbridge gets its own welcome line or none, never the Lumbridge box (#784)", (t) => {
  const T = require("../plugins/areas/tutorialisland/Common.TutorialIsland");
  let answer = null; // listeners can't be removed: only answers while this test runs
  t.after(() => { answer = null; });
  T.api.onCustomEvent("tutorial-island:destination", (request) => { if (answer) Object.assign(request, answer); });

  const location = { x: 2964, y: 3378, z: 0 }; // Falador
  answer = { location };
  const silent = completeWithSpawn(t, [3222, 3218, 0], "tutorial-falador");
  assert.deepEqual(tile(silent.player), [2964, 3378, 0]);
  assert.doesNotMatch(dialogueTexts(silent.player), /Welcome to Lumbridge!/);

  answer = { location, welcome: "Welcome to Falador!" };
  const greeted = completeWithSpawn(t, [3222, 3218, 0], "tutorial-falador-2");
  assert.deepEqual(tile(greeted.player), [2964, 3378, 0]);
  assert.ok(greeted.sent.messages.includes("Welcome to Falador!"), "the mode's welcome line");
  assert.doesNotMatch(dialogueTexts(greeted.player), /Welcome to Lumbridge!/);
});

test("a Group Ironman's rowboat ends the tutorial at The Node, before the Magic Instructor; others stay", () => {
  const { STEP } = require("../plugins/areas/tutorialisland/Common.TutorialIsland");
  const { player } = tutorialPlayer(STEP.MAGIC_TALK, 3133, 3089); // past the Ironman tutor
  PluginManager.emitCustomEvent("ironman:set-mode", { player, mode: "group", handled: false });
  const leave = { player, handled: false };
  PluginManager.emitCustomEvent("tutorial-island:leave", leave);
  assert.equal(leave.handled, true);
  assert.equal(progress(player), STEP.COMPLETED, "Learning the Ropes is done");
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3095, 3039], "The Node, not Lumbridge");

  const { player: done } = tutorialPlayer(STEP.COMPLETED, 3095, 3039);
  const again = { player: done, handled: false };
  PluginManager.emitCustomEvent("tutorial-island:leave", again);
  assert.equal(again.handled, false, "off the tutorial already: the boat itself takes them");
});

test("skipping the island as an Ironman opens the setup with every mode, then ends it; declining does not", () => {
  const Leave = require("../plugins/areas/tutorialisland/Leave.TutorialIsland");
  const { STEP } = require("../plugins/areas/tutorialisland/Common.TutorialIsland");
  const IRONMAN_SETUP = 890;

  const { player } = tutorialPlayer(STEP.GIELINOR_TALK, 3094, 3104);
  Leave.finishSkip(player, true);
  ticks(2);
  assert.equal(progress(player), STEP.GIELINOR_TALK, "the setup comes first: the welcome box and quest scroll would close it");
  chooseModeWithPin(player, IRONMAN_SETUP_HARDCORE);
  assert.equal(player.getAttribute("ironman:mode"), "hardcore", "an upgrade is allowed, as on the island");
  ticks(2);
  assert.equal(progress(player), STEP.GIELINOR_TALK, "the mode-updated statement is still up");
  player.getDialogueManager().reset();
  ticks(2);
  assert.equal(progress(player), STEP.COMPLETED, "the tutorial ends once the chatbox is free");

  const { player: closed, sent: closedSent } = tutorialPlayer(STEP.GIELINOR_TALK, 3094, 3104);
  Leave.finishSkip(closed, true);
  ticks(2);
  PluginManager.emitCustomEvent("interface:closed", { player: closed, interfaceId: IRONMAN_SETUP });
  ticks(2);
  assert.equal(progress(closed), STEP.COMPLETED, "closing the setup without a choice still ends the skip");
  assert.equal(closed.getAttribute("ironman:mode") ?? "none", "none");
  // Learning the Ropes completes at 671 on the same varp: it must not leave it there.
  assert.equal(closedSent.varps.get(PROGRESS_VARP), STEP.COMPLETED, "the tutorial varp ends at 1000");

  // A reconnect keeps the unanswered choice and waits for the welcome screen's Play button.
  const { player: dropped } = tutorialPlayer(STEP.GIELINOR_TALK, 3094, 3104);
  Leave.finishSkip(dropped, true);
  ticks(2);
  const { player: resumed, sent: resumedSent } = tutorialPlayer(STEP.GIELINOR_TALK, 3094, 3104);
  resumed.setAttribute(Leave.SKIP_PENDING_ATTRIBUTE, dropped.getAttribute(Leave.SKIP_PENDING_ATTRIBUTE));
  Leave.onLogin({ player: resumed, isNewAccount: false });
  PluginManager.emitCustomEvent("welcome-screen:shown", { player: resumed });
  ticks(2);
  assert.equal(resumedSent.varps.has(263), false, "setup waits for the gameframe");
  PluginManager.emitCustomEvent("gameframe:ready", { player: resumed });
  ticks(2);
  assert.equal(resumedSent.varps.has(263), true, "the next login recovers the setup");
  assert.equal(progress(resumed), STEP.GIELINOR_TALK);
  chooseModeWithPin(resumed, IRONMAN_SETUP_HARDCORE);
  assert.equal(resumed.getAttribute("ironman:mode"), "hardcore");
  const { player: finished, sent: finishedSent } = tutorialPlayer(STEP.GIELINOR_TALK, 3094, 3104);
  finished.setAttribute(Leave.SKIP_PENDING_ATTRIBUTE, resumed.getAttribute(Leave.SKIP_PENDING_ATTRIBUTE));
  finished.setAttribute("ironman:mode", resumed.getAttribute("ironman:mode"));
  Leave.onLogin({ player: finished, isNewAccount: false });
  ticks(3);
  assert.equal(finishedSent.varps.has(263), false, "a confirmed choice never opens the setup again");
  assert.equal(progress(finished), STEP.COMPLETED);
  assert.equal(finished.getAttribute(Leave.SKIP_PENDING_ATTRIBUTE), null);

  const { player: declined } = tutorialPlayer(STEP.GIELINOR_TALK, 3094, 3104);
  Leave.finishSkip(declined, false);
  ticks(2);
  assert.equal(progress(declined), STEP.COMPLETED);
  click(declined, IRONMAN_SETUP_HARDCORE);
  assert.notEqual(declined.getAttribute("ironman:mode"), "hardcore", "no setup was opened");
});

test("continuing the 'new PIN is now in effect' message shows the setup again (rsprox 241/900087, ticks 857-862)", () => {
  const { player, sent } = tutorialPlayer(671, 3132, 3085);
  PluginManager.emitCustomEvent("ironman:open-setup", { player, upgrades: true, handled: false });
  chooseModeWithPin(player, IRONMAN_SETUP_HARDCORE, "2468");
  assert.equal(player.getAttribute("ironman:mode"), "hardcore");
  assert.ok(dialogueTexts(player).includes("your new PIN is now in effect"));
  const before = sent.interfaces.length;
  player.getDialogueManager().advance();
  assert.equal(player.getDialogueManager().isActive(), false, "the message box is gone");
  assert.equal(sent.interfaces.at(-1), 890, "the setup is shown again");
  assert.ok(sent.interfaces.slice(before).includes(890));
  click(player, IRONMAN_SETUP_HARDCORE);
  assert.ok(sent.messages.includes("Your mode is already Hardcore Ironman."), "the reopened setup still answers");
  // Still the island's setup: an upgrade from Hardcore is allowed, now without asking for a PIN.
  click(player, (890 << 16) | 23);
  assert.ok(player.getEnteredAmountAction(), "Ultimate asks for confirmation");
  player.getEnteredAmountAction().execute(1);
  assert.equal(player.getAttribute("ironman:mode"), "ultimate");
  assert.ok(!dialogueTexts(player).includes("new PIN"), "no PIN asked the second time");
});

/** Talk to the Ironman tutor and pick "I'd like to change my Ironman mode." until the setup opens. */
async function openTutorSetup(player, sent) {
  const npc = new NPCClass(7941, player.getLocation().clone());
  const at = npc.getLocation();
  const definition = core.NpcDefinition.forId(7941);
  assert.ok(PluginManager.emitNpcInteraction({ player, npc, npcId: 7941, npcIndex: 1, clickType: 1, location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false, definition }));
  const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
  const dialogues = player.getDialogueManager();
  for (let i = 0; i < 40 && !sent.interfaces.includes(890); i++) {
    const menu = MultiChatboxPrompt.getPending(player);
    if (menu) {
      // The first menu only offers to tell about Ironman; that branch leads to the change.
      const change = menu.options.findIndex((text) => String(text).includes("change my Ironman mode"));
      const pick = change >= 0 ? change : menu.options.findIndex((text) => String(text).includes("Tell me about Ironman"));
      assert.ok(pick >= 0, `the menu leads to the change: ${menu.options.join(" | ")}`);
      // The native option resume (chatmenu 219:1, sub = the option), as at tick 795.
      MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: pick + 1 });
      continue;
    }
    if (!dialogues.getCurrent()) break;
    dialogues.advance();
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(sent.interfaces.includes(890), "the tutor opens the setup");
}

const TUTOR_LAST_LINE = "Make sure you've got your Ironman settings all sorted";

test("closing the Ironman tutor's setup plays his closing line, also after the PIN message reopens it (rsprox 241/900087, tick 864)", async () => {
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const { player, sent } = tutorialPlayer(620, 3132, 3085);
  await openTutorSetup(player, sent);
  assert.ok(!dialogueTexts(player).includes(TUTOR_LAST_LINE), "not while the setup is up");
  PluginManager.emitCustomEvent("interface:closed", { player, interfaceId: 890 });
  await flush();
  assert.ok(dialogueTexts(player).includes(TUTOR_LAST_LINE), "closing the setup plays his next line");

  const { player: chooser, sent: chooserSent } = tutorialPlayer(620, 3132, 3085);
  await openTutorSetup(chooser, chooserSent);
  chooseModeWithPin(chooser, IRONMAN_SETUP_HARDCORE, "2468");
  await flush();
  assert.ok(dialogueTexts(chooser).includes("your new PIN is now in effect"), "the choice's message, not his line");
  chooser.getDialogueManager().advance();
  assert.equal(chooserSent.interfaces.at(-1), 890, "the setup is shown again");
  await flush();
  assert.equal(chooser.getDialogueManager().getCurrent?.() ?? null, null, "nothing said while it is up");
  PluginManager.emitCustomEvent("interface:closed", { player: chooser, interfaceId: 890 });
  await flush();
  assert.ok(dialogueTexts(chooser).includes(TUTOR_LAST_LINE), "closing the reopened setup plays his line");
});

test("a setup requester waiting for the close gets no second setup after the PIN message", () => {
  const { player, sent } = tutorialPlayer(671, 3132, 3085);
  let closed = 0;
  PluginManager.emitCustomEvent("ironman:open-setup", { player, upgrades: true, handled: false, onClosed: () => closed++ });
  chooseModeWithPin(player, IRONMAN_SETUP_IRONMAN, "2468");
  assert.equal(closed, 1, "the requester was told once the choice finished");
  const before = sent.interfaces.length;
  player.getDialogueManager().advance();
  assert.equal(sent.interfaces.slice(before).includes(890), false);
  assert.equal(closed, 1);
});

test("cancelling the keypad, a mismatched PIN or closing it leaves the setup choice unset", async () => {
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const { player, sent } = tutorialPlayer(671, 3132, 3085);
  PluginManager.emitCustomEvent("ironman:open-setup", { player, upgrades: true, handled: false });
  click(player, IRONMAN_SETUP_HARDCORE);
  player.getEnteredAmountAction().execute(1);
  player.getEnteredAmountAction().execute(12345); // Exit on the keypad
  await flush();
  assert.equal(player.getAttribute("ironman:mode") ?? "none", "none");
  assert.equal(require("../plugins/interface/bankpin/Common.BankPin").hasPin(player), false);
  assert.equal(sent.interfaces.at(-1), 890, "the setup comes back after Exit");
  assert.equal(player.getDialogueManager().getCurrent?.() ?? null, null, "no mode-updated statement");

  click(player, IRONMAN_SETUP_HARDCORE);
  player.getEnteredAmountAction().execute(1);
  player.getEnteredAmountAction().execute(1357);
  ticks(1);
  player.getEnteredAmountAction().execute(2468);
  await flush();
  assert.equal(player.getAttribute("ironman:mode") ?? "none", "none");
  assert.equal(require("../plugins/interface/bankpin/Common.BankPin").hasPin(player), false);
  assert.ok(sent.messages.includes("Those numbers did not match. Your PIN has not been set."));
  assert.equal(sent.interfaces.at(-1), 890, "the setup comes back after a mismatch");

  click(player, IRONMAN_SETUP_HARDCORE);
  player.getEnteredAmountAction().execute(1);
  PluginManager.emitCustomEvent("interface:closed", { player, interfaceId: 213 });
  await flush();
  assert.equal(player.getAttribute("ironman:mode") ?? "none", "none");
  assert.equal(sent.interfaces.at(-1), 890, "the setup comes back after closing the keypad");
});

test("the setup's None button leaves Ironman mode, after its own confirmation", () => {
  const IRONMAN_SETUP_NONE = (890 << 16) | 21;
  const { player, sent } = tutorialPlayer(1000, 3229, 3228);
  player.setAttribute("ironman:mode", "hardcore");
  PluginManager.emitCustomEvent("ironman:open-setup", { player, upgrades: false, handled: false });
  click(player, IRONMAN_SETUP_NONE);
  assert.ok(sent.scripts.some((args) => String(args[1]).includes("stop being<br>a <col=ffb83f>Hardcore Ironman")));
  player.getEnteredAmountAction().execute(1);
  assert.equal(player.getAttribute("ironman:mode"), null);
  const query = { player };
  PluginManager.emitCustomEvent("ironman:mode", query);
  assert.equal(query.mode, "none");
});

// The booth topped the first bank tab back up to 25 coins on every click (and the starter kit again), so coins moved
// to another tab or withdrawn came back. The tutorial's 25 coins are given once.
test("the tutorial bank booth gives its 25 coins once, however often it is clicked", () => {
  const { player } = tutorialPlayer(510, 3122, 3123);
  const at = new core.Location(3122, 3124, 0);
  const booth = () => {
    const object = new core.GameObject(core.ObjectIdentifiers.BANK_BOOTH_7, at, 10, 0, null);
    PluginManager.emitObjectInteraction({ player, object, objectId: core.ObjectIdentifiers.BANK_BOOTH_7, clickType: 1, location: at, handled: false });
  };
  const coinsEverywhere = () => [...Array(10).keys()].reduce((sum, tab) => sum + (player.getBank(tab)?.getAmount(core.ItemIdentifiers.COINS) ?? 0), 0)
    + amount(player, core.ItemIdentifiers.COINS);
  booth();
  assert.equal(player.getBank(0).getAmount(core.ItemIdentifiers.COINS), 25, "the tutorial's 25 coins");
  // Moved out of the first tab (withdrawn), then the booth again.
  player.getBank(0).delete(core.ItemIdentifiers.COINS, 25);
  player.getInventory().adds(core.ItemIdentifiers.COINS, 25);
  booth();
  booth();
  assert.equal(coinsEverywhere(), 25, "no more coins from clicking again");
});

// The Wiki has the coins banked for everyone; an Ultimate Ironman could never take them out.
test("an Ultimate Ironman gets the tutorial's 25 coins in hand on arrival, whenever they chose the mode", () => {
  const at = new core.Location(3122, 3124, 0);
  const booth = (player) => {
    const object = new core.GameObject(core.ObjectIdentifiers.BANK_BOOTH_7, at, 10, 0, null);
    PluginManager.emitObjectInteraction({ player, object, objectId: core.ObjectIdentifiers.BANK_BOOTH_7, clickType: 1, location: at, handled: false });
  };
  const { COINS } = core.ItemIdentifiers;
  const banked = (player) => player.getBanks().reduce((sum, bank) => sum + (bank?.getAmount(COINS) ?? 0), 0);
  const ultimate = (player) => player.setAttribute("ironman:mode", "ultimate");
  const ways = {
    "without the booth": ultimate,
    "after the booth": (player) => { booth(player); assert.equal(banked(player), 25); ultimate(player); },
    "after dragging the booth's coins to a tab of their own": (player) => {
      booth(player);
      core.Bank.moveToTab(player, 0, COINS, 1);
      assert.deepEqual([player.getBank(0).getAmount(COINS), player.getBank(1).getAmount(COINS)], [0, 25]);
      ultimate(player);
    },
    "before the booth": (player) => { ultimate(player); booth(player); booth(player); assert.equal(banked(player), 0); },
  };
  const arrive = (play) => {
    const { player, sent } = tutorialPlayer(510, 3122, 3123);
    play(player);
    player.setAttribute(PROGRESS, 680);
    player.setLocation(new core.Location(3222, 3218, 0));
    PluginManager.emitPlayerProcess({ player });
    assert.equal(progress(player), 1000);
    return { inHand: amount(player, COINS), banked: banked(player) };
  };
  for (const [when, play] of Object.entries(ways)) {
    assert.deepEqual(arrive(play), { inHand: 25, banked: 0 }, when);
  }
  assert.deepEqual(arrive(booth), { inHand: 0, banked: 25 }, "anyone else");
});

test("a new league or Grid Master character never starts the tutorial", () => {
  for (const profile of ["league", "gridmaster"]) {
    const { player } = tutorialPlayer(undefined, 3222, 3218);
    player.setProfile(profile);
    PluginManager.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true });
    assert.equal(player.getAttribute(PROGRESS), undefined, profile);
    const at = player.getLocation();
    assert.ok(!(at.getX() >= 3072 && at.getX() <= 3135 && at.getY() >= 3064 && at.getY() <= 3135), `${profile} is not moved to the island`);
  }
});

// OSRS starts every new account on Tutorial Island and has Lumbridge as the first respawn point.
test("the shipped world.json runs Tutorial Island and spawns in Lumbridge", () => {
  const { resolvePluginEnabled } = require("../dist/plugins/PluginManager");
  const shipped = JSON.parse(require("node:fs").readFileSync(path.join(ROOT, "data/definitions/world.json"), "utf8"));
  const { switches, defaultEnabled } = PluginManager.parsePluginSwitches(shipped);
  const plugin = require("../plugins/areas/TutorialIsland.plugin");
  assert.equal(resolvePluginEnabled(switches, defaultEnabled, plugin.name, "TutorialIsland", plugin.enabled), true, "the island is on");
  assert.deepEqual(shipped.spawn, { x: 3222, y: 3218, z: 0 }, "Lumbridge, where the tutorial's Home Teleport lands");
});

test("a test account's onboarding skip ends an unstarted tutorial at the world's spawn, with nothing", () => {
  const T = require("../plugins/areas/tutorialisland/Common.TutorialIsland");
  const { STEP } = T;
  const spawn = core.GameConstants.DEFAULT_LOCATION;
  const completed = [];
  T.api.onCustomEvent("tutorial:completed", ({ player: who }) => completed.push(who));
  const items = (player) => player.getInventory().getItems().filter((item) => item && item.getId() > 0).length;

  // A new account, as the login leaves it: on the island at the past-experience screen.
  const { player, sent } = tutorialPlayer(undefined, spawn.getX(), spawn.getY());
  PluginManager.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true });
  assert.equal(progress(player), STEP.PAST_EXPERIENCE);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3094, 3104], "the login starts on the island");
  PluginManager.emitCustomEvent("account:skip-onboarding", { player });
  assert.equal(T.isActive(player), false, "not doing the island");
  assert.equal(progress(player) ?? null, null, "no progress, as on a world without the island");
  assert.equal(sent.varps.get(PROGRESS_VARP), 0, "the client's tutorial varp is back to unstarted");
  assert.equal(Number(player.getAttribute("quest.points")) || 0, 0, "Learning the Ropes is not completed: no quest point");
  assert.ok(!sent.messages.some((line) => /completed a quest/i.test(String(line))), "nor announced");
  assert.equal(completed.includes(player), true, "tutorial:completed is heard (the spellbook filter, a Hardcore world's arrival)");
  assert.ok(player.getLocation().equals(spawn), `at the world's spawn: ${player.getLocation()}`);
  assert.equal(items(player), 0, "no starter kit");
  assert.equal(player.getDialogueManager().isActive(), false, "no welcome box");
  sent.messages.length = 0;
  PluginManager.emitCanTeleport(player);
  assert.ok(!sent.messages.includes("You can't leave Tutorial Island yet."), "teleports are theirs again");

  // The Gielinor Guide's first talk not had yet: still unstarted.
  const { player: answered } = tutorialPlayer(STEP.GIELINOR_TALK, 3094, 3104);
  PluginManager.emitCustomEvent("account:skip-onboarding", { player: answered });
  assert.equal(T.isActive(answered), false);
  assert.ok(answered.getLocation().equals(spawn));

  // Past it, the account is doing the island: a later test login leaves it where it is.
  const { player: started } = tutorialPlayer(30);
  started.getInventory().adds(ITEM.NET, 1);
  PluginManager.emitCustomEvent("account:skip-onboarding", { player: started });
  assert.equal(progress(started), 30);
  assert.deepEqual([started.getLocation().getX(), started.getLocation().getY()], [3102, 3095]);
  assert.equal(amount(started, ITEM.NET), 1);

  // A finished account is not moved.
  const { player: done } = tutorialPlayer(STEP.COMPLETED, 3200, 3200);
  PluginManager.emitCustomEvent("account:skip-onboarding", { player: done });
  assert.deepEqual([done.getLocation().getX(), done.getLocation().getY()], [3200, 3200]);
});

test("the Magic Instructor's leaving talk shows the captured Adventurer Jon box and moves on to 680 on its last line", () => {
  const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
  const { player } = tutorialPlayer(671, 3141, 3088);
  player.setAttribute("tutorial-island:experience", "new");
  const npc = new NPCClass(NPC.MAGIC_INSTRUCTOR, player.getLocation().clone());
  const at = npc.getLocation();
  assert.ok(PluginManager.emitNpcInteraction({ player, npc, npcId: NPC.MAGIC_INSTRUCTOR, npcIndex: 1, clickType: 1, location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false }));
  const dialogues = player.getDialogueManager();
  const seen = [];
  let chose = false;
  for (let i = 0; i < 20; i++) {
    if (!dialogues.isActive()) {
      if (chose) break;
      // "Do you want to go to the mainland?": Yes.
      assert.ok(MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: 1 }));
      assert.equal(progress(player), 671, "choosing Yes. alone doesn't move the step on");
      chose = true;
      continue;
    }
    seen.push(dialogueTexts(player));
    if (/Excellent, I think that covers everything/.test(dialogueTexts(player))) assert.equal(progress(player), 671);
    dialogues.advance();
  }
  assert.ok(seen.some((text) => /look out for Adventurer Jon, he can be found outside of the Sheared Ram pub/.test(text)), seen.join(" | "));
  assert.equal(progress(player), 680);
});

test("a returning player who already chose an Ironman mode moves on to 680 at the Magic Instructor's Yes.", () => {
  const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
  const { player } = tutorialPlayer(671, 3141, 3088);
  player.setAttribute("tutorial-island:experience", "experienced");
  player.setAttribute("ironman:mode", "ironman");
  const npc = new NPCClass(NPC.MAGIC_INSTRUCTOR, player.getLocation().clone());
  const at = npc.getLocation();
  assert.ok(PluginManager.emitNpcInteraction({ player, npc, npcId: NPC.MAGIC_INSTRUCTOR, npcIndex: 1, clickType: 1, location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false }));
  const dialogues = player.getDialogueManager();
  const seen = [];
  let chose = false;
  for (let i = 0; i < 20; i++) {
    if (!dialogues.isActive()) {
      if (chose) break;
      assert.ok(MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: 1 }));
      chose = true;
      continue;
    }
    seen.push(dialogueTexts(player));
    dialogues.advance();
  }
  assert.ok(!seen.some((text) => /Were you planning to become an Ironman/.test(text)), "the Paul clause skips the Ironman question");
  assert.equal(progress(player), 680);
});
