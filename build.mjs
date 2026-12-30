#!/usr/bin/env node
// Directory Site: a spreadsheet in, a static website out. Needs Node 18 or newer and nothing else.
//   node build.mjs [listings.csv | https://…/pub?output=csv] [--site site.json] [--out directory]
// (c) 2026 Anvol, Inc. See LICENSE.txt.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { render } from "./render.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), MARK = ".directory-site";

async function sheet(from) {
  if (!/^https?:\/\//.test(from)) return readFileSync(from, "utf8");
  const res = await fetch(from, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`The spreadsheet address answered ${res.status}.`);
  const text = await res.text();
  if (text.trimStart().startsWith("<")) throw new Error("That address returned a web page, not a CSV. In Google Sheets use File > Share > Publish to web, and pick CSV.");
  return text;
}

// The output folder is emptied on every build, so only a folder this script made, or an empty one, will do.
function write(out, files, extra) {
  if (existsSync(out) && !existsSync(join(out, MARK)) && readdirSync(out).length) throw new Error(`${out} has files in it that this script did not make. Pick another --out folder.`);
  mkdirSync(dirname(out), { recursive: true });
  const fresh = mkdtempSync(out + ".new-");
  try {
    if (existsSync(extra)) cpSync(extra, fresh, { recursive: true });
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(fresh, path)), { recursive: true });
      writeFileSync(join(fresh, path), text);
    }
    writeFileSync(join(fresh, MARK), "Built by Directory Site. Everything here is replaced on the next build.\n");
  } catch (e) { rmSync(fresh, { recursive: true, force: true }); throw e; }
  rmSync(out, { recursive: true, force: true });
  renameSync(fresh, out);
}

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { site: { type: "string" }, out: { type: "string", default: "directory" }, today: { type: "string" } } });
  const from = positionals[0] || join(HERE, "listings.csv");
  const settings = values.site || join(/^https?:/.test(from) ? "." : dirname(from), "site.json");
  if (!existsSync(settings)) throw new Error(`No settings at ${settings}. Copy site.json next to your spreadsheet and change it.`);
  const site = JSON.parse(readFileSync(settings, "utf8"));
  // The paid file is picked up when it is here. Without it the site builds with the "Built with" line.
  const paid = join(HERE, "pro.mjs"), pro = existsSync(paid) ? (await import(new URL("./pro.mjs", import.meta.url).href)).pro : null;
  const csv = await sheet(from);
  const { files, report } = render(csv, site, pro, values.today);
  const out = resolve(values.out);
  write(out, files, join(dirname(resolve(settings)), "public"));

  const say = (title, lines) => lines.length && console.log(`\n${title}\n${lines.slice(0, 20).map((l) => "  " + l).join("\n")}${lines.length > 20 ? `\n  and ${lines.length - 20} more` : ""}`);
  console.log(pro ? "Paid build (pro.mjs found): featured spots and the claim page are on." : "Free build: the pages say Built with Directory Site.");
  console.log(`Built ${report.listings} ${report.listings === 1 ? "listing" : "listings"} in ${report.categories} ${report.categories === 1 ? "category" : "categories"} into ${out}`);
  say("Fix these:", report.warnings);
  say("Rows left out:", report.skipped);
  say("Columns not put on the site:", report.unused);
  say("Listing pages kept out of search results until they say more:", report.thin);
  say("Featured spots ending in the next 30 days:", report.ending);
  if (!pro && /featured.until/i.test(csv.split("\n")[0])) console.log("\nThe sheet has a featured until column. Featured spots are in the paid file, pro.mjs.");
  console.log(`\nLook at it: open ${join(values.out, "index.html")}`);
} catch (e) {
  console.error(`Nothing was changed. ${e.message}`);
  process.exit(1);
}
