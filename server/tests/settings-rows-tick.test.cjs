// Run after `yarn build`: node --test tests/settings-rows-tick.test.cjs
// Ten rows of All Settings are ticked while their varbit is 0 (struct param 1084): the clue scroll warnings (374-379) and the
// Plank Make confirmations (420-423). The server has to do what the tick shows. Every plugin loaded; the rows are clicked, the
// box opened and the spell cast with the client's own packets, and the tick is worked out as the client does. Plank Make's
// question is live's (rsprox 3461, rev 235, world 367, tick 4302), asked for camphor, ironwood and rosewood logs too.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const boss = require("./helpers/boss-world.cjs");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");

const FIELD = [3222, 3218, 0];
const SETTINGS_TAB = 116, ALL_SETTINGS_BUTTON = 32;
const ALL_SETTINGS = 134, CATEGORIES = 24, ROWS = 20;
const TOGGLE = 0;
/** Setting, its varbit (cache script 6716) and the clue's tier. */
const CLUES = [[374, 10693, "beginner"], [375, 10694, "easy"], [376, 10695, "medium"], [377, 10723, "hard"], [378, 10724, "elite"], [379, 10725, "master"]];
/** Setting, its varbit, the log and its plank, and the coins the spell takes. */
const PLANKS = [[420, 624, "LOGS", "PLANK", 70], [421, 2319, "OAK_LOGS", "OAK_PLANK", 175], [422, 2320, "TEAK_LOGS", "TEAK_PLANK", 350],
  [423, 3939, "MAHOGANY_LOGS", "MAHOGANY_PLANK", 1050]];
/** Logs without a row in All Settings: the varbit that keeps "don't show this again". */
const ROWLESS = [[18307, "CAMPHOR_LOGS", "CAMPHOR_PLANK", 1750], [18308, "IRONWOOD_LOGS", "IRONWOOD_PLANK", 3500],
  [18309, "ROSEWOOD_LOGS", "ROSEWOOD_PLANK", 5250]];
const ANSWERS = ["Yes.", "Yes, and don't show this again.", "Cancel."];
const rows = new Map(); // setting id -> { category, slot, params }
let core, I;

before(async () => {
  ({ core } = await boss.start([FIELD]));
  I = core.ItemIdentifiers;
  for (const [category, struct] of CacheDefinitions.getEnumValues(422)) {
    const list = Number(CacheDefinitions.getStructParams(Number(struct)).get(745));
    for (const [slot, setting] of CacheDefinitions.getEnumValues(list)) {
      const params = CacheDefinitions.getStructParams(Number(setting));
      if (!rows.has(Number(params.get(1077)))) rows.set(Number(params.get(1077)), { category: Number(category), slot: Number(slot), params });
    }
  }
});
after(boss.stop);

/** Whether the client draws the row ticked: its toggle reader returns the varbit, and param 1084 turns it round. */
const ticked = (it, id, varbit) => (it.getPacketSender().getVarbit(varbit) === 1) !== (Number(rows.get(id).params.get(1084)) === 1);

async function clickRow(it, id) {
  await boss.click(it, SETTINGS_TAB, ALL_SETTINGS_BUTTON, -1);
  boss.tick();
  await boss.click(it, ALL_SETTINGS, CATEGORIES, rows.get(id).category);
  boss.tick();
  await boss.click(it, ALL_SETTINGS, ROWS, rows.get(id).slot);
  boss.tick();
  it.getPacketSender().sendInterfaceRemoval();
}

/** The saved settings of `it`, on the player the next login makes. */
function nextLogin(t, it) {
  const next = boss.player(t, FIELD);
  next.setAttribute("settings:values", JSON.parse(JSON.stringify(it.getAttribute("settings:values"))));
  PluginManager.emitPlayerLogin({ player: next, username: next.getUsername() });
  return next;
}

test("the ten rows are toggles that are ticked while their varbit is 0", () => {
  for (const [id] of [...CLUES, ...PLANKS]) {
    const { params } = rows.get(id);
    assert.deepEqual([Number(params.get(1078)), Number(params.get(1084))], [TOGGLE, 1], `row ${id}`);
  }
  assert.match(String(rows.get(376).params.get(1096)), /^When enabled, you will get a message if you do not receive a clue/);
  assert.match(String(rows.get(421).params.get(1096)), /^When enabled, you will be warned before the Plank Make spell takes your coins/);
});

for (const [id, varbit, tier] of CLUES) {
  test(`${tier} clue scroll warning: a missed clue is mentioned while the row is ticked, and not once it is clicked`, async (t) => {
    const it = boss.player(t, FIELD);
    const line = `You have a sneaking suspicion that you would have received ${/^e/.test(tier) ? "an" : "a"} ${tier} `;
    const missed = (player) => {
      player.messages.length = 0;
      PluginManager.emitCustomEvent("treasure-trails:missed-clue", { player, tier });
      return player.messages.filter((text) => text.startsWith(line)).length;
    };
    assert.deepEqual([ticked(it, id, varbit), missed(it)], [true, 1], "a player who never touched the row");
    await clickRow(it, id);
    assert.deepEqual([ticked(it, id, varbit), missed(it)], [false, 0], "unticked");
    const next = nextLogin(t, it);
    assert.deepEqual([ticked(next, id, varbit), missed(next)], [false, 0], "still off at the next login");
    await clickRow(it, id);
    assert.deepEqual([ticked(it, id, varbit), missed(it)], [true, 1], "ticked again");
  });
}

test("a mystery box whose easy clue there is no room for says so by default", async (t) => {
  const it = boss.player(t, FIELD);
  it.getInventory().adds(I.SCROLL_BOX_EASY_, 2);
  const line = /sneaking suspicion that you would have received an easy (scroll box|clue scroll)/;
  const open = async () => {
    it.messages.length = 0;
    it.getInventory().adds(I.MYSTERY_BOX, 1);
    // The box's own rolls: no stale baguette, slot 12 of 15 is a clue, and the first ten of twenty clues are easy ones.
    const draws = [0.5, 12.5 / 15, 0], random = Math.random;
    Math.random = () => (/MysteryBox/.test(new Error().stack) ? draws.shift() : random());
    await boss.clickItem(it, I.MYSTERY_BOX, "Open");
    boss.tick();
    Math.random = random;
    assert.equal(it.getInventory().getAmount(I.MYSTERY_BOX), 0, "the box is opened");
    return it.messages.filter((text) => line.test(text)).length;
  };
  assert.equal(await open(), 1);
  await clickRow(it, 375);
  assert.equal(await open(), 0, "unticked");
});

/** The question on the screen: its title and answers. */
const question = (it) => {
  const dialogue = it.getDialogueManager().getCurrent();
  return [dialogue.getTitle(), ...dialogue.getOptions()];
};

/** A Lunar caster with runes for a hundred casts. */
function caster(t, { runes = true } = {}) {
  const it = boss.player(t, FIELD);
  it.setSpellbook(core.MagicSpellbook.LUNAR);
  if (runes) for (const [rune, amount] of [[I.ASTRAL_RUNE, 100], [I.NATURE_RUNE, 100], [I.EARTH_RUNE, 1000]]) it.getInventory().adds(rune, amount);
  it.getInventory().adds(I.COINS, 100_000);
  return it;
}

/** Plank Make on a log of the inventory, as the client sends it. */
async function castOn(it, log) {
  const spell = CacheDefinitions.getSpellByName("plank make");
  await boss.send(it, { type: "widget_target", sourceWidgetId: spell.widgetId, sourceSlot: -1, sourceItemId: spell.itemId,
    targetWidgetId: 149 << 16, targetSlot: it.getInventory().getSlotForItemId(I[log]), targetItemId: I[log] });
  boss.tick();
}

for (const [id, varbit, log, plank, price] of PLANKS) {
  test(`Plank Make on ${log.toLowerCase().replace("_", " ")}: it asks before it takes coins only while row ${id} is ticked`, async (t) => {
    const it = caster(t);
    const held = (name) => it.getInventory().getAmount(I[name]);
    const asks = async () => {
      const [coins, planks] = [held("COINS"), held(plank)];
      it.getInventory().adds(I[log], 1);
      await castOn(it, log);
      const asked = it.getDialogueManager().isActive();
      assert.deepEqual([coins - held("COINS"), held(plank) - planks], asked ? [0, 0] : [price, 1], "nothing is taken before the answer");
      if (!asked) return false;
      assert.deepEqual(question(it), [`Spend ${price} coins to make ${plank.toLowerCase().replace("_", " ")}s?`, ...ANSWERS]);
      it.getDialogueManager().handleOption(1);
      boss.tick();
      assert.deepEqual([coins - held("COINS"), held(plank) - planks], [price, 1], "Yes makes the plank");
      boss.tick(8);
      return true;
    };
    const first = ticked(it, id, varbit);
    assert.equal(await asks(), first, `a player who never touched the row (${first ? "ticked" : "unticked"})`);
    await clickRow(it, id);
    assert.equal(ticked(it, id, varbit), !first);
    assert.equal(await asks(), !first, "clicked once");
    await clickRow(it, id);
    assert.equal(await asks(), first, "clicked twice");
  });
}

for (const [varbit, log, plank, price] of [...PLANKS.slice(1, 3).map(([, ...rest]) => rest), ...ROWLESS]) {
  test(`Plank Make on ${log.toLowerCase().replace("_", " ")}: Cancel takes nothing, and "don't show this again" casts and is kept`, async (t) => {
    const it = caster(t);
    const inventory = it.getInventory();
    const made = () => [100_000 - inventory.getAmount(I.COINS), inventory.getAmount(I[plank])];
    const answer = async (option) => { it.getDialogueManager().handleOption(option); boss.tick(); };
    inventory.adds(I[log], 1);
    await castOn(it, log);
    assert.deepEqual(question(it), [`Spend ${price} coins to make ${plank.toLowerCase().replace("_", " ")}s?`, ...ANSWERS]);
    await answer(3);
    boss.tick(8);
    assert.deepEqual([made(), it.getDialogueManager().isActive()], [[0, 0], false], "Cancel");
    await castOn(it, log);
    await answer(2);
    assert.deepEqual(made(), [price, 1], "the second answer makes the plank");
    assert.equal(it.getPacketSender().getVarbit(varbit), 1);
    boss.tick(8);
    inventory.adds(I[log], 1);
    await castOn(it, log);
    assert.deepEqual([made(), it.getDialogueManager().isActive()], [[2 * price, 2], false], "not asked again");
    assert.equal(nextLogin(t, it).getPacketSender().getVarbit(varbit), 1, "kept at the next login");
  });
}

test("Plank Make doesn't ask for a cast that can't happen", async (t) => {
  const it = caster(t, { runes: false });
  it.getInventory().adds(I.OAK_LOGS, 1);
  it.messages.length = 0;
  await castOn(it, "OAK_LOGS");
  assert.equal(it.getDialogueManager().isActive(), false);
  assert.ok(it.messages.some((text) => /do not have enough .* Runes to cast this spell/.test(text)), it.messages.join(" | "));
  assert.deepEqual([it.getInventory().getAmount(I.COINS), it.getInventory().getAmount(I.OAK_LOGS)], [100_000, 1]);
});
