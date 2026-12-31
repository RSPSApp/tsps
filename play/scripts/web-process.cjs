"use strict";
// Runs the website under the supervisor (working directory: client/), and ends with it.
const path = require("node:path");
const { pathToFileURL } = require("node:url");

process.on("disconnect", () => process.exit(0));
void import(pathToFileURL(path.resolve("scripts/serve-build.mjs")));
