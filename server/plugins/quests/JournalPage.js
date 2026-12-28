"use strict";
/**
 * Quest journal lines written the way the recordings read: "{" opens navy, "[" opens the dark red highlight and a leading "~"
 * strikes the line out. A quest using it sets journalAsSent, as each line already carries the colours live sends.
 */
const line = (text) => text
  .replace(/^~/, "<str>")
  .replace(/\{/g, "<col=000080>")
  .replace(/\[/g, "<col=800000>");
const page = (...texts) => texts.flat().map(line);

module.exports = { page };
