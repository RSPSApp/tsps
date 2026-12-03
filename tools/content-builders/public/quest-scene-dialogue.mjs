import {cueDuration} from '/shared/quest-timeline.mjs';

/** A reading checkpoint in the authoring preview; quest effects run only in game. */
export function createSceneDialoguePreview({el,button,scene,project,host,portrait,status}) {
    host.querySelectorAll('.scene-chatbox').forEach(node=>node.remove());
    const box=el('div',{class:'scene-chatbox',hidden:true,'aria-label':'Cutscene dialogue preview'});
    host.append(box);
    let start=0,current=null,queue=[],seen=new Set(),visual=null,visits=0;
    const actorFor=c=>c.actor==='player'?{name:'Player'}:scene.actors.find(a=>a.id===c.actor);
    const clear=()=>{box.hidden=true;box.replaceChildren();visual=null;};
    function reset(tick=0){start=tick;current=null;queue=[];seen=new Set();visits=0;clear();}
    function frame(node,label,speaker){
        clear();box.hidden=false;
        box.append(el('small',{class:'scene-chatbox-state',text:label}),el('strong',{text:speaker}),el('p',{class:'scene-chatbox-text',text:node.text}));
        if(node.speaker==='npc')portrait(box,node);
    }
    function nextConversation(){
        current=queue.shift()??null;if(!current){clear();return;}
        current.dialogue=project.dialogues.find(d=>d.id===current.cue.dialogueId);
        if(!current.dialogue){status('Choose a conversation for this clip before previewing it.',true);nextConversation();return;}
        showLine(current.dialogue.entry);
    }
    function showLine(id){
        const node=current?.dialogue.nodes.find(n=>n.id===id);
        if(!node){nextConversation();return;}
        if(++visits>300){status('This preview reached the conversation line limit.',true);reset();return;}
        current.node=node;
        const entity=project.entities.find(e=>e.id===node.entityId),actor=scene.actors.find(a=>a.entityId===node.entityId||a.npcId===node.npcId);
        const speaker=node.speaker==='npc'?(node.speakerName||actor?.name||entity?.name||node.npcIdName||'Character'):node.speaker==='player'?'Player':node.speaker==='item'?'Item':'Narrator';
        frame(node,current.cue.pauseScene===false?'Scene continues':'Timeline paused',speaker);
        box.append(button('Continue',()=>{
            if(!node.choices.length){showLine(node.next);return;}
            box.replaceChildren(el('small',{class:'scene-chatbox-state',text:'Choose a response'}));
            for(const choice of node.choices)box.append(button(choice.text,()=>showLine(choice.stage?'':choice.next)));
            box.append(el('small',{text:'Test in game to check response requirements and quest effects.'}));
        },{class:'scene-chatbox-continue'}));
    }
    function advance(tick){
        const cues=scene.cues.filter(c=>c.type==='dialogue'&&!seen.has(c)&&c.tick>=start&&c.tick<=tick).sort((a,b)=>a.tick-b.tick);
        const hold=cues.find(c=>c.pauseScene!==false);if(hold)tick=hold.tick;
        for(const cue of cues){if(cue.tick>tick)break;seen.add(cue);queue.push({cue});}
        if(!current&&queue.length)nextConversation();
        update(tick);return tick;
    }
    function update(tick){
        if(current)return;
        const c=scene.cues.filter(c=>c.type==='caption'&&c.tick<=tick&&tick<c.tick+cueDuration(scene,c)).sort((a,b)=>b.tick-a.tick)[0];
        if(!c){if(visual)clear();return;}if(visual===c)return;
        const actor=actorFor(c),node={speaker:c.speaker==='narrator'?'narrator':c.actor==='player'?'player':'npc',npcId:actor?.npcId??0,text:c.text,expression:c.expression??'neutral'};
        frame(node,'Timed chatbox',c.speaker==='narrator'?'Narrator':actor?.name??'Actor');visual=c;
    }
    return {reset,advance,update,get paused(){return current?.cue.pauseScene!==false&&!!current||queue.some(v=>v.cue.pauseScene!==false);},get waiting(){return !!current||!!queue.length;}};
}
