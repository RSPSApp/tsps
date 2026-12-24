"use strict";

// The parser: the TypeScript package that main already installs, from the server or the client. Loaded only when an addin has
// code to combine, because it takes a moment to load.

const path = require("node:path");

let loaded = null;

module.exports = function typescript() {
  if (loaded) return loaded;
  const root = path.resolve(__dirname, "../..");
  for (const folder of ["server", "client"]) {
    try {
      return loaded = require(require.resolve("typescript", { paths: [path.join(root, folder)] }));
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND") throw error;
    }
  }
  throw new Error("Addins with code need the typescript package. Run yarn install in server/ (or client/).");
};
