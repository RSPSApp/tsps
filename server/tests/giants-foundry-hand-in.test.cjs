const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter } = require("./sleeping-giants-harness.cjs");
const Shared = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const Kovac = require("../plugins/minigames/giantsfoundry/Kovac.GiantsFoundry");

before(setup);
after(h.teardown);

const HAND_IN = 3, PLAY_JINGLE = 132, PLAY_SONG = 133;

// Normal world 662, a8ee79f581054a2ea9b9326e10e70dcf, ticks 3298-3299.
test("Kovac sends the five-second jingle once on Continue when paying for a finished sword", async (t) => {
  const f = enter(t, { stage: h.quest().completionValue, at: [3368, 11486, 0] });
  const p = f.player;
  const npc = h.spawn(f, Shared.NPC.KOVAC_MULTI, [3369, 11486, 0]);
  Kovac.giveCommission(p, [Kovac.WORD.NARROW, Kovac.WORD.LIGHT]);
  p.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(Shared.ITEM.PREFORM, 1));
  Shared.set(p, Shared.VARBIT.PREFORM_QUALITY, 62);
  Shared.set(p, Shared.VARBIT.COMPLETION, 1000);
  Shared.setField(p, "swordsMade", 1);
  Shared.setReputation(p, 38);

  const session = p.getSession();
  const send = session.sendClientPacket.bind(session);
  const music = [];
  t.mock.method(session, "getCurrentMusicTrack", () => 147);
  t.mock.method(session, "sendClientPacket", (frame) => {
    if (frame[0] === PLAY_JINGLE || frame[0] === PLAY_SONG) music.push(Buffer.from(frame));
    return send(frame);
  });

  await h.talk(f, npc, HAND_IN);
  assert.equal(h.shown(f).text, "Hmm... sword look good. Hand over.");
  assert.equal(music.some((frame) => frame[0] === PLAY_JINGLE), false);
  await h.continueLine(f);
  assert.equal(Shared.reputation(p), 100);
  assert.match(h.shown(f).text, /4380 Smithing XP and 8,760 coins/);
  assert.deepEqual(music.slice(-2).map((frame) => frame[0]), [PLAY_SONG, PLAY_JINGLE]);
  assert.deepEqual([...music.at(-2).subarray(-10)], [0, 147, 0, 0, 0, 0, 0, 0, 0, 0]);
  const cue = music.at(-1);
  assert.equal(cue.readUInt16BE(1), 293);
  assert.equal((cue[3] << 16) | cue.readUInt16LE(4), 5000);
  await h.continueLine(f);
  assert.equal(music.filter((frame) => frame[0] === PLAY_JINGLE).length, 1);
});
