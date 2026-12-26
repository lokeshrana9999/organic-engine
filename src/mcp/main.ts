// Starts the engine for an agent: MCP over standard input and output. ORGANIC_PORT fixes the viewer's port.
// Node says once that taking the types out of the page's code is new; that is no news to an agent.
process.removeAllListeners('warning');
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { closeAll, createServer, share } from './server.ts';

const shared = share(Number(process.env.ORGANIC_PORT) || 0), handle = serveStdio(() => createServer(shared), { onerror: (e) => { console.error(e.message); } });
const end = async (): Promise<void> => { await Promise.allSettled([handle.close(), closeAll(shared)]); process.exit(0); };
process.stdin.on('end', () => void end());
process.on('SIGINT', () => void end());
process.on('SIGTERM', () => void end());
