"use strict";
// One Setup, Update or Play at a time for each folder. A local socket that nobody answers once its process is
// gone, however that ended, so a power cut or a closed window can't leave the folder locked.
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { PlayerError } = require("./report.cjs");

const answered = address => new Promise(resolve => {
  const socket = net.connect(address, () => { socket.destroy(); resolve(true); });
  socket.once("error", () => resolve(false));
});

async function takeLock(root) {
  const name = crypto.createHash("sha256").update(path.resolve(root).toLowerCase()).digest("hex").slice(0, 16);
  const address = process.platform === "win32" ? `\\\\.\\pipe\\tsps-${name}` : path.join(os.tmpdir(), `tsps-${name}.sock`);
  // Windows removes a pipe with its process. Elsewhere the file stays, so remove one that nobody answers.
  if (process.platform !== "win32" && fs.existsSync(address) && !await answered(address)) fs.rmSync(address, { force: true });
  const server = net.createServer(socket => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once("error", () => reject(new PlayerError("Setup, Update or Play is already running for this folder.", { fix: "Wait for its window to finish." })));
    server.listen(address, resolve);
  });
  server.unref();
  return () => new Promise(resolve => server.close(resolve));
}

module.exports = { takeLock };
