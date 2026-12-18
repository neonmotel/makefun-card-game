// Embercrown 提交入口：把 game/ 与 screenshots/ 拷进输出目录，并用官方库生成 dossier.json。
// 用法：MAKEFUN_OUTPUT_DIR=out node main.ts（容器内默认 /output）。
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const REPO = fileURLToPath(new URL('.', import.meta.url));
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// 与评分门禁一致的四个上限
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** 清空输出目录里上一轮遗留的 game/ 与 screenshots/，再拷入本仓库的版本。 */
function stageEntry(dir: string): void {
  mkdirSync(dir, { recursive: true });
  for (const name of ['game', 'screenshots'] as const) {
    const dest = join(dir, name);
    if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
    const src = join(REPO, name);
    if (!existsSync(src)) throw new Error(`missing ${name}/ beside main.ts`);
    cpSync(src, dest, { recursive: true });
  }
}

try {
  stageEntry(OUT_DIR);
  const dossier = buildDossier(OUT_DIR, CAPS);
  writeFileSync(join(OUT_DIR, 'dossier.json'), dossier);
  console.log(`dossier written: ${join(OUT_DIR, 'dossier.json')} (${dossier.byteLength} bytes)`);
} catch (error) {
  if (error instanceof DossierError) {
    console.error(`Embercrown main.ts: buildDossier refused the entry: ${error.message}`);
    if (error.limit) console.error(`limit hit: ${error.limit}`);
  } else {
    console.error(`Embercrown main.ts: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(1);
}
