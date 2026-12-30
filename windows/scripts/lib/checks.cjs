"use strict";
// What must be true of the PC and folder before Setup downloads anything.
const FREE_GB = 5; // A full install with both extras measured 3.5 GB.

function checkPc({ platform, arch, build, freeBytes, root }) {
  const errors = [];
  const warnings = [];
  if (platform !== "win32" || build < 19045) errors.push("TSPS needs Windows 10 (version 22H2) or Windows 11. Run Windows Update, then try again.");
  if (arch !== "x64") errors.push("TSPS needs 64-bit Windows on an Intel or AMD processor.");
  if (freeBytes < FREE_GB * 2 ** 30) errors.push(`TSPS needs ${FREE_GB} GB of free space on this drive. There is ${Math.floor(freeBytes / 2 ** 30)} GB.`);
  if (/[\\/]OneDrive/i.test(root)) warnings.push("This folder is inside OneDrive, which can lock files while the game uses them. It is better to move it, for example to C:\\Games\\tsps.");
  else if (root.length > 100) warnings.push("This folder's path is very long, which can stop parts of the game from building. It is better to move it, for example to C:\\Games\\tsps.");
  return { errors, warnings };
}

module.exports = { checkPc };
