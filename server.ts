import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createApiApp } from './server/app.js';
import { bootstrapEnvMasterAdmin } from './server/db.js';

const ROOT_DIR = import.meta.dirname;
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function isAdminPath(urlPath: string): boolean {
  return (
    urlPath === '/admin' ||
    urlPath === '/admin/' ||
    urlPath === '/admin.html' ||
    urlPath.startsWith('/admin/')
  );
}

async function startServer() {
  await bootstrapEnvMasterAdmin();
  const app = createApiApp();

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });

    app.use(vite.middlewares);

    app.use(async (req: Request, res: Response) => {
      if (req.method !== 'GET') {
        res.status(404).end();
        return;
      }
      try {
        const cleanPath = req.path || '/';
        const htmlFile = isAdminPath(cleanPath) ? 'admin.html' : 'index.html';
        const template = fs.readFileSync(path.join(ROOT_DIR, htmlFile), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        res.status(500).end('Failed to render page.');
      }
    });
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response) => {
      if (req.method !== 'GET') {
        res.status(404).end();
        return;
      }
      const cleanPath = req.path || '/';
      const htmlFile = isAdminPath(cleanPath) ? 'admin.html' : 'index.html';
      res.sendFile(path.join(distDir, htmlFile));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KARN BROTHERS server running on http://localhost:${PORT}`);
    console.log(`Standalone Admin Console available on http://localhost:${PORT}/admin/login`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
