const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
// The release builder replaces null with a compressed, self-contained source bundle.
const PAYLOAD = null;
const QUEST_WORKBENCH = null;
const QUEST_MCP = null;
const ANIMATION_WORKBENCH = null;
const ANIMATION_MCP = null;
const NPC_MCP = null;
const GEAR_MCP = null;
let animationWorkbench;
let questWorkbench;
let child, restartTimer, running = false, failures = 0;
const port = 3890 + Number(process.env.WT_SLOT || 0);
const editorEnabled=name=>(process.env.CONTENT_BUILDERS_EDITORS??'animation,quest').split(',').includes(name);
function ownTools() {
    return { tools: process.env.CACHE_EDITOR_ENABLED === '1' && process.env.BROWSER_HOST !== '1'
        ? [
            { id: 'npc-editor', label: 'NPC Creator', url: `http://localhost:${port}/embedded?view=npc`, aliases: [{ id: 'content-builders' }, { id: 'content-builders', view: 'npc' }] },
            { id: 'gear-editor', label: 'Gear Creator', url: `http://localhost:${port}/embedded?view=gear`, aliases: [{ id: 'content-builders', view: 'gear' }] },
            { id: 'animation-editor', label: 'Animation Creator', url: `http://localhost:${port}/embedded/animation` },
            { id: 'quest-editor', label: 'Quest Creator', url: `http://localhost:${port}/embedded/quest` },
        ].filter(tool=>tool.id!=='animation-editor'&&tool.id!=='quest-editor'||editorEnabled(tool.id==='animation-editor'?'animation':'quest')) : [] };
}
function contributeTools(event){event.tools.push(...ownTools().tools);}
function findRoot() {
    let root=process.env.TSPS_ROOT || __dirname;
    while(!fs.existsSync(path.join(root,'client/package.json')) || !fs.existsSync(path.join(root,'server/package.json'))) {
        const parent=path.dirname(root);if(parent===root)throw new Error('Creator requires a TSPS checkout with client and server dependencies.');root=parent;
    }
    return root;
}
function installRuntime() {
    const { gunzipSync }=require('node:zlib');
    const files=JSON.parse(gunzipSync(Buffer.from(PAYLOAD,'base64'),{maxOutputLength:8*1024*1024}).toString('utf8'));
    const runtime=path.join(__dirname,'data/runtime');
    for(const [name,source] of Object.entries(files)) {
        if(!/^(?:runtime\.(?:effects|gear-set|attack|animation|quest|quest-author)\.cjs)$|^(?:public|shared)\/[a-z-]+\.(?:mjs|html|css)$|^[a-z-]+\.(?:mjs|ts|cjs)$/.test(name))throw new Error('Invalid Creator runtime path.');
        const destination=path.join(runtime,name);fs.mkdirSync(path.dirname(destination),{recursive:true});
        if(!fs.existsSync(destination)||fs.readFileSync(destination,'utf8')!==source)fs.writeFileSync(destination,source);
    }
    return path.join(runtime,'start.cjs');
}
function shortcuts(event) {
    for (const { id, label } of ownTools().tools) {
        event.tools.push({ id, label, params: { cache: '1', tool: id } });
    }
}
const creatorOrigin = `http://127.0.0.1:${port}`;
const creatorUrlKeys = ['url', 'reviewUrl', 'workspaceUrl', 'agentUrl', 'previewUrl', 'downloadUrl'];
const toCreatorUrl = value => typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')
    ? creatorOrigin + value : value;
function qualifyCreatorLinks(result) {
    const qualify = row => {
        if (!row || typeof row !== 'object') return row;
        for (const key of creatorUrlKeys) if (Object.hasOwn(row, key)) row[key] = toCreatorUrl(row[key]);
        return row;
    };
    const metadata = result.structuredContent;
    if (!metadata) return result;
    const original = JSON.stringify(metadata);
    qualify(metadata);
    qualify(metadata.artifact);
    const updated = JSON.stringify(metadata);
    if (updated !== original) for (const block of result.content ?? []) {
        if (block.type !== 'text') continue;
        if (block.text === original) {
            block.text = updated;
            continue;
        }
        // Some previews have a concise text block and richer structured metadata.
        let details;
        try { details = JSON.parse(block.text); } catch { continue; }
        if (!details || typeof details !== 'object') continue;
        qualify(details);
        qualify(details.artifact);
        block.text = JSON.stringify(details);
    }
    return result;
}
function registerCreatorTools(server, kind, registerTools) {
    const call = async (tool, args) => {
        let response;
        try {
            response = await fetch(`${creatorOrigin}/api/${kind}-agent`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tool, arguments: args }),
                signal: AbortSignal.timeout(30000),
            });
        } catch (error) {
            const timedOut = error.name === 'TimeoutError';
            throw Object.assign(new Error(timedOut
                ? `The ${kind} Creator operation timed out. Inspect its saved revision before retrying a write.`
                : `The ${kind} Creator service is unavailable at ${creatorOrigin}. Start the local Creator service and retry.`),
            { code: timedOut ? 'CREATOR_TIMEOUT' : 'CREATOR_UNAVAILABLE' });
        }
        if (!response.ok) throw Object.assign(
            new Error(`The ${kind} Creator service returned HTTP ${response.status} at ${creatorOrigin}.`),
            { code: 'CREATOR_UNAVAILABLE' },
        );
        return qualifyCreatorLinks(await response.json());
    };
    const readArtifact = async ({ projectId, filename }) => {
        const response = await fetch(`${creatorOrigin}/api/${kind}-artifacts/${encodeURIComponent(projectId)}/${encodeURIComponent(filename)}`, {
            signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) throw new Error(`The ${kind} artifact is unavailable. Regenerate it from the saved revision.`);
        return {
            mimeType: response.headers.get('content-type') ?? 'application/octet-stream',
            blob: Buffer.from(await response.arrayBuffer()).toString('base64'),
        };
    };
    registerTools(server, call, readArtifact);
}
function registerAnimationMcp(event) {
    if (!editorEnabled('animation')) return;
    const contract = ANIMATION_MCP ?? require(path.join(findRoot(), 'tools/content-builders/animation-mcp.cjs'));
    registerCreatorTools(event.server, 'animation', contract.registerAnimationTools);
}
function registerQuestMcp(event) {
    if (!editorEnabled('quest')) return;
    const contract = QUEST_MCP ?? require(path.join(findRoot(), 'tools/content-builders/quest-mcp.cjs'));
    registerCreatorTools(event.server, 'quest', contract.registerQuestTools);
}
function registerGearMcp(event) {
    const contract = GEAR_MCP ?? require(path.join(findRoot(), 'tools/content-builders/gear-mcp.cjs'));
    registerCreatorTools(event.server, 'gear', contract.registerGearTools);
}
function registerNpcMcp(event) {
    const contract = NPC_MCP ?? require(path.join(findRoot(), 'tools/content-builders/npc-mcp.cjs'));
    registerCreatorTools(event.server, 'npc', contract.registerNpcTools);
}
function start(api) {
    if (running) return;
    if ((process.env.CACHE_EDITOR_ENABLED !== '1' && process.env.AGENT_MCP !== '1') || process.env.BROWSER_HOST === '1') return;
    running = true; failures = 0;
    if(api.core?.TransientClients){
        if(editorEnabled('quest'))try{questWorkbench=(QUEST_WORKBENCH??require('./QuestWorkbench.ContentBuilders'))(api);}catch(error){api.log?.('Quest playtest bridge unavailable',{error:error.message});}
        if(editorEnabled('animation'))try{animationWorkbench=(ANIMATION_WORKBENCH??require('./AnimationWorkbench.ContentBuilders'))(api);}catch(error){api.log?.('Animation playtest bridge unavailable',{error:error.message});}
    }
    launch(api);
}
function launch(api) {
    if (!running) return;
    const root=findRoot(),launcher=PAYLOAD?installRuntime():path.join(root,'tools/content-builders/start.cjs');
    const env={...process.env,TSPS_ROOT:root};
    if(questWorkbench){env.CONTENT_BUILDERS_QUEST_SOCKET=questWorkbench.socket;env.CONTENT_BUILDERS_QUEST_TOKEN=questWorkbench.token;}
    if(animationWorkbench){env.CONTENT_BUILDERS_ANIMATION_SOCKET=animationWorkbench.socket;env.CONTENT_BUILDERS_ANIMATION_TOKEN=animationWorkbench.token;}
    if(PAYLOAD)env.CONTENT_BUILDERS_PROJECTS=path.join(__dirname,'data/projects');
    const started = Date.now();
    const instance = child = spawn(process.execPath, [launcher, String(port)], { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] });
    instance.on('error', error => { reportError(error); recover(instance, api, started); });
    instance.on('exit', (code, signal) => { if (running) console.error(`[content-builders] local editor exited (${signal || code}). Retrying.`); recover(instance, api, started); });
    api.log?.('Creator starting', { port });
}
function reportError(error) { console.error('[content-builders]', error.message); }
function recover(instance, api, started) {
    if (child !== instance) return;
    child = undefined;
    if (!running) return;
    failures = Date.now() - started > 30000 ? 0 : failures + 1;
    restartTimer = setTimeout(() => { restartTimer = undefined; launch(api); }, Math.min(30000, 1000 * 2 ** Math.min(failures - 1, 5)));
    restartTimer.unref?.();
}
function stop() {
    questWorkbench?.stop();questWorkbench=undefined;
    animationWorkbench?.stop();animationWorkbench=undefined;
    running = false; clearTimeout(restartTimer); restartTimer = undefined;
    const instance = child; child = undefined; instance?.kill('SIGTERM');
}
function testNpc(e){questWorkbench?.dispatch('onNpcInteraction',e);}
function testObject(e){questWorkbench?.dispatch('onObjectInteraction',e);}
function testItemNpc(e){questWorkbench?.dispatch('onItemOnNpc',e);}
function testItemObject(e){questWorkbench?.dispatch('onItemOnObject',e);}
function testItem(e){questWorkbench?.dispatch('onItemAction',e);}
function testKill(e){questWorkbench?.dispatch('onNpcDeath',e);}
function testMove(e){questWorkbench?.dispatch('onPlayerLocationChange',e);}
function testLogin(e){questWorkbench?.dispatch('onPlayerLogin',e);}
function testMap(e){questWorkbench?.dispatch('onPlayerMapSquareChange',e);}
function testLogout(e){questWorkbench?.dispatch('onPlayerLogout',e);}
function testDisconnect(e){questWorkbench?.dispatch('onPlayerDisconnect',e);}
function testDeath(e){questWorkbench?.dispatch('onPlayerDeath',e);}
function testAcquired(e){questWorkbench?.dispatch('custom:inventory:acquired',e);}
function testProduced(e){questWorkbench?.dispatch('custom:skills:produced',e);}
function testEquipped(e){questWorkbench?.dispatch('custom:equipment:changed',e);}
function testCanEquip(e){questWorkbench?.dispatch('onCanEquip',e);}
function testClose(e){questWorkbench?.dispatch('custom:interface:close',e);}
function testKeepItem(e){questWorkbench?.dispatch('onShouldKeepItemOnDeath',e);}
module.exports = {
    name: 'ContentBuilders',
    category: '@ Ghost Plugins @',
    description: 'Creature, gear, animation and quest creation in the cache editor. Projects and exported plugins stay outside the OSRS cache.',
    dependsOn: ['CacheEditorCatalog'],
    register(api) {
        api.onCustomEvent('cache-editor:tools', contributeTools);
        api.onCustomEvent('agent-mcp:register',registerAnimationMcp);
        api.onCustomEvent('agent-mcp:register',registerNpcMcp);
        api.onCustomEvent('agent-mcp:register',registerGearMcp);
        api.onCustomEvent('agent-mcp:register',registerQuestMcp);
        api.onCustomEvent('WorldAdmin:tools', shortcuts);
        api.onServerStartup(start.bind(null, api));
        api.onServerShutdown(stop);
        api.onBeforeNpcInteraction?.(testNpc);
        api.onBeforeObjectInteraction?.(testObject);
        api.onItemOnNpc?.(testItemNpc);
        api.onItemOnObject?.(testItemObject);
        api.onItemAction?.(testItem);
        api.onNpcDeath?.(testKill);
        api.onPlayerLocationChange?.(testMove);
        api.onPlayerLogin?.(testLogin);
        api.onPlayerMapSquareChange?.(testMap);
        api.onPlayerLogout?.(testLogout);
        api.onPlayerDisconnect?.(testDisconnect);
        api.onPlayerDeath?.(testDeath);
        api.onCustomEvent('inventory:acquired',testAcquired);
        api.onCustomEvent('skills:produced',testProduced);
        api.onCustomEvent('interface:close',testClose);
        api.onCustomEvent('equipment:changed',testEquipped);
        api.onCanEquip?.(testCanEquip);
        api.onShouldKeepItemOnDeath?.(testKeepItem);
    },
};
