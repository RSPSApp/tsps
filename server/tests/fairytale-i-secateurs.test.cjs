// Run after `yarn build`: node --test tests/fairytale-i-secateurs.test.cjs
//
// The swing of the magic secateurs in the Tanglefoot's fight. rsprox.com, normal worlds: Stab in
// 39e3bdf7192f4aca8656d74c4aab3351 ticks 77-228 (revision 243) and b85fec742e26406f99241ade6214c86a ticks 2876-2894
// (revision 241), Slash in the latter's ticks 2899-2940. Whole world ticks, real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeSound } = require("../dist/net/protocol/ClientProtocol");
const { h, setup, sentAt, worldTicks, enterGrove } = require("./fairytale-i-harness.cjs");

const HUMAN_SWORD_STAB = 386, FT_SECATEURS = 1106, HUMAN_SWORD_SLASH = 390, HUMAN_STAFF_SPIKE = 412;
/** WEAPON_SWORD_STAB and WEAPON_SWORD_SLASH: stabsword_stab and stabsword_slash. */
const SWORD_SOUNDS = [2549, 2548];
const MAX_TICKS = 40;

before(setup);
after(h.teardown);

/** Fights the Tanglefoot from the tile beside it in `style` until three swings are made; returns their ticks. */
async function fight(t, style) {
  const f = await enterGrove(t);
  const { Skill, FightType, Location } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.HITPOINTS, 99);
  f.player.getSkillManager().setCurrentLevel(Skill.HITPOINTS, 99, false);
  const tile = f.tanglefoot.getLocation();
  f.player.moveTo(new Location(tile.getX() + 1, tile.getY(), 0));
  if (style) f.player.setFightType(FightType[style]);
  await worldTicks(f, 6);
  f.animations.length = 0;
  f.packets.length = 0;
  await f.connection.dispatch([{ type: "npc_option", index: f.tanglefoot.getIndex(), clickType: 2 }]);
  const swings = () => f.animations.filter(({ id }) => [HUMAN_SWORD_STAB, HUMAN_SWORD_SLASH, HUMAN_STAFF_SPIKE].includes(id));
  for (let i = 0; i < MAX_TICKS && swings().length < 3; i++) await worldTicks(f);
  assert.equal(swings().length, 3, `three swings within ${MAX_TICKS} ticks`);
  return { f, swings: swings() };
}
const sound = (id) => encodeSound(id, { loops: 1, delay: 0, volume: 0 });

for (const [style, animation] of [["SWORD_STAB", HUMAN_SWORD_STAB], ["SWORD_LUNGE", HUMAN_SWORD_STAB], ["SWORD_BLOCK", HUMAN_SWORD_STAB], ["SWORD_SLASH", HUMAN_SWORD_SLASH]]) {
  test(`${style}: sequence ${animation} with the secateurs' own sound, every five ticks`, async (t) => {
    const { f, swings } = await fight(t, style);
    assert.deepEqual(swings.map(({ id }) => id), [animation, animation, animation]);
    assert.deepEqual(swings.map(({ tick }) => tick - swings[0].tick), [0, 5, 10]);
    for (const { tick } of swings) assert.ok(sentAt(f, sound(FT_SECATEURS)).includes(tick), `sound 1106 on tick ${tick}`);
    assert.deepEqual(SWORD_SOUNDS.flatMap((id) => sentAt(f, sound(id))), [], "not a sword's sound");
  });
}
