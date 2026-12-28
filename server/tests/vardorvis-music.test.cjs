// Run after `yarn build`: node --test tests/vardorvis-music.test.cjs
// The site and fight songs (764, 761) are the Area mode's; on Single or Shuffle the player's own song goes on.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Common = require("../plugins/bosses/vardorvis/Common.Vardorvis");

function setup(mode) {
  const unlocked = [];
  const songs = [];
  const current = [];
  Common.init({
    core: { Music: { MODE_VARP: 18, AREA_MODE: 0 } },
    emitCustomEvent(name, event) { if (name === "music:unlock-track") unlocked.push(event); },
  });
  const player = {
    getAudioSettings: () => ({ 18: mode }),
    getPacketSender: () => ({ sendSong: id => songs.push(id) }),
    getSession: () => ({ setCurrentMusicTrack: id => current.push(id) }),
  };
  return { player, unlocked, songs, current };
}

for (const [key, track] of [["site", 764], ["fight", 761]]) {
  test(`the ${key} song unlocks and plays in Area mode`, () => {
    const { player, unlocked, songs, current } = setup(0);
    Common.music(player, key);
    assert.deepEqual(unlocked, [{ player, trackId: track }]);
    assert.deepEqual(songs, [track]);
    assert.deepEqual(current, [track]);
  });

  for (const [mode, name] of [[1, "shuffle"], [2, "single"]]) {
    test(`the ${key} song unlocks but a player's own song goes on in ${name} mode`, () => {
      const { player, unlocked, songs, current } = setup(mode);
      Common.music(player, key);
      assert.deepEqual(unlocked, [{ player, trackId: track }]);
      assert.deepEqual(songs, []);
      assert.deepEqual(current, []);
    });
  }
}
