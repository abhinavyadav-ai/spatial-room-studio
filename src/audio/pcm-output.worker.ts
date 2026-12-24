// Only lifecycle notifications pass through the renderer. Audio blocks and recycled
// buffers travel directly between this worker and the AudioWorklet.
let socket: WebSocket;
let audioPort: MessagePort;
self.onmessage = ({data}: MessageEvent) => {
  if (data.type === 'open') {
    socket = new WebSocket(data.url);
    socket.onopen = () => { if (!data.fidelity) self.postMessage('ready'); };
    socket.onmessage = event => { if (event.data === 'ready') self.postMessage('ready'); };
    socket.onclose = () => { audioPort?.close(); self.postMessage('closed'); };
    socket.onerror = () => socket.close();
  } else if (data.type === 'port') {
    audioPort = data.port;
    audioPort.onmessage = ({data: block}: MessageEvent<ArrayBuffer>) => {
      try {
        if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 262144) socket.send(block);
      } finally {
        if (data.recycle) audioPort.postMessage(block, [block]);
      }
    };
  }
};
