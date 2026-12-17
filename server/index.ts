import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import { apiRouter, startPrivacyCleanupCron } from './routes.ts';

const app = express();
const PORT = Number(process.env.PORT || 10000);
const DIST_DIR = path.join(process.cwd(), 'dist');

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

app.use('/api', apiRouter);

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

startPrivacyCleanupCron();

function startServer(preferredPort: number): void {
  const s = app.listen(preferredPort, '0.0.0.0', () => {
    console.log(`CLENORA AI server listening on http://0.0.0.0:${preferredPort}`);
  });
  s.on('error', (err: { code?: string }) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`Port ${preferredPort} in use, trying ${preferredPort + 1}...`);
      startServer(preferredPort + 1);
    } else {
      console.error('SERVER LISTEN ERROR:', err);
    }
  });
}

startServer(PORT);
