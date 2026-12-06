import {copyFile,mkdir} from "node:fs/promises";
import {build} from "esbuild";
import {fileURLToPath} from "node:url";
import {staticFiles} from "./static-files.mjs";

const here=fileURLToPath(new URL(".",import.meta.url));
await mkdir(new URL("./dist/",import.meta.url),{recursive:true});
const bundles=["pdf-file","xlsx-worker"];
await build({absWorkingDir:here,entryPoints:bundles.map(name=>name+".mjs"),outdir:"dist",
    bundle:true,minify:true,format:"esm",outExtension:{".js":".mjs"},legalComments:"inline"});
await Promise.all(staticFiles.filter(name=>!bundles.includes(name.replace(/\.mjs$/,"")))
    .map(name=>copyFile(new URL(name,import.meta.url),new URL("./dist/"+name,import.meta.url))));

await copyFile(new URL("./data/pygrowthstandards-LICENSE.txt",import.meta.url),
    new URL("./dist/pygrowthstandards-LICENSE.txt",import.meta.url));
