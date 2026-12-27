// Run after `yarn build`: node --test tests/slayer-helmet-customise.test.cjs
// Laidee Gnonock and Ghommal give a plain Slayer helmet the TzTok (elite), Vampyric (master) or TzKal (grandmaster)
// look (Wiki, Transcript:Laidee Gnonock; the three helmets' pages). Real engine: every plugin loaded, a real Player who
// clicks the NPC, picks the options and continues the lines, and the generated transcript.
// A TzKal helmet shown to TzHaar-Ket-Keh then boosts in the Inferno and the Fight Cave without a task (Wiki, Tzkal
// slayer helmet (i)).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("slayer-helmet-looks");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PacketSender } = require("../dist/net/packet/PacketSender");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const TILE = [2860, 3542];
const ELITE = [1, 2, 3, 4];
const MASTER = [...ELITE, 5];
const GRANDMASTER = [...MASTER, 6];
const TALK = ["I'm here to talk about Combat Achievements.", "I'd like you to customize my Slayer helmet."];
const NO_HELMET = "You don't appear to have any regular Slayer Helmets in your inventory.";
const OTHER_ITEM = "What do you expect me to do with this?";

let core, I, Progress, Tasks, next = 300;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
  Tasks = [...require("../plugins/achievements/combatachievements/Data.CombatAchievements").tasks().values()];
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...TILE);
});

const LOOKS = [["jad", 4, "Elite"], ["verzik", 5, "Master"], ["zuk", 6, "Grandmaster"]];
const LOOK_FORMS = ["slayer_helm", "slayer_helm_i", "sw_slayer_helm_i", "pvpa_slayer_helm_i"];
const wearRefusal = (tier) => `You need to have completed the ${tier} tier of Combat Achievement rewards to use this item.`;
const REVERTED = "As you were no longer eligible to wear your helm, it was reverted to its default state.";
const objId = (name) => core.CacheDefinitions.getObjId(name);

/** Every task up to `tier` done, and no other: its points and no more. */
function finish(p, tier) {
  Progress.reset(p);
  for (const task of Tasks) if (task.tier <= tier) Progress.complete(p, task, { silent: true });
}

/** A player who has claimed these tiers' rewards, with the points for `reached` (as claimed, unless given). */
function actor(t, claimed, items, reached = claimed.at(-1) ?? 0) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername(`helmet${p.getIndex()}`); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  p.setLocation(new core.Location(...TILE, 0));
  p.needsPlacement = false;
  finish(p, reached);
  p.setAttribute("combat-achievements:claimed", claimed);
  const connection = new ClientConnection(channel);
  connection.player = p;
  for (const item of items) p.getInventory().add(item instanceof core.Item ? item : new core.Item(item, 1), false);
  return { p, connection };
}

function doorman(t, name = "Laidee Gnonock") {
  const id = name === "Ghommal" ? core.NpcIdentifiers.GHOMMAL_3 : core.NpcIdentifiers.LAIDEE_GNONOCK;
  const npc = core.NPC.create(id, new core.Location(TILE[0], TILE[1] + 1, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

function click(f, npc) {
  const event = { player: f.p, npc, npcId: npc.getId(), definition: npc.getCurrentDefinition(f.p), clickType: 1, handled: false };
  PM.emitBeforeNpcInteraction?.(event);
  assert.equal(PM.emitNpcInteraction(event), true);
}

function use(f, npc, slot) {
  const item = f.p.getInventory().getItems()[slot];
  return PM.emitItemOnNpc({ player: f.p, target: npc, definition: npc.getCurrentDefinition(f.p), npcId: npc.getContentId(f.p),
    targetIndex: npc.getIndex(), interfaceId: 149 << 16, item, itemId: item.getId(), slot, handled: false });
}

const carried = (f) => f.p.getInventory().getItems().filter((item) => item && item.getId() > 0).map((item) => item.getId());

/** Continues the conversation to its end, picking `picks` in turn; what was said, and each menu's options. `at` runs as a menu opens. */
async function play(f, picks, at = {}) {
  const said = [], menus = [], left = [...picks];
  for (let i = 0; i < 40; i++) {
    const menu = core.MultiChatboxPrompt.getPending(f.p);
    const line = f.p.getDialogueManager().getCurrent();
    if (!menu && !line) return { said, menus };
    let choice = null;
    if (menu) {
      at[menus.length]?.();
      menus.push([...menu.options]);
      const wanted = left.shift();
      choice = menu.options.indexOf(wanted) + 1;
      assert.ok(choice > 0, `"${wanted}" is offered: ${JSON.stringify(menu.options)}`);
    } else {
      const raw = line.getText?.();
      said.push({ text: (Array.isArray(raw) ? raw.join(" ") : String(raw ?? "")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(), items: carried(f) });
    }
    const group = f.p.getPacketSender().getChatboxGroupId();
    const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
    f.connection.processTurnPackets();
  }
  throw new Error(`the talk goes on: ${JSON.stringify({ said, menus })}`);
}

const lastLine = (talk) => talk.said.at(-1).text;

test("talking to Laidee: each claimed tier's look goes on the first plain helmet carried, plain or imbued", async (t) => {
  const laidee = doorman(t);
  const forms = ["slayer_helm", "slayer_helm_i", "sw_slayer_helm_i", "pvpa_slayer_helm_i"];
  for (const [look, colour] of [["TzTok-Jad", "jad"], ["Verzik Vitur", "verzik"], ["TzKal-Zuk", "zuk"]]) {
    for (const form of forms) {
      const f = actor(t, GRANDMASTER, [I.COINS, objId(form), objId("slayer_helm")]);
      click(f, laidee);
      const talk = await play(f, [...TALK, look]);
      assert.deepEqual(talk.menus.at(-1), ["TzTok-Jad", "Verzik Vitur", "TzKal-Zuk", "I have to go."]);
      assert.equal(lastLine(talk), "There you go.", `${form}, ${look}`);
      const made = objId(`${form}_${colour}`);
      assert.ok(made > 0);
      assert.deepEqual(talk.said.at(-1).items, [I.COINS, made, objId("slayer_helm")], "as the line opens");
      assert.deepEqual(carried(f), [I.COINS, made, objId("slayer_helm")], "once");
    }
  }
});

test("the option comes with the elite rewards, and a look with its own tier's", async (t) => {
  const laidee = doorman(t);
  for (const [claimed, looks] of [[ELITE, ["TzTok-Jad"]], [MASTER, ["TzTok-Jad", "Verzik Vitur"]]]) {
    const f = actor(t, claimed, [I.SLAYER_HELMET]);
    click(f, laidee);
    const talk = await play(f, [...TALK, "I have to go."]);
    assert.deepEqual(talk.menus.at(-1), [...looks, "I have to go."]);
    assert.deepEqual(carried(f), [I.SLAYER_HELMET]);
  }
  const f = actor(t, [1, 2, 3], [I.SLAYER_HELMET]);
  click(f, laidee);
  const talk = await play(f, [TALK[0], "I have to go."]);
  assert.deepEqual(talk.menus.at(-1), ["Could you explain what they are?", "Could I reclaim some rewards?", "I have to go."],
    "not with the hard tier's, and no tier to claim when none is waiting");
});

test("Ghommal offers it too in his Combat Achievements talk, but not the grandmaster look", async (t) => {
  const ghommal = doorman(t, "Ghommal");
  const f = actor(t, GRANDMASTER, [I.SLAYER_HELMET_I_]);
  click(f, ghommal);
  const talk = await play(f, [...TALK, "Verzik Vitur"]);
  assert.deepEqual(talk.menus.slice(-2), [
    ["Could you explain what they are?", TALK[1], "I have to go."],
    ["TzTok-Jad", "Verzik Vitur", "I have to go."],
  ]);
  assert.deepEqual(talk.said.slice(-2).map(({ text }) => text), [TALK[1], "There you go."]);
  assert.deepEqual(carried(f), [objId("slayer_helm_i_verzik")]);

  const leaving = actor(t, ELITE, [I.SLAYER_HELMET]);
  click(leaving, ghommal);
  assert.equal(lastLine(await play(leaving, [...TALK, "I have to go."])), "I have to go.");
  const hard = actor(t, [1, 2, 3], [I.SLAYER_HELMET]);
  click(hard, ghommal);
  assert.deepEqual((await play(hard, [TALK[0], "I have to go."])).menus.at(-1), ["Could you explain what they are?", "I have to go."]);
});

test("without a plain helmet he says so, a coloured one included", async (t) => {
  const laidee = doorman(t);
  for (const items of [[], [objId("slayer_helm_black")], [objId("slayer_helm_i_jad")]]) {
    const f = actor(t, GRANDMASTER, items);
    click(f, laidee);
    assert.equal(lastLine(await play(f, [...TALK, "Verzik Vitur"])), NO_HELMET);
    assert.deepEqual(carried(f), items);
  }
});

test("a helmet used on Laidee or Ghommal is the one that changes, and keeps its Nightmare Zone mark", async (t) => {
  for (const [name, look, colour] of [["Laidee Gnonock", "TzKal-Zuk", "zuk"], ["Ghommal", "Verzik Vitur", "verzik"]]) {
    const npc = doorman(t, name);
    const marked = new core.Item(I.SLAYER_HELMET_I_, 1, { "slayer-helmet:nmz-imbued": true });
    const f = actor(t, GRANDMASTER, [I.SLAYER_HELMET, marked]);
    assert.equal(use(f, npc, 1), true);
    const talk = await play(f, [look]);
    assert.deepEqual(talk.said.map(({ text }) => text), ["Could you customise one of my Slayer Helmets?", "There you go."]);
    const looks = ["TzTok-Jad", "Verzik Vitur", "TzKal-Zuk"].slice(0, name === "Ghommal" ? 2 : 3);
    assert.deepEqual(talk.menus, [[...looks, "I have to go."]]);
    assert.deepEqual(carried(f), [I.SLAYER_HELMET, objId(`slayer_helm_i_${colour}`)]);
    assert.equal(f.p.getInventory().getItems()[1].getMeta()?.["slayer-helmet:nmz-imbued"], true);
  }
});

test("anything else used on them, and a helmet with no look to offer, gets their other line", async (t) => {
  for (const name of ["Laidee Gnonock", "Ghommal"]) {
    const npc = doorman(t, name);
    for (const [claimed, item] of [[GRANDMASTER, I.LOBSTER], [GRANDMASTER, objId("slayer_helm_jad")], [[1, 2, 3], I.SLAYER_HELMET]]) {
      const f = actor(t, claimed, [item]);
      assert.equal(use(f, npc, 0), true);
      assert.deepEqual((await play(f, [])).said.map(({ text }) => text), [OTHER_ITEM]);
      assert.deepEqual(carried(f), [item]);
    }
  }
});

/** Uses the helmet in the first slot on `npc` and continues to the menu of looks. */
async function useToMenu(f, npc) {
  assert.equal(use(f, npc, 0), true);
  assert.ok(npc.getInteractingMobile() === f.p, "he turns to the player");
  while (!core.MultiChatboxPrompt.getPending(f.p)) {
    assert.ok(f.p.getDialogueManager().getCurrent(), "he is talking");
    const group = f.p.getPacketSender().getChatboxGroupId();
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
    f.connection.processTurnPackets();
  }
}

test("a used helmet that is gone by the pick is not swapped for another; one only moved still changes", async (t) => {
  const laidee = doorman(t);
  const gone = actor(t, GRANDMASTER, [I.SLAYER_HELMET, I.SLAYER_HELMET]);
  await useToMenu(gone, laidee);
  gone.p.getInventory().deleteAtSlot(0, 1);
  await play(gone, ["TzKal-Zuk"]);
  assert.deepEqual(carried(gone), [I.SLAYER_HELMET]);

  const moved = actor(t, GRANDMASTER, [I.SLAYER_HELMET_I_, I.SLAYER_HELMET]);
  await useToMenu(moved, laidee);
  await moved.connection.dispatch([{ type: "inventory_move", from: 0, to: 5 }]);
  moved.connection.processTurnPackets();
  assert.equal(moved.p.getInventory().getItems()[5].getId(), I.SLAYER_HELMET_I_, "it moved");
  assert.equal(lastLine(await play(moved, ["TzKal-Zuk"])), "There you go.");
  assert.deepEqual(carried(moved), [I.SLAYER_HELMET, objId("slayer_helm_i_zuk")]);
});

test("a look picked once the two are no longer together changes nothing", async (t) => {
  for (const name of ["Laidee Gnonock", "Ghommal"]) {
    for (const part of [
      (f, npc) => core.World.getNpcs().remove(npc),
      (f, npc) => npc.setHitpoints(0),
      (f) => f.p.setHitpoints(0),
      (f) => {
        f.p.moveTo(new core.Location(TILE[0], TILE[1] - 20, 0));
        f.p.needsPlacement = false; // as after the next tick
      },
    ]) {
      const usedOn = doorman(t, name);
      const f = actor(t, GRANDMASTER, [I.SLAYER_HELMET]);
      await useToMenu(f, usedOn);
      part(f, usedOn);
      assert.deepEqual((await play(f, ["Verzik Vitur"])).said, [], `${name}: ${part}`);
      assert.deepEqual(carried(f), [I.SLAYER_HELMET], `${name}: ${part}`);

      const talkedTo = doorman(t, name);
      const g = actor(t, GRANDMASTER, [I.SLAYER_HELMET]);
      click(g, talkedTo);
      const talk = await play(g, [...TALK, "Verzik Vitur"], { 2: () => part(g, talkedTo) });
      assert.equal(lastLine(talk), TALK[1], `${name}, talked to: ${part}`);
      assert.deepEqual(carried(g), [I.SLAYER_HELMET], `${name}, talked to: ${part}`);
    }
  }
});

test("a tier claimed but no longer reached gives no look", async (t) => {
  const laidee = doorman(t);
  const f = actor(t, GRANDMASTER, [I.SLAYER_HELMET], 5);
  click(f, laidee);
  assert.deepEqual((await play(f, [...TALK, "I have to go."])).menus.at(-1), ["TzTok-Jad", "Verzik Vitur", "I have to go."]);
  const lapsed = actor(t, GRANDMASTER, [I.SLAYER_HELMET], 3);
  use(lapsed, laidee, 0);
  assert.deepEqual((await play(lapsed, [])).said.map(({ text }) => text), [OTHER_ITEM]);
});

/** An actor able to wear a helmet, its messages, and one client packet sent and handled. */
function wearer(t, claimed, items, reached) {
  const f = actor(t, claimed, items, reached);
  f.p.getSkillManager().setMaxLevels(core.Skill.DEFENCE, 10, false);
  f.messages = [];
  t.mock.method(f.p.getPacketSender(), "sendMessage", (text) => { f.messages.push(text); return f.p.getPacketSender(); });
  f.send = async (packet) => { await f.connection.dispatch([packet]); f.connection.processTurnPackets(); };
  f.wear = () => f.send({ type: "inventory_action", slot: 0, itemId: f.p.getInventory().getItems()[0].getId(), widgetId: 149 << 16, option: "Wear" });
  f.head = () => f.p.getEquipment().getItems()[core.Equipment.HEAD_SLOT].getId();
  return f;
}
const Messages = require("../plugins/player-sdk/client/write/Messages.PlayerSdk");

test("Wear: every form of a look needs its tier's rewards claimed and its points still met", async (t) => {
  for (const [colour, tier, name] of LOOKS) {
    const upTo = GRANDMASTER.slice(0, tier), below = GRANDMASTER.slice(0, tier - 1);
    for (const form of LOOK_FORMS) {
      const helmet = objId(`${form}_${colour}`);
      for (const [claimed, reached, wears] of [[upTo, tier, true], [upTo, tier - 1, false], [below, tier, false]]) {
        const f = wearer(t, claimed, [helmet], reached);
        await f.wear();
        const what = `${form}_${colour}, claimed ${claimed.at(-1)}, reached ${reached}`;
        assert.equal(f.head() === helmet, wears, what);
        assert.deepEqual(carried(f), wears ? [] : [helmet], what);
        assert.deepEqual(f.messages, wears ? [] : [wearRefusal(name)], what);
      }
    }
  }
});

test("a tier lost while playing leaves the worn helmet on; once off, it goes back on when the points are met again", async (t) => {
  const helmet = objId("slayer_helm_i_zuk");
  const f = wearer(t, GRANDMASTER, [helmet]);
  await f.wear();
  const points = (tier) => { finish(f.p, tier); f.p.setAttribute("combat-achievements:claimed", GRANDMASTER); };
  points(5);
  assert.equal(f.head(), helmet, "still worn");
  assert.equal(core.EquipPacketListener.unequip(f.p, core.Equipment.HEAD_SLOT), true);
  await f.wear();
  assert.equal(f.head(), -1);
  assert.deepEqual(f.messages, [wearRefusal("Grandmaster")]);
  points(6);
  await f.wear();
  assert.equal(f.head(), helmet);
});

/** The character `save` holds, let into the world as a login does it, and the messages it got. */
function login(t, save, profile = "main") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {}, flush() {} };
  const messages = [];
  const spy = t.mock.method(PacketSender.prototype, "sendMessage", function (text) { messages.push(text); return this; });
  const connection = new ClientConnection(channel);
  const username = `helmlogin${next++}`;
  connection.pending = { username, credentialName: username, isNewLoginAccount: false, profile, passwordHash: "x", save, reconnect: false };
  connection.enterWorld(0, 0);
  spy.mock.restore();
  const p = connection.player;
  assert.ok(p, "the login let the character in");
  p.setAttribute("bot-skip-persistence", true);
  t.after(() => { core.World.getPlayers().remove(p); p.setRegistered(false); });
  return { p, reverted: messages.filter((text) => text === REVERTED).length, head: p.getEquipment().getItems()[core.Equipment.HEAD_SLOT] };
}
const NMZ = "slayer-helmet:nmz-imbued";
const wearing = (f, id) => f.p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(id, 1, { [NMZ]: true }));

test("login: a worn helmet whose tier is lost turns into the one it was made from, told once; a held tier's stays", async (t) => {
  for (const [colour, tier] of LOOKS) {
    for (const form of LOOK_FORMS) {
      for (const reached of [tier - 1, tier]) {
        const look = objId(`${form}_${colour}`), lost = reached < tier, what = `${form}_${colour}, reached ${reached}`;
        const f = actor(t, GRANDMASTER, [look], reached);
        wearing(f, look);
        const first = login(t, PlayerSave.fromPlayer(f.p));
        const again = login(t, PlayerSave.fromPlayer(first.p));
        for (const [when, seen, told] of [["first", first, lost ? 1 : 0], ["second", again, 0]]) {
          assert.equal(seen.head.getId(), lost ? objId(form) : look, `${what}, ${when} login`);
          assert.equal(seen.head.getMeta()?.[NMZ], true, `${what}, ${when} login: its mark`);
          assert.equal(seen.reverted, told, `${what}, ${when} login: the message`);
          assert.deepEqual(carried(seen), [look], `${what}, ${when} login: the one carried`);
        }
      }
    }
  }
});

test("login: League and Deadman characters too, and gear a minigame gives back as they log in", async (t) => {
  const look = objId("slayer_helm_i_zuk");
  for (const profile of ["league", "deadman"]) {
    for (const [reached, id] of [[5, objId("slayer_helm_i")], [6, look]]) {
      const f = actor(t, GRANDMASTER, [], reached);
      f.p.setProfile(profile);
      wearing(f, look);
      const seen = login(t, PlayerSave.fromPlayer(f.p), profile);
      assert.equal(seen.p.getProfile(), profile);
      assert.equal(seen.head.getId(), id, `${profile}, reached ${reached}`);
      assert.equal(seen.reverted, reached === 5 ? 1 : 0);
    }
  }
  const f = actor(t, GRANDMASTER, [], 5);
  wearing(f, look);
  require("../plugins/minigames/lms/Stash.LastManStanding").save(f.p);
  assert.equal(f.p.getEquipment().getItems()[core.Equipment.HEAD_SLOT].getId(), -1, "put aside for the game");
  const seen = login(t, PlayerSave.fromPlayer(f.p));
  assert.equal(seen.head.getId(), objId("slayer_helm_i"));
  assert.equal(seen.reverted, 1);
});

test("login: another helmet or a bare head stays; a helmet not worn, or of no known form, is not turned back", async (t) => {
  for (const id of [objId("slayer_helm_i_black"), I.SLAYER_HELMET, -1]) {
    const f = actor(t, [], []);
    if (id > 0) wearing(f, id);
    const seen = login(t, PlayerSave.fromPlayer(f.p));
    assert.equal(seen.head.getId(), id);
    assert.equal(seen.reverted, 0);
  }
  const f = actor(t, [], []);
  const item = new core.Item(objId("slayer_helm_zuk"), 1);
  for (const [worn, request] of [[false, { player: f.p, item, done: false }], [true, { player: f.p, item: new core.Item(I.LOBSTER, 1), done: false }]]) {
    if (worn) f.p.getEquipment().setItem(core.Equipment.HEAD_SLOT, request.item);
    const before = request.item.getId();
    PM.emitCustomEvent("slayer-helmet:revert", request);
    assert.equal(request.done, false);
    assert.equal(request.item.getId(), before);
  }
});

test("the bank's worn-items panel and a preset ask the same", async (t) => {
  const helmet = objId("slayer_helm_zuk");
  for (const [reached, wears] of [[5, false], [6, true]]) {
    const f = wearer(t, GRANDMASTER, [helmet], reached);
    assert.equal(core.PluginManager.emitCanEquip(f.p, core.Equipment.HEAD_SLOT, new core.Item(helmet, 1)), wears ? null : false,
      "what a preset asks before it touches anything");
    f.p.getBank(0).open();
    f.messages.length = 0;
    await f.send(Messages.bankWear(core, 0, helmet, "Wear"));
    assert.equal(f.head() === helmet, wears, `bank, reached ${reached}`);
    assert.deepEqual(f.messages, wears ? [] : [wearRefusal("Grandmaster")]);
  }
});

test("other helmets need no tier", async (t) => {
  for (const name of ["slayer_helm", "slayer_helm_i", "slayer_helm_black", "slayer_helm_i_hooded"]) {
    const f = wearer(t, [], [objId(name)]);
    await f.wear();
    assert.equal(f.head(), objId(name), name);
    assert.deepEqual(f.messages, []);
  }
});

test("while another tier waits to be claimed the option stands beside the claim, with both of them", async (t) => {
  for (const [name, looks] of [["Laidee Gnonock", ["TzTok-Jad"]], ["Ghommal", ["TzTok-Jad"]]]) {
    const npc = doorman(t, name);
    const f = actor(t, ELITE, [I.SLAYER_HELMET], 5);
    click(f, npc);
    const talk = await play(f, [...TALK, "TzTok-Jad"]);
    assert.deepEqual(talk.menus.slice(-2), [["I think I've completed a combat tier!", TALK[1]], [...looks, "I have to go."]], name);
    assert.equal(lastLine(talk), "There you go.");
    assert.deepEqual(carried(f), [objId("slayer_helm_jad")]);
    click(f, npc);
    await play(f, [TALK[0], "I think I've completed a combat tier!"]);
    assert.ok(Progress.claimedTiers(f.p).has(5), `${name} still hands out the master rewards`);
  }
});

test("a TzKal helmet shown to TzHaar-Ket-Keh boosts in the player's own Inferno and Fight Cave runs, off task", async (t) => {
  const { meleeBoost, rangedAccuracyBoost, magicBoost } = require("../plugins/items/SlayerHelmet.plugin")._test;
  const imbued = objId("slayer_helm_i_zuk");
  const f = actor(t, GRANDMASTER, [imbued, objId("slayer_helm_i_jad")]);
  const monster = (run, owner = f.p) => {
    const npc = core.NPC.create(core.NpcIdentifiers.JAL_IMKOT, new core.Location(TILE[0] + 3, TILE[1], 0));
    npc.setOwner(owner);
    if (run) npc[run] = {};
    return npc;
  };
  let target = null;
  t.mock.method(f.p.getCombat(), "getTarget", () => target);
  const boosts = (npc) => { target = npc; return [meleeBoost(f.p, 600), rangedAccuracyBoost(f.p, 600), magicBoost(f.p, 600)]; };
  const wear = (id) => f.p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(id, 1));
  const none = [600, 600, 600];
  wear(imbued);
  assert.deepEqual(boosts(monster("__infernoRun")), none, "not before he has seen one");

  const ketKeh = core.NPC.create(7690, new core.Location(TILE[0], TILE[1] + 1, 0));
  core.World.getNpcs().add(ketKeh);
  t.after(() => core.World.getNpcs().remove(ketKeh));
  assert.equal(ketKeh.getCurrentDefinition(f.p).getName(), "TzHaar-Ket-Keh");
  use(f, ketKeh, 1);
  assert.equal(f.p.getDialogueManager().getCurrent() ?? null, null, "another colour is nothing to him");
  assert.equal(use(f, ketKeh, 0), true);
  const talk = await play(f, []);
  assert.equal(talk.said.length, 7);
  assert.equal(lastLine(talk), "Thank you TzHaar-Ket-Keh. You won't regret it.");
  assert.deepEqual(carried(f), [imbued, objId("slayer_helm_i_jad")], "he keeps nothing");

  assert.deepEqual(boosts(monster("__infernoRun")), [700, 690, 690]);
  assert.deepEqual(boosts(monster("__fightCaveRun")), [700, 690, 690]);
  assert.deepEqual(boosts(monster(null)), none, "nowhere else");
  assert.deepEqual(boosts(monster("__infernoRun", actor(t, [], []).p)), none, "nor in another player's run");
  const onTask = { player: f.p, npc: monster("__infernoRun"), onTask: false };
  PM.emitCustomEvent("slayer:on-task", onTask);
  assert.equal(onTask.onTask, false, "it is no Slayer task: no Slayer XP, no better pet chance");
  wear(objId("slayer_helm_zuk"));
  assert.deepEqual(boosts(monster("__infernoRun")), [700, 600, 600], "a plain one boosts melee only");
  wear(objId("slayer_helm_i_jad"));
  assert.deepEqual(boosts(monster("__infernoRun")), none, "only the TzKal colour");
  wear(imbued);
  finish(f.p, 5);
  assert.deepEqual(boosts(monster("__infernoRun")), none, "nor once the grandmaster points are gone");
});

test("TzHaar-Ket-Keh endorses nobody who is no longer with him", async (t) => {
  const endorsed = (f) => f.p.getAttribute("inferno:ket-keh-endorsed") === true;
  for (const [part, expected] of [
    [() => {}, true],
    [(f, npc) => core.World.getNpcs().remove(npc), false],
    [(f) => f.p.setHitpoints(0), false],
    [(f) => f.p.moveTo(new core.Location(TILE[0], TILE[1] - 20, 0)), false],
  ]) {
    const ketKeh = core.NPC.create(7690, new core.Location(TILE[0], TILE[1] + 1, 0));
    core.World.getNpcs().add(ketKeh);
    t.after(() => core.World.getNpcs().remove(ketKeh));
    const f = actor(t, GRANDMASTER, [objId("slayer_helm_i_zuk")]);
    assert.equal(use(f, ketKeh, 0), true);
    for (let i = 0; i < 20; i++) {
      const line = f.p.getDialogueManager().getCurrent();
      if (!line) break;
      if (/^Very well\. I shall/.test([line.getText()].flat().join(" "))) part(f, ketKeh);
      assert.equal(endorsed(f) && !expected, false, String(part));
      const group = f.p.getPacketSender().getChatboxGroupId();
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
      f.connection.processTurnPackets();
    }
    assert.equal(endorsed(f), expected, String(part));
  }
});
