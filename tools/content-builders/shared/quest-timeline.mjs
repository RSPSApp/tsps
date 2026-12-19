export const SCENE_TRACKS=[['camera','Camera'],['movement','Movement'],['animation','Animation'],['dialogue','Dialogue'],['audio','Audio'],['effects','Effects & pauses']];
export const CUE_NAMES={say:'Overhead speech',animation:'Animation',graphic:'Graphic',camera:'Camera shot',sound:'Sound',music:'Music',move:'Walk',face:'Face a point',teleport:'Teleport',dialogue:'Conversation (click to continue)',fade:'Fade',wait:'Wait',equip:'Equipment',attack:'Attack',death:'Death',caption:'Timed chatbox'};
export const cueTrack=c=>({camera:'camera',move:'movement',face:'movement',teleport:'movement',animation:'animation',say:'dialogue',dialogue:'dialogue',caption:'dialogue',sound:'audio',music:'audio',equip:'animation',attack:'animation',death:'animation'})[c.type]??'effects';
export const canTrimCue=c=>['camera','animation','say','fade','wait','caption'].includes(c.type);
export const SCENE_TICK_SECONDS=.6;
export const seconds=tick=>`${Number((tick*SCENE_TICK_SECONDS).toFixed(1))}s`;
export function cueDuration(scene,c){
 if(Number.isInteger(c.duration))return c.duration;
 if(['fade','wait'].includes(c.type))return c.ticks??2;
 if(c.type==='camera'){const next=scene.cues.filter(a=>a.type==='camera'&&a.tick>c.tick).sort((a,b)=>a.tick-b.tick)[0];return Math.max(1,(next?.tick??scene.duration)-c.tick);}
 if(c.type==='move'){let at=scene.actors.find(a=>a.id===c.actor)??scene.location;for(const a of scene.cues.filter(a=>a!==c&&a.actor===c.actor&&['move','teleport'].includes(a.type)&&a.tick<c.tick).sort((a,b)=>a.tick-b.tick))at=a;return Math.max(1,Math.max(Math.abs(c.x-at.x),Math.abs(c.y-at.y)));}
 if(c.type==='caption')return c.ticks??5;
 if(c.type==='say')return Math.max(3,Math.ceil(c.text.length/20));
 if(c.type==='dialogue')return 5;
 if(c.type==='attack')return (c.hitDelay??1)+(c.kill?4:2);if(c.type==='death')return 4;
 if(c.type==='animation')return c.ticks??3;
 return 1;
}
export function cueLabel(project,scene,c){const actor=c.actor==='player'?'Player':scene.actors.find(a=>a.id===c.actor)?.name??'Actor';return c.name?.trim()||({camera:'Camera shot',move:`${actor}: walk`,teleport:`${actor}: teleport`,face:`${actor}: face`,animation:`${actor}: ${c.animationIdName||'animation'}`,say:`${actor}: ${c.text||'speech'}`,caption:`${actor}: ${c.text||'timed chatbox'}`,dialogue:project.dialogues.find(d=>d.id===c.dialogueId)?.name||'Choose conversation',fade:c.text==='in'?'Fade in':'Fade out',sound:c.soundIdName||'Sound',music:'Music',equip:`${actor}: ${c.unequip?'remove gear':c.itemName||'equip'}`,attack:`${actor}: attack`,death:`${actor}: death`,wait:'Pause',graphic:'Graphic'})[c.type]||CUE_NAMES[c.type];}
export function timelineRows(scene){return SCENE_TRACKS.map(([id,name])=>{const ends=[],clips=scene.cues.map((cue,index)=>({cue,index,duration:cueDuration(scene,cue)})).filter(row=>cueTrack(row.cue)===id).sort((a,b)=>a.cue.tick-b.cue.tick||a.index-b.index);for(const row of clips){let lane=ends.findIndex(end=>end<=row.cue.tick);if(lane<0)lane=ends.length;ends[lane]=row.cue.tick+row.duration;row.lane=lane;}return {id,name,clips,lanes:Math.max(1,ends.length)};});}
export function editCueTiming(scene,c,{tick=c.tick,duration,edge}={}){
 const span=cueDuration(scene,c),end=c.tick+span;tick=Math.max(0,Math.min(5999,Math.round(tick)));
 if(edge==='start'){tick=Math.min(end-1,tick);duration=end-tick;}
 if(duration!==undefined){if(!canTrimCue(c))throw new Error('This action follows gameplay timing. Move it or change its destination instead.');duration=Math.max(1,Math.min(6000-tick,Math.round(duration)));c.duration=duration;if(['fade','wait'].includes(c.type))c.ticks=duration;}
 c.tick=tick;scene.timing='tracks';scene.duration=Math.max(scene.duration,Math.min(6000,tick+(duration??span)));
 return c;
}
export function cameraPose(c,tick){
 const end=c.cameraEnd;if(!end||!c.motion||c.motion==='cut')return c;let t=Math.max(0,Math.min(1,(tick-c.tick)/Math.max(1,(c.duration??4)-1)));if(c.motion==='ease')t=t*t*(3-2*t);const out={...c};for(const key of ['x','y','height','lookX','lookY','lookHeight'])out[key]=c[key]+((end[key]??c[key])-c[key])*t;
 if(c.motion==='arc'){const control=c.cameraControl??{x:(c.x+end.x)/2,y:(c.y+end.y)/2,height:(c.height+end.height)/2+(c.arcHeight??200)};for(const key of ['x','y','height'])out[key]=(1-t)*(1-t)*c[key]+2*(1-t)*t*control[key]+t*t*end[key];}return out;
}
export function frameCamera(actor,preset='wide',yaw=.45,size=1){const distance=({wide:1000,close:420,shoulder:300})[preset]??1000,scale=Math.max(1,Math.min(5,size)),height=({wide:650,close:240,shoulder:200})[preset]??650;return {x:Math.max(0,Math.min(16383,Math.round(actor.x-Math.sin(yaw)*distance*scale/128))),y:Math.max(0,Math.min(16383,Math.round(actor.y-Math.cos(yaw)*distance*scale/128))),z:actor.z??0,height:height*scale,lookX:Math.round(actor.x),lookY:Math.round(actor.y),lookHeight:120*scale,speed:8};}
