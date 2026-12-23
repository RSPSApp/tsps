// Run after `yarn build`: node --test tests/scar-essence-mine.test.cjs
//
// The Scar essence mine (Wiki: Scar essence mine, Amalgamation, Ventriculus opening, Coffer, Transcript:Hagus): the way
// in, Hagus' permission, mining, the extractor, the coffer, and the refunds. Real map, real packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const bots = process.env.DISABLE_PLAYER_BOTS;
const Common = require("../plugins/areas/scaressencemine/Common.ScarEssenceMine");
const SMALL = 49912, MEDIUM = 49913, LARGE = 49914;
const PERMISSION = "scar-essence-mine:permission";

let core, I, next = 2600;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi(); I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1952, 6362);
  core.RegionManager.loadMapFiles(2041, 6427);
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  if (bots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = bots;
});

async function ticks(f, count, each) {
  for (let i = 0; i < count; i++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    core.TaskManager.process();
    f.player.needsPlacement = false;
    each?.(i);
  }
}

function character(t, at, { permitted = true, mining = 99 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`scarmine${next}`);
  player.setRegistered(true);
  player.setLocation(new core.Location(...at, 0));
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.moveTo(new core.Location(...at, 0));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  player.getSkillManager().setCurrentLevel(core.Skill.MINING, mining, false).setMaxLevels(core.Skill.MINING, mining, false);
  if (permitted) player.setAttribute(PERMISSION, 2);
  const messages = [], shown = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); return sender; });
  for (const name of ["sendInterfaceComponentText", "sendString", "sendText", "sendClientScript", "sendInterfaceScript", "sendInterfaceText"]) {
    if (typeof sender[name] !== "function") continue;
    const real = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { shown.push(JSON.stringify(args)); return real(...args); });
  }
  t.after(() => { core.TaskManager.cancelTasks(player.getIndex()); player.setRegistered(false); });
  return { player, connection, messages, shown };
}

async function send(f, packet, count = 4) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
  await ticks(f, count);
}
const click = (f, id, x, y, action, count) => send(f, { type: "object_option", id, x, y, action }, count);
const choose = (f, option) => send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: option }, 1);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const held = (f, id) => f.player.getInventory().getAmount(id);
const give = (f, id, amount = 1) => f.player.getInventory().add(new core.Item(id, amount), true);
const enterAmount = (f, amount) => {
  const action = f.player.getEnteredAmountAction();
  assert.ok(action, "an amount prompt is open");
  f.player.setEnteredAmountAction(null);
  action.execute(amount);
};

function hagus(t, f) {
  const npc = core.NPC.create(core.NpcIdentifiers.HAGUS, new core.Location(at(f)[0] + 1, at(f)[1], 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

/** The conversation's lines as they are played, clicking on until the chat ends, `choose(options)` picking at menus. */
function transcript(t) {
  const lines = [];
  const listener = (name) => (event) => lines.push({ name, text: String(event.text ?? event.prompt ?? ""), event });
  const real = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function (name, payload) {
    const result = real.call(PM, name, payload);
    if (["npc-dialogue:line", "npc-dialogue:menu", "npc-dialogue:action"].includes(name)) listener(name)(payload);
    return result;
  });
  return lines;
}
async function talkThrough(f, lines, picks = []) {
  const manager = f.player.getDialogueManager();
  for (let i = 0, menus = 0; i < 200; i++) {
    const seen = lines.filter((line) => line.name === "npc-dialogue:menu");
    if (!manager.isActive() && seen.length === menus) return;
    if (seen.length > menus) {
      const pick = picks[menus++];
      if (pick === undefined) return;
      const index = seen.at(-1).event.options.findIndex((option) => String(option.text).startsWith(pick));
      assert.ok(index >= 0, `${pick} in ${seen.at(-1).event.options.map((o) => o.text)}`);
      await choose(f, index + 1);
    } else manager.advance();
    if (f.player.getEnteredAmountAction()) return;
  }
}

/** The quest done: the stone and the passage are there (dt2_scar 50). */
const scarOpen = (f) => f.player.getPacketSender().sendVarbit(15128, 50);

test("the third stone is hopped both ways, and the passage leads in and back out", async (t) => {
  const f = character(t, [2041, 6430]);
  scarOpen(f);
  await click(f, 49924, 2041, 6427, "Jump", 8);
  assert.deepEqual(at(f), [2041, 6425, 0], f.messages.join(" "));
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
  await click(f, 49925, 2040, 6423, "Enter", 6);
  assert.deepEqual(at(f), [1952, 6349, 0], f.messages.join(" "));
  await click(f, 49922, 1952, 6348, "Exit", 6);
  assert.deepEqual(at(f), [2040, 6424, 0]);
  await click(f, 49924, 2041, 6427, "Jump", 10);
  assert.deepEqual(at(f), [2041, 6429, 0]);
});

test("before the three passages are disturbed the stone and the passage are not there", async (t) => {
  const f = character(t, [2041, 6429]);
  f.player.getPacketSender().sendVarbit(15128, 36);
  await click(f, 49923, 2041, 6427, "Jump", 8);
  assert.deepEqual(at(f), [2041, 6429, 0]);
});

test("Hagus stops a player he has not talked to; his talk up to the coffer gives leave", async (t) => {
  const lines = transcript(t);
  const f = character(t, [1952, 6364], { permitted: false });
  give(f, I.RUNE_PICKAXE);
  give(f, I.TAINTED_ESSENCE_CHUNK);
  await click(f, 49918, 1951, 6368, "Deposit", 8);
  assert.equal(held(f, I.TAINTED_ESSENCE_CHUNK), 1);
  assert.match(lines.at(-1).text, /^What are you doing\? I didn't say you could touch that!/);
  assert.equal(lines.at(-1).event.speakerId, core.NpcIdentifiers.HAGUS);
  f.player.getPacketSender().sendInterfaceRemoval();
  const npc = hagus(t, f);
  lines.length = 0;
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  await talkThrough(f, lines, ["Whoa, no need", "What is this place?", "Never mind"]);
  assert.equal(f.player.getAttribute(PERMISSION), 1, lines.map((l) => l.text).join("|"));
  await click(f, 49918, 1951, 6368, "Deposit", 8);
  assert.match(lines.at(-1).text, /I haven't finished talking to you/);
  assert.equal(held(f, I.TAINTED_ESSENCE_CHUNK), 1);
  f.player.getPacketSender().sendInterfaceRemoval();
  lines.length = 0;
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 }, 8);
  await talkThrough(f, lines, ["Whoa, no need", "What is this place?", "What is that thing", "What is an 'extract'", "Never mind"]);
  assert.equal(f.player.getAttribute(PERMISSION), 2, lines.map((l) => l.text).join("|"));
  f.player.getPacketSender().sendInterfaceRemoval();
  await click(f, 49918, 1951, 6368, "Deposit", 8);
  assert.equal(held(f, I.TAINTED_ESSENCE_CHUNK), 0);
  assert.equal(Common.essence(f.player), 5);
});

/** Every tile a player can walk to from the mine's exit. */
let walkable = null;
function reachable(x, y) {
  if (!walkable) {
    walkable = new Set(["1952,6349"]);
    for (const queue = [[1952, 6349]]; queue.length;) {
      const [fromX, fromY] = queue.shift();
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const key = `${fromX + dx},${fromY + dy}`;
        if (walkable.has(key) || !core.RegionManager.canMove(fromX, fromY, fromX + dx, fromY + dy, 0, 1, 1, null)) continue;
        walkable.add(key);
        queue.push([fromX + dx, fromY + dy]);
      }
    }
  }
  return walkable.has(`${x},${y}`);
}

function nearest(id) {
  for (let x = 1930; x < 1972; x++) for (let y = 6345; y < 6380; y++) {
    const object = core.MapObjects.get(id, new core.Location(x, y, 0), null);
    if (!object) continue;
    const size = { [SMALL]: 1, [MEDIUM]: 2, [LARGE]: 3 }[id];
    for (const [dx, dy] of [[-1, 0], [size, 0], [0, -1], [0, size]]) {
      if (reachable(x + dx, y + dy)) return { x, y, stand: [x + dx, y + dy] };
    }
  }
  return null;
}

test("amalgamations: every roll gives chunks and 6 XP; the size sets the pace", async (t) => {
  t.mock.method(Math, "random", () => 0.999);
  for (const [id, gaps] of [[SMALL, [3]], [MEDIUM, [2, 3]], [LARGE, [2]]]) {
    const rock = nearest(id);
    assert.ok(rock, `a ${id} stands in the mine`);
    const f = character(t, rock.stand);
    give(f, I.RUNE_PICKAXE);
    const rolls = [];
    const xp = () => f.player.getSkillManager().skills.experience[core.Skill.MINING.getIndex()];
    const start = xp();
    let before = 0;
    await f.connection.dispatch([{ type: "object_option", id, x: rock.x, y: rock.y, action: "Mine" }]);
    f.connection.processTurnPackets();
    await ticks(f, 14, (tick) => {
      const now = held(f, I.TAINTED_ESSENCE_CHUNK);
      if (now === before) return;
      assert.equal(now - before, 3, "three at most from 80");
      rolls.push(tick);
      before = now;
    });
    assert.ok(rolls.length >= 4, `${id}: ${rolls} ${f.messages}`);
    const seen = rolls.slice(1).map((tick, i) => tick - rolls[i]);
    assert.deepEqual([...new Set(seen)].sort(), gaps, `${id}: ${seen}`);
    if (id === MEDIUM) assert.ok(seen.every((gap, i) => i === 0 || gap !== seen[i - 1]), `alternating: ${seen}`);
    assert.equal(Math.round((xp() - start) * 10) / 10, rolls.length * 6);
  }
});

test("clicking a medium rock again does not start its pace over", async (t) => {
  t.mock.method(Math, "random", () => 0.999);
  const rock = nearest(MEDIUM);
  const f = character(t, rock.stand);
  give(f, I.RUNE_PICKAXE);
  const rolls = [];
  let before = 0;
  const click2 = async () => {
    await f.connection.dispatch([{ type: "object_option", id: MEDIUM, x: rock.x, y: rock.y, action: "Mine" }]);
    f.connection.processTurnPackets();
  };
  await click2();
  for (let tick = 0; tick < 18; tick++) {
    await ticks(f, 1);
    const now = held(f, I.TAINTED_ESSENCE_CHUNK);
    if (now === before) continue;
    before = now;
    rolls.push(tick);
    await click2();
  }
  assert.ok(rolls.length >= 5, `${rolls}`);
  assert.ok(rolls.slice(2).every((tick, i) => tick - rolls[i] >= 5), `two rolls take five ticks: ${rolls}`);
});

test("a logout on the stone lands on the far shore, and a player left on it can get off", async (t) => {
  const f = character(t, [2041, 6429]);
  scarOpen(f);
  await click(f, 49924, 2041, 6427, "Jump", 3);
  assert.notDeepEqual(at(f), [2041, 6425, 0], "still on the way");
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(at(f), [2041, 6425, 0]);
  const stuck = character(t, [2041, 6427]);
  scarOpen(stuck);
  await click(stuck, 49924, 2041, 6427, "Jump", 6);
  assert.deepEqual(at(stuck), [2041, 6429, 0]);
});

test("chunks never spill: the last success is held to the free slots, and the rock empties and grows back", async (t) => {
  t.mock.method(Math, "random", () => 0.999);
  const rock = nearest(SMALL);
  const f = character(t, rock.stand);
  give(f, I.RUNE_PICKAXE);
  give(f, I.SHARK, 25); // two slots left for a success of three
  await click(f, SMALL, rock.x, rock.y, "Mine", 8);
  assert.equal(held(f, I.TAINTED_ESSENCE_CHUNK), 2);
  assert.equal(core.ItemOnGroundManager?.getGroundItem?.(f.player.getUsername(), I.TAINTED_ESSENCE_CHUNK, f.player.getLocation()) ?? null, null);
  for (let i = 0; i < 12; i++) {
    f.player.getInventory().deleteNumber(I.TAINTED_ESSENCE_CHUNK, 28);
    f.player.getPacketSender().sendInterfaceRemoval();
    if (!core.MapObjects.get(SMALL, new core.Location(rock.x, rock.y, 0), null)) break;
    await click(f, SMALL, rock.x, rock.y, "Mine", 5);
  }
  const there = (id) => !!core.MapObjects.get(id, new core.Location(rock.x, rock.y, 0), null);
  assert.equal(there(49915), true, "mined out");
  await ticks(f, 26);
  assert.equal(there(SMALL), true, "15 seconds later");
});

test("below 64 Mining the rock refuses", async (t) => {
  const rock = nearest(SMALL);
  const f = character(t, rock.stand, { mining: 63 });
  give(f, I.RUNE_PICKAXE);
  await click(f, SMALL, rock.x, rock.y, "Mine", 8);
  assert.equal(held(f, I.TAINTED_ESSENCE_CHUNK), 0);
});

test("chunks go in at five essence each, up to 500,000", async (t) => {
  const f = character(t, [1951, 6367]);
  give(f, I.TAINTED_ESSENCE_CHUNK, 10);
  f.player.setAttribute(Common.ESSENCE_ATTRIBUTE, 499988);
  await click(f, 49918, 1951, 6368, "Deposit", 5);
  assert.equal(Common.essence(f.player), 499998);
  assert.equal(held(f, I.TAINTED_ESSENCE_CHUNK), 8);
  await click(f, 49918, 1951, 6368, "Deposit", 5);
  assert.equal(held(f, I.TAINTED_ESSENCE_CHUNK), 8, "three short of a chunk's room");
  f.player.setAttribute(Common.ESSENCE_ATTRIBUTE, 0);
  f.player.getPacketSender().sendInterfaceRemoval();
  await send(f, { type: "item_on_object", widgetId: 149 << 16, objectId: 49918, itemId: I.TAINTED_ESSENCE_CHUNK, slot: f.player.getInventory().getSlotForItemId(I.TAINTED_ESSENCE_CHUNK), x: 1951, y: 6368 });
  assert.equal(Common.essence(f.player), 40);
});

test("two essence make a noted pure essence, free; an odd one stays", async (t) => {
  const f = character(t, [1949, 6367]);
  f.player.setAttribute(Common.ESSENCE_ATTRIBUTE, 41);
  await click(f, 49920, 1949, 6368, "Withdraw", 5);
  enterAmount(f, 5000);
  assert.equal(held(f, I.PURE_ESSENCE + 1), 20);
  assert.equal(Common.essence(f.player), 1);
});

test("the coffer pays for extracts, one essence each, as many as both cover", async (t) => {
  const f = character(t, [1952, 6363]);
  give(f, I.COINS, 50000);
  await click(f, 49921, 1952, 6362, "Use", 5);
  await choose(f, 1);
  enterAmount(f, 40000);
  assert.equal(Common.coffer(f.player), 40000);
  assert.equal(held(f, I.COINS), 10000);
  f.player.setAttribute(Common.ESSENCE_ATTRIBUTE, 10);
  const extract = async (option) => {
    f.player.getPacketSender().sendInterfaceRemoval();
    await click(f, 49919, 1953, 6368, "Withdraw", 8);
    await choose(f, option);
  };
  await extract(3); // mangled, 12,000
  enterAmount(f, 10);
  assert.equal(held(f, I.MANGLED_EXTRACT), 3);
  assert.equal(Common.coffer(f.player), 4000);
  assert.equal(Common.essence(f.player), 7);
  await extract(4);
  assert.equal(f.player.getEnteredAmountAction() ?? null, null, "too few coins for a scarred extract");
  await extract(1);
  enterAmount(f, 99);
  assert.equal(held(f, I.WARPED_EXTRACT), 3);
  assert.equal(Common.essence(f.player), 4);
  f.player.getPacketSender().sendInterfaceRemoval();
  await click(f, 49921, 1952, 6362, "Use", 8);
  await choose(f, 2);
  enterAmount(f, 1e9);
  assert.equal(Common.coffer(f.player), 0);
  assert.equal(held(f, I.COINS), 10250);
});

async function useOnHagus(f, npc, itemId) {
  f.player.getPacketSender().sendInterfaceRemoval();
  await send(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 });
}

test("Hagus buys extracts back at 90%, and has a line for none", async (t) => {
  const lines = transcript(t);
  const f = character(t, [1952, 6364]);
  const npc = hagus(t, f);
  give(f, I.WARPED_EXTRACT, 5);
  await useOnHagus(f, npc, I.WARPED_EXTRACT);
  await talkThrough(f, lines, ["I don't want it anymore", "Yes"]);
  enterAmount(f, 4);
  // The picks restart: the price question is the second menu of this talk.
  const menus = lines.filter((line) => line.name === "npc-dialogue:menu");
  assert.equal(menus.at(-1).text, "Refund 4 Warped extracts at 90% of the original cost?");
  assert.equal(menus.at(-1).event.options[0].text, "Yes - give me 4,500 coins back.");
  await choose(f, 1);
  for (let i = 0; i < 10 && f.player.getDialogueManager().isActive(); i++) f.player.getDialogueManager().advance();
  assert.equal(held(f, I.COINS), 4500);
  assert.equal(held(f, I.WARPED_EXTRACT), 1);
  lines.length = 0;
  await useOnHagus(f, npc, I.WARPED_EXTRACT);
  await talkThrough(f, lines, ["I don't want it anymore"]);
  enterAmount(f, 0);
  assert.match(lines.at(-1).text, /^None\?!/);
  assert.equal(held(f, I.WARPED_EXTRACT), 1);
});

test("a refund too big for a coin stack takes nothing", async (t) => {
  const lines = transcript(t);
  const f = character(t, [1952, 6364]);
  const npc = hagus(t, f);
  give(f, I.SCARRED_EXTRACT, 100000);
  await useOnHagus(f, npc, I.SCARRED_EXTRACT);
  await talkThrough(f, lines, ["I don't want it anymore"]);
  enterAmount(f, 100000);
  await choose(f, 1);
  assert.equal(held(f, I.SCARRED_EXTRACT), 100000);
  assert.equal(held(f, I.COINS), 0);
  assert.ok(f.messages.includes(Common.NO_ROOM));
});

test("he takes wrath runes one at a time, with a line for how many he has, up to 1,000", async (t) => {
  const lines = transcript(t);
  const f = character(t, [1952, 6364]);
  const npc = hagus(t, f);
  give(f, I.WRATH_RUNE, 10);
  for (const [given, line] of [[0, /^That's the one!/], [1, /^Another wrath rune! Can I/], [9, /^Another wrath rune! Can I/], [10, /^Yes! More\./], [999, /^You know what\?/]]) {
    f.player.setAttribute(Common.WRATH_RUNES_ATTRIBUTE, given);
    const before = held(f, I.WRATH_RUNE);
    lines.length = 0;
    await useOnHagus(f, npc, I.WRATH_RUNE);
    await talkThrough(f, lines, ["Yes."]);
    assert.ok(lines.some(({ text }) => line.test(text)), `${given}: ${lines.map((l) => l.text).join("|")}`);
    assert.equal(lines.filter((l) => l.name === "npc-dialogue:menu").length, 1, "one exchange a rune");
    assert.equal(Common.wrathRunes(f.player), given + 1);
    assert.equal(held(f, I.WRATH_RUNE), before - 1);
  }
  lines.length = 0;
  await useOnHagus(f, npc, I.WRATH_RUNE);
  await talkThrough(f, lines);
  assert.ok(lines.some(({ text }) => /can't hold more wrath runes/.test(text)));
  assert.equal(held(f, I.WRATH_RUNE), 5);
  f.player.setAttribute(Common.WRATH_RUNES_ATTRIBUTE, 20);
  lines.length = 0;
  await useOnHagus(f, npc, I.WRATH_RUNE);
  await talkThrough(f, lines, ["No."]);
  assert.ok(lines.some(({ text }) => /But I urge you to reconsider/.test(text)), lines.map((l) => l.text).join("|"));
  assert.equal(held(f, I.WRATH_RUNE), 5);
});

test("before he has finished talking he wants nothing shown to him", async (t) => {
  const lines = transcript(t);
  const f = character(t, [1952, 6364], { permitted: false });
  const npc = hagus(t, f);
  give(f, I.WARPED_EXTRACT);
  await useOnHagus(f, npc, I.WARPED_EXTRACT);
  assert.match(lines.at(-1).text, /^Leave me alone/);
});

test("Hagus has a spawn in the mine", () => {
  const spawns = require("../data/definitions/npc-spawns.json").filter((spawn) => spawn.id === 12512);
  assert.deepEqual(spawns.map(({ x, y, level }) => [x, y, level]), [[1952, 6365, 0]]);
});

test("during Desert Treasure II the mine opens from the player's own Scar and returns them to it", async (t) => {
  const f = character(t, [2012, 6435]);
  const QuestRuntime = require("../plugins/quests/QuestRuntime");
  QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "desert_treasure_ii").setStage(f.player, 7);
  const enterCamp = () => {
    const request = { player: f.player, tile: [2041, 6430], handled: false };
    PM.emitCustomEvent("desert-treasure-ii:enter-scar-camp", request);
    return request.handled;
  };
  assert.equal(enterCamp(), false, "not before the passages are disturbed");
  for (const key of ["scar-demons-defeated", "scar-boat-tried", "scar-persten-talked", "scar-persten-room1-talked", "scar-persten-room3-talked"]) {
    f.player.setAttribute(`desert-treasure-ii:${key}`, true);
  }
  scarOpen(f);
  assert.equal(enterCamp(), true);
  const camp = f.player.getPrivateArea();
  f.player.needsPlacement = false;
  assert.ok(camp);
  const tile = (x, y) => [camp.getBaseX() + x - 2000, camp.getBaseY() + y - 6400];
  assert.deepEqual(at(f), [...tile(2041, 6430), 0]);
  await click(f, 49924, ...tile(2041, 6427), "Jump", 8);
  assert.deepEqual(at(f), [...tile(2041, 6425), 0], f.messages.join(" "));
  await click(f, 49925, ...tile(2040, 6423), "Enter", 6);
  assert.deepEqual(at(f), [1952, 6349, 0], f.messages.join(" "));
  assert.equal(f.player.getPrivateArea(), null);
  assert.equal(camp.isDestroyed(), true);
  await click(f, 49922, 1952, 6348, "Exit", 6);
  const back = f.player.getPrivateArea();
  assert.ok(back && back !== camp, "a fresh copy of the camp");
  assert.deepEqual(at(f), [back.getBaseX() + 40, back.getBaseY() + 24, 0]);
});

test("a server stop on the stone saves the player on the far shore", async (t) => {
  const f = character(t, [2041, 6429]);
  scarOpen(f);
  await click(f, 49924, 2041, 6427, "Jump", 3);
  assert.notDeepEqual(at(f), [2041, 6425, 0], "still on the way");
  PM.emitServerShutdown({ timestamp: 0 });
  assert.deepEqual(at(f), [2041, 6425, 0]);
});
