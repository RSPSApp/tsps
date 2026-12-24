// Run after `yarn build`: node --test tests/tourist-trap-exits-camp.test.cjs
//
// The Tourist Trap's arrests, the way out of the cell, and Ana refused a way out: every way out of every step of them
// (tourist-trap-exits.cjs), over real packets with every plugin loaded.
require("./tourist-trap-exits.cjs").leaveEverywhere("camp");
