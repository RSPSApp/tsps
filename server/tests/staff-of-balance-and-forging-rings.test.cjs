// Run after `yarn build`: node --test tests/staff-of-balance-and-forging-rings.test.cjs
// Juna's staff of balance and Murky Matt's rings of forging, through real clicks, items used on Juna and amount prompts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const MATT = 5450;
// Juna is scenery: clicks and items go to her object, from the tile beside her.
const JUNA = { objectId: 3193, x: 3252, y: 9516 }, BESIDE_JUNA = [3251, 9516, 2];
let core, Items;

before(async () => {
  h.key = "tears_of_guthix";
  await h.setup([[3225, 9517], [3252, 9516]], { definitions: true });
  core = h.core;
  Items = core.ItemIdentifiers;
});
after(h.teardown);

function actor(t, { stage = 2 } = {}) {
  const f = h.actor(t, { stage, at: BESIDE_JUNA, done: [], attributes: { "tears-of-guthix:heard-intro": true, "account:onboarded": true } });
  const { player, connection } = f, inv = player.getInventory(), manager = player.getDialogueManager(), sender = player.getPacketSender();
  for (let i = 0; i < 3; i++) h.tick(f);
  const send = async (packet) => {
    await connection.dispatch([packet]);
    for (let i = 0; i < 2; i++) { connection.processTurnPackets(); h.tick(f); }
  };
  /** Answers each menu with the next pick and the amount prompt with a number; the lines said. */
  async function play(picks) {
    const said = [];
    for (let i = 0; i < 60; i++) {
      const options = core.MultiChatboxPrompt.getPending(player)?.options, amount = player.getEnteredAmountAction();
      if (!options && !amount && !manager.isActive()) break;
      if (options) {
        if (!picks.length) break;
        const at = options.indexOf(picks.shift());
        assert.ok(at >= 0, `an option missing from ${JSON.stringify(options)}`);
        await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: at + 1 });
        continue;
      }
      if (amount) {
        player.setEnteredAmountAction(null);
        amount.execute(picks.shift());
        continue;
      }
      const item = manager.getCurrent()?.getItemId?.();
      if (item != null) f.boxes = [...(f.boxes ?? []), item];
      const text = manager.getCurrent()?.getText?.()?.replace(/<br>/g, " ");
      if (text && said.at(-1) !== text) said.push(text);
      const group = sender.getChatboxGroupId(), box = group === 193;
      await send({ type: "dialogue_continue", widgetId: (group << 16) | (box ? 0 : group === 229 ? 4 : 5), childIndex: box ? 0 : -1 });
    }
    return said.join(" ");
  }
  const sounds = [], matt = [], sendSound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return sendSound(id, ...rest); };
  const reset = () => { manager.reset(); sender.sendInterfaceRemoval(); };
  return {
    player, inv,
    /** Item boxes shown, chat messages and sounds sent, and what Matt did. */
    boxes: () => f.boxes ?? [], messages: () => f.messages.map((entry) => entry.text), sounds: () => sounds, matt,
    wear: (id) => player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1)),
    askJuna: async (...picks) => { reset(); await h.clickObject(f, JUNA.objectId, [JUNA.x, JUNA.y]); return play(picks); },
    useOnJuna: async (itemId, ...picks) => {
      reset();
      await send({ type: "item_on_object", ...JUNA, itemId, slot: inv.getSlotForItemId(itemId), widgetId: core.Inventory.INTERFACE_ID });
      for (let i = 0; i < 15 && !manager.isActive(); i++) h.tick(f);
      return play(picks);
    },
    askMatt: async (...picks) => {
      const npc = core.NPC.create(MATT, new core.Location(...BESIDE_JUNA));
      npc.performAnimation = (animation) => matt.push(["animation", animation.getId()]);
      npc.performGraphic = (graphic) => matt.push(["graphic", graphic.getId(), graphic.getHeight()]);
      const clickType = core.CacheDefinitions.getNpc(MATT).actions.findIndex((action) => /^talk-to$/i.test(action ?? "")) + 1;
      require("../dist/plugins/PluginManager").PluginManager.emitNpcInteraction({ player, npc, npcId: MATT, clickType, handled: false });
      return play(picks);
    },
  };
}

const ICON_TALK = ["Can you do something with this icon?", "Okay, here you go...", "Combine them. I understand it can't be undone."];

function junaActor(t, items) {
  const f = actor(t);
  f.inv.resetItems();
  for (const [id, amount] of items) for (let i = 0; i < amount; i++) f.inv.adds(id, 1);
  f.held = () => [Items.GUTHIXIAN_ICON, Items.STAFF_OF_THE_DEAD, Items.STAFF_OF_BALANCE].map((id) => f.inv.getAmount(id));
  return f;
}

test("Juna combines one icon and one staff, asked or with the item used on her", async (t) => {
  for (const play of [(f) => f.askJuna(...ICON_TALK), (f) => f.useOnJuna(Items.GUTHIXIAN_ICON, ICON_TALK[2]), (f) => f.useOnJuna(Items.STAFF_OF_THE_DEAD, ICON_TALK[2])]) {
    const f = junaActor(t, [[Items.GUTHIXIAN_ICON, 1], [Items.STAFF_OF_THE_DEAD, 1]]);
    const said = await play(f);
    assert.match(said, /Juna combines your icon and staff to make a staff of balance/);
    assert.deepEqual(f.boxes(), [...(/Juna examines your Guthixian icon/.test(said) ? [Items.GUTHIXIAN_ICON] : []), Items.STAFF_OF_BALANCE]);
    assert.deepEqual(f.held(), [0, 0, 1]);
  }
  const refused = junaActor(t, [[Items.GUTHIXIAN_ICON, 1], [Items.STAFF_OF_THE_DEAD, 1]]);
  await refused.useOnJuna(Items.GUTHIXIAN_ICON, "No thanks.");
  assert.deepEqual(refused.held(), [1, 1, 0]);
});

test("Juna asks how many when there are several pairs", async (t) => {
  for (const [asked, held, words] of [
    [1, [2, 1, 1], /make a staff of balance/], [2, [1, 0, 2], /make 2 Staffs of Balance/], [99, [1, 0, 2], /make 2 Staffs of Balance/], [0, [3, 2, 0], null],
  ]) {
    const f = junaActor(t, [[Items.GUTHIXIAN_ICON, 3], [Items.STAFF_OF_THE_DEAD, 2]]);
    const said = await f.askJuna(...ICON_TALK, asked);
    assert.deepEqual(f.held(), held, `${asked} asked: ${said}`);
    assert.doesNotMatch(said, /will offer to make|\[2-27\]/);
    if (words) assert.match(said, words);
  }
});

test("a worn Staff of the Dead becomes the new staff where it is worn", async (t) => {
  const f = junaActor(t, [[Items.GUTHIXIAN_ICON, 1]]);
  f.wear(Items.STAFF_OF_THE_DEAD);
  await f.askJuna(...ICON_TALK);
  assert.deepEqual(f.held(), [0, 0, 0]);
  assert.equal(f.player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), Items.STAFF_OF_BALANCE);
});

test("the new staff drops a worn staff's Arceuus autocast, and keeps one it can have", async (t) => {
  const { CombatSpells, MagicSpellbook, Autocasting } = core;
  for (const [book, spell, kept] of [[MagicSpellbook.ARCEUUS, CombatSpells.GHOSTLY_GRASP, false], [MagicSpellbook.NORMAL, CombatSpells.FIRE_BOLT, true]]) {
    const f = junaActor(t, [[Items.GUTHIXIAN_ICON, 1]]);
    f.wear(Items.STAFF_OF_THE_DEAD);
    f.player.setSpellbook(book);
    Autocasting.setAutocast(f.player, spell.getSpell?.() ?? spell);
    assert.ok(f.player.getCombat().getAutocastSpell(), "autocasting before");
    await f.askJuna(...ICON_TALK);
    assert.equal(f.player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), Items.STAFF_OF_BALANCE);
    assert.equal(f.player.getCombat().getAutocastSpell() != null, kept);
  }
});

test("Juna turns down other bladed staffs, and says what is missing", async (t) => {
  for (const [items, worn, pattern] of [
    [[[Items.GUTHIXIAN_ICON, 1]], null, /A Staff of the Dead, you say\? Okay, thanks/],
    [[[Items.GUTHIXIAN_ICON, 1]], Items.STAFF_OF_LIGHT, /I cannot combine it with that/],
    [[[Items.GUTHIXIAN_ICON, 1]], Items.STAFF_OF_BALANCE, /I appear to have combined it with an icon already/],
    [[[Items.GUTHIXIAN_ICON, 1], [Items.STAFF_OF_LIGHT, 1]], null, /It is not what I seek/],
  ]) {
    const f = junaActor(t, items), before = f.held();
    if (worn) f.wear(worn);
    for (const said of [await f.askJuna(ICON_TALK[0]), await f.useOnJuna(Items.GUTHIXIAN_ICON)]) assert.match(said, pattern);
    assert.deepEqual(f.held(), before);
    // The icon's own box, asked and used on her (Wiki transcript).
    assert.deepEqual(f.boxes(), [Items.GUTHIXIAN_ICON, Items.GUTHIXIAN_ICON], pattern);
  }
});

test("the magic stone is shown to Juna during her quest", async (t) => {
  const f = actor(t, { stage: 1 });
  f.inv.resetItems();
  f.inv.adds(Items.MAGIC_STONE, 1);
  assert.match(await f.useOnJuna(Items.MAGIC_STONE), /use it with a chisel/);
});

test("Murky Matt enchants ruby rings for 250 coins each, as far as the coins go", async (t) => {
  const ASK = "I hear you deal in rings of forging?";
  for (const [rubies, coins, asked, left, words] of [
    [3, 1000, 2, [1, 2, 500], /pleasure doin' business/], [3, 600, 3, [1, 2, 100], /pleasure doin' business/],
    [3, 1000, 0, [3, 0, 1000], /be seeing ya/], [1, 249, null, [1, 0, 249], /250gp per ring/], [0, 1000, null, [0, 0, 1000], /bring me yer ruby rings/],
  ]) {
    const { inv, askMatt, messages, sounds, matt } = actor(t);
    inv.resetItems();
    inv.adds(Items.COINS, coins);
    for (let i = 0; i < rubies; i++) inv.adds(Items.RUBY_RING, 1);
    const said = await askMatt(ASK, ...(asked == null ? [] : [asked]));
    assert.match(said, words);
    assert.deepEqual([Items.RUBY_RING, Items.RING_OF_FORGING, Items.COINS].map((id) => inv.getAmount(id)), left, said);
    // rsprox 232/03238 tick 1375.
    const made = left[1] === 2;
    assert.equal(messages().includes("You exchange 2 ruby rings and 500 coins for 2 rings of forging."), made, JSON.stringify(messages()));
    assert.deepEqual(matt, made ? [["animation", 931], ["graphic", 238, 92]] : []);
    assert.equal(sounds().includes(146), made);
  }
});
