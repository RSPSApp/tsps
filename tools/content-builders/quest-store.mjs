import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {questId,validateQuest} from './shared/quest.mjs';
const revision=p=>createHash('sha256').update(JSON.stringify(p)).digest('hex').slice(0,20);
export class QuestStore {
    constructor(directory,allocate){this.directory=directory;this.allocate=allocate;}
    file(id){return path.join(this.directory,`${questId(id)}.json`);}
    read(id){const file=this.file(id);if(!fs.existsSync(file))throw Object.assign(new Error('Quest project not found.'),{status:404});const raw=JSON.parse(fs.readFileSync(file,'utf8'));return {project:validateQuest(raw),revision:revision(raw)};}
    list(){if(!fs.existsSync(this.directory))return [];return fs.readdirSync(this.directory).filter(f=>/^[a-z][a-z0-9-]{0,55}\.json$/.test(f)).map(file=>{const id=file.slice(0,-5);try{const {project,revision}=this.read(id);return {id,name:project.name,revision,modified:fs.statSync(this.file(id)).mtime.toISOString()};}catch(error){return {id,error:error.message};}}).sort((a,b)=>(b.modified??'').localeCompare(a.modified??''));}
    history(id){const dir=path.join(this.directory,'history',questId(id));if(!fs.existsSync(dir))return [];return fs.readdirSync(dir).filter(n=>/^[a-f0-9]{20}\.json$/.test(n)).map(n=>({revision:n.slice(0,-5),modified:fs.statSync(path.join(dir,n)).mtime.toISOString()})).sort((a,b)=>b.modified.localeCompare(a.modified));}
    historical(id,hash){if(!/^[a-f0-9]{20}$/.test(hash))throw new Error('Invalid quest revision.');return {project:validateQuest(JSON.parse(fs.readFileSync(path.join(this.directory,'history',questId(id),`${hash}.json`),'utf8'))),revision:hash};}
    publication(id) {
        const file=path.join(this.directory,'published',`${questId(id)}.json`);
        if(!fs.existsSync(file))return null;
        const {revision,publishedAt}=JSON.parse(fs.readFileSync(file,'utf8'));
        return {revision,publishedAt};
    }
    save(input,expected){
        const p=validateQuest(input),file=this.file(p.id),exists=fs.existsSync(file);
        if(exists?expected!==this.read(p.id).revision:expected!==null)throw Object.assign(new Error('A newer saved quest exists. Open the saved version or save this draft as a copy.'),{status:409});
        if(this.allocate){if(!exists){for(const e of p.entities)delete e.definitionId;for(const i of p.items)delete i.customId;}const reserved=this.list().filter(row=>!row.error&&row.id!==p.id).flatMap(row=>{const q=this.read(row.id).project;return [...q.entities.map(e=>e.definitionId),...q.items.map(i=>i.customId)].filter(Number.isInteger);});reserved.push(...p.entities.map(e=>e.definitionId).filter(Number.isInteger),...p.items.map(i=>i.customId).filter(Number.isInteger));for(const e of p.entities)if(e.source==='private'&&!e.definitionId){e.definitionId=this.allocate(e.kind==='npc'?'npc':'loc',reserved);reserved.push(e.definitionId);}for(const i of p.items)if(i.variant&&!i.customId){i.customId=this.allocate('item',reserved);reserved.push(i.customId);}}
        fs.mkdirSync(this.directory,{recursive:true});
        if(exists&&revision(p)!==expected){const dir=path.join(this.directory,'history',p.id);fs.mkdirSync(dir,{recursive:true});const archived=path.join(dir,`${expected}.json`);if(!fs.existsSync(archived))fs.copyFileSync(file,archived,fs.constants.COPYFILE_EXCL);for(const old of this.history(p.id).slice(15))fs.rmSync(path.join(dir,`${old.revision}.json`));}
        const temp=`${file}.${randomUUID()}.tmp`;try{fs.writeFileSync(temp,JSON.stringify(p),{flag:'wx',mode:0o600});fs.renameSync(temp,file);}finally{fs.rmSync(temp,{force:true});}return {project:p,revision:revision(p)};
    }
}
