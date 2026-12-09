import init,{RelateDb} from './engine/relate.js';
import {conference} from './graph.js';

let ready;
self.onmessage=async ({data})=>{
  try {
    ready ??= init();
    await ready;
    self.postMessage({result:conference(RelateDb,data)});
  } catch(error) {
    ready=undefined;
    self.postMessage({error:error.message});
  }
};
