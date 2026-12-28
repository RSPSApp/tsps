const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const { randomUUID } = require("node:crypto");
const { ensureDirectory, syncDirectory } = require("./SyncDirectory");
const { promisify } = require("util");
const { isBrowserHost } = require("./IndexedDbPersistenceHandoff");
const { RecoveryHolds, describeSave, hashOf, refusedSaves, withChanges, writeRefused } = require("./RecoveryFile");
const { markInUse } = require("./SavesInUse");
const { PrayerData } = require("../../src/main/typescript/elvarg/game/content/PrayerHandler");
const { Skills } = require("../../src/main/typescript/elvarg/game/content/skill/SkillManager");
const { PlayerPersistence } = require("../../src/main/typescript/elvarg/game/entity/impl/player/persistence/PlayerPersistence");
const { MAIN_PROFILE, profileStorageKey, SaveLinks } = PlayerPersistence;
const { PlayerSave } = require("../../src/main/typescript/elvarg/game/entity/impl/player/persistence/PlayerSave");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { MagicSpellbook } = require("../../src/main/typescript/elvarg/game/model/MagicSpellbook");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { SkullType } = require("../../src/main/typescript/elvarg/game/model/SkullType");
const { DonatorRights } = require("../../src/main/typescript/elvarg/game/model/rights/DonatorRights");
const { PlayerRights } = require("../../src/main/typescript/elvarg/game/model/rights/PlayerRights");
const { Misc } = require("../../src/main/typescript/elvarg/util/Misc");

const openAsync = promisify(fs.open);
const writeFileAsync = promisify(fs.writeFile);
const fsyncAsync = promisify(fs.fsync);
const closeAsync = promisify(fs.close);

function isIgnorableFsyncError(error) {
  const code = error?.code;
  if (code === "ENOSYS" || code === "ENOTSUP" || code === "ERR_NOT_IMPLEMENTED") {
    return true;
  }
  const message = String(error?.message ?? "");
  return message.includes("Method not implemented");
}

async function fsyncDirectorySafeAsync(directoryPath) {
  let dirFd = null;
  try {
    dirFd = await openAsync(directoryPath, "r");
    await fsyncAsync(dirFd);
  } catch (error) {
    if (!isIgnorableFsyncError(error)) {
      // Directory fsync is best-effort and can be unsupported on some platforms/filesystems.
    }
  } finally {
    if (dirFd !== null) {
      try {
        await closeAsync(dirFd);
      } catch (_error) {
        // no-op
      }
    }
  }
}

async function fsyncFileSafeAsync(fd) {
  try {
    await fsyncAsync(fd);
  } catch (error) {
    if (!isIgnorableFsyncError(error)) {
      throw error;
    }
  }
}

async function writeFileAtomicallyAsync(filePath, content) {
  const directory = path.dirname(filePath);
  const tempFilePath = path.join(
    directory,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${Math.floor(Math.random() * 1_000_000)}.tmp`
  );
  let tempFd = null;
  try {
    try {
      tempFd = await openAsync(tempFilePath, "w");
      await writeFileAsync(tempFd, content, "utf8");
      await fsyncFileSafeAsync(tempFd);
    } finally {
      if (tempFd !== null) {
        try {
          await closeAsync(tempFd);
        } catch (_error) {
          // no-op
        }
      }
    }
    await fsp.rename(tempFilePath, filePath);
  } catch (error) {
    // Best effort: the write's own error is the one to report.
    await fsp.rm(tempFilePath, { force: true }).catch(() => undefined);
    throw error;
  }
  await fsyncDirectorySafeAsync(directory);
}

class JsonPlayerPersistence extends PlayerPersistence {
  /** The profile helpers, for the IndexedDb subclass. */
  static PROFILES = { MAIN_PROFILE: PlayerPersistence.MAIN_PROFILE, profileStorageKey: PlayerPersistence.profileStorageKey };
  static SAVE_DIRECTORY = path.join(
    process.cwd(),
    "data",
    "saves",
    "characters"
  );

  constructor() {
    super();
    this.prayerByConfig = new Map();
    this.pendingSerializedSaves = new Map();
    /** The newest state of a character whose write the disk failed: file -> { sequence, serialized, username }. Loads read it; a shutdown writes it again. */
    this.unstored = new Map();
    this.failedWrites = new Map();
    this.uncertainCheckpoints = new Set();
    this.links = new SaveLinks();
    this.pendingWriteChain = Promise.resolve();
    this.nextWriteSequence = 0;
    for (const prayer of PrayerData.values()) {
      this.prayerByConfig.set(prayer.configId, prayer);
    }
  }

  load(username, profile = MAIN_PROFILE) {
    const filePath = this.resolveFilePath(username, profile);
    this.assertCheckpointDurable(filePath);
    const serialized = this.storedText(filePath);
    if (serialized === null) return null;
    return this.hydratePlayerSave(JSON.parse(serialized, this.reviver.bind(this)));
  }

  save(player, reason = "save") {
    this.saveTogether([player], reason);
  }

  /**
   * Every save is made and checked before any is written, so a refused one leaves all of them as they were. The
   * files are still written one after another: a crash or a disk error in between can leave only the first.
   * Players linked with them (SaveLinks) are written first; one of those whose save is refused is left out.
   */
  saveTogether(players, reason = "save") {
    this.saveJoinedFirst(players);
    const asked = this.savable(players, reason);
    if (asked.length === 0) return;
    const make = (player) => ({ player, serialized: this.serialize(PlayerSave.fromPlayer(player), player.getUsername()) });
    const saves = asked.map((player) => {
      try {
        return make(player);
      } catch (error) {
        this.noteRefused(player, error);
        this.links.drop(player);
        throw error;
      }
    });
    const linked = this.linkedWith(asked).filter((player) => !player.hasLeftWorld?.());
    const along = linked.flatMap((player) => {
      try {
        return [make(player)];
      } catch (error) {
        this.noteRefused(player, error);
        console.error(`[persistence] Could not save ${player.getUsername()}, linked with a player being saved`, error);
        return [];
      }
    });
    for (const state of this.saveSent([...asked, ...linked]).values()) state.player = null;
    for (const { player, serialized } of [...along, ...saves]) {
      const username = player.getUsername();
      this.enqueueSerializedWrite(this.resolveFilePath(username, player.getProfile?.() ?? MAIN_PROFILE), serialized, username);
    }
  }

  /** The refused state is kept for a shutdown (RecoveryFile), until a later save of the player is written. */
  noteRefused(player, error) {
    const [username, profile] = [player.getUsername(), player.getProfile?.() ?? MAIN_PROFILE];
    let unsaved;
    try {
      unsaved = {
        key: this.saveKey(username, profile),
        ...describeSave(PlayerSave.fromPlayer(player), this.replacer.bind(this)),
      };
    } catch {
      // Nothing to write to a file: a shutdown is cancelled instead.
    }
    this.failedWrites.set(this.resolveFilePath(username, profile),
      Object.assign(new Error(error?.message ?? String(error)), { seq: ++this.nextWriteSequence, unsaved }));
  }

  async refusedAtShutdown() {
    this.settleRequests();
    // A character's own failed save is settled below; anything else ends it here.
    await this.flush().catch((error) => { if (![...this.failedWrites.values()].includes(error)) throw error; });
    await this.retryUnstored();
    return refusedSaves(this.failedWrites);
  }

  /** Once everything queued is done, writes the saves the disk failed again. */
  async retryUnstored() {
    await this.pendingWriteChain;
    for (const [filePath, { serialized, username, sequence }] of this.unstored) {
      this.enqueueSerializedWrite(filePath, serialized, username, { since: sequence });
    }
    await this.pendingWriteChain;
  }

  writeRecoveryFiles(refused) {
    return writeRefused(JsonPlayerPersistence.recoveryDirectory(), refused, {
      backend: "json", skillCount: SkillManager.AMOUNT_OF_SKILLS,
      storedText: (key) => this.storedText(path.join(JsonPlayerPersistence.SAVE_DIRECTORY, `${key.replace(":", path.sep)}.json`)),
    });
  }

  opened() {
    fs.mkdirSync(JsonPlayerPersistence.SAVE_DIRECTORY, { recursive: true });
    markInUse(JsonPlayerPersistence.SAVE_DIRECTORY);
    this.recoveryHolds = new RecoveryHolds(JsonPlayerPersistence.recoveryDirectory(), "json");
  }

  heldFromLogin(username, profile = MAIN_PROFILE, { log = false } = {}) {
    const key = this.saveKey(username, profile);
    const held = (this.recoveryHolds?.of(key).length ?? 0) > 0;
    if (held && log) this.recoveryHolds.logRefused(key);
    return held;
  }

  heldPassword(username, profile) {
    return this.recoveryHolds?.passwordOf(this.saveKey(username, profile)) ?? null;
  }

  savedText(username, profile) {
    return this.storedText(this.resolveFilePath(username, profile));
  }

  followHeld(username, profile, update, { before, after, stored }) {
    const plain = (save) => JSON.parse(JSON.stringify(save, this.replacer.bind(this)));
    const change = (raw) => {
      const save = this.hydratePlayerSave(JSON.parse(JSON.stringify(raw), this.reviver.bind(this)));
      const was = plain(save);
      update(save);
      return withChanges(raw, was, plain(save));
    };
    return this.recoveryHolds.follow(this.saveKey(username, profile), { stored, before, after, change });
  }

  static recoveryDirectory() {
    return path.join(path.dirname(JsonPlayerPersistence.SAVE_DIRECTORY), "recovery");
  }

  /** The newest save: one still queued, else one the disk failed, else the file. */
  storedText(filePath) {
    return (this.pendingSerializedSaves.get(filePath) ?? this.unstored.get(filePath))?.serialized ?? (fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : null);
  }

  checkSave(player) {
    this.serialize(PlayerSave.fromPlayer(player), player.getUsername());
  }

  serialize(save, username) {
    const serialized = JSON.stringify(save, this.replacer.bind(this), 2);
    this.validateSerializedSave(serialized, username);
    return serialized;
  }

  saveOffline(username, save, _reason, profile = MAIN_PROFILE) {
    const serialized = this.serialize(save, username);
    const filePath = this.resolveFilePath(username, profile);
    // The unsaved state follows on from the save as it is before this update.
    const unsaved = this.failedWrites.get(filePath)?.unsaved;
    if (unsaved && unsaved.base === undefined) unsaved.base = hashOf(this.storedText(filePath) ?? "");
    this.enqueueSerializedWrite(filePath, serialized, username, { offline: true });
  }

  writeCheckpoint(username, save, _reason, profile) {
    const filePath = this.resolveFilePath(username, profile);
    this.assertCheckpointDurable(filePath);
    if (this.pendingSerializedSaves.has(filePath) || this.unstored.has(filePath) || this.failedWrites.has(filePath)) {
      throw new Error("An earlier save for this character is pending or failed.");
    }
    const serialized = this.serialize(save, username);
    const directory = path.dirname(filePath);
    ensureDirectory(directory);
    const temporary = filePath + "." + randomUUID() + ".tmp";
    try {
      const fd = fs.openSync(temporary, "wx", 0o600);
      try {
        fs.writeFileSync(fd, serialized, "utf8");
        try { fs.fsyncSync(fd); } catch (error) { if (!isIgnorableFsyncError(error)) throw error; }
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(temporary, filePath);
      try {
        syncDirectory(directory);
      } catch (error) {
        // A visible rename is not a durable commit. Do not load its receipt
        // or perform a second checkpoint from an earlier live snapshot.
        this.uncertainCheckpoints.add(filePath);
        throw error;
      }
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }

  assertCheckpointDurable(filePath) {
    if (this.uncertainCheckpoints.has(filePath)) {
      throw new Error("Character save durability is uncertain. Reopen the persistence backend before using it again.");
    }
  }

  exists(username, profile = MAIN_PROFILE) {
    const filePath = this.resolveFilePath(username, profile);
    return this.pendingSerializedSaves.has(filePath) || this.unstored.has(filePath) || fs.existsSync(filePath);
  }

  async delete(username, profile = MAIN_PROFILE) {
    const filePath = this.resolveFilePath(username, profile);
    this.pendingSerializedSaves.delete(filePath);
    this.failedWrites.delete(filePath);
    await this.pendingWriteChain.catch(() => undefined);
    this.failedWrites.delete(filePath);
    this.unstored.delete(filePath);
    fs.rmSync(filePath, { force: true });
    this.recoveryHolds?.dismissAll(this.saveKey(username, profile));
  }

  /** The save's key, as in a recovery file: the normalised name, prefixed for any profile but the main one. */
  saveKey(username, profile = MAIN_PROFILE) {
    return profileStorageKey(this.normalizeUsername(username), profile);
  }

  async writeDone(username, profile = MAIN_PROFILE) {
    const filePath = this.resolveFilePath(username, profile);
    let waiting = this.pendingSerializedSaves.get(filePath);
    if (!waiting && this.failedWrites.has(filePath)) throw this.failedWrites.get(filePath);
    // One replaced by a newer save while queued isn't written itself: the newer one counts.
    while (waiting) {
      await waiting.written;
      const newer = this.pendingSerializedSaves.get(filePath);
      if (waiting.error && !newer) throw waiting.error;
      waiting = newer;
    }
  }

  async flush(player) {
    await super.flush(player);
    if (player) return this.writeDone(player.getUsername(), player.getProfile?.() ?? MAIN_PROFILE);
    await this.pendingWriteChain.catch(() => undefined);
    if (this.failedWrites.size > 0) {
      throw this.failedWrites.values().next().value;
    }
  }

  /** The main profile's file sits in the characters directory; another profile's in a subdirectory named after it (`league/<name>.json`). */
  resolveFilePath(username, profile = MAIN_PROFILE) {
    const normalized = this.normalizeUsername(username);
    return profile === MAIN_PROFILE
      ? path.join(JsonPlayerPersistence.SAVE_DIRECTORY, `${normalized}.json`)
      : path.join(JsonPlayerPersistence.SAVE_DIRECTORY, profile, `${normalized}.json`);
  }

  normalizeUsername(username) {
    const formatted = Misc.formatPlayerName((username ?? "").trim().toLowerCase());
    const safe = formatted
      .replace(/[^a-z0-9]/gi, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
    return safe.length > 0 ? safe.toLowerCase() : "player";
  }

  /** `since` is the number of the write this one repeats. */
  enqueueSerializedWrite(filePath, serialized, username, { offline = false, since } = {}) {
    const sequence = ++this.nextWriteSequence;
    since ??= sequence;
    // Neither an older write nor an offline update settles what the player has unsaved. A failed update is its caller's.
    const settle = (error) => {
      if (this.pendingSerializedSaves.get(filePath)?.sequence === sequence) this.pendingSerializedSaves.delete(filePath);
      if (!(this.unstored.get(filePath)?.sequence > since)) {
        if (!error) this.unstored.delete(filePath);
        else if (!offline) this.unstored.set(filePath, { sequence: since, serialized, username });
      }
      const failed = this.failedWrites.get(filePath);
      if (failed?.seq > since || (offline && (error || failed?.unsaved))) return;
      if (error) this.failedWrites.set(filePath, Object.assign(error, { seq: since }));
      else this.failedWrites.delete(filePath);
    };
    const waiting = { sequence, serialized };
    this.pendingSerializedSaves.set(filePath, waiting);
    this.pendingWriteChain = waiting.written = this.pendingWriteChain
      .catch(() => undefined)
      .then(async () => {
        // Deleted (or replaced by a newer write) while queued: don't put the file back.
        if (this.pendingSerializedSaves.get(filePath)?.sequence !== sequence) return;
        try {
          await fsp.mkdir(path.dirname(filePath), { recursive: true });
          await writeFileAtomicallyAsync(filePath, serialized);
          settle();
        } catch (error) {
          waiting.error = error;
          settle(error);
          console.error(`[persistence] async save failed for ${username}`, error);
        }
      });
  }

  replacer(_key, value) {
    if (value instanceof Map) {
      return {
        __type: "Map",
        entries: Array.from(value.entries()),
      };
    }
    return value;
  }

  reviver(_key, value) {
    if (
      value &&
      typeof value === "object" &&
      value.__type === "Map" &&
      Array.isArray(value.entries)
    ) {
      return new Map(value.entries);
    }
    return value;
  }

  hydratePlayerSave(raw) {
    const parsed = raw && typeof raw === "object" ? raw : {};

    const save = Object.assign(
      new PlayerSave(),
      {
        passwordHashWithSalt: "",
        isDiscordLogin: false,
        cachedDiscordAccessToken: "",
        autoRetaliate: true,
        hasVengeance: false,
        lastVengeanceTimer: 0,
        specPercentage: 100,
        poisonDamage: 0,
        barrowsCrypt: 0,
        barrowsChests: 0,
        killedBrothers: [],
        gwdKills: [],
        poisonImmunityTimer: 0,
        fireImmunityTimer: 0,
        teleblockTimer: 0,
        skullTimer: 0,
        running: false,
        runEnergy: 100,
        inventory: [],
        equipment: [],
        appearance: [],
        friends: [],
        ignores: [],
        flags: [],
      },
      parsed
    );

    save.position = this.hydrateLocation(parsed.position);
    save.rights = this.hydrateRights(parsed.rights);
    save.donatorRights = this.hydrateDonatorRights(parsed.donatorRights);
    save.spellBook = this.hydrateSpellbook(parsed.spellBook);
    save.skullType = this.hydrateSkullType(parsed.skullType);
    save.inventory = this.hydrateItems(parsed.inventory, 28);
    save.equipment = this.hydrateItems(parsed.equipment, 14);
    save.fightType = PlayerSave.resolveSavedFightType(parsed.fightType, save.equipment);
    save.skills = this.hydrateSkills(parsed.skills);
    save.quickPrayers = this.hydrateQuickPrayers(parsed.quickPrayers);
    save.friends = this.hydrateRelationArray(parsed.friends, { max: 200 });
    save.ignores = this.hydrateRelationArray(parsed.ignores, { max: 100 });
    save.flags = this.hydrateFlags(parsed.flags);
    save.banks = this.hydrateBanks(parsed.banks);
    return save;
  }

  hydrateLocation(raw) {
    const value = raw && typeof raw === "object" ? raw : {};
    const x = this.toNumber(value.x, 3089);
    const y = this.toNumber(value.y, 3524);
    const z = this.toNumber(value.z ?? value.plane, 0);
    return new Location(x, y, z);
  }

  hydrateRights(raw) {
    const numericId = this.toNumber(raw, Number.NaN);
    if (!Number.isNaN(numericId)) {
      return PlayerRights.fromId(numericId);
    }
    const id = this.toNumber(raw?.id, Number.NaN);
    if (!Number.isNaN(id)) {
      return PlayerRights.fromId(id);
    }
    const spriteId = this.toNumber(raw?.spriteId, -1);
    return PlayerRights.fromSpriteId(spriteId);
  }

  hydrateDonatorRights(raw) {
    const numericId = this.toNumber(raw, Number.NaN);
    if (!Number.isNaN(numericId)) {
      return DonatorRights.fromId(numericId);
    }
    const id = this.toNumber(raw?.id, Number.NaN);
    if (!Number.isNaN(id)) {
      return DonatorRights.fromId(id);
    }
    const spriteId = this.toNumber(raw?.spriteId, -1);
    return DonatorRights.fromSpriteId(spriteId);
  }

  hydrateSpellbook(raw) {
    const interfaceId = this.toNumber(raw?.interfaceId, 1151);
    if (interfaceId === MagicSpellbook.ANCIENT.getInterfaceId()) {
      return MagicSpellbook.ANCIENT;
    }
    if (interfaceId === MagicSpellbook.LUNAR.getInterfaceId()) {
      return MagicSpellbook.LUNAR;
    }
    if (interfaceId === MagicSpellbook.ARCEUUS.getInterfaceId()) {
      return MagicSpellbook.ARCEUUS;
    }
    return MagicSpellbook.NORMAL;
  }

  hydrateSkullType(raw) {
    const iconId = this.toNumber(raw?.iconId, 0);
    return iconId === SkullType.RED_SKULL.getIconId()
      ? SkullType.RED_SKULL
      : SkullType.WHITE_SKULL;
  }

  hydrateSkills(raw) {
    const skills = this.defaultSkills();
    if (!raw || typeof raw !== "object") {
      return skills;
    }

    skills.level = this.mergeSkillArray(raw.level, skills.level);
    skills.maxLevel = this.mergeSkillArray(raw.maxLevel, skills.maxLevel);
    skills.experience = this.mergeSkillArray(raw.experience, skills.experience);
    return skills;
  }

  defaultSkills() {
    const skills = new Skills();
    const total = SkillManager.AMOUNT_OF_SKILLS;
    skills.level = new Array(total).fill(1);
    skills.maxLevel = new Array(total).fill(1);
    skills.experience = new Array(total).fill(0);
    const hp = Skill.HITPOINTS.getIndex();
    skills.level[hp] = 10;
    skills.maxLevel[hp] = 10;
    skills.experience[hp] = SkillManager.getExperienceForLevel(10);
    return skills;
  }

  hydrateQuickPrayers(raw) {
    const allPrayers = Array.from(PrayerData.values());
    if (!Array.isArray(raw)) {
      return Array.from({ length: allPrayers.length }, () => null);
    }
    const prayers = raw.map((entry) => this.resolvePrayer(entry));
    while (prayers.length < allPrayers.length) {
      prayers.push(null);
    }
    return prayers.slice(0, allPrayers.length);
  }

  resolvePrayer(raw) {
    if (raw == null) {
      return null;
    }

    const configId = this.toNumber(raw?.configId, Number.NaN);
    if (!Number.isNaN(configId)) {
      const prayer = this.prayerByConfig.get(configId);
      if (prayer) {
        return prayer;
      }
    }
    return null;
  }

  hydrateItems(raw, expectedLength) {
    const items = Array.isArray(raw)
      ? raw.map((entry) => this.hydrateItem(entry))
      : [];

    if (expectedLength == null) {
      return items;
    }

    if (items.length > expectedLength) {
      return items.slice(0, expectedLength);
    }
    while (items.length < expectedLength) {
      items.push(new Item(-1, 0));
    }
    return items;
  }

  hydrateItem(raw) {
    if (raw instanceof Item) {
      return raw;
    }
    const value = raw && typeof raw === "object" ? raw : {};
    const id = this.toNumber(value.id, -1);
    const amount = this.toNumber(value.amount, id > 0 ? 1 : 0);
    const meta =
      value.meta && typeof value.meta === "object" && !Array.isArray(value.meta)
        ? Item.migrateSavedMeta(Item.cloneMeta(value.meta))
        : null;
    return new Item(id, amount, meta);
  }

  hydrateBanks(raw) {
    const banks = new Map();
    for (const [key, value] of this.entriesFrom(raw)) {
      const index = this.toNumber(key, -1);
      if (index < 0) {
        continue;
      }
      banks.set(index, this.hydrateItems(value));
    }
    return banks;
  }

  entriesFrom(raw) {
    if (raw instanceof Map) {
      return Array.from(raw.entries());
    }
    if (Array.isArray(raw)) {
      return raw.filter((entry) => Array.isArray(entry) && entry.length === 2);
    }
    if (raw && typeof raw === "object") {
      return Object.entries(raw);
    }
    return [];
  }

  hydrateNumberArray(raw, options = {}) {
    if (!Array.isArray(raw)) {
      return [];
    }
    const max = Number.isInteger(options.max) ? options.max : Number.MAX_SAFE_INTEGER;
    const out = [];
    const seen = new Set();
    for (const value of raw) {
      const numeric = Number(value);
      if (!Number.isSafeInteger(numeric) || numeric <= 0 || seen.has(numeric)) {
        continue;
      }
      seen.add(numeric);
      out.push(numeric);
      if (out.length >= max) {
        break;
      }
    }
    return out;
  }

  hydrateRelationArray(raw, options = {}) {
    if (!Array.isArray(raw)) {
      return [];
    }
    const max = Number.isInteger(options.max) ? options.max : Number.MAX_SAFE_INTEGER;
    const out = [];
    const seen = new Set();
    for (const value of raw) {
      let normalized;
      try {
        const asBigInt =
          typeof value === "bigint"
            ? value
            : BigInt(String(value ?? "").trim());
        if (asBigInt <= 0n) {
          continue;
        }
        normalized = asBigInt.toString();
      } catch {
        continue;
      }
      if (seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      out.push(normalized);
      if (out.length >= max) {
        break;
      }
    }
    return out;
  }

  hydrateStringArray(raw) {
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.map((value) => String(value ?? ""));
  }

  hydrateFlags(raw) {
    const out = [];
    const seen = new Set();
    for (const value of this.hydrateStringArray(raw)) {
      const normalized = value.trim();
      if (!normalized || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      out.push(normalized);
    }
    return out;
  }

  mergeNumberArray(raw, fallback) {
    const output = fallback.slice();
    if (!Array.isArray(raw)) {
      return output;
    }
    const length = Math.min(raw.length, output.length);
    for (let index = 0; index < length; index++) {
      output[index] = this.toNumber(raw[index], output[index]);
    }
    return output;
  }

  mergeSkillArray(raw, fallback) {
    if (!Array.isArray(raw)) {
      return fallback.slice();
    }

    // Backward compatibility: older saves used skill button ids (e.g. 8655)
    // as array indices, producing very large sparse arrays.
    if (this.isLegacyButtonIndexedSkillArray(raw)) {
      const output = fallback.slice();
      for (const skill of Skill.values()) {
        output[skill.getIndex()] = this.toNumber(
          raw[skill.getButton()],
          output[skill.getIndex()]
        );
      }
      return output;
    }

    return this.mergeNumberArray(raw, fallback);
  }

  isLegacyButtonIndexedSkillArray(raw) {
    if (!Array.isArray(raw) || raw.length <= SkillManager.AMOUNT_OF_SKILLS) {
      return false;
    }
    return Skill.values().some((skill) => raw[skill.getButton()] != null);
  }

  toNumber(value, fallback) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === "string" && value.trim().length > 0) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
    return fallback;
  }

  validateSerializedSave(serialized, username) {
    let parsed;
    try {
      parsed = JSON.parse(serialized);
    } catch (error) {
      throw new Error(
        `Refusing to save invalid JSON for ${username}: ${error?.message ?? error}`
      );
    }

    const assertFiniteNumber = (value, pathLabel) => {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(
          `Refusing to save ${username}: ${pathLabel} must be a finite number`
        );
      }
    };

    const assertObject = (value, pathLabel) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`Refusing to save ${username}: ${pathLabel} must be an object`);
      }
    };

    const assertItemArray = (value, expectedLength, pathLabel) => {
      if (!Array.isArray(value) || value.length !== expectedLength) {
        throw new Error(
          `Refusing to save ${username}: ${pathLabel} must be an array of length ${expectedLength}`
        );
      }
      for (let i = 0; i < value.length; i++) {
        const entry = value[i];
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
          throw new Error(
            `Refusing to save ${username}: ${pathLabel}[${i}] must be an object`
          );
        }
        assertFiniteNumber(entry.id, `${pathLabel}[${i}].id`);
        assertFiniteNumber(entry.amount, `${pathLabel}[${i}].amount`);
      }
    };

    const assertNumericArray = (value, expectedLength, pathLabel) => {
      if (!Array.isArray(value) || value.length !== expectedLength) {
        throw new Error(
          `Refusing to save ${username}: ${pathLabel} must be an array of length ${expectedLength}`
        );
      }
      for (let i = 0; i < value.length; i++) {
        assertFiniteNumber(value[i], `${pathLabel}[${i}]`);
      }
    };

    assertObject(parsed, "root");
    assertObject(parsed.position, "position");
    assertFiniteNumber(parsed.position.x, "position.x");
    assertFiniteNumber(parsed.position.y, "position.y");
    assertFiniteNumber(parsed.position.z, "position.z");

    assertItemArray(parsed.inventory, 28, "inventory");
    assertItemArray(parsed.equipment, 14, "equipment");

    assertObject(parsed.skills, "skills");
    assertNumericArray(parsed.skills.level, SkillManager.AMOUNT_OF_SKILLS, "skills.level");
    assertNumericArray(parsed.skills.maxLevel, SkillManager.AMOUNT_OF_SKILLS, "skills.maxLevel");
    assertNumericArray(
      parsed.skills.experience,
      SkillManager.AMOUNT_OF_SKILLS,
      "skills.experience"
    );
  }
}

let SkillManager;

module.exports = {
  name: "JsonPlayerPersistence",
  description: "Saves each character as a JSON file under data/saves/characters. Skipped when the server runs inside a browser host.",
  register(api) {
    SkillManager = api.getSkillManager();
    if (isBrowserHost()) {
      return;
    }
    api.setPlayerPersistence(new JsonPlayerPersistence());
    api.log("registered", {
      saveDirectory: path.join("data", "saves", "characters"),
    });
  },
  JsonPlayerPersistence,
};
