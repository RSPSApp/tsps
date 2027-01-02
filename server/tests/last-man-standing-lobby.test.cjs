// Run after `yarn build`: node --test tests/last-man-standing-lobby.test.cjs
//
// The Last Man Standing lobby as a player's client shows it, in a headless world (helpers/scenario.cjs): where the
// overlay is up, the coffer's amounts and boxes, the reward chest, the High Stakes fee, Lisa's call for the last
// player and Pete's vouchers. Recordings are normal worlds of rsprox.net; "Wiki" is its transcript of Lisa, Justine or the coffer.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const Lms = require("../plugins/minigames/lms/Common.LastManStanding");
const { PluginManager } = require("../dist/plugins/PluginManager");

const OVERLAY = 333;
const INSIDE = [3141, 3636, 0];
/** In another map square: the lobby follows who comes into its own. */
const LUMBRIDGE = [3222, 3218, 0];
const MAX_STACK = 2147483647;

async function lobby(t, { at = INSIDE, coins = 0, coffer = 0, introduced = true, config = {}, ...setup } = {}) {
  const core = await boot();
  const read = PluginManager.getPluginConfig.bind(PluginManager);
  t.mock.method(PluginManager, "getPluginConfig", (key, fallback) => (key in config ? config[key] : read(key, fallback)));
  const s = await scenario(t, { at: LUMBRIDGE, ...setup });
  const { player, sdk } = s, { write } = sdk.client, inventory = player.getInventory();
  if (coins) inventory.add(new core.Item(core.ItemIdentifiers.COINS, coins));
  if (introduced) player.setAttribute(Lms.ATTRIBUTES.tutorial, true);
  player.setAttribute(Lms.ATTRIBUTES.coffer, coffer);
  for (const dx of [-64, 0]) core.RegionManager.loadMapFiles(at[0] + dx, at[1]);
  sdk.client.read.getDialog(); // what the client is sent is followed from its first read
  player.moveTo(new core.Location(...at));
  await s.ticks(2);
  const clean = (text) => text?.replace(/<br>/g, "|") ?? null;
  const f = {
    ...s, core, write, inventory,
    coins: () => inventory.getAmount(core.ItemIdentifiers.COINS),
    coffer: () => player.getAttribute(Lms.ATTRIBUTES.coffer),
    box: () => clean(sdk.client.read.getDialog()?.text),
    options: () => sdk.client.read.getDialog()?.options ?? null,
    lines: () => sdk.client.read.getChat().map((entry) => entry.text ?? entry.message),
    overlay: () => sdk.client.read.isInterfaceOpen(OVERLAY),
    async until(done, what, limit = 20) {
      for (let tick = 0; tick < limit; tick++) {
        await s.ticks(1);
        if (done()) return;
      }
      assert.fail(`${what}; the box is ${f.box()}, the options ${JSON.stringify(f.options())}, the lines ${JSON.stringify(f.lines())}`);
    },
    loc(name) {
      const id = Lms.locId(name);
      const found = sdk.client.read.getNearbyLocs().find((loc) => loc.id === id);
      assert.ok(found, `${name} is in sight`);
      write.interactLoc(found.x, found.y, found.id, 1);
    },
    /** The coffer's box, Continue, then a menu option. */
    async chooseAtCoffer(option) {
      f.loc("br_coffer");
      await f.until(() => f.box(), "the coffer answers");
      write.continueDialog();
      await f.until(() => f.options()?.includes(option), `the menu offers ${option}`);
      write.clickDialog(f.options().indexOf(option));
      await f.until(() => sdk.client.read.getPrompt(), "the amount prompt opens");
    },
  };
  return f;
}

test("the overlay opens the tick after the step over the door and closes the tick after the step out (428 t1733-1734)", async (t) => {
  const f = await lobby(t, { at: [3141, 3630, 0] });
  await f.ticks(3);
  assert.equal(f.overlay(), false, "outside the door");
  f.player.setRunning?.(false);
  for (const [to, wanted] of [[3634, true], [3630, false]]) {
    f.write.walk(3141, to, false);
    for (let tick = 0; tick < 8; tick++) {
      const inside = f.player.getLocation().getY() >= 3632;
      await f.ticks(1);
      assert.equal(f.overlay(), inside, `a tick after y was ${inside ? "inside" : "outside"}`);
    }
    assert.equal(f.overlay(), wanted);
  }
});

test("the overlay is up inside the building only, on each of its three floors", async (t) => {
  const f = await lobby(t);
  const IN = [[3141, 3632, 0], [3140, 3636, 0], [3144, 3634, 0], [3137, 3635, 1], [3146, 3636, 1], [3139, 3634, 1], [3141, 3637, 2]];
  const OUT = [[3141, 3631, 0], [3140, 3630, 0], [3137, 3633, 0], [3137, 3634, 0], [3147, 3638, 0], [3147, 3639, 0], [3149, 3638, 0]];
  for (const [tiles, wanted] of [[IN, true], [OUT, false], [IN, true]]) {
    for (const tile of tiles) {
      f.player.moveTo(new f.core.Location(...tile));
      await f.ticks(3);
      assert.equal(f.overlay(), wanted, tile.join());
    }
  }
});

test("the ground floor's overlay tiles are the building: each tile inside, and none that is reached from the yard", async () => {
  const { RegionManager } = await boot();
  RegionManager.loadMapFiles(INSIDE[0], INSIDE[1]);
  const DOORWAY = ["3141,3632", "3142,3632"];
  const reached = (from, shut = [], south = 3620) => {
    const seen = new Set([from.join()]), queue = [from];
    while (queue.length) {
      const [x, y] = queue.pop();
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        const next = [x + dx, y + dy], key = next.join();
        if (next[0] < 3130 || next[0] > 3155 || next[1] < south || next[1] > 3655 || seen.has(key) || shut.includes(key)) continue;
        if (RegionManager.canMove(x, y, ...next, 0, 1, 1, null)) { seen.add(key); queue.push(next); }
      }
    }
    return [...seen];
  };
  const up = (key) => { const [x, y] = key.split(",").map(Number); return Lms.data.lobby.overlay[0].some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1); };
  const hall = reached([3141, 3634], [], 3632), waiting = reached([3141, 3642], [], 3632), yard = reached([3141, 3629], DOORWAY);
  assert.ok(hall.length > 20 && waiting.length > 30 && yard.length > 100 && yard.includes("3145,3632"), "the map is loaded");
  assert.deepEqual([...hall, ...waiting].filter((key) => !up(key)), []);
  assert.deepEqual(yard.filter(up), []);
});

test("a deposit above what is held takes its whole thousands (Wiki)", async (t) => {
  const f = await lobby(t, { coins: 1472 });
  await f.chooseAtCoffer("Deposit money.");
  f.write.countDialog(2000);
  await f.until(() => f.options(), "the menu comes back");
  assert.deepEqual([f.coins(), f.coffer()], [472, 1000]);
});

test("410,472 deposits 410,000 and 1,500 withdraws 1,000 (428 t1725, t2272)", async (t) => {
  const f = await lobby(t, { coins: 410472 });
  await f.chooseAtCoffer("Deposit money.");
  f.write.countDialog(410472);
  await f.until(() => f.options(), "the menu comes back");
  assert.deepEqual([f.coins(), f.coffer()], [472, 410000]);
  await f.chooseAtCoffer("Withdraw money.");
  f.write.countDialog(1500);
  await f.until(() => f.options(), "the menu comes back");
  assert.deepEqual([f.coins(), f.coffer()], [1472, 409000]);
});

test("walking off with the amount asked drops the question: a late answer moves nothing", async (t) => {
  const f = await lobby(t, { coins: 5000 });
  await f.chooseAtCoffer("Deposit money.");
  f.write.walk(3141, 3634, false);
  await f.ticks(2);
  f.write.countDialog(5000);
  await f.ticks(3);
  assert.deepEqual([f.coins(), f.coffer()], [5000, 0]);
});

test("with nothing to deposit the coffer's box is two lines (428 t1924)", async (t) => {
  const f = await lobby(t);
  f.loc("br_coffer");
  await f.until(() => f.box(), "the coffer answers");
  assert.equal(f.box(), "The coffer is empty.|You need at least 1,000 coins to make a deposit.");
  const full = await lobby(t, { coffer: 409000 });
  full.loc("br_coffer");
  await full.until(() => full.box(), "the coffer answers");
  assert.equal(full.box(), "You have 409,000 coins stored in the coffer.|You need at least 1,000 coins to make a deposit.");
});

test("the reward chest: nothing to claim, a claim, and a full stack of coins that keeps the winnings there", async (t) => {
  const f = await lobby(t);
  const claim = async () => {
    const before = f.lines().length;
    f.loc("br_reward_chest");
    await f.until(() => f.lines().length > before, "the chest answers");
    return f.lines().at(-1);
  };
  assert.equal(await claim(), "You have nothing to claim.");
  f.player.setAttribute(Lms.ATTRIBUTES.winnings, 2500000);
  await claim();
  assert.deepEqual([f.coins(), f.player.getAttribute(Lms.ATTRIBUTES.winnings)], [2500000, 0]);
  f.inventory.add(new f.core.Item(f.core.ItemIdentifiers.COINS, MAX_STACK - 2500000));
  f.player.setAttribute(Lms.ATTRIBUTES.winnings, 2500000);
  assert.equal(await claim(), Lms.message("noRoomCoins"));
  assert.deepEqual([f.coins(), f.player.getAttribute(Lms.ATTRIBUTES.winnings)], [MAX_STACK, 2500000]);
});

const RANKED = { skills: Object.fromEntries(["attack", "strength", "defence", "hitpoints", "ranged", "magic", "prayer", "cooking", "woodcutting", "fishing", "mining", "smithing", "crafting", "fletching", "firemaking", "herblore"].map((name) => [name, 99])) };

test("High Stakes without the fee in the coffer: a box (Wiki), and the player stays out", async (t) => {
  const config = { "LastManStanding:highStakes": true };
  const f = await lobby(t, { at: [3141, 3638, 2], coffer: 499000, config, ...RANKED });
  f.loc("br_highstake_entrance");
  await f.until(() => f.box(), "the barrier answers");
  assert.equal(f.box(), "You do not have enough money in your coffer.");
  assert.equal(f.player.getLocation().getY(), 3638);
  const rich = await lobby(t, { at: [3141, 3638, 2], coffer: 500000, config, ...RANKED });
  rich.loc("br_highstake_entrance");
  await rich.until(() => rich.player.getLocation().getY() === 3640, "in with the fee");
});

/** Three players waiting for High Stakes, each with the fee twice in the coffer, and a game of 24. */
async function highStakesQueue(t, config) {
  Object.assign(config, { "LastManStanding:highStakes": true, "LastManStanding:minPlayers": 24 });
  const people = [];
  for (const x of [3141, 3142, 3141]) {
    const f = await lobby(t, { at: [x, 3638, 2], coffer: 1000000, config, ...RANKED });
    f.loc("br_highstake_entrance");
    await f.until(() => f.player.getLocation().getY() >= 3640, "in with the fee");
    people.push(f);
  }
  return people;
}
const NO_MONEY = "You do not have enough money in your coffer.";
const told = (f) => f.lines().filter((line) => line === NO_MONEY).length;

test("High Stakes short of a payer: nobody pays, the one without the fee is told once, Lisa calls for one more", async (t) => {
  const config = {};
  const people = await highStakesQueue(t, config);
  const [first, second, broke] = people;
  const lisa = first.core.NPC.create(Lms.npcId("br_host"), new first.core.Location(3141, 3636, 0));
  first.core.World.getNpcs().add(lisa);
  t.after(() => first.core.World.getNpcs().remove(lisa));
  const called = [];
  t.mock.method(lisa, "forceChat", (text) => { called.push(text); });
  second.player.setAttribute(Lms.ATTRIBUTES.freeHighStakes, true);
  broke.player.setAttribute(Lms.ATTRIBUTES.coffer, 499000); // no click was found that does this to a player who waits
  config["LastManStanding:minPlayers"] = 3;
  await first.ticks(35);
  assert.deepEqual(people.map((f) => [f.coffer(), told(f), f.player.getLocation().getY() >= 3640]), [[1000000, 0, true], [1000000, 0, true], [499000, 1, true]]);
  assert.equal(second.player.getAttribute(Lms.ATTRIBUTES.freeHighStakes), true);
  assert.deepEqual([...new Set(called.filter((line) => /High Stakes/.test(line)))], ["Come on, we need another High Stakes participant!"]);
  // With the fee back in the coffer the game begins: a fee from two, the free game of the third.
  broke.player.setAttribute(Lms.ATTRIBUTES.coffer, 500000);
  await first.ticks(1);
  assert.deepEqual(people.map((f) => f.coffer()), [500000, 1000000, 0]);
  assert.equal(second.player.getAttribute(Lms.ATTRIBUTES.freeHighStakes), false);
});

test("High Stakes with enough payers goes on without the one who can't pay", async (t) => {
  const config = {};
  const people = await highStakesQueue(t, config);
  const Match = require("../plugins/minigames/lms/Match.LastManStanding");
  people[0].player.setAttribute(Lms.ATTRIBUTES.coffer, 0);
  config["LastManStanding:minPlayers"] = 2;
  await people[0].ticks(1);
  assert.deepEqual(people.map((f) => [f.coffer(), Match.gameOf(f.player) != null, told(f)]), [[0, false, 1], [500000, true, 0], [500000, true, 0]]);
});

test("High Stakes: a charge that fails after all gives back the fee and the free game taken before it", async (t) => {
  const config = {};
  const people = await highStakesQueue(t, config);
  const Coffer = require("../plugins/minigames/lms/Coffer.LastManStanding"), Match = require("../plugins/minigames/lms/Match.LastManStanding");
  people[0].player.setAttribute(Lms.ATTRIBUTES.freeHighStakes, true);
  const pay = Coffer.pay, charged = [];
  t.mock.method(Coffer, "pay", (player, fee) => (charged.length === 2 ? false : charged.push(pay(player, fee)) > 0));
  config["LastManStanding:minPlayers"] = 3;
  await people[0].ticks(1);
  assert.deepEqual(charged, [true, true]);
  assert.deepEqual(people.map((f) => [f.coffer(), Match.gameOf(f.player) != null]), [[1000000, false], [1000000, false], [1000000, false]]);
  assert.equal(people[0].player.getAttribute(Lms.ATTRIBUTES.freeHighStakes), true);
});

test("Lisa asks for another participant when one is missing (20261026T161730 t753), for their number when more are", async (t) => {
  const config = {};
  const f = await lobby(t, { at: [3141, 3638, 0], config, ...RANKED });
  const lisa = f.core.NPC.create(Lms.npcId("br_host"), new f.core.Location(3141, 3636, 0));
  f.core.World.getNpcs().add(lisa);
  t.after(() => f.core.World.getNpcs().remove(lisa));
  const called = [];
  t.mock.method(lisa, "forceChat", (text) => { if (/competitive/.test(text)) called.push(text); });
  f.loc("br_competitive_entrance");
  for (const [needed, line] of [[6, "Come on, we need 5 more competitive participants!"], [2, "Come on, we need another competitive participant!"]]) {
    config["LastManStanding:minPlayers"] = needed;
    called.length = 0;
    await f.until(() => called.length, "Lisa calls", 40);
    assert.equal(called[0], line);
  }
});

test("Pete's vouchers used on Justine: her box with the new total (Wiki)", async (t) => {
  const f = await lobby(t);
  const justine = f.core.NPC.create(Lms.npcId("br_reward_shopkeeper"), new f.core.Location(3142, 3636, 0));
  f.core.World.getNpcs().add(justine);
  t.after(() => f.core.World.getNpcs().remove(justine));
  f.inventory.add(new f.core.Item(Lms.objId(Lms.data.shop.voucher), 25));
  f.player.setAttribute(Lms.POINTS_ATTRIBUTE, 5);
  await f.ticks(2);
  f.write.useItemOnNpc(0, justine.getIndex());
  await f.until(() => f.box(), "Justine answers");
  assert.equal(f.box(), "You hand in your voucher and now have 30 points to spend in Justine's store.");
  assert.deepEqual([Lms.points(f.player), f.inventory.getFreeSlots()], [30, 28]);
});

// ---------------------------------------------------------------- before Lisa's introduction

/** Lisa beside the player, and a click on her. */
async function clickLisa(t, { core, player, ticks, sdk }) {
  const at = player.getLocation();
  const npc = core.NPC.create(Lms.npcId("br_host_main"), new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  await ticks(2);
  sdk.client.write.interactNpc(npc.getIndex(), 1);
}
const briefed = (f) => f.sdk.client.read.getVarbit(Lms.varbitId("br_tutorial"));

/** Lisa's introduction up to its last page; `each` runs on every tick of it. */
async function hearLisa(t, f, each = () => {}) {
  await clickLisa(t, f);
  await f.until(() => f.box(), "Lisa answers");
  f.write.continueDialog();
  await f.until(() => f.options()?.includes("Tell me more."), "her menu");
  f.write.clickDialog(f.options().indexOf("Tell me more."));
  for (let pages = 0; pages < 20; pages++) {
    await f.ticks(1);
    each();
    if (f.box()?.startsWith("Remember, this is a solo competition!")) return;
    f.write.continueDialog();
  }
  assert.fail(`no last page; the box is ${f.box()}`);
}

test("the overlay stays down before Lisa's introduction and opens on the tick that ends it (20261026T161730 t10-47)", async (t) => {
  const f = await lobby(t, { introduced: false });
  for (const tile of [[3141, 3641, 0], [3139, 3634, 1], [3141, 3637, 2], INSIDE]) {
    f.player.moveTo(new f.core.Location(...tile));
    await f.ticks(7);
    assert.equal(f.overlay(), false, tile.join());
  }
  await hearLisa(t, f, () => assert.deepEqual([briefed(f), f.overlay()], [0, false], f.box()));
  f.write.continueDialog();
  for (let tick = 0; tick < 3 && !briefed(f); tick++) {
    assert.equal(f.overlay(), false);
    await f.ticks(1);
  }
  assert.deepEqual([briefed(f), f.overlay()], [1, true], "br_tutorial and 333 on one tick");
  assert.match(f.box(), /^Now that you know more/);
  assert.equal(f.sdk.client.read.getWidgetText(Lms.component("br_lobbyoverlay:rank")), "Novice (500)");
  await f.ticks(6);
  assert.equal(f.overlay(), true);
});

test("an introduction that ends outside the building opens the overlay a tick after the step in, not before", async (t) => {
  const f = await lobby(t, { introduced: false });
  await hearLisa(t, f);
  f.player.moveTo(new f.core.Location(3141, 3630, 0)); // no click was found that leaves her talk open out there
  f.write.continueDialog();
  await f.ticks(7);
  assert.deepEqual([briefed(f), f.overlay()], [1, false]);
  f.write.walk(3141, 3634, false);
  await f.until(() => f.player.getLocation().getY() >= 3632, "over the door");
  await f.ticks(1);
  assert.equal(f.overlay(), true);
});

test("an introduction broken off, by a step or a logout, leaves the overlay down", async (t) => {
  const f = await lobby(t, { introduced: false });
  await hearLisa(t, f);
  f.write.walk(3141, 3634, false);
  await f.ticks(4);
  f.write.continueDialog();
  await f.ticks(3);
  assert.deepEqual([briefed(f), f.overlay()], [0, false]);
  const gone = await lobby(t, { introduced: false });
  await hearLisa(t, gone);
  gone.leaveWorld();
  await f.ticks(3);
  assert.notEqual(gone.player.getAttribute(Lms.ATTRIBUTES.tutorial), true);
  assert.equal(gone.player.getPacketSender().getSubInterfaceAt(Lms.component("toplevel_osrs_stretch:overlay_hud"))?.groupId ?? null, null);
});

test("a bot nobody watches: no overlay before the introduction, the overlay with its end", async (t) => {
  const core = await boot();
  const s = await scenario(t, { at: LUMBRIDGE });
  for (const dx of [-64, 0]) core.RegionManager.loadMapFiles(INSIDE[0] + dx, INSIDE[1]);
  s.player.moveTo(new core.Location(...INSIDE));
  const hud = () => s.player.getPacketSender().getSubInterfaceAt(Lms.component("toplevel_osrs_stretch:overlay_hud"))?.groupId ?? null;
  const done = () => s.player.getAttribute(Lms.ATTRIBUTES.tutorial) === true;
  await s.ticks(7);
  assert.equal(hud(), null);
  const { read, write } = s.sdk.client;
  read.getDialog();
  await clickLisa(t, s);
  await s.ticks(3);
  write.continueDialog();
  await s.ticks(1);
  write.clickDialog(0);
  for (let tick = 0; tick < 20 && !done(); tick++) {
    await s.ticks(1);
    assert.equal(hud(), done() ? OVERLAY : null);
    if (!done()) { write.continueDialog(); assert.equal(hud(), done() ? OVERLAY : null); }
  }
  assert.ok(done());
  assert.equal(hud(), OVERLAY);
});

test("before Lisa's introduction an empty coffer asks for her (Wiki), with coins in the pack or none", async (t) => {
  for (const coins of [0, 5000]) {
    const f = await lobby(t, { introduced: false, coins });
    f.loc("br_coffer");
    await f.until(() => f.box(), "the coffer answers");
    assert.equal(f.box(), "You must talk to Lisa before using the coffer.");
    f.write.continueDialog();
    await f.ticks(3);
    assert.deepEqual([f.box(), f.options(), f.coins(), f.coffer()], [null, null, coins, 0]);
  }
});

test("the coffer opens once Lisa's introduction is heard", async (t) => {
  const f = await lobby(t, { introduced: false, coins: 5000 });
  await hearLisa(t, f);
  f.write.continueDialog();
  await f.until(() => briefed(f), "the introduction ends");
  await f.chooseAtCoffer("Deposit money.");
  f.write.countDialog(5000);
  await f.until(() => f.options(), "the menu comes back");
  assert.deepEqual([f.coins(), f.coffer()], [0, 5000]);
});

test("before Lisa's introduction a coffer with coins in it takes and gives them all the same", async (t) => {
  const f = await lobby(t, { introduced: false, coins: 5000, coffer: 2000 });
  await f.chooseAtCoffer("Deposit money.");
  f.write.countDialog(5000);
  await f.until(() => f.options(), "the menu comes back");
  assert.deepEqual([f.coins(), f.coffer()], [0, 7000]);
  await f.chooseAtCoffer("Withdraw money.");
  f.write.countDialog(7000);
  await f.until(() => f.coffer() === 0, "the coins come out");
  await f.until(() => f.box() === "You must talk to Lisa before using the coffer.", "empty, it asks for Lisa");
  assert.deepEqual([f.coins(), f.coffer(), briefed(f), f.options()], [7000, 0, 0, null]);
});
