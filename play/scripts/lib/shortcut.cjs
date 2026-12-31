"use strict";
// The way back to the game after Setup: a Desktop shortcut on Windows and Mac, an apps menu entry on Linux.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { exec } = require("./exec.cjs");

/** Values go through the environment, so no folder name needs quoting. */
function windowsShortcut(root) {
  const script = "$l=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Play TSPS.lnk'));"
    + "$l.TargetPath=$env:TSPS_PLAY;$l.WorkingDirectory=Split-Path $env:TSPS_PLAY;$l.Save()";
  return exec(path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"), ["-NoProfile", "-Command", script],
    { env: { ...process.env, TSPS_PLAY: path.join(root, "play", "windows", "Play.cmd") }, timeoutMs: 30000 });
}

/** One argument of a .desktop Exec line: quoted for the Exec rules, then for the file's own, with % doubled. */
const execArgument = text => `"${text.replace(/["`$\\]/g, "\\$&")}"`.replaceAll("\\", "\\\\").replaceAll("%", "%%");

/** Play, with the other files behind a right-click. */
function desktopEntry(root) {
  const line = name => `Exec=env TSPS_WAIT=1 sh ${execArgument(path.join(root, "play", "linux", `${name}.sh`))}\nTerminal=true`;
  const actions = { Stop: "Stop and save", Update: "Update", "World-Settings": "World settings" };
  return ["[Desktop Entry]", "Type=Application", "Name=Play TSPS", "Comment=Your own RuneScape world", "Categories=Game;", line("Play"), `Actions=${Object.keys(actions).join(";")};`,
    ...Object.entries(actions).map(([name, label]) => `\n[Desktop Action ${name}]\nName=${label}\n${line(name).split("\n")[0]}`), ""].join("\n");
}

/** A script of its own, not a link: the file it starts finds the game from where it is. */
const macShortcut = root => `#!/bin/sh\nexec sh '${path.join(root, "play", "mac", "Play.command").replaceAll("'", "'\\''")}'\n`;

async function shortcut(root, { platform = process.platform, home = os.homedir(), env = process.env } = {}) {
  if (platform === "win32") return windowsShortcut(root);
  if (platform === "darwin") return fs.writeFileSync(path.join(home, "Desktop", "Play TSPS.command"), macShortcut(root), { mode: 0o755 });
  const folder = path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "applications");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "tsps.desktop"), desktopEntry(root));
}

module.exports = { shortcut, desktopEntry, macShortcut };
