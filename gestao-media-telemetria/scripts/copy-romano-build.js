import { copyFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const source = resolve("torre/Painel_Romano/dist/index.html");
const target = resolve("public/torre/Painel_Romano/index.html");
const animationSource = resolve("torre/Painel_Romano/src/assets/animatin_smurf.mp4");
const animationTarget = resolve("public/torre/Painel_Romano/animatin_smurf.mp4");

await mkdir(dirname(target), { recursive: true });
await copyFile(source, target);
await copyFile(animationSource, animationTarget);
