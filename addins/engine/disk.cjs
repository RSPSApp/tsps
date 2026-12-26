"use strict";

// The file functions as Node has them. server.cjs changes node:fs for everyone else; the engine itself always reads main's own files.

const fs = require("node:fs");

module.exports = { ...fs, promises: { ...fs.promises } };
