// The desk is a small subset of an X32 Rack. Each call uses a separate
// full-duplex USB interface, with direct monitoring off. Model mono feeds.
export const queries = {
  ports: `MATCH (a:Point), (b:Point), (c:Cable)
WHERE a.direction = 'out' AND b.direction = 'in'
  AND a.desk <> b.desk AND a.signal = b.signal
  AND a.connector = c.start AND b.connector = c.end
  AND a.used = false AND b.used = false AND c.used = false
RETURN a.id AS src, b.id AS dst, c.id AS cable
ORDER BY src, dst, cable`,
  possible: `MATCH p = (s:Point)-[:FEEDS*1..9]->(d:Point)
WHERE s.kind = 'source' AND d.kind = 'listener'
RETURN s.person AS source, d.person AS listener,
  [n IN nodes(p) | n.id] AS points,
  [r IN relationships(p) | r.id] AS links`,
  sends: `MATCH p = (s:Point)-[:FEEDS*1..9]->(d:Point), (q:Rule)
WHERE s.kind = 'source' AND d.kind = 'listener'
  AND q.source = s.person AND q.listener = d.person
UNWIND relationships(p) AS edge
WITH edge, q WHERE edge.kind = 'send'
RETURN DISTINCT edge.id AS id, q.required AS required`,
  active: `MATCH p = (s:Point)-[:FEEDS*1..9]->(d:Point)
WHERE s.kind = 'source' AND d.kind = 'listener'
  AND all(r IN relationships(p) WHERE r.enabled AND (r.resource = '' OR r.resource <> $cut))
RETURN s.person AS source, d.person AS listener,
  [n IN nodes(p) | n.id] AS points,
  [r IN relationships(p) | r.id] AS links`,
  rules: `MATCH (r:Rule) RETURN r.source AS source, r.listener AS listener, r.required AS required`,
  nodes: `MATCH (n:Point) RETURN n.id AS id, n.name AS name, n.col AS col, n.person AS person, n.kind AS kind ORDER BY id`,
  links: `MATCH (a:Point)-[r:FEEDS]->(b:Point)
RETURN a.id AS src, b.id AS dst, r.id AS id, r.name AS name,
  r.kind AS kind, r.enabled AS enabled, r.resource AS resource`,
};

export function people({panel,guests,online,questions,roomQuestions}) {
  const local = [{id:'host',name:'Host',clip:'host'}];
  for (let i=1;i<=panel;i++) local.push({id:'panel'+i,name:'Panelist '+i,clip:'panel'});
  if (roomQuestions) local.push({id:'qa',name:'Room Q&A',clip:'room'});
  if (local.length>4) throw Error('All four mic inputs are needed for the stage. Remove a panelist to free one for room questions.');
  const remote = [];
  for (let i=1;i<=guests;i++) remote.push({id:'guest'+i,name:guests===1?'Remote guest':'Guest '+i,clip:'guest'});
  if (online) remote.push({id:'online',name:'Online audience',clip:questions?'online':null});
  return {local,remote,sources:[...local,...remote.filter(p=>p.clip)],listeners:[{id:'room',name:'Room'},...remote]};
}

function equipment(options) {
  const {local,remote,sources,listeners} = people(options);
  const nodes=[], links=[], cables=[], rules=[];
  function point(id,name,col,kind='internal',person='',socket={}) {
    nodes.push({id,name,col,kind,person,direction:'',signal:'',connector:'',desk:false,...socket});
    return id;
  }
  function wire(src,dst,resource='',name='') {
    links.push({id:src+'>'+dst,src,dst,kind:'fixed',resource,name,enabled:true});
  }
  function socket(direction,signal,connector,desk=false) { return {direction,signal,connector,desk}; }
  for (const s of sources) {
    point('src-'+s.id,s.name,0,'source',s.id);
    for (const d of listeners) rules.push({source:s.id,listener:d.id,required:s.id!==d.id});
  }
  for (const d of listeners) point('hear-'+d.id,d.name,5,'listener',d.id);
  for (const m of local) {
    wire('src-'+m.id,point('mic-'+m.id,m.name+' mic',1,'port',m.id,socket('out','mic','XLR')));
    cables.push({id:m.id+'-lead',start:'XLR',end:'XLR'});
  }
  for (const r of remote) {
    const usb=r.id+'-usb', name=r.name+' USB connection';
    wire(point('return-'+r.id,r.name+' interface in',4,'port',r.id,socket('in','return','TRS')),'hear-'+r.id,usb,name);
    cables.push({id:r.id+'-return',start:'XLR',end:'TRS'});
    if (r.clip) {
      wire('src-'+r.id,point('play-'+r.id,r.name+' interface out',1,'port',r.id,socket('out','line','TRS')),usb,name);
      cables.push({id:r.id+'-input',start:'TRS',end:'TRS'});
    }
  }
  for (let i=1;i<=options.speakers;i++) {
    const id='speaker'+i;
    wire(point(id,'Speaker '+i,4,'port','room',socket('in','room','XLR')),'hear-room');
    cables.push({id:id+'-lead',start:'XLR',end:'XLR'});
  }
  // Spare sockets are deliberately present. Cypher selects compatible free ends.
  for (let i=1;i<=4;i++) {
    point('in'+i,'Mic input '+i,2,'port','',socket('in','mic','XLR',true));
    point('aux'+i,'Aux input '+i,2,'port','',socket('in','line','TRS',true));
    point('bus'+i,'Bus '+i+' · Out '+i,3,'port','',socket('out','return','XLR',true));
  }
  point('main','Room mix',3,'bus');
  for (const i of [7,8]) {
    // Combine the assigned main bus and socket into a single graph step.
    wire('main',point('out'+i,'Main out '+i,3,'port','',socket('out','room','XLR',true)));
  }
  return {nodes,links,cables,rules};
}

function check(rules,paths) {
  return rules.map(rule=>{
    const heard=paths.some(p=>p.source===rule.source && p.listener===rule.listener);
    return {...rule,heard,ok:heard===rule.required};
  });
}

export function conference(RelateDb, options) {
  const db=new RelateDb();
  function query(statement,params={}) {
    const result=JSON.parse(db.execute(statement,JSON.stringify(params)));
    if (result.error) throw Error(result.error);
    return result.rows ?? [];
  }
  try {
    const {nodes,links,cables,rules}=equipment(options);
    query(`UNWIND $rows AS n CREATE (:Point {id:n.id,name:n.name,col:n.col,kind:n.kind,person:n.person,
      direction:n.direction,signal:n.signal,connector:n.connector,desk:n.desk,used:false})`,{rows:nodes});
    query('UNWIND $rows AS c CREATE (:Cable {id:c.id,start:c.start,end:c.end,used:false})',{rows:cables});
    query('UNWIND $rows AS r CREATE (:Rule {source:r.source,listener:r.listener,required:r.required})',{rows:rules});
    const ports=[];
    const names=new Map(nodes.map(n=>[n.id,n.name]));
    while (ports.length<cables.length) {
      const matches=query(queries.ports);
      const retained=(options.priorPorts ?? []).map(old=>matches.find(p=>
        p.src===old.src && p.dst===old.dst && p.cable===old.cable)).find(Boolean);
      const pair=retained ?? matches.find(p=>{
        const owner=p.cable.split('-')[0];
        return [p.src,p.dst].some(id=>id===owner || id.endsWith('-'+owner));
      }) ?? matches[0];
      if (!pair) throw Error('No compatible free port and cable remain for this conference.');
      query('MATCH (a:Point {id:$src}), (b:Point {id:$dst}), (c:Cable {id:$cable}) SET a.used=true, b.used=true, c.used=true',pair);
      ports.push(pair);
      const {src,dst,cable}=pair;
      const resource=src.startsWith('out') ? dst : cable;
      links.push({id:src+'>'+dst,src,dst,resource,kind:'cable',name:names.get(src)+' → '+names.get(dst),enabled:true});
    }
    // All occupied input channels can feed the main mix or any occupied bus.
    const inputs=nodes.filter(n=>n.desk && n.direction==='in' && ports.some(p=>p.dst===n.id));
    const buses=['main',...ports.filter(p=>p.src.startsWith('bus')).map(p=>p.src)];
    for (const input of inputs) for (const bus of buses) {
      const id=input.id+'>'+bus;
      links.push({id,src:input.id,dst:bus,resource:id,kind:'send',name:input.name+' → '+names.get(bus),enabled:false});
    }
    query(`UNWIND $rows AS r MATCH (a:Point {id:r.src}), (b:Point {id:r.dst})
      CREATE (a)-[:FEEDS {id:r.id,resource:r.resource,name:r.name,kind:r.kind,enabled:r.enabled}]->(b)`,{rows:links});
    const possible=query(queries.possible);
    const requirements=query(queries.rules);
    const decisions=query(queries.sends);
    const forbidden=new Set(decisions.filter(row=>!row.required).map(row=>row.id));
    const desired=new Set(decisions.filter(row=>row.required && !forbidden.has(row.id)).map(row=>row.id));
    const safe=links.filter(link=>link.kind==='send' && desired.has(link.id));
    // Keep the accepted mix when the organizer changes the requirements.
    const prior=new Set(options.enabled ?? safe.map(link=>link.id));
    const changes=safe.filter(link=>!prior.has(link.id));
    function enable(selected) {
      query('MATCH ()-[r:FEEDS]->() WHERE r.kind = "send" SET r.enabled=false');
      if (selected.length) query('UNWIND $ids AS id MATCH ()-[r:FEEDS]->() WHERE r.id=id SET r.enabled=true',{ids:selected.map(l=>l.id)});
    }
    enable(safe);
    const verified=check(requirements,query(queries.active,{cut:''}));
    if (!verified.every(c=>c.ok)) throw Error('No verified mix satisfies every listener.');
    if (options.mute?.length) {
      const mutedInputs=new Set(ports.filter(p=>options.mute.some(id=>p.src==='play-'+id || p.src==='mic-'+id)).map(p=>p.dst));
      enable(safe.filter(link=>!mutedInputs.has(link.src)));
    } else if (!options.apply) enable(links.filter(link=>link.kind==='send' && prior.has(link.id)));
    const cut=options.cut ?? '';
    const paths=query(queries.active,{cut});
    const checks=check(requirements,paths);
    const edges=query(queries.links);
    const risks=[];
    if (options.rank) {
      const resources=new Map(edges.filter(l=>l.enabled && l.resource).map(l=>[l.resource,l]));
      for (const [id,link] of resources) {
        const after=check(requirements,query(queries.active,{cut:id}));
        risks.push({id,name:link.name,kind:link.kind==='send'?'Mixer send':'Connection',
          broken:after.filter((c,i)=>checks[i].ok && !c.ok)});
      }
      risks.sort((a,b)=>b.broken.length-a.broken.length);
    }
    return {ports,paths,possible,decisions,checks,changes,risks,nodes:query(queries.nodes),links:edges,cut};
  } finally { db.free(); }
}
