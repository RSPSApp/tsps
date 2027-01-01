const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, AWAY, BESIDE_JUNA, JUNA, at, home, each, readyToTeleport, widget, send, logout } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { Server } = require("../dist/Server");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Cave = require("../plugins/minigames/tearsofguthix/Cave.TearsOfGuthix");

const EQUIPMENT = (161 << 16) | 80;
const BOWL = 4704;
const DRINK = 2045;
const REFUSED = "You cannot gain experience in that skill right now.";
const PERSONAL_BEST = "tears-of-guthix:personal-best";
const PERSONAL_BEST_VARBIT = 10730;
/** The client's IF_BUTTON2 on 160:6: "Setup" on the XP drops orb, on screen the whole visit. */
const XP_DROPS_SETUP = Buffer.from("1900a00006ffffffff", "hex");
const panel = ({ player }) => player.getPacketSender().getSubInterfaceAt(EQUIPMENT);
const held = (player) => player.getEquipment().getSlot(h.core.Equipment.WEAPON_SLOT);
const xp = (player) => player.getSkillManager().getExperience(h.core.Skill.ATTACK);

before(async () => {
  h.key = "tears_of_guthix";
  await h.setup([[3252, 9516], [3222, 3218]], { definitions: true });
});
after(h.teardown);

function actor(t) {
  const f = h.actor(t, { stage: 2, at: BESIDE_JUNA, done: [], attributes: { "account:onboarded": true } });
  f.player.setAttribute("quest.points", 50);
  h.ticks(f, 2);
  return f;
}

function visit(t) {
  const f = actor(t);
  Cave.enter(f.player);
  assert.equal(held(f.player), BOWL);
  assert.equal(panel(f).groupId, 276);
  return f;
}

/** Walked in, with these tears in the bowl. Stream timing is covered by tears-of-guthix-live-parity. */
function collecting(t, tears = 10, f = visit(t)) {
  h.ticks(f, 12);
  const game = Cave._test.games.get(f.player);
  assert.equal(game?.started, true);
  game.tears = tears;
  return f;
}

function walkOut(f) {
  const game = Cave._test.games.get(f.player);
  for (let n = 0; n < 16 && !game.outside; n++) h.tick(f);
  assert.equal(game.outside, true);
  return f;
}

// Use the real walk and both tasks.
function outside(t, tears) {
  const f = collecting(t, tears);
  Cave.finish(f.player);
  return walkOut(f);
}

const said = (f, text) => f.messages.filter((message) => message.text.includes(text)).length;
const drank = (f) => f.animations.some(({ id }) => id === DRINK);

function paid(f) {
  assert.equal(xp(f.player), 100);
  assert.equal(f.player.getAttribute(PERSONAL_BEST), 10);
  assert.equal(f.player.getAttribute(Cave.LAST_VISIT_ATTRIBUTE)?.day, Cave.today());
  assert.equal(held(f.player), -1);
  assert.equal(Cave.isPlaying(f.player), false);
}

async function openSetup(f) {
  const packets = decodeClientPackets(XP_DROPS_SETUP);
  assert.equal(packets.length, 1);
  await send(f, packets[0]);
  assert.equal(f.player.getPacketSender().isBusyModal(), true, "the setup window is open");
}

async function closeSetup(f) {
  await send(f, { type: "interface_close" });
  assert.equal(f.player.getPacketSender().isBusyModal(), false, "the setup window is closed");
}

const DIARY = { diary: "lumbridge", task: "collect-at-least-100-tears-of-guthix-in-one-visi" };
/** Each "Drink From the Tears of Guthix" of this player, and whether the diary's 100-tear task is done. */
function drinksOf({ player }) {
  let drinks = 0;
  h.PM.createApi("TearsPayoutTest").onCustomEvent("tears-of-guthix:drank", (event) => { if (event.player === player) drinks++; });
  return () => {
    const diary = { player, ...DIARY, done: false };
    h.PM.emitCustomEvent("diary:has-task", diary);
    return { drinks, diary: diary.done };
  };
}

/** The XP was refused: told so once, the week is still there, and the tears collected are the player's best. */
function refused(f, tears) {
  assert.equal(said(f, REFUSED), 1);
  assert.equal(said(f, `Tears collected: ${tears} (new personal best)`), 1);
  assert.equal(f.player.getAttribute(PERSONAL_BEST), tears);
  f.player.setAttribute(PERSONAL_BEST, 0);
  unpaid(f);
}

function unpaid({ player }, blocked = false) {
  assert.equal(Cave.isPlaying(player), false);
  assert.equal(held(player), -1);
  assert.equal(player.getInventory().getAmount(BOWL), 0);
  assert.equal(h.core.World.getItems().some(item => item.getItem().getId() === BOWL), false);
  assert.equal(player.getMovementQueue().isMovementBlocked(), blocked);
  assert.equal(player.hasFlag("movement:ignore-clipping"), false);
  assert.equal(player.getAttribute(Cave.LAST_VISIT_ATTRIBUTE), undefined);
  assert.equal(player.getAttribute(PERSONAL_BEST) ?? 0, 0);
  assert.equal(xp(player), 0);
}

for (const [name, interrupt] of Object.entries({
  "zero HP": ({ player }) => player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 0, false),
  "landed elsewhere": (f) => AWAY["a move"](f),
  "unregistered": ({ player }) => player.setRegistered(false),
  "logout": logout,
  "XP locked": ({ player }) => player.setAttribute(h.core.SkillManager.XP_LOCKED_ATTRIBUTE, true),
})) {
  test("after the drink starts: " + name, (t) => {
    const f = outside(t);
    h.ticks(f, 3);
    const game = Cave._test.games.get(f.player);
    assert.equal(game.tabsRestored, true);
    interrupt(f);
    try {
      h.ticks(f, 6);
      if (name === "XP locked") refused(f, 10);
      else {
        unpaid(f);
        assert.equal(said(f, REFUSED), 0);
      }
    } finally {
      if (name === "unregistered") f.player.setRegistered(true);
    }
  });
}

test("a queued Juna visit interrupted during entry returns the loan", async (t) => {
  const f = actor(t);
  await h.clickObject(f, JUNA, [3252, 9516]);
  for (let i = 0; i < 20 && !Cave.isPlaying(f.player); i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, "Okay...");
    else await h.continueLine(f);
  }
  assert.equal(held(f.player), BOWL);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  AWAY["a move"](f);
  h.ticks(f, 12);
  assert.ok(home(f), "left where they landed");
  unpaid(f);
});

/** Moments of a visit, each with the way to it and the way on from it to the walk out. */
const MOMENTS = {
  "the entry walk": [(t) => { const f = visit(t); h.ticks(f, 2); return f; }, (t, f) => { collecting(t, 10, f); Cave.finish(f.player); }],
  "the walk out": [(t) => { const f = collecting(t); Cave.finish(f.player); h.ticks(f, 2); return f; }],
  "the wait to drink": [(t) => outside(t)],
  "the drink": [(t) => { const f = outside(t); h.ticks(f, 3); assert.equal(drank(f), true); return f; }],
};
for (const [moment, [reach, goOn = () => {}]] of Object.entries(MOMENTS)) {
  test(`a window opened and closed during ${moment} still pays`, async (t) => {
    const f = reach(t);
    await openSetup(f);
    h.tick(f);
    await closeSetup(f);
    goOn(t, f);
    h.ticks(f, 20);
    paid(f);
  });

  test(`a window left open from ${moment} still pays`, async (t) => {
    const f = reach(t);
    await openSetup(f);
    goOn(t, f);
    h.ticks(f, 20);
    paid(f);
  });
}

test("a window opened while collecting closes at time up, and Escape on the walk out still pays", async (t) => {
  const f = collecting(t);
  await openSetup(f);
  Cave.finish(f.player);
  assert.equal(f.player.getPacketSender().isBusyModal(), false);
  h.tick(f);
  await closeSetup(f);
  h.ticks(f, 20);
  paid(f);
});

test("with every skill at 200M the visit, best and diary task are recorded", (t) => {
  const f = outside(t, 150);
  const skills = f.player.getSkillManager();
  const cap = h.core.SkillManager.MAX_EXPERIENCE;
  for (const skill of h.core.Skill.values()) skills.setExperience(skill, cap);
  h.ticks(f, 8);
  assert.equal(Cave.isPlaying(f.player), false);
  assert.equal(held(f.player), -1);
  assert.equal(drank(f), true);
  assert.equal(said(f, "Tears collected: 150 (new personal best)"), 1);
  assert.equal(said(f, REFUSED), 0);
  assert.equal(f.player.getAttribute(PERSONAL_BEST), 150);
  assert.equal(f.player.getAttribute(Cave.LAST_VISIT_ATTRIBUTE)?.day, Cave.today());
  assert.equal(drinksOf(f)().diary, true);
  assert.equal(xp(f.player), cap);
});

/** Who gets no XP from the tears: `::lockxp`, and a Shattered Relics character who has not bought the skill. */
const REFUSING = {
  "XP locked before the drink": ({ player }) => player.setAttribute(h.core.SkillManager.XP_LOCKED_ATTRIBUTE, true),
  "a Shattered Relics character with every skill locked": ({ player }) => {
    player.getProfile = () => "league";
    player.setAttribute("league:type", 3);
    player.setAttribute("league:tasks", {});
  },
};
for (const [name, lock] of Object.entries(REFUSING)) {
  test(`${name}: the drink and its tasks happen, the XP is refused and the week stays`, (t) => {
    const f = actor(t), done = drinksOf(f);
    lock(f);
    Cave.enter(f.player);
    collecting(t, 150, f);
    Cave.finish(f.player);
    walkOut(f);
    h.ticks(f, 8);
    assert.equal(drank(f), true);
    assert.deepEqual(done(), { drinks: 1, diary: true });
    if (f.player.getProfile() === "league") {
      assert.ok(f.player.getAttribute("league:tasks")["drink-from-the-tears-of-guthix"] !== undefined, "the league task");
      assert.equal(said(f, "Drink From the Tears of Guthix"), 1);
    }
    refused(f, 150);
  });
}

test("the personal best varbit goes out before the tears line, the skill line and the stat (8d970671 t295, 592a19d9 t337)", (t) => {
  const f = outside(t);
  const { player } = f, sender = player.getPacketSender(), order = [];
  const watch = (object, name, label) => {
    const original = object[name].bind(object);
    object[name] = (...args) => { const what = label(...args); if (what) order.push(what); return original(...args); };
  };
  watch(sender, "sendVarbit", (id, value) => id === PERSONAL_BEST_VARBIT && `best ${value}`);
  watch(player, "sendMessage", (text) => text.includes("Tears collected") && "tears line");
  watch(sender, "sendTypedMessage", (_type, text) => /surge of aggression/.test(text) && "skill line");
  watch(player.getSkillManager(), "addExperiences", () => "stat");
  h.ticks(f, 8);
  assert.deepEqual(order, ["best 10", "tears line", "skill line", "stat"]);
  paid(f);
});

/** The prayer orb's "Setup" puts the quick-prayer page (77) in the prayer tab, 161:81; the Prayer tab's own page is 541. */
const PRAYER = (161 << 16) | 81;
const prayerTab = ({ player }) => player.getPacketSender().getSubInterfaceAt(PRAYER)?.groupId;
async function quickPrayerSetup(f) {
  const orb = h.core.CacheDefinitions.getComponentId("orbs:prayerbutton");
  await send(f, widget(orb >> 16, orb & 0xffff, { buttonNum: 2 }));
  assert.equal(prayerTab(f), 77);
}

test("quick-prayer setup left open is hidden in the cave, and the prayer book is back with the drink", async (t) => {
  const f = actor(t);
  await quickPrayerSetup(f);
  Cave.enter(f.player);
  assert.equal(prayerTab(f), undefined);
  collecting(t, 10, f);
  Cave.finish(f.player);
  walkOut(f);
  h.ticks(f, 3);
  assert.equal(drank(f), true);
  assert.equal(prayerTab(f), 541);
  h.ticks(f, 5);
  paid(f);
});

for (const [moment, [reach, goOn = () => {}]] of Object.entries(MOMENTS).slice(0, 3)) {
  test(`the prayer book is back after quick-prayer setup is opened during ${moment}`, async (t) => {
    const f = reach(t);
    await quickPrayerSetup(f);
    goOn(t, f);
    h.ticks(f, 20);
    paid(f);
    assert.equal(prayerTab(f), 541);
  });
}

test("Juna's box closes when the time is up", async (t) => {
  const f = collecting(t);
  await h.clickObject(f, JUNA, [3252, 9516]);
  assert.match(h.shown(f).text, /I will not permit you to be in the cave for long/);
  Cave._test.games.get(f.player).ticksLeft = 1;
  h.tick(f);
  assert.equal(said(f, "Your time in the cave is up."), 1);
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  walkOut(f);
  h.ticks(f, 8);
  assert.equal(Cave.isPlaying(f.player), false);
  assert.equal(f.player.getAttribute(Cave.LAST_VISIT_ATTRIBUTE)?.day, Cave.today());
});

test("a replacement weapon and hold survive the end of the entry walk", (t) => {
  const f = visit(t);
  const { player } = f;
  const sword = 1277; // bronze sword
  player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(sword, 1));
  player.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 14);
  assert.equal(Cave.isPlaying(player), false);
  assert.equal(held(player), sword);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
  assert.equal(player.hasFlag("movement:ignore-clipping"), false);
});

test("queued Play redraws the panel and cleanup respects a newer tab and bank", async (t) => {
  const f = actor(t);
  f.player.setAttribute("account:onboarded", false);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  await new Promise(resolve => setImmediate(resolve));
  Cave.enter(f.player);
  const first = panel(f);
  assert.equal(first.groupId, 276);
  await f.connection.dispatch([widget(378, 72)]);
  f.connection.processTurnPackets();
  assert.notEqual(panel(f), first);
  assert.equal(panel(f).groupId, 276);
  const sender = f.player.getPacketSender();
  sender.sendTabInterface(80, 77);
  const replacement = panel(f);
  Cave.finish(f.player);
  sender.sendInterface(12);
  h.ticks(f, 9);
  assert.equal(panel(f), replacement);
  assert.equal(f.player.getInterfaceId(), 12);
  assert.equal(Cave.isPlaying(f.player), false);
});

test("unrelated queued tab clicks leave a single lowest-skill payout", async (t) => {
  const f = outside(t);
  await f.connection.dispatch([widget(239, 15), widget(161, 62)]);
  h.ticks(f, 20);
  assert.equal(xp(f.player), 100);
  assert.equal(f.player.getAttribute(Cave.LAST_VISIT_ATTRIBUTE).day, Cave.today());
  assert.equal(held(f.player), -1);
  assert.equal(Cave.isPlaying(f.player), false);
});

test("a cancelled shutdown after persistence retires the drink and keeps the new hold", async (t) => {
  const f = outside(t);
  const task = Cave._test.games.get(f.player).timer;
  f.player.getMovementQueue().setBlockMovement(true);
  let persisted = false;
  const expected = new Error("cancel test shutdown");
  const report = console.error;
  const log = t.mock.method(console, "error", (...args) => {
    if (!args.includes(expected)) report(...args);
  });
  await new Promise(resolve => Server.shutdown("test", {
    afterPersist() { persisted = true; throw expected; },
    onCancelled: resolve,
  }));
  log.mock.restore();
  assert.equal(persisted, true);
  assert.equal(Server.shuttingDown, false);
  h.ticks(f, 20);
  unpaid(f, true);
  assert.equal(task.isRunning(), false);
});

// Each from the last backpack slot (IF_BUTTON2 on 149:0). On main these hold the player for a few ticks and end nothing.
const HOLDS = {
  "a bullroarer swung": [716, "1900950000001b02cc"],
  "a dossier read": [9589, "1900950000001b2575"],
  "a Zadimus corpse buried": [610, "1900950000001b0262"],
};
async function holdWith(f, [id, hex]) {
  const queue = f.player.getMovementQueue(), before = queue.getBlockMovementGeneration();
  f.player.getInventory().setItem(27, new h.core.Item(id, 1));
  await f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
  f.connection.processTurnPackets();
  assert.notEqual(queue.getBlockMovementGeneration(), before, "the item holds the player");
}
/** From the time up to the drink. `each` runs before every tick. */
async function leaveCave(f, each) {
  Cave.finish(f.player);
  for (let tick = 0; tick < 30; tick++) { await each(tick); h.tick(f); }
}

for (const [item, use] of Object.entries(HOLDS)) {
  test(`${item} at any tick of the walk out, the wait and the drink still pays`, async (t) => {
    for (let at = 0; at <= 14; at++) {
      const f = collecting(t);
      await leaveCave(f, (tick) => tick === at && Cave.isPlaying(f.player) && holdWith(f, use));
      paid(f);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `free again after +${at}`);
    }
  });

  test(`${item} on the way in does not stop the visit`, async (t) => {
    for (const at of [0, 2, 4, 6]) {
      const f = visit(t);
      h.ticks(f, at);
      await holdWith(f, use);
      collecting(t, 10, f);
      Cave.finish(f.player);
      h.ticks(f, 25);
      paid(f);
    }
  });

  test(`${item} as the time runs out still pays`, async (t) => {
    const f = collecting(t);
    await holdWith(f, use);
    Cave._test.games.get(f.player).ticksLeft = 1;
    h.ticks(f, 30);
    paid(f);
  });

  test(`${item} on the walk out, then walking off: the drink still pays`, async (t) => {
    for (const at of [1, 3, 5]) {
      const f = collecting(t);
      await leaveCave(f, async (tick) => {
        if (tick === at) await holdWith(f, use);
        if (tick > at && Cave.isPlaying(f.player)) await f.connection.dispatch([{ type: "move", worldX: 3247, worldY: 9516, modifierFlags: 0 }]);
      });
      paid(f);
    }
  });
}

/**
 * A hold lets go of the walk's own, so the player can stroll off Juna's tiles, where teleports work, before the drink. A cast
 * alone ends nothing, as on main.
 */
for (const [name, lastLost] of [["a teleport spell", 11], ["a teleport tablet", 10]]) {
  test(`${name} cast before the drink or the payout still pays, unless it lands first`, async () => {
    for (let cast = 10; cast <= 13; cast++) {
      await each(async (t) => {
        const f = collecting(t);
        readyToTeleport(f);
        await leaveCave(f, async (tick) => {
          if (tick === 2) await holdWith(f, HOLDS["a bullroarer swung"]);
          if (tick > 2 && tick < cast) await f.connection.dispatch([{ type: "move", worldX: 3245, worldY: 9516, modifierFlags: 0 }]);
          if (tick !== cast) return;
          assert.ok(at(f)[0] < BESIDE_JUNA[0], "off Juna's tiles");
          const starts = f.player.getTeleportStarts();
          await AWAY[name](f);
          assert.equal(f.player.getTeleportStarts(), starts + 1, "the cast began");
        });
        assert.ok(home(f), "landed");
        if (cast <= lastLost) unpaid(f);
        else paid(f);
      });
    }
  });
}

test("a cast broken off at any moment of the visit ends nothing", async () => {
  for (const [moment, [reach, goOn = () => {}]] of Object.entries(MOMENTS)) {
    await each(async (t) => {
      const f = reach(t);
      f.player.setTeleporting(true);
      h.tick(f);
      f.player.setTeleporting(false);
      assert.equal(Cave.isPlaying(f.player), true, moment);
      goOn(t, f);
      h.ticks(f, 20);
      paid(f);
    });
  }
});
