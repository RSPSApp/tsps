// A player's own song (Single or Shuffle mode) through a scene that plays a jingle over silence in Area mode.
const assert = require("node:assert/strict");

const OWN = 76;
const MODES = { Single: "SINGLE_MODE", Shuffle: "SHUFFLE_MODE" };

/** Has `player` listen to a song of their own; the returned check takes the jingles the scene has played since. */
function ownSong(player, mode) {
  // Here, not above: a test file sets the server up first.
  const { encodePlaySong, encodePlayJingle } = require("../../dist/net/protocol/ClientProtocol");
  const { Music } = require("../../dist/game/Music");
  const session = player.getSession(), send = session.sendClientPacket.bind(session), music = [];
  const SONG = encodePlaySong(0)[0], JINGLE = encodePlayJingle(0)[0];
  player.getAudioSettings()[Music.MODE_VARP] = Music[MODES[mode]];
  session.setCurrentMusicTrack(OWN);
  player.getPacketSender().sendSong(OWN);
  // A session not flushed yet has no tick to count the song's length from: the first flush gives it the full one.
  session.musicTrackEndsAt = -1;
  session.sendClientPacket = (packet, ...rest) => {
    if (packet[0] === SONG) music.push(`song ${packet.readUInt16BE(packet.length - 10)}`);
    if (packet[0] === JINGLE) music.push(`jingle ${packet.readUInt16BE(packet.length - 5)}`);
    return send(packet, ...rest);
  };
  return (...jingles) => {
    assert.deepEqual(music, jingles.flatMap((id) => [`song ${OWN}`, `jingle ${id}`]), "the client plays the song on after each jingle");
    assert.equal(session.getCurrentMusicTrack(), OWN);
  };
}

module.exports = { MODES: Object.keys(MODES), ownSong };
