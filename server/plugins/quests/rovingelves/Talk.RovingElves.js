/**
 * The two elves' talks as recorded (normal worlds, revision 243): the head each line has, and its words where the Wiki's
 * transcript has others. rsprox.com 3a08f7aa52c641c597e453a8468dd901 ticks 14-118 (the start and Eluned's task),
 * 16239b636be34ded8f45b7264502c931 ticks 5151-5273, 5795-5822 and 6548-6630, 8b0b189ed5934cf3a6957801b7901680 ticks
 * 2150-2178 and 3031-3095, and cc85f8366cbe4ddb8112c87238eb0a09 ticks 1728-1742 (Islwyn after the quest).
 *
 * data/recorded-talks.json: the elf talked to -> the speaker -> the transcript's words -> { head, words }. Eluned's chant
 * is an empty line in the transcript, which the chat leaves out; live shows four spaces with her lips moving.
 */
const TALKS = require("./data/recorded-talks.json");
const PLAYER = "player";

/** "npc-dialogue:line" of a talk with `elf` ("Islwyn", "Eluned"); a line no recording has stays the transcript's. */
function speakAsRecorded(event, elf) {
  const { step } = event;
  const speaker = typeof step?.player === "string" ? PLAYER : step?.speaker;
  const line = TALKS[elf]?.[speaker]?.[event.text];
  if (!line) return;
  event.expression = line.head;
  if (line.words === undefined) return;
  event.text = line.words;
  if (!line.words.trim()) event.boxes = [line.words];
}

module.exports = { speakAsRecorded };
