"use strict";

// Loaded before an addin's tests: the addins are on, as in the server that runs from server/dist.
require("./start.cjs").start({ compiled: true, log: { info() {}, warn() {}, error: console.error } });

// Plugins name main's TypeScript files; this finds the compiled ones, as in the server.
require("../../server/dist/Server.js").Server.installProductionPathResolver();
