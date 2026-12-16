import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 4000;

// If the dashboard has been built (`cd frontend && npm run build`), serve it here too, so the stage
// run is one API process on one port with no dev server (decisions.md D30).
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');
const staticDir = existsSync(path.join(dist, 'index.html')) ? dist : null;

createApp({ staticDir }).listen(port, () => {
  console.log(`chhanni-backend listening on http://localhost:${port}`);
  console.log(staticDir
    ? `dashboard (built copy in frontend/dist) on http://localhost:${port}`
    : 'no built dashboard found: run the Vite dev server (cd frontend && npm run dev) or build it (npm run build)');
});
