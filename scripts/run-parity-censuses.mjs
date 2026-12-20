import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function countCsvRows(filePath) {
  if (!existsSync(filePath)) return 0;
  const raw = readFileSync(filePath, 'utf8').trim();
  if (!raw) return 0;
  const lines = raw.split(/\r?\n/).filter(l => l.trim().length > 0);
  return Math.max(0, lines.length - 1);
}

function countFilesRecursive(dirPath, predicate) {
  if (!existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of readdirSync(dirPath)) {
    const full = path.join(dirPath, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      total += countFilesRecursive(full, predicate);
    } else if (!predicate || predicate(entry, full)) {
      total += 1;
    }
  }
  return total;
}

function roundPct(numerator, denominator) {
  if (!denominator) return 0;
  return Number(((numerator / denominator) * 100).toFixed(1));
}

function intersectCount(idSet, keysIterable) {
  let count = 0;
  for (const k of keysIterable) {
    if (idSet.has(k)) count += 1;
  }
  return count;
}

function createPathExistsChecker(repoRoot) {
  const dirCache = new Map();
  function listDir(dir) {
    if (!dirCache.has(dir)) {
      dirCache.set(dir, existsSync(dir) ? new Set(readdirSync(dir)) : null);
    }
    return dirCache.get(dir);
  }
  return function pathExistsExactCase(relPath) {
    if (typeof relPath !== 'string' || !relPath || relPath.includes('\\') || relPath.startsWith('/')) {
      return false;
    }
    const normalized = relPath.replace(/\/+$/, '');
    if (!normalized) return false;
    const segments = normalized.split('/');
    if (segments.includes('..') || segments.includes('') || segments.includes('.')) return false;
    let cur = repoRoot;
    for (const seg of segments) {
      const entries = listDir(cur);
      if (!entries || !entries.has(seg)) return false;
      cur = path.join(cur, seg);
    }
    const st = statSync(cur);
    return st.isFile() || st.isDirectory();
  };
}

export function buildCensusSummary(repoRoot) {
  const root = repoRoot ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const defsDir = path.join(root, 'server', 'data', 'definitions');
  const auditsDir = path.join(root, 'docs', 'audits');
  const targetTxtPath = path.join(root, 'server', 'target.txt');
  const progressPath = path.join(root, 'docs', 'progress', 'osrs-progress.json');

  const cacheTarget = existsSync(targetTxtPath) ? readFileSync(targetTxtPath, 'utf8').trim() : null;

  const rd = name => readJson(path.join(defsDir, name));

  // NPC & monster tables
  const npcSpawns = rd('npc-spawns.json');
  const numericSpawnEntries = npcSpawns.filter(s => Number.isInteger(s.id));
  const keyedSpawnEntries = npcSpawns.length - numericSpawnEntries.length;
  const uniqueSpawnIds = new Set(numericSpawnEntries.map(s => String(s.id)));
  const monstersObj = rd('monsters-complete.json');
  const monsterIds = new Set(Object.keys(monstersObj));
  const spawnedMonsterIds = new Set([...uniqueSpawnIds].filter(id => monsterIds.has(id)));

  const npcExaminesKeys = Object.keys(rd('npc-examines.json'));
  const npcDialogueIndexKeys = Object.keys(rd('npc-dialogue-index.json'));
  const npcDialoguesCount = Object.keys(rd('npc-dialogues.json')).length;
  const capturedAnimsKeys = Object.keys(rd('npc-captured-animations.json').npcs ?? {});
  const capturedDeathTicksKeys = Object.keys(rd('npc-captured-death-ticks.json').npcs ?? {});
  const capturedCombatSoundsKeys = Object.keys(rd('npc-combat-sounds.json').npcs ?? {});
  const capturedChatterKeys = Object.keys(rd('npc-captured-chatter.json').npcs ?? {});
  const capturedChatheadsKeys = Object.keys(rd('npc-captured-chatheads.json').npcs ?? {});
  const combatDefsKeys = Object.keys(rd('npc-combat-defs.json').npcs ?? {});
  const npcDrops = rd('npc-drops.json');
  const dropsNpcKeys = Object.keys(npcDrops.npcs ?? {});
  const dropsTablesCount = Object.keys(npcDrops.tables ?? {}).length;
  const combatXpBonusesKeys = Object.keys(rd('npc-combat-xp-bonuses.json').npcs ?? {});
  const maxHitsKeys = Object.keys(rd('npc-max-hits.json').npcs ?? {});
  const statusImmunitiesKeys = Object.keys(rd('npc-status-immunities.json').npcs ?? {});

  const npcs = {
    totalSpawnEntries: npcSpawns.length,
    keyedSpawnEntries,
    uniqueSpawnedNpcIds: uniqueSpawnIds.size,
    monstersCompleteCount: monsterIds.size,
    spawnedMonsterIds: spawnedMonsterIds.size,
    examines: {
      total: npcExaminesKeys.length,
      coveringSpawned: intersectCount(uniqueSpawnIds, npcExaminesKeys),
      coveringSpawnedPct: roundPct(intersectCount(uniqueSpawnIds, npcExaminesKeys), uniqueSpawnIds.size),
    },
    dialogueIndex: {
      total: npcDialogueIndexKeys.length,
      dialoguesByName: npcDialoguesCount,
      coveringSpawned: intersectCount(uniqueSpawnIds, npcDialogueIndexKeys),
      coveringSpawnedPct: roundPct(intersectCount(uniqueSpawnIds, npcDialogueIndexKeys), uniqueSpawnIds.size),
    },
    capturedAnimations: {
      total: capturedAnimsKeys.length,
      coveringMonsters: intersectCount(monsterIds, capturedAnimsKeys),
      coveringMonstersPct: roundPct(intersectCount(monsterIds, capturedAnimsKeys), monsterIds.size),
      coveringSpawnedMonsters: intersectCount(spawnedMonsterIds, capturedAnimsKeys),
      coveringSpawnedMonstersPct: roundPct(intersectCount(spawnedMonsterIds, capturedAnimsKeys), spawnedMonsterIds.size),
    },
    capturedDeathTicks: {
      total: capturedDeathTicksKeys.length,
      coveringMonsters: intersectCount(monsterIds, capturedDeathTicksKeys),
      coveringMonstersPct: roundPct(intersectCount(monsterIds, capturedDeathTicksKeys), monsterIds.size),
      coveringSpawnedMonsters: intersectCount(spawnedMonsterIds, capturedDeathTicksKeys),
      coveringSpawnedMonstersPct: roundPct(intersectCount(spawnedMonsterIds, capturedDeathTicksKeys), spawnedMonsterIds.size),
    },
    capturedCombatSounds: {
      total: capturedCombatSoundsKeys.length,
      coveringMonsters: intersectCount(monsterIds, capturedCombatSoundsKeys),
      coveringMonstersPct: roundPct(intersectCount(monsterIds, capturedCombatSoundsKeys), monsterIds.size),
      coveringSpawnedMonsters: intersectCount(spawnedMonsterIds, capturedCombatSoundsKeys),
      coveringSpawnedMonstersPct: roundPct(intersectCount(spawnedMonsterIds, capturedCombatSoundsKeys), spawnedMonsterIds.size),
    },
    capturedChatter: {
      total: capturedChatterKeys.length,
      coveringSpawned: intersectCount(uniqueSpawnIds, capturedChatterKeys),
      coveringSpawnedPct: roundPct(intersectCount(uniqueSpawnIds, capturedChatterKeys), uniqueSpawnIds.size),
    },
    capturedChatheads: {
      total: capturedChatheadsKeys.length,
      coveringSpawned: intersectCount(uniqueSpawnIds, capturedChatheadsKeys),
      coveringSpawnedPct: roundPct(intersectCount(uniqueSpawnIds, capturedChatheadsKeys), uniqueSpawnIds.size),
    },
    combatDefs: {
      total: combatDefsKeys.length,
      coveringMonsters: intersectCount(monsterIds, combatDefsKeys),
      coveringMonstersPct: roundPct(intersectCount(monsterIds, combatDefsKeys), monsterIds.size),
      coveringSpawnedMonsters: intersectCount(spawnedMonsterIds, combatDefsKeys),
      coveringSpawnedMonstersPct: roundPct(intersectCount(spawnedMonsterIds, combatDefsKeys), spawnedMonsterIds.size),
    },
    drops: {
      npcsTotal: dropsNpcKeys.length,
      tablesTotal: dropsTablesCount,
      coveringMonsters: intersectCount(monsterIds, dropsNpcKeys),
      coveringMonstersPct: roundPct(intersectCount(monsterIds, dropsNpcKeys), monsterIds.size),
      coveringSpawnedMonsters: intersectCount(spawnedMonsterIds, dropsNpcKeys),
      coveringSpawnedMonstersPct: roundPct(intersectCount(spawnedMonsterIds, dropsNpcKeys), spawnedMonsterIds.size),
    },
    combatXpBonusesTotal: combatXpBonusesKeys.length,
    maxHitsTotal: maxHitsKeys.length,
    statusImmunitiesTotal: statusImmunitiesKeys.length,
    auditCsvRowCounts: {
      npcWanderFindingsCsvRows: countCsvRows(path.join(auditsDir, 'npc-wander-findings.csv')),
    },
  };

  // Items & weapons
  const itemGameplay = rd('item-gameplay.json');
  const weaponStats = rd('weapon-stats.json');
  const itemCombatStyles = rd('item-combat-styles.json');
  const itemAlch = rd('item-alch.json');
  const itemTradeability = rd('item-player-tradeability.json');
  const equipSounds = rd('equipment-sounds.json');

  const itemsAndWeapons = {
    itemGameplayTotal: Array.isArray(itemGameplay) ? itemGameplay.length : 0,
    weaponStatsTotal: Object.keys(weaponStats).length,
    weaponInterfacesCount: Object.keys(itemCombatStyles.weaponInterfaces ?? {}).length,
    fightTypesCount: Object.keys(itemCombatStyles.fightTypes ?? {}).length,
    itemAlchTotal: Object.keys(itemAlch).length,
    itemPlayerTradeabilityRows: Array.isArray(itemTradeability.rows) ? itemTradeability.rows.length : 0,
    equipmentSoundWeaponTypes: Object.keys(equipSounds.weaponTypes ?? {}).length,
    equipmentSoundSlots: Object.keys(equipSounds.slots ?? {}).length,
    auditCsvRowCounts: {
      weaponCensusCsvRows: countCsvRows(path.join(auditsDir, 'weapon-census.csv')),
      weaponCensusFindingsCsvRows: countCsvRows(path.join(auditsDir, 'weapon-census-findings.csv')),
      weaponStanceUnverifiedCsvRows: countCsvRows(path.join(auditsDir, 'weapon-stance-unverified.csv')),
    },
  };

  // World, objects, shops, audio & UI
  const worldAndAudio = {
    objectExaminesTotal: Object.keys(rd('object-examines.json')).length,
    objectExamineOverridesTotal: Object.keys(rd('object-examine-overrides.json')).length,
    shopsTotal: rd('shops.json').length,
    customShopsTotal: rd('custom-shops.json').length,
    shopInventoriesTotal: Object.keys(rd('shop-inventories.json').inventories ?? {}).length,
    groundItemsTotal: rd('ground-items.json').length,
    musicAreasTotal: (rd('music-areas.json').areas ?? []).length,
    interfaceLayoutsTotal: Object.keys(rd('interface-layouts.json')).length,
  };

  // Inventory summary from docs/progress/osrs-progress.json
  const progress = readJson(progressPath);
  const pathExistsExactCase = createPathExistsChecker(root);
  let totalItems = 0;
  let parityTrackedItems = 0;
  let totalAspects = 0;
  let mainModeAspects = 0;
  let variantModeAspects = 0;
  let itemsWithStaleImplementedIn = 0;
  let staleImplementedInPathCount = 0;
  const byCategory = [];

  for (const cat of progress.categories) {
    const catStates = {
      unimplemented: 0,
      unverified: 0,
      'cache-verified': 0,
      'wiki-verified': 0,
      'rsprox-partial': 0,
      'rsprox-full': 0,
      'known-divergence': 0,
      stale: 0,
    };
    let catParityTracked = 0;
    let catMainAspects = 0;

    for (const item of cat.items) {
      totalItems += 1;
      const implFiles = Array.isArray(item.implementedIn) ? item.implementedIn : [];
      let itemMissing = 0;
      for (const rel of implFiles) {
        if (!pathExistsExactCase(rel)) {
          itemMissing += 1;
        }
      }
      if (itemMissing > 0) {
        itemsWithStaleImplementedIn += 1;
        staleImplementedInPathCount += itemMissing;
      }

      if (item.parity) {
        parityTrackedItems += 1;
        catParityTracked += 1;
        for (const aspect of item.parity.aspects ?? []) {
          totalAspects += 1;
          if (aspect.targetMode === item.parity.targetMode) {
            mainModeAspects += 1;
            catMainAspects += 1;
            if (Object.hasOwn(catStates, aspect.state)) {
              catStates[aspect.state] += 1;
            }
          } else {
            variantModeAspects += 1;
          }
        }
      }
    }

    byCategory.push({
      category: cat.name,
      items: cat.items.length,
      parityTracked: catParityTracked,
      mainModeAspects: catMainAspects,
      states: catStates,
    });
  }

  return {
    schemaVersion: 1,
    generatedBy: 'scripts/run-parity-censuses.mjs',
    cacheTarget,
    npcs,
    itemsAndWeapons,
    worldAndAudio,
    inventory: {
      totalCategories: progress.categories.length,
      totalItems,
      parityTrackedItems,
      totalAspects,
      mainModeAspects,
      variantModeAspects,
      itemsWithStaleImplementedIn,
      staleImplementedInPathCount,
      byCategory,
    },
  };
}

function main() {
  const knownFlags = new Set(['--dry-run', '--check']);
  for (const arg of process.argv.slice(2)) {
    if (!knownFlags.has(arg)) {
      console.error(`Unknown argument: ${arg}\nUsage: node scripts/run-parity-censuses.mjs [--dry-run] [--check]`);
      process.exit(2);
    }
  }
  const dryRun = process.argv.includes('--dry-run');
  const check = process.argv.includes('--check');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const outPath = path.join(root, 'docs', 'parity', 'censuses', 'summary.json');

  const summary = buildCensusSummary(root);
  const serialized = `${JSON.stringify(summary, null, 2)}\n`;

  if (dryRun) {
    console.log(serialized);
    return;
  }

  if (check) {
    if (!existsSync(outPath)) {
      console.error(`Missing census summary: ${outPath} (run: node scripts/run-parity-censuses.mjs)`);
      process.exit(1);
    }
    const existing = readFileSync(outPath, 'utf8');
    if (existing !== serialized) {
      console.error(`Census summary out of date: ${outPath} (run: node scripts/run-parity-censuses.mjs)`);
      process.exit(1);
    }
    console.log(`Census summary up to date (${summary.inventory.parityTrackedItems}/${summary.inventory.totalItems} items, cache ${summary.cacheTarget}).`);
    return;
  }

  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, serialized, 'utf8');
  console.log(
    `Generated ${outPath}: ${summary.npcs.uniqueSpawnedNpcIds} unique spawned NPCs, ${summary.itemsAndWeapons.itemGameplayTotal} items, ${summary.inventory.parityTrackedItems}/${summary.inventory.totalItems} parity-tracked items.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
