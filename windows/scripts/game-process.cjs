"use strict";
// Runs the built server under the supervisor (working directory: server/). Windows has no signal that lets
// a process save before it ends, so Stop arrives as a message.
const path = require("node:path");
const { Server } = require(path.resolve("dist/Server.js"));

const save = () => Server.shutdown("Stop.cmd");
process.on("message", message => { if (message === "shutdown") save(); });
process.on("disconnect", save); // The supervisor is gone, and nobody else could stop this.
void Server.main(["1"]);
