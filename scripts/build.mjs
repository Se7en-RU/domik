import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { projectRoot, distDir } from "./paths.mjs";
import { exportModel } from "./export.mjs";
import { exportAi } from "./export-ai.mjs";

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

// Pages: cache code separately, preload static imports and fetch the scans
// and exporter only on demand. All URLs resolve relative to the project root.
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

// The separate offline download also bundles dynamic imports. Each original
// JPEG is shared by the preview and download link.
const offline = await build({ ...options, outdir: "dist", format: "iife", write: false });
let js = offline.outputFiles.find((file) => file.path.endsWith(".js")).text;
for (const floor of ["floor-1", "floor-2"]) {
  const image = await fs.readFile(path.join(distDir, "plans", `${floor}.jpg`));
  const src = `./plans/${floor}.jpg`;
  assert(js.includes(src), `Missing plan ${src}`);
  js = js.replace(src, `data:image/jpeg;base64,${image.toString("base64")}`);
}
const posterPath = "./office-poster.webp";
const poster = await fs.readFile(path.join(projectRoot, "public", posterPath));
await fs.writeFile(path.join(distDir, posterPath), poster);
assert(js.includes(posterPath), "Missing office poster");
js = js.replace(posterPath, `data:image/webp;base64,${poster.toString("base64")}`);
const css = offline.outputFiles.find((file) => file.path.endsWith(".css")).text;
const html = document(
  `<style>${css}</style>`,
  `<script>${js.replaceAll("</script", "<\\/script")}</script>`,
);
assert(!html.includes("/plans/floor-"), "Reference plans must be embedded");
assert(!/<script[^>]+src=/.test(html), "Scripts must be embedded");
await fs.writeFile(path.join(distDir, "house-viewer.html"), html);
await exportModel();
await exportAi();
console.log(
  `Built dist/: Pages, standalone viewer (${Buffer.byteLength(html)} bytes), GLB, OBJ and editable JSON.`,
);
