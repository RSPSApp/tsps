/** Notes the songs and jingles a real session sends its client, as "tick song id fades" and "tick jingle id". */
module.exports = function songPackets(session, now) {
  const { encodePlaySong, encodePlayJingle } = require("../../dist/net/protocol/ClientProtocol");
  const SONG = encodePlaySong(0)[0], JINGLE = encodePlayJingle(0)[0];
  const sent = [], send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => {
    const accepted = send(frame), at = (back) => frame.readUInt16BE(frame.length - back);
    if (accepted && frame[0] === SONG) sent.push(`${now()} song ${at(10)} ${[8, 6, 4, 2].map(at).join("/")}`);
    if (accepted && frame[0] === JINGLE) sent.push(`${now()} jingle ${at(5)}`);
    return accepted;
  };
  return sent;
};
