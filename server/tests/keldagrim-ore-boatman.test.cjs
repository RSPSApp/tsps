// Run after `yarn build`: node --test tests/keldagrim-ore-boatman.test.cjs
// The Dwarven Boatman by Dondakan ships gold ore to the bank for a share of it (Wiki, Dwarven Boatman (ore hauler) and its
// transcript). Real engine: every plugin loaded, a real Player who clicks the NPC, picks the options and continues the
// lines, and the generated transcript.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("ore-boatman");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const TILE = [2873, 10166];
const BOATMAN = 6263; // the spawn; 4898 once Between a Rock... is done
const SEND = "Yes, please take my gold to the city.";
const KEEP = "No, I'll hang on to these myself.";
const CHARM = "[Charm] It all seems a bit expensive, really.";
const NO_ROOM = ["Are you sure you have enough space in your bank account for that?", "No, you're right actually, I don't."];

let core, I, next = 400;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...TILE);
});

/** A player who has finished Between a Rock..., with `ore` gold ore, by the boatman. */
function customer(t, ore, { ring = false, noted = 0 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername(`miner${p.getIndex()}`); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  p.setLocation(new core.Location(TILE[0], TILE[1] - 1, 0));
  p.needsPlacement = false;
  p.getPacketSender().sendVarbit(299, 110);
  const connection = new ClientConnection(channel);
  connection.player = p;
  for (let i = 0; i < ore; i++) p.getInventory().add(new core.Item(I.GOLD_ORE, 1), false);
  if (noted) p.getInventory().add(new core.Item(core.ItemDefinition.forId(I.GOLD_ORE).getNoteId(), noted), false);
  if (ring) p.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(I.RING_OF_CHAROS_A_, 1));
  const npc = core.NPC.create(BOATMAN, new core.Location(...TILE, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return { p, connection, npc };
}

const carried = (f) => f.p.getInventory().getAmount(I.GOLD_ORE);
const banked = (f) => f.p.getBanks().reduce((total, bank) => total + (bank?.getAmount(I.GOLD_ORE) ?? 0), 0);

/** Talks to him, picking `picks` in turn, to the end; what was said, and each menu's options. `at` runs as a menu opens. */
async function talk(f, picks, at = {}, moved = false) {
  const { p, npc } = f;
  const event = { player: p, npc, npcId: npc.getId(), definition: npc.getCurrentDefinition(p), clickType: 1, handled: false };
  PM.emitBeforeNpcInteraction?.(event);
  assert.equal(PM.emitNpcInteraction(event), true, "he answers");
  const said = [], menus = [], left = [...picks];
  for (let i = 0; i < 40; i++) {
    const menu = core.MultiChatboxPrompt.getPending(p);
    const line = p.getDialogueManager().getCurrent();
    if (!menu && !line) return { said, menus };
    let choice = null;
    if (menu) {
      at[menus.length]?.();
      if (moved && !core.MultiChatboxPrompt.getPending(p)) {
        await f.connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: menu.options.indexOf(left[0]) + 1 }]);
        f.connection.processTurnPackets();
        return { said, menus, ended: true };
      }
      menus.push([...menu.options]);
      const wanted = left.shift();
      choice = menu.options.indexOf(wanted) + 1;
      assert.ok(choice > 0, `"${wanted}" is offered: ${JSON.stringify(menu.options)}`);
    } else {
      const raw = line.getText?.();
      said.push((Array.isArray(raw) ? raw.join(" ") : String(raw ?? "")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
    }
    const group = p.getPacketSender().getChatboxGroupId();
    const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
    f.connection.processTurnPackets();
  }
  throw new Error(`the talk goes on: ${JSON.stringify({ said, menus })}`);
}

test("he keeps 20% rounded down plus one, and the rest goes to the bank", async (t) => {
  // The Wiki's table, both ends of each row.
  for (const [ore, kept] of [[2, 1], [4, 1], [5, 2], [9, 2], [10, 3], [14, 3], [15, 4], [19, 4], [20, 5], [24, 5], [25, 6], [28, 6]]) {
    const f = customer(t, ore);
    const { said, menus } = await talk(f, [SEND, "Yes."]);
    assert.deepEqual(menus, [[SEND, KEEP], ["Yes.", "No."]], "no [Charm] without the ring");
    assert.deepEqual(said, [
      "Do you have any gold ore that you want me to take to the bank in the city?",
      `Yes, please take my gold to the city. I've got ${ore} pieces of ore right here.`,
      `Let's see, if I take that to the bank for you, I'd keep ${kept} for myself and bring ${ore - kept} to the bank for you. Does that sound fair?`,
      "Yes, it does.",
      "Excellent, it's been good doing business with you! I'll take these to the city with my next shipment.",
    ]);
    assert.deepEqual([carried(f), banked(f)], [0, ore - kept]);
  }
});

test("the Ring of Charos(a) talks him down to 10% plus one", async (t) => {
  for (const [ore, kept] of [[2, 1], [9, 1], [10, 2], [19, 2], [20, 3], [27, 3]]) {
    const f = customer(t, ore, { ring: true });
    const { said, menus } = await talk(f, [CHARM, "Yes."]);
    assert.deepEqual(menus[0], [SEND, KEEP, CHARM]);
    assert.ok(said.includes(`Alright. Tell you what, I'll only keep ${kept} for myself and bring ${ore - kept} ores to the bank for you. Deal?`), said.join(" | "));
    assert.equal(said.at(-1), "Excellent, it's been good doing business with you!");
    assert.deepEqual([carried(f), banked(f)], [0, ore - kept]);
  }
  // Worn, but not used to haggle: the full price.
  const f = customer(t, 20, { ring: true });
  await talk(f, [SEND, "Yes."]);
  assert.deepEqual([carried(f), banked(f)], [0, 15]);
});

test("no ore, or a single one, is no business for him; noted ore is not ore he sees", async (t) => {
  for (const noted of [0, 100]) {
    const { said, menus } = await talk(customer(t, 0, { noted }), []);
    assert.deepEqual([said.length, said.at(-1), menus], [2, "I don't have any, I'm afraid.", []]);
  }
  const f = customer(t, 1);
  const { said, menus } = await talk(f, []);
  assert.deepEqual(menus, []);
  assert.match(said.at(-1), /My minimum fee is one piece of gold ore/);
  assert.deepEqual([carried(f), banked(f)], [1, 0]);
});

test("turning him down keeps the ore", async (t) => {
  for (const [picks, last] of [
    [[KEEP], "No, I'll hang on to these myself, thanks."],
    [[SEND, "No."], "No, that's far too expensive for me."],
    [[CHARM, "No."], "No, I'll hang on to these myself, thanks."],
  ]) {
    const f = customer(t, 12, { ring: true });
    const { said } = await talk(f, picks);
    assert.equal(said.at(-1), last);
    assert.deepEqual([carried(f), banked(f)], [12, 0]);
  }
});

test("an Ultimate Ironman, or a full bank, gets his question about the space", async (t) => {
  const full = new Set();
  PM.createApi("OreBoatmanTest").onCustomEvent("bank:capacity", (event) => { if (full.has(event.player)) event.capacity = 1; });
  for (const pick of [SEND, CHARM]) {
    const ultimate = customer(t, 12, { ring: true });
    ultimate.p.setAttribute("ironman:mode", "ultimate");
    const crammed = customer(t, 12, { ring: true });
    crammed.p.getBank(0).add(new core.Item(I.COINS, 1), false);
    full.add(crammed.p);
    for (const f of [ultimate, crammed]) {
      const { said, menus } = await talk(f, [pick]);
      assert.deepEqual(said.slice(-2), NO_ROOM);
      assert.equal(menus.length, 1);
      assert.deepEqual([carried(f), banked(f)], [12, 0]);
    }
  }
  // Ore already banked is room enough in a full bank.
  const f = customer(t, 12);
  f.p.getBank(0).add(new core.Item(I.GOLD_ORE, 5), false);
  full.add(f.p);
  await talk(f, [SEND, "Yes."]);
  assert.deepEqual([carried(f), banked(f)], [0, 14]);
});

test("the bank needs room for what he brings there, not for his share as well", async (t) => {
  const MOST = 2147483647;
  for (const [pick, ore, shipped] of [[SEND, 10, 7], [CHARM, 10, 8]]) {
    for (const room of [shipped, shipped - 1]) {
      const f = customer(t, ore, { ring: true });
      f.p.getBank(0).add(new core.Item(I.GOLD_ORE, MOST - room), false);
      const { said } = await talk(f, room === shipped ? [pick, "Yes."] : [pick]);
      if (room === shipped) assert.deepEqual([carried(f), banked(f)], [0, MOST], `${pick}: it fits exactly`);
      else {
        assert.deepEqual(said.slice(-2), NO_ROOM, `${pick}: one short`);
        assert.deepEqual([carried(f), banked(f)], [ore, MOST - room]);
      }
    }
    // Room taken up while he waits for the answer.
    const f = customer(t, ore, { ring: true });
    f.p.getBank(0).add(new core.Item(I.GOLD_ORE, MOST - shipped), false);
    await talk(f, [pick, "Yes."], { 1: () => f.p.getBank(0).add(new core.Item(I.GOLD_ORE, 1), false) });
    assert.deepEqual([carried(f), banked(f)], [ore, MOST - shipped + 1]);
  }
});

test("he ships nothing once the two are no longer together", async (t) => {
  for (const part of [
    (f) => core.World.getNpcs().remove(f.npc),
    (f) => f.npc.setHitpoints(0),
    (f) => f.p.setHitpoints(0),
    (f) => f.p.moveTo(new core.Location(TILE[0], TILE[1] - 12, 0)),
  ]) {
    const f = customer(t, 12);
    const moves = String(part).includes("moveTo");
    const { said, ended = false } = await talk(f, [SEND, "Yes."], { 1: () => part(f) }, moves);
    assert.equal(ended, moves, "only a move ends the question itself");
    if (!moves) assert.equal(said.at(-1), "Yes, it does.", String(part));
    assert.deepEqual([carried(f), banked(f)], [12, 0], String(part));
  }
});

test("he still ships it from the far end of his own walk", async (t) => {
  const f = customer(t, 12);
  const { said } = await talk(f, [SEND, "Yes."], { 1: () => f.npc.setLocation(new core.Location(TILE[0], TILE[1] + 10, 0)) });
  assert.match(said.at(-1), /^Excellent/);
  assert.deepEqual([carried(f), banked(f)], [0, 9]);
});

test("ore that is gone by the time the player agrees is not shipped, and he takes nothing", async (t) => {
  const f = customer(t, 12);
  const { said } = await talk(f, [SEND, "Yes."], { 1: () => f.p.getInventory().deleteNumber(I.GOLD_ORE, 11) });
  assert.equal(said.at(-1), "Yes, it does.");
  assert.deepEqual([carried(f), banked(f)], [1, 0]);
});
