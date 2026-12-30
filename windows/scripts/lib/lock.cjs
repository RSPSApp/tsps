"use strict";
// One Setup, Update or Play at a time for each folder. A named pipe, because Windows closes it with the
// process however that ends, so a power cut or a closed window can't leave the folder locked.
const crypto = require("node:crypto");
const net = require("node:net");
const path = require("node:path");
const { PlayerError } = require("./report.cjs");

async function takeLock(root) {
  const name = crypto.createHash("sha256").update(path.resolve(root).toLowerCase()).digest("hex").slice(0, 16);
  const server = net.createServer(socket => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once("error", () => reject(new PlayerError("Setup, Update or Play is already running for this folder.", { fix: "Wait for its window to finish." })));
    server.listen(process.platform === "win32" ? `\\\\.\\pipe\\tsps-windows-${name}` : `/tmp/tsps-windows-${name}`, resolve);
  });
  server.unref();
  return () => new Promise(resolve => server.close(resolve));
}

module.exports = { takeLock };
