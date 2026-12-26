// Run after `yarn build`: node --test tests/item-use-nothing-interesting.test.cjs
// What the game says when an item used on an NPC, a player or an item on the floor does nothing, and that it says nothing more
// when the use did something. A whole world: every plugin loaded, real Players, the native client packets and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("item-use-nothing-interesting");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { questNamed } = require("../plugins/quests/QuestRuntime");

const HOME = [3222, 3218, 0];
const INVENTORY_WIDGET = 149 << 16;
const NOTHING = "engine: Nothing interesting happens.";
/** Whether that line came, on any channel. */
const saysNothing = ({ messages }) => messages.some((line) => line.endsWith("Nothing interesting happens."));
const FULL_STACK = 2147483647;
const BEAVER_PET = 12181;
const WATSON = 6585; // the spawned parent; the player sees 7303 or 7304
const plain = (text) => String([text].flat().join(" ")).replace(/<br>/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

let core, I, N;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { at = HOME, items = [], stages = {}, attributes = {} } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`lines${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  for (const [key, value] of Object.entries(attributes)) p.setAttribute(key, value);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  // A line on another channel than the game's has the channel before it. Not the copy that a page of talk leaves in the chat history.
  const messages = [];
  const { GAME, MESBOX, DIALOGUE } = core.ChatType;
  const channelName = (type) => Object.keys(core.ChatType).find((name) => core.ChatType[name] === type)?.toLowerCase() ?? type;
  const note = (type, text) => { if (![MESBOX, DIALOGUE].includes(type)) messages.push(`${type === GAME ? "" : `${channelName(type)}: `}${plain(text)}`); };
  const sender = p.getPacketSender();
  const { sendMessage, sendTypedMessage } = sender;
  sender.sendMessage = (text) => { note(GAME, text); return sendMessage.call(sender, text); };
  sender.sendTypedMessage = (type, text, from) => { note(type, text); return sendTypedMessage.call(sender, type, text, from); };
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  for (const [name, stage] of Object.entries(stages)) questNamed(name).setStage(p, stage);
  const pack = p.getInventory();
  items.forEach(([id, amount = 1, meta], slot) => pack.setItem(slot, new core.Item(id, amount, meta)));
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
  messages.length = 0;
  const f = {
    p, messages, ticks,
    held: (id) => pack.getAmount(id),
    pack: () => pack.getItems().filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]),
    fill: () => { while (!pack.isFull()) pack.adds(I.LOGS, 1); },
    /** `packets` in one tick, then the world runs `count` ticks. */
    async send(packets, count = 1) { await connection.dispatch([packets].flat()); ticks(count); },
    use(slot, target) {
      const shared = { widgetId: INVENTORY_WIDGET, targetIndex: target.getIndex(), itemId: pack.getItems()[slot].getId(), slot };
      return { type: target.isPlayer() ? "item_on_player" : "item_on_npc", ...shared };
    },
    useOnFloor(slot, floorItem) {
      const at = floorItem.getPosition(), [x, y] = [at.getX(), at.getY()];
      return { type: "item_on_ground", itemId: pack.getItems()[slot].getId(), slot, widgetId: INVENTORY_WIDGET, groundItemId: floorItem.getItem().getId(), x, y };
    },
    at: () => [p.getLocation().getX(), p.getLocation().getY()],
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

/** An item of the player's on the floor, or one of nobody's that all can see. */
function floorAt(t, { p }, id, at, { unowned = false } = {}) {
  const tile = new core.Location(...at), lying = new core.Item(id, 1);
  const item = unowned ? core.ItemOnGroundManager.register(new core.ItemOnGround(core.GroundItemState.SEEN_BY_EVERYONE, undefined, tile, lying, false, -1, null))
    : core.ItemOnGroundManager.registerLocation(p, lying, tile);
  t.after(() => { if (core.World.getItems().includes(item)) core.ItemOnGroundManager.deregister(item); });
  return item;
}

test("an item that does nothing on an NPC or a player says so once, and nothing is used up", async (t) => {
  const f = actor(t, { items: [[I.LOGS], [I.COINS, FULL_STACK]] });
  const other = actor(t, { at: [3224, 3218, 0] });
  const hans = npcAt(t, N.HANS, [3222, 3220, 0]);
  const pack = f.pack();
  for (const target of [hans, other.p]) {
    for (const slot of [0, 1]) {
      f.messages.length = 0;
      await f.send(f.use(slot, target), 6);
      assert.deepEqual(f.messages, [NOTHING]);
    }
  }
  assert.deepEqual(f.pack(), pack);
  assert.deepEqual(other.messages, [], "the other player reads nothing");
});

test("the NPCs recorded with the game's line answer on its channel, once, and all others on the engine's", async (t) => {
  const f = actor(t, { items: [[I.LOGS]] });
  const pack = f.pack();
  const answers = async (id) => {
    const npc = npcAt(t, id, [3222, 3220, 0]);
    f.messages.length = 0;
    await f.send(f.use(0, npc), 6);
    core.World.getNpcs().remove(npc);
    return [npc.getCurrentDefinition(f.p).getName(), ...f.messages];
  };
  const game = "Nothing interesting happens.";
  for (const [id, name] of [
    [N.DUKE_SUCELLUS_4, "Duke Sucellus"], [N.APPRENTICE_FELIX, "Apprentice Felix"], [N.GHAST, "Ghast"], [BEAVER_PET, "Beaver"],
    [WATSON, "Watson"], [N.KRAGEN, "Kragen"], [N.MARISI, "Marisi"], [N.FALO_THE_BARD, "Falo the Bard"], [N.WEAVE, "Weave"],
  ]) assert.deepEqual(await answers(id), [name, game]);
  // The same kind of NPC without a recording, and three recorded with the engine's (revision 241). Doric: rsprox.com
  // 387b0757f46c45e29ae209dbb689dc90 tick 947; Sir Vyvin: 59b9a591b952437e98783e98c154aecb tick 2826 (both Deadman world 345);
  // Brother Cedric: 29dea3267cbf4eecba1aada91edf2acd tick 904 (normal world 662).
  for (const [id, name] of [[N.ELSTAN, "Elstan"], [N.DORIC, "Doric"], [N.SIR_VYVIN, "Sir Vyvin"], [N.BROTHER_CEDRIC, "Brother Cedric"]]) {
    assert.deepEqual(await answers(id), [name, NOTHING]);
  }
  assert.deepEqual(f.pack(), pack);
});

test("Nature Spirit: a filled pouch still makes a ghast visible, and an item it has no use for gets the line", async (t) => {
  const f = actor(t, { items: [[I.DRUID_POUCH_2, 3], [I.LOGS]], stages: { "Nature Spirit": 90 } });
  const ghast = npcAt(t, N.GHAST, [3222, 3220, 0]);
  t.after(() => { for (const npc of [...core.World.getNpcs()]) if (npc?.getId() === N.GHAST_2) core.World.getNpcs().remove(npc); });
  await f.send(f.use(1, ghast), 6);
  assert.deepEqual(f.messages, ["Nothing interesting happens."], "logs");
  f.messages.length = 0;
  await f.send(f.use(0, ghast), 6);
  assert.equal(saysNothing(f), false, `the pouch: ${f.messages}`);
  assert.ok(f.messages.includes("The druid pouch makes the Ghast visible."), String(f.messages));
  assert.equal(f.held(I.DRUID_POUCH_2), 2);
});

test("a use that never arrives says nothing", async (t) => {
  const ways = {
    "a step elsewhere": (f) => f.send({ type: "move", worldX: 3222, worldY: 3214, modifierFlags: 0, run: false }, 0),
    "the item is gone": (f) => f.p.getInventory().deleteAtSlot(0, 1),
    "one just like it is in its slot": (f) => f.send({ type: "inventory_move", from: 0, to: 1 }, 0),
    "the player died": (f) => f.p.setHitpoints(0),
    "a teleport": (f) => f.p.moveTo(new core.Location(3208, 3220, 2)),
    "the NPC left": (f, hans) => core.World.getNpcs().remove(hans),
  };
  for (const onPlayer of [false, true]) {
    for (const [name, leave] of Object.entries(ways)) {
      if (onPlayer && name === "the NPC left") continue;
      const f = actor(t, { items: [[I.LOGS], [I.LOGS]] });
      const target = onPlayer ? actor(t, { at: [3222, 3225, 0] }).p : npcAt(t, N.HANS, [3222, 3225, 0]);
      await f.send(f.use(0, target), 1);
      assert.ok(f.p.getMovementQueue().size() > 0, `${name}: still on the way`);
      await leave(f, target);
      f.ticks(8);
      assert.equal(saysNothing(f), false, `${name}, ${onPlayer ? "a player" : "an NPC"}`);
    }
  }
});

test("an item used on one on the floor: the player walks there, turns to it and reads once that nothing happens", async (t) => {
  const f = actor(t, { items: [[I.LOGS]] });
  const pot = floorAt(t, f, I.POT, [3222, 3214, 0]);
  const click = f.useOnFloor(0, pot);
  await f.send(click, 1);
  assert.notDeepEqual(f.at(), [3222, 3214]);
  assert.deepEqual(f.messages, [], "nothing before the player is there");
  f.ticks(6);
  assert.deepEqual([f.at(), f.messages.splice(0)], [[3222, 3214], [NOTHING]]);
  const facing = f.p.getPositionToFace();
  assert.deepEqual([facing.getX(), facing.getY()], [3222, 3214]);
  assert.deepEqual([f.pack(), core.ItemOnGroundManager.exists(pot)], [[[I.LOGS, 1]], true]);
  // Bull bones have no Take, and can still be used on.
  const bones = floorAt(t, f, I.BULL_BONES, [3222, 3214, 0]);
  await f.send(f.useOnFloor(0, bones), 1);
  assert.deepEqual(f.messages, [NOTHING], "already on its tile");
});

test("a use on a floor item that never arrives says nothing", async (t) => {
  const ways = {
    "a step elsewhere": (f) => f.send({ type: "move", worldX: 3222, worldY: 3222, modifierFlags: 0, run: false }, 0),
    "the item is gone": (f) => f.p.getInventory().deleteAtSlot(0, 1),
    "one just like it is in its slot": (f) => f.send({ type: "inventory_move", from: 0, to: 1 }, 0),
    "the floor item is gone": (f, pot) => core.ItemOnGroundManager.deregister(pot),
    "it is gone and another lies there": (f, pot) => { floorAt(t, f, I.POT, [3222, 3211, 0]); core.ItemOnGroundManager.deregister(pot); },
    "the player died": (f) => f.p.setHitpoints(0),
    "a teleport": (f) => f.p.moveTo(new core.Location(3208, 3220, 2)),
  };
  for (const [name, leave] of Object.entries(ways)) {
    const f = actor(t, { items: [[I.LOGS], [I.LOGS]] });
    const pot = floorAt(t, f, I.POT, [3222, 3211, 0]);
    await f.send(f.useOnFloor(0, pot), 1);
    assert.ok(f.p.getMovementQueue().size() > 0, `${name}: still on the way`);
    await leave(f, pot);
    f.ticks(10);
    assert.equal(saysNothing(f), false, name);
  }
  const f = actor(t, { items: [[I.LOGS]] });
  const pot = floorAt(t, f, I.POT, HOME);
  await f.send({ ...f.useOnFloor(0, pot), groundItemId: I.JUG }, 2);
  assert.deepEqual(f.messages, [], "no such item there");
});

test("a use on a floor item is for the one that was clicked, not for one that comes to lie on it", async (t) => {
  for (const [name, used, id, at, { stages, done }] of [
    ["water on the cog", I.BUCKET_OF_WATER, I.BLACK_COG, [3222, 3214, 0], { stages: { "Clock Tower": 1 }, done: (f) => f.read() }],
    ["a tinderbox on logs", I.TINDERBOX, I.LOGS, [3221, 3214, 0], { done: (f) => f.ticks(12) }],
    ["a tinderbox on dynamite", I.TINDERBOX, CacheDefinitions.getObjId("lovakengj_dynamite_poison"), [3223, 3214, 0], { done: (f) => f.ticks(12) }],
  ]) {
    const f = actor(t, { items: [[used]], stages });
    f.p.getSkillManager().setMaxLevels(core.Skill.FIREMAKING, 99, false).setCurrentLevels(core.Skill.FIREMAKING, 99, false);
    // Nobody's, as a spawn is; the player's own comes second, which a click on both would choose.
    const clicked = floorAt(t, f, id, at, { unowned: true });
    await f.send(f.useOnFloor(0, clicked), 1);
    assert.notDeepEqual(f.at(), at.slice(0, 2), `${name}: still on the way`);
    const own = floorAt(t, f, id, at);
    f.ticks(4);
    await done(f);
    const lying = core.World.getItems().filter((item) => [clicked, own].includes(item) && !item.isPendingRemoval());
    assert.deepEqual([lying.length, lying[0] === own], [1, true], name);
  }
});

test("a use that does something on a floor item has no second line", async (t) => {
  const camper = actor(t, { items: [[I.TINDERBOX]] });
  camper.p.getSkillManager().setMaxLevels(core.Skill.FIREMAKING, 1, false).setCurrentLevels(core.Skill.FIREMAKING, 1, false);
  await camper.send(camper.useOnFloor(0, floorAt(t, camper, I.YEW_LOGS, [3222, 3215, 0])), 5);
  assert.deepEqual([camper.at(), camper.messages.splice(0)], [[3222, 3215], ["You need a Firemaking level of 60 to burn Yew logs."]]);
  await camper.send(camper.useOnFloor(0, floorAt(t, camper, I.LOGS, [3222, 3216, 0])), 2);
  assert.deepEqual(camper.messages, ["spam: You attempt to light the logs."]);

  // Clock Tower: water on the red-hot cog is the quest's; once the cog is cool it does nothing.
  const cog = (f) => floorAt(t, f, I.BLACK_COG, [3222, 3215, 0]);
  for (const [stages, attributes, line] of [
    [{}, {}, "You must speak to Brother Kojo to begin this quest."],
    [{ "Clock Tower": 1 }, { "quest.clock_tower.bits": 1 }, NOTHING],
  ]) {
    const early = actor(t, { items: [[I.BUCKET_OF_WATER]], stages, attributes });
    await early.send(early.useOnFloor(0, cog(early)), 5);
    assert.deepEqual([early.messages, early.pack()], [[line], [[I.BUCKET_OF_WATER, 1]]]);
  }
  const helper = actor(t, { items: [[I.BUCKET_OF_WATER]], stages: { "Clock Tower": 1 } });
  await helper.send(helper.useOnFloor(0, cog(helper)), 1);
  assert.equal(helper.page(), undefined, "not from where the player stood");
  helper.ticks(4);
  assert.equal(helper.page(), "You pour water over the cog. It quickly cools down enough to take.");
  assert.deepEqual([helper.at(), saysNothing(helper)], [[3222, 3215], false]);

  // Zogre Flesh Eaters: Sithik's tea stands on his drawers, so the potion goes in from the tile beside them.
  const guest = actor(t, { at: [2590, 3104, 1], items: [[I.STRANGE_POTION]], stages: { "Zogre Flesh Eaters": 4 } });
  await guest.send(guest.useOnFloor(0, floorAt(t, guest, I.CUP_OF_TEA_8, [2593, 3103, 1])), 5);
  assert.deepEqual([guest.at(), guest.page(), guest.messages, guest.held(I.STRANGE_POTION)],
    [[2592, 3103], "You pour some of the potion into the cup. Zavistic said it may take some time to have an effect.", [], 0]);
});

test("an NPC that wants an item only at one point of a quest says at every other that nothing happens", async (t) => {
  const npcNamed = (name) => Object.values(N).find((id) => Number.isInteger(id) && core.NpcDefinition.forId(id)?.getName?.() === name);
  const NEXT_TO_HOME = [3223, 3218, 0], COTHON = [[1745, 3135, 0], [1746, 3135, 0]], BROAV_TILE = [[2518, 3247, 0], [2518, 3248, 0]];
  const BROAV = 13518, DIRTY_SHIRT = 29521, WORKMAN = 3628, AFFLICTED = 1293, GUARD_DOG = 14236, UPASS_BOULDER = 4543;
  const straw = Object.values(I).find((id) => CacheDefinitions.getItem(id)?.name === "Farmer's strawhat");
  // [what, NPC, item, { quest stages, attributes, places, `first`: use one like it before }]
  for (const [name, npcId, item, { stages, attributes, places = [HOME, NEXT_TO_HOME], first = false, meta } = {}] of [
    ["Pentyn before his cage is open", N.PENTYN, I.LOGS],
    ["Pentyn once he has eaten", N.PENTYN, I.BREAD, { stages: { "Enakhra's Lament": 14 }, first: true }],
    ["My Arm before the farming", N.MY_ARM, I.LOGS, { stages: { "My Arm's Big Adventure": 40 } }],
    ["Burntmeat, the fake man too late", N.BURNTMEAT, I.FAKE_MAN, { stages: { "Eadgar's Ruse": 110 } }],
    ["the crew, the sails given back", npcNamed("Trader Crewmember"), I.SAILS, { stages: { "Ethically Acquired Antiquities": 38 }, places: COTHON }],
    ["the guard dog, a second bone", GUARD_DOG, I.BONES, { stages: { "The Final Dawn": 15 }, first: true }],
    ["Frodi at full approval", N.FISHERMAN_FRODI, I.RAW_LOBSTER, { stages: { "Throne of Miscellania": 90 }, attributes: { "throne-of-miscellania:approval": 127 } }],
    ["a workman before the expert's letter", WORKMAN, I.INVITATION_LETTER],
    ["an afflicted villager before the diary", AFFLICTED, I.SERUM_207_4_],
    ["the broav, the trail found", BROAV, DIRTY_SHIRT, { attributes: { "while-guthix-sleeps:broav-trail": 1 }, places: BROAV_TILE }],
    ["the boulder of the Underground Pass, not there yet", UPASS_BOULDER, I.PIECE_OF_RAILING],
    ["Farmer Gricoller, a hat of a preset", npcNamed("Farmer Gricoller"), straw, { meta: { [core.Item.PRESET_META]: true } }],
  ]) {
    assert.ok(npcId > 0 && item > 0, name);
    const f = actor(t, { at: places[0], items: first ? [[item, 1, meta], [item, 1, meta]] : [[item, 1, meta]], stages, attributes });
    const npc = npcAt(t, npcId, places[1]);
    npc.setOwner(f.p);
    if (first) {
      await f.send(f.use(1, npc), 3);
      assert.equal(saysNothing(f), false, `${name}: the first one`);
      assert.equal(f.held(item), 1, `${name}: the first one is taken`);
      await f.read();
      f.messages.length = 0;
    }
    const pack = f.pack();
    await f.send(f.use(f.p.getInventory().getSlotForItemId(item), npc), 3);
    assert.deepEqual([f.messages, f.page(), f.pack()], [[NOTHING], undefined, pack], name);
  }
});

test("Tindel Marchant asks for his fee when a rusty weapon is used on him without 100 coins", async (t) => {
  const TINDEL = 1358;
  for (const [weapon, coins, expected] of [
    [I.RUSTY_SWORD, 0, "Sorry my friend, but you don't seem to have enough money to cover my fee!"],
    [I.RUSTY_SCIMITAR, 99, "Sorry my friend, but you don't seem to have enough money to cover my fee!"],
    [I.RUSTY_SWORD, 100, null],
  ]) {
    const f = actor(t, { items: coins ? [[weapon], [I.COINS, coins]] : [[weapon]] });
    const pack = f.pack();
    await f.send(f.use(0, npcAt(t, TINDEL, [3223, 3218, 0])), 3);
    if (expected) assert.deepEqual([f.messages, f.page(), f.pack()], [[], expected, pack]);
    else assert.deepEqual([f.held(weapon), saysNothing(f)], [0, false]);
  }
});

test("Scorpion Catcher: the cage used on a scorpion has its own line and no second one", async (t) => {
  for (const [stage, cage, line, after] of [
    [1, "SCORPION_CAGE", "You do not know where this scorpion belongs.", "SCORPION_CAGE"],
    [2, "SCORPION_CAGE_2", "You've already caught this scorpion.", "SCORPION_CAGE_2"],
    [2, "SCORPION_CAGE", "You catch a scorpion!", "SCORPION_CAGE_2"],
  ]) {
    const f = actor(t, { items: [[I[cage]]], stages: { "Scorpion Catcher": stage } });
    await f.send(f.use(0, npcAt(t, N.KHARID_SCORPION, [3223, 3218, 0])), 3);
    assert.deepEqual(f.messages, [line]);
    assert.deepEqual(f.pack(), [[I[after], 1]]);
  }
});

test("Big Chompy Bird Hunting: filled bellows on a toad say their own line, or start without one", async (t) => {
  const TOAD = [2596, 2962, 0], BY_TOAD = [2597, 2962, 0];
  const hunter = (...more) => actor(t, { at: BY_TOAD, items: [[I.OGRE_BELLOWS_3_], ...more], stages: { "Big Chompy Bird Hunting": 20 } });
  const full = hunter();
  full.fill();
  await full.send(full.use(0, npcAt(t, N.SWAMP_TOAD, TOAD)), 2);
  assert.deepEqual(full.messages, ["You need an empty inventory slot for the bloated toad."]);

  const fighting = hunter();
  t.mock.method(core.CombatFactory, "inCombat", (who) => who === fighting.p);
  await fighting.send(fighting.use(0, npcAt(t, N.SWAMP_TOAD, TOAD)), 2);
  assert.deepEqual(fighting.messages, ["You can't inflate a toad while in combat."]);

  const catching = hunter();
  const toad = npcAt(t, N.SWAMP_TOAD, TOAD);
  await catching.send(catching.use(0, toad), 1);
  // A second click while the first toad fills up.
  await catching.send(catching.use(0, toad), 12);
  assert.equal(saysNothing(catching), false, catching.messages.join(" / "));
  assert.equal(catching.held(I.BLOATED_TOAD), 1);
});

test("a fishing explosive on the kraken's whirlpool says it is thrown, on a surfaced kraken once that nothing happens", async (t) => {
  const f = actor(t, { items: [[I.FISHING_EXPLOSIVE], [I.FISHING_EXPLOSIVE_2]] });
  const pool = npcAt(t, N.WHIRLPOOL_2, [3222, 3222, 0]);
  // The line of the 110 recorded throws (237/1150, 237/1151, Leagues VI), and never NOTHING.
  const thrown = ["You throw the fishing explosive into the whirlpool..."];
  await f.send(f.use(0, pool), 1);
  assert.deepEqual([f.held(I.FISHING_EXPLOSIVE), f.messages], [0, thrown], "thrown");
  await f.send(f.use(1, pool), 1);
  assert.deepEqual([f.held(I.FISHING_EXPLOSIVE_2), f.messages], [1, thrown], "one throw at a time, and no second line");

  const second = actor(t, { items: [[I.FISHING_EXPLOSIVE]] });
  await second.send(second.use(0, npcAt(t, N.KRAKEN, [3222, 3222, 0])), 2);
  assert.deepEqual([second.held(I.FISHING_EXPLOSIVE), second.messages], [1, [NOTHING]]);
});

test("The Heart of Darkness: a bandage on Itzla in the second trial heals him without a line", async (t) => {
  const BANDAGES = 29884, STAIRS = { id: 54369, x: 1635, y: 3221 };
  const f = actor(t, { at: [1638, 3221, 0], stages: { "The Heart of Darkness": 36 } });
  await f.send({ type: "object_option", ...STAIRS, clickType: 1 }, 12);
  f.p.getInventory().setItem(0, new core.Item(BANDAGES));
  const itzla = [...core.World.getNpcs()].find((npc) => npc?.isRegistered() && npc.getPrivateArea() === f.p.getPrivateArea()
    && npc.getDefinition().getName() === "Prince Itzla Arkan");
  itzla.setHitpoints(20);
  f.messages.length = 0;
  await f.send(f.use(0, itzla), 6);
  assert.deepEqual([f.messages, f.held(BANDAGES)], [[], 0]);
  assert.ok(itzla.getHitpoints() > 20, "healed");
});

test("a bond used on a player: a refusal is the only line", async (t) => {
  const f = actor(t, { items: [[I.OLD_SCHOOL_BOND], [I.OLD_SCHOOL_BOND_UNTRADEABLE_]] });
  const other = actor(t, { at: [3223, 3218, 0] });
  other.fill();
  await f.send(f.use(1, other.p), 2);
  assert.deepEqual(f.messages.splice(0), ["You cannot donate an untradeable bond."]);
  await f.send(f.use(0, other.p), 2);
  assert.deepEqual(f.messages.splice(0), [`${other.p.getDisplayName()} does not have enough inventory space.`]);
  assert.deepEqual(f.pack(), [[I.OLD_SCHOOL_BOND, 1], [I.OLD_SCHOOL_BOND_UNTRADEABLE_, 1]]);
});
