// Run after `yarn build`: node --test tests/ferox-weapon-upgraders.test.cjs
// Andros Mai, Derse Venator and Phabelle Bile in Ferox Enclave (docs/revenant-weapons.md), talked to and used on with real
// clicks, every plugin loaded. Andros Mai's words and their order are compared with rsprox 427.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { CHARGES_META, UNPAID_META } = require("../plugins/items/RevenantWeapons.plugin")._test;
const { LAIRS } = require("../plugins/bosses/wildernessbosses/Common.WildernessBosses");

const PUB = [3151, 3643];
const FEE = 500000;
let core, I, api;
before(async () => { ({ core, api } = await World.start([PUB])); I = core.ItemIdentifiers; });
after(() => World.stop());

const people = {
  "Andros Mai": { npc: "ANDROS_MAI", weapon: "VIGGORAS_CHAINMACE_U_", part: "CLAWS_OF_CALLISTO", made: "URSINE_CHAINMACE_U_", bosses: ["Vet'ion", "Calvar'ion"] },
  "Derse Venator": { npc: "DERSE_VENATOR", weapon: "CRAWS_BOW_U_", part: "FANGS_OF_VENENATIS", made: "WEBWEAVER_BOW_U_", bosses: ["Callisto", "Artio"] },
  "Phabelle Bile": { npc: "PHABELLE_BILE", weapon: "THAMMARONS_SCEPTRE_U_", part: "SKULL_OF_VETION", made: "ACCURSED_SCEPTRE_U_", bosses: ["Venenatis", "Spindel"] },
};

/** A player beside one of the three, whose chatbox lines land in `said` as "npc: ...", "player: ...", "box: ..." . */
function meet(t, name, items = []) {
  const npc = core.NPC.create(core.NpcIdentifiers[people[name].npc], new core.Location(PUB[0] + 1, PUB[1]));
  npc.getMovementCoordinator().setRadius(0);
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  const it = World.player(t, PUB);
  items.forEach((item, slot) => {
    const [id, amount = 1] = [item].flat();
    it.getInventory().setItem(slot, new core.Item(I[id] ?? id, amount));
  });
  World.tick(1);
  const said = [];
  const current = () => it.getDialogueManager().getCurrent();
  const line = (entry) => {
    const kind = entry.constructor.name;
    const text = String(entry.getText?.() ?? "").replace(/(\s|<br>)+/g, " ");
    return `${kind === "NpcDialogue" ? "npc" : kind === "PlayerDialogue" ? "player" : `box ${entry.getItemId?.() ?? entry.itemId ?? ""}`}: ${text}`;
  };
  /** Continues until a menu opens or the talk ends; the menu's options, or null. */
  async function read() {
    for (let i = 0; i < 40; i++) {
      const entry = current();
      if (typeof entry?.getOptions === "function") return entry.getOptions();
      const pending = MultiChatboxPrompt.getPending(it);
      if (pending) return pending.options;
      if (!it.getDialogueManager().isActive()) return null;
      said.push(line(entry));
      const group = it.getPacketSender().getChatboxGroupId();
      await World.send(it, { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
      World.tick(1);
    }
    assert.fail("the talk never ends");
  }
  return {
    it, npc, said, read,
    async talk() {
      const op = npc.getCurrentDefinition(it).getActions().indexOf("Talk-to") + 1;
      await World.send(it, { type: "npc_option", index: npc.getIndex(), clickType: op });
      World.tick(2);
      return read();
    },
    async use(name) {
      const id = I[name];
      const slot = it.getInventory().getSlotForItemId(id);
      await World.send(it, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: id, slot, widgetId: core.Inventory.INTERFACE_ID << 16 });
      World.tick(2);
      return read();
    },
    async choose(options, option) {
      const index = options.indexOf(option);
      assert.ok(index >= 0, `${option} is in ${JSON.stringify(options)}`);
      await World.send(it, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: index + 1 });
      World.tick(1);
      return read();
    },
    has: (name) => it.getInventory().getAmount(I[name] ?? name),
  };
}

const OFFER = ["Yes", "No"];

/** The player's kill of a Wilderness boss, its loot shared out as the boss's own plugin does. */
function kill(player, name) {
  const lair = LAIRS.find((entry) => entry.boss === name);
  const npc = core.NPC.create(lair.bossIds[0], player.getLocation().clone());
  api.emitCustomEvent("npc-drops:claim", { npc, npcId: npc.getId(), killer: player, handled: false });
}

for (const [name, { weapon, part, made }] of Object.entries(people)) {
  test(`${name}: with both items and the coins, Yes makes the weapon in its slot for 500,000`, async (t) => {
    const f = meet(t, name, ["LOGS", weapon, part, ["COINS", FEE + 7]]);
    f.it.getInventory().getItems()[1].setMetaValue(UNPAID_META, true);
    const menu = await f.talk();
    assert.deepEqual(menu, ["You look ready for combat.", "Ask about rare item."]);
    assert.deepEqual(await f.choose(menu, "Ask about rare item."), OFFER);
    assert.equal(f.has(made), 0);
    f.said.length = 0;
    assert.equal(await f.choose(OFFER, "Yes"), null);
    const upgraded = f.it.getInventory().getItems()[1];
    assert.equal(upgraded.getId(), I[made]);
    assert.equal(upgraded.getMetaValue(UNPAID_META), true, "a weapon never paid for stays marked as one");
    assert.deepEqual([f.has(weapon), f.has(part), f.has("COINS"), f.has("LOGS")], [0, 0, 7, 1]);
    assert.deepEqual(f.said, [
      `box ${I[made]}: ${name} combines the items and gives you the ${core.ItemDefinition.forId(I[made]).getName()}.`,
      "npc: There we go! All done.",
    ]);
  });

  test(`${name}: a coin short, or No, changes nothing`, async (t) => {
    for (const [coins, answer, lines] of [
      [FEE - 1, "Yes", ["player: I don't have the money for that.", "npc: Feel free to come back when you do."]],
      [FEE, "No", ["player: No thanks."]],
    ]) {
      const f = meet(t, name, [weapon, part, ["COINS", coins]]);
      await f.choose(await f.talk(), "Ask about rare item.");
      f.said.length = 0;
      assert.equal(await f.choose(OFFER, answer), null);
      assert.deepEqual(f.said, lines);
      assert.deepEqual([f.has(weapon), f.has(part), f.has(made), f.has("COINS")], [1, 1, 0, coins]);
    }
  });

  test(`${name}: one item alone gets its own answer, and neither gets no question about one`, async (t) => {
    for (const only of [weapon, part]) {
      const f = meet(t, name, [only, ["COINS", FEE]]);
      const menu = await f.talk();
      assert.equal(await f.choose(menu, "Ask about rare item."), null, "no offer");
      assert.equal(f.said[0], "player: Hey. Do you know anything about this?");
      assert.ok(f.said[1].startsWith(`box ${I[only]}: You show the `), f.said[1]);
      assert.match(f.said.at(-1), /^player: Interesting! I'll be on the lookout/);
      assert.equal(f.has("COINS"), FEE);
    }
    const nothing = meet(t, name, [["COINS", FEE]]);
    assert.equal(await nothing.talk(), null, "straight to the talk (rsprox 427 tick 580)");
    assert.ok(!nothing.said.some((line) => line.includes("anything about this")));
  });

  test(`${name}: a kill of the boss or of its singles boss changes what they say of it`, async (t) => {
    const [never, met] = {
      "Andros Mai": ["Nothing, but I have a feeling", "We've crossed swords"], "Derse Venator": ["Can't say I've come across", "Ah, I've had a few run ins"],
      "Phabelle Bile": ["Woah sorry", "Are you sure you're equipped"],
    }[name];
    const says = async (killed) => {
      const f = meet(t, name);
      if (killed) kill(f.it, killed);
      await f.talk();
      return [never, met].filter((words) => f.said.some((line) => line.startsWith(`player: ${words}`)));
    };
    assert.deepEqual(await says(null), [never]);
    // rsprox 427: 12 Vet'ion kills and no Calvar'ion count at login, and "We've crossed swords" at tick 580.
    for (const boss of people[name].bosses) assert.deepEqual(await says(boss), [met], `after ${boss}`);
    const others = Object.values(people).flatMap((person) => person.bosses).filter((boss) => !people[name].bosses.includes(boss));
    for (const boss of others) assert.deepEqual(await says(boss), [never], `after ${boss}`);
  });
}

test("Andros Mai's offer is word for word the recorded one", async (t) => {
  const f = meet(t, "Andros Mai", ["VIGGORAS_CHAINMACE_U_", "CLAWS_OF_CALLISTO"]);
  assert.deepEqual(await f.choose(await f.talk(), "Ask about rare item."), OFFER);
  // Ticks 1895-1912, the box naming the claws as the transcript does.
  assert.deepEqual(f.said, [
    "player: Hey. Do you know anything about this?",
    `box ${I.VIGGORAS_CHAINMACE_U_}: You show the chainmace to Andros Mai.`,
    "npc: By Saradomin! That's a Zamorakian made chainmace you have there!",
    "player: And? Do you know anything about it?",
    "npc: I know melee weapons in general. Well enough to know most of them can be upgraded.",
    "npc: Perhaps with something sharp to give it more impact as it swings around.",
    "player: Perhaps I could use this?",
    `box ${I.CLAWS_OF_CALLISTO}: You show the Claws of Callisto to Andros Mai.`,
    "npc: Yes. Those look like they could be attached to the weapon.",
    "player: Could you combine them?",
    "npc: While I could, I'd really not like to.",
    "player: Surely you could consider it... For the right price?",
    "npc: ...",
    "npc: Money has been tight lately...",
    "npc: And my supplies are running low...",
    "npc: Fine. But I want 500,000 coins for that. No less.",
  ]);
});

test("the claws used on Andros Mai with the chainmace in the pack start from the claws", async (t) => {
  const f = meet(t, "Andros Mai", ["VIGGORAS_CHAINMACE_U_", "CLAWS_OF_CALLISTO", ["COINS", FEE]]);
  assert.deepEqual(await f.use("CLAWS_OF_CALLISTO"), OFFER);
  // Ticks 2924-2935; the recording walks away after "Money has been tight lately...".
  assert.deepEqual(f.said, [
    "player: Hey. Do you know anything about this?",
    `box ${I.CLAWS_OF_CALLISTO}: You show the claws to Andros Mai.`,
    "npc: They look like powerful claws. You could probably attach them to a weapon to make the weapon stronger.",
    "player: A weapon like this?",
    `box ${I.VIGGORAS_CHAINMACE_U_}: You show the chainmace to Andros Mai.`,
    "npc: By Saradomin! That's a Zamorakian made chainmace you have there!",
    "player: But it could be done? You could combine them?",
    "npc: While I could, I'd really not like to.",
    "player: Surely you could consider it... For the right price?",
    "npc: ...",
    "npc: Money has been tight lately...",
    "npc: And my supplies are running low...",
    "npc: Fine. But I want 500,000 coins for that. No less.",
  ]);
  assert.equal(await f.choose(OFFER, "Yes"), null);
  assert.deepEqual([f.has("URSINE_CHAINMACE_U_"), f.has("COINS")], [1, 0]);
});

test("an item used on any of the three opens the talk that fits it", async (t) => {
  for (const [name, { weapon, part }] of Object.entries(people)) {
    for (const used of [weapon, part]) {
      const both = meet(t, name, [weapon, part]);
      assert.deepEqual(await both.use(used), OFFER, `${used} on ${name}`);
      const alone = meet(t, name, [used]);
      assert.equal(await alone.use(used), null);
      assert.ok(alone.said[1].startsWith(`box ${I[used]}: You show the `), alone.said[1]);
    }
    for (const other of ["CLAWS_OF_CALLISTO", "FANGS_OF_VENENATIS", "SKULL_OF_VETION", "VOIDWAKER_HILT", "VOIDWAKER_BLADE", "VOIDWAKER_GEM"]) {
      if (other === part) continue;
      const f = meet(t, name, [other]);
      assert.equal(await f.use(other), null);
      assert.equal(f.said[0], "player: Hey. Do you know anything about this?", `${other} on ${name}`);
      assert.ok(f.said[1].startsWith(`box ${I[other]}: You show the `), `${other} on ${name}: ${f.said[1]}`);
      assert.equal(f.said.at(-1), "player: Thanks!");
    }
    const logs = meet(t, name, ["LOGS"]);
    await logs.use("LOGS");
    assert.deepEqual(logs.said, []);
  }
});

test("Phabelle Bile keeps the sceptre's autocasting form", async (t) => {
  const f = meet(t, "Phabelle Bile", ["THAMMARONS_SCEPTRE_AU_", "SKULL_OF_VETION", ["COINS", FEE]]);
  await f.choose(await f.talk(), "Ask about rare item.");
  await f.choose(OFFER, "Yes");
  assert.deepEqual([f.has("ACCURSED_SCEPTRE_AU_"), f.has("ACCURSED_SCEPTRE_U_"), f.has("COINS")], [1, 0, 0]);
  assert.ok(f.said.includes(`box ${I.ACCURSED_SCEPTRE_AU_}: Phabelle Bile combines the items and gives you the Accursed sceptre (au).`));
});

test("a charged weapon is not taken: its ether would be lost", async (t) => {
  const f = meet(t, "Andros Mai", ["VIGGORAS_CHAINMACE", "CLAWS_OF_CALLISTO", ["COINS", FEE]]);
  f.it.getInventory().getItems()[0].setMetaValue(CHARGES_META, 500);
  assert.equal(await f.choose(await f.talk(), "Ask about rare item."), null, "his answer to the claws alone");
  assert.equal(f.has("COINS"), FEE);
});

test("a preset copy is not his to work on, and preset coins pay for nothing", async (t) => {
  const f = meet(t, "Andros Mai", ["VIGGORAS_CHAINMACE_U_", "CLAWS_OF_CALLISTO", ["COINS", FEE]]);
  const [mace, , coins] = f.it.getInventory().getItems();
  mace.setMetaValue(core.Item.PRESET_META, true);
  assert.equal(await f.choose(await f.talk(), "Ask about rare item."), null);
  mace.setMetaValue(core.Item.PRESET_META, undefined);
  coins.setMetaValue(core.Item.PRESET_META, true);
  await f.choose(await f.talk(), "Ask about rare item.");
  f.said.length = 0;
  await f.choose(OFFER, "Yes");
  assert.equal(f.said[0], "player: I don't have the money for that.");
  assert.equal(f.has("URSINE_CHAINMACE_U_"), 0);
});

test("clicking Yes twice on one tick pays once", async (t) => {
  const f = meet(t, "Andros Mai", ["VIGGORAS_CHAINMACE_U_", "CLAWS_OF_CALLISTO", "VIGGORAS_CHAINMACE_U_", "CLAWS_OF_CALLISTO", ["COINS", 2 * FEE]]);
  await f.choose(await f.talk(), "Ask about rare item.");
  const yes = { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 };
  await World.send(f.it, yes);
  await World.send(f.it, yes);
  World.tick(2);
  await f.read();
  assert.deepEqual([f.has("URSINE_CHAINMACE_U_"), f.has("COINS")], [1, FEE]);
});

test("of two copies the one used on them is upgraded, and Talk-to takes the first again", async (t) => {
  const f = meet(t, "Phabelle Bile", ["THAMMARONS_SCEPTRE_U_", "THAMMARONS_SCEPTRE_AU_", "SKULL_OF_VETION", ["COINS", FEE]]);
  assert.deepEqual(await f.use("THAMMARONS_SCEPTRE_AU_"), OFFER);
  assert.equal(f.said[1].split(":")[0], `box ${I.THAMMARONS_SCEPTRE_AU_}`);
  await f.choose(OFFER, "Yes");
  assert.deepEqual(f.it.getInventory().getItems().slice(0, 2).map((item) => item.getId()), [I.THAMMARONS_SCEPTRE_U_, I.ACCURSED_SCEPTRE_AU_]);

  const again = meet(t, "Phabelle Bile", ["THAMMARONS_SCEPTRE_U_", "THAMMARONS_SCEPTRE_AU_", "SKULL_OF_VETION", ["COINS", FEE]]);
  assert.deepEqual(await again.use("THAMMARONS_SCEPTRE_AU_"), OFFER);
  await again.choose(OFFER, "No");
  await again.choose(await again.talk(), "Ask about rare item.");
  await again.choose(OFFER, "Yes");
  assert.deepEqual([again.has("ACCURSED_SCEPTRE_U_"), again.has("ACCURSED_SCEPTRE_AU_")], [1, 0]);
});

test("with something gone when the exchange comes, nothing is taken and the talk ends there", async (t) => {
  const f = meet(t, "Andros Mai", ["VIGGORAS_CHAINMACE_U_", "CLAWS_OF_CALLISTO", ["COINS", FEE]]);
  await f.choose(await f.talk(), "Ask about rare item.");
  // No click found gets here: the claws are taken away under the open talk, once the coins have been counted.
  api.onCustomEvent("npc-dialogue:condition", ({ player, text }) => {
    if (player === f.it && text === "If the player has enough coins:") player.getInventory().delete(I.CLAWS_OF_CALLISTO, 1);
  });
  f.said.length = 0;
  await f.choose(OFFER, "Yes");
  assert.ok(!f.said.some((line) => /All done/.test(line)), String(f.said));
  assert.deepEqual([f.has("VIGGORAS_CHAINMACE_U_"), f.has("URSINE_CHAINMACE_U_"), f.has("COINS")], [1, 0, FEE]);
});
