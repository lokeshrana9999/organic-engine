// Runs the numerical core away from the interface thread.
import { createHost } from './host.js';

const answer = createHost((message, transfer = []) => postMessage(message, transfer));
onmessage = ({ data }) => answer(data);
postMessage({ type: 'ready' });
