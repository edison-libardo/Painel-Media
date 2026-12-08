import { copyFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const source = resolve("torre/Painel_Romano/dist/index.html");
const target = resolve("public/torre/Painel_Romano/index.html");

await mkdir(dirname(target), { recursive: true });
await copyFile(source, target);
