import {animationDuration} from '/shared/animation-project.mjs';
export function createAnimationTimeline({state,$,element,button,mutate,seek,selectKey,status}){
    let clipboard=null;
    const start=i=>state.project.frames.slice(0,i).reduce((n,f)=>n+f.duration,0);
    const snap=n=>Math.round(n/Number($('snap-time').value))*Number($('snap-time').value);
    function render(){const p=state.project;if(!p)return;const duration=animationDuration(p),width=Math.max(650,Math.min(3000,duration*.45));$('tracks').style.setProperty('--track-width',`${width}px`);
        $('duration').textContent=`/ ${duration} ms`;$('cursor').max=duration-20;$('scrub').max=duration-20;$('cursor').value=state.cursor;$('scrub').value=state.cursor;
        const row=(name,content)=>element('div',{className:'track-row'},element('div',{className:'track-label',textContent:name}),content),content=()=>element('div',{className:'track-content'}),ruler=content();
        for(let time=0;time<=duration;time+=duration>6000?600:100){const tick=element('span',{className:`tick ${time%600===0?'server':''}`,style:`left:${time/duration*100}%`,textContent:time%600===0||duration<2000?`${(time/1000).toFixed(1)}s`:''});ruler.append(tick);}
        ruler.onclick=e=>{const r=ruler.getBoundingClientRect();seek(snap((e.clientX-r.left)/r.width*duration));};$('ruler').replaceChildren(row('Seconds / server ticks',ruler));
        function keys(container,channel=null){
            p.frames.forEach((f,i)=>{if(channel!==null&&i&&(f.mask?!f.mask.includes(channel):JSON.stringify(f.values[channel])===JSON.stringify(p.frames[i-1].values[channel])))return;
                const b=button(`Key ${i+1}`,event=>selectKey(i,event.shiftKey),{className:'key',style:`left:${start(i)/duration*100}%`,'aria-pressed':state.keys.has(i),'aria-label':`${channel===null?'Pose':p.channels[channel].name} key ${i+1} at ${start(i)} ms`,title:`Key ${i+1} · ${start(i)} ms`});
                b.draggable=true;b.ondragstart=e=>{e.dataTransfer.setData('text/animation-key',String(i));state.dragKey=i;};b.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();moveKey(i,start(i)+(e.key==='ArrowLeft'?-1:1)*Number($('snap-time').value));}};container.append(b);
            });container.ondragover=e=>e.preventDefault();container.ondrop=e=>{e.preventDefault();const i=Number(e.dataTransfer.getData('text/animation-key'));if(!Number.isInteger(i))return;const r=container.getBoundingClientRect();moveKey(i,snap((e.clientX-r.left)/r.width*duration));};container.append(element('i',{className:'playhead',style:`left:${state.cursor/duration*100}%`}));
        }
        const full=content();keys(full);$('frames').replaceChildren(row('Full pose',full));
        const joints=state.rig?.joints??[];$('joint-tracks').replaceChildren(...joints.filter(j=>state.joints.size?state.joints.has(j.id):true).slice(0,12).map(j=>{const c=content();keys(c,j.channel);return row(j.name,c);}));
        const markers=content();for(const m of p.markers)markers.append(button(m.name||m.type,()=>seek(m.time),{className:'marker-pin',style:`left:${m.time/duration*100}%`,title:`${m.time} ms · ${m.type}`}));$('marker-track').replaceChildren(row('Timing / effects',markers));
        $('selection-info').textContent=`${state.keys.size} key${state.keys.size===1?'':'s'} selected. Shift-click adds keys; drag to change time.`;
    }
    function moveKey(index,time){if(index===0){status('The first pose stays at time zero.');return;}mutate(()=>{const p=state.project,previous=start(index-1),next=start(index)+p.frames[index].duration,newTime=Math.max(previous+20,Math.min(next-20,Math.round(time/20)*20)),delta=newTime-start(index);p.frames[index-1].duration+=delta;p.frames[index].duration-=delta;state.key=index;state.cursor=newTime;});}
    $('duplicate-frame').onclick=()=>mutate(()=>{const indices=[...state.keys].sort((a,b)=>b-a);for(const index of indices)state.project.frames.splice(index+1,0,structuredClone(state.project.frames[index]));state.key=Math.min(...indices)+1;state.keys=new Set([state.key]);});
    $('delete-frame').onclick=()=>mutate(()=>{const p=state.project;if(state.keys.size>=p.frames.length)throw new Error('Keep at least one pose.');for(const index of [...state.keys].sort((a,b)=>b-a))p.frames.splice(index,1);state.key=Math.min(state.key,p.frames.length-1);state.keys=new Set([state.key]);for(const marker of p.markers)marker.time=Math.min(marker.time,animationDuration(p));});
    $('reverse').onclick=()=>mutate(()=>{state.project.frames.reverse();const duration=animationDuration(state.project);for(const marker of state.project.markers)marker.time=duration-marker.time;state.key=0;state.keys=new Set([0]);});
    for(const [id,delta]of [['move-earlier',-1],['move-later',1]])$(id).onclick=()=>mutate(()=>{const next=state.key+delta,frames=state.project.frames;if(next<0||next>=frames.length)return;[frames[state.key],frames[next]]=[frames[next],frames[state.key]];state.key=next;state.keys=new Set([next]);});
    $('copy-keys').onclick=()=>{clipboard=[...state.keys].sort((a,b)=>a-b).map(i=>structuredClone(state.project.frames[i]));status(`Copied ${clipboard.length} keys.`);};
    $('paste-keys').onclick=()=>mutate(()=>{if(!clipboard)throw new Error('Copy some keys first.');if(clipboard[0].values.length!==state.project.channels.length)throw new Error('These keys use different joint channels.');state.project.frames.splice(state.key+1,0,...structuredClone(clipboard));state.key++;state.keys=new Set(clipboard.map((_,i)=>state.key+i));});
    return {render,moveKey,updateCursor(){const p=state.project;if(!p)return;$('cursor').value=state.cursor;$('scrub').value=state.cursor;for(const node of document.querySelectorAll('.playhead'))node.style.left=`${state.cursor/animationDuration(p)*100}%`;}};
}
