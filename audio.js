// Play the roll call locally. Only the accepted Relate paths open a gain.
let context, meter, master, sources=[], start=0, duration=0, token=0;
const buffers=new Map();
let paths=[],listener,volume=.65;
export function route(next,seat) {
  paths=next;
  listener=seat;
  for (const item of sources) {
    const audible=paths.some(p=>p.source===item.id && p.listener===listener);
    item.gain.gain.setTargetAtTime(audible?1:0,context.currentTime,.012);
  }
}
export function setVolume(value) {
  volume=value;
  if (master) master.gain.setTargetAtTime(volume,context.currentTime,.012);
}
export function stop() {
  token++;
  for (const item of sources) {
    item.player.stop();
    item.player.disconnect();
    item.gain.disconnect();
  }
  sources=[];
}
export async function play(people) {
  stop();
  const run=token;
  if (!context) {
    context=new AudioContext();
    meter=context.createAnalyser();
    master=context.createGain();
    master.gain.value=volume;
    master.connect(meter).connect(context.destination);
  }
  await context.resume();
  const clips=await Promise.all(people.map(async person=>{
    if (!buffers.has(person.clip)) {
      const response=await fetch('./audio/'+person.clip+'.wav');
      if (!response.ok) throw Error('Could not load a rehearsal voice.');
      buffers.set(person.clip,await context.decodeAudioData(await response.arrayBuffer()));
    }
    return buffers.get(person.clip);
  }));
  if (run!==token) return;
  const gap=Math.round(context.sampleRate*.28);
  const length=clips.reduce((n,clip)=>n+clip.length+gap,0);
  duration=length/context.sampleRate;
  start=context.currentTime+.05;
  let offset=0;
  sources=people.map((person,i)=>{
    const player=context.createBufferSource(), gain=context.createGain();
    player.buffer=context.createBuffer(1,length,context.sampleRate);
    player.buffer.copyToChannel(clips[i].getChannelData(0),0,offset);
    player.loop=true;
    gain.gain.value=0;
    player.connect(gain).connect(master);
    player.start(start);
    const from=offset/context.sampleRate;
    offset+=clips[i].length+gap;
    return {id:person.id,player,gain,from,to:from+clips[i].duration};
  });
  route(paths,listener);
}
export function playing(){return sources.length>0;}
const samples=new Float32Array(512);
export function activity() {
  if (!playing()) return {level:0};
  const time=(context.currentTime-start)%duration;
  meter.getFloatTimeDomainData(samples);
  const level=Math.sqrt(samples.reduce((sum,v)=>sum+v*v,0)/samples.length);
  return {speaker:sources.find(s=>time>=s.from && time<s.to)?.id,level};
}
