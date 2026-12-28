// Run after `yarn build`: node --test tests/hat-of-the-eye.test.cjs
//
// Hat of the Eye (Wiki: Hat_of_the_Eye, Transcript:Hat_of_the_Eye): Check names the tiara it
// shares with the player's hats, using the Tiara on the hat (or the hat on the Tiara) attunes all
// of that player's hats without using the Tiara, and a worn attuned hat works as that Tiara.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Item } = require("../dist/game/model/Item");
const { ItemStatementDialogue } = require("../dist/game/model/dialogues/entries/impl/ItemStatementDialogue");
const { DoubleItemStatementDialogue } = require("../dist/game/model/dialogues/entries/impl/DoubleItemStatementDialogue");
const Hat = require("../plugins/skills/runecrafting/HatOfTheEye.Runecrafting");

const RUINS = require("../plugins/skills/data/runecrafting-ruins.json");
const ATTUNEMENT = "hat-of-the-eye:tiara";
const HATS = [26850, 26858, 26864, 26870];
const TIARAS = [...RUINS.map((ruins) => ruins.tiaraId), 26804, 26801];

let core, I, itemActions, itemOnItem, persisted, emitted;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  itemActions = new Map();
  itemOnItem = [];
  persisted = new Map();
  emitted = [];
  Hat.attach({
    core,
    persistAttribute: (key, value) => persisted.set(key, value),
    onItemOnItem: (handler, options) => itemOnItem.push([handler, options]),
    onItemAction: (name, actions) => itemActions.set(name, actions),
    emitCustomEvent: (name, payload) => emitted.push([name, payload]),
  });
});

function player() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(8100 + Math.floor(Math.random() * 1000));
  p.setUsername("hatqa");
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  return p;
}

function check(hatId, p) {
  const hat = new Item(hatId, 1);
  const name = core.CacheDefinitions.getItem(hatId).name;
  const handler = itemActions.get(name)?.Check;
  assert.equal(typeof handler, "function", `${name} has Check`);
  assert.equal(handler({ player: p, item: hat, itemId: hatId }), true);
  return p.getDialogueManager().getCurrent();
}

test("Check box wording covers every Tiara, including the Wiki's recorded slips", () => {
  assert.equal(persisted.get(ATTUNEMENT), 0, "attunement is a persisted attribute starting unattuned");
  assert.deepEqual([...Hat.HAT_IDS].sort((a, b) => a - b), [...HATS].sort((a, b) => a - b));
  for (const name of ["Hat of the Eye", "Hat of the Eye (red)", "Hat of the Eye (green)", "Hat of the Eye (blue)"]) {
    assert.equal(itemActions.get(name)?.Check, Hat._test.check, name);
  }
  const expected = new Map([
    [5527, "The hat of the eye is currently attuned to an Air Taiara."],
    [5529, "The hat of the eye is currently attuned to a Mind Tiara."],
    [5531, "The hat of the eye is currently attuned to a Water Tiara."],
    [5535, "The hat of the eye is currently attuned to an Earth Tiara."],
    [5537, "The hat of the eye is currently attuned to a Fire Tiara."],
    [5533, "The hat of the eye is currently attuned to a Body Tiara."],
    [5539, "The hat of the eye is currently attuned to a Cosmic Tiara."],
    [5545, "The hat of the eye is currently attuned to a Law Tiara."],
    [5541, "The hat of the eye is currently attuned to a Nature Tiara."],
    [5543, "The hat of the eye is currently attuned to a Chaos Tiara."],
    [5547, "The hat of the eye is currently attuned to a Death Tiara."],
    [5549, "The hat of the eye is currently attuned to a Blood Tiara."],
    [22121, "The hat of the eye is currently attuned to a Wrath Tiara."],
    [26804, "The hat of the eye is currently attuned to an Elemental Tiara."],
    [26801, "The hat of the eye is currently attuned to a Catlytic Tiara."],
  ]);
  assert.deepEqual(new Set([...expected.keys()]), new Set(TIARAS));
  for (const [tiaraId, text] of expected) {
    for (const hatId of HATS) {
      const p = player();
      p.setAttribute(ATTUNEMENT, tiaraId);
      const box = check(hatId, p);
      assert.ok(box instanceof DoubleItemStatementDialogue);
      assert.deepEqual(box.getItemIds(), [hatId, tiaraId]);
      assert.equal(box.getText(), text, `${hatId} / ${tiaraId}`);
    }
  }
});

test("Check shows only the hat in an item box before any Tiara has attuned it", () => {
  for (const [hatId, value] of [[HATS[0], undefined], [HATS[1], 1438], [HATS[2], 99999]]) {
    const p = player();
    if (value !== undefined) p.setAttribute(ATTUNEMENT, value);
    assert.equal(Hat._test.attunedTiara(p), 0, "an unknown id is not a Tiara");
    const box = check(hatId, p);
    assert.ok(box instanceof ItemStatementDialogue);
    assert.equal(box.getItemId(), hatId);
    assert.equal(box.getText(), Hat.NOT_ATTUNED_TEXT);
  }
});

test("using a Tiara on any Hat attunes that player's hats, keeps the Tiara, and shares it across colours", () => {
  assert.equal(itemOnItem.length, 1);
  const [useTiara, options] = itemOnItem[0];
  assert.deepEqual(options, { noted: false });
  for (const tiaraId of TIARAS) {
    for (const [hatId, hatFirst] of [[HATS[0], true], [HATS[3], false]]) {
      const p = player();
      const inventory = p.getInventory();
      const hat = new Item(hatId, 1);
      const tiara = new Item(tiaraId, 1);
      inventory.setItem(0, hatFirst ? hat : tiara);
      inventory.setItem(1, hatFirst ? tiara : hat);
      emitted.length = 0;
      const event = {
        player: p, usedItem: inventory.getItems()[0], usedWithItem: inventory.getItems()[1],
        usedItemId: inventory.getItems()[0].getId(), usedWithItemId: inventory.getItems()[1].getId(),
        usedItemSlot: 0, usedWithItemSlot: 1, handled: false,
      };
      assert.equal(useTiara(event), true);
      assert.equal(event.handled, true);
      assert.equal(Hat._test.attunedTiara(p), tiaraId);
      assert.equal(inventory.getAmount(hatId), 1, "the hat stays");
      assert.equal(inventory.getAmount(tiaraId), 1, "the Tiara is not consumed");
      const box = p.getDialogueManager().getCurrent();
      assert.ok(box instanceof DoubleItemStatementDialogue);
      assert.deepEqual(box.getItemIds(), [hatId, tiaraId]);
      assert.equal(box.getText(), Hat.ATTUNE_TEXT);
      assert.deepEqual(emitted.map(([name, payload]) => [name, payload.tiaraId]), [["runecrafting:hat-attuned", tiaraId]]);
      for (const colour of HATS) {
        const shown = check(colour, p);
        assert.deepEqual(shown.getItemIds(), [colour, tiaraId], "every colour shares the attunement");
      }
    }
  }
  const p = player();
  const hat = new Item(HATS[0], 1);
  const talisman = new Item(1438, 1);
  p.getInventory().setItem(0, hat);
  p.getInventory().setItem(1, talisman);
  const bad = { player: p, usedItem: hat, usedWithItem: talisman, usedItemId: hat.getId(), usedWithItemId: talisman.getId(), usedItemSlot: 0, usedWithItemSlot: 1, handled: false };
  assert.equal(useTiara(bad), false, "a talisman is not a Tiara");
  assert.equal(bad.handled, false);
  assert.equal(Hat._test.attunedTiara(p), 0);
  p.getInventory().setItem(1, new Item(5527, 1));
  const moved = { player: p, usedItem: hat, usedWithItem: new Item(5527, 1), usedItemId: hat.getId(), usedWithItemId: 5527, usedItemSlot: 0, usedWithItemSlot: 1, handled: false };
  assert.equal(useTiara(moved), true, "the click is the hat's");
  assert.equal(moved.handled, true, "a moved item no longer attunes");
  assert.equal(Hat._test.attunedTiara(p), 0);
});
