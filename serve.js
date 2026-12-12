import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';

const engine = new URL('.', import.meta.resolve('@relate/relate-wasm'));
const files = new Set(['index.html','style.css','app.js','audio.js','graph.js','worker.js','conference-panel.webp',
  ...['host','panel','guest','online','room'].map(name=>'audio/'+name+'.wav')]);
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.webp':'image/webp','.wav':'audio/wav','.wasm':'application/wasm'};
const port=Number(process.env.SOUNDCHECK_PORT ?? 4173);
createServer(async (req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname.slice(1) || 'index.html';
  const wasm=/^engine\/(relate\.js|relate_bg\.wasm|trap\.js|snippets\/[\w/-]+\.js)$/.test(path);
  if (!files.has(path) && !wasm) return res.writeHead(404).end();
  try {
    const data=await readFile(wasm ? new URL(path.slice(7),engine) : new URL(path,import.meta.url));
    res.writeHead(200,{'Content-Type':types[extname(path)],'Cache-Control':'no-store'});
    res.end(data);
  } catch { res.writeHead(404).end(); }
}).listen(port,'127.0.0.1',()=>console.log('Soundcheck at http://127.0.0.1:'+port));
