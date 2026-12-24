import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { Worker, MessageChannel } from 'node:worker_threads';

const code = stripTypeScriptTypes(readFileSync(new URL('../src/audio/pcm-output.worker.ts', import.meta.url), 'utf8'));
const common = "const { parentPort } = require('node:worker_threads');";
const received = new Int32Array(new SharedArrayBuffer(4));
const sink = new Worker(common + `
  const server = new (require('ws').WebSocketServer)({host:'127.0.0.1',port:0});
  const counts = new Int32Array(require('node:worker_threads').workerData);
  server.on('listening',()=>parentPort.postMessage(server.address().port));
  server.on('connection',ws=>ws.on('message',data=>{
    if(data.length===16384) Atomics.add(counts,0,1);
  }));
`, {eval:true,workerData:received.buffer});
const bridge = new Worker(common + `
  global.self = {postMessage: value => parentPort.postMessage(value)};
  parentPort.on('message',data=>self.onmessage({data}));
`+code,{eval:true});
const source = new Worker(common + `
  parentPort.once('message', port => {
    const pool = [new ArrayBuffer(16384),new ArrayBuffer(16384)];
    let count=0;
    port.on('message',block=>pool.push(block));
    const interval=setInterval(()=>{
      const block=pool.pop();
      if(!block)return;
      port.postMessage(block,[block]);
      if(++count===1) parentPort.postMessage('started');
      if(count===20)clearInterval(interval);
    },43);
  });
`,{eval:true});
try {
  const [port]=await once(sink,'message');
  const ready=once(bridge,'message');
  bridge.postMessage({type:'open',url:'ws://127.0.0.1:'+port});
  assert.deepEqual(await ready,['ready']);
  const channel=new MessageChannel();
  bridge.postMessage({type:'port',port:channel.port1,recycle:true},[channel.port1]);
  const started=once(source,'message');
  source.postMessage(channel.port2,[channel.port2]);
  await started;
  const before=Atomics.load(received,0);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1200);
  const during=Atomics.load(received,0)-before;
  assert.ok(during>=16,'PCM must continue through the blocked control thread: '+during);
  console.log(during+' stereo PCM blocks received during a 1.2-second control-thread stall');
} finally { await Promise.all([bridge.terminate(),source.terminate(),sink.terminate()]); }
