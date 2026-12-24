// Run after `yarn build`: node --test tests/thieving-port-roberts.test.cjs
// Port Roberts' market guards, the stealing that goes on by itself at its stalls, and its jail, with the real world, cache
// and client clicks (plugins/skills/thieving/PortRobertsMarket.Thieving.js, PortRobertsJail.Thieving.js, Stalls.Thieving.js).
// The round is rsprox.net 907's (ticks 865 to 955); the rest is the Wiki's Port Roberts, Market Guard and Jail Guard pages.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const Market = require("../plugins/skills/thieving/PortRobertsMarket.Thieving");
const Jail = require("../plugins/skills/thieving/PortRobertsJail.Thieving");

/** Where a guard stands on each of the round's 90 ticks, from the tick he sets off from the spice stall for the fish. */
const RECORDED_ROUND = [
  [[1863, 3291], [1863, 3292]], [[1863, 3293], [1863, 3294]], [[1864, 3295], [1865, 3295]],
  [[1866, 3295], [1867, 3295]], [[1868, 3295], [1869, 3295]], [[1869, 3294], [1869, 3293], [1869, 3292]],
  [[1869, 3291], [1869, 3290]], [[1868, 3290], [1867, 3290], [1866, 3290]], [[1865, 3290], [1864, 3290]],
].flatMap((steps) => Array.from({ length: 10 }, (_, tick) => steps[Math.min(tick, steps.length - 1)]));
/** 14882 leads, 14881 is 30 ticks behind him and 14883 another 30. */
const BEHIND = { 14882: 0, 14881: 30, 14883: 60 };

const FISH = { id: 58103, x: 1861, y: 3291 };
const CELL_DOOR = { id: 58095, x: 1885, y: 3273 };
const AT_FISH = [1863, 3291, 0];
const IN_CELL = [1884, 3273, 0];
const JAIL_GUARD = 14884;
const IN_JAIL = 18153;
const QUICK_ESCAPE = 18151;
const LEVEL_UP_BOX = 233;
const ARRESTED = "Hey! What do you think you're doing?! You're under arrest!";
const PAID = "You pay the guard 500 coins and she lets you out of the cell.";

const where = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];
const guards = () => Market._test.guards().map(({ npc }) => npc);
const experience = (s) => s.player.getSkillManager().getExperience(s.core.Skill.THIEVING);
const coins = (s) => s.player.getInventory().getAmount(s.core.ItemIdentifiers.COINS);
const varbit = (s, id) => s.player.getPacketSender().getVarbit(id);
const click = (s, { id, x, y }, option) => s.sdk.client.write.interactLoc(x, y, id, option);
const dialog = (s) => s.sdk.client.read.getDialog();
const said = (s) => s.sdk.client.read.getChat().map((line) => line.text);

/** Steps until the next tick is this one of the round: a click sent now is handled on it. */
async function before(s, tick) {
  for (let waited = 0; Market._test.clock() !== (tick + 89) % 90; waited++) {
    assert.ok(waited < 90, "the guards aren't on their round");
    await s.ticks(1);
  }
}

/** The ticks (of the round) on which the player's Thieving experience rose. */
async function thefts(s, ticks) {
  const found = [];
  for (let i = 0; i < ticks; i++) {
    const had = experience(s);
    await s.ticks(1);
    if (experience(s) > had) found.push(Market._test.clock());
  }
  return found;
}

test("the three guards walk the recorded round, 30 ticks apart, and look at each stall", async (t) => {
  const s = await scenario(t, { at: [1870, 3297, 0] });
  await before(s, 0);
  const round = [];
  for (let tick = 0; tick < 90; tick++) {
    await s.ticks(1);
    round.push(Object.fromEntries(guards().map((npc) => [npc.getId(), where(npc).slice(0, 2)])));
  }
  // The leader's tick 0 is where he sets off from the spice stall; the recording shows all three from there.
  const leads = round.findIndex((at, tick) => at[14882].join() === "1863,3291" && round.at(tick - 1)[14882].join() === "1864,3290");
  assert.ok(leads >= 0, "the leader comes to the fish stall");
  for (let tick = 0; tick < 90; tick++) {
    for (const [id, behind] of Object.entries(BEHIND)) {
      assert.deepEqual(round[(leads + tick) % 90][id], RECORDED_ROUND[(tick - behind + 90) % 90], `${id}, ${tick} ticks on`);
    }
  }
  await before(s, 5);
  await s.ticks(1);
  for (const npc of guards()) {
    const facing = npc.getPositionToFace();
    const [x, y] = where(npc);
    const stall = { "1863,3292": [-1, 0], "1867,3295": [0, 1], "1869,3290": [0, -1] }[`${x},${y}`];
    assert.deepEqual([facing.getX() - x, facing.getY() - y], stall, `${npc.getId()} at ${x},${y}`);
  }
});

test("one click steals every five ticks, four times, until the next guard sets off for the stall", async (t) => {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99 } });
  // A guard sets off from the fish stall on tick 10, and the next one for it on tick 30.
  await before(s, 10);
  click(s, FISH, "Steal-from");
  assert.deepEqual(await thefts(s, 20), [11, 16, 21, 26]);
  assert.equal(dialog(s), null);
  await s.ticks(1);
  assert.deepEqual([dialog(s).speaker, dialog(s).text], ["Market Guard", ARRESTED]);
  // Held where they stand for three ticks, then in the cell.
  s.sdk.client.write.walk(1870, 3297);
  await s.ticks(2);
  assert.deepEqual(where(s.player), AT_FISH);
  await s.ticks(1);
  assert.deepEqual(where(s.player), IN_CELL);
  assert.equal(varbit(s, IN_JAIL), 1);
  assert.equal(s.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual(await thefts(s, 12), [], "nothing more is stolen from the cell");
});

test("a thief whose hand is in the stall as the guard sets off for it is caught with nothing", async (t) => {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99 } });
  // The try is on tick 29, its fish would come on tick 30, and that is when the next guard sets off for the stall.
  await before(s, 29);
  click(s, FISH, "Steal-from");
  assert.deepEqual(await thefts(s, 6), []);
  assert.deepEqual(s.player.getInventory().getValidItems(), []);
  assert.deepEqual(said(s), [`Market Guard|${ARRESTED}`]);
  assert.deepEqual(where(s.player), IN_CELL);
});

test("and so is one who has just ended the stealing with an emote", async (t) => {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99 } });
  await before(s, 24);
  click(s, FISH, "Steal-from");
  assert.deepEqual(await thefts(s, 5), [25]);
  assert.equal(Market._test.clock(), 28);
  // Tick 29 makes the second try, and then the emote stops the ones after it.
  s.sdk.client.write.emote(2);
  assert.deepEqual(await thefts(s, 6), []);
  assert.equal(s.player.getInventory().getValidItems().length, 1);
  assert.ok(said(s).includes(`Market Guard|${ARRESTED}`));
  assert.deepEqual(where(s.player), IN_CELL);
});

test("a thief who walks off as the last try is made isn't caught away from the stall", async (t) => {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99 } });
  await before(s, 24);
  click(s, FISH, "Steal-from");
  assert.deepEqual(await thefts(s, 4), [25]);
  await s.ticks(1);
  assert.equal(Market._test.clock(), 28);
  // Tick 29 makes the second try and then takes the step; the guard sets off on tick 30.
  s.sdk.client.write.walk(1866, 3292);
  assert.deepEqual(await thefts(s, 8), [30]);
  assert.deepEqual(said(s).filter((line) => line.includes("arrest")), []);
  assert.notDeepEqual(where(s.player), IN_CELL);
});

test("a thief who has the fish in hand a tick before the guard sets off keeps it", async (t) => {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99 } });
  await before(s, 28);
  click(s, FISH, "Steal-from");
  assert.deepEqual(await thefts(s, 6), [29]);
  assert.equal(s.player.getInventory().getValidItems().length, 1);
  assert.deepEqual(where(s.player), IN_CELL);
});

test("a guard at the stall catches the first try, and one at another stall doesn't matter", async (t) => {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99 } });
  await before(s, 5);
  click(s, FISH, "Steal-from");
  assert.deepEqual(await thefts(s, 4), []);
  assert.deepEqual(where(s.player), IN_CELL);
  assert.deepEqual(said(s), [`Market Guard|${ARRESTED}`], "the guard's line and nothing else");
});

test("logging out under arrest ends in the cell too", async (t) => {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99 } });
  await before(s, 5);
  click(s, FISH, "Steal-from");
  await s.ticks(1);
  assert.equal(dialog(s).text, ARRESTED);
  s.player.onLogout();
  assert.deepEqual(where(s.player), IN_CELL);
});

test("walking off ends the stealing", async (t) => {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99 } });
  await before(s, 10);
  click(s, FISH, "Steal-from");
  assert.deepEqual(await thefts(s, 7), [11, 16]);
  s.sdk.client.write.walk(1866, 3292);
  assert.deepEqual(await thefts(s, 25), []);
  assert.notDeepEqual(where(s.player), IN_CELL);
});

/** What a player can do on the spot, each of which ends a repeated theft or a pick. Shrimps are in the first slot. */
const OTHER_ACTIONS = {
  eating: (write) => write.useItem(0, "Eat"),
  "an emote": (write) => write.emote(2),
  "a teleport": (write) => write.spellOnTarget("Varrock Teleport", null),
};
const FED = { inventory: ["Shrimps", ["Fire rune", 5], ["Air rune", 5], ["Law rune", 5]] };

for (const [name, act] of Object.entries(OTHER_ACTIONS)) {
  test(`${name} ends the stealing`, async (t) => {
    const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99, magic: 99 }, ...FED });
    await before(s, 10);
    click(s, FISH, "Steal-from");
    assert.deepEqual(await thefts(s, 3), [11]);
    act(s.sdk.client.write);
    assert.deepEqual(await thefts(s, 25), []);
    assert.equal(varbit(s, IN_JAIL), 0);
    const { x, y } = s.sdk.client.read.getPlayer();
    assert.equal(x === AT_FISH[0] && y === AT_FISH[1], name !== "a teleport");
  });
}

/** A thief beside somebody they can trade with: `ask`, and the other's `accept` opens it. */
async function traders(t) {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99 } });
  const other = await scenario(t, { at: [1864, 3291, 0] });
  return { s, other, ask: () => s.player.getTrading().requestTrade(other.player), accept: () => other.player.getTrading().requestTrade(s.player) };
}

test("a trade that opens ends the stealing", async (t) => {
  const { s, ask, accept } = await traders(t);
  await before(s, 8);
  ask();
  await s.ticks(2);
  click(s, FISH, "Steal-from");
  assert.deepEqual(await thefts(s, 3), [11]);
  accept();
  await s.ticks(1);
  assert.equal(s.player.getStatus(), s.core.PlayerStatus.TRADING);
  assert.deepEqual(await thefts(s, 25), []);
  assert.deepEqual(where(s.player), AT_FISH);
});

test("a level's pop-up holds the stealing until Continue", async (t) => {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 50 } });
  s.player.getSkillManager().setExperience(s.core.Skill.THIEVING, SkillManager.getExperienceForLevel(51) - 1);
  await before(s, 10);
  click(s, FISH, "Steal-from");
  assert.deepEqual(await thefts(s, 3), [11]);
  assert.equal(s.player.getPacketSender().getChatboxGroupId(), LEVEL_UP_BOX);
  assert.deepEqual(await thefts(s, 7), [], "nothing while it is open");
  s.sdk.client.write.send({ type: "dialogue_continue", widgetId: (LEVEL_UP_BOX << 16) | 3, childIndex: -1 });
  const [next, ...more] = await thefts(s, 8);
  assert.ok(next, "and on after Continue");
  assert.ok(more.every((tick, i) => tick === next + 5 * (i + 1)), "every five ticks");
});

test("a trade that opens under arrest is closed for both on the way to the cell", async (t) => {
  const { s, other, ask, accept } = await traders(t);
  await before(s, 2);
  ask();
  await s.ticks(2);
  click(s, FISH, "Steal-from");
  await s.ticks(1);
  assert.equal(dialog(s).text, ARRESTED);
  accept();
  await s.ticks(1);
  assert.equal(s.player.getStatus(), s.core.PlayerStatus.TRADING);
  await s.ticks(3);
  assert.deepEqual(where(s.player), IN_CELL);
  for (const { player } of [s, other]) assert.equal(player.getStatus(), s.core.PlayerStatus.NONE);
});

test("a thief content keeps from being seen goes on under the guard's eyes", async (t) => {
  const s = await scenario(t, { at: AT_FISH, skills: { thieving: 99 } });
  PluginManager.createApi("PortRobertsTest").onCustomEvent("thieving:stall-watch", (watch) => {
    if (watch.player === s.player) watch.unseen = true;
  });
  await before(s, 0);
  click(s, FISH, "Steal-from");
  assert.deepEqual(await thefts(s, 12), [1, 6, 11]);
});

/** Clicks through the open dialogue, answering its question. */
async function talk(s, answer) {
  const pages = [];
  for (let i = 0; i < 12 && dialog(s); i++) {
    const page = dialog(s);
    pages.push(page.text ?? page.options);
    if (page.options?.length) {
      assert.ok(page.options.includes(answer), `${answer} among ${page.options}`);
      s.sdk.client.write.clickDialog(page.options.indexOf(answer));
    } else s.sdk.client.write.continueDialog();
    await s.ticks(1);
  }
  return pages;
}
/** A prisoner, with the Jail Guard at his recorded post (npc-spawns.json): the headless world places nobody. */
async function prisoner(t, setup) {
  const s = await scenario(t, { at: IN_CELL, ...setup });
  s.sdk.client.read.getNearbyNpcs(); // the client's view starts at its first read
  const npc = s.core.NPC.create(JAIL_GUARD, new s.core.Location(1886, 3274, 0));
  s.core.World.getNpcs().add(npc, true);
  npc.setNeedsPlacement(false);
  t.after(() => s.core.World.getNpcs().remove(npc));
  await s.ticks(2);
  return s;
}
async function bribe(s) {
  const guard = s.sdk.client.read.getNearbyNpcs().find((npc) => npc.name === "Jail Guard");
  assert.deepEqual(guard.options.filter(Boolean), ["Bribe"]);
  s.sdk.client.write.interactNpc(guard.index, "Bribe");
  for (let i = 0; i < 5 && !dialog(s); i++) await s.ticks(1);
}

test("the guard lets a prisoner out for 500 coins, and not for less", async (t) => {
  const s = await prisoner(t, { inventory: [["Coins", 499]] });
  assert.equal(varbit(s, IN_JAIL), 1);
  await bribe(s);
  await talk(s);
  assert.deepEqual([coins(s), varbit(s, IN_JAIL)], [499, 1]);
  s.player.getInventory().adds(s.core.ItemIdentifiers.COINS, 1);
  await bribe(s);
  await talk(s, "No.");
  assert.deepEqual([coins(s), varbit(s, IN_JAIL)], [500, 1]);
  await bribe(s);
  assert.ok((await talk(s, "Yes.")).includes(PAID));
  assert.deepEqual([coins(s), varbit(s, IN_JAIL), where(s.player)], [0, 0, [1886, 3273, 0]]);
});

test("\"Yes, and don't ask again.\" pays the next bribe at the click", async (t) => {
  const s = await prisoner(t, { inventory: [["Coins", 1200]] });
  await bribe(s);
  await talk(s, "Yes, and don't ask again.");
  assert.deepEqual([coins(s), varbit(s, QUICK_ESCAPE)], [700, 1]);
  s.player.moveTo(new s.core.Location(...IN_CELL));
  await s.ticks(2);
  await bribe(s);
  assert.equal(dialog(s).text, PAID);
  assert.deepEqual([coins(s), varbit(s, IN_JAIL)], [200, 0]);
  // Too poor for the next one: the guard says so, as if never asked.
  await talk(s);
  s.player.moveTo(new s.core.Location(...IN_CELL));
  await s.ticks(2);
  await bribe(s);
  await talk(s);
  assert.deepEqual([coins(s), varbit(s, IN_JAIL)], [200, 1]);
});

test("the lock is tried every seven ticks until it gives, and the prisoner walks out", async (t) => {
  const s = await scenario(t, { at: [1885, 3273, 0], skills: { thieving: 50 } });
  await s.ticks(2);
  let roll = 0.999;
  t.mock.method(Math, "random", () => roll);
  const had = experience(s);
  click(s, CELL_DOOR, "Picklock");
  await s.ticks(1 + 7 * 2);
  const lines = said(s).filter((line) => /lock\.$/.test(line));
  assert.deepEqual(lines, ["You attempt to pick the lock.", "You fail to pick the lock.", "You attempt to pick the lock.",
    "You fail to pick the lock.", "You attempt to pick the lock."]);
  assert.deepEqual(where(s.player), [1885, 3273, 0]);
  roll = 0;
  await s.ticks(7);
  assert.ok(said(s).includes("You manage to pick the lock."));
  await s.ticks(2);
  assert.deepEqual([where(s.player), varbit(s, IN_JAIL), experience(s) - had], [[1886, 3273, 0], 0, 0]);
  // Shut again, and locked to somebody outside.
  await s.ticks(3);
  click(s, CELL_DOOR, "Open");
  await s.ticks(3);
  assert.equal(said(s).at(-1), "The door is locked.");
  assert.deepEqual(where(s.player), [1886, 3273, 0]);
});

test("clicking the lock on every tick doesn't put the next try off", async (t) => {
  const s = await scenario(t, { at: [1885, 3273, 0] });
  await s.ticks(2);
  t.mock.method(Math, "random", () => 0);
  const picked = () => said(s).filter((line) => line === "You manage to pick the lock.").length;
  for (let tick = 0; tick < 7; tick++) {
    click(s, CELL_DOOR, "Picklock");
    await s.ticks(1);
    assert.equal(picked(), 0, `tick ${tick}`);
  }
  await s.ticks(1);
  assert.equal(picked(), 1, "seven ticks after the first click");
});

for (const [name, act] of Object.entries(OTHER_ACTIONS)) {
  test(`${name} ends the picking`, async (t) => {
    const s = await scenario(t, { at: [1885, 3273, 0], skills: { magic: 99 }, ...FED });
    await s.ticks(2);
    t.mock.method(Math, "random", () => 0);
    click(s, CELL_DOOR, "Picklock");
    await s.ticks(4);
    act(s.sdk.client.write);
    await s.ticks(12);
    const picked = () => said(s).includes("You manage to pick the lock.");
    assert.ok(!picked());
    assert.equal(varbit(s, IN_JAIL), name === "a teleport" ? 0 : 1);
    if (name === "a teleport") return;
    // The next pick takes its full seven ticks, not what the interrupted one had left.
    s.player.getInventory().add(new s.core.Item(s.core.ItemIdentifiers.SHRIMPS, 1)); // back in slot 0
    click(s, CELL_DOOR, "Picklock");
    await s.ticks(3);
    act(s.sdk.client.write);
    await s.ticks(1);
    click(s, CELL_DOOR, "Picklock");
    await s.ticks(7);
    assert.ok(!picked(), "not when the one before was due");
    await s.ticks(1);
    assert.ok(picked());
  });
}

test("walking away ends the picking, and the odds are the H.A.M. jail door's", async (t) => {
  const s = await scenario(t, { at: [1885, 3273, 0] });
  await s.ticks(2);
  t.mock.method(Math, "random", () => 0.999);
  click(s, CELL_DOOR, "Picklock");
  await s.ticks(2);
  s.sdk.client.write.walk(1884, 3272);
  await s.ticks(2);
  Math.random.mock.mockImplementation(() => 0);
  await s.ticks(9);
  assert.deepEqual([where(s.player), varbit(s, IN_JAIL)], [[1884, 3272, 0], 1]);
  const { chartChance, LOCK } = Jail._test;
  assert.deepEqual([1, 99].map((level) => chartChance(level, LOCK.bare) * 256), [11, 253]);
  assert.deepEqual([1, 99].map((level) => chartChance(level, LOCK.lockpick) * 256), [61, 256]);
});
