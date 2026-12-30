// Run after `yarn build`: node --test tests/ribbiting-tale-hop-off.test.cjs
//
// The client's side of the frog hop-off in The Ribbiting Tale of a Lily Pad Labour Dispute, against four public
// rsprox.com recordings on normal worlds: 00f9e47ab3884a55b2c1fd82c66653b4 ticks 859-908,
// 5c233a3a07df4e2fa5e7d38ec2bddf4c 819-872, ebad4536d9a847b387ba6cc5a537950c 5027-5079,
// 1cd8a386473d4f2b84efdddabdd26aea 7828-7914. Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");

const SUE = 13404, SUE_TILE = [1694, 2996, 0], BESIDE = [1694, 2995, 0];
const STAGE_DEMOCRACY_DONE = 14, STAGE_TERMS = 16;
const CUTSCENE = 542, GRAVESTONE = 12139, MINIMAP = 6719, BUSY = 12393;
/** fov_clamp, draw_distance_max_override and option_hide_rooftops_override; option_areasounds_override and areasounds_override. */
const VIEW_VARBITS = { 4606: 3, 18141: 1, 17775: 1 }, VIEW_VARPS = { 5589: 25, 5588: 1 };
/** settings_set_draw_distance and settings_apply_remove_roof at both ends; highlighting_off, highlighting_on. */
const VIEW_SCRIPTS = [6021, 7917], HIGHLIGHTS_OFF = 5485, HIGHLIGHTS_ON = 5487;
const XP_DROPS = 9, XP_DROPS_GROUP = 122;
const SCENE_TILE = "1696,2983", LUMBRIDGE = [3222, 3218, 0];
const TOPLEVEL = 161, FADE_UID = (TOPLEVEL << 16) | 1, FADE_SCRIPT = 948;
/** The nine side tabs live closes: combat, stats, journal, inventory, worn, prayer, magic, settings, emotes. */
const TABS = [76, 77, 78, 79, 80, 81, 82, 87, 88];
/** From either fade out to the client's change. */
const DARK = 2;
let core;

before(async () => {
  h.key = "the_ribbiting_tale_of_a_lily_pad_labour_dispute";
  await h.setup([[1692, 2983], [1694, 2996], [3222, 3218]], { definitions: true });
  core = h.core;
});
after(h.teardown);

/** Talks to Sue until the screen fades: `f.sent` is what the client is told from there on, `f.dark` that tick. */
async function hopOff(t, prepare = () => {}) {
  const f = h.actor(t, { stage: STAGE_DEMOCRACY_DONE, at: BESIDE, done: ["children_of_the_sun"] });
  prepare(f);
  h.ticks(f, 2);
  f.sent = [];
  f.fades = [];
  f.songs = [];
  f.lights = [];
  const sender = f.player.getPacketSender();
  const wrap = (name, seen) => {
    const original = sender[name];
    sender[name] = function (...args) { seen(...args); return original.apply(this, args); };
  };
  const note = (what) => f.sent.push([f.tick, what]);
  wrap("sendVarbit", (id, value) => { if ([CUTSCENE, GRAVESTONE, MINIMAP].includes(id) || id in VIEW_VARBITS) note(`${id}=${value}`); });
  wrap("sendConfig", (id, value) => { if (id in VIEW_VARPS) note(`varp ${id}=${value}`); });
  wrap("sendInterfaceScript", (id) => { if ([...VIEW_SCRIPTS, HIGHLIGHTS_OFF, HIGHLIGHTS_ON].includes(id)) note(`script ${id}`); });
  wrap("sendSong", (id) => f.songs.push([f.tick, id]));
  wrap("sendHideNpcOps", (hide) => note(`npc menus ${hide ? "off" : "on"}`));
  wrap("sendHideObjOps", (hide) => note(`item menus ${hide ? "off" : "on"}`));
  wrap("closeSubInterface", (uid) => { if (uid === ((TOPLEVEL << 16) | XP_DROPS)) note("xp drops closed"); else if (uid >>> 16 === TOPLEVEL && TABS.includes(uid & 65535)) note(`tab ${uid & 65535} closed`); });
  // It takes a tab's number (0-13) or its slot (76-89), and may close what the slot held first.
  const openTab = sender.sendTabInterface;
  sender.sendTabInterface = function (tab, group) {
    const sent = openTab.call(this, tab, group);
    note(`tab ${tab < TABS[0] ? TABS[0] + tab : tab} open`);
    return sent;
  };
  wrap("sendSubInterface", (uid, id, type, options) => {
    if (uid === ((TOPLEVEL << 16) | XP_DROPS) && id === XP_DROPS_GROUP) note("xp drops open");
    if (uid === FADE_UID) for (const { scriptId, args } of options.postScripts) if (scriptId === FADE_SCRIPT) (args[1] === 255 ? f.fades : f.lights).push(f.tick);
  });
  await h.talk(f, h.spawn(f, SUE, SUE_TILE));
  await advance(f, () => f.fades.length === 1);
  return f;
}
/** Reads on until `done`. */
async function advance(f, done) {
  for (let i = 0; i < 250 && !done(); i++) {
    if (h.shown(f)?.text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(done());
}
const view = (on) => [...Object.entries(VIEW_VARBITS).map(([id, value]) => `${id}=${on ? value : 0}`),
  ...Object.entries(VIEW_VARPS).map(([id, value]) => `varp ${id}=${on ? value : 0}`), ...VIEW_SCRIPTS.map((id) => `script ${id}`),
  `script ${on ? HIGHLIGHTS_OFF : HIGHLIGHTS_ON}`, `xp drops ${on ? "closed" : "open"}`];
const ON = [...view(true), `${CUTSCENE}=1`, `${GRAVESTONE}=1`, `${MINIMAP}=2`, "item menus off", "npc menus off", ...TABS.map((tab) => `tab ${tab} closed`)].sort();
const OFF = [...view(false), `${CUTSCENE}=0`, `${GRAVESTONE}=0`, `${MINIMAP}=0`, "item menus on", "npc menus on", ...TABS.map((tab) => `tab ${tab} open`)].sort();
/** What `tick` told the client, the last word on each thing. */
const at = (f, tick) => {
  const last = new Map();
  for (const [sent, what] of f.sent) if (sent === tick) last.set(what.replace(/=.*| (closed|open|on|off)$/, ""), what);
  return [...last.values()].sort();
};
const back = (f) => {
  const last = (id) => f.sent.filter(([, what]) => what.startsWith(`${id}=`)).at(-1)?.[1];
  assert.deepEqual([last(CUTSCENE), last(GRAVESTONE), last(MINIMAP)], [`${CUTSCENE}=0`, `${GRAVESTONE}=0`, `${MINIMAP}=0`]);
  for (const what of OFF.filter((name) => !name.startsWith("xp drops"))) assert.ok(f.sent.some(([, sent]) => sent === what), what);
};

const xpDrops = (f) => f.player.setAttribute(core.XPDROPS_ENABLED_ATTRIBUTE, true);

test("two ticks into each fade out the client enters and leaves the cutscene", async (t) => {
  const f = await hopOff(t, xpDrops);
  h.ticks(f, 4);
  assert.deepEqual(f.sent.filter(([tick]) => tick < f.fades[0] + DARK), [], "nothing before the dark");
  assert.deepEqual(at(f, f.fades[0] + DARK), ON);
  await advance(f, () => f.fades.length === 2);
  assert.equal(h.stage(f), STAGE_TERMS);
  assert.deepEqual(f.sent.filter(([tick]) => tick > f.fades[0] + DARK), [], "nothing between the two");
  h.ticks(f, 3);
  assert.deepEqual(at(f, f.fades[1] + DARK), OFF);
  h.ticks(f, 8);
  const later = f.sent.filter(([tick]) => tick > f.fades[1] + DARK).map(([, what]) => what);
  assert.ok(later.every((what) => what === `${MINIMAP}=0`), later.join());
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

const LEAVE = {
  "a teleport the player does not cast": (f) => TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
  "being moved": (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
  "a death": (f) => f.player.setHitpoints(0),
  "a logout": (f) => PluginManager.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
};
const WHEN = { "in the opening dark": 1, "as the change lands": DARK, "in the scene": 5 };
for (const [how, leave] of Object.entries(LEAVE)) for (const [when, ticks] of Object.entries(WHEN)) {
  test(`${how} ${when} leaves no cutscene behind`, async (t) => {
    const f = await hopOff(t);
    h.ticks(f, ticks);
    leave(f);
    h.ticks(f, 20);
    if (f.sent.some(([, what]) => what === `${CUTSCENE}=1`)) back(f);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(h.shown(f), null);
    assert.equal(h.stage(f), STAGE_DEMOCRACY_DONE);
  });
}

// 00f9e47a ticks 861 and 910, 5c233a3a 821 and 877, ebad4536 5029 and 5084, 1cd8a386 7830 and 7916.
test("the area's song is sent again with the change and with the closing light", async (t) => {
  const f = await hopOff(t);
  const song = f.player.getSession().getCurrentMusicTrack();
  assert.ok(song >= 0);
  await advance(f, () => f.fades.length === 2);
  h.ticks(f, 8);
  assert.equal(f.lights.length, 2);
  assert.deepEqual(f.songs, [[f.fades[0] + DARK, song], [f.lights[1], song]]);
});

test("a player with the experience drops off does not get them from the scene", async (t) => {
  const f = await hopOff(t, ({ player }) => player.setAttribute(core.XPDROPS_ENABLED_ATTRIBUTE, false));
  await advance(f, () => f.fades.length === 2);
  h.ticks(f, 8);
  assert.ok(!f.sent.some(([, what]) => what === "xp drops open"));
});

/** Nothing of the scene is left on the client or the player. */
function free(f, why) {
  const sender = f.player.getPacketSender();
  assert.deepEqual([CUTSCENE, MINIMAP, BUSY, ...Object.keys(VIEW_VARBITS).map(Number)].map((id) => sender.getVarbit(id)), [0, 0, 0, 0, 0, 0], why);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, why);
  assert.equal(f.player.isUntargetable(), false, why);
  assert.ok(!f.player.getPrivateArea(), `${why}: still in the scene's area`);
  assert.equal(f.dark, false, why);
}
/** Follows the overlay: `f.dark` while it is mounted. */
function overlay(f) {
  const sender = f.player.getPacketSender();
  const { sendSubInterface, closeSubInterface } = sender;
  f.dark = true;
  sender.sendSubInterface = function (uid, ...rest) { if (uid === FADE_UID) f.dark = true; return sendSubInterface.call(this, uid, ...rest); };
  sender.closeSubInterface = function (uid, ...rest) { if (uid === FADE_UID) f.dark = false; return closeSubInterface.call(this, uid, ...rest); };
}
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()].join();
/** The closing dark runs from its first tick to Sue's talk, six later; a tick on either side of it too. */
const CLOSING = [0, 1, 2, 3, 4, 5, 6, 7];
const TELEPORT = "a teleport the player does not cast";
for (const how of [TELEPORT, "being moved", "a death", "a logout"]) {
  test(`${how} on any tick of the closing dark: not pulled back, talked to, held or left dark`, async (t) => {
    for (const ticks of CLOSING) {
      const f = await hopOff(t);
      await advance(f, () => f.fades.length === 2);
      overlay(f);
      h.ticks(f, ticks);
      LEAVE[how](f);
      const seen = [];
      let away = false;
      for (let i = 0; i < 25; i++) {
        h.tick(f);
        away ||= where(f) !== SCENE_TILE && where(f) !== BESIDE.slice(0, 2).join();
        if (away) seen.push([where(f) === SCENE_TILE || where(f) === BESIDE.slice(0, 2).join(), h.shown(f)?.text ?? null]);
      }
      const why = `${how} ${ticks}`;
      if (how !== "a logout") {
        assert.ok(away, why);
        // The tick of the move may still hold the line; from the next one there is neither a way back nor a talk.
        assert.deepEqual(seen.slice(1).filter(([back, text]) => back || text), [], why);
      }
      free(f, why);
      assert.equal(h.stage(f), STAGE_TERMS, why);
    }
  });
}

test("a spell, a tablet and an Ectophial are refused and not used up on any tick of the closing dark", async (t) => {
  const { ItemIdentifiers } = core;
  const useItem = (id, option) => (f) => f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(id), itemId: id, option }]);
  const WAYS = [
    [[ItemIdentifiers.LAW_RUNE, ItemIdentifiers.AIR_RUNE, ItemIdentifiers.AIR_RUNE, ItemIdentifiers.AIR_RUNE, ItemIdentifiers.FIRE_RUNE], (f) => {
      const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
      return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
    }],
    [[ItemIdentifiers.VARROCK_TELEPORT], useItem(ItemIdentifiers.VARROCK_TELEPORT, "Break")],
    [[ItemIdentifiers.ECTOPHIAL], useItem(ItemIdentifiers.ECTOPHIAL, "Empty")],
  ];
  // Sue's line is up six ticks in, and a packet is handled a tick after it is sent.
  for (const [items, use] of WAYS) for (const ticks of [0, 1, 2, 3, 4]) {
    const f = await hopOff(t, ({ player }) => {
      for (const id of items) player.getInventory().add(new core.Item(id, 1), false);
      player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 61);
      player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 61, false);
    });
    await advance(f, () => f.fades.length === 2);
    overlay(f);
    h.ticks(f, ticks);
    await use(f);
    h.ticks(f, 10);
    const why = `${items[0]} ${ticks}`;
    assert.equal(where(f), BESIDE.slice(0, 2).join(), why);
    for (const id of new Set(items)) assert.equal(f.player.getInventory().getAmount(id), items.filter((item) => item === id).length, why);
    free(f, why);
    assert.match(h.shown(f)?.text ?? "", /now that's all sorted/, why);
  }
});

test("cancelTasks on any tick of the closing dark still ends it with Sue's talk", async (t) => {
  for (const ticks of CLOSING) {
    const f = await hopOff(t);
    await advance(f, () => f.fades.length === 2);
    overlay(f);
    h.ticks(f, ticks);
    core.TaskManager.cancelTasks(f.player);
    core.TaskManager.cancelTasks(f.player.getIndex());
    h.ticks(f, 9);
    free(f, `${ticks}`);
    assert.match(h.shown(f)?.text ?? "", /now that's all sorted/, `${ticks}`);
  }
});

test("moved about inside the scene's own map, the player leaves the scene and its area", async (t) => {
  const f = await hopOff(t);
  overlay(f);
  h.ticks(f, 8);
  f.player.moveTo(new core.Location(1689, 2979, 0));
  h.ticks(f, 3);
  free(f);
  assert.equal(where(f), "1689,2979");
  assert.equal(h.stage(f), STAGE_DEMOCRACY_DONE);
});

test("cancelTasks on the player does not strand it", async (t) => {
  const f = await hopOff(t);
  const cancel = () => { core.TaskManager.cancelTasks(f.player); core.TaskManager.cancelTasks(f.player.getIndex()); };
  cancel();
  h.ticks(f, 3);
  cancel();
  await advance(f, () => f.fades.length === 2);
  cancel();
  h.ticks(f, 8);
  back(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a line closed without continuing opens again and the scene still ends", async (t) => {
  const f = await hopOff(t);
  overlay(f);
  const closed = new Set();
  for (let i = 0; i < 250 && f.fades.length < 2; i++) {
    const line = h.shown(f)?.text;
    if (!line) { h.tick(f); continue; }
    if (closed.has(line)) { await h.continueLine(f); continue; }
    closed.add(line);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 3);
    assert.ok(h.shown(f)?.text, `a line is back after closing: ${line}`);
  }
  assert.ok(closed.size > 1);
  h.ticks(f, 12);
  assert.equal(h.stage(f), STAGE_TERMS);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});
