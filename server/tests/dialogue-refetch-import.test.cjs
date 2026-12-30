// From server/: node --test tests/dialogue-refetch-import.test.cjs (after yarn build).
// The plugins rewritten for the full Wiki dialogue re-fetch, each played by a real player in a real, headless world:
// the transcripts' new step ids and sections, read back as the client is sent them.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require(path.resolve(__dirname, "../dist/plugins/PluginManager"));
const Runtime = require("../plugins/quests/QuestRuntime");

const PENNANT = 9142, DARK_MAGE = 7753, TIADECHE = 4699, TINSAY = 4701, KOFTIK = 8976, GARKOR = 7111;
const RECORD_KEEPER = 16692, MONKEY_MINDER = 5235, ADAM = 311, MM1_CHAPTERS = 8;

/** Starts a conversation as a Talk-to does (or a named section), then reads every chatbox it shows, picking `choices`. */
async function talk(s, npcId, choices = [], variant) {
  const request = { player: s.player, npcId, variant, handled: false };
  PluginManager.emitCustomEvent("npc-dialogue:start", request);
  assert.ok(request.handled, `a conversation starts with ${npcId}`);
  return read(s, choices);
}

/** Reads the open chatbox tick by tick, continuing it and picking `choices` (option text, or { amount } for a count prompt). */
async function read(s, choices = []) {
  const seen = [];
  // Messages since the last read: a click's own messages come before its read starts.
  const from = s.read ?? 0;
  const queue = [...choices];
  let idle = 0;
  for (let i = 0; i < 150 && idle < 4; i++) {
    await s.ticks(1);
    const prompt = s.sdk.client.read.getPrompt();
    if (prompt) {
      idle = 0;
      seen.push({ kind: "prompt", text: prompt.title });
      const next = queue.shift();
      if (next?.amount === undefined) break;
      s.sdk.client.write.countDialog(next.amount);
      continue;
    }
    const dialog = s.sdk.client.read.getDialog();
    if (!dialog) { idle++; continue; }
    idle = 0;
    seen.push(dialog);
    if (dialog.kind === "options") {
      const next = queue.shift();
      if (typeof next !== "string") break;
      await s.sdk.client.actions.clickDialogByText(next);
    } else {
      s.sdk.client.write.continueDialog();
    }
  }
  for (const message of s.messages.slice(from)) seen.push({ kind: "message", text: message });
  s.read = s.messages.length;
  return seen;
}

/** A scenario whose client view is already reading what it is sent. */
async function world(t, setup) {
  const s = await scenario(t, setup);
  s.sdk.client.read.getDialog();
  // The transcript's message steps that are not boxes go to the chat as game messages.
  s.messages = [];
  const send = s.player.sendMessage;
  s.player.sendMessage = function (message, ...rest) { s.messages.push(String(message)); return send.call(this, message, ...rest); };
  return s;
}

const texts = (seen) => seen.map((dialog) => String(dialog.text ?? "").replace(/<br>/g, " "));
const optionsOf = (seen) => seen.filter((dialog) => dialog.kind === "options").map((dialog) => dialog.options.map((o) => o.text ?? o));
const ids = (s) => s.core.ItemIdentifiers;
const amount = (s, key) => s.player.getInventory().getAmount(ids(s)[key]);
const xp = (s, skill) => s.player.getSkillManager().getExperience(s.core.Skill[skill]);

test("Pennant: one offer per seed carried, the count, the message box, and 'don't ask again' skips it next time", async (t) => {
  const s = await world(t, { at: [3292, 6118, 0] });
  s.player.getInventory().adds(ids(s).CRYSTAL_WEAPON_SEED, 1);
  s.player.getInventory().adds(ids(s).CRYSTAL_WEAPON_SEED, 1);
  s.player.getInventory().adds(ids(s).CRYSTAL_WEAPON_SEED, 1);
  s.player.getInventory().adds(ids(s).CRYSTAL_ARMOUR_SEED, 1);
  const first = await talk(s, PENNANT, ["What can I grow here?", "Sure.", "Offer Crystal weapon seed.", { amount: 2 }, "Yes, and don't ask again."]);
  assert.ok(optionsOf(first).some((menu) => JSON.stringify(menu) === JSON.stringify(["Offer Crystal weapon seed.", "Offer Crystal armour seed.", "Cancel."])),
    `the seed menu lists both seeds carried: ${JSON.stringify(optionsOf(first))}`);
  assert.ok(texts(first).includes("How many seeds would you like to exchange? (0 - 3)"), "the recording's count prompt");
  assert.ok(texts(first).includes("You are about to trade 2 x Crystal weapon seed for 2 x Crystal acorn."), "the message box names the count");
  assert.ok(optionsOf(first).some((menu) => menu.includes("Yes, and don't ask again.")));
  assert.equal(amount(s, "CRYSTAL_WEAPON_SEED"), 1);
  assert.equal(amount(s, "CRYSTAL_ACORN"), 2);
  assert.equal(s.player.getAttribute("pennant:skip-confirm"), true);

  const second = await talk(s, PENNANT, ["What can I grow here?", "Sure.", "Offer Crystal armour seed.", { amount: 1 }]);
  assert.ok(!texts(second).some((text) => text.startsWith("You are about to trade")), "no box once told not to ask");
  assert.equal(amount(s, "CRYSTAL_ARMOUR_SEED"), 0);
  assert.equal(amount(s, "CRYSTAL_ACORN"), 3);

  const none = await talk(s, PENNANT, ["What can I grow here?", "Sure."]);
  assert.equal(amount(s, "CRYSTAL_WEAPON_SEED"), 1, "one weapon seed left, so the menu shows again");
  assert.ok(optionsOf(none).some((menu) => menu[0] === "Offer Crystal weapon seed." && menu.length === 2));
});

test("Pennant: without a seed the player declines in the transcript's own words", async (t) => {
  const s = await world(t, { at: [3292, 6118, 0] });
  const seen = await talk(s, PENNANT, ["What can I grow here?", "Sure."]);
  assert.ok(texts(seen).includes("Actually... I don't think I've got any crystal seeds to trade, right now."));
  assert.ok(!optionsOf(seen).some((menu) => menu.includes("Cancel.")));
});

test("Dark Mage: the broken staff's 400,000-coin upgrade takes the coins and the staff once and gives Iban's staff (u)", async (t) => {
  const s = await world(t, { at: [2457, 3305, 0], quests: { "Underground Pass": "complete" } });
  s.player.getInventory().adds(ids(s).IBANS_STAFF_2, 1);
  s.player.getInventory().adds(ids(s).COINS, 400000);
  const seen = await talk(s, DARK_MAGE, ["Can you repair my broken Staff of Iban?", "Can you make it hold more than 120 charges?",
    "Here's 400,000 coins. Please upgrade the staff."]);
  assert.ok(texts(seen).includes("Thanks, I really appreciate that."), texts(seen).join(" | "));
  assert.equal(amount(s, "IBANS_STAFF_2"), 0);
  assert.equal(amount(s, "COINS"), 0);
  assert.equal(amount(s, "IBANS_STAFF_U_"), 1, "one upgraded staff, not two");
});

test("Tai Bwo Wannai Trio: Tinsay teaches Karambwan cooking, Tiadeche trains fishing (rev 243 recordings)", async (t) => {
  const s = await world(t, { at: [2794, 3065, 0], quests: { "Tai Bwo Wannai Trio": "complete" } });
  const cooking = xp(s, "COOKING");
  const tinsay = await talk(s, TINSAY, [], "post-quest-dialogue-with-the-brothers-talking-to-tinsay");
  const box = tinsay.find((dialog) => String(dialog.text ?? "").startsWith("Tinsay trains you"));
  assert.ok(box, texts(tinsay).join(" | "));
  assert.equal(box.text.replace(/<br>/g, " "), "Tinsay trains you in cooking technique. You learn how to cook Karambwan properly.");
  assert.equal(xp(s, "COOKING") - cooking, 5000);

  const fishing = xp(s, "FISHING");
  const tiadeche = await talk(s, TIADECHE, [], "post-quest-dialogue-with-the-brothers-talking-to-tiadeche");
  assert.ok(texts(tiadeche).includes("Tiadeche trains you in fishing technique."));
  assert.ok(!texts(tiadeche).some((text) => /knowledge of how to properly cook/.test(text)), "Karambwan cooking is Tinsay's now");
  assert.equal(xp(s, "FISHING") - fishing, 5000);
});

test("Koftik in Iban's lair: his two lines follow each other, as recorded", async (t) => {
  const s = await world(t, { at: [2398, 9690, 0] });
  const seen = await talk(s, KOFTIK, [], { page: "Underground Pass", variant: "the-underground-pass-talking-to-koftik-in-iban-s-lair" });
  const lines = texts(seen);
  const help = lines.findIndex((text) => text.startsWith("You could help!"));
  assert.ok(help >= 0, lines.join(" | "));
  assert.ok(lines[help + 1].startsWith("Head south and through the tunnel."), lines.slice(help).join(" | "));
});

function mm2(s, stage) {
  const quest = Runtime.getRegisteredQuests().find((q) => q.key === "monkey_madness_ii");
  quest.setStage(s.player, stage);
  return quest;
}

/** A click on a map object's first option, as the object packet hands it to the plugins (the loc itself is stood in for). */
function objectClick(s, objectId, option) {
  const location = s.player.getLocation();
  const name = String(s.core.CacheDefinitions.getObject?.(objectId)?.name ?? "");
  const definition = { getName: () => name, getActions: () => [option], getInteractions: () => [option], getId: () => objectId };
  const event = {
    player: s.player, objectId, location, clickType: 1, handled: false, option, definition,
    object: { getId: () => objectId, getLocation: () => location, getDefinition: () => definition },
  };
  PluginManager.emitObjectInteraction(event);
  return event;
}

test("Monkey Madness II, Glough's lab: the device, the onyx and the incubators follow their own transcript sections", async (t) => {
  const s = await world(t, { at: [2213, 5464, 0] });
  const quest = mm2(s, 90);
  const { DEVICE } = s.core.ObjectIdentifiers;
  const incubator = s.core.ObjectIdentifiers.INCUBATION_CHAMBER;

  const tamper = objectClick(s, DEVICE, "Tamper");
  assert.equal(tamper.handled, true);
  const refused = texts(await read(s));
  assert.ok(refused.includes("You need a hammer and chisel to remove the gem safely from the orb."), refused.join(" | "));
  assert.equal(amount(s, "CHARGED_ONYX"), 0);

  s.player.getInventory().adds(ids(s).HAMMER, 1);
  s.player.getInventory().adds(ids(s).CHISEL, 1);
  objectClick(s, incubator, "Investigate");
  assert.ok(texts(await read(s)).includes("The incubator is processing Glough's perfected mutagen formula."));
  objectClick(s, DEVICE, "Tamper");
  const removed = texts(await read(s));
  assert.ok(removed.includes("You carefully remove the gems from the glowing orb."), removed.join(" | "));
  assert.ok(removed.includes("Looks like it's powering the incubation chambers around the room."));
  assert.equal(amount(s, "CHARGED_ONYX"), 1);
  objectClick(s, DEVICE, "Tamper");
  assert.ok(texts(await read(s)).includes("You have already removed the gem from the orb."));
  objectClick(s, incubator, "Investigate");
  assert.ok(texts(await read(s)).includes("The incubator is no longer active, however, Glough's mutagen is still perfectly intact."));

  // The chisel used on the onyx, as the client sends it.
  const slot = (id) => s.player.getInventory().getItems().findIndex((item) => item?.getId?.() === id);
  s.sdk.client.write.useItemOnItem(slot(ids(s).CHISEL), slot(ids(s).CHARGED_ONYX));
  assert.ok(texts(await read(s)).some((text) => text.startsWith("Using your knowledge of crafting")));
  assert.equal(amount(s, "CHARGED_ONYX"), 0);
  assert.equal(amount(s, "DECONSTRUCTED_ONYX"), 1);

  const location = s.player.getLocation();
  const replace = { player: s.player, itemId: ids(s).DECONSTRUCTED_ONYX, objectId: DEVICE, location, handled: false,
    object: { getId: () => DEVICE, getLocation: () => location } };
  PluginManager.emitItemOnObject(replace);
  assert.equal(replace.handled, true);
  assert.ok(texts(await read(s)).includes("You carefully replace the gem, you notice the flow of energy reverse."));
  assert.equal(amount(s, "DECONSTRUCTED_ONYX"), 0);
  assert.equal(quest.getStage(s.player), 95);

  objectClick(s, incubator, "Investigate");
  assert.ok(texts(await read(s)).includes("Energy appears to have drained from the incubator. The mutagen has been successfully corrupted."));
  assert.equal(quest.getStage(s.player), 100);
});

test("Monkey Madness II: Garkor's renumbered chapter III talks and the platform's own investigate lines", async (t) => {
  const s = await world(t, { at: [2802, 2705, 0] });
  const quest = mm2(s, 100);
  const errors = t.mock.method(console, "error");
  const garkor = () => {
    const npc = { getId: () => GARKOR, getCurrentDefinition: () => null, getLocation: () => s.player.getLocation() };
    PluginManager.emitNpcInteraction({ player: s.player, npc, npcId: GARKOR, clickType: 1, definition: { getName: () => "Garkor", getActions: () => ["Talk-to"] }, handled: false });
    assert.equal(errors.mock.calls.filter(({ arguments: args }) => args.some((arg) => String(arg).includes("getName"))).length, 0);
    return read(s);
  };
  assert.ok(texts(await garkor()).some((text) => text.startsWith("I've taken care of Glough's secret weapon")));
  assert.equal(quest.getStage(s.player), 105);
  assert.ok(texts(await garkor()).includes("Not yet."));
  quest.setStage(s.player, 110);
  const told = texts(await garkor());
  assert.ok(told.includes("Yes, and he has called off the attack!"), told.join(" | "));
  assert.equal(quest.getStage(s.player), 115);

  mm2(s, 80);
  objectClick(s, s.core.ObjectIdentifiers.GAS_CYLINDER, "Investigate");
  const gas = texts(await read(s));
  assert.ok(gas.includes("The cylinder is full of explosive gas, a small explosion could ignite it."), gas.join(" | "));
  objectClick(s, s.core.ObjectIdentifiers.COMPROMISED_FLOORBOARDS, "Investigate");
  assert.ok(texts(await read(s)).includes("The platform is in urgent need of repair, a small explosion would be enough to bring it down."));
});

test("The Record Keeper introduces himself once, then greets an Aspirant, and a Guardian once the records room is open", async (t) => {
  const s = await world(t, { at: [4118, 5573, 0] });
  assert.ok(texts(await talk(s, RECORD_KEEPER, ["No."])).includes("Hmm? What what?"));
  assert.ok(texts(await talk(s, RECORD_KEEPER, ["Goodbye."])).includes("The Aspirant approaches! What will the records tell of you, I wonder?"));
  s.player.setAttribute("fractured-archive:records-room-unlocked", true);
  assert.ok(texts(await talk(s, RECORD_KEEPER, ["Goodbye."])).includes("The Guardian of the Archive returns! The records speak highly of your deeds here, my friend."));
});

test("Mortimer's task count, the Monkey minder during Monkey Madness I and Adam for a non-Iron player use the new sections", async (t) => {
  const s = await world(t, { at: [3222, 3218, 0] });
  const mortimer = { getName: () => "Mortimer" };
  const ask = (text) => PluginManager.emitNpcDialogueCondition({ player: s.player, npcId: 16175, definition: mortimer, text, stepId: "x" });
  assert.equal(ask("Less than 50 tasks completed:"), true);
  assert.equal(ask("50+ tasks completed:"), false);

  const mm1 = Runtime.getRegisteredQuests().find((q) => q.key === "monkey_madness_i");
  assert.ok(mm1, "Monkey Madness I registered");
  mm1.setStage(s.player, MM1_CHAPTERS);
  const minders = [];
  for (let i = 0; i < 2; i++) {
    const picked = PluginManager.emitNpcDialogueVariant({ player: s.player, npcId: MONKEY_MINDER, pages: [{ page: "Monkey minder", variants: [] }] });
    minders.push(typeof picked === "string" ? picked : picked?.variant ?? null);
    s.player.setAttribute("quest.monkey_madness_i.minder-talked", true);
  }
  assert.deepEqual(minders, ["standard-dialogue-if-the-player-has-not-talked-to-a-monkey-minder-before",
    "standard-dialogue-if-the-player-has-talked-with-a-monkey-minder-before"], "the quest plays the ordinary menu");

  const adam = PluginManager.emitNpcDialogueVariant({ player: s.player, npcId: ADAM, pages: [{ page: "Ironman tutor", variants: [] }] });
  assert.equal(typeof adam === "string" ? adam : adam?.variant, "standard-dialogue-dialogue-without-iron-man-woman-status-historical");
});

// The re-fetch added conditions to sections that ordinary talk plays. Unanswered, a condition's branch plays for
// everyone (NpcDialogues takes the first unknown), so each needs its answer.
test("Makeover Mage: only a farmer's outfit stops the makeover, as the re-fetched section says", async (t) => {
  const s = await world(t, { at: [2918, 3322, 0] });
  const MAGE = s.core.NpcIdentifiers.MAKEOVER_MAGE;
  const ordinary = texts(await talk(s, MAGE, ["Sure, I'll have a makeover."]));
  assert.ok(ordinary.includes("Good choice, good choice. You wouldn't want to carry on looking like that, I'm sure!"), ordinary.join(" | "));
  assert.ok(!ordinary.some((text) => text.startsWith("'Fraid I can't see you")), "no farmer's outfit, no refusal");
  s.player.getPacketSender().sendInterfaceRemoval();
  s.player.getEquipment().setItem(s.core.Equipment.HEAD_SLOT, new s.core.Item(s.core.ItemIdentifiers.FARMERS_STRAWHAT, 1));
  s.player.getEquipment().refreshItems?.();
  const farmer = texts(await talk(s, MAGE, ["Sure, I'll have a makeover."]));
  assert.ok(farmer.some((text) => text.startsWith("'Fraid I can't see you under all that dirt from farming.")), farmer.join(" | "));
});

test("the re-fetched conditions of Shadows of Custodia's notice board, Myndill and Noranna are answered", async (t) => {
  const s = await world(t, { at: [3222, 3218, 0] });
  const ask = (page, stepId, text = "") => PluginManager.emitNpcDialogueCondition({ player: s.player, npcId: 0,
    definition: { getName: () => page }, text, stepId, pages: [{ page, variants: [] }], playing: { page } });
  // A new player lacks Shadows of Custodia's requirements: the board finds nothing, as the Wiki's section has it.
  assert.equal(ask("Shadows of Custodia", "Qmb7BI"), true);
  assert.equal(ask("Shadows of Custodia", "QqjGmd"), false);
  // Myndill: not partway through The Giant Dwarf.
  assert.equal(ask("Myndill", "rw1oCs"), false);
  assert.equal(ask("Myndill", "XY4BDM"), true);
  // Noranna: a player who is not an Ultimate Ironman has the essence sent to the bank.
  assert.equal(ask("Noranna Tytanin", "1ihJX1"), false);
  assert.equal(ask("Noranna Tytanin", "I64ie9"), true);
  assert.equal(ask("Noranna Tytanin", "2dc69A"), false);
});
