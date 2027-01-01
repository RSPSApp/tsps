const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Diaries = require("../plugins/achievements/AchievementDiaries.plugin");
const DiaryData = require("../plugins/achievements/diaries/Data.AchievementDiaries");
const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
const KaramjaDiary = require("../plugins/achievements/diaries/KaramjaDiary.AchievementDiaries");
const EliteTaskProgress = require("../plugins/achievements/diaries/ArdougneEliteTaskProgress.AchievementDiaries");

let core;
let emit;
const zones = [];
const submitted = [];
const diary = DiaryData.BY_KEY.get("karamja");
const T = KaramjaDiary._test;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  const listeners = new Map();
  emit = (name, event) => (listeners.get(name) ?? []).forEach((handler) => handler(event));
  const api = new Proxy({
    core,
    persistAttribute() {},
    getTaskManager: () => ({ submit: (task) => submitted.push(task) }),
    onCustomEvent(name, handler) {
      const entries = listeners.get(name) ?? [];
      entries.push(handler);
      listeners.set(name, entries);
    },
    emitCustomEvent: emit,
    onZoneEnter: (zone, handler) => { zones.push({ zone, handler }); },
  }, { get: (target, key) => key in target ? target[key] : () => {} });
  Progress(api);
  api.onCustomEvent("diary:task", Diaries._test.onTask);
  EliteTaskProgress.register(api);
  KaramjaDiary.register(api);
  PluginManager.emitCustomEvent = emit;
});

function playerAt(x, y, z = 0, { cape = null, privateArea = null } = {}) {
  const attributes = new Map();
  const messages = [];
  const sender = { sendVarbit() { return sender; }, sendSoundEffect() { return sender; } };
  return {
    attributes,
    messages,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => new core.Location(x, y, z),
    getPrivateArea: () => privateArea,
    isPlayer: () => true,
    isRegistered: () => true,
    sendMessage(text) { messages.push(text); },
    getPacketSender: () => sender,
    getEquipment: () => ({ get: (slot) => cape == null ? null : { getId: () => cape, slot } }),
  };
}

const done = (player) => Progress.doneTasks(player, diary);
const obj = (name) => core.CacheDefinitions.getObjId(name);
const at = (box) => [Math.floor((box.minX + box.maxX) / 2), Math.floor((box.minY + box.maxY) / 2)];

test("five plantation bananas count; other banana trees do not", () => {
  const [x, y] = at(T.BANANA_PLANTATION);
  const player = playerAt(x, y);
  const tree = { getLocation: () => new core.Location(x, y, 0) };
  for (let i = 0; i < 4; i++) {
    emit("banana-tree:picked", { player, object: tree });
    assert.equal(done(player).has(T.BANANA_TASK), false);
  }
  emit("banana-tree:picked", { player, object: tree });
  assert.ok(done(player).has(T.BANANA_TASK));
  assert.equal(player.getAttribute("karamja-diary:bananas-picked"), 5);
  assert.equal(player.messages.filter((text) => text === "Well done! A Karamja task has been updated.").length, 4);

  const ape = playerAt(2700, 2700);
  const apeTree = { getLocation: () => new core.Location(2700, 2700, 0) };
  for (let i = 0; i < 5; i++) emit("banana-tree:picked", { player: ape, object: apeTree });
  assert.equal(done(ape).has(T.BANANA_TASK), false);
});

test("a validated unfinished banana count interrupts Ardougne Elite progress", () => {
  const [x, y] = at(T.BANANA_PLANTATION);
  const player = playerAt(x, y);
  const task = EliteTaskProgress._test.MANTA_TASK;
  emit(EliteTaskProgress._test.STAGE_EVENT, { player, task, stage: "caught" });
  const query = () => {
    const request = { player, task };
    emit(EliteTaskProgress._test.QUERY_EVENT, request);
    return request.result;
  };
  assert.deepEqual(query(), { stage: "caught" });

  emit("banana-tree:picked", { player, object: { getLocation: () => new core.Location(x, y, 0) } });
  assert.equal(player.getAttribute("karamja-diary:bananas-picked"), 1);
  assert.equal(done(player).has(T.BANANA_TASK), false);
  assert.equal(query(), null);
});

test("five Karamja seaweed pickups count; another item or island does not", () => {
  const player = playerAt(2800, 3000);
  const pile = { getPosition: () => new core.Location(2800, 3000, 0) };
  for (let i = 0; i < 4; i++) {
    emit("ground-items:taken", { player, groundItem: pile, source: "pickup", itemId: core.ItemIdentifiers.SEAWEED, amount: 1 });
    assert.equal(done(player).has(T.SEAWEED_TASK), false);
    // rsprox 73: each of the first four pickups prints this line
    assert.deepEqual(player.messages, Array(i + 1).fill("Well done! A Karamja task has been updated."));
  }
  emit("ground-items:taken", { player, groundItem: pile, source: "pickup", itemId: core.ItemIdentifiers.SEAWEED, amount: 1 });
  assert.ok(done(player).has(T.SEAWEED_TASK));
  // the fifth completes the task: the completion line replaces the update line
  assert.equal(player.messages.filter((text) => text.includes("task has been updated")).length, 4);
  assert.match(player.messages.at(-1), /You have completed an easy task in the Karamja area/);
  // once done, further pickups say nothing
  const before = player.messages.length;
  emit("ground-items:taken", { player, groundItem: pile, source: "pickup", itemId: core.ItemIdentifiers.SEAWEED, amount: 1 });
  assert.equal(player.messages.length, before);

  const entrana = playerAt(2804, 3382);
  const entranaPile = { getPosition: () => new core.Location(2804, 3382, 0) };
  for (let i = 0; i < 5; i++) {
    emit("ground-items:taken", { player: entrana, groundItem: entranaPile, source: "pickup", itemId: core.ItemIdentifiers.SEAWEED, amount: 1 });
  }
  assert.equal(done(entrana).has(T.SEAWEED_TASK), false);

  // Wiki: "from anywhere on Karamja". Port Sarim, Rimmington and East Ardougne are not (the old box took them in).
  for (const [x, y] of [[3040, 3240], [2955, 3215], [2660, 3300]]) {
    const mainland = playerAt(x, y);
    const mainlandPile = { getPosition: () => new core.Location(x, y, 0) };
    for (let i = 0; i < 5; i++) {
      emit("ground-items:taken", { player: mainland, groundItem: mainlandPile, source: "pickup", itemId: core.ItemIdentifiers.SEAWEED, amount: 1 });
    }
    assert.equal(done(mainland).has(T.SEAWEED_TASK), false, `${x},${y} is not Karamja`);
  }
  // Brimhaven, Musa Point, Shilo Village and Cairn Isle are.
  for (const [x, y] of [[2760, 3178], [2920, 3170], [2850, 2955], [2765, 2975]]) assert.ok(T.onKaramja(new core.Location(x, y, 0)), `${x},${y}`);
});

test("gold only in the north-west mine", () => {
  const [x, y] = at(T.NORTH_BRIMHAVEN_MINE);
  const inMine = playerAt(x, y);
  emit("mining:success", { player: inMine, itemId: core.ItemIdentifiers.GOLD_ORE });
  assert.ok(done(inMine).has("mine-some-gold-from-the-rocks-on-the-north-west"));

  const elsewhere = playerAt(3200, 3200);
  emit("mining:success", { player: elsewhere, itemId: core.ItemIdentifiers.GOLD_ORE });
  assert.equal(done(elsewhere).has("mine-some-gold-from-the-rocks-on-the-north-west"), false);
});

test("a red topaz counts from Karamja's gem rocks only", () => {
  const TASK = "mine-a-red-topaz-from-a-gem-rock";
  const topaz = core.ItemIdentifiers.UNCUT_RED_TOPAZ;
  const mine = (event, x, y, z = 0) => {
    const p = playerAt(x, y, z);
    emit(event, { player: p, itemId: topaz, location: new core.Location(x, y, z) });
    return done(p).has(TASK);
  };
  // Placed gem rocks (11380/11381, yarn dump:loc): Shilo Village above and below ground.
  assert.equal(mine("mining:success", 2825, 3001), true);
  assert.equal(mine("mining:success", 2826, 9389), true);
  assert.equal(mine("mining:success", 2852, 9390), true);
  // Lunar Isle's mine (map square 36,161, level 2) and the Onyx Crest (46,35).
  assert.equal(mine("mining:success", 2335, 10336, 2), false);
  assert.equal(mine("mining:success", 2970, 2270), false);
  // The Tai Bwo Wannai Cleanup's own gem rocks.
  assert.equal(mine("tai-bwo-wannai-cleanup:gem-mined", 2770, 3061), true);
  const opal = playerAt(2770, 3061);
  emit("tai-bwo-wannai-cleanup:gem-mined", { player: opal, itemId: core.ItemIdentifiers.UNCUT_OPAL, location: opal.getLocation() });
  assert.equal(done(opal).has(TASK), false);
});

test("the horse shoe mine is its peninsula, not Brimhaven town", () => {
  const TASK = "create-an-antivenom-potion-whilst-standing-in-th";
  const mix = (x, y) => {
    const p = playerAt(x, y);
    emit("herblore:made", { player: p, itemId: obj("antivenom4") });
    return done(p).has(TASK);
  };
  // Among the gold rocks, and by the poison scorpions west of them.
  for (const [x, y] of [[2732, 3225], [2720, 3212], [2741, 3230]]) assert.equal(mix(x, y), true, `${x},${y}`);
  // Garth's fruit tree patch, Shipwright Steve, the pirates and the west shore path into town.
  for (const [x, y] of [[2766, 3212], [2769, 3228], [2763, 3186], [2740, 3195]]) assert.equal(mix(x, y), false, `${x},${y}`);
});

test("cooked spider on stick or shaft, and thoroughly cooked karambwan", () => {
  const player = playerAt(3000, 3000);
  emit("cooking:success", { player, itemId: obj("tbw_spider_on_stick_cooked") });
  assert.ok(done(player).has("cook-a-spider-on-a-stick"));
  const shaft = playerAt(3000, 3000);
  emit("cooking:success", { player: shaft, itemId: obj("tbw_spider_on_shaft_cooked") });
  assert.ok(done(shaft).has("cook-a-spider-on-a-stick"));

  const burnt = playerAt(3000, 3000);
  emit("cooking:success", { player: burnt, itemId: obj("tbw_spider_on_shaft_burnt") });
  assert.equal(done(burnt).has("cook-a-spider-on-a-stick"), false);

  emit("cooking:success", { player, itemId: core.ItemIdentifiers.COOKED_KARAMBWAN });
  assert.ok(done(player).has("cook-a-karambwan-thoroughly"));
  const poor = playerAt(3000, 3000);
  emit("cooking:success", { player: poor, itemId: obj("tbwt_poorly_cooked_karambwan") });
  assert.equal(done(poor).has("cook-a-karambwan-thoroughly"), false);
});

test("teak and mahogany count only on Karamja (#8882)", () => {
  const chop = (player) => {
    emit("woodcutting:success", { player, logId: core.ItemIdentifiers.TEAK_LOGS });
    emit("woodcutting:success", { player, logId: core.ItemIdentifiers.MAHOGANY_LOGS });
    return ["cut-a-log-from-a-teak-tree", "cut-a-log-from-a-mahogany-tree"].map((task) => done(player).has(task));
  };
  // The Hardwood Grove in Tai Bwo Wannai and the Kharazi Jungle.
  assert.deepEqual(chop(playerAt(2823, 3084)), [true, true]);
  assert.deepEqual(chop(playerAt(2830, 2910)), [true, true]);
  // Teaks and mahoganies elsewhere: Ape Atoll, Castle Wars, Uzer, Fossil Island, Prifddinas.
  for (const [x, y] of [[2772, 2701], [2333, 3048], [3510, 3073], [3712, 3833], [3290, 6120]]) {
    assert.deepEqual(chop(playerAt(x, y)), [false, false], `${x},${y}`);
  }
});

test("karambwan, oomlie wrap and nature runes", () => {
  const player = playerAt(3000, 3000);

  emit("fishing:success", { player, itemId: core.ItemIdentifiers.RAW_KARAMBWAN });
  assert.ok(done(player).has("catch-a-karambwan"));

  emit("food:eaten", { player, itemId: core.ItemIdentifiers.COOKED_OOMLIE_WRAP });
  assert.ok(done(player).has("eat-an-oomlie-wrap"));

  emit("runecrafting:success", { player, source: "altar", runeId: core.ItemIdentifiers.NATURE_RUNE, rolls: 28, amountPerEssence: 2 });
  assert.ok(done(player).has("craft-some-nature-runes-from-essence"));
  assert.ok(done(player).has("craft-56-nature-runes-simultaneously-from-essenc"));

  const small = playerAt(3000, 3000);
  emit("runecrafting:success", { player: small, source: "altar", runeId: core.ItemIdentifiers.NATURE_RUNE, rolls: 27, amountPerEssence: 2 });
  assert.ok(done(small).has("craft-some-nature-runes-from-essence"));
  assert.equal(done(small).has("craft-56-nature-runes-simultaneously-from-essenc"), false);

  // The Raiments of the Eye's bonus runes count toward the total (Wiki: Raiments of the Eye).
  emit("runecrafting:success", { player: small, source: "altar", runeId: core.ItemIdentifiers.NATURE_RUNE, rolls: 27, amountPerEssence: 2, bonusRunes: 2 });
  assert.ok(done(small).has("craft-56-nature-runes-simultaneously-from-essenc"));
});

test("nature runes from Ourania or the Guardians of the Rift do not count", () => {
  // As Runecrafting.plugin.js (Ourania) and Altars.GuardiansOfTheRift.js report them: no source.
  const p = playerAt(2455, 3231);
  emit("runecrafting:success", { player: p, runeId: core.ItemIdentifiers.NATURE_RUNE, rolls: 60, amountPerEssence: 1 });
  emit("runecrafting:success", { player: p, runeId: core.ItemIdentifiers.NATURE_RUNE, rolls: 28, amountPerEssence: 2 });
  assert.equal(done(p).has("craft-some-nature-runes-from-essence"), false);
  assert.equal(done(p).has("craft-56-nature-runes-simultaneously-from-essenc"), false);
});

test("Horseshoe mine antivenom, Mor Ul Rek cape, graahk and Shilo Slayer master", () => {
  const [x, y] = at(T.NORTH_BRIMHAVEN_MINE);
  const inMine = playerAt(x, y);
  emit("herblore:made", { player: inMine, itemId: obj("antivenom4") });
  assert.ok(done(inMine).has("create-an-antivenom-potion-whilst-standing-in-th"));
  const elsewhere = playerAt(3200, 3200);
  emit("herblore:made", { player: elsewhere, itemId: obj("antivenom4") });
  assert.equal(done(elsewhere).has("create-an-antivenom-potion-whilst-standing-in-th"), false);

  const [tx, ty] = at(T.MOR_UL_REK);
  const capePlayer = playerAt(tx, ty, 0, { cape: core.ItemIdentifiers.FIRE_CAPE });
  emit("equipment:changed", { player: capePlayer });
  assert.ok(done(capePlayer).has("equip-a-fire-cape-or-infernal-cape-in-mor-ul-rek"));
  const outside = playerAt(3200, 3200, 0, { cape: core.ItemIdentifiers.FIRE_CAPE });
  emit("equipment:changed", { player: outside });
  assert.equal(done(outside).has("equip-a-fire-cape-or-infernal-cape-in-mor-ul-rek"), false);

  const hunter = playerAt(3000, 3000);
  emit("hunter:success", { player: hunter, npcId: core.NpcIdentifiers.HORNED_GRAAHK });
  assert.ok(done(hunter).has("trap-a-horned-graahk"));

  const slayer = playerAt(3000, 3000);
  emit("slayer:task-assigned", { player: slayer, master: 5 });
  assert.ok(done(slayer).has("be-assigned-a-slayer-task-by-the-slayer-master-i"));
  const wrong = playerAt(3000, 3000);
  emit("slayer:task-assigned", { player: wrong, master: 3 });
  assert.equal(done(wrong).has("be-assigned-a-slayer-task-by-the-slayer-master-i"), false);
});

test("area-scoped NPC kills, including the Fight Cave Ket-Zek", () => {
  const kill = (name, location) => {
    const player = playerAt(3000, 3000);
    KaramjaDiary._test.npcKilled({ killer: player, npc: { getDefinition: () => ({ getName: () => name }) }, location });
    return player;
  };
  const jogre = kill("Jogre", { x: 2830, y: 9510, z: 0 });
  assert.ok(done(jogre).has("kill-a-jogre-in-the-pothole-dungeon"));
  assert.equal(done(kill("Jogre", { x: 3000, y: 3000, z: 0 })).has("kill-a-jogre-in-the-pothole-dungeon"), false);

  assert.ok(done(kill("Death wing", { x: 2800, y: 9300, z: 0 })).has("kill-a-deathwing-in-the-dungeon-under-the-kharaz"));
  assert.ok(done(kill("Iron dragon", { x: 2650, y: 9440, z: 0 })).has("kill-a-metal-dragon-in-brimhaven-dungeon"));
  assert.equal(done(kill("Iron dragon", { x: 2150, y: 9290, z: 0 })).has("kill-a-metal-dragon-in-brimhaven-dungeon"), false);
  // Every metal dragon the server spawns in the dungeon, the eastern half included (rsprox 227/91: 2717,9466).
  const dragons = require("../data/definitions/npc-spawns.json").filter(({ name, x, y }) =>
    /^(Bronze|Iron|Steel) dragon$/.test(name ?? "") && x >= 2560 && x < 2816 && y >= 9344 && y < 9664);
  assert.ok(dragons.length > 20);
  for (const { name, x, y, level } of dragons) {
    assert.ok(done(kill(name, { x, y, z: level })).has("kill-a-metal-dragon-in-brimhaven-dungeon"), `${name} ${x},${y}`);
  }
  assert.ok(done(kill("Ket-Zek", { x: 2400, y: 5080, z: 0 })).has("successfully-kill-a-ket-zek-in-the-fight-caves"));
});

test("Cairn Isle counts past its bridge, not at the rock slide before it", () => {
  const TASK = "explore-cairn-island-to-the-west-of-karamja";
  const player = playerAt(2791, 2979);
  emit("agility:obstacle", { player, shortcut: "Rock slide (Cairn Isle, heading west)" });
  emit("agility:obstacle", { player, shortcut: "Rock slide (Cairn Isle, heading east)" });
  assert.equal(done(player).has(TASK), false);
  const isle = zones.find(({ zone }) => zone === T.CAIRN_ISLE);
  const inside = (x, y) => x >= isle.zone.minX && x <= isle.zone.maxX && y >= isle.zone.minY && y <= isle.zone.maxY;
  // rsprox 227/73, ticks 2841-2844: along the bridge, then onto the isle.
  assert.deepEqual([2779, 2777, 2775, 2773].map((x) => inside(x, 2979)), [false, false, false, true]);
  assert.equal(inside(2791, 2979), false, "the rock slide's landing");
  isle.handler({ player });
  assert.ok(done(player).has(TASK));
});

test("an easy, medium or hard Karamja tier finishes a tick after its last task: line, varbit and box together", () => {
  // rsprox 237/1102 ticks 16679-16680 and 227/73 ticks 2907-2908.
  const finish = (tier) => {
    const player = playerAt(2413, 5117);
    const log = [];
    const sender = { sendVarbit(id, value) { log.push(`varbit ${id}=${value}`); return sender; }, sendSoundEffect() { return sender; } };
    player.getPacketSender = () => sender;
    player.sendMessage = (text) => log.push(text);
    player.getDialogueManager = () => ({ isActive: () => false, startDialogues: () => log.push("box") });
    const { tasks, countVarbit, completeVarbit, completeValue = 1 } = diary.tiers[tier];
    for (const task of tasks.slice(0, -1)) Progress.completeTask(player, diary, task.key);
    log.length = 0;
    submitted.length = 0;
    Progress.completeTask(player, diary, tasks.at(-1).key);
    const onTheTask = log.splice(0);
    for (const task of submitted.splice(0)) task.execute();
    return { onTheTask, after: log, count: `varbit ${countVarbit}=${tasks.length}`, complete: `varbit ${completeVarbit}=${completeValue}` };
  };
  for (const tier of ["easy", "medium", "hard"]) {
    const { onTheTask, after, count, complete } = finish(tier);
    assert.deepEqual(onTheTask, [count], `${tier}: no chat line on the task's own tick`);
    assert.deepEqual(after, [`You have completed all of the ${tier} tasks in the Karamja area. Speak to Pirate Jackie the Fruit to claim your reward.`,
      complete, "box"]);
  }
  const elite = finish("elite");
  assert.match(elite.onTheTask[0], /Well done! You have completed an elite task/);
  assert.deepEqual(elite.after, [elite.complete, "box"]);
  assert.match(Progress.tierCompleteText(diary, "elite"), /Speak to Jackie the Fruit to claim your reward\.$/, "rsprox 227/910377");
});

test("shortcuts, ferries, glider, charter, Fight Pits and Tai Bwo Wannai favour", () => {
  const player = playerAt(3000, 3000);
  emit("agility:obstacle", { player, shortcut: "Ropeswing (Moss Giant Island, to the island)" });
  assert.ok(done(player).has("use-the-rope-swing-to-travel-to-the-small-island"));

  emit("ferries:departed", { player, route: "barnaby-ardougne", from: new core.Location(2773, 3229, 0) });
  assert.ok(done(player).has("travel-to-ardougne-via-the-port-near-brimhaven"));
  const other = playerAt(3000, 3000);
  emit("ferries:departed", { player: other, route: "barnaby-rimmington", from: new core.Location(2773, 3229, 0) });
  assert.equal(done(other).has("travel-to-ardougne-via-the-port-near-brimhaven"), false);

  emit("gnome-gliders:arrived", { player, destination: { index: 1, area: "Karamja" } });
  assert.ok(done(player).has("use-the-gnome-glider-to-travel-to-karamja"));

  emit("charter-ships:arrived", { player, from: { slug: "shipyard" }, to: { slug: "portsarim" } });
  assert.ok(done(player).has("charter-a-ship-from-the-shipyard-in-the-far-east"));

  emit("fight-pits:entered", { player });
  assert.ok(done(player).has("attempt-the-tzhaar-fight-pits-or-fight-cave"));
  const cave = playerAt(2412, 5117);
  emit("fight-caves:entered", { player: cave });
  assert.equal(done(cave).has("attempt-the-tzhaar-fight-pits-or-fight-cave"), false, "not on the way in");
  emit("fight-caves:wave-started", { player: cave, wave: 1 });
  assert.ok(done(cave).has("attempt-the-tzhaar-fight-pits-or-fight-cave"));
  emit("fight-pits:champion", { player });
  assert.ok(done(player).has("become-the-champion-of-the-fight-pits"));

  emit("tai-bwo-wannai-cleanup:favour-gained", { player, percentage: 100 });
  assert.ok(done(player).has("earn-100-favour-in-the-village-of-tai-bwo-wannai"));
  const less = playerAt(3000, 3000);
  emit("tai-bwo-wannai-cleanup:favour-gained", { player: less, percentage: 99 });
  assert.equal(done(less).has("earn-100-favour-in-the-village-of-tai-bwo-wannai"), false);
});

// Dialogue requests can be refused or report an existing task; only actual assignment counts.
test("Slayer assignment requests do not credit a refused or existing task", () => {
  const player = playerAt(2869, 2982);
  for (const master of ["Duradel", "Kuradal"]) {
    emit("slayer:assignment", { player, master, line: "You are not yet experienced enough." });
    assert.equal(done(player).has("be-assigned-a-slayer-task-by-the-slayer-master-i"), false);
  }
  emit("slayer:task-assigned", { player, master: 5 });
  assert.ok(done(player).has("be-assigned-a-slayer-task-by-the-slayer-master-i"));
});

test("only accepted Brimhaven departures count for the Ardougne ferry task", () => {
  const player = playerAt(2773, 3229);
  emit("ferries:travel", { player, route: "barnaby-ardougne", handled: false });
  assert.equal(done(player).has("travel-to-ardougne-via-the-port-near-brimhaven"), false);
  emit("ferries:departed", { player, route: "barnaby-ardougne", from: new core.Location(2916, 3225, 0) });
  assert.equal(done(player).has("travel-to-ardougne-via-the-port-near-brimhaven"), false);
  emit("ferries:departed", { player, route: "barnaby-ardougne", from: new core.Location(2773, 3229, 0) });
  assert.ok(done(player).has("travel-to-ardougne-via-the-port-near-brimhaven"));
});
