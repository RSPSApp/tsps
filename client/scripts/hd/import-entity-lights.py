"""Import RLHD entity light definitions. Run with a local RLHD checkout."""

import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

source = Path(sys.argv[1])
scene = source / 'src/main/resources/rs117/hd/scene'
target = Path(__file__).resolve().parents[2] / 'game/plugins/hd/hdEntityLightData.json'
values = json.loads(re.sub(r'^//[^\n]*\n', '', (scene / 'gamevals.json').read_text()))
source_lights = json.loads((scene / 'lights.json').read_text())


def ids(raw_ids, registry):
    return [item if isinstance(item, int) else values[registry][item] for item in raw_ids]


def linear(value):
    srgb = min(255, max(0, value)) / 255
    return round(srgb / 12.92 if srgb <= 0.04045 else ((srgb + 0.055) / 1.055) ** 2.4, 7)


def rgb(value):
    if isinstance(value, str):
        value = [int(value[offset:offset + 2], 16) for offset in (1, 3, 5)]
    return [linear(channel) for channel in value[:3]]


categories = {'npcIds': ('npcs', 'npc'), 'graphicsObjectIds': ('spotanims', 'spotanim'),
              'projectileIds': ('spotanims', 'projectile')}
index = {name: defaultdict(list) for _, name in categories.values()}
lights = []
skipped = 0
for row in source_lights:
    sources = [(key, registry, name) for key, (registry, name) in categories.items() if row.get(key)]
    if not sources:
        continue
    if any(row.get(key) for key in ('areas', 'excludeAreas', 'outdoorLighting', 'nightMultiplier', 'schedule')):
        skipped += 1
        continue
    light = {
        'alignment': row.get('alignment', 'CUSTOM' if row.get('offset') else 'CENTER'),
        'height': row.get('height', 0),
        'radius': row['radius'],
        'strength': row['strength'],
        'color': rgb(row['color']),
        'type': row.get('type') or 'STATIC',
        'duration': row.get('duration', 0),
        'range': row.get('range', 0),
        'fadeInDuration': row.get('fadeInDuration', 50),
    }
    for key in ('offset', 'spawnDelay', 'fadeOutDuration', 'despawnDelay', 'fixedDespawnTime',
                'visibleFromOtherPlanes', 'waitForAnimation'):
        if row.get(key):
            light[key] = row[key]
    for key in ('animationIds', 'excludeAnimationIds'):
        if row.get(key):
            light[key] = ids(row[key], 'anims')
    for key, registry, name in sources:
        for entity_id in dict.fromkeys(ids(row[key], registry)):
            index[name][entity_id].append(len(lights))
    lights.append(light)

thralls = sorted({entity_id for name, entity_id in values['npcs'].items()
                  if name.startswith(('ARCEUUS_THRALL_', 'THRALL_IMP_'))})
revision = sys.argv[2] if len(sys.argv) > 2 else subprocess.check_output(
    ['git', '-C', str(source), 'rev-parse', 'HEAD'], text=True).strip()
payload = {'upstreamRevision': revision, 'skippedConditionalLights': skipped,
           'lights': lights, **index, 'thralls': thralls}
target.write_text(json.dumps(payload, separators=(',', ':')) + '\n')
print(f'Imported {len(lights)} lights for {sum(len(value) for value in index.values())} entity IDs')
