// ::record and ::replays, for every player: they record what their own client shows, and watch, mark, download or delete it at
// <client>/?replays. Personal files expire after a day.
const Recordings = require("./Recordings.Replays");
const Keys = require("./Keys.Replays");

const USAGE = "Use ::record start, ::record start 60 (seconds), ::record start hide (no messages), or ::record stop.";
const red = (text) => `<col=c80000>${text}</col>`;

/** "60 hide", "hide" or "" -> { seconds, hide }; undefined for anything else. */
function options(words) {
  const found = { seconds: undefined, hide: false };
  for (const word of words) {
    if (word === "hide" && !found.hide) found.hide = true;
    else if (/^[1-9]\d{0,6}$/.test(word) && found.seconds === undefined) found.seconds = Number(word);
    else return undefined;
  }
  return found;
}

function clock({ ticks, tickMs }) {
  const total = Math.floor((ticks * tickMs) / 1000);
  const [hours, minutes, seconds] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, String(total % 60).padStart(2, "0")];
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

const minutesText = (minutes) => `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;

function start(core, player, words) {
  const wanted = options(words);
  if (!wanted) return player.sendMessage(USAGE);
  if (Recordings.recordingOf(player)) return player.sendMessage("You are already recording. Type ::record stop to save it.");
  if (player.getSession().isRecorded()) return player.sendMessage("You are being recorded by this server already: try again when that has ended.");
  const { seconds, hide } = wanted;
  if (seconds > 600) return player.sendMessage("Record up to 600 seconds at a time.");
  let recording;
  try {
    recording = Recordings.start(core, {
      players: [player], range: "client", owner: Recordings.keyOf(player), name: player.getUsername(), numbered: true,
      maxMinutes: seconds === undefined ? undefined : seconds / 60,
      onSaved: (saved, full) => {
        if (!saved) return player.sendMessage("Could not save the replay. Try a shorter recording.");
        player.sendMessage(`${red("Recording saved")} as ${saved.name} (${clock(saved)}).${full ? " It had reached the largest size a replay can have." : ""}`);
        player.sendMessage("Use ::replays to download it before it expires in 24 hours.");
        player.sendMessage("It shows your private chat and bank: think before you share it.");
      },
    });
  } catch (error) {
    return player.sendMessage(error.message);
  }
  recording.hide = hide;
  player.sendMessage(seconds === undefined ? `${red("Recording started.")} Type ::record stop to save it. Maximum 10 minutes.`
    : `${red("Recording started")} for ${seconds} ${seconds === 1 ? "second" : "seconds"}. Type ::record stop to save it sooner.`);
}

function stop(player) {
  const recording = Recordings.recordingOf(player);
  if (!recording) return player.sendMessage("You are not recording. Type ::record start to start.");
  if (!recording.saveQuietly()) player.sendMessage("Nothing was recorded yet.");
}

function record(core, { player, parts }) {
  const [what, ...words] = parts.slice(1).map((word) => word.toLowerCase());
  if (what === "start") start(core, player, words);
  else if (what === "stop" && words.length === 0) stop(player);
  else player.sendMessage(USAGE);
}

/** In their own browser, at the client they play in: the address is relative. The code is not in a recording, as links are left out. */
function replays({ player }) {
  const code = Keys.newCode({ id: Recordings.keyOf(player), name: player.getUsername() });
  player.getPacketSender().sendUrlOpen(`?replays#${code}`);
  player.sendMessage("Your replays open in a new tab. Nothing opened? Allow pop-ups for this page and try again.");
}

/** Each tick: a recording with a time ends on it, and every minute its player is told that it runs. */
function tick({ player }) {
  const recording = Recordings.recordingOf(player);
  if (!recording || recording.ticks === 0) return;
  if (recording.ticks >= recording.maxTicks) return recording.saveQuietly();
  const perMinute = Math.round(60_000 / recording.tickMs);
  if (recording.hide || recording.ticks % perMinute !== 0) return;
  player.sendMessage(`${red("Recording:")} ${minutesText(recording.ticks / perMinute)} so far. ::record stop to save it.`);
}

module.exports = { record, replays, tick };
