import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function copyTree(srcDir: string, dstDir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  mkdirSync(dstDir, { recursive: true });
  chmodSync(dstDir, 0o755);
  const entries = readdirSync(srcDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const entry of entries) {
    const src = join(srcDir, entry.name);
    const dst = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      const sub = copyTree(src, dst);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      cpSync(src, dst);
      chmodSync(dst, 0o644);
      files++;
      bytes += statSync(dst).size;
    }
  }
  return { files, bytes };
}

function main(): void {
  // Never delete the output directory itself: only create it when missing.
  // Its game/ and screenshots/ subdirectories are refreshed so a re-run
  // into the same directory cannot leave stale files behind.
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
  chmodSync(outDir, 0o755);
  for (const sub of ['game', 'screenshots']) {
    const p = join(outDir, sub);
    if (existsSync(p)) rmSync(p, { recursive: true, force: true });
  }

  const game = copyTree(join(repoRoot, 'game'), join(outDir, 'game'));
  const shots = copyTree(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'));

  const dossier = buildDossier(outDir, CAPS);
  const dossierPath = join(outDir, 'dossier.json');
  writeFileSync(dossierPath, dossier);
  chmodSync(dossierPath, 0o644);

  console.log(`Velocity Drift: copied game/ (${game.files} files, ${game.bytes} bytes) and screenshots/ (${shots.files} files, ${shots.bytes} bytes) to ${outDir}; dossier.json ${dossier.length} bytes`);
}

main();
