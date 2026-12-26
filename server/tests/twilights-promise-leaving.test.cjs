// Run after `yarn build`: node --test tests/twilights-promise-leaving.test.cjs
//
// Every scene and timed errand of Twilight's Promise, on every tick of it, by every way out and every click: a player who
// dies, teleports, logs out or is moved stays where that takes them, free, with the screen back and no box left up, and
// nothing of the scene follows them there; a click (Escape, the run orb, an emote, a side tab, a spell, a tablet, a walk)
// neither drops a scene's box nor strands them in it. No public recording shows any of it; this is ours. Real packets and
// deaths, every plugin, the real transcripts, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const LETTER = 28974, FEED = 28975, AMULET = 28976, VARROCK_TABLET = 8007, PAPYRUS = 970;
const LAW = 563, FIRE = 554, AIR = 556;
const AZALI_FOLLOWER = 13393, MEZAN_FIGHTER = 12916, CULTISTS = [12918, 12919, 12920, 12921, 12922, 12923];
/** Death has explained himself already, so a respawn is at Lumbridge. */
const MET_DEATH = "account:onboarded";
const PUB = 4, COLOSSEUM = 6, MINIMAP = 6719, CUTSCENE = 542, ITZLA_VIS = 11123, FADE = 174, RUN_VARP = 173;
const ELSEWHERE = [3222, 3218, 0], FOUNTAIN = [1756, 3070, 0], PALACE = [1684, 3157, 0], TEOMAT = [1453, 3173, 0], LOBBY = [1803, 9521, 0], CRYPT = [1684, 9515, 0], TEMPLE = [1698, 3087, 0];
const RECRUITS = "quest.twilights_promise.recruits";
/** Longer than any of it: a death, its respawn and whatever a scene still had planned. */
const AFTER_TICKS = 16;
let core;

before(async () => {
  h.key = "twilights_promise";
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // a star lands during a run this long
  await h.setup([[1721, 3074], FOUNTAIN, PALACE, TEOMAT, LOBBY, CRYPT, TEMPLE, [1824, 3102], [1648, 3143], [1682, 3104], [1696, 3141], ELSEWHERE, [3213, 3424]],
    { definitions: true });
  core = h.core;
  // The world tick's part the harness leaves out: the plugins' own work on each player.
  const tick = h.tick;
  h.tick = (f) => {
    tick(f);
    if (f.player.isRegistered()) h.PM.emitPlayerProcess({ player: f.player });
  };
});
after(() => h.teardown());

const send = (f, packet) => f.connection.dispatch([packet]);
const widget = (group, child, extra = {}) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: 0, ...extra });
const spell = () => {
  const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
  return widget(widgetId >>> 16, widgetId & 0xffff, { slot: -1 });
};
const tablet = (f) => ({ type: "inventory_action", widgetId: 149 << 16, itemId: VARROCK_TABLET, option: "Break", optionIndex: 1,
  slot: f.player.getInventory().getSlotForItemId(VARROCK_TABLET) });
const step = (f) => f.player.getLocation().getX() > 1690 ? -1 : 1;
const walk = (f, tiles) => ({ type: "move", worldX: f.player.getLocation().getX() + tiles * step(f), worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false });
const move = (f) => f.player.moveTo(new core.Location(...ELSEWHERE));
const stale = async (f) => {
  for (const group of [193, 217, 229, 231]) await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 2), childIndex: -1 });
};

/** Out of a scene, whatever holds the player in it. */
const LEAVES = {
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...ELSEWHERE), core.TeleportType.NORMAL, false),
  "a move": move,
  "a move and its old line continued": async (f) => { move(f); await stale(f); },
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    core.World.getPlayers().remove(f.player);
  },
};
/** What a player can click in a scene. */
const CLICKS = {
  Escape: () => ({ type: "interface_close" }),
  "the run orb": (f) => ({ type: "varp_transmit", varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": () => ({ type: "emote", index: 0, loop: false }),
  "an emote's button": () => widget(216, 2),
  "a prayer": () => widget(541, 9),
  "an item": tablet,
  "a teleport spell": spell,
  "a step": (f) => walk(f, 1),
  "a walk": (f) => walk(f, 3),
};

let previous = null;
/** One player at a time: the harness keeps every actor and NPC of a file until its end, and the world has room for only so many. */
function clear() {
  if (!previous) return;
  const { player, npcs } = previous;
  previous = null;
  for (const npc of npcs) core.World.getNpcs().remove(npc);
  h.PM.emitPlayerLogout({ player, username: player.getUsername() });
  core.World.getPlayers().remove(player);
  for (const list of [core.World.getNpcs(), core.World.getPlayers()]) list.releaseHeldSlots(); // as the end of a world cycle does
}

function actor(t, options) {
  clear();
  const f = previous = h.actor(t, { done: ["children_of_the_sun"], ...options });
  if (options.newcomer !== true) f.player.setAttribute(MET_DEATH, true);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  for (const [id, amount] of [[VARROCK_TABLET, 1], [LAW, 5], [FIRE, 5], [AIR, 15]]) f.player.getInventory().adds(id, amount);
  for (const skill of [core.Skill.MAGIC, core.Skill.HITPOINTS]) {
    f.player.getSkillManager().setMaxLevels(skill, 99, false);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  h.ticks(f, 3);
  return f;
}
const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
const dark = (f) => f.player.getPacketSender().subInterfaceTargets.has(FADE);
const last = (f, varbit) => f.calls.findLast(({ name, args }) => name === "sendVarbit" && args[0] === varbit)?.args[1] ?? 0;
const blocked = (f) => f.player.getMovementQueue().isMovementBlocked();
const box = (f) => f.player.getPacketSender().getChatboxGroupId();
const recruited = (f, group) => (f.player.getAttribute(RECRUITS) >> group) & 3;
const thieving = (f) => f.player.getSkillManager().getExperience(core.Skill.THIEVING);
const progress = (f) => [h.stage(f), f.player.getAttribute(RECRUITS), thieving(f), ...[LETTER, FEED, AMULET].map((id) => f.player.getInventory().getAmount(id))];
const onward = (f) => h.shown(f)?.text ? h.continueLine(f) : h.tick(f);
const actors = (f) => [...core.World.getNpcs(), ...core.World.getAddNPCQueue()].filter((npc) => npc?.__questSceneOwner === f.player);

function assertFree(f, when) {
  assert.equal(blocked(f), false, `${when}: may walk`);
  assert.equal(f.player.isUntargetable(), false, `${when}: may be attacked`);
  assert.deepEqual([last(f, MINIMAP), last(f, CUTSCENE)], [0, 0], `${when}: has the minimap and the menus`);
  assert.equal(dark(f), false, `${when}: sees`);
}

async function talkTo(f, id, tile, beside) {
  f.player.moveTo(new core.Location(...beside));
  h.tick(f);
  await h.talk(f, h.spawn(f, id, tile));
}

/**
 * Each scene: `begin` brings the player to the tick the screen goes dark (from where they stand, or back from elsewhere),
 * `go` plays a tick or a line of it, `resume` takes up what is left once its progress is made, `done` tells the quest has
 * gone on.
 */
const SCENES = {
  "the fountain": {
    actor: { stage: 14, items: [28973], at: [1721, 3074, 0], attributes: { [RECRUITS]: 1 << PUB } },
    async begin(f) {
      const find = () => [...core.World.getNpcs(), ...core.World.getAddNPCQueue()].find((npc) => npc?.getId() === AZALI_FOLLOWER && npc.getOwner() === f.player);
      if (!find()) await talkTo(f, 13392, [1721, 3075, 0], [1721, 3074, 0]);
      for (let i = 0; i < 20 && !find(); i++) await onward(f);
      for (let i = 0; i < 20 && h.shown(f); i++) await onward(f);
      const azali = find(), queue = core.World.getAddNPCQueue();
      if (queue.includes(azali)) { queue.splice(queue.indexOf(azali), 1); core.World.getNpcs().add(azali); }
      f.npcs.push(azali);
      f.player.moveTo(new core.Location(...FOUNTAIN));
      azali.moveTo(new core.Location(1756, 3069, 0));
      h.PM.emitPlayerProcess({ player: f.player });
    },
    given: (f) => recruited(f, PUB) >= 2,
    resume: (f) => talkTo(f, 13394, [1756, 3069, 0], FOUNTAIN),
    done: (f) => recruited(f, PUB) === 3,
  },
  "Mezan's match, going in": {
    actor: { stage: 20, at: LOBBY, attributes: { [RECRUITS]: 1 << COLOSSEUM } },
    async begin(f) {
      await talkTo(f, 13396, [1804, 9521, 0], LOBBY);
      for (let i = 0; i < 10 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
      await h.choose(f, "I'm ready. Let's do this.");
      for (let i = 0; i < 6 && !blocked(f); i++) await h.continueLine(f);
    },
    ends: (f) => f.player.getPrivateArea() !== null && !blocked(f) && !dark(f),
    given: () => false,
    async done(f) {
      actors(f).find((npc) => npc.getId() === MEZAN_FIGHTER)?.setHitpoints(0);
      return recruited(f, COLOSSEUM) >= 2;
    },
  },
  "Mezan's match, beaten": {
    actor: { stage: 20, at: LOBBY, attributes: { [RECRUITS]: 1 << COLOSSEUM } },
    async begin(f) {
      await SCENES["Mezan's match, going in"].begin(f);
      h.ticks(f, 8);
      actors(f).find((npc) => npc.getId() === MEZAN_FIGHTER).setHitpoints(0);
    },
    lit: true,
    ends: (f) => !f.player.getPrivateArea() && !!h.shown(f)?.text && !blocked(f),
    given: (f) => recruited(f, COLOSSEUM) >= 2,
    resume: (f) => talkTo(f, 13396, [1804, 9521, 0], LOBBY),
    done: (f) => recruited(f, COLOSSEUM) === 3,
  },
  "the judgement": {
    actor: { stage: 28, items: [LETTER], at: PALACE },
    async begin(f) {
      await talkTo(f, 13375, [1684, 3156, 0], PALACE);
      for (let i = 0; i < 30 && !blocked(f); i++) await onward(f);
    },
    given: (f) => h.stage(f) >= 32,
    resume: (f) => talkTo(f, 13375, [1684, 3156, 0], PALACE),
    done: (f) => h.stage(f) === 34,
  },
  "the attack, going in": {
    actor: { stage: 44, at: TEOMAT },
    async begin(f) {
      f.player.moveTo(new core.Location(...TEOMAT));
      h.tick(f);
      await send(f, { type: "npc_option", index: h.spawn(f, 13379, [1454, 3173, 0]).getIndex(), clickType: 1 });
      for (let i = 0; i < 10 && !blocked(f); i++) h.tick(f);
    },
    ends: (f) => f.player.getPrivateArea() !== null && !blocked(f) && !dark(f),
    given: () => false,
    async done(f) {
      for (const npc of actors(f)) if (CULTISTS.includes(npc.getId()) && npc.getHitpoints() > 0) npc.setHitpoints(0);
      return h.stage(f) === 46;
    },
  },
  "the attack beaten, and the aftermath": {
    actor: { stage: 44, at: TEOMAT },
    async begin(f) {
      if (h.stage(f) > 44) return SCENES["the aftermath"].begin(f);
      await SCENES["the attack, going in"].begin(f);
      h.ticks(f, 8);
      for (const npc of actors(f)) if (CULTISTS.includes(npc.getId())) npc.setHitpoints(0);
    },
    lit: true,
    given: (f) => h.stage(f) >= 48,
    resume: (f) => talkTo(f, 13379, [1454, 3173, 0], TEOMAT),
    done: (f) => h.stage(f) === 50 && thieving(f) === 3000,
  },
  "the aftermath": {
    actor: { stage: 46, at: TEOMAT },
    async begin(f) {
      f.player.moveTo(new core.Location(...TEOMAT));
      h.tick(f);
      await send(f, { type: "npc_option", index: h.spawn(f, 13379, [1454, 3173, 0]).getIndex(), clickType: 1 });
      for (let i = 0; i < 10 && !blocked(f); i++) h.tick(f);
    },
    given: (f) => h.stage(f) >= 48,
    resume: (f) => talkTo(f, 13379, [1454, 3173, 0], TEOMAT),
    done: (f) => h.stage(f) === 50 && thieving(f) === 3000,
  },
};
/** A scene is over with its player let go on the real map. */
const landed = (f) => !f.player.getPrivateArea() && !blocked(f);

async function start(t, scene, options = {}) {
  const f = actor(t, { ...scene.actor, ...options });
  await scene.begin(f);
  assert.ok(scene.lit || (blocked(f) && dark(f)), "the screen goes dark");
  return f;
}
async function finish(f, scene, when) {
  for (let i = 0; i < 120 && !(await scene.done(f)); i++) await onward(f);
  assert.ok(await scene.done(f), `${when}: the quest goes on (${JSON.stringify([progress(f), h.shown(f)])})`);
}

for (const [name, scene] of Object.entries(SCENES)) {
  const over = scene.ends ?? landed;

  for (const [how, leave] of Object.entries(LEAVES)) test(`${name}: ${how} on any tick lets the player go, and they can go on`, async (t) => {
    let beats = 0, inside = 0;
    for (; ; beats++) {
      assert.ok(beats < 120, "the scene ends");
      const f = await start(t, scene);
      for (let i = 0; i < beats; i++) await onward(f);
      if (beats > 2 && over(f)) break;
      const when = `${how} after ${beats}`;
      const held = progress(f), said = f.said.length, area = f.player.getPrivateArea();
      if (area) inside++;
      await leave(f);
      if (how.startsWith("a move")) assert.equal(box(f), -1, `${when}: its box closes at once`);
      for (let i = 0; i < AFTER_TICKS; i++) {
        h.tick(f);
        if (how.endsWith("continued")) await stale(f);
        assert.ok([null, area].includes(f.player.getPrivateArea()), `${when}: not taken into the scene`);
      }
      assert.deepEqual(progress(f), held, `${when}: nothing given, nothing taken back`);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text), [], `${when}: nobody speaks to them there`);
      assert.equal(actors(f).length, 0, `${when}: the actors go`);
      assert.ok(f.player.getPrivateArea() === null, `${when}: out of the copy`);
      if (how === "a logout") {
        assert.ok(at(f)[0] < 6400 && at(f)[0] !== ELSEWHERE[0], `${when}: saved on the real map (${at(f)})`);
        continue;
      }
      assert.deepEqual(at(f), ELSEWHERE, when);
      assertFree(f, when);
      assert.equal(box(f), -1, `${when}: no box left up`);
      assert.equal(f.player.getDialogueManager().isActive(), false, when);
      if (h.stage(f) >= 46) assert.equal(last(f, ITZLA_VIS), 1, `${when}: the Prince is at the Teomat`);
      await (scene.given(f) ? scene.resume(f) : scene.begin(f));
      await finish(f, scene, when);
    }
    assert.ok(inside > 1, `${name} was left on every tick (${beats}, ${inside} of them inside)`);
  });

  /** What the client shows, where the player stands and what the quest has come to, tick by tick, until the player is let go. */
  const played = async (t, click = null, beats = Infinity) => {
    const f = await start(t, scene), trace = [];
    for (let i = 0; i < Math.min(beats, 120) && !(i > 2 && over(f)); i++) {
      if (click && blocked(f)) await send(f, click(f));
      await onward(f);
      const area = f.player.getPrivateArea(), tile = area ? area.toSource(f.player.getLocation()) : f.player.getLocation();
      trace.push(JSON.stringify([box(f), h.shown(f)?.text, tile.getX(), tile.getY(), progress(f), blocked(f)]));
    }
    return { f, trace };
  };
  for (const [what, click] of Object.entries(CLICKS)) test(`${name}: ${what} on every tick changes nothing of it`, async (t) => {
    const { trace } = await played(t);
    // A click on the very tick the player is let go is theirs: it may close the talk that opens, or take them off.
    const held = trace.findLastIndex((entry) => JSON.parse(entry)[5]) + 1;
    assert.ok(held > 2);
    const { f, trace: clicked } = await played(t, click, held);
    assert.deepEqual(clicked, trace.slice(0, held));
    for (let i = 0; i < 6 && !over(f); i++) await onward(f);
    assert.ok(over(f), "it plays to its end");
    if (landed(f)) assertFree(f, "after it");
    await finish(f, scene, what);
  });

  if (scene.resume) test(`${name}: the talk after it, continued from elsewhere, gives nothing; closed, it can be had again`, async (t) => {
    for (const [how, leave] of [["a move", move], ["Escape", (f) => send(f, CLICKS.Escape())], ["a step", (f) => send(f, walk(f, 1))]]) for (let line = 0; ; line++) {
      const f = await start(t, scene);
      for (let i = 0; i < 120 && !(i > 2 && landed(f) && h.shown(f)?.text); i++) await onward(f);
      for (let i = 0; i < line; i++) await onward(f);
      if (await scene.done(f)) { assert.ok(line > 0); break; }
      const held = progress(f);
      await leave(f);
      for (let i = 0; i < AFTER_TICKS; i++) {
        await stale(f);
        h.tick(f);
      }
      assert.deepEqual(progress(f), held, `${how} at line ${line}`);
      assert.equal(box(f), -1, `${how} at line ${line}: no line left up`);
      await scene.resume(f);
      await finish(f, scene, `${how} at line ${line}`);
    }
  });
}

/**
 * Another feature's chat, opened straight over whatever is up: a dialogue, a message box or an item box sent on its own, and
 * a menu. `group` is the box, `closes` the client's packet that closes it.
 */
const OTHER_LINE = "Something else entirely.", STATEMENT = 229, ITEM_BOX = 193, MENU = 219, LOGS = 1511;
const resume = (widgetId, childIndex = -1) => ({ type: "dialogue_continue", widgetId, childIndex });
const OTHERS = {
  "another dialogue": { group: STATEMENT, chain: true, closes: () => resume((STATEMENT << 16) | 4),
    open: (f) => f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, OTHER_LINE))) },
  "a lone box": { group: STATEMENT, closes: () => resume((STATEMENT << 16) | 4), open: (f) => core.StatementDialogue.send(f.player, OTHER_LINE) },
  "a lone item box": { group: ITEM_BOX, closes: () => resume(ITEM_BOX << 16, 0), open: (f) => core.ItemStatementDialogue.send(f.player, LOGS, OTHER_LINE) },
  "a menu": { group: MENU, closes: () => resume(h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, 1),
    open: (f) => h.MultiChatboxPrompt.showPrompt("TwilightsPromiseLeavingTest", f.player, OTHER_LINE, [OTHER_LINE, () => { f.answered = true; }, "No.", () => {}]) },
};
const OTHER_TICKS = 25;
/** Opens it, over what is up or once that is closed, and returns every chatbox opened after it. */
function takeChat(f, how, closed = false) {
  if (closed) f.player.getPacketSender().sendInterfaceRemoval();
  f.answered = false;
  OTHERS[how].open(f);
  assert.equal(box(f), OTHERS[how].group);
  const sender = f.player.getPacketSender(), open = sender.sendChatboxInterface.bind(sender), sent = [];
  sender.sendChatboxInterface = (group, ...rest) => { sent.push(group); return open(group, ...rest); };
  return sent;
}
/** It is as it was opened, runs alone, and closes on the player's own answer. */
async function closeOther(f, how, sent, when) {
  const { group, chain = false, closes } = OTHERS[how], manager = f.player.getDialogueManager();
  assert.deepEqual([sent, box(f)], [[], group], `${when}: its box stays, and no other comes`);
  assert.equal(manager.isActive(), chain, `${when}: no other dialogue runs behind it`);
  await send(f, closes());
  f.connection.processTurnPackets();
  assert.equal(manager.isActive(), false, `${when}: over`);
  if (group === MENU) assert.equal(f.answered, true, `${when}: answered`);
}

/** Where the player stands on the real map, or would. */
const realTile = (f) => {
  const area = f.player.getPrivateArea(), tile = area ? area.toSource(f.player.getLocation()) : f.player.getLocation();
  return [tile.getX(), tile.getY(), tile.getZ()];
};

const TAKES = [...Object.keys(OTHERS).map((how) => [how, false]), ["another dialogue", true]];
for (const [name, scene] of Object.entries(SCENES)) for (const [how, closed] of TAKES) {
  test(`${name}: ${how}${closed ? ", the scene's own box closed first," : ""} in the chatbox is left alone on any tick, and nothing of the scene happens`, async (t) => {
    const fight = name.startsWith("Mezan's match") || name.startsWith("the attack");
    let beats = 0;
    for (; ; beats++) {
      assert.ok(beats < 120, "the scene ends");
      const f = await start(t, scene), when = `${how} after ${beats}`;
      for (let i = 0; i < beats; i++) await onward(f);
      if (beats > 2 && (scene.ends ?? landed)(f)) break;
      const from = realTile(f), held = progress(f), said = f.said.length, inFight = fight && !!f.player.getPrivateArea();
      const sent = takeChat(f, how, closed);
      h.ticks(f, OTHER_TICKS);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => !text.startsWith(OTHER_LINE)), [], when);
      // A fight hangs on no box. Its win is the fall's own; the way out of the match, already dark, goes on.
      if (name !== "Mezan's match, beaten") assert.deepEqual(progress(f), held, `${when}: nothing given`);
      else assert.ok(recruited(f, COLOSSEUM) === 2 || !inFight, when);
      if (name !== "Mezan's match, beaten" || beats < 2) assert.deepEqual(realTile(f), from, `${when}: not taken anywhere`);
      if (!inFight) assert.ok(f.player.getPrivateArea() === null, `${when}: the scene is over`);
      assertFree(f, when);
      // Once it is closed the player goes on, by themselves or from a fight that waited.
      await closeOther(f, how, sent, when);
      h.ticks(f, 12);
      if (!f.player.getPrivateArea() && !blocked(f) && !h.shown(f)) await (scene.given(f) ? scene.resume(f) : scene.begin(f));
      await finish(f, scene, when);
    }
    assert.ok(beats > 2);
  });
}

test("a scene that has given way does not come back for a player who closes the other dialogue", async (t) => {
  for (const name of ["the fountain", "the judgement", "the aftermath"]) {
    const f = await start(t, SCENES[name]);
    for (let i = 0; i < 60 && !(f.player.getPrivateArea() && i > 8); i++) await onward(f);
    const held = progress(f), tile = realTile(f);
    takeChat(f, "another dialogue", true);
    h.ticks(f, 2);
    await send(f, CLICKS.Escape());
    h.ticks(f, OTHER_TICKS);
    assert.deepEqual([progress(f), at(f), box(f)], [held, tile, -1], name);
  }
});

test("a player moved a few tiles off, out of any scene, stays there, at their next login too", async (t) => {
  const NEARBY = { "the fountain": [1753, 3066, 0], "Mezan's match, going in": [1805, 9517, 0], "Mezan's match, beaten": [1805, 9517, 0],
    "the judgement": [1686, 3159, 0], "the attack, going in": [1449, 3176, 0], "the attack beaten, and the aftermath": [1449, 3176, 0], "the aftermath": [1449, 3176, 0] };
  for (const [name, scene] of Object.entries(SCENES)) for (const beats of [0, 1, 3, 6, 9, 12, 16, 19]) {
    const f = await start(t, scene), tile = NEARBY[name];
    for (let i = 0; i < beats; i++) await onward(f);
    f.player.moveTo(new core.Location(...tile));
    h.ticks(f, AFTER_TICKS);
    assert.deepEqual(at(f), tile, `${name} after ${beats}`);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    h.ticks(f, 5);
    assert.deepEqual(at(f), tile, `${name} after ${beats}, at login`);
  }
});

test("a scene's line closed by anything else comes again, and the scene plays on", async (t) => {
  for (const [name, stage] of [["the judgement", 34], ["the aftermath", 50]]) {
    const f = await start(t, SCENES[name]);
    const closed = new Set();
    for (let i = 0; i < 200 && h.stage(f) < stage; i++) {
      const line = f.player.getPrivateArea() && h.shown(f)?.text;
      if (line && !closed.has(line)) {
        closed.add(line);
        f.player.getPacketSender().sendInterfaceRemoval(); // as a window's close button does
        assert.equal(h.shown(f), null);
        h.tick(f);
        assert.ok(h.shown(f)?.text, `${name}: ${line}`);
      }
      await onward(f);
    }
    assert.ok(closed.size > 2);
    assert.equal(h.stage(f), stage);
  }
});

test("a player sent to Death from a scene hears him out", async (t) => {
  for (const name of ["the judgement", "the aftermath"]) {
    const f = await start(t, SCENES[name], { newcomer: true, items: [LETTER, PAPYRUS, PAPYRUS, PAPYRUS, PAPYRUS] });
    for (let i = 0; i < 40 && !(f.player.getPrivateArea() && h.shown(f)?.text); i++) await onward(f);
    LEAVES["a death"](f);
    h.ticks(f, AFTER_TICKS);
    assert.match(h.shown(f)?.text ?? "", /^So, mortal/, name);
    assertFree(f, name);
  }
});

/** What a moment's work gives, a tick or more after the click. */
const ERRANDS = {
  "the citizen's pocket": {
    ticks: 1, actor: { stage: 14, at: [1680, 3107, 0], attributes: { [RECRUITS]: 1 } },
    async begin(f) {
      f.player.moveTo(new core.Location(1680, 3107, 0));
      h.tick(f);
      f.messages.length = 0;
      await send(f, { type: "npc_option", index: h.spawn(f, 13399, [1680, 3106, 0]).getIndex(), clickType: 3 });
      for (let i = 0; i < 10 && !f.messages.some(({ text }) => text.startsWith("You attempt to pick")); i++) h.tick(f);
    },
    got: (f) => f.player.getInventory().getAmount(AMULET) === 1 && recruited(f, 0) === 2,
  },
  "Velam's chest": {
    ticks: 1, actor: { stage: 24, at: [1648, 3143, 2] },
    async begin(f) {
      f.player.moveTo(new core.Location(1648, 3143, 2));
      h.tick(f);
      f.animations.length = 0;
      await send(f, { type: "object_option", id: 50866, x: 1648, y: 3142, clickType: 1 });
      for (let i = 0; i < 10 && !f.animations.some(({ id }) => id === 536); i++) h.tick(f);
    },
    got: (f) => f.player.getInventory().getAmount(LETTER) === 1 && h.stage(f) === 26,
  },
  "Renu's feed": {
    ticks: 9, actor: { stage: 36, items: [FEED], at: [1697, 3140, 0] },
    async begin(f) {
      f.player.moveTo(new core.Location(1697, 3140, 0));
      h.tick(f);
      f.animations.length = 0;
      h.PM.emitCustomEvent("quetzal:introduce", { player: f.player });
      await h.talk(f, h.spawn(f, 13355, [1696, 3141, 0]));
      for (let i = 0; i < 20 && !f.animations.some(({ id }) => id === 10939); i++) await onward(f);
    },
    got: (f) => f.player.getInventory().getAmount(FEED) === 0 && h.stage(f) === 38,
  },
};
const ERRAND_LEAVES = {
  ...LEAVES,
  "a teleport spell": (f) => send(f, spell()),
  "a teleport tablet": (f) => send(f, tablet(f)),
  "a step": (f) => send(f, walk(f, 1)),
  "a walk": (f) => send(f, walk(f, 3)),
};

for (const [name, errand] of Object.entries(ERRANDS)) {
  const { ticks, begin, got } = errand;
  const starting = async (t) => {
    const f = actor(t, errand.actor);
    await begin(f);
    assert.equal(got(f), false);
    return f;
  };

  test(`${name}: a player who leaves before it is done gets nothing, and can do it again`, async (t) => {
    // A click is taken after its tick's work is done, so one sent on the errand's last tick comes after the errand.
    for (const [how, leave] of Object.entries(ERRAND_LEAVES)) for (let beats = 0; beats < ticks - (how in LEAVES ? 0 : 1); beats++) {
      const f = await starting(t), when = `${how} after ${beats}`;
      h.ticks(f, beats);
      const held = progress(f), said = f.said.length, from = at(f);
      await leave(f);
      for (let i = 0; i < AFTER_TICKS; i++) {
        h.tick(f);
        if (how.endsWith("continued")) await stale(f);
      }
      assert.deepEqual(progress(f), held, when);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text), [], when);
      if (how === "a logout") continue;
      if (!how.startsWith("a move")) assert.notDeepEqual(at(f), from, `${when}: they went`);
      assert.equal(box(f), -1, `${when}: no box left up`);
      assertFree(f, when);
      await begin(f);
      h.ticks(f, ticks);
      assert.equal(got(f), true, `${when}: done the second time`);
    }
  });

  test(`${name}: a click that leaves the player where they are does not stop it`, async (t) => {
    for (const what of [null, "Escape", "the run orb", "an emote", "an emote's button", "a prayer"]) for (let beats = 0; beats < ticks; beats++) {
      const f = await starting(t);
      h.ticks(f, beats);
      if (what) await send(f, CLICKS[what](f));
      h.ticks(f, ticks - beats);
      assert.equal(got(f), true, `${what} after ${beats}`);
      if (beats < ticks - 1) assert.ok(h.shown(f)?.text, `${what} after ${beats}: and the talk goes on`);
      assertFree(f, what);
    }
  });
}

for (const [name, { ticks, actor: from, begin, got }] of Object.entries(ERRANDS)) for (const [how, closed] of TAKES) {
  test(`${name}: ${how}${closed ? ", its own box closed first," : ""} opened before it is done stops it and is left alone`, async (t) => {
    for (let beats = 0; beats < ticks; beats++) {
      const f = actor(t, from), when = `after ${beats}`;
      await begin(f);
      h.ticks(f, beats);
      const held = progress(f), sent = takeChat(f, how, closed);
      h.ticks(f, OTHER_TICKS);
      assert.deepEqual(progress(f), held, when);
      await closeOther(f, how, sent, when);
      h.ticks(f, 2);
      await begin(f);
      h.ticks(f, ticks);
      assert.equal(got(f), true, `${when}: done the second time`);
    }
  });
}

/** A click on what starts a scene or an errand, from a few tiles off: [stage, the player's tile, what else they need, the click, what it starts]. */
const clickNpc = (id, tile, clickType = 1) => (f) => ({ type: "npc_option", index: (f.target ??= h.spawn(f, id, tile)).getIndex(), clickType });
const ARRIVALS = {
  "Itzla, for the battle": [44, [1448, 3173, 0], {}, clickNpc(13379, [1454, 3173, 0]), blocked],
  "Metzli, for the battle": [44, [1445, 3194, 0], {}, clickNpc(13377, [1450, 3194, 0]), blocked],
  "Itzla, for the aftermath": [46, [1448, 3173, 0], {}, clickNpc(13379, [1454, 3173, 0]), blocked],
  "Renu": [36, [1702, 3140, 0], { items: [FEED] }, clickNpc(13355, [1696, 3141, 0]), (f) => h.shown(f)?.text?.startsWith("Hello, Renu.")],
  "the feed on Renu": [36, [1702, 3140, 0], { items: [FEED] }, (f) => ({ type: "inventory_use_on", itemId: FEED, slot: f.player.getInventory().getSlotForItemId(FEED),
    target: { kind: "npc", id: (f.target ??= h.spawn(f, 13355, [1696, 3141, 0])).getIndex() } }), (f) => h.shown(f)?.text?.startsWith("Hello, Renu.")],
  "the citizen": [14, [1680, 3112, 0], { attributes: { [RECRUITS]: 1 } }, clickNpc(13399, [1680, 3106, 0], 3), (f) => f.player.getInventory().getAmount(AMULET) === 1],
  "Velam's chest": [24, [1648, 3147, 2], {}, () => ({ type: "object_option", id: 50866, x: 1648, y: 3142, clickType: 1 }), (f) => h.stage(f) === 26],
  "Velam's chest, nothing in it": [14, [1648, 3147, 2], {}, () => ({ type: "object_option", id: 50866, x: 1648, y: 3142, clickType: 1 }), (f) => f.messages.some(({ text }) => /nothing of interest/.test(text))],
};
for (const [name, [stage, tile, options, click, started]] of Object.entries(ARRIVALS)) for (const how of Object.keys(OTHERS)) {
  test(`${name}: ${how} opened on the way there is left alone, and nothing starts until it is closed`, async (t) => {
    const f = actor(t, { stage, at: tile, ...options });
    if (stage === 36) h.PM.emitCustomEvent("quetzal:introduce", { player: f.player });
    const packet = click(f);
    f.messages.length = f.animations.length = f.calls.length = 0;
    await send(f, packet);
    h.tick(f);
    assert.notDeepEqual(at(f), tile, "on the way");
    const held = progress(f), sent = takeChat(f, how);
    h.ticks(f, 15);
    const there = at(f);
    h.tick(f);
    assert.deepEqual(at(f), there, "arrived");
    assert.ok(Math.max(Math.abs(there[0] - tile[0]), Math.abs(there[1] - tile[1])) > 2, `${there}`);
    assert.deepEqual([progress(f), f.player.getPrivateArea() === null, dark(f)], [held, true, false]);
    assert.deepEqual([f.messages.map(({ text }) => text).filter((text) => text !== OTHER_LINE), f.animations, f.calls.filter(({ name: call }) => call === "sendSoundEffect")], [[], [], []]);
    assertFree(f, name);
    await closeOther(f, how, sent, name);
    h.ticks(f, 2);
    assert.equal(started(f) === true, false);
    await send(f, click(f));
    for (let i = 0; i < 8 && !started(f); i++) h.tick(f);
    assert.ok(started(f), "a new click starts it");
  });
}

test("Renu's feed: dropped or given to nobody while she eats, it moves nothing on; fed twice at once, she eats once", async (t) => {
  const f = actor(t, ERRANDS["Renu's feed"].actor);
  await ERRANDS["Renu's feed"].begin(f);
  h.ticks(f, 3);
  f.player.getInventory().deleteNumber(FEED, 1);
  h.ticks(f, AFTER_TICKS);
  assert.equal(h.stage(f), 36);
  assert.equal(box(f), -1);
  f.player.getInventory().adds(FEED, 1);
  await ERRANDS["Renu's feed"].begin(f);
  h.ticks(f, 4);
  await send(f, { type: "npc_option", index: f.npcs.at(-1).getIndex(), clickType: 1 });
  h.ticks(f, 5);
  assert.equal(h.stage(f), 38);
  h.ticks(f, 9);
  assert.equal(box(f), 193, "the box of it waits to be continued");
});

test("Renu's feed: a player who steps away and back while she eats has it still", async (t) => {
  const f = actor(t, ERRANDS["Renu's feed"].actor);
  await ERRANDS["Renu's feed"].begin(f);
  const from = at(f);
  await send(f, walk(f, 1));
  h.tick(f);
  assert.notDeepEqual(at(f), from);
  await send(f, { type: "move", worldX: from[0], worldY: from[1], modifierFlags: 0, run: false });
  for (let i = 0; i < AFTER_TICKS; i++) h.tick(f);
  assert.deepEqual(at(f), from);
  assert.deepEqual([h.stage(f), f.player.getInventory().getAmount(FEED), box(f)], [36, 1, -1]);
});

test("Velam's chest is shut for a player who steps away from it, and nothing is sent to one who has gone", async (t) => {
  for (const [how, leave, shut] of [["staying", () => {}, 1], ["a step", (f) => send(f, walk(f, 1)), 1], ["a death", LEAVES["a death"], 1], ["a move", move, 0]]) {
    const f = actor(t, ERRANDS["Velam's chest"].actor), sent = [];
    await ERRANDS["Velam's chest"].begin(f);
    h.tick(f);
    assert.equal(h.stage(f), 26);
    const sender = f.player.getPacketSender(), object = sender.sendObject.bind(sender);
    sender.sendObject = (loc, ...rest) => { sent.push(loc.getId()); return object(loc, ...rest); };
    await leave(f);
    h.ticks(f, 3);
    assert.equal(sent.filter((id) => id === 50866).length, shut, how);
  }
});

test("a talk of the quest continued after the player was moved away from it moves no stage", async (t) => {
  const next = async (f) => h.shown(f)?.who === "menu" ? h.choose(f, h.shown(f).text.split("|")[0]) : onward(f);
  for (const [from, npc, tile, beside, to] of [[2, 13372, [1686, 3142, 0], [1686, 3143, 0], 4], [8, 13381, [1684, 9516, 0], CRYPT, 12], [38, 13379, [1454, 3173, 0], TEOMAT, 42]]) {
    let stage = from;
    for (let line = 0; stage < to; line++) {
      assert.ok(line < 60, `${npc} ends his talk (${stage})`);
      const f = actor(t, { stage: from, at: beside });
      await talkTo(f, npc, tile, beside);
      assert.ok(h.shown(f), `${npc} speaks`);
      for (let i = 0; i < line; i++) await next(f);
      const held = progress(f);
      [stage] = held;
      move(f);
      for (let i = 0; i < 10 && h.shown(f); i++) await next(f);
      assert.deepEqual(progress(f), held, `${npc} at line ${line}`);
      assert.equal(h.shown(f), null, `${npc} at line ${line}: it ends`);
    }
  }
});

/** The quest's talks with a menu or a box in them: [stage, npc, its tile, the player's, what else they need]. */
const MENU_TALKS = {
  "the start": [0, 13374, [1687, 3141, 0], [1687, 3140, 0]],
  "Metzli": [4, 13376, [1698, 3088, 0], TEMPLE],
  "Metzli again": [6, 13376, [1698, 3088, 0], TEMPLE],
  "Metzli, once she has told of the crypt": [8, 13376, [1698, 3088, 0], TEMPLE],
  "the twins' crest": [12, 13375, [1684, 3156, 0], PALACE],
  "the twins again": [14, 13375, [1684, 3156, 0], PALACE, { items: [28973] }],
  "the twins, the crest lost": [14, 13375, [1684, 3156, 0], PALACE],
  "Mezan": [14, 13396, [1804, 9521, 0], LOBBY, { items: [28973] }],
  "Mezan again": [14, 13396, [1804, 9521, 0], LOBBY, { items: [28973], attributes: { [RECRUITS]: 1 << COLOSSEUM } }],
  "Regulus": [34, 12885, [1700, 3143, 0], [1700, 3142, 0]],
  "Regulus again": [36, 12885, [1700, 3143, 0], [1700, 3142, 0], { items: [FEED] }],
  "Regulus, the feed lost": [36, 12885, [1700, 3143, 0], [1700, 3142, 0]],
  "Regulus, Renu fed": [38, 12885, [1700, 3143, 0], [1700, 3142, 0]],
  "Itzla's thanks": [48, 13379, [1454, 3173, 0], TEOMAT, { worthy: true }],
};
const HEART = "the_heart_of_darkness";
const RATING = 983;
const hearts = (f) => h.quest(HEART).getStage(f.player);

async function speakTo(t, [stage, npc, tile, beside, options = {}]) {
  const f = actor(t, { stage, at: beside, ...options });
  if (options.worthy) for (const skill of ["MINING", "THIEVING", "SLAYER", "AGILITY"]) {
    f.player.getSkillManager().setMaxLevels(core.Skill[skill], 70, false);
    f.player.getSkillManager().setCurrentLevel(core.Skill[skill], 70, false);
  }
  await talkTo(f, npc, tile, beside);
  return f;
}

for (const [name, talk] of Object.entries(MENU_TALKS)) test(`${name}: no line, box or menu goes on after the player was moved away, by any answer`, async (t) => {
  let places = 0;
  const menus = new Set(), queue = [[]]; // the answers given so far, each menu's option once
  while (queue.length) {
    const picks = queue.shift();
    for (let line = 0; ; line++) {
      assert.ok(line < 60);
      const f = await speakTo(t, talk), left = [...picks];
      assert.ok(h.shown(f), "a talk");
      let steps = 0, ended = false;
      const next = async () => {
        if (h.shown(f)?.who !== "menu") return h.continueLine(f);
        if (!left.length) return false;
        return h.choose(f, left.shift());
      };
      // To the last answer given, then `line` lines on.
      while (left.length && !ended) { await next(); ended = !h.shown(f) || ++steps > 200; }
      if (ended && !left.length) break; // the answer itself ends the talk
      assert.ok(!ended, `${picks} can be answered`);
      let menu = null;
      for (let i = 0; i <= line; i++) {
        const shown = h.shown(f);
        if (!shown) { ended = true; break; }
        if (shown.who === "menu") { menu = shown; if (i < line) ended = true; break; }
        if (i < line) await next();
      }
      if (ended) break;
      const held = progress(f), heart = hearts(f), when = `${picks.join(" > ")}, line ${line}: ${h.shown(f)?.text}`;
      move(f);
      if (menu) {
        assert.equal(h.shown(f), null, `${when}: the menu closes at once`);
        await send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
        h.tick(f);
      } else await h.continueLine(f);
      assert.equal(h.shown(f), null, `${when}: it ends`);
      h.ticks(f, 3);
      // A quest completed before the move has its scroll, with the rating box, as the talk closes.
      assert.deepEqual([progress(f), hearts(f), box(f)], [held, heart, held[0] === 50 ? RATING : -1], when);
      places++;
      if (!menu) continue;
      if (!menus.has(menu.text)) {
        menus.add(menu.text);
        for (const option of menu.text.split("|")) queue.push([...picks, option]);
      }
      break;
    }
  }
  assert.ok(places > 1 && menus.size > 0, `${places} places, ${menus.size} menus`);
});

test("The Heart of Darkness still starts from Itzla's offer, for a player who stays", async (t) => {
  const f = await speakTo(t, MENU_TALKS["Itzla's thanks"]);
  for (let i = 0; i < 40 && h.shown(f)?.who !== "menu"; i++) await onward(f);
  assert.equal(h.shown(f)?.title, "Start The Heart of Darkness quest?");
  assert.deepEqual([h.stage(f), hearts(f)], [50, 0]);
  await h.choose(f, "Yes.");
  assert.equal(hearts(f), 2);
});
