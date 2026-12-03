// The TSPS importer accepts exactly a manifest and a single JavaScript entry.
// Bundle authoring assets inside that entry; no source patching on installation.
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { findRoot } from './root.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = findRoot(), require = createRequire(path.join(root, 'server/package.json'));
const AdmZip = require('adm-zip');
export function authoringZip() {
    const files = {};
    for (const name of ['root.mjs', 'start.cjs', 'server.ts', 'cache.ts', 'gear-agent.mjs', 'gear-guide.mjs', 'gear-observation.mjs', 'gear-mcp.cjs', 'npc-agent.mjs', 'npc-guide.mjs', 'npc-mcp.cjs', 'npc-plan.mjs', 'npc-transport.mjs', 'animation-api.ts', 'animation-agent.mjs', 'animation-mcp.cjs', 'animation-observation.mjs', 'animation-transport.mjs', 'animation-playtest.ts', 'animation-store.mjs', 'animation-export.mjs', 'runtime.animation.cjs', 'store.mjs', 'export.mjs', 'quest-api.ts', 'quest-agent.mjs', 'quest-observation.mjs', 'quest-mcp.cjs', 'quest-store.mjs', 'quest-export.mjs', 'runtime.quest.cjs', 'runtime.quest-author.cjs', 'runtime.cjs', 'runtime.gear-set.cjs', 'runtime.effects.cjs', 'runtime.attack.cjs', ...['public', 'shared'].flatMap(dir => fs.readdirSync(path.join(here, dir)).filter(name => /\.(mjs|html|css)$/.test(name)).map(name => dir + '/' + name))])
        files[name] = fs.readFileSync(path.join(here, name), 'utf8');
    files['shared/gear-visuals.mjs']=fs.readFileSync(path.join(root,'client/custom/items/GearVisualMath.mjs'),'utf8');
    const runtimeBytes=Buffer.from(JSON.stringify(files));if(runtimeBytes.length>8*1024*1024)throw new Error('Creator runtime exceeds its bounded 8 MiB installation budget.');
    const payload = gzipSync(runtimeBytes, { level: 9 }).toString('base64');
    const bridge=fs.readFileSync(path.join(root,'server/plugins/tools/content-builders/QuestWorkbench.ContentBuilders.js'),'utf8');
    const animationMcp=fs.readFileSync(path.join(here,'animation-mcp.cjs'),'utf8');
    const gearMcp=fs.readFileSync(path.join(here,'gear-mcp.cjs'),'utf8');
    const questMcp=fs.readFileSync(path.join(here,'quest-mcp.cjs'),'utf8');
    const npcMcp=fs.readFileSync(path.join(here,'npc-mcp.cjs'),'utf8');
    const animationBridge=fs.readFileSync(path.join(root,'server/plugins/tools/content-builders/AnimationWorkbench.ContentBuilders.js'),'utf8');
    const embed = source => `(()=>{const module={exports:{}};${source}
return module.exports;})()`;
    const values = {
        PAYLOAD: `'${payload}'`,
        QUEST_MCP: embed(questMcp),
        GEAR_MCP: embed(gearMcp),
        NPC_MCP: embed(npcMcp),
        ANIMATION_MCP: embed(animationMcp),
        ANIMATION_WORKBENCH: embed(animationBridge),
        QUEST_WORKBENCH: embed(bridge),
    };
    const notice = `/*\n${fs.readFileSync(path.join(root, 'LICENSE'), 'utf8')}\n*/\n`;
    const source = notice + fs.readFileSync(path.join(root, 'server/plugins/tools/content-builders/ContentBuilders.entry.js'), 'utf8')
        .replace(/^const (PAYLOAD|QUEST_MCP|GEAR_MCP|NPC_MCP|ANIMATION_MCP|ANIMATION_WORKBENCH|QUEST_WORKBENCH) = null;$/gm,
            (_, name) => `const ${name} = ${values[name]};`);
    if (Buffer.byteLength(source) > 1024 * 1024)
        throw new Error('Creator exceeds TSPS plugin size limit.');
    const manifest = { category: '@ Ghost Plugins @', format: 1, id: 'content-builders', name: 'ContentBuilders', version: '2.3.0', description: 'Build and export custom gear, NPCs, quests and animations. Requires the TSPS Creation Suite runtime.' };
    const zip = new AdmZip();
    zip.addFile('plugin.json', Buffer.from(JSON.stringify(manifest, null, 2)));
    zip.addFile('ContentBuilders.plugin.js', Buffer.from(source));
    return zip.toBuffer();
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const destination = path.resolve(process.argv[2] ?? path.join(here, 'release/content-builders-2.3.0.zip'));
    const zip = authoringZip();
    const { readPluginZip } = require(path.join(root, 'server/plugins/tools/worldadmin/PluginZip.WorldAdmin.js'));
    readPluginZip(zip);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, zip);
    console.log(`${destination} (${zip.length} bytes)`);
}
