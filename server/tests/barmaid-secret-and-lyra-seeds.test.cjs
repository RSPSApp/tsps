// Run after `yarn build`: node --test tests/barmaid-secret-and-lyra-seeds.test.cjs
// Two talks whose steps have new ids in the transcripts: the barmaids' secret (Freeing the Mountain Dwarf) takes its
// price, and Lyra replaces lost orchid seeds (Garden of Tranquillity). Played through the chatbox as decoded packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { startServer, stopServer, fixture, choose, nextLine, registeredQuest } = require("./helpers/npc-dialogue-event-entrypoints.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { NpcIdentifiers: N } = require("../dist/util/NpcIdentifiers");

const OPENING_COMPLETE = 4;
let core;
before(async () => { ({ core } = await startServer()); });
after(stopServer);

/** Plays the open talk to its end, or to a menu without the next pick, and answers with the lines heard. */
async function play(f, picks) {
  const heard = [];
  for (let i = 0; i < 50; i++) {
    const menu = MultiChatboxPrompt.getPending(f.player);
    if (menu) {
      const at = picks.length ? menu.options.findIndex((option) => option.startsWith(picks[0])) : -1;
      if (at < 0) break;
      picks.shift();
      await choose(f, at + 1);
      continue;
    }
    const current = f.player.getDialogueManager().getCurrent();
    if (!current) break;
    heard.push(String(current.getText?.() ?? ""));
    await nextLine(f);
  }
  assert.deepEqual(picks, [], `every answer was offered: ${heard.join(" / ")}`);
  return heard.join(" / ");
}

/** A barmaid's talk as it opens, for a player with these items. */
function talkToBarmaid(t, barmaid, carried, ring) {
  const f = fixture(t);
  registeredQuest("recipe_for_disaster").setStage(f.player, OPENING_COMPLETE);
  for (const [id, amount] of carried) f.player.getInventory().adds(id, amount);
  if (ring) f.player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(I.RING_OF_CHAROS_A_, 1));
  const npc = core.NPC.create(barmaid, f.player.getLocation().clone());
  const definition = npc.getCurrentDefinition(f.player);
  PM.emitNpcInteraction({ player: f.player, npc, npcId: barmaid, definition, clickType: definition.getActions().indexOf("Talk-to") + 1, handled: false });
  return f;
}

/** The same talk, up to the menu of what to offer her. */
async function openMenu(t, barmaid, carried) {
  const f = talkToBarmaid(t, barmaid, carried, false);
  await play(f, ["What can you tell me about dwarves"]);
  return f;
}

/** Asks a barmaid for the secret; `answers` are the picks after "What can you tell me about dwarves and ale?". */
async function askForSecret(t, barmaid, carried, answers, { ring = false } = {}) {
  const f = talkToBarmaid(t, barmaid, carried, ring);
  const heard = await play(f, ["What can you tell me about dwarves", ...answers]);
  const left = Object.fromEntries([["coins", I.COINS], ["chocolate", I.CHOCOLATE_BAR], ["pizza", I.PLAIN_PIZZA]]
    .map(([name, id]) => [name, f.player.getInventory().getAmount(id)]).filter(([, amount]) => amount));
  return { left, told: /the secret is in the gold/.test(heard), heard };
}

const TRADE = ["I could offer you some in return, how about 100", "You have a deal."];
const REFUSE = ["I could offer you some in return, how about 100", "Sorry, that"];
const COINS_ONLY = ["I could offer you some in return, how about 200"];
const chocolate = (coins) => [[I.CHOCOLATE_BAR, 1], [I.COINS, coins]];
const pizza = (coins) => [[I.PLAIN_PIZZA, 1], [I.COINS, coins]];

for (const [name, barmaid] of [["Emily", () => N.EMILY], ["Kaylee", () => N.KAYLEE], ["Tina", () => N.TINA]]) {
  test(`${name}'s secret takes exactly its price, and is not told for less`, async (t) => {
    const ask = async (...rest) => {
      const { left, told } = await askForSecret(t, barmaid(), ...rest);
      return { left, told };
    };
    assert.deepEqual(await ask(chocolate(50), TRADE), { left: {}, told: true });
    assert.deepEqual(await ask(chocolate(250), TRADE), { left: { coins: 200 }, told: true });
    assert.deepEqual(await ask(chocolate(49), TRADE), { left: { coins: 49, chocolate: 1 }, told: false });
    assert.deepEqual(await ask(pizza(100), TRADE), { left: {}, told: true });
    assert.deepEqual(await ask(pizza(250), TRADE), { left: { coins: 150 }, told: true });
    assert.deepEqual(await ask(pizza(99), TRADE), { left: { coins: 99, pizza: 1 }, told: false });
    assert.deepEqual(await ask([[I.COINS, 200]], COINS_ONLY), { left: {}, told: true });
    assert.deepEqual(await ask([[I.COINS, 199]], COINS_ONLY), { left: { coins: 199 }, told: false });
    assert.deepEqual(await ask([[I.COINS, 150]], COINS_ONLY, { ring: true }), { left: {}, told: true });
    assert.deepEqual(await ask([[I.COINS, 300]], COINS_ONLY, { ring: true }), { left: { coins: 150 }, told: true });
    assert.deepEqual(await ask([[I.COINS, 149]], COINS_ONLY, { ring: true }), { left: { coins: 149 }, told: false });
  });
}

test("refusing either trade costs nothing and has the barmaid's answer", async (t) => {
  for (const carried of [chocolate(250), pizza(250)]) {
    const { left, told, heard } = await askForSecret(t, N.EMILY, carried, REFUSE);
    assert.deepEqual([left.coins, told], [250, false]);
    assert.match(heard, /Your loss! Next customer please!$/);
  }
});

test("the barmaid's (Persuade) answer is offered only with the Ring of Charos(a) on", async (t) => {
  const persuade = "(Persuade)";
  const worn = await askForSecret(t, N.EMILY, [], [persuade], { ring: true });
  assert.equal(worn.told, true);
  const f = await openMenu(t, N.EMILY, [[I.RING_OF_CHAROS_A_, 1]]);
  assert.deepEqual(MultiChatboxPrompt.getPending(f.player).options.filter((option) => option.startsWith(persuade)), []);
  assert.equal(MultiChatboxPrompt.getPending(f.player).options.length, 2, "100 gold and 200 gold");
});

const [PINK, YELLOW] = [I.ORCHID_SEED, I.ORCHID_SEED_2];
/** Someone Lyra has given the first seeds (varbit 968 at 3); `planted` are the orchid pots' varbits (984 pink, 986 yellow). */
function gardener(t, { ropes = 0, seeds = [], planted = {} } = {}) {
  const f = fixture(t);
  f.player.setAttribute("quest.garden_of_tranquillity.state", JSON.stringify({ v: { 968: 3, ...planted }, t: {}, f: {} }));
  registeredQuest("garden_of_tranquillity").setStage(f.player, 20);
  if (ropes) f.player.getInventory().adds(I.ROPE, ropes);
  for (const seed of seeds) f.player.getInventory().adds(seed, 3);
  PM.emitCustomEvent("npc-dialogue:start", {
    player: f.player, npc: core.NPC.create(N.LYRA, f.player.getLocation().clone()), npcId: N.LYRA, exact: true,
    variant: { page: "Garden of Tranquillity", variant: "talking-to-lyra-subsequent-dialogue-with-lyra" },
  });
  return f;
}
const MORE = "Can I have some more orchid seeds?";
const carried = (f) => [PINK, YELLOW].map((id) => f.player.getInventory().getAmount(id));

test("Lyra replaces the orchid seeds a player lacks, and only with a space for each kind", async (t) => {
  const planted = { pink: { 984: 4 }, yellow: { 986: 4 } };
  for (const [name, given, kept, refused] of [
    ["an empty pack", {}, [3, 3], false],
    ["two spaces", { ropes: 26 }, [3, 3], false],
    ["one space for two kinds", { ropes: 27 }, [0, 0], true],
    ["a full pack", { ropes: 28 }, [0, 0], true],
    ["pink planted, yellow lost, one space", { ropes: 27, planted: planted.pink }, [0, 3], false],
    ["yellow planted, pink lost", { planted: planted.yellow }, [3, 0], false],
    ["pink held, yellow lost", { seeds: [PINK] }, [3, 3], false],
  ]) {
    const f = gardener(t, given);
    const heard = await play(f, [MORE]);
    assert.deepEqual(carried(f), kept, name);
    assert.equal(/you would not have the space/.test(heard), refused, `${name}: ${heard}`);
    assert.equal(core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length, 0, `${name}: nothing on the ground`);
  }
});

test("Lyra doesn't offer more seeds while each kind is held or planted", async (t) => {
  for (const given of [{ seeds: [PINK, YELLOW] }, { planted: { 984: 4, 986: 4 } }, { seeds: [YELLOW], planted: { 984: 4 } }]) {
    const f = gardener(t, given);
    await play(f, []);
    assert.equal(MultiChatboxPrompt.getPending(f.player).options.includes(MORE), false);
  }
});
