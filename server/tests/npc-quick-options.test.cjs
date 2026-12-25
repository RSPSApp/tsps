// Run after `yarn build`: node --test tests/npc-quick-options.test.cjs
// Right-click options that answered "Nothing interesting happens." though the character's talk did the job (Leon's Ammo,
// Thakkrad's Craft-goods, Islwyn's Trade...). Real clicks through the NPC option packet, every plugin loaded; the words
// are the Wiki transcripts' in data/definitions/npc-dialogues.json. Each option is tried where it works and where the
// talk refuses.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");

const DONE = { all: "complete" };
const RAUMS_ARMOUR_SHOP = 1497;
const NOTHING = "Nothing interesting happens.";
const plain = (text) => String([text].flat().join(" ")).replace(/<br>/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

/** A player beside one NPC. `talk(option, ...choices)` clicks and plays it to the end, and gives every page and menu it showed. */
async function meet(t, npcId, [x, y, z = 0], setup = {}) {
  const s = await scenario(t, { at: [x + 1, y, z], ...setup });
  const { core, player } = s;
  const npc = core.NPC.create(npcId, new core.Location(x, y, z));
  npc.setScriptedMovement(true);
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().remove(npc));
  const messages = [];
  const sendMessage = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (text, ...rest) => { messages.push(plain(text)); return sendMessage(text, ...rest); });

  function menuOptions() {
    return core.MultiChatboxPrompt.getPending(player)?.options?.map(plain) ?? player.getDialogueManager().getCurrent()?.getOptions?.()?.map(plain);
  }
  function answer(slot) {
    const buttonId = core.MultiChatboxPrompt.OPTIONS_WIDGET_ID;
    if (core.MultiChatboxPrompt.getPending(player)) core.MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId, slot, action: slot });
    else player.getDialogueManager().handleResume(buttonId, slot);
  }
  async function talk(option, ...choices) {
    const definition = npc.getCurrentDefinition(player);
    const slot = definition.getActions().indexOf(option);
    assert.ok(slot >= 0, `${definition.getName()} has no "${option}": ${definition.getActions()}`);
    NPCOptionPacketListener.dispatch(player, npc, npc.getIndex(), slot + 1, definition, option.toLowerCase());
    const shown = [];
    for (let page = 0; page < 60; page++) {
      const options = menuOptions();
      const current = player.getDialogueManager().getCurrent();
      if (options) {
        shown.push(options.join(" | "));
        const next = choices.shift();
        if (next === undefined) break;
        // [act, choice]: what the player does while the menu is open, then the choice.
        const [act, choice] = Array.isArray(next) ? next : [null, next];
        act?.();
        const picked = options.findIndex((text) => text.includes(choice));
        assert.ok(picked >= 0, `no "${choice}" in ${shown.at(-1)}`);
        answer(picked + 1);
      } else if (current) {
        shown.push(plain(current.getText?.() ?? current.text));
        const group = player.getPacketSender().getChatboxGroupId();
        player.getDialogueManager().handleResume(((group < 0 ? 231 : group) << 16) | (group === 231 || group === 217 ? 5 : 0), -1);
      }
      await s.ticks(1);
      if (!menuOptions() && !player.getDialogueManager().getCurrent()) break;
    }
    player.getPacketSender().sendInterfaceRemoval();
    player.getDialogueManager().reset();
    return shown.filter(Boolean);
  }
  const held = (id) => player.getInventory().getAmount(id);
  const give = (...items) => items.forEach(([id, amount = 1]) => player.getInventory().adds(id, amount));
  const fillPack = () => { while (!player.getInventory().isFull()) player.getInventory().adds(core.ItemIdentifiers.LOGS, 1); };
  return { ...s, npc, messages, talk, held, give, fillPack, I: core.ItemIdentifiers };
}

test("Leon's Ammo opens his kebbit bolt choice and makes them for one spike and the fee", async (t) => {
  const m = await meet(t, 1502, [2567, 3085]);
  await m.talk("Ammo", "(1)");
  assert.equal(m.held(m.I.KEBBIT_BOLTS), 0, "nothing without the spike and coins");
  m.give([m.I.KEBBIT_SPIKE], [m.I.COINS, 20]);
  await m.talk("Ammo", "(1)");
  assert.deepEqual([m.held(m.I.KEBBIT_BOLTS), m.held(m.I.KEBBIT_SPIKE), m.held(m.I.COINS)], [12, 0, 0]);
});

test("Doug Deeping's Steal-from and both ogre traders' Trade have their own words", async (t) => {
  const doug = await meet(t, 3629, [3351, 9756], { quests: DONE });
  assert.match((await doug.talk("Steal-from"))[0], /^Hey! Trying to steal from me are you\?/);
  const guard = await meet(t, 4403, [2513, 3034]);
  assert.deepEqual(await guard.talk("Trade"), await guard.talk("Talk-to"));
  const empty = await meet(t, 4404, [2513, 3036]);
  assert.deepEqual(await empty.talk("Trade"), ["Trade with me? Who do you think you are?"]);
  assert.deepEqual(await empty.talk("Talk-to"), ["Grrr, little animal; I shall destroy you!"]);
});

test("Raum Urda-Stein's Trade opens his armour shop", async (t) => {
  const m = await meet(t, 1943, [2396, 3798], { quests: DONE, spawns: true });
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const open = t.mock.method(ShopManager, "open");
  await m.talk("Trade");
  assert.deepEqual(open.mock.calls.map(({ arguments: [, id] }) => id), [RAUMS_ARMOUR_SHOP]);
});

test("Nia's Fur Clothing opens the made-to-order menu, as her talk now does", async (t) => {
  const m = await meet(t, 9165, [3222, 6074], { quests: DONE });
  const menu = await m.talk("Fur Clothing");
  assert.match(menu[0], /^Polar kebbit \| Common kebbit/);
  assert.equal((await m.talk("Talk-to", "custom orders", "Could you make something")).at(-1), menu[0]);
});

test("Yrsa's Makeover is for Fremenniks only", async (t) => {
  const stranger = await meet(t, 3933, [2625, 3675]);
  await stranger.talk("Makeover");
  assert.ok(stranger.messages.includes("Only Fremenniks may change their shoes here."), stranger.messages.join(" / "));
  assert.ok(stranger.player.getInterfaceId() <= 0);
  const fremennik = await meet(t, 3933, [2625, 3675], { quests: DONE });
  let opened = -1;
  const { sendInterface } = fremennik.player.getPacketSender();
  t.mock.method(fremennik.player.getPacketSender(), "sendInterface", function (id, ...rest) { opened = id; return sendInterface.call(this, id, ...rest); });
  await fremennik.talk("Makeover");
  assert.equal(opened, 516);
});

test("Skully's Settings are for players who bought the enchantment", async (t) => {
  const m = await meet(t, 10382, [3139, 3626]);
  assert.deepEqual(await m.talk("Settings"), ["Don't waste my time trying to change settings on a thing you haven't bought yet!"]);
  m.player.setAttribute("loot-keys-unlocked", true);
  assert.deepEqual(await m.talk("Settings"), await m.talk("Talk-to"));
});

test("the Catalytic Guardian's Travel goes to the Scar only for who may ride", async (t) => {
  const before = await meet(t, 12384, [3611, 9473]);
  const tile = before.player.getLocation().toString();
  await before.talk("Travel");
  assert.equal(before.player.getLocation().toString(), tile);
  const after = await meet(t, 12384, [3611, 9473], { quests: DONE });
  await after.talk("Travel");
  await after.ticks(10);
  assert.ok(after.player.getLocation().getX() < 2200, after.player.getLocation().toString());
});

test("in the quest's chapter Travel is the ride itself, and leaves a player who teleported out where they are", async (t) => {
  const chapter = () => meet(t, 12384, [3611, 9473], { quests: { "Desert Treasure II": 7 } });
  const rider = await chapter();
  await rider.talk("Travel");
  assert.deepEqual(rider.messages, [NOTHING], "before he has said yes to them");
  rider.player.setAttribute("desert-treasure-ii:scar-guardian-accepted", true);
  await rider.talk("Travel"); // the click's own tick is the first of three
  await rider.ticks(1);
  assert.ok(!rider.player.getPrivateArea(), "the screen is still fading");
  await rider.ticks(1);
  assert.ok(rider.player.getPrivateArea(), "in their own copy of the Scar");
  const leaver = await chapter();
  leaver.player.setAttribute("desert-treasure-ii:scar-guardian-accepted", true);
  await leaver.talk("Travel");
  leaver.player.moveTo(new leaver.core.Location(3222, 3218, 0));
  await leaver.ticks(20);
  assert.equal(leaver.player.getLocation().getX(), 3222);
});

test("The Collector hands over one collection log, by option and by talk, and none without room", async (t) => {
  const byOption = await meet(t, 8491, [3265, 3455]);
  assert.equal((await byOption.talk("Get-log"))[0], "The collector gives you a collection log.");
  assert.equal(byOption.held(byOption.I.COLLECTION_LOG), 1);
  assert.equal((await byOption.talk("Get-log"))[0], "Don't you have one lying around somewhere already?");
  assert.equal(byOption.held(byOption.I.COLLECTION_LOG), 1);
  const byTalk = await meet(t, 8491, [3265, 3455]);
  assert.ok((await byTalk.talk("Talk-to", "Yes.")).includes("The collector gives you a collection log."));
  assert.equal(byTalk.held(byTalk.I.COLLECTION_LOG), 1);
  const full = await meet(t, 8491, [3265, 3455]);
  full.fillPack();
  assert.equal((await full.talk("Get-log"))[0], "You might struggle to carry that right now.");
  assert.equal((await full.talk("Talk-to", "Yes.")).at(-1), "Oh... I'll come back when I'm carrying a little less.");
  assert.equal(full.held(full.I.COLLECTION_LOG), 0);
});

test("Bobawu's Lap-count reads the Ape Atoll laps, once Monkey Madness II is done", async (t) => {
  const early = await meet(t, 10369, [2758, 2747]);
  assert.match((await early.talk("Lap-count"))[0], /^I can't offer you anything for now/);
  assert.ok((await early.talk("Talk-to", "How many laps")).at(-1).startsWith("I can't offer you anything for now"));
  const m = await meet(t, 10369, [2758, 2747], { quests: DONE });
  for (const [laps, words] of [[0, "you haven't completed any laps"], [1, "you've completed 1 lap,"], [1234, "you've completed 1,234 laps,"]]) {
    m.player.setAttribute("agility.laps", { "ape-atoll": laps });
    assert.ok((await m.talk("Lap-count")).at(-1).includes(words), `Lap-count with ${laps}`);
    assert.ok((await m.talk("Talk-to", "How many laps")).at(-1).includes(words), `Talk-to with ${laps}`);
  }
});

test("the Dark Mage's Staves recharges, upgrades and repairs for the prices of his talk", async (t) => {
  const mage = (setup) => meet(t, 4558, [2457, 3309], { quests: DONE, ...setup });
  const none = await mage();
  assert.equal((await none.talk("Staves"))[0], "Staaaaaaaaves!");

  const worn = await mage();
  worn.give([worn.I.IBANS_STAFF], [worn.I.COINS, 100000]);
  const staff = worn.player.getInventory().getItems().find((item) => item.getId() === worn.I.IBANS_STAFF);
  assert.deepEqual(await worn.talk("Staves", "Recharge"), ["Recharge your Staff of Iban | Upgrade your Staff of Iban", "Your staff is already as fully charged as it can go."]);
  require("../plugins/items/IbansStaff.plugin")._test.setCharges(staff, 5);
  await worn.talk("Staves", "Recharge", "Pay 100,000");
  assert.equal(worn.held(worn.I.COINS), 0, "the recharge is paid");
  assert.match((await worn.talk("Staves", "Recharge")).at(-1), /fully charged/);

  const upgrade = await mage();
  upgrade.give([upgrade.I.IBANS_STAFF], [upgrade.I.COINS, 200000]);
  await upgrade.talk("Staves", "Upgrade", "Here's 200,000");
  assert.deepEqual([upgrade.held(upgrade.I.IBANS_STAFF), upgrade.held(upgrade.I.IBANS_STAFF_U_), upgrade.held(upgrade.I.COINS)], [0, 1, 0]);

  for (const path of [["Staves", "Repair"], ["Talk-to", "repair my broken"]]) {
    const broken = await mage();
    broken.give([broken.I.IBANS_STAFF_2], [broken.I.COINS, 200000]);
    broken.fillPack();
    assert.ok((await broken.talk(...path, "Please repair")).includes("You be careful with that thing!"), path[0]);
    assert.deepEqual([broken.held(broken.I.IBANS_STAFF), broken.held(broken.I.IBANS_STAFF_2), broken.held(broken.I.COINS)], [1, 0, 0], path[0]);
    const poor = await mage();
    poor.give([poor.I.IBANS_STAFF_2], [poor.I.COINS, 199999]);
    assert.doesNotMatch((await poor.talk(...path)).at(-1), /Please repair/, path[0]);
    assert.deepEqual([poor.held(poor.I.IBANS_STAFF_2), poor.held(poor.I.COINS)], [1, 199999], path[0]);
    // This menu lists the repair without the price: it is refused, and nothing is taken.
    await poor.talk(...path, "hold more", "Please repair");
    assert.deepEqual([poor.held(poor.I.IBANS_STAFF), poor.held(poor.I.IBANS_STAFF_2), poor.held(poor.I.COINS)], [0, 1, 199999], path[0]);
  }
});

test("the Dark Mage names and takes the price of the staff brought, by option and by talk", async (t) => {
  const { setCharges, chargesOf } = require("../plugins/items/IbansStaff.plugin")._test;
  const cases = [["IBANS_STAFF", 100000, "100,000", 120], ["IBANS_STAFF_O_", 100000, "100,000", 120], ["IBANS_STAFF_U_", 250000, "250,000", 2500], ["IBANS_STAFF_U_O_", 250000, "250,000", 2500]];
  for (const [name, price, words, full] of cases) {
    for (const path of [["Staves", "Recharge"], ["Talk-to", "recharge my"]]) {
      const label = `${name}, ${path[0]}`;
      const m = await meet(t, 4558, [2457, 3309], { quests: DONE });
      m.give([m.I[name]], [m.I.COINS, price - 1]);
      const staff = m.player.getInventory().getItems().find((item) => item.getId() === m.I[name]);
      setCharges(staff, 5);
      assert.equal((await m.talk(...path)).at(-1), `I'll want ${words} coins to recharge the Staff of Iban.`, label);
      assert.deepEqual([m.held(m.I.COINS), chargesOf(staff)], [price - 1, 5], label);
      m.give([m.I.COINS, 1]);
      assert.equal((await m.talk(...path)).at(-1), `Pay ${words} coins to recharge it. | Don't pay.`, label);
      assert.deepEqual([m.held(m.I.COINS), chargesOf(staff)], [price, 5], label);
      await m.talk(...path, `Pay ${words}`);
      assert.deepEqual([m.held(m.I.COINS), chargesOf(staff)], [0, full], label);
    }
  }
});

test("the Dark Mage takes nothing when the staff or the coins changed while his price was on screen", async (t) => {
  const { setCharges, chargesOf } = require("../plugins/items/IbansStaff.plugin")._test;
  const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
  const recharged = ({ messages }) => messages.some((text) => text.includes("recharges your Staff of Iban"));
  const both = await meet(t, 4558, [2457, 3309], { quests: DONE });
  for (const skill of [both.core.Skill.ATTACK, both.core.Skill.MAGIC]) both.player.getSkillManager().setCurrentLevel(skill, 99).setMaxLevel(skill, 99);
  both.give([both.I.IBANS_STAFF], [both.I.IBANS_STAFF_U_], [both.I.COINS, 300000]);
  const [plain, upgraded] = both.player.getInventory().getItems();
  [plain, upgraded].forEach((staff) => setCharges(staff, 5));
  const wield = () => ItemActionPacketListener.handleAction(both.player, both.core.Inventory.INTERFACE_ID, both.I.IBANS_STAFF, 0, 1, "wield");
  await both.talk("Staves", "Recharge", [wield, "Pay 100,000"]);
  assert.equal(both.player.getEquipment().get(3).getId(), both.I.IBANS_STAFF, "wielded with the menu open");
  assert.deepEqual([both.held(both.I.COINS), chargesOf(upgraded), recharged(both)], [300000, 5, false]);
  await both.talk("Staves", "Recharge", "Pay 250,000");
  assert.deepEqual([both.held(both.I.COINS), chargesOf(upgraded), recharged(both)], [50000, 2500, true]);

  const poorer = await meet(t, 4558, [2457, 3309], { quests: DONE });
  poorer.give([poorer.I.IBANS_STAFF], [poorer.I.COINS, 100000]);
  setCharges(poorer.player.getInventory().getItems()[0], 5);
  const spend = () => poorer.player.getInventory().deleteNumber(poorer.I.COINS, 1);
  await poorer.talk("Staves", "Recharge", [spend, "Pay 100,000"]);
  assert.deepEqual([poorer.held(poorer.I.COINS), chargesOf(poorer.player.getInventory().getItems()[0]), recharged(poorer)], [99999, 5, false]);
});

test("Ru Merald's Directions point from his mine to the crab's", async (t) => {
  const { state, spawnCrab } = require("../plugins/bosses/GemstoneCrab.plugin")._test;
  const mines = [[1270, 3162], [1347, 3100], [1252, 3034]];
  const ways = [["here", "south east", "south"], ["north west", "here", "south west"], ["north", "north east", "here"]];
  for (const [index, mine] of mines.entries()) {
    const m = await meet(t, 14781, mine);
    if (!state.crab) spawnCrab();
    const before = { spot: state.spot, burrow: state.burrow };
    try {
      for (const [spot, way] of ways[index].entries()) {
        state.spot = spot;
        for (const option of ["Directions", "Talk-to"]) {
          const last = (await m.talk(option)).at(-1);
          assert.ok(last.includes(way === "here" ? "here" : `to the ${way}!`), `${option} at mine ${index}, crab at ${spot}: ${last}`);
        }
      }
      state.burrow = {};
      assert.match((await m.talk("Directions")).at(-1), /^Strange\.\.\. I've lost track/);
    } finally {
      Object.assign(state, before);
    }
  }
});

test("Thakkrad's Craft-goods cures yak-hides for 5 coins each once he will", async (t) => {
  const stranger = await meet(t, 1881, [2334, 3798]);
  await stranger.talk("Craft-goods");
  assert.deepEqual(stranger.messages, [NOTHING]);
  const m = await meet(t, 1881, [2334, 3798], { quests: DONE });
  assert.equal((await m.talk("Craft-goods", "Cure my")).at(-1), "You have no yak-hide to cure.");
  m.give([m.I.YAK_HIDE], [m.I.YAK_HIDE], [m.I.YAK_HIDE], [m.I.COINS, 14]);
  assert.equal((await m.talk("Craft-goods", "Cure my")).at(-1), "You don't have enough gold to pay me!");
  m.give([m.I.COINS, 1]);
  m.fillPack();
  const { length } = m.messages;
  assert.equal((await m.talk("Craft-goods", "Cure my", "Cure one")).at(-1), "There you go.");
  assert.deepEqual(m.messages.slice(length), [], "he says it, and the chat box stays as it is (rsprox 3027:8055)");
  assert.deepEqual([m.held(m.I.CURED_YAK_HIDE), m.held(m.I.YAK_HIDE), m.held(m.I.COINS)], [1, 2, 10]);
  await m.talk("Craft-goods", "Cure my", "Cure all");
  assert.deepEqual([m.held(m.I.CURED_YAK_HIDE), m.held(m.I.YAK_HIDE), m.held(m.I.COINS)], [3, 0, 0]);
});

test("Islwyn trades crystal equipment in Prifddinas after Roving Elves", async (t) => {
  for (const id of [8819, 9146]) {
    const stranger = await meet(t, id, [3259, 6079]);
    assert.equal((await stranger.talk("Trade")).at(-1), "Leave me be, I have no time for humans.");
    for (const option of ["Trade", "Talk-to"]) {
      const m = await meet(t, id, [3259, 6079], { quests: DONE });
      assert.match((await m.talk(option, "buy a bow")).at(-1), /you'll have to get 900,000 coins/);
      m.give([m.I.COINS, 1000000]);
      m.fillPack();
      assert.match((await m.talk(option, "buy a bow")).at(-1), /you don't have space to hold it/);
      assert.equal(m.held(m.I.COINS), 1000000);
      m.player.getInventory().deleteNumber(m.I.LOGS, 1);
      await m.talk(option, "buy a bow", "Here's 900,000");
      assert.deepEqual([m.held(m.I.CRYSTAL_BOW_3), m.held(m.I.COINS)], [1, 100000], option);
      // His city page's answers, not the forest's ("She'll be wandering the forest somewhere", "taken to Arianwyn").
      assert.deepEqual((await m.talk(option, "crystal seeds")).slice(-3),
        ["What should I do with crystal seeds?", "Ilfeen can chant them into new items for you.", "I'll keep an eye out for her, thanks."], option);
      assert.equal((await m.talk(option, "passing by")).at(-1), "No, I'm just passing by.", option);
    }
  }
  const forest = await meet(t, 8675, [2205, 3190], { quests: DONE });
  assert.match((await forest.talk("Trade", "crystal seeds")).join(" / "), /wandering the forest somewhere/);
});

test("every member of the Warriors' Guild staff pays the tokens out, Sloane and his stand-in included", async (t) => {
  const { LEDGER_ATTRIBUTE, ITEMS } = require("../plugins/areas/warriors-guild/Common.WarriorsGuild");
  const YADECH_IN_SLOANES_PLACE = 13650;
  for (const id of [2459, 2460, 2461, 2462, 2135, 6073, 6074, 13649, YADECH_IN_SLOANES_PLACE]) {
    const m = await meet(t, id, [2855, 3553]);
    // While Guthix Sleeps sends this for the part of the quest in which Sloane is away.
    if (id === YADECH_IN_SLOANES_PLACE) m.player.getPacketSender().sendVarbit(10792, 1);
    assert.ok((await m.talk("Claim-Tokens")).length > 0, `${id} with nothing earned`);
    m.player.setAttribute(LEDGER_ATTRIBUTE, 7);
    m.fillPack();
    await m.talk("Claim-Tokens");
    assert.deepEqual([m.held(ITEMS.TOKEN), m.player.getAttribute(LEDGER_ATTRIBUTE)], [0, 7], `${id} with a full pack`);
    m.player.getInventory().deleteNumber(m.I.LOGS, 1);
    await m.talk("Claim-Tokens");
    assert.deepEqual([m.held(ITEMS.TOKEN), m.player.getAttribute(LEDGER_ATTRIBUTE)], [7, 0], `${id} paying out`);
  }
});

test("tokens that no longer fit on the stack stay with the Warriors' Guild staff", async (t) => {
  const { LEDGER_ATTRIBUTE, ITEMS } = require("../plugins/areas/warriors-guild/Common.WarriorsGuild");
  const most = 2147483647;
  const m = await meet(t, 6073, [2855, 3553]);
  m.player.getInventory().adds(ITEMS.TOKEN, most - 3);
  m.player.setAttribute(LEDGER_ATTRIBUTE, 7);
  for (const packed of [false, true]) {
    if (packed) m.fillPack();
    for (const how of [["Claim-Tokens"], ["Talk-to", "May I claim my tokens please?"]]) {
      assert.ok((await m.talk(...how)).includes("You don't have space to carry them."), `${how[0]}, ${packed ? "a full pack" : "free slots"}`);
      assert.deepEqual([m.held(ITEMS.TOKEN), m.player.getAttribute(LEDGER_ATTRIBUTE)], [most - 3, 7], how[0]);
    }
  }
  m.player.setAttribute(LEDGER_ATTRIBUTE, 3);
  await m.talk("Claim-Tokens");
  assert.deepEqual([m.held(ITEMS.TOKEN), m.player.getAttribute(LEDGER_ATTRIBUTE)], [most, 0], "three still fit, in a full pack too");
});

test("another Strength hood needs a free slot, whatever the tokens need", async (t) => {
  const { LEDGER_ATTRIBUTE, ITEMS } = require("../plugins/areas/warriors-guild/Common.WarriorsGuild");
  for (const id of [13649, 13650]) {
    const m = await meet(t, id, [2855, 3553]);
    if (id === 13650) m.player.getPacketSender().sendVarbit(10792, 1); // Yadech, in Sloane's place
    m.player.getSkillManager().setCurrentLevel(m.core.Skill.STRENGTH, 99).setMaxLevel(m.core.Skill.STRENGTH, 99);
    m.give([m.I.STRENGTH_CAPE], [ITEMS.TOKEN, 2147483647 - 3]);
    m.player.setAttribute(LEDGER_ATTRIBUTE, 7);
    m.fillPack();
    const askForHood = () => m.talk("Talk-to", "May I buy a Skillcape", "Hood");
    assert.match((await askForHood()).at(-1), /enough space in your inventory/, `${id} with a full pack that holds tokens`);
    assert.equal(m.held(m.I.STRENGTH_HOOD), 0);
    m.player.getInventory().deleteNumber(m.I.LOGS, 1);
    assert.ok((await askForHood()).includes("Most certainly, and free of charge!"), `${id} with a free slot`);
    assert.equal(m.held(m.I.STRENGTH_HOOD), 1, `${id} hands it over`);
  }
});
