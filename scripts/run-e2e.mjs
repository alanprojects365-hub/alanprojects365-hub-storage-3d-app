import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const distDir = path.join(rootDir, 'dist');
const port = Number(process.env.PORT ?? 8081);
const baseUrl = `http://localhost:${port}`;

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
};

function isServerReachable(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode !== undefined && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function resolveFilePath(urlPath) {
  const cleanPath = decodeURIComponent(urlPath.split('?')[0]);
  const relative = cleanPath.replace(/^\/+/, '');
  const candidates = relative
    ? [
        path.join(distDir, relative),
        path.join(distDir, `${relative}.html`),
        path.join(distDir, relative, 'index.html'),
      ]
    : [path.join(distDir, 'index.html')];

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (!resolved.startsWith(distDir)) continue;
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      return resolved;
    }
  }
  return path.join(distDir, 'index.html');
}

function startStaticServer(requestedPort) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const filePath = resolveFilePath(req.url ?? '/');
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] ?? 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });

    server.on('error', reject);
    server.listen(requestedPort, '127.0.0.1', () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
      resolve({ server, url: `http://127.0.0.1:${boundPort}` });
    });
  });
}

async function main() {
  let server = null;
  let targetUrl = baseUrl;
  const reuseServer = !process.env.CI && (await isServerReachable(baseUrl));

  if (!reuseServer) {
    const shouldExport =
      process.env.SKIP_EXPORT !== '1' || !fs.existsSync(path.join(distDir, 'index.html'));
    if (shouldExport) {
      const expoCli = path.join(rootDir, 'node_modules', 'expo', 'bin', 'cli');
      const exportResult = spawnSync(process.execPath, [expoCli, 'export', '-p', 'web'], {
        cwd: rootDir,
        stdio: 'inherit',
        env: { ...process.env, EXPO_NO_TELEMETRY: '1', CI: '1' },
      });
      if (exportResult.status !== 0) {
        process.exit(exportResult.status ?? 1);
      }
    }

    const started = await startStaticServer(process.env.PORT ? port : 0);
    server = started.server;
    targetUrl = started.url;
  }

  const playwrightCli = path.join(rootDir, 'node_modules', '@playwright', 'test', 'cli.js');
  const exitCode = await new Promise((resolve) => {
    const child = spawn(process.execPath, [playwrightCli, 'test', ...process.argv.slice(2)], {
      cwd: rootDir,
      stdio: 'inherit',
      env: { ...process.env, PLAYWRIGHT_BASE_URL: targetUrl },
    });
    child.on('exit', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  process.exit(exitCode);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
