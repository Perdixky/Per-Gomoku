import { createRoot } from 'react-dom/client';
import {
  useP2PConnection,
  type UseP2PReturn,
} from '../src/p2p/useP2PConnection';
import type { P2PMessage } from '../src/types/game';

declare global {
  interface Window {
    connection: UseP2PReturn;
    messages: P2PMessage[];
    connects: number;
    disconnects: number;
  }
}
window.messages = [];
window.connects = 0;
window.disconnects = 0;
function Harness() {
  const connection = useP2PConnection({
    onMessage: (message) => window.messages.push(message),
    onConnected: () => {
      window.connects++;
    },
    onDisconnected: () => {
      window.disconnects++;
    },
  });
  window.connection = connection;
  return <p>{connection.status}</p>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
