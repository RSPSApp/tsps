"use strict";
// What must be true of the computer and folder before Setup downloads anything.
const FREE_GB = 5; // A full install with both extras measured 3.6 GB.
const REPAIR_GB = 1; // A repair mostly writes over what is there.
const GIT = {
  darwin: 'Open Terminal, run "xcode-select --install", finish that installer, then run Setup again.',
  linux: "Install it with your package manager, for example: sudo apt install git (Ubuntu, Debian, Mint), sudo dnf install git (Fedora) or sudo pacman -S git (Arch, SteamOS). Then run Setup again.",
};

function checkPc({ platform, arch, build, freeBytes, root, git = true, installed = false }) {
  const errors = [];
  const warnings = [];
  if (platform === "win32") {
    if (build < 19045) errors.push("TSPS needs Windows 10 (version 22H2) or Windows 11. Run Windows Update, then try again.");
    if (arch !== "x64") errors.push("TSPS needs 64-bit Windows on an Intel or AMD processor.");
    if (/[\\/]OneDrive/i.test(root)) warnings.push("This folder is inside OneDrive, which can lock files while the game uses them. It is better to move it, for example to C:\\Games\\tsps.");
    else if (root.length > 100) warnings.push("This folder's path is very long, which can stop parts of the game from building. It is better to move it, for example to C:\\Games\\tsps.");
    // Windows' own limit for older programs. Letters of Western Europe work on most computers.
    if (/[^\x00-\xff]/.test(root)) warnings.push("This folder's path has letters that some programs on Windows can't read, which can stop Quest Helper and RuneLite from building. It is better to move it, for example to C:\\Games\\tsps.");
  } else if (!git) errors.push(`TSPS needs Git, and it isn't installed. ${GIT[platform] ?? GIT.linux}`);
  if (platform === "darwin" && /\/Library\/Mobile Documents\//.test(root)) warnings.push("This folder is inside iCloud Drive, which can move files away while the game uses them. It is better to move it to your home folder.");
  const needed = installed ? REPAIR_GB : FREE_GB;
  if (freeBytes < needed * 2 ** 30) errors.push(`TSPS needs ${needed} GB of free space on this drive. There is ${(Math.floor(freeBytes / 2 ** 30 * 10) / 10)} GB.`);
  return { errors, warnings };
}

module.exports = { checkPc };
