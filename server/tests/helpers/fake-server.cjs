"use strict";

// A script's fake `sdk` in a test: the reads a script takes, as methods of sdk itself (what a real
// sdk has). Spread it into the fake.
module.exports = (reads) => ({ ...reads, botServer: reads });
