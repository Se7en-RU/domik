import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { projectRoot, distDir } from "./paths.mjs";

const options = {
  absWorkingDir: projectRoot,
  entryPoints: { viewer: "scripts/entry.tsx" },
  bundle: true,
  minify: true,
  platform: "browser",
  target: ["es2022"],
  define: { "process.env.NODE_ENV": '"production"' },
};
const icon = await fs.readFile(path.join(projectRoot, "public/favicon.svg"));
const document = (styles, script) => `<!doctype html>
<html lang="ru"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:image/svg+xml;base64,${icon.toString("base64")}">
<title>Домик · 3D-модель дома</title>${styles}</head>
<body><div id="root"><div class="viewer-loading" role="status">Загружаем модель дома…</div></div>${script}</body></html>`;

await fs.rm(distDir, { recursive: true, force: true });
await fs.mkdir(distDir, { recursive: true });
await fs.writeFile(path.join(distDir, ".nojekyll"), "");

// Keep scans and photo tools lazy. All URLs must work below the Pages project path.
const { metafile } = await build({
  ...options,
  outdir: "dist/assets",
  entryNames: "[name]-[hash]",
  chunkNames: "[name]-[hash]",
  format: "esm",
  splitting: true,
  metafile: true,
});
const output = Object.entries(metafile.outputs);
const [entry, main] = output.find(([, file]) => file.entryPoint === "scripts/entry.tsx");
const url = (file) => {
  assert(file.startsWith("dist/assets/") && metafile.outputs[file]);
  return file.slice("dist/".length);
};
const preloads = main.imports
  .filter((item) => item.kind === "import-statement")
  .map((item) => `<link rel="modulepreload" href="${url(item.path)}">`)
  .join("");
const pages = document(
  `<link rel="stylesheet" href="${url(main.cssBundle)}">${preloads}`,
  `<script type="module" src="${url(entry)}"></script>`,
);
assert(!/(?:src|href)="\//.test(pages), "Root-relative assets break project Pages");
await fs.writeFile(path.join(distDir, "index.html"), pages);
await fs.cp(path.join(projectRoot, "public/plans"), path.join(distDir, "plans"), {
  recursive: true,
});

const poster = "office-poster.webp";
await fs.copyFile(path.join(projectRoot, "public", poster), path.join(distDir, poster));
console.log("Built the viewer for GitHub Pages in dist/");
