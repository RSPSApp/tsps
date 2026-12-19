import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {compileQuest} from './quest-export.mjs';
export const QUEST_LOCATIONS=[{name:'Lumbridge courtyard',x:3222,y:3218,z:0},{name:'Varrock west anvils',x:3189,y:3425,z:0},{name:"Wizards' Tower",x:3106,y:3161,z:0},{name:'Varrock castle rooftop',x:3205,y:3473,z:3},{name:'Al Kharid desert',x:3316,y:3120,z:0}];
function bridge(input:any):Promise<any>{return new Promise((resolve,reject)=>{const socketPath=process.env.CONTENT_BUILDERS_QUEST_SOCKET,token=process.env.CONTENT_BUILDERS_QUEST_TOKEN;if(!socketPath||!token)return reject(new Error('This quest operation needs the local game server with Quest Editor enabled.'));const req=http.request({socketPath,path:'/',method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'}},res=>{let text='';res.on('data',chunk=>{text+=chunk;if(text.length>2*1024*1024)res.destroy(new Error('Playtest response exceeds its limit.'));});res.on('error',reject);res.on('end',()=>{try{const result=JSON.parse(text);if(res.statusCode!==200)reject(Object.assign(new Error(result.error),{status:res.statusCode,code:result.code,details:result.details}));else resolve(result);}catch(error){reject(error);}});});req.setTimeout(15000,()=>req.destroy(new Error('The game server did not respond.')));req.on('error',reject);req.end(JSON.stringify(input));});}
export function createQuestApi({root,cache,quests,resolveAnimation,animations,json,body,clientPort}:any){
    const compile=(project:any,allowIncomplete=false)=>compileQuest(project,{cache,resolveAnimation,allowIncomplete});
    const animationProjects=()=>animations?.list()??[];
    async function test(input:any){input={...input};if(['start','reload'].includes(input.operation)){const compiled=compile(input.project,true);input.code=compiled.code;input.projectId=compiled.project.id;delete input.project;input.animations=compiled.summary.dependencies.map(a=>{if(!animations)throw new Error('Choose a native animation or connect the saved animation provider.');const row=animations.compile(a.id);if(row.id!==a.sequenceId)throw new Error(`The provider returned a different sequence for ${a.name}.`);return row;});}const result=await bridge(input);if(result.credentials){const game=new URL(`http://localhost:${clientPort}/`);game.hash=new URLSearchParams({playtest:result.id,...result.credentials}).toString();result.gameUrl=game.toString();delete result.credentials;}return result;}
    const writeAtomic = (filename:string, contents:string) => {
        const temporary = `${filename}.${randomUUID()}.tmp`;
        try {
            fs.writeFileSync(temporary, contents, {flag:'wx',mode:0o600});
            fs.renameSync(temporary, filename);
        } finally {
            fs.rmSync(temporary, {force:true});
        }
    };
    function publish(projectId:string,revision:string,reviewedWarnings:boolean,project?:any) {
        const saved = quests.read(projectId);
        if (saved.revision!==revision || project && JSON.stringify(saved.project)!==JSON.stringify(project)) {
            throw Object.assign(new Error('Save the current quest before publishing.'), {
                status:409, details:{currentRevision:saved.revision},
            });
        }
        const compiled = compile(saved.project);
        const {warnings,dependencies} = compiled.summary;
        if (warnings.length && reviewedWarnings!==true) {
            throw Object.assign(new Error('Review the validation warnings before publishing.'), {
                code:'WARNINGS_REQUIRE_REVIEW', details:{warnings,dependencies},
            });
        }
        const imported = path.join(root,'server/plugins/imported');
        const destination = path.join(imported,compiled.manifest.id);
        const entryName = `${compiled.manifest.name}.plugin.js`;
        const manifest = JSON.stringify(compiled.manifest,null,2);
        fs.mkdirSync(imported,{recursive:true});
        if (!fs.lstatSync(imported).isDirectory()) throw new Error('Invalid imported plugin directory.');
        const current = fs.lstatSync(destination,{throwIfNoEntry:false});
        if (current) {
            const filename = path.join(destination,'plugin.json');
            if (!current.isDirectory() || !fs.existsSync(filename) ||
                JSON.parse(fs.readFileSync(filename,'utf8')).id!==compiled.manifest.id) {
                throw new Error('The publish folder belongs to another plugin.');
            }
            writeAtomic(filename,manifest);
            writeAtomic(path.join(destination,entryName),compiled.code);
        } else {
            const staging = fs.mkdtempSync(path.join(path.dirname(imported),'.quest-publish-'));
            try {
                fs.writeFileSync(path.join(staging,'plugin.json'),manifest,{mode:0o600});
                fs.writeFileSync(path.join(staging,entryName),compiled.code,{mode:0o600});
                fs.renameSync(staging,destination);
            } finally {
                fs.rmSync(staging,{recursive:true,force:true});
            }
        }
        const published = path.join(quests.directory,'published');
        const publishedAt = new Date().toISOString();
        fs.mkdirSync(published,{recursive:true});
        writeAtomic(path.join(published,`${projectId}.json`),JSON.stringify({...saved,publishedAt}));
        return {published:true, projectId, revision, publishedAt, restartNeeded:true,
            pluginId:compiled.manifest.id, pluginName:compiled.manifest.name, dependencies, warnings};
    }
    const music=()=>bridge({operation:'music'});
    const getLocations=()=>{const data=JSON.parse(fs.readFileSync(path.join(root,'server/plugins/interface/data/teleports.json'),'utf8'));return [...QUEST_LOCATIONS,...data.destinations.filter((d:any)=>Array.isArray(d.tile)&&d.tile.length===3).map((d:any)=>({name:d.name,x:d.tile[0],y:d.tile[1],z:d.tile[2]}))];};
    return {test,publish,music,animationProjects,catalog:()=>bridge({operation:'catalog'}),locations:getLocations,async handle(req:any,res:any,route:string,url:URL){
        if(req.method==='GET'&&route==='/api/quest-animations'){json(res,200,{projects:animationProjects(),available:!!animations});return true;}
        if(req.method==='POST'&&route==='/api/quest-animation-resolve'){
            if(!resolveAnimation)throw new Error('Connect the saved animation provider or choose a native animation.');
            const {id}=await body(req);
            json(res,200,resolveAnimation(id));
            return true;
        }
        if(req.method==='POST'&&route==='/api/quest-actor-preview'){const input=await body(req);if(!['npc','player'].includes(input.actor?.actorKind))throw new Error('Choose a scene actor.');if(input.actor.actorKind==='npc'&&(!Number.isInteger(input.actor.npcId)||input.actor.npcId<0||input.actor.npcId>=cache.counts().npc))throw new Error('Choose a native NPC.');for(const e of input.equipment??[])if(!Number.isInteger(e.itemId)||e.itemId<0||e.itemId>=cache.counts().item||!Number.isInteger(e.equipmentSlot)||e.equipmentSlot<0||e.equipmentSlot>13)throw new Error('Choose a valid scene equipment slot and item.');const result=cache.questActorPreview(input.actor,input.equipment??[],input.animationProjectId?-1:input.animationId??-1);if(input.animationProjectId){if(!animations||!resolveAnimation)throw new Error('Connect the saved animation provider or choose a native animation.');const animation=resolveAnimation(input.animationProjectId);if(animation.actorKind!==input.actor.actorKind||animation.actorKind==='npc'&&animation.npcId!==undefined&&animation.npcId!==input.actor.npcId)throw new Error('Choose a saved animation for this actor.');result.clip=animations.preview(input.animationProjectId,result.mesh);}json(res,200,result);return true;}
        if(req.method==='GET'&&route==='/api/quest-player'){json(res,200,{mesh:cache.animationEditorMesh({actorKind:'player',gender:'male',equipment:[]})});return true;}
        if(req.method==='POST'&&route==='/api/quest-native-animation'){const input=await body(req),actor=input.actor??{},sequence=Number(input.sequenceId);if(!['player','npc'].includes(actor.actorKind)||actor.actorKind==='npc'&&(!Number.isInteger(actor.npcId)||actor.npcId<0))throw new Error('Choose a player or NPC actor.');if(!Number.isInteger(sequence)||!cache.movementChoices(String(sequence),0,{actor:actor.actorKind,npcId:actor.npcId}).rows.some((r:any)=>r.id===sequence))throw new Error('Choose a compatible native animation for this actor.');json(res,200,cache.animate(cache.animationEditorMesh(actor),sequence,24));return true;}
        if(req.method==='GET'&&route==='/api/quest-catalog'){json(res,200,await bridge({operation:'catalog'}));return true;}
        if(req.method==='GET'&&route==='/api/quest-music'){json(res,200,await music());return true;}
        if(req.method==='GET'&&route==='/api/quest-locations'){json(res,200,{locations:getLocations()});return true;}
        if(req.method!=='POST'||!['/api/quest-test','/api/quest-publish'].includes(route))return false;
        const input=await body(req);
        if(route==='/api/quest-test'){json(res,200,await test(input));return true;}
        json(res,200,publish(input.project.id,input.revision,input.reviewedWarnings,input.project));return true;
    }};
}
