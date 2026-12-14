// Ashen Banner Tactics entrypoint: stage the static game plus its
// screenshots into the output directory and write the judge's dossier.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const root = dirname(fileURLToPath(import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR || "/output";

for (const part of ["game", "screenshots"]) {
  if (!existsSync(join(root, part))) {
    throw new Error(`expected ${part}/ beside main.ts`);
  }
}
if (!existsSync(join(root, "game", "index.html"))) {
  throw new Error("game/index.html is the playable page and must exist");
}
const shots = readdirSync(join(root, "screenshots")).filter((name) =>
  /\.(jpe?g|png)$/i.test(name),
);
if (shots.length < 3) {
  throw new Error(`at least 3 screenshots required, found ${shots.length}`);
}

mkdirSync(out, { recursive: true });
cpSync(join(root, "game"), join(out, "game"), { recursive: true });
cpSync(join(root, "screenshots"), join(out, "screenshots"), {
  recursive: true,
});

const dossier = buildDossier(root, { text_max_bytes: 2_000_000 });
writeFileSync(join(out, "dossier.json"), dossier);
console.log(
  `Ashen Banner Tactics staged in ${out} ` +
    `(${shots.length} screenshots, dossier ${dossier.byteLength} bytes)`,
);
