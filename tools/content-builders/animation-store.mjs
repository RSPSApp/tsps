import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {validateAnimationProject,animationDuration} from './shared/animation-project.mjs';
const revision=p=>createHash('sha256').update(JSON.stringify(p)).digest('hex').slice(0,20);
export class AnimationStore {
    constructor(directory){this.directory=directory;}
    file(id){if(!/^[a-z][a-z0-9-]{0,55}$/.test(id))throw new Error('Invalid animation project ID.');return path.join(this.directory,`${id}.json`);}
    read(id){const file=this.file(id);if(!fs.existsSync(file))throw Object.assign(new Error('Animation project not found.'),{status:404});const raw=JSON.parse(fs.readFileSync(file,'utf8'));return {project:validateAnimationProject(raw),revision:revision(raw)};}
    list(){if(!fs.existsSync(this.directory))return [];return fs.readdirSync(this.directory).filter(f=>/^[a-z][a-z0-9-]{0,55}\.json$/.test(f)).map(f=>{const id=f.slice(0,-5);try{const {project:p,revision}=this.read(id);return {id,name:p.name,...(p.intent?{intent:p.intent.slice(0,180)}:{}),sequenceId:p.sequenceId,actorKind:p.actorKind,...(p.actorKind==='npc'?{npcId:p.npcId}:{}),duration:animationDuration(p),revision};}catch(error){return {id,error:error.message};}});}
    history(id){this.file(id);const dir=path.join(this.directory,'history',id);if(!fs.existsSync(dir))return [];return fs.readdirSync(dir).filter(f=>/^[a-f0-9]{20}\.json$/.test(f)).map(f=>({revision:f.slice(0,-5),saved:fs.statSync(path.join(dir,f)).mtime.toISOString(),bytes:fs.statSync(path.join(dir,f)).size})).sort((a,b)=>b.saved.localeCompare(a.saved));}
    version(id,rev){this.file(id);if(!/^[a-f0-9]{20}$/.test(rev))throw new Error('Invalid saved version.');return validateAnimationProject(JSON.parse(fs.readFileSync(path.join(this.directory,'history',id,rev+'.json'),'utf8')));}
    keepVersion(id){const dir=path.join(this.directory,'history',id),file=this.file(id),raw=fs.readFileSync(file,'utf8'),rev=revision(JSON.parse(raw));fs.mkdirSync(dir,{recursive:true});const destination=path.join(dir,rev+'.json');if(!fs.existsSync(destination))fs.writeFileSync(destination,raw,{flag:'wx',mode:0o600});let bytes=0;this.history(id).forEach((v,i)=>{bytes+=v.bytes;if(i>=8||bytes>16*1024*1024)fs.rmSync(path.join(dir,v.revision+'.json'));});}
    save(input,expected){const project=validateAnimationProject(input),file=this.file(project.id),exists=fs.existsSync(file);
        if(exists?expected!==this.read(project.id).revision:expected!==null)throw Object.assign(new Error('This animation changed in another tab. Download your draft, then reopen the saved project or save a copy.'),{status:409});
        if(this.list().some(p=>!p.error&&p.id!==project.id&&p.sequenceId===project.sequenceId))throw new Error('This animation ID is reserved by another project. Save a copy to reserve a new ID.');
        fs.mkdirSync(this.directory,{recursive:true});const temp=`${file}.${randomUUID()}.tmp`;try{fs.writeFileSync(temp,JSON.stringify(project),{flag:'wx',mode:0o600});if(exists&&revision(project)!==this.read(project.id).revision)this.keepVersion(project.id);fs.renameSync(temp,file);}finally{fs.rmSync(temp,{force:true});}return {project,revision:revision(project)};
    }
}
