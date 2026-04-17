import type { ClientMessage, ServerMessage } from '../types/messages';
import { useLabStore } from '../store/labStore';

let ws: WebSocket | null = null;

export function connect(nodeId: string, token: string): void {
  disconnect();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  useLabStore.getState().setSessionStatus('connecting');
  useLabStore.getState().setSessionError(null);

  ws = new WebSocket(`${proto}://${location.host}/ws/client/${nodeId}?token=${token}`);

  ws.onmessage = (event: MessageEvent) => {
    const msg = JSON.parse(event.data as string) as ServerMessage;
    const store = useLabStore.getState();
    switch (msg.type) {
      case 'session_claimed':
        store.setSessionStatus('claimed');
        break;
      case 'experiment_data':
        store.appendData(msg.payload);
        break;
      case 'experiment_event':
        if (msg.event === 'started') store.setExperimentStatus('running');
        if (msg.event === 'stopped') store.setExperimentStatus('idle');
        if (msg.event === 'error')   store.setExperimentStatus('idle');
        break;
      case 'node_disconnected':
        store.setSessionStatus('disconnected');
        store.setExperimentStatus('idle');
        break;
      case 'error':
        store.setSessionStatus('error');
        store.setSessionError(msg.message);
        break;
    }
  };

  ws.onclose = () => {
    const store = useLabStore.getState();
    if (store.sessionStatus !== 'error') {
      store.setSessionStatus('disconnected');
    }
    store.setExperimentStatus('idle');
  };
}

export function send(msg: ClientMessage): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export function disconnect(): void {
  ws?.close();
  ws = null;
}
