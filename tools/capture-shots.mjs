// 截图脚本：启动本地静态服务器，用 Playwright 依次打开四个确定性场景并保存压缩 JPEG。
// 用法：PLAYWRIGHT_PATH=<playwright 包路径> node tools/capture-shots.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const playwrightPath = process.env.PLAYWRIGHT_PATH || 'playwright';
const { chromium } = require(playwrightPath);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'screenshots');
const PORT = 8091;
const BASE = `http://127.0.0.1:${PORT}`;
const MAX_SHOT_BYTES = 262144;
const QUALITIES = [88, 82, 76, 70, 64, 58];

const SCENES = [
  { scene: 'title', file: '1-title.jpg' },
  { scene: 'table', file: '2-table.jpg' },
  { scene: 'victory', file: '3-victory.jpg' },
  { scene: 'defeat', file: '4-defeat.jpg' },
];

/** 等待本地服务器端口就绪（只访问 127.0.0.1:8091）。 */
function waitForServer(timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(`${BASE}/`, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) reject(new Error('local server did not start in time'));
        else setTimeout(attempt, 150);
      });
      req.setTimeout(1000, () => req.destroy());
    };
    attempt();
  });
}

/** 从 JPEG 字节里读出实际宽高（解析 SOF 标记）。 */
function jpegSize(buffer) {
  let i = 2;
  while (i + 9 < buffer.length) {
    if (buffer[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = buffer[i + 1];
    const length = buffer.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buffer.readUInt16BE(i + 5), width: buffer.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return { width: 0, height: 0 };
}

async function main() {
  const errors = [];
  const warnings = [];
  const externalRequests = [];

  const server = spawn(process.execPath, ['serve.ts', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', () => {});
  server.stderr.on('data', (chunk) => process.stderr.write(chunk));

  let browser = null;
  let exitCode = 0;
  try {
    await waitForServer();
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await context.newPage();

    page.on('console', (msg) => {
      const type = msg.type();
      if (type === 'error') errors.push(`console.error: ${msg.text()}`);
      else if (type === 'warning') warnings.push(`console.warning: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('requestfailed', (req) => {
      const url = req.url();
      if (url.startsWith(BASE) || url.startsWith('data:')) errors.push(`requestfailed: ${url}`);
      else externalRequests.push(url);
    });
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith(BASE) && !url.startsWith('data:')) externalRequests.push(url);
    });

    mkdirSync(OUT_DIR, { recursive: true });

    for (const item of SCENES) {
      await page.goto(`${BASE}/?scene=${item.scene}&seed=7`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 15000 });
      await page.waitForTimeout(150);

      let buffer = null;
      let usedQuality = null;
      for (const quality of QUALITIES) {
        const shot = await page.screenshot({ type: 'jpeg', quality });
        if (shot.length <= MAX_SHOT_BYTES) {
          buffer = shot;
          usedQuality = quality;
          break;
        }
      }
      if (!buffer) {
        errors.push(`${item.file}: could not fit under ${MAX_SHOT_BYTES} bytes at lowest quality`);
        continue;
      }
      const dims = jpegSize(buffer);
      if (dims.width !== 1280 || dims.height !== 720) {
        errors.push(`${item.file}: unexpected dimensions ${dims.width}x${dims.height}`);
      }
      writeFileSync(join(OUT_DIR, item.file), buffer);
      console.log(`${item.file}: ${buffer.length} bytes, ${dims.width}x${dims.height}, quality ${usedQuality}`);
    }
  } catch (err) {
    errors.push(`capture failed: ${err && err.message ? err.message : String(err)}`);
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        // 忽略关闭错误
      }
    }
    server.kill();
  }

  if (warnings.length > 0) {
    console.error(`console warnings (${warnings.length}):`);
    for (const w of warnings) console.error(`  ${w}`);
    exitCode = 1;
  }
  if (externalRequests.length > 0) {
    console.error(`external requests (${externalRequests.length}):`);
    for (const url of externalRequests) console.error(`  ${url}`);
    exitCode = 1;
  }
  if (errors.length > 0) {
    console.error(`errors (${errors.length}):`);
    for (const e of errors) console.error(`  ${e}`);
    exitCode = 1;
  }
  if (exitCode === 0) console.log('all four scenes captured cleanly');
  process.exit(exitCode);
}

main();
