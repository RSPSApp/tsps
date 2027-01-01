// Run after `yarn build`: node --test tests/deadman-small-rules.test.cjs
// Small Deadman rules: looting bag, minigame teleports (DeadmanMode:enabled, a real Deadman character).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const NIMBLENESS = 30676;
const STOCKPILING = 30679;
const ACCUMULATION = 30682;
const realRandom = Math.random;
let core;
let next = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

/** A real character of `profile` with no PvP protection left, holding `charms`. */
function character(t, charms = [], profile = "deadman") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`charmsmall-${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3200, 0));
  player.setProfile(profile);
  player.setAttribute("deadman:protection-end-online", 0);
  for (const id of charms) player.getInventory().add(new core.Item(id), false);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

const ask = (name, request) => { PM.emitCustomEvent(name, request); return request; };
const where = (p, x, y) => p.setLocation(new core.Location(x, y, 0));

test("the permanent Deadman world announces itself as live's does (rsprox 241/911399)", () => {
  assert.deepEqual(core.GameConstants.WORLD_TYPE, { label: "DEADMAN PERMANENT", flags: 1 << 29, activity: "Deadman - Permanent" });
});

test("the client's cached world flags carry the Deadman bit, a main character's stay (rsprox 241/911399)", (t) => {
  assert.equal(ask("world:map-flags", { player: character(t), flags: 4 }).flags, 4 | (1 << 29));
  assert.equal(ask("world:map-flags", { player: character(t, [], "main"), flags: 4 }).flags, 4);
});

test("the PvP overlay is told the minutes of protection left and whether the player is in the Wilderness", (t) => {
  const id = (name) => core.CacheDefinitions.getVarbitId(name);
  const p = character(t);
  const shown = () => {
    core.AreaManager.process(p);
    PM.emitPlayerProcess({ player: p });
    return ["deadman_protection_left", "inside_wilderness", "deadman_inwilderness"].map((name) => p.getPacketSender().getVarbit(id(name)));
  };
  const online = ask("account:play-time", { player: p, milliseconds: null }).milliseconds;
  p.setAttribute("deadman:protection-end-online", online + 12 * 60 * 60 * 1000);
  assert.deepEqual(shown(), [720, 0, 0], "241/911399 tick 39");
  p.setAttribute("deadman:protection-end-online", online + (12 * 60 - 1) * 60 * 1000);
  assert.deepEqual(shown(), [719, 0, 0], "a minute later: tick 139");
  where(p, 3100, 3600);
  assert.deepEqual(shown(), [719, 1, 1], "both together: 241/911427");
  where(p, 3200, 3300);
  p.setAttribute("deadman:protection-end-online", 0);
  assert.deepEqual(shown(), [0, 0, 0]);
});

/** A character of `profile`, and `at(x, y)`: what of the PvP overlay they see on that tile, then the grounds script 1137 was sent. */
function overlaySeen(t, profile) {
  const p = character(t, [], profile), shown = {}, grounds = [];
  const sender = p.getPacketSender(), hide = sender.sendInterfaceDisplayState, script = sender.sendClientScript;
  const names = { 43: "overlay", 47: "crossed", 50: "level row" };
  sender.sendInterfaceDisplayState = function (uid, hidden) {
    if (uid >> 16 === 90 && names[uid & 0xffff]) shown[names[uid & 0xffff]] = !hidden;
    return hide.call(this, uid, hidden);
  };
  sender.sendClientScript = function (id, ...args) {
    if (id === 1137) grounds.push(...args);
    return script.call(this, id, ...args);
  };
  const at = (x, y, z = 0) => {
    p.setLocation(new core.Location(x, y, z));
    grounds.length = 0;
    core.AreaManager.process(p);
    PM.emitPlayerProcess({ player: p });
    return [["overlay", "crossed", "level row"].filter((name) => shown[name]).join(", "), ...grounds];
  };
  return { p, at };
}

test("the PvP overlay comes back after the Clan Wars free-for-all arena, for a Deadman and a main character", (t) => {
  for (const [profile, field] of [["deadman", "overlay, level row"], ["main", ""]]) {
    const { at } = overlaySeen(t, profile);
    assert.equal(at(3200, 3300)[0], field, profile);
    const ferox = at(3128, 3629)[0];
    assert.match(ferox, /^overlay, crossed/, profile);
    assert.match(at(3327, 4751)[0], /^overlay/, `${profile}: the arena`);
    assert.equal(at(3128, 3629)[0], ferox, `${profile}: out by the portal`);
    assert.equal(at(3200, 3300)[0], field, profile);
    at(3327, 4751);
    assert.equal(at(3200, 3300)[0], field, `${profile}: out by a teleport`);
  }
});

test("the PvP overlay is up everywhere, says what ground it is and how long a skull lasts (rsprox 241/911399, 911426)", (t) => {
  const { p, at } = overlaySeen(t, "deadman");
  assert.deepEqual(at(3094, 3107), ["overlay, crossed, level row", 2], "Tutorial Island: No PvP");
  assert.deepEqual(at(3238, 3194), ["overlay, crossed, level row", 1], "Lumbridge: Guarded");
  assert.deepEqual(at(3058, 9776), ["overlay, level row", 0], "the Dwarven Mine: Deadman");
  assert.deepEqual(at(3061, 3376), ["overlay, crossed, level row", 1], "Falador again");
  assert.deepEqual(at(3061, 3376), ["overlay, crossed, level row"], "nothing sent while it stays the same");
  assert.deepEqual(at(3100, 3600), ["overlay, level row", 0], "into the Wilderness");
  assert.deepEqual(at(3200, 3300), ["overlay, level row"], "and out of it: the overlay stays");
  assert.deepEqual(overlaySeen(t, "main").at(3238, 3194), [""], "nothing for a main character");

  const skull = () => { at(3200, 3300); return p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId("deadman_skullduration")); };
  for (const [ticks, half] of [[1000, 20], [951, 20], [950, 19], [1, 1], [0, 0], [1e6, 255]]) {
    p.setSkullTimer(ticks);
    assert.equal(skull(), half, `${ticks} ticks`);
  }
});

test("PK Skull Prevention is locked and off, as the client has it on a Deadman world (script 2520)", (t) => {
  const LOCKED = "This setting cannot be enabled on Deadman worlds.";
  const clicks = {
    "All Settings row": (player) => {
      player.setAttribute("settings-view", 3);
      PM.emitInterfaceActionClick({ player, buttonId: (134 << 16) | 20, action: 1, slot: 5, option: "Toggle", handled: false });
    },
    "side panel button": (player) => PM.emitInterfaceActionClick({ player, buttonId: (116 << 16) | 5, action: 1, slot: -1, option: "Toggle", handled: false }),
  };
  for (const [profile, on, text] of [["deadman", 0, [LOCKED]], ["main", 1, []]]) {
    for (const [name, click] of Object.entries(clicks)) {
      const p = character(t, [], profile), said = [];
      p.sendMessage = (line) => said.push(line);
      click(p);
      assert.equal(p.getPacketSender().getVarbit(13131), on, `${profile}: ${name}`);
      assert.deepEqual(said, text, `${profile}: ${name}`);
    }
    // Kept on from before the lock: it refuses nothing on Deadman.
    const attacker = character(t, [], profile), target = character(t, [], profile);
    for (const p of [attacker, target]) where(p, 3100, 3600);
    attacker.getPacketSender().sendVarbit(13131, 1);
    assert.equal(core.CombatFactory.wouldSkull(attacker, target), true);
    const attack = { attacker, target, allow: true };
    require("../plugins/combat/SkullPrevention.plugin")._test.blockSkullAttack(attack);
    assert.equal(attack.allow, profile === "deadman", profile);
  }
});

const questOf = (key) => require("../plugins/quests/QuestRuntime").getRegisteredQuests().findLast((quest) => quest.key === key);

test("quests start without their Defence level, and only that one, as the client's quest list has it (scripts 417, 5992)", (t) => {
  const { NpcIdentifiers: N, Skill } = core;
  const done = ["Holy Grail", "One Small Favour", "Murder Mystery", "Black Knights' Fortress", "Dwarf Cannon", "Fishing Contest",
    "The Fremennik Trials", "Lost City", "Rune Mysteries", "Shilo Village"];
  const starts = [
    ["kings_ransom", "quest:king-s-ransom:start", N.GOSSIP, { MAGIC: 45 }],
    ["between_a_rock", "quest:between-a-rock:start", N.DONDAKAN_THE_DWARF, { SMITHING: 50, MINING: 40 }],
    ["lunar_diplomacy", "quest:lunar-diplomacy:start", N.LOKAR_SEARUNNER, { HERBLORE: 5, CRAFTING: 61, FIREMAKING: 49, MAGIC: 65, MINING: 60, WOODCUTTING: 55 }],
  ];
  for (const [key, hook, npcId, levels] of starts) {
    const [[lowered]] = Object.entries(levels);
    for (const [profile, short, started] of [["deadman", false, true], ["deadman", true, false], ["main", false, false]]) {
      const player = character(t, [], profile);
      ask("league:complete-quests", { player, quests: done, items: false, announce: false });
      for (const [skill, level] of Object.entries(levels)) player.getSkillManager().setMaxLevel(Skill[skill], level - (short && skill === lowered ? 1 : 0));
      assert.equal(player.getSkillManager().getMaxLevel(Skill.DEFENCE), 1);
      const offer = ask("npc-dialogue:hook", { player, npcId, hook });
      if (key === "between_a_rock" && !offer.end) {
        assert.equal(questOf(key).getStage(player), 0);
        const text = "Sure, sounds interesting!";
        ask("npc-dialogue:line", { player, npcId, text, step: { player: text } }).after();
      }
      // Between a Rock's Defence (like its Mining and Smithing) is not required to start,
      // so its offer opens in every profile; the other quests still gate on Defence alone.
      assert.equal(questOf(key).getStage(player) > 0, key === "between_a_rock" ? true : started, `${key}, ${profile}${short ? `, ${lowered} too low` : ""}`);
    }
  }
});

test("Lunar Diplomacy's journal leaves the Defence level out, and Rag and Bone Man II's warning ignores it", (t) => {
  const { PAGE } = require("../plugins/quests/ragandboneman/Hold.RagAndBoneMan");
  for (const [profile, asked] of [["deadman", false], ["main", true]]) {
    const player = character(t, [], profile);
    const quest = questOf("lunar_diplomacy");
    assert.equal(quest.buildJournal(player, quest).join(" ").includes("40 Defence"), asked, profile);
    const warned = () => ask("npc-dialogue:menu", { player, npcId: 16895, playing: { page: PAGE }, prompt: "Start the Rag and Bone Man II quest?", options: [] }).warning !== undefined;
    player.getSkillManager().setMaxLevel(core.Skill.SLAYER, 40);
    assert.equal(warned(), asked, profile);
    player.getSkillManager().setMaxLevel(core.Skill.SLAYER, 39);
    assert.equal(warned(), true, `${profile}, Slayer too low`);
  }
});

test("the Quest Helper and the Activity Adviser leave the same Defence levels out, and no other level", (t) => {
  const { Skill } = core;
  const runtime = require("../plugins/quests/QuestHelper.plugin").getRuntime();
  const { classify } = require("../plugins/interface/ActivityAdviser.plugin")._test;
  const quests = [["between_a_rock", "Defence 30"], ["kings_ransom", "Defence 65"], ["lunar_diplomacy", "Defence 40"], ["rag_and_bone_man_ii", "Defence 20"]];
  const four = new Set(quests.map(([key]) => key));
  const others = require("../plugins/quests/QuestRuntime").getRegisteredQuests().filter((quest) => !four.has(quest.key)).map((quest) => quest.name);
  for (const [profile, magic, waived] of [["deadman", 65, true], ["deadman", 1, true], ["main", 65, false]]) {
    const player = character(t, [], profile);
    ask("league:complete-quests", { player, quests: others, items: false, announce: false });
    for (const skill of Skill.values()) if (skill !== Skill.DEFENCE) player.getSkillManager().setMaxLevel(skill, skill === Skill.MAGIC ? magic : 70);
    const progress = new Map(runtime.progress(player).map((entry) => [entry.questKey, entry.eligibility]));
    const adviser = new Set(classify(player).available.map(({ quest }) => quest.key));
    for (const [key, defence] of quests) {
      const wantsMagic = magic === 1 && ["kings_ransom", "lunar_diplomacy"].includes(key);
      const { missing, eligible } = progress.get(key);
      const name = `${key}, ${profile}, ${magic} Magic: ${missing.join("; ")}`;
      assert.equal(missing.includes(`${defence} (you: 1)`), !waived, name);
      assert.equal(missing.some((line) => line.startsWith("Magic ")), wantsMagic, name);
      assert.equal(eligible, waived && !wantsMagic, name);
      assert.equal(adviser.has(key), waived && !wantsMagic, `Adviser: ${name}`);
    }
  }
});

test("the bot SDK's quest list leaves the Defence levels out too, by the world flags the login sent", (t) => {
  const { track } = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk");
  const { questStates } = require("../plugins/player-sdk/client/mirror/ClientQuests.PlayerSdk");
  for (const [profile, skills] of [["deadman", { magic: 45 }], ["main", { defence: 65, magic: 45 }]]) {
    const player = character(t, [], profile);
    PM.emitPlayerLogin({ player, username: player.getUsername() });
    const [quest] = questStates(core, track(player, core.World).widgets.vars, { name: "King's Ransom" });
    assert.deepEqual(quest.requirements.skills, skills, profile);
  }
});

test("a black wizard hat and priest gown pass King's Ransom's fortress wall (Wiki, Deadman Mode, 27 August 2025)", (t) => {
  const { Equipment, Item } = core;
  for (const [profile, legs, passes] of [["deadman", 428, true], ["deadman", 1077, false], ["main", 428, false]]) {
    const player = character(t, [], profile);
    where(player, 3016, 3516);
    questOf("kings_ransom").setStage(player, 75);
    for (const [slot, id] of [[Equipment.HEAD_SLOT, 1017], [Equipment.BODY_SLOT, 426], [Equipment.LEG_SLOT, legs]]) player.getEquipment().setItem(slot, new Item(id));
    assert.equal(ask("black-knights-fortress:push-wall", { player, handled: false }).handled, !passes, `${profile}, legs ${legs}`);
  }
});

test("the looting bag takes items anywhere outside the guarded zones and nowhere inside them", (t) => {
  const p = character(t);
  where(p, 3200, 3300); // Lumbridge Swamp, no Wilderness
  assert.equal(ask("looting-bag:usable", { player: p, usable: false, message: "x" }).usable, true);
  where(p, 3213, 3428); // Varrock
  const inside = ask("looting-bag:usable", { player: p, usable: true, message: "x" });
  assert.equal(inside.usable, false);
  assert.equal(inside.message, "You can't put items in the looting bag in a guarded area.");
  p.setLocation(new core.Location(3213, 3428, 1)); // upstairs is inside too
  assert.equal(ask("looting-bag:usable", { player: p, usable: true, message: "x" }).usable, false);
  const main = character(t, [], "main");
  where(main, 3213, 3428);
  assert.deepEqual(ask("looting-bag:usable", { player: main, usable: true, message: "x" }), { player: main, usable: true, message: "x" });
});

test("the minigame teleports are closed to Deadman characters", (t) => {
  assert.equal(ask("minigame-teleport:allowed", { player: character(t), allowed: true }).allowed, false);
  assert.equal(ask("minigame-teleport:allowed", { player: character(t, [], "main"), allowed: true }).allowed, true);
});

test("no food off the floor within 15 ticks of being hit, and no wild yews, magics or flax in guarded zones", (t) => {
  const p = character(t);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  const pick = (ticks, groundItemId) => {
    p.getCombat().ticksSinceAttackedByPlayer = () => ticks;
    const event = { player: p, groundItem: { getItem: () => ({ getId: () => 0 }) }, groundItemId, clickType: 3, location: { x: 3200, y: 3200, z: 0 }, handled: false };
    PM.emitGroundItemPickup(event);
    return sent.splice(0).includes("You can't pick that up so soon after combat.");
  };
  assert.equal(pick(14, core.ItemIds.SHARK), true);
  assert.equal(pick(15, core.ItemIds.SHARK), false);
  assert.equal(pick(1, core.ItemIds.COINS), false);
  const id = (name) => { for (let i = 1000; i < 20000; i++) if (core.ObjectDefinition.forId(i)?.getName?.() === name) return i; };
  const click = (objectId) => {
    const event = { player: p, objectId, clickType: 1, handled: false, location: { x: 3200, y: 3200, z: 0 }, definition: core.ObjectDefinition.forId(objectId), object: { getId: () => objectId, getLocation: () => ({ x: 3200, y: 3200, z: 0 }) } };
    PM.emitObjectInteraction(event);
    return sent.splice(0).includes("That isn't available on this world.");
  };
  p.setLocation(new core.Location(3220, 3220, 0));
  for (const name of ["Yew tree", "Magic tree", "Flax"]) assert.equal(click(id(name)), true, name);
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const patch = require("../plugins/skills/farming/Data.Farming").CACHE.patches.find((entry) => entry.id === 8390);
  p.setLocation(new core.Location(patch.x, patch.y, patch.z));
  assert.ok(Patches.findPatch(8390, patch));
  const grown = { player: p, objectId: 8390, clickType: 1, handled: false, location: { x: patch.x, y: patch.y, z: patch.z }, definition: { getName: () => "Yew tree", getInteractions: () => ["Chop down"] }, object: { getId: () => 8390, getLocation: () => new core.Location(patch.x, patch.y, patch.z) } };
  PM.emitObjectInteraction(grown);
  assert.ok(!sent.splice(0).includes("That isn't available on this world."), "grown yew");
  p.setLocation(new core.Location(3100, 3500, 0));
  assert.equal(click(id("Yew tree")), false);
});

test("monks and nurses don't heal a Deadman character, and nobody trades within 20 ticks of being hit", (t) => {
  const p = character(t);
  const other = character(t);
  const main = character(t, [], "main");
  assert.equal(ask("npc-healing:allowed", { player: p, allowed: true }).allowed, false);
  assert.equal(ask("npc-healing:allowed", { player: main, allowed: true }).allowed, true);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  p.setHitpoints(1);
  require("../plugins/minigames/duelarena/Hospital.DuelArena").healOption({ player: p, definition: { getName: () => "Jaraah" } });
  assert.deepEqual([p.getHitpoints(), sent], [1, ["That isn't available on this world."]]);
  assert.notEqual(PM.emitCanTrade(p, other), false);
  other.getCombat().ticksSinceAttacked = () => 19;
  assert.equal(PM.emitCanTrade(p, other), false);
  other.getCombat().ticksSinceAttacked = () => 20;
  assert.notEqual(PM.emitCanTrade(p, other), false);
});

test("the healers take their transcripts' Deadman branches, and attacking or multi-combat decides the trade", (t) => {
  const p = character(t);
  const Hospital = require("../plugins/minigames/duelarena/Hospital.DuelArena");
  const nurse = (player) => Hospital.answerCondition({ player, definition: { getName: () => "Jaraah" }, text: "If the player is on a Deadman world:" });
  assert.equal(nurse(p), true);
  assert.equal(nurse(character(t, [], "main")), false);
  const other = character(t);
  p.getCombat().ticksSinceSwing = () => 1;
  assert.equal(PM.emitCanTrade(p, other), false);
  t.mock.method(core.AreaManager, "inMulti", () => true);
  assert.notEqual(PM.emitCanTrade(p, other), false);
});

test("Tafani takes her Deadman branch with the skill cape sellers loaded too", (t) => {
  const ask = (player) => PM.emitNpcDialogueCondition({ player, definition: { getName: () => "Surgeon General Tafani", getId: () => 3344 },
    npc: null, text: "If the player is on a Deadman world:" });
  assert.equal(ask(character(t)), true);
  assert.equal(ask(character(t, [], "main")), false);
});
