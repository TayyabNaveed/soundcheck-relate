import {people,queries} from './graph.js';
import * as audio from './audio.js';

const $=id=>document.getElementById(id);
const worker=new Worker('./worker.js',{type:'module'});
let options, result, seat='room', busy=false, failure=null, questionOnly=false;
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const button=(act,label,attrs='')=>`<button data-act="${act}" ${attrs}>${label}</button>`;
const name=id=>[...people(options).sources,...people(options).listeners].find(p=>p.id===id)?.name ?? id;
let queue=Promise.resolve();
function calculate(input){
  const job=queue.then(()=>request(input));
  queue=job.catch(()=>{});
  return job;
}
function request(input){
  return new Promise((resolve,reject)=>{
    worker.onmessage=({data})=>data.error ? reject(Error(data.error)) : resolve(data.result);
    worker.onerror=event=>reject(Error(event.message || 'Reload to reconnect to Relate.'));
    worker.postMessage(input);
  });
}
async function run(work) {
  if (busy) return;
  busy=true;
  $('status').textContent='';
  try { await work(); }
  catch(error) {
    $('dialog').close();
    $('status').textContent=error.message;
  } finally {
    busy=false;
    document.body.removeAttribute('aria-busy');
  }
}
function modal(title,html) {
  $('dialog-title').textContent=title;
  $('content').innerHTML=html;
  if (!$('dialog').open) $('dialog').showModal();
  $('dialog').scrollTop=0;
}
// The applied snapshot owns the equipment. Auditioning only changes the monitor.
let applied, undo, draft, proposal, audition='', bookmark, tab='requirements';
let generation=0, timer, error='', pending=false;
const control=act=>document.querySelector('[data-act="'+act+'"]');
const fields=[...$('requirements').querySelectorAll('input,select')];
const dirty=()=>JSON.stringify(draft)!==JSON.stringify(applied.options);
function invalidate(){
  clearTimeout(timer);
  generation++;
  proposal=null; pending=false; error='';
}
function resetDraft(){
  invalidate();
  draft={...applied.options};
  for(const field of fields){
    if(field.type==='checkbox') field.checked=draft[field.id];
    else field.value=draft[field.id] ?? '';
  }
}
function snapshot(input,data){return {options:input,result:data}}
function listenTo(state,listen=seat,solo=questionOnly,play=audio.playing()){
  options=state.options;result=state.result;
  seat=people(options).listeners.some(p=>p.id===listen)?listen:'room';
  questionOnly=Boolean(options.questions && solo);
  audio.stop();
  render();
  if(play) startAudio().catch(e=>$('status').textContent=e.message);
}
function endPreview(){
  if(!audition) return;
  audition='';
  listenTo(applied,bookmark.seat,bookmark.solo,bookmark.play);
}
function edit(){
  if(!applied || failure) return;
  endPreview();
  invalidate();
  for(const f of fields) draft[f.id]=f.type==='checkbox'?f.checked:f.value===''?null:Number(f.value);
  if(!draft.online){
    draft.questions=$('questions').checked=false;
    draft.onlineCount=null;$('onlineCount').value='';
  }
  if(fields.some(f=>!f.validity.valid || (f.value && f.type==='number' && !Number.isSafeInteger(+f.value))))
    error='Enter a positive whole number or leave attendance blank.';
  else if(dirty()){
    pending=true;
    const token=generation;
    timer=setTimeout(()=>preview(token,{...draft}),120);
  }
  sidebar();
}
$('requirements').oninput=edit;

async function preview(token,input){
  try{
    const next=await calculate({...input,priorPorts:applied.result.ports});
    if(token!==generation)return;
    const mute=input.questions && !applied.options.questions?['online']:[];
    const before=mute.length?await calculate({...input,priorPorts:next.ports,mute}):null;
    if(token===generation) proposal={next,before};
  }catch(e){if(token===generation)error=e.message}
  finally{if(token===generation){pending=false;sidebar()}}
}
function inventory(state){
  const {local,remote}=people(state.options);
  const items=new Map([['desk','X32 Rack mixer']]);
  for(const p of local) items.set(p.id,p.name+' microphone');
  for(const p of remote) items.set(p.id,p.name+' USB interface');
  for(let i=1;i<=state.options.speakers;i++)items.set('speaker'+i,'Room speaker '+i);
  const labels=new Map(state.result.nodes.map(n=>[n.id,n.name]));
  const patches=new Map(state.result.ports.map(p=>[p.cable,labels.get(p.src)+' → '+labels.get(p.dst)]));
  const sends=new Map(state.result.links.filter(l=>l.kind==='send' && l.enabled).map(l=>[l.id,l.name]));
  return {items,patches,sends};
}
const rows=values=>Array.from(values,v=>'<p>'+escape(v)+'</p>').join('');
function changes(current){
  const next=inventory(snapshot(draft,proposal.next)), lines=[];
  for(const [id,label] of next.items)if(!current.items.has(id))lines.push('Add '+label);
  for(const [id,label] of current.items)if(!next.items.has(id))lines.push('Remove '+label);
  for(const [id,label] of next.patches)if(current.patches.get(id)!==label)
    lines.push((current.patches.has(id)?'Repatch ':id.endsWith('-input')?'Add TRS lead · ':id.endsWith('-return')?'Add XLR to TRS lead · ':'Add XLR lead · ')+label);
  for(const [id,label] of current.patches)if(!next.patches.has(id))lines.push('Disconnect '+label);
  const sends=[];
  for(const [id,label] of next.sends)if(!current.sends.has(id))sends.push('Enable '+label);
  for(const [id,label] of current.sends)if(!next.sends.has(id))sends.push('Disable '+label);
  const count=proposal.next.checks.length;
  let html='<b class="good">Proposed mix · '+count+' of '+count+' checks pass</b>';
  let details=lines.length?rows(lines):'<p>No gear changes needed.</p>';
  if(sends.length)details+='<details><summary>'+sends.length+' mixer send changes</summary>'+rows(sends)+'</details>';
  if(draft.roomCount!==applied.options.roomCount)details+='<p>Check room coverage at the venue. Adjust speaker count separately.</p>';
  if(draft.online)details+='<p>All viewers share one feed. '+(current.items.has('online')?'Reuse its USB interface.':'')+'</p>';
  if(proposal.before){
    const labels=new Map(people(draft).listeners.map(p=>[p.id,p.name]));
    const missing=proposal.before.checks.filter(c=>!c.ok).map(c=>labels.get(c.listener));
    html+='<p>Before routing, these listeners miss the question — '+missing.join(', ')+'. The proposed mix connects them and excludes the viewer’s own return.</p>';
    html+='<div class="compare">'+button('before','Listen before fix','aria-pressed="'+(audition==='before')+'"')+button('after','Hear proposed mix','aria-pressed="'+(audition==='after')+'"')+'</div>';
  }
  if(audition)html+=button('back','Return to live setup');
  return html+details;
}
function sidebar(){
  const current=inventory(applied);
  for(const t of ['requirements','gear']){
    $(t).hidden=tab!==t;
    control(t).setAttribute('aria-pressed',String(tab===t));
  }
  $('viewers').hidden=!draft.online;
  for(const f of fields)f.disabled=Boolean(failure);
  $('gear').innerHTML='<small>INSTALLED</small>'+rows(current.items.values())+'<small>CONNECTIONS</small>'+rows(current.patches.values())+'<details><summary>Active mixer sends</summary>'+rows(current.sends.values())+'</details>';
  const focused=document.activeElement?.dataset.act;
  $('proposal').innerHTML=failure?'Restore the setup to edit requirements.':error?'<p class="bad">'+escape(error)+'</p>':pending?'Checking the proposed setup in Relate…':proposal?changes(current):'<b>Setup is current</b><p>Change a requirement to see which connections and equipment you need.</p>';
  if(focused && document.activeElement===document.body)control(focused)?.focus({preventScroll:true});
  control('apply').disabled=!!failure || !proposal;
  control('discard').disabled=!!failure || (!dirty() && !error);
  control('undo').disabled=!!failure || !undo || dirty();
  control('risks').disabled=!!failure || !!audition;
}
function story(){
  const broken=result.checks.filter(c=>!c.ok);
  $('phase').textContent=failure?'FAILURE PREVIEW':audition==='before'?'PREVIEW · BEFORE ROUTING':audition?'PREVIEW · PROPOSED MIX':'LIVE SETUP';
  $('title').textContent=failure?failure.name:broken.length?'The question is missing from the mix':'Conference rehearsal';
  const counts=[options.roomCount && options.roomCount+' in the room',options.onlineCount && options.onlineCount+' online'].filter(Boolean);
  $('story').textContent=broken.length?broken.map(describe).join(' · '):[...counts,'All listening checks pass'].join(' · ');
  $('next').innerHTML=failure?button('restore','Restore setup','class="primary"'):'';
  $('checks').textContent=(result.checks.length-broken.length)+' / '+result.checks.length+' listening checks pass';
  $('summary').textContent='Relate · '+result.paths.length+' live paths · '+result.ports.length+' matched cables';
  sidebar();
}

function stage() {
  const {local,remote}=people(options);
  const items=local.map((p,i)=>({...p,x:p.id==='qa'?12:50+(i-(local.length-1-Number(options.roomQuestions))/2)*15,y:p.id==='qa'?68:25,type:'person'}));
  for (const [i,p] of remote.entries()) items.push({...p,x:p.id==='online'?12:88,y:p.id==='online'?37:23+i*34,type:'screen'});
  items.push({id:'desk',name:'X32 Rack',x:50,y:55,type:'desk'},
    {id:'room',name:'Room',x:50,y:85,type:'room'});
  for(let i=1;i<=options.speakers;i++) items.push({id:'speaker'+i,name:'Speaker '+i,x:i===1?28:72,y:64,type:'speaker'});
  const lines=items.filter(p=>p.id!=='desk' && p.id!=='room').map(p=>{
    const x=p.x*10, y=p.y*5;
    const incoming=`M ${x} ${y} Q ${x} 275 500 275`;
    const outgoing=`M 500 275 Q ${x} 275 ${x} ${y}`;
    const d=p.type==='speaker' ? outgoing+' L 500 425' : incoming;
    return `<path data-line="${p.id}" d="${d}"/>`;
  });
  $('stage').innerHTML=`<div class="deck"><span>ON STAGE</span></div><div class="chairs"></div>
    <svg viewBox="0 0 1000 500" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg>
    ${items.map(p=>`<div class="node ${p.type}" data-node="${p.id}" style="left:${p.x}%;top:${p.y}%">
      <div class="art"><i></i></div><b>${p.name}</b><small></small></div>`).join('')}`;
}

function render() {
  const focused=document.activeElement?.dataset;
  audio.route(result.paths,seat);
  story();
  stage();
  $('listeners').innerHTML=people(options).listeners.map(p=>button('seat',p.name,
    `data-id="${p.id}" aria-pressed="${p.id===seat}"`)).join('');
  if (options.questions) $('listeners').innerHTML+=button('solo',questionOnly?'Play full discussion':'Replay question','class="solo"');
  if(focused?.act==='seat')document.querySelector('[data-act=seat][data-id='+seat+']')?.focus({preventScroll:true});
  if(focused?.act==='solo')control('solo')?.focus({preventScroll:true});
  lastFrame='';
  tickView();
}
async function startAudio() {
  const sources=people(options).sources;
  await audio.play(questionOnly?sources.filter(s=>s.id==='online'):sources);
}
let lastFrame='';
function tickView() {
  const {speaker,level}=audio.activity();
  $('level').value=level;
  const key=[speaker,seat,audio.playing()].join('/');
  if (key===lastFrame || !result) return;
  lastFrame=key;
  const paths=result.paths.filter(p=>p.source===speaker);
  const heard=paths.some(p=>p.listener===seat);
  $('voice').textContent=speaker ? name(speaker)+(heard?' · Heard here':' · Silent here') :
    audio.playing()?'Listening…':'Ready to listen';
  document.querySelector('[data-act="play"]').textContent=audio.playing()?'■ Stop':'▶ Play';
  const active=new Set();
  for (const path of paths) {
    active.add(path.source);
    active.add(path.listener);
    active.add('desk');
    for (const point of path.points) if (point.startsWith('speaker')) active.add(point);
  }
  for (const node of $('stage').querySelectorAll('[data-node]')) {
    const id=node.dataset.node;
    node.classList.toggle('speaking',id===speaker);
    node.classList.toggle('receiving',active.has(id) && id!==speaker);
    node.classList.toggle('seat',id===seat);
    node.querySelector('small').textContent=id===speaker?'Speaking':id===seat?'Listening here':'';
  }
  for (const line of $('stage').querySelectorAll('[data-line]')) {
    line.classList.toggle('live',active.has(line.dataset.line));
    line.classList.toggle('reverse',line.dataset.line!==speaker && !line.dataset.line.startsWith('speaker'));
  }
}
function tick(){tickView();requestAnimationFrame(tick);}
tick();

function describe(c) {
  return name(c.listener)+(c.required?' cannot hear ':' hears an unwanted return from ')+name(c.source);
}
function checks() {
  modal('Who hears whom?',result.checks.map(c=>`<p class="row"><span>${name(c.source)} → ${name(c.listener)}</span>
    <b class="${c.ok?'good':'bad'}">${c.required?(c.heard?'Heard':'Missing'):(c.heard?'Echo':'Own voice excluded')}</b></p>`).join(''));
}
let risks=[],previousSeat,previousSolo;
async function rank() {
  if (failure) return;
  modal('What could break?','<p>Relate is testing each connection and active mixer send…</p>');
  const data=await calculate({...options,priorPorts:applied.result.ports,rank:true});
  risks=data.risks;
  if (!$('dialog').open) return;
  const peak=risks[0]?.broken.length ?? 0;
  const winners=risks.filter(r=>r.broken.length===peak);
  modal('What could break?',`<p>Each test removes one connection or active mixer send. The largest impact is <strong>${peak} newly broken checks</strong>${winners.length>1?' across '+winners.length+' tied changes':''}.</p>
    <p>Choose a change to hear it. A second speaker can keep the room reachable.</p>
    ${risks.map((r,i)=>button('cut',`<span>${r.name}<small>${r.kind}</small></span><b>${r.broken.length} broken</b>`,`class="risk" data-index="${i}"`)).join('')}`);
}

// Draw the actual signal points and FEEDS relationships returned by Relate.
// Only connected points are shown on the slide.
function graphSlide() {
  const diagram=$('content').querySelector('.graph svg').cloneNode(true);
  diagram.setAttribute('xmlns','http://www.w3.org/2000/svg');
  diagram.setAttribute('viewBox','0 0 1280 720');
  diagram.setAttribute('width','1280');
  diagram.setAttribute('height','720');
  const body=diagram.innerHTML;
  const focus=questionOnly ? 'Online question → '+name(seat) : 'Listening as '+name(seat);
  diagram.innerHTML=`<style>
    text{font:12px system-ui,sans-serif;fill:#f3efdf;text-anchor:middle}
    rect{fill:#30362d;stroke:#6f7966}
    path{fill:none;stroke:#666e61;stroke-width:1.6}
    path.live{stroke:#8ee2bc;stroke-width:3}
    path.off{stroke-dasharray:4 5;opacity:.38}
    .heading{font-size:34px;font-weight:600;text-anchor:start}
    .note{font-size:17px;text-anchor:start;fill:#c8cbbc}
  </style><rect width="1280" height="720" style="fill:#141713;stroke:none"/>
  <text class="heading" x="50" y="68">Soundcheck · ${escape(focus)}</text>
  <text class="note" x="50" y="105">${escape($('title').textContent)} · ${escape($('checks').textContent)}</text>
  <g transform="translate(50 135)">${body}</g>
  <text class="note" x="50" y="632">Green shows the selected live paths. Dashed links are inactive.</text>
  <text class="note" x="50" y="670">Relate WASM · ${result.paths.length} active paths across all listeners · ${result.links.length} signal links</text>`;
  return new XMLSerializer().serializeToString(diagram);
}

function downloadSlide() {
  const url=URL.createObjectURL(new Blob([graphSlide()],{type:'image/svg+xml'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='soundcheck-graph.svg';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function graph() {
  const used=new Set(result.links.flatMap(l=>[l.src,l.dst]));
  const nodes=result.nodes.filter(n=>used.has(n.id));
  const column=n=>n.id.startsWith('out')?4:n.col===4?5:n.col===5?6:n.col;
  const positions=new Map();
  for (let col=0;col<7;col++) {
    const group=nodes.filter(n=>column(n)===col);
    group.forEach((n,i)=>positions.set(n.id,[85+col*168,65+(i+.5)*365/group.length]));
  }
  const focus=result.paths.filter(p=>p.listener===seat && (!questionOnly || p.source==='online'));
  const live=new Set(focus.flatMap(p=>p.links));
  const lines=result.links.map(l=>{
    const [x,y]=positions.get(l.src),[a,b]=positions.get(l.dst);
    const off=!l.enabled || (result.cut && result.cut===l.resource);
    return `<path class="${off?'off':live.has(l.id)?'live':''}" d="M ${x} ${y} C ${(x+a)/2} ${y}, ${(x+a)/2} ${b}, ${a} ${b}"><title>${escape(l.name||l.id)}</title></path>`;
  });
  const boxes=nodes.map(n=>{
    const [x,y]=positions.get(n.id);
    return `<g transform="translate(${x},${y})"><rect x="-76" y="-17" width="152" height="34" rx="7"/><text y="4">${escape(n.name)}</text></g>`;
  });
  const evidence=[
    ['Find compatible ports',queries.ports,result.ports],
    ['Trace possible routes',queries.possible,result.possible],
    ['Match mixer sends to requirements',queries.sends,result.decisions],
    ['Verify active paths',queries.active,result.paths],
  ];
  modal('Inside Relate',`<p>${nodes.length} connected signal points · ${result.links.length} links · Green shows active routes ${questionOnly?'from online questions ':''}to ${name(seat)}. Dashed links are inactive.</p>
    <div class="graph"><svg viewBox="0 0 1180 450" role="img" aria-label="Signal graph from Relate">
      ${['Voices','Sources','Mixer inputs','Mixes','Outputs','Destinations','Listeners'].map((s,i)=>`<text x="${85+i*168}" y="36">${s}</text>`).join('')}
      ${lines.join('')}${boxes.join('')}</svg></div>
    ${button('slide','Save graph slide')}
    <p>One X32 Rack, room speakers and a USB audio interface per call. The demo models mono paths with direct monitoring off. Online questions share one moderated feed.</p>
    ${evidence.map(([title,query,rows],i)=>`<details><summary>${title} · ${rows.length} rows</summary><pre>${escape(query)}</pre>
      ${i===0?'<p>Repeated after each reservation. These are the selected matches.</p>':''}
      ${i===3?'<p>Excluded connection · '+escape(result.cut||'none')+'</p>':''}
      <pre>${escape(JSON.stringify(rows,null,2))}</pre></details>`).join('')}`);
}

const setupDialog=$('setup-dialog');
let setupSession=0;
setupDialog.onclose=()=>{
  if (!$('setup').hidden && !setupDialog.open) $('open-setup').focus();
};
$('open-setup').onclick=()=>{
  $('setup-error').textContent='';
  setupSession++;
  setupDialog.showModal();
};
$('close-setup').onclick=()=>setupDialog.close();
$('event').onsubmit=event=>{
  event.preventDefault();
  const session=setupSession;
  const values=Object.fromEntries(new FormData(event.target));
  run(async()=>{
    const input={panel:+values.panel,guests:+values.guests,speakers:+values.speakers,roomCount:null,roomQuestions:false,online:false,onlineCount:null,questions:false};
    $('setup-error').textContent='';
    let data;
    try {
      data=await calculate(input);
    } catch (error) {
      if (session===setupSession && setupDialog.open) $('setup-error').textContent=error.message;
      return;
    }
    if (session!==setupSession || !setupDialog.open) return;
    applied=snapshot(input,data);
    setupDialog.close();
    undo=null;tab='requirements';audition='';
    resetDraft();
    $('setup').hidden=true;$('rehearsal').hidden=$('tools').hidden=false;
    $('editor').hidden=false;control('toggle').textContent='Hide panel';control('toggle').setAttribute('aria-expanded','true');
    listenTo(applied,'room',false,false);
    $('title').focus();
  });
};
$('volume').oninput=event=>audio.setVolume(Number(event.target.value));
document.addEventListener('click',event=>{
  const target=event.target.closest('[data-act]');
  if (!target) return;
  const {act,id,index}=target.dataset;
  if (act==='close') { $('dialog').close();return; }
  run(async()=>{
    switch(act) {
      case 'reset':
        invalidate();applied=null;audio.stop();result=null;failure=null;questionOnly=false;
        $('setup').hidden=false;$('rehearsal').hidden=$('tools').hidden=true;$('open-setup').focus();break;
      case 'toggle':
        $('editor').hidden=!$('editor').hidden;
        target.textContent=$('editor').hidden?'Show panel':'Hide panel';
        target.setAttribute('aria-expanded',String(!$('editor').hidden));break;
      case 'requirements':case 'gear':tab=act;sidebar();break;
      case 'discard':endPreview();resetDraft();sidebar();break;
      case 'back':endPreview();break;
      case 'before':case 'after':
        if(!proposal?.before)return;
        if(!audition)bookmark={seat,solo:questionOnly,play:audio.playing()};
        audition=act;
        listenTo(snapshot(draft,act==='before'?proposal.before:proposal.next),seat,true,true);
        break;
      case 'apply':
        if(!proposal)return;
        undo=applied;applied=snapshot({...draft},proposal.next);
        audition='';resetDraft();listenTo(applied);break;
      case 'undo':
        if(!undo)return;
        applied=undo;undo=null;resetDraft();listenTo(applied);break;
      case 'seat': seat=id;render();break;
      case 'solo': questionOnly=!questionOnly;render();await startAudio();break;
      case 'play': if(audio.playing()) audio.stop();else await startAudio();break;
      case 'checks': checks();break;
      case 'graph': graph();break;
      case 'slide': downloadSlide();break;
      case 'risks': await rank();break;
      case 'cut': {
        previousSeat=seat;previousSolo=questionOnly;
        const risk=risks[Number(index)];
        const data=await calculate({...options,priorPorts:applied.result.ports,cut:risk.id});
        failure=risk;$('dialog').close();
        listenTo(snapshot(options,data),risk.broken[0]?.listener ?? seat,false);
        break;
      }
      case 'restore': failure=null;listenTo(applied,previousSeat,previousSolo);break;
    }
  });
});
