// Run after `yarn build`: node --test tests/stash-barman-whirlpool.test.cjs
// Three small things a player ran into: a STASH unit that emptied or refilled a charged staff, the Khazard barman
// refusing to sell beer once he sells the Khali brew, and a Kraken Cove whirlpool that could not be reached from the
// way in. Every plugin is loaded, World.process() ticks real players, and clicks arrive as client packets.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const Stash = require("../plugins/treasuretrails/trails/Stash.TreasureTrails");

const BARMAN = [2566, 3140];
const KRAKEN_ROOM = [2280, 10034];
let core;
let api;
let I;
let Menu;
let fightArena;
before(async () => {
  ({ core, api } = await World.start([BARMAN, KRAKEN_ROOM, [2280, 10022]]));
  I = core.ItemIdentifiers;
  Menu = require("../dist/game/model/menu/MultiChatboxPrompt").MultiChatboxPrompt;
  fightArena = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((quest) => quest.key === "fight_arena");
});
after(() => World.stop());

/** The spawns aren't loaded here, so an NPC is put on its own spawn tile. */
function spawn(t, id, [x, y]) {
  const npc = core.NPC.create(id, new core.Location(x, y, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

const clickNpc = (it, npc, clickType = 1) => World.send(it, { type: "npc_option", index: npc.getIndex(), clickType });

// ------------------------------------------------------------------ STASH units

// Master units: the maple trees north of Gwenith (Bryophyta's staff) and the Well of Voyage (Iban's staff).
const UNITS = { BRYOPHYTAS_STAFF: [34953, "NATURE_TIARA"], IBANS_STAFF: [29043, "MYSTIC_ROBE_TOP_DARK_", "MYSTIC_ROBE_BOTTOM_DARK_"] };

/** The built unit that takes this staff, its outfit carried with `staff` in it, and its use (store, then take). */
function unitFor(it, name, staff) {
  const [locId, ...rest] = UNITS[name];
  it.setAttribute(Stash.BUILT_ATTRIBUTE, [locId]);
  it.getInventory().addItem(staff);
  for (const item of rest) it.getInventory().adds(I[item], 1);
  return { locId, use: () => Stash.interact({ player: it, objectId: locId, handled: false }) };
}

const metaOf = (it, id) => it.getInventory().getItems().find((item) => item?.getId() === id)?.getMeta() ?? null;

test("a STASH unit hands a charged staff back with the charges it went in with, also after a relog", (t) => {
  for (const [name, meta] of [
    ["BRYOPHYTAS_STAFF", { "bryophytas-staff:charges": 40 }],
    ["IBANS_STAFF", { "ibans-staff:charges": 7 }],
    ["IBANS_STAFF", null], // full: nothing is saved on it
  ]) {
    const it = World.player(t, BARMAN);
    const id = I[name];
    const unit = unitFor(it, name, new core.Item(id, 1, meta));
    unit.use();
    assert.equal(it.messages.at(-1), "You deposit your items into the STASH unit.");
    assert.equal(it.getInventory().getAmount(id), 0);
    const asked = { player: it, itemIds: [id] };
    api.emitCustomEvent("treasure-trails:stash-contains-any", asked);
    assert.equal(asked.contains, true, "it still counts as owned");
    it.setAttribute(Stash.STORED_ATTRIBUTE, JSON.parse(JSON.stringify(it.getAttribute(Stash.STORED_ATTRIBUTE)))); // saved and loaded
    unit.use();
    assert.equal(it.messages.at(-1), "You withdraw your items from the STASH unit.");
    assert.deepEqual(metaOf(it, id), meta);
  }
});

test("a unit filled before charges were kept (plain ids) still opens", (t) => {
  const it = World.player(t, BARMAN);
  const unit = unitFor(it, "IBANS_STAFF", new core.Item(I.IBANS_STAFF, 1));
  unit.use();
  const ids = it.getAttribute(Stash.STORED_ATTRIBUTE)[unit.locId];
  assert.ok(ids.length === 3 && ids.every(Number.isInteger), `items without a state of their own are stored as before: ${JSON.stringify(ids)}`);
  unit.use();
  for (const id of ids) assert.equal(it.getInventory().getAmount(id), 1);
});

// ------------------------------------------------------------------ the barman

/** Talks to the Khazard barman, taking `picks` in turn; every line said and the menus shown. */
async function talkToBarman(it, barman, picks) {
  await clickNpc(it, barman);
  World.tick(3);
  const said = [];
  const chat = it.getDialogueManager();
  for (let i = 0; i < 40; i++) {
    const options = Menu.getPending(it)?.options;
    if (options) {
      said.push(options.join(" | "));
      const slot = options.indexOf(picks.shift()) + 1;
      if (!slot) break;
      Menu.handleInterfaceActionClick({ player: it, buttonId: Menu.OPTIONS_WIDGET_ID, groupId: 219, childId: 1, slot, action: slot, handled: false });
    } else if (chat.isActive()) {
      said.push(String(chat.getCurrent()?.getText?.() ?? ""));
      chat.advance();
    } else break;
  }
  chat.reset();
  it.closeInterruptibleInterfaces();
  return said;
}

const OWN = "I'll have a beer please. | I'd like a Khali brew please. | Got any news? | I'm good, thanks.";

for (const stage of [3, 14]) {
  test(`the Khazard barman still sells beer and gives the news beside the Khali brew (Fight Arena stage ${stage})`, async (t) => {
    const barman = spawn(t, core.NpcIdentifiers.KHAZARD_BARMAN, BARMAN);
    const drinker = (coins) => {
      const it = World.player(t, [BARMAN[0], BARMAN[1] - 1]);
      fightArena.setStage(it, stage);
      if (coins) it.getInventory().adds(I.COINS, coins);
      return it;
    };
    const held = (it) => [I.COINS, I.BEER, I.KHALI_BREW].map((id) => it.getInventory().getAmount(id));

    const buyer = drinker(10);
    const beer = await talkToBarman(buyer, barman, ["I'll have a beer please."]);
    assert.ok(beer.includes(OWN), `the quest's menu: ${beer}`);
    assert.equal(buyer.messages.at(-1), "The barman gives you a beer in exchange for two coins.", `${beer}`);
    assert.deepEqual(held(buyer), [8, 1, 0]);
    await talkToBarman(buyer, barman, ["I'd like a Khali brew please."]);
    assert.deepEqual(held(buyer), [3, 1, 1], "the brew is sold as before");

    const news = await talkToBarman(buyer, barman, ["Got any news?", "I'm good, thanks."]);
    assert.ok(news.some((line) => line.includes("keep an eye on the arena")), `${news}`);
    assert.equal(news.filter((line) => line === OWN).length, 2, "back to his menu after the news");
    assert.equal(news.at(-1), "I'm good, thanks.");

    const poor = drinker(1);
    assert.ok((await talkToBarman(poor, barman, ["I'll have a beer please."])).includes("Oh, I don't have enough money with me."));
    assert.deepEqual(held(poor), [1, 0, 0]);

    const full = drinker(10);
    while (full.getInventory().getFreeSlots() > 0) full.getInventory().adds(I.SHARK, 1);
    assert.ok((await talkToBarman(full, barman, ["I'll have a beer please."])).includes("Oh, I don't have enough room for one."));
    assert.deepEqual(held(full), [10, 0, 0]);
  });
}

// ------------------------------------------------------------------ Kraken Cove

test("each of the Kraken's four small whirlpools can be disturbed from where the player comes in", async (t) => {
  const { TENTACLE_WHIRLPOOL, TENTACLE } = require("../plugins/bosses/kraken/Shared.Kraken").ids();
  api.onCustomEvent("slayer:on-task", (request) => { request.onTask = true; });
  for (const tile of [[2275, 10034], [2275, 10038], [2284, 10034], [2284, 10038]]) {
    const pool = spawn(t, TENTACLE_WHIRLPOOL, tile);
    const it = World.player(t, [2280, 10022]);
    it.setAttribute("bot-invincible", true);
    await clickNpc(it, pool, pool.getDefinition().getActions().indexOf("Disturb") + 1);
    const at = tile.join(", ");
    World.until(() => pool.getId() !== TENTACLE_WHIRLPOOL || pool.getNpcTransformationId?.() === TENTACLE || it.messages.includes("I can't reach that!"), 30);
    assert.ok(!it.messages.includes("I can't reach that!"), `the pool at ${at} is reached`);
    assert.equal(pool.getNpcTransformationId?.() ?? pool.getId(), TENTACLE, `the pool at ${at} rises`);
  }
});
