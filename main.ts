// Comet Kart Cup — hand-in program (Node 22, standard library only).
//
// The game itself is the static site under game/ (open game/index.html through
// any static server; `node serve.ts` does that locally). This program copies
// game/ and screenshots/ next to itself into the output directory and writes
// dossier.json there with the vendored make.fun library, which is exactly the
// summary the judge reads. In the grader the output is /output; locally set
// MAKEFUN_OUTPUT_DIR to stand in for it:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoDir = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outputDir, { recursive: true });
cpSync(join(repoDir, 'game'), join(outputDir, 'game'), { recursive: true });
mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
if (existsSync(join(repoDir, 'screenshots'))) {
  cpSync(join(repoDir, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
}

// The bounty's gate caps: only text_max_bytes shapes the dossier bytes, the
// rest make this program refuse the same entries the scorer would refuse
// (more than 4 screenshots, one over 256 KiB, an oversized game tree).
const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);
console.log(`Comet Kart Cup handed in: game/, screenshots/ and dossier.json (${dossier.length} bytes) in ${outputDir}`);
