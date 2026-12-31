// Usage: node scripts/build.mjs [server address]
// Builds for the production server unless another address is given, for example http://127.0.0.1:8787.
// Writes dist/extension (load unpacked) and dist/baitcheck-<version>.zip (Chrome Web Store upload).
// extension/ itself always points to the local development server.
import {execFileSync} from "node:child_process";
import {cpSync, readFileSync, rmSync, writeFileSync} from "node:fs";

const PRODUCTION = "https://baitcheck.maryamzaina96.workers.dev";
const {protocol, origin, hostname} = new URL(process.argv[2] ?? PRODUCTION);
if (protocol !== "https:" && hostname !== "127.0.0.1") throw Error("The server address must use https");
const root = new URL("../", import.meta.url).pathname;
const out = root + "dist/extension";
rmSync(out, {recursive: true, force: true});
cpSync(root + "extension", out, {recursive: true});
writeFileSync(out + "/config.js", `const SERVER = ${JSON.stringify(origin)};\n`);
const manifest = JSON.parse(readFileSync(out + "/manifest.json", "utf8"));
manifest.host_permissions = [origin + "/*"];
writeFileSync(out + "/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
const zip = `${root}dist/baitcheck-${manifest.version}.zip`;
rmSync(zip, {force: true});
execFileSync("python3", ["-c", "import shutil,sys; shutil.make_archive(sys.argv[1][:-4], 'zip', sys.argv[2])", zip, out]);
console.log(out + "\n" + zip);
