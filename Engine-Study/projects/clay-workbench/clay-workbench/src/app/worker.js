import { createHost } from './host.js';
import { serveHost } from './host-port.js';
serveHost(createHost(), self);
