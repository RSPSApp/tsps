import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import {createRequire} from 'node:module';
import { randomUUID,createHash } from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import { defaultProjectsDirectory, findRoot } from './root.mjs';
import { extract } from './shared/mesh.mjs';
import { BuilderCache } from './cache';
import { ProjectStore } from './store.mjs';
import { newProject, makePart, validateProject } from './shared/project.mjs';
import { compileProject, pluginZip } from './export.mjs';
import { validateMesh } from './shared/mesh.mjs';
import { compileMotion } from './shared/motion.mjs';
import { attackRole } from './shared/creature-attacks.mjs';
import { SET_FORMAT, SET_ITEM_LIMIT, isGearSet, validateDocument, validateGearSet, documentItems, copyGearItem } from './shared/gear-set.mjs';
import {createNpcAgent} from './npc-agent.mjs';
import {handleCreatorMcp} from './npc-transport.mjs';
import {packPreview} from './shared/preview-transport.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 24 * 1024 * 1024;
const json = (res: http.ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
async function body(req: http.IncomingMessage) {
    if (!req.headers['content-type']?.startsWith('application/json')) throw Object.assign(new Error('Send JSON.'), { status: 415 });
    let size = 0; const chunks: Buffer[] = [];
    for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw Object.assign(new Error('Project exceeds the 24 MB request limit.'), { status: 413 }); chunks.push(chunk); }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
type QuestAnimationProvider = {
    list: () => any[];
    resolve: (id:string) => any;
    preview: (id:string, mesh:any) => any;
    compile: (id:string) => any;
};

export function createBuilderServer({ root = findRoot(), directory = process.env.CONTENT_BUILDERS_PROJECTS ?? defaultProjectsDirectory(root), cache = new BuilderCache(root), resolveQuestAnimation = undefined as undefined | QuestAnimationProvider['resolve'], questAnimationProvider = undefined as undefined | QuestAnimationProvider, editors = (process.env.CONTENT_BUILDERS_EDITORS??'animation,quest').split(',') } = {}) {
    // Retain compressed native previews only. Project/fitting changes produce new
    // keys; saved animation dependencies are evaluated fresh by their provider.
    const previewResponses=new Map<string,Buffer>();let previewBytes=0;
    const previewResponse=(req:http.IncomingMessage,res:http.ServerResponse,input:any,produce:()=>any)=>{
        const projects=input.projects??[input.project],cacheable=!projects.some((p:any)=>p?.animationDependencies?.length);
        const packed=req.headers['x-creator-preview-encoding']==='native-arrays/1', {editor,...content}=input;
        const key=createHash('sha256').update(req.url??'').update(String(packed)).update(JSON.stringify(content)).digest('hex');
        let bytes=cacheable?previewResponses.get(key):undefined;const hit=!!bytes;
        if(bytes)previewResponses.delete(key);
        else{const clip=produce();bytes=gzipSync(JSON.stringify(packed?packPreview(clip):clip),{level:1});}
        if(cacheable&&bytes.length<=24*1024*1024){
            if(!hit)previewBytes+=bytes.length;previewResponses.set(key,bytes);
            while(previewResponses.size>12||previewBytes>24*1024*1024){const oldest=previewResponses.keys().next().value!;previewBytes-=previewResponses.get(oldest)!.length;previewResponses.delete(oldest);}
        }
        const gzip=String(req.headers['accept-encoding']??'').split(',').find(value=>value.trim().split(';')[0]==='gzip');
        const compressed=gzip!==undefined&&!/;\s*q=0(?:\.0*)?\s*$/.test(gzip),payload=compressed?bytes:gunzipSync(bytes);
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',Vary:'Accept-Encoding','Content-Length':payload.length,'X-Creator-Preview-Cache':hit?'hit':'miss',...(compressed?{'Content-Encoding':'gzip'}:{})});res.end(payload);
    };
    const store = new ProjectStore(directory, root);
    // The existing store reserves six standard actions. Optional attack clips
    // reserve their own eight-ID block and are considered by every HTTP allocator.
    const reserveSequences = (count: number, reserved: any[] = [], nativeAnimation = false) => {
        const used=new Set<number>(),include=(ids:any)=>{
            for(const [base,length] of [[ids?.sequenceBase,ids?.sequenceCount??6],[ids?.attackSequenceBase,8]])if(Number.isInteger(base))for(let n=0;n<length;n++)used.add(base+n);
        };
        const animationDirectory=path.join(directory,'animations');if(fs.existsSync(animationDirectory))for(const file of fs.readdirSync(animationDirectory).filter(name=>/^[a-z][a-z0-9-]{0,55}\.json$/.test(name))){try{const row=JSON.parse(fs.readFileSync(path.join(animationDirectory,file),'utf8'));if(Number.isInteger(row.sequenceId))used.add(row.sequenceId);}catch{}}
        for(const row of store.list())if(!row.error)for(const ids of row.identities??[row.ids])include(ids);
        reserved.forEach(include);
        const imported=path.join(root,'server/plugins/imported');
        if(fs.existsSync(imported))for(const entry of fs.readdirSync(imported,{withFileTypes:true}))if(entry.isDirectory()){
            const dir=path.join(imported,entry.name);for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.plugin.js'))){const file=path.join(dir,name);if(fs.statSync(file).size>1024*1024)continue;const match=fs.readFileSync(file,'utf8').match(/^\/\/ content-builders:identity (.+)\n/);if(match){const identity=JSON.parse(match[1]);for(const ids of identity.items??[identity])include(ids);}}
        }
        for(let base=Math.max(50000,cache.counts().seq);base+count-1<=65534;base++)if(Array.from({length:count},(_,n)=>base+n).every(id=>!used.has(id) && (!nativeAnimation || !cache.nativeAnimationSlotOccupied(id))))return base;
        throw new Error('No custom movement IDs remain.');
    };
    const allocateIdentity=(kind:string,reserved:any[]=[])=>({...store.allocate(kind,reserved),sequenceBase:reserveSequences(6,reserved)});
    const reassignDocument=(input:any)=>{
        const p=validateDocument(input),reserved=documentItems(p).map((item:any)=>item.ids);
        for(const item of documentItems(p)){
            item.ids=allocateIdentity(item.kind,reserved);reserved.push(item.ids);
            if(item.attacks.length){const base=reserveSequences(14,reserved);item.ids.sequenceBase=base;item.ids.attackSequenceBase=base+6;reserved.push(item.ids);}
        }
        return p;
    };
    const createSetItem=(baseId:number,reserved:any[])=>{
        const source=cache.describe('item',baseId,'inventory'),item:any=newProject(`creation-${randomUUID().slice(0,8)}`,'gear',source,allocateIdentity('gear',reserved),cache.info.name);
        for(const variant of ['male','female','maleHead','femaleHead'])try{item.parts.push(makePart(cache.describe('item',source.id,variant),variant));}catch(error:any){if(['male','female'].includes(variant))item.warnings.push(error.message);}
        return item;
    };
    const adoptSavedSequences=(project:any)=>{
        // Older hosts copy only sequenceBase out of a save response. Retain a
        // matching saved attack block until those hosts adopt the full ID object.
        if(project.ids.attackSequenceBase || !fs.existsSync(store.file(project.id)))return;
        const saved=store.read(project.id).project;
        if(saved.ids?.definition===project.ids.definition&&saved.ids.modelBase===project.ids.modelBase&&saved.ids.sequenceBase===project.ids.sequenceBase&&saved.ids.attackSequenceBase)project.ids.attackSequenceBase=saved.ids.attackSequenceBase;
    };
    const env = fs.existsSync(path.join(root, '.env')) ? fs.readFileSync(path.join(root, '.env'), 'utf8') : '';
    const clientPort = Number(process.env.PORT ?? env.match(/^PORT=(\d+)$/m)?.[1] ?? 3000);
    const panelPort = Number(process.env.WORLD_ADMIN_PORT ?? env.match(/^WORLD_ADMIN_PORT=(\d+)$/m)?.[1] ?? 49600);
    const gameMcp = `http://127.0.0.1:${Number(process.env.AGENT_MCP_PORT ?? env.match(/^AGENT_MCP_PORT=(\d+)$/m)?.[1]) || 49700}/mcp`;
    const panelProtocol = process.env.WORLD_ADMIN_TLS_CERT || env.match(/^WORLD_ADMIN_TLS_CERT=.+$/m) ? 'https' : 'http';
    const navigation = { cacheEditor: `http://localhost:${clientPort}/?cache=1`, webPanel: `${panelProtocol}://localhost:${panelPort}/` };
    let animationServices:any;
    const requireModule=createRequire(import.meta.url);
    const loadAnimation=()=>{
        if(!editors.includes('animation'))throw new Error('Animation Editor is not enabled. Native quest animations still work; saved animation references need an optional animation provider.');
        if(!animationServices){const {createAnimationApi}=requireModule('./animation-api.ts'),{createAnimationAgent}=requireModule('./animation-agent.mjs'),{handleAnimationMcp}=requireModule('./animation-transport.mjs'),{animationPlaytest}=requireModule('./animation-playtest.ts');
            const reserve = () => reserveSequences(1, [], true);
            const api=createAnimationApi({root,directory,cache,creatureStore:store,allocateCreature:()=>allocateIdentity('npc'),allocateGear:()=>allocateIdentity('gear'),reserve,json,body});
            const agent=createAnimationAgent({cache,store:api.store,reserve,compile:api.compile,createActor:api.createActor,playtest:(input:any)=>animationPlaytest(input,clientPort)});animationServices={api,agent,handleAnimationMcp};
        }return animationServices;
    };
    const animationCacheForProject=(project:any)=>(Array.isArray(project.items)?project.items:documentItems(project)).some((item:any)=>item.animationDependencies?.length)?loadAnimation().api.cacheForProject(project):cache;
    const questAnimations=questAnimationProvider??(editors.includes('animation')?{
        list:()=>loadAnimation().api.store.list(),
        resolve:(id:string)=>loadAnimation().api.resolveAnimationProject(id),
        preview:(id:string,mesh:any)=>cache.animationEditorPreview(loadAnimation().api.store.read(id).project,24,undefined,mesh),
        compile:(id:string)=>{const api=loadAnimation().api;return api.compile(api.store.read(id).project).content.row;},
    }:undefined);
    const resolveAnimation=resolveQuestAnimation??(questAnimations?(id:string)=>questAnimations.resolve(id):undefined);
    const prepareNpc=(input:any)=>{
        const p=validateProject(input);
        if(!p.ids.sequenceBase)p.ids.sequenceBase=reserveSequences(6);
        if(p.attacks.length&&!p.ids.attackSequenceBase){const base=reserveSequences(14,[p.ids]);p.ids.sequenceBase=base;p.ids.attackSequenceBase=base+6;}
        return validateProject(p);
    };
    // The visual editor and MCP compile the same document with the same checks.
    const compileDocument=(input:any)=>{
        const p=validateDocument(input);
        for(const item of documentItems(p)){
            if(!isGearSet(p))adoptSavedSequences(item);
            const count=cache.counts()[item.kind==='npc'?'npc':'item'];
            if(item.baseId>=count)throw new Error('The template ID is missing from this cache.');
            for(const id of Object.values(item.animations) as number[])if(id>=cache.counts().seq){const dependency=item.animationDependencies?.find((d:any)=>d.sequenceId===id);if(!dependency)throw new Error(`Animation ${id} is missing from this cache.`);const resolved=loadAnimation().api.resolveAnimationProject(dependency.projectId);if(resolved.sequenceId!==id||resolved.pluginName!==dependency.pluginName)throw new Error('An authored animation dependency changed. Reapply the saved animation set.');}
            if(item.kind==='gear'&&item.settings.weaponInterface&&!cache.weaponStyles().includes(item.settings.weaponInterface))throw new Error('Unknown weapon style.');
        }
        return compileProject(p,animationCacheForProject(p));
    };
    const npcAgent=createNpcAgent({cache,store,allocate:()=>allocateIdentity('npc'),prepare:prepareNpc,compile:compileDocument,cacheForProject:animationCacheForProject,animations:()=>editors.includes('animation')?loadAnimation().api.store.list():[],resolveAnimation:editors.includes('animation')?(id:string)=>loadAnimation().api.resolveAnimationProject(id):undefined});
    let gearAgent:any;
    const loadGear=()=>gearAgent??=requireModule('./gear-agent.mjs').createGearAgent({cache,store,allocate:(reserved:any[])=>allocateIdentity('gear',reserved),compile:compileDocument,cacheForProject:animationCacheForProject,savedAnimation:(id:string)=>{const api=loadAnimation().api,p=api.store.read(id).project;return {...p,...api.resolveAnimationProject(id),id:p.id,actorKind:p.actorKind};}});
    let questServices:any;
    const loadQuest=()=>questServices??=(async()=>{
        const [{QuestStore},{newQuest,validateQuest},{compileQuest},{createQuestApi}]=await Promise.all([import('./quest-store.mjs'),import('./shared/quest.mjs'),import('./quest-export.mjs'),import('./quest-api')]);
        const quests = new QuestStore(path.join(directory, 'quests'),(kind:string,reserved:number[])=>store.allocate(kind==='npc'?'npc':'gear',reserved.map(definition=>({definition})),kind==='loc'?cache.questAssetCounts().loc:0).definition);
        const {createQuestAgent}=await import('./quest-agent.mjs');
        const questApi=createQuestApi({root,cache,quests,resolveAnimation,animations:questAnimations,json,body,clientPort});
        const questAgent=createQuestAgent({cache,store:quests,compile:(p:any)=>compileQuest(p,{cache,resolveAnimation}),playtest:questApi.test,music:questApi.music,publish:questApi.publish,catalog:questApi.catalog,locations:questApi.locations,animations:questApi.animationProjects});
        return {quests,questApi,questAgent,newQuest,validateQuest,compileQuest};
    })();
    const server = http.createServer(async (req, res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store');
        // The game uses cross-origin isolation for its workers. An embedded local tool must
        // opt in too, even though it does not need SharedArrayBuffer itself.
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Content-Security-Policy', `default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; frame-src 'self' http://localhost:${clientPort} http://127.0.0.1:${clientPort}; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'self' http://localhost:${clientPort} http://127.0.0.1:${clientPort}; base-uri 'none'`);
        try {
            const port = (server.address() as any)?.port;
            const allowed = [`localhost:${port}`, `127.0.0.1:${port}`];
            if (!allowed.includes(req.headers.host ?? '') || req.headers['sec-fetch-site'] === 'cross-site') return json(res, 403, { error: 'Use the local builder address.' });
            if (req.headers.origin && !allowed.some(host => req.headers.origin === `http://${host}`)) return json(res, 403, { error: 'Use the local builder page.' });
            const url = new URL(req.url ?? '/', 'http://localhost'), route = url.pathname;
            const get = req.method === 'GET', post = req.method === 'POST';
            if (route === '/mcp' || route === '/npc-mcp' || route === '/gear-mcp' || route === '/quest-mcp') {
                const combined = route === '/mcp';
                const questEnabled = editors.includes('quest');
                if (route === '/quest-mcp' && !questEnabled) return json(res, 404, { error: 'Quest Editor is disabled.' });
                await handleCreatorMcp(req, res, {
                    npc: combined || route === '/npc-mcp' ? npcAgent : undefined,
                    gear: combined || route === '/gear-mcp' ? loadGear() : undefined,
                    quest: questEnabled && (combined || route === '/quest-mcp') ? (await loadQuest()).questAgent : undefined,
                    animation: combined && editors.includes('animation') ? loadAnimation().agent : undefined,
                    gameMcp,
                });
                return;
            }
            if(post&&route==='/api/gear-agent'){const input=await body(req);return json(res,200,await loadGear().call(input.tool,input.arguments));}
            const gearArtifact=route.match(/^\/api\/gear-artifacts\/([a-z][a-z0-9-]{0,55})\/([^/]+)$/);
            if(get&&gearArtifact){const file=loadGear().artifactFile(gearArtifact[1],gearArtifact[2]);res.writeHead(200,{'Content-Type':file.endsWith('.zip')?'application/zip':file.endsWith('.png')?'image/png':'application/json','Content-Disposition':`${file.endsWith('.png')?'inline':'attachment'}; filename="${path.basename(file)}"`});res.end(fs.readFileSync(file));return;}
            if(post&&route==='/api/npc-agent'){const input=await body(req);return json(res,200,await npcAgent.call(input.tool,input.arguments));}
            if(post&&route==='/api/npc-fit-equipment')return json(res,200,npcAgent.fitEquipment(await body(req)));
            const npcArtifact=route.match(/^\/api\/npc-artifacts\/([a-z][a-z0-9-]{0,55})\/([^/]+)$/);
            if(get&&npcArtifact){const file=npcAgent.artifactFile(npcArtifact[1],npcArtifact[2]);res.writeHead(200,{'Content-Type':file.endsWith('.zip')?'application/zip':file.endsWith('.png')?'image/png':'application/json','Content-Disposition':`${file.endsWith('.png')?'inline':'attachment'}; filename="${path.basename(file)}"`});res.end(fs.readFileSync(file));return;}
            if(route.startsWith('/api/quest-')){
            if(!editors.includes('quest'))return json(res,404,{error:'Quest Editor is not enabled in this service.'});
            const {quests,questApi,questAgent,newQuest,validateQuest,compileQuest}=await loadQuest();
            if(post&&route==='/api/quest-agent'){const input=await body(req);return json(res,200,await questAgent.call(input.tool,input.arguments));}
            const artifact=route.match(/^\/api\/quest-artifacts\/([a-z][a-z0-9-]{0,55})\/([^/]+)$/);if(get&&artifact){const file=questAgent.artifactFile(artifact[1],artifact[2]);res.writeHead(200,{'Content-Type':file.endsWith('.zip')?'application/zip':file.endsWith('.png')?'image/png':'application/json','Content-Disposition':`attachment; filename="${path.basename(file)}"`});res.end(fs.readFileSync(file));return;}
            if(await questApi.handle(req,res,route,url))return;
            if(get&&route==='/api/quest-world')return json(res,200,cache.questWorld({x:Number(url.searchParams.get('x')),y:Number(url.searchParams.get('y')),z:Number(url.searchParams.get('z')??0)}));
            if(get&&route==='/api/quest-portrait')return json(res,200,cache.questPortrait(Number(url.searchParams.get('id')),url.searchParams.get('expression')??'neutral',Number(url.searchParams.get('animation')??-1)));
            if(get&&route==='/api/quest-asset')return json(res,200,cache.questAsset(url.searchParams.get('kind')??'npc',Number(url.searchParams.get('id'))));
            if(get&&route==='/api/quest-history')return json(res,200,{history:quests.history(url.searchParams.get('id'))});
            if(get&&route==='/api/quest-revision')return json(res,200,quests.historical(url.searchParams.get('id'),url.searchParams.get('revision')));
            if (get && route === '/api/quest-projects') return json(res, 200, { projects: quests.list() });
            if (get && route.startsWith('/api/quest-projects/')) return json(res, 200, quests.read(decodeURIComponent(route.slice('/api/quest-projects/'.length))));
            if (post && route === '/api/quest-create') return json(res, 201, quests.save(newQuest(`quest-${randomUUID().slice(0,8)}`), null));
            if (post && route === '/api/quest-save') { const input = await body(req); return json(res, 200, quests.save(input.project, input.revision)); }
            if (post && route === '/api/quest-import') { const input = await body(req), project = validateQuest(input.project); project.id = `quest-${randomUUID().slice(0,8)}`; return json(res, 201, quests.save(project, null)); }
            if (post && (route === '/api/quest-verify' || route === '/api/quest-export')) {
                const input = await body(req), compiled = compileQuest(input.project, {cache, resolveAnimation: resolveAnimation});
                if (route === '/api/quest-verify') return json(res, 200, compiled.summary);
                res.writeHead(200, {'Content-Type':'application/zip','Content-Disposition':`attachment; filename="${compiled.manifest.id}.zip"`}); return res.end(pluginZip(compiled));
            }
            }
            if(route.startsWith('/api/animation-')){
            if(!editors.includes('animation'))return json(res,404,{error:'Animation Editor is not enabled in this service.'});
            const {api:animationApi,agent:animationAgent,handleAnimationMcp}=loadAnimation();
            if(post&&route==='/api/animation-agent'){const input=await body(req);return json(res,200,await animationAgent.call(input.tool,input.arguments));}
            const animationArtifact=route.match(/^\/api\/animation-artifacts\/([a-z][a-z0-9-]{0,55})\/([^/]+)$/);
            if(get&&animationArtifact){const file=animationAgent.artifactFile(animationArtifact[1],animationArtifact[2]);if(!fs.existsSync(file))throw Object.assign(new Error('Animation artifact not found or expired. Export this revision again.'),{status:404});res.writeHead(200,{'Content-Type':file.endsWith('.zip')?'application/zip':'application/json','Content-Disposition':`attachment; filename="${path.basename(file)}"`});res.end(fs.readFileSync(file));return;}
            if(await animationApi.handle(req,res,route,url))return;
            }
            if (get && route === '/api/info') return json(res, 200, { cache: cache.info, counts: cache.counts(), weaponStyles: cache.weaponStyles(), storage: directory, navigation, features: { gearAgent: true, gearSetStart: true, parentAnimationAttachments: true, combatVisuals: true, nativeEffectTemplates: true, visualAssetBrowser: true, effectTriggers: true } });
            if (get && route === '/api/search') return json(res, 200, cache.search(url.searchParams.get('kind') ?? 'npc', (url.searchParams.get('q') ?? '').slice(0, 100), Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0)), { creaturesOnly: url.searchParams.get('creaturesOnly') === '1', unique: url.searchParams.get('unique') === '1', references:url.searchParams.get('references')==='1', movementRole:url.searchParams.get('movementRole')??undefined }));
            if(get&&route==='/api/game-data')return json(res,200,cache.gameData(url.searchParams.get('kind')??'npc',Number(url.searchParams.get('id'))));
            if(get&&route==='/api/drop-table')return json(res,200,cache.dropTable(Number(url.searchParams.get('id'))));
            if(get&&route==='/api/special-donors')return json(res,200,cache.specialDonors(url.searchParams.get('q')??'',Number(url.searchParams.get('offset'))||0));
            if(get&&route==='/api/special-features')return json(res,200,cache.specialFeatures());
            if(get&&route==='/api/creature-attacks')return json(res,200,cache.attackChoices(Number(url.searchParams.get('id'))));
            if(get&&route==='/api/visual-effect')return json(res,200,cache.effect(Number(url.searchParams.get('id'))));
            if(get&&route==='/api/effect-references')return json(res,200,cache.effectReferences(url.searchParams.get('kind')??'special',(url.searchParams.get('q')??'').slice(0,100),Math.max(0,Number(url.searchParams.get('offset'))||0)));
            if(get&&route==='/api/combat-enemies')return json(res,200,{rows:cache.combatEnemies()});
            if(get&&route==='/api/character-animations')return json(res,200,cache.movementChoices(url.searchParams.get('q')??'',Number(url.searchParams.get('offset'))||0,{actor:url.searchParams.get('actor')??'player',npcId:Number(url.searchParams.get('npcId')??-1),category:url.searchParams.get('category')??'all'}));
            if(get&&route==='/api/animation-preview')return json(res,200,cache.movementPreview(Number(url.searchParams.get('id')),{actor:url.searchParams.get('actor')??'player',npcId:Number(url.searchParams.get('npcId')??-1),gender:url.searchParams.get('gender')??'male'}));
            if (get && route === '/api/source') return json(res, 200, cache.describe(url.searchParams.get('kind') ?? 'npc', Number(url.searchParams.get('id')), url.searchParams.get('variant') ?? 'body'));
            if (get && route === '/api/texture') return json(res,200,cache.texture(Number(url.searchParams.get('id'))));
            if(post&&route==='/api/animate-gear'){
                const input=await body(req);if(!Array.isArray(input.projects)||!input.projects.length||input.projects.length>16||!['male','female'].includes(input.variant))throw new Error('Choose worn gear projects and a player model view.');
                const projects=input.projects.map(validateProject);if(projects.some(p=>p.kind!=='gear'))throw new Error('Only gear belongs in a fitting preview.');
                const previewCache=animationCacheForProject({items:projects}),sequence=Number(input.sequence);if(!Number.isInteger(sequence)||!previewCache.movementChoices(String(sequence),0,{actor:'player'}).rows.some(row=>row.id===sequence))throw new Error('Choose a compatible player movement.');
                const style=input.style==='character'?'character':'dummy',reference=cache.mannequin(input.variant,projects.map(p=>p.settings.equipmentType),style);
                return previewResponse(req,res,{...input,projects:input.unaligned===true?projects.map(project=>({...project,animationAlignments:[]})):projects},()=>previewCache.animateGear(projects,input.variant,sequence,reference.mesh,{visible:input.visible===true,style,unaligned:input.unaligned===true}));
            }
            if(get&&route==='/api/gear-textures')return json(res,200,cache.textureCatalog((url.searchParams.get('q')??'').slice(0,100),Math.max(0,Number(url.searchParams.get('offset'))||0)));
            if(get&&route==='/api/hitsplat-themes')return json(res,200,{rows:cache.hitsplatThemes()});
            if(get&&route==='/api/preview-ammunition')return json(res,200,{ammunition:cache.previewAmmunition(Number(url.searchParams.get('weaponId')??-1))});
            if(get&&route==='/api/combat-audio')return json(res,200,cache.combatAudio(Number(url.searchParams.get('npcId')??-1),Number(url.searchParams.get('weaponId')??-1)));
            if(get&&route==='/api/sound'){const wave=cache.sound(Number(url.searchParams.get('id')),Number(url.searchParams.get('loops')??1));res.writeHead(200,{'Content-Type':'audio/wav'});return res.end(wave);}
            if (get && route === '/api/mannequin') return json(res, 200, cache.mannequin(url.searchParams.get('gender') ?? 'male', url.searchParams.has('slots')?(url.searchParams.get('slots')??'').split(',').slice(0,24):url.searchParams.get('slot') ?? 'NONE', url.searchParams.get('style') ?? 'dummy'));
            if (get && route === '/api/preview-scene') return json(res, 200, cache.previewScene(url.searchParams.get('id') ?? 'studio'));
            if (get && route === '/api/projects') return json(res, 200, { projects: store.list() });
            if (get && route.startsWith('/api/projects/')) return json(res, 200, store.read(decodeURIComponent(route.slice('/api/projects/'.length))));
            if (post && route === '/api/create') {
                const input = await body(req), kind = input.kind === 'gear' ? 'gear' : 'npc';
                const source = cache.describe(kind === 'npc' ? 'npc' : 'item', Number(input.baseId), kind === 'npc' ? 'body' : 'inventory');
                const id = `creation-${randomUUID().slice(0, 8)}`, project: any = newProject(id, kind, source, allocateIdentity(kind), cache.info.name);
                if (input.partKey && input.partKey !== 'whole') {
                    const donor = input.variant && input.variant !== source.variant ? cache.describe(kind === 'npc' ? 'npc' : 'item', source.id, input.variant) : source;
                    const offer = donor.parts.find(part => part.key === input.partKey);
                    if(!offer)throw new Error('Choose a part from this source.');
                    project.parts[0].mesh = extract(donor.mesh, offer.faces);
                    project.parts[0].name = `${offer.name} (${source.name})`;
                    project.parts[0].role = offer.role;
                    project.parts[0].source.region = offer.key;
                }
                if (kind === 'gear') for (const variant of ['male', 'female', 'maleHead', 'femaleHead']) {
                    try { project.parts.push(makePart(cache.describe('item', source.id, variant), variant)); }
                    catch (error: any) { if (['male', 'female'].includes(variant)) project.warnings.push(error.message); }
                }
                return json(res, 201, store.save(project, null));
            }
            if(post&&route==='/api/gear-set'){
                const input=await body(req),item=input.project?validateProject(input.project):createSetItem(Number(input.baseId),[]);if(item.kind!=='gear')throw new Error('Start with a gear item.');
                const copy=input.project?reassignDocument(item):item,set={format:SET_FORMAT,id:`gear-set-${randomUUID().slice(0,8)}`,kind:'gear',name:input.name??`${item.name} set`,items:[copy]};
                return json(res,201,store.save(set,null));
            }
            if(post&&route==='/api/gear-set/item'){
                const input=await body(req),set=validateGearSet(input.project);if(set.items.length>=SET_ITEM_LIMIT)throw new Error(`Keep at most ${SET_ITEM_LIMIT} items in a gear set.`);
                let item:any;
                if(input.item){
                    item=copyGearItem(input.item,(reserved:any[])=>allocateIdentity('gear',reserved),set.items.map(item=>item.ids));
                }else item=createSetItem(Number(input.baseId),set.items.map(item=>item.ids));
                set.items.push(item);return json(res,201,store.save(set,input.revision,input.editor));
            }
            if (post && route === '/api/save') {
                const input = await body(req),p=validateDocument(input.project);
                if(isGearSet(p))return json(res,200,store.save(p,input.revision,input.editor));
                adoptSavedSequences(p);
                if(!p.ids.sequenceBase)p.ids.sequenceBase=reserveSequences(6);
                if(p.attacks.length&&!p.ids.attackSequenceBase){
                    // Include this unsaved project's standard block in this allocation.
                    let base=reserveSequences(14);p.ids.sequenceBase=base;p.ids.attackSequenceBase=base+6;
                }
                return json(res,200,store.save(p,input.revision,input.editor));
            }
            if (post && route === '/api/import') {
                const input=await body(req),p=reassignDocument(input.project);p.id=`${isGearSet(p)?'gear-set':'creation'}-${randomUUID().slice(0,8)}`;
                for(const item of documentItems(p))if(item.cache!==cache.info.name)item.warnings.push(`Imported from ${item.cache}. Check template IDs and animation rigs against ${cache.info.name} before exporting.`);
                return json(res,201,store.save(p,null));
            }
            if(post&&route==='/api/reassign'){const input=await body(req);return json(res,200,{project:reassignDocument(input.project)});}
            if (post && route === '/api/animate') { const input = await body(req); validateMesh(input.mesh); return previewResponse(req,res,input,()=>(input.project?animationCacheForProject(validateProject(input.project)):cache).animate(input.mesh, Number(input.sequence), Number(input.samples) || 24)); }
            if(post&&route==='/api/animate-project'){const input=await body(req),p=validateProject(input.project);if(p.kind!=='npc')throw new Error('Independent creature movements need the creature body view.');if(!['idle','walk','run','attack','block','death',...p.attacks.map(a=>attackRole(a.id))].includes(input.role))throw new Error('Choose a movement.');return previewResponse(req,res,{...input,project:p},()=>compileMotion(p,animationCacheForProject(p),input.role));}
            if (post && (route === '/api/verify' || route === '/api/export')) {
                const input=await body(req),compiled=compileDocument(input.project);
                if(route==='/api/export'&&input.project.kind==='npc'&&input.project.design?.intent==='custom')npcAgent.requireReview(input.project);
                if (route === '/api/verify') return json(res, 200, compiled.summary);
                const data = pluginZip(compiled); res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${compiled.manifest.id}.zip"` }); return res.end(data);
            }
            if (get) {
                // Serve the canonical client sampler for browser previews too.
                if(route==='/shared/gear-visuals.mjs'){
                    const sampler=path.join(root,'client/custom/items/GearVisualMath.mjs');
                    if(fs.existsSync(sampler)){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});return res.end(fs.readFileSync(sampler));}
                }
                const files: Record<string, string> = { '/': 'public/index.html', '/embedded': 'public/index.html', '/app.mjs': 'public/app.mjs', '/viewport.mjs': 'public/viewport.mjs', '/gizmo.mjs': 'public/gizmo.mjs', '/library.mjs': 'public/library.mjs', '/data.mjs': 'public/data.mjs', '/picker.mjs': 'public/picker.mjs', '/materials.mjs': 'public/materials.mjs', '/style.css': 'public/style.css', '/shared/mesh.mjs': 'shared/mesh.mjs', '/shared/project.mjs': 'shared/project.mjs', '/shared/motion.mjs':'shared/motion.mjs' };
                // Tool-owned modules and styles can be added without another host edit.
                // Only basename assets in public/shared are exposed, never runtime data.
                const publicAsset=route.match(/^\/([a-z][a-z0-9-]*\.(?:mjs|css))$/);
                const sharedAsset=route.match(/^\/shared\/([a-z][a-z0-9-]*\.mjs)$/);
                const candidate=publicAsset?`public/${publicAsset[1]}`:sharedAsset?`shared/${sharedAsset[1]}`:undefined;
                const relative = (route==='/gear-agent'?'public/gear-agent.html':undefined)??(route==='/npc-agent'?'public/npc-agent.html':undefined)??(route==='/quest-editor'||route==='/embedded/quest'?'public/quest.html':undefined)??(route==='/animation-editor'||route==='/embedded/animation'?'public/animation-editor.html':undefined)??files[route]??(candidate&&fs.existsSync(path.join(here,candidate))?candidate:undefined);
                if (relative) { const type = relative.endsWith('.html') ? 'text/html' : relative.endsWith('.css') ? 'text/css' : 'text/javascript'; res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` }); return res.end(fs.readFileSync(path.join(here, relative))); }
            }
            return json(res, 404, { error: 'Route not found.' });
        } catch (error: any) { if (!res.headersSent) json(res, error.status ?? 400, { error: error.message, ...(error.conflict?{conflict:error.conflict}:{}),...(error.details?{details:error.details}:{}) }); else res.end(); }
    });
    server.requestTimeout = 30000; server.headersTimeout = 10000;
    return { server, cache, store, npcAgent };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const root = findRoot(), env = fs.existsSync(path.join(root, '.env')) ? fs.readFileSync(path.join(root, '.env'), 'utf8') : '';
    const slot = Number(env.match(/^WT_SLOT=(\d+)$/m)?.[1] ?? 0);
    const port = Number(process.argv[2] ?? 3890 + slot);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Pass a port from 1024 to 65535.');
    const app = createBuilderServer();
    app.server.on('error', error => { console.error(error.message); app.cache.close(); process.exitCode = 1; });
    app.server.listen(port, '127.0.0.1', () => console.log(`Content builders: http://localhost:${port}\nCache: ${app.cache.info.name}\nProjects: ${app.store.directory}`));
    let closing = false;
    const close = () => { if (closing) return; closing = true; app.server.close(() => { app.cache.close(); process.exit(0); }); app.server.closeAllConnections(); };
    process.on('SIGINT', close); process.on('SIGTERM', close);
}
