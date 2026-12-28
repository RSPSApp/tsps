// Run after `yarn build`: node --test tests/dream-mentor-cyrisus-forms.test.cjs
//
// The cave Cyrisus changes with his recovery: cache npc 3465 unconscious,
// 3466 barely conscious after feeding him awake (health 20), 3467 sitting
// once he gives his name (40/40), 3468 standing bare when he asks for armour
// (70/72, Wiki quick guide: "standing up" before leaving the cave), and a
// dressed form (3469/3470/3471 by combat style) once geared. The world's
// cave spawn is one fixed 3465, so each player's figure is his own; there
// must never be two of him, and Talk-to/feed must work on whichever form
// is showing. Real plugins, map and Player, as dream-mentor-cave.test.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LOBSTER = 379, SWORDFISH = 373;
const CAVE_FORM_IDS = new Set([3465, 3466, 3467, 3468, 3469, 3470, 3471]);
const DRESSED_FORM_IDS = new Set([3469, 3470, 3471]);

before(async () => {
  h.key = "dream_mentor";
  await h.setup([[2341, 10356]], { definitions: true });
});
after(h.teardown);

/** The player's own cave Cyrisus, and only his: the world copy never spawns. */
function caveFigures(f) {
  return [...h.core.World.getNpcs()].filter(
    (npc) => CAVE_FORM_IDS.has(npc.getId()) && npc.getOwner?.() === f.player
  );
}

function theFigure(f) {
  const figures = caveFigures(f);
  assert.equal(figures.length, 1, "exactly one cave Cyrisus for the player");
  const [man] = figures;
  const at = man.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [2348, 10362, 2], "on the fallen man's tile");
  return man;
}

test("his cave form follows the recovery, and talk/feed work on each form", async (t) => {
  const f = h.actor(t, {
    at: [2347, 10361, 2],
    stage: 2,
    done: [],
    items: [...Array(12).fill(LOBSTER), ...Array(12).fill(SWORDFISH)],
  });
  const feed = async (meals) => {
    for (let i = 0; i < meals; i++) {
      const man = theFigure(f);
      const itemId = f.player.getAttribute("quest.dream_mentor.last-food") === LOBSTER ? SWORDFISH : LOBSTER;
      const slot = f.player.getInventory().getSlotForItemId(itemId);
      h.PM.emitItemOnNpc({ player: f.player, target: man, definition: man.getCurrentDefinition(f.player), npcId: man.getId(),
        targetIndex: man.getIndex(), interfaceId: 149 << 16, item: f.player.getInventory().forSlot(slot), itemId, slot, handled: false });
      f.player.getDialogueManager().reset();
    }
  };
  const cheer = (spirit) => f.player.setAttribute("quest.dream_mentor.spirit", spirit);
  const formIs = (id) => assert.equal(theFigure(f).getId(), id);

  formIs(3465); // a fresh recovery: unconscious
  await feed(4); // health 20: he wakes ("opens his eyes", transcript Recovery/Waking up)
  formIs(3466);
  await feed(4); // health 40, still the barely-conscious form until he talks
  formIs(3466);
  cheer(40);
  await h.talk(f, theFigure(f)); // reaching food and spirit threshold: he gives his name
  f.player.getDialogueManager().reset();
  assert.equal(h.stage(f), 6, "he tells his name");
  formIs(3467);

  cheer(72);
  await feed(6); // health 70; standing comes with the armour ask, when he talks
  await h.talk(f, theFigure(f)); // first the spirit checkpoint conversation may come first
  f.player.getDialogueManager().reset();
  if (h.stage(f) === 6) {
    await h.talk(f, theFigure(f));
    f.player.getDialogueManager().reset();
  }
  assert.equal(h.stage(f), 16, "his armour is asked for at 70 health and 72 spirit");
  formIs(3468); // standing bare in the cave

  await feed(1); // feeding still works on the standing form
  formIs(3468);

  h.quest().setStage(f.player, 18); // geared: the dressed form by combat style
  const dressed = theFigure(f);
  assert.ok(DRESSED_FORM_IDS.has(dressed.getId()), `dressed form, got ${dressed.getId()}`);

  // Talk-to on the dressed cave figure takes the cave route (the gear
  // checkpoint: "Looking good in your kit!"), not the outside-Cyrisus talk.
  await h.talk(f, dressed);
  assert.match(
    [...f.said.map((line) => line.text), h.shown(f)?.text ?? ""].join("\n"),
    /Looking good in your kit/
  );
  f.player.getDialogueManager().reset();

  // Leaving takes his figure with him, as it does Jack's.
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(caveFigures(f).length, 0, "no cave Cyrisus left behind on logout");
});

// The figure is the cave's, not the player's: logging in or finishing the login outside the cave
// (here the Lunar Isle mine beside its entrance) gives nobody a cave Cyrisus, and walking out of the
// cave takes his figure away again.
test("away from the cave there is no figure: not on login or bootstrap, and leaving removes it", async (t) => {
  const OUTSIDE = [2335, 10345, 2];
  const away = h.actor(t, { at: OUTSIDE, stage: 16, done: [] });
  h.PM.emitPlayerLogin({ player: away.player, username: away.player.getUsername() });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: away.player });
  h.ticks(away, 2);
  assert.equal(caveFigures(away).length, 0, "no cave Cyrisus for a player outside the cave");

  const f = h.actor(t, { at: [2347, 10361, 2], stage: 16, done: [] });
  h.ticks(f, 2);
  assert.equal(theFigure(f).getId(), 3468, "in the cave he stands for the armour stage");
  f.player.moveTo(new h.core.Location(...OUTSIDE));
  h.ticks(f, 2);
  assert.equal(caveFigures(f).length, 0, "walking out of the cave takes the figure away");
});

// rsprox_transcripts/243/975051.txt t2991-2994, as quoted in PR #10642's review: dressed, he admires
// himself (seq 6287) as his health and spirit both reach 100, not when the armour goes on.
test("dressed, he admires himself once health and spirit are both whole", (t) => {
  const ADMIRE = 6287;
  const f = h.actor(t, {
    at: [2347, 10361, 2], stage: 18, done: [], items: [LOBSTER],
    attributes: { "quest.dream_mentor.armour-style": "melee", "quest.dream_mentor.health": 95, "quest.dream_mentor.spirit": 100, "quest.dream_mentor.woken": true },
  });
  h.ticks(f, 2);
  const seqs = [];
  const proto = h.core.NPC.prototype;
  const original = proto.performAnimation;
  proto.performAnimation = function (animation) { if (this.getOwner?.() === f.player) seqs.push(animation?.getId?.()); return original.apply(this, [animation]); };
  t.after(() => { proto.performAnimation = original; });

  const man = theFigure(f);
  assert.ok(DRESSED_FORM_IDS.has(man.getId()));
  const slot = f.player.getInventory().getSlotForItemId(LOBSTER);
  h.PM.emitItemOnNpc({ player: f.player, target: man, definition: man.getCurrentDefinition(f.player), npcId: man.getId(),
    targetIndex: man.getIndex(), interfaceId: 149 << 16, item: f.player.getInventory().forSlot(slot), itemId: LOBSTER, slot, handled: false });
  assert.equal(f.player.getAttribute("quest.dream_mentor.health"), 100, "the meal makes him whole");
  assert.deepEqual(seqs, [ADMIRE]);
});
