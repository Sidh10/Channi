import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { isLoopback, listenConfig } from './listen.js';

// 127.0.0.1 unless HOST says otherwise (D32).
const { host, port } = listenConfig();

// If the dashboard has been built (`cd frontend && npm run build`), serve it here too, so the stage
// run is one API process on one port with no dev server (decisions.md D30).
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');
const staticDir = existsSync(path.join(dist, 'index.html')) ? dist : null;

const url = `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
createApp({ staticDir }).listen(port, host, () => {
  console.log(`chhanni-backend listening on ${url} (${isLoopback(host) ? 'this machine only' : 'reachable from the network'})`);
  console.log(staticDir
    ? `dashboard (built copy in frontend/dist) on ${url}`
    : 'no built dashboard found: run the Vite dev server (cd frontend && npm run dev) or build it (npm run build)');
});
