// Directory Site: turns the text of a spreadsheet and a few settings into the files of a static website.
// No packages and no Node APIs, so it runs in a browser too. build.mjs reads and writes the disk.
// (c) 2026 Anvol, Inc. See LICENSE.txt.

const BADGE = "https://anvolworks.com/kits/directory-site?from=badge";

// Header names a spreadsheet may use. A column that is not here is never put on the site.
const COLUMNS = {
  name: ["name", "business name", "business", "title", "company"],
  category: ["category", "type"],
  city: ["city", "town"],
  address: ["address", "street"],
  phone: ["phone", "tel", "telephone"],
  website: ["website", "url", "web", "site"],
  description: ["description", "about"],
  hours: ["hours", "opening hours"],
  tags: ["tags"],
  id: ["id", "slug"],
  featured_until: ["featured until", "featured_until"],
  pay_link: ["pay link", "pay_link"],
  claimed: ["claimed"],
};

export function parseCSV(text) {
  text = text.replace(/^\uFEFF/, "");
  const head = text.slice(0, text.search(/[\r\n]|$/));
  const sep = [",", ";", "\t"].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (quoted) throw new Error("A quote in the spreadsheet is opened and never closed. Export the CSV again.");
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const slugify = (s) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 70);
const json = (v) => JSON.stringify(v).replace(/</g, "\\u003c");

// A website typed into a sheet or sent in by a stranger: only http and https become links.
export function safeUrl(v) {
  v = (v || "").trim();
  if (!v) return "";
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = "https://" + v;
  try {
    const u = new URL(v);
    return /^https?:$/.test(u.protocol) && u.hostname.includes(".") ? u.href : "";
  } catch { return ""; }
}

function take(set, ...tries) {
  for (const t of tries) if (t && !set.has(t)) { set.add(t); return t; }
  const base = tries.filter(Boolean)[0] || "listing";
  let n = 2;
  while (set.has(`${base}-${n}`)) n++;
  set.add(`${base}-${n}`);
  return `${base}-${n}`;
}

export function read(csv) {
  const [header, ...body] = parseCSV(csv);
  if (!header) throw new Error("The spreadsheet is empty.");
  const at = {}, unused = [];
  header.forEach((h, i) => {
    const key = Object.keys(COLUMNS).find((k) => COLUMNS[k].includes(h.trim().toLowerCase()));
    if (key && at[key] === undefined) at[key] = i;
    else if (h.trim()) unused.push(h.trim());
  });
  if (at.name === undefined) throw new Error(`No "name" column. The first row has: ${header.join(", ")}`);
  const slugs = new Set(["index"]), catSlugs = new Map(), taken = new Set(["index"]), listings = [], skipped = [];
  // Rows with an id are named first, so a new row can never take a pinned address.
  const rows = body.map((r, i) => ({ r, row: i + 2, get: (k) => (at[k] === undefined ? "" : (r[at[k]] || "").trim()) }));
  const pinned = new Map(rows.filter((x) => x.get("name") && x.get("id")).map((x) => [x, take(slugs, slugify(x.get("id")))]));
  for (const x of rows) {
    const name = x.get("name");
    if (!name) { skipped.push(`row ${x.row}: no name`); continue; }
    const category = x.get("category") || "Other", city = x.get("city"), key = category.toLowerCase();
    if (!catSlugs.has(key)) catSlugs.set(key, { name: category, slug: take(taken, slugify(category) || "other"), items: [] });
    const cat = catSlugs.get(key);
    const l = {
      row: x.row, name, category: cat.name, city, cat,
      address: x.get("address"), phone: x.get("phone"), website: safeUrl(x.get("website")), hours: x.get("hours"),
      description: x.get("description"), tags: x.get("tags").split(/[,;|]/).map((t) => t.trim()).filter(Boolean),
      until: x.get("featured_until"), pay: x.get("pay_link"), claimed: /^(yes|true|1|x)$/i.test(x.get("claimed")),
      slug: pinned.get(x) || take(slugs, slugify(name), slugify(`${name} ${city}`)),
      badWebsite: x.get("website") && !safeUrl(x.get("website")),
    };
    cat.items.push(l);
    listings.push(l);
  }
  return { listings, categories: [...catSlugs.values()].sort((a, b) => a.name.localeCompare(b.name)), unused, skipped };
}

// Which listing pages say enough to be worth a place in search results.
export function thinReasons(listings) {
  const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").trim(), seen = new Map();
  for (const l of listings) if (l.description) seen.set(norm(l.description), (seen.get(norm(l.description)) || 0) + 1);
  return new Map(listings.map((l) => {
    const facts = [l.address, l.phone, l.website, l.hours].filter(Boolean).length;
    const why = l.description.length < 80 ? "description under 80 characters"
      : seen.get(norm(l.description)) > 1 ? "same description as another listing"
      : facts < 2 ? "fewer than two of address, phone, website, hours" : "";
    return [l, why];
  }).filter(([, why]) => why));
}

// Text on the accent colour, and the accent used as link text, stay readable whatever colour the owner picks.
function colours(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || "");
  let rgb = m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : [31, 92, 74];
  const lum = (c) => c.map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const paper = lum([251, 250, 247]);
  while ((paper + 0.05) / (lum(rgb) + 0.05) < 4.8) rgb = rgb.map((v) => Math.floor(v * 0.92));
  return "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
}

const css = (accent) => `:root{color-scheme:light;--bg:#fbfaf7;--ink:#201e1a;--soft:#55514a;--mute:#6f6a60;--line:#e3dfd6;--key:${accent};--serif:ui-serif,"Iowan Old Style","Palatino Linotype",Georgia,serif}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
.w{max-width:820px;margin:0 auto;padding:0 24px}a{color:var(--key);text-underline-offset:3px}:focus-visible{outline:2px solid var(--key);outline-offset:2px}
header .w{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px 24px;padding-top:20px;padding-bottom:20px;border-bottom:1px solid var(--line)}
header a{color:var(--soft);text-decoration:none;font-size:15px}header a:hover{text-decoration:underline}header .home{margin-right:auto;color:var(--ink);font:600 19px/1.3 var(--serif)}
h1,h2{font-family:var(--serif);font-weight:600;line-height:1.15;text-wrap:balance}h1{font-size:clamp(30px,6vw,44px);margin:28px 0 8px}h2{font-size:22px;margin:40px 0 0}
.lead{margin:0;color:var(--soft);font-size:18px}.crumbs{margin:24px 0 0;font-size:14px;color:var(--mute)}.crumbs+h1{margin-top:12px}
label{display:block;font-weight:500;font-size:15px;margin-bottom:6px}
input,textarea,select{width:100%;min-height:48px;padding:11px 14px;border:1px solid #bbb5a8;border-radius:8px;background:#fff;color:var(--ink);font:inherit}
.search{margin-top:24px}.count{margin:8px 0 0;font-size:14px;color:var(--mute);min-height:22px}
.cats{display:flex;flex-wrap:wrap;gap:8px;margin:24px 0 0;padding:0;list-style:none}.cats a{display:inline-block;padding:7px 12px;border:1px solid var(--line);border-radius:8px;text-decoration:none;color:var(--ink);font-size:15px}.cats a:hover{border-color:var(--key)}.cats span{color:var(--mute);margin-left:6px}
.head{display:flex;justify-content:space-between;align-items:baseline;gap:16px;border-bottom:2px solid var(--ink);padding-bottom:8px}.head h2{margin-bottom:0}.head a{font-size:14px;white-space:nowrap}
.rows{list-style:none;margin:0;padding:0}.rows li{border-bottom:1px solid var(--line)}.rows a{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 16px;padding:14px 0;color:var(--ink);text-decoration:none}
.rows a:hover b{text-decoration:underline;text-decoration-color:var(--key)}.rows b{font-weight:600}.rows .where{color:var(--mute);font-size:14px}.rows .about{grid-column:1/-1;color:var(--soft);font-size:15px;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
.featured{margin-top:4px;border:2px solid var(--key);border-radius:12px;padding:4px 18px}.featured .rows li:last-child{border:0}.featured .about{-webkit-line-clamp:2}
.tag{display:inline-block;margin-right:8px;padding:0 7px;border-radius:4px;background:var(--key);color:#fff;font:500 12px/20px system-ui,sans-serif;vertical-align:2px}
dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:0 24px;margin:28px 0 0;border-top:2px solid var(--ink)}dt,dd{margin:0;padding:12px 0;border-bottom:1px solid var(--line)}dt{color:var(--mute);font-size:15px}
.text{margin:24px 0 0;max-width:60ch;white-space:pre-line}.tags{margin:16px 0 0;color:var(--mute);font-size:14px}
.acts{display:flex;flex-wrap:wrap;gap:10px 20px;align-items:center;margin:28px 0 0}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 22px;border:0;border-radius:8px;background:var(--key);color:#fff;font:600 16px/1 system-ui,sans-serif;text-decoration:none;cursor:pointer}.btn:disabled{opacity:.6;cursor:default}
form{display:grid;gap:18px;margin-top:28px;max-width:560px}form .btn{justify-self:start}.hp{position:absolute;left:-9999px}.note{margin:0;font-size:15px;color:var(--soft)}[hidden]{display:none!important}
footer{margin-top:72px}footer .w{border-top:1px solid var(--line);padding-top:24px;padding-bottom:40px;font-size:14px;color:var(--mute)}footer p{margin:0 0 6px}
@media(max-width:520px){.w{padding:0 18px}header .w{justify-content:flex-start}header .home{width:100%}.rows a{grid-template-columns:minmax(0,1fr)}dl{grid-template-columns:minmax(0,1fr)}dt{padding-bottom:0;border:0}dd{padding-top:2px}}`.replace(/\n/g, "");

// Home page search. data.js is fetched on the first keystroke, so the page stays light however long the sheet is.
const SEARCH = `(()=>{const $=(s)=>document.querySelector(s),box=$("#q"),out=$("#found"),count=$("#count"),browse=$("#browse");let loading;
const fold=(s)=>s.normalize("NFKD").replace(/\\p{M}/gu,"").toLowerCase();
const load=()=>window.DIR_DATA?Promise.resolve():(loading=loading||new Promise((ok,no)=>{const s=document.createElement("script");s.src="data.js";s.onload=ok;s.onerror=()=>{s.remove();loading=null;no()};document.head.append(s)}));
const el=(t,c,text)=>{const e=document.createElement(t);if(c)e.className=c;if(text)e.textContent=text;return e};
function show(){const words=fold(box.value).split(/\\s+/).filter(Boolean);if(!words.length){out.textContent="";count.textContent="";browse.hidden=false;return}
load().then(()=>{if(fold(box.value).split(/\\s+/).filter(Boolean).join(" ")!==words.join(" "))return;
const hits=window.DIR_DATA.filter((d)=>{const hay=fold(d.slice(0,3).concat(d[4]).join(" "));return words.every((w)=>hay.includes(w))});
out.textContent="";for(const d of hits.slice(0,50)){const li=el("li"),a=el("a");a.href=d[3];a.append(el("b","",d[0]),el("span","where",[d[1],d[2]].filter(Boolean).join(", ")));li.append(a);out.append(li)}
browse.hidden=true;count.textContent=!hits.length?"Nothing matches. Try one word.":hits.length>50?"First 50 of "+hits.length+" matches. Add a word to narrow them.":hits.length+(hits.length===1?" match":" matches")},
()=>{count.textContent="Search did not load. Check your connection and type again, or use the categories below.";browse.hidden=false})}
box.addEventListener("input",show);box.form.addEventListener("submit",(e)=>{e.preventDefault();show()});
box.addEventListener("keydown",(e)=>{if(e.key==="Escape"){box.value="";show()}});
const q=new URLSearchParams(location.search).get("q");if(q)box.value=q;if(box.value)show()})()`;

// Submit and claim forms: one send at a time, and what was typed stays until it has arrived.
const SEND = `(()=>{const f=document.querySelector("form[data-send]"),b=f.querySelector("button"),note=f.querySelector("[role=status]"),label=b.textContent;let busy=false;
const to=f.dataset.email;
const words=()=>[...new FormData(f)].filter(([k,v])=>v&&!f.elements[k].dataset.skip&&k!=="company_url").map(([k,v])=>k+": "+v).join("\\n");
const done=(text)=>{for(const e of f.querySelectorAll("label,input,textarea,select,div,.btn"))e.hidden=true;note.textContent=text};
f.addEventListener("submit",async(e)=>{e.preventDefault();if(busy)return;
if(f.elements.company_url.value)return done("Sent. Thank you.");
if(f.dataset.post){busy=true;b.disabled=true;b.textContent="Sending…";note.textContent="";
try{const r=await fetch(f.dataset.post,{method:"POST",body:new FormData(f),headers:{Accept:"application/json"},signal:AbortSignal.timeout(20000)});if(!r.ok)throw 0;done("Sent. Thank you. We read every one before anything goes on the site.")}
catch{busy=false;b.disabled=false;b.textContent=label;note.textContent="It did not send. What you typed is still here. Try again"+(to?", or write to "+to:"")+"."}return}
const text=words(),copy=f.querySelector("#copy");copy.hidden=false;copy.querySelector("textarea").value=text;
note.textContent="Your mail app should open with this filled in. Press send there. If nothing opened, copy the text below and email it to "+to+".";
location.href="mailto:"+to+"?subject="+encodeURIComponent(f.dataset.subject)+"&body="+encodeURIComponent(text)})})()`;

export function render(csv, site = {}, pro, today = new Date().toLocaleDateString("sv")) {
  if (!site.name) throw new Error('site.json needs a "name".');
  const base = (site.url || "").replace(/\/+$/, "");
  if (base && !/^https?:\/\//.test(base)) throw new Error('"url" in site.json must start with https://');
  const accent = colours(site.accent), [one, many] = site.noun || ["listing", "listings"];
  const data = read(csv), { listings, categories } = data;
  if (!listings.length) throw new Error("No row has a name, so there is nothing to publish.");
  const thin = thinReasons(listings), warnings = [];
  for (const l of listings) if (l.badWebsite) warnings.push(`row ${l.row}: the website is not an http address and was left out`);

  // Links carry .html so the site also works opened from a folder; cleanUrls drops it for hosts that do.
  const link = (path) => (site.cleanUrls ? path.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "") || "./" : path);
  const abs = (path) => {
    const p = path.replace(/(^|\/)index\.html$/, "$1");
    return `${base}/${site.cleanUrls ? p.replace(/\.html$/, "") : p}`;
  };
  const where = (l) => `listing/${l.slug}.html`, catPath = (c) => `category/${c.slug}.html`;
  const count = (n) => `${n} ${n === 1 ? one : many}`;
  const a = /^[aeiou]/i.test(one) ? "an" : "a";

  const ctx = { site, base, today, listings, esc, link, where, one, a, warnings, SEND };
  const extra = pro ? pro(ctx) : null;
  ctx.extra = extra;

  const shell = (path, { title, description = "", body, ld, noindex, script }) => {
    const up = path.includes("/") ? "../" : "";
    const nav = [["submit.html", `Add ${a} ${one}`], ...(extra ? extra.nav : [])].map(([p, t]) => `<a href="${up}${link(p)}">${esc(t)}</a>`).join("");
    return `<!doctype html><html lang="${esc(site.lang || "en")}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>${description ? `<meta name="description" content="${esc(description.replace(/\s+/g, " ").slice(0, 160))}">` : ""}${noindex ? '<meta name="robots" content="noindex">' : base ? `<link rel="canonical" href="${esc(abs(path))}">` : ""}<style>${css(accent)}</style>${ld ? ld.map((o) => `<script type="application/ld+json">${json({ "@context": "https://schema.org", ...o })}</script>`).join("") : ""}</head><body><header><div class="w">${path === "index.html" ? "" : `<a class="home" href="${up}${link("index.html")}">${esc(site.name)}</a>`}${nav}</div></header><main class="w">${body}</main>${site.footer || !extra ? `<footer><div class="w">${site.footer ? `<p>${esc(site.footer)}</p>` : ""}${extra ? "" : `<p>Built with <a href="${BADGE}" rel="nofollow">Directory Site</a></p>`}</div></footer>` : ""}${script ? `<script>${script}</script>` : ""}</body></html>`;
  };
  ctx.shell = shell;

  const row = (l, up, long) => {
    const f = extra?.featured(l);
    return `<li${extra ? extra.attrs(l) : ""}><a href="${up}${link(where(l))}"><b>${f ? extra.tag : ""}${esc(l.name)}</b><span class="where">${esc(long ? [l.category, l.city].filter(Boolean).join(", ") : l.city)}</span>${l.description ? `<span class="about">${esc(l.description)}</span>` : ""}</a></li>`;
  };
  const ordered = (items) => [...items].sort((a, b) => (extra ? extra.featured(b) - extra.featured(a) : 0) || a.name.localeCompare(b.name));
  const list = (items, up, long) => `<ul class="rows">${items.map((l) => row(l, up, long)).join("")}</ul>`;
  const crumbs = (trail) => ({
    html: `<nav class="crumbs" aria-label="Breadcrumb">${trail.map(([t, p]) => `<a href="../${link(p)}">${esc(t)}</a>`).join(" / ")}</nav>`,
    ld: (self, name) => ({ "@type": "BreadcrumbList", itemListElement: [...trail, [name, self]].map(([t, p], i) => ({ "@type": "ListItem", position: i + 1, name: t, item: abs(p) })) }),
  });

  const files = {};
  const cats = categories.map((c) => `<li><a href="${link(catPath(c))}">${esc(c.name)}<span>${c.items.length}</span></a></li>`).join("");
  const top = extra ? ordered(listings.filter(extra.featured)) : [];
  files["index.html"] = shell("index.html", {
    title: site.title || (site.tagline ? `${site.name}: ${site.tagline}` : site.name),
    description: site.tagline || `${count(listings.length)} in ${site.name}`,
    ld: base && [{ "@type": "WebSite", name: site.name, url: abs("index.html") }],
    body: `<h1>${esc(site.name)}</h1>${site.tagline ? `<p class="lead">${esc(site.tagline)}</p>` : ""}<form class="search" role="search" style="max-width:none;gap:0"><label for="q">Search ${esc(count(listings.length))}</label><input id="q" name="q" type="search" autocomplete="off" placeholder="Name, town or what you need"></form><p class="count" id="count" role="status"></p><ul class="rows" id="found"></ul><div id="browse">${top.length ? `<section class="featured" aria-label="Featured">${list(top, "", true)}</section>` : ""}<ul class="cats">${cats}</ul>${categories.map((c) => `<section><div class="head"><h2>${esc(c.name)}</h2>${c.items.length > 5 ? `<a href="${link(catPath(c))}">All ${c.items.length}<span class="hp"> in ${esc(c.name)}</span></a>` : ""}</div>${list(ordered(c.items).slice(0, 5), "")}</section>`).join("")}</div>`,
    script: SEARCH + (extra ? extra.script : ""),
  });

  for (const c of categories) {
    const path = catPath(c), trail = crumbs([[site.name, "index.html"]]), intro = site.categories?.[c.name] || "";
    files[path] = shell(path, {
      title: `${c.name} (${c.items.length}) | ${site.name}`,
      description: intro || `${count(c.items.length)} under ${c.name}: ${c.items.slice(0, 4).map((l) => l.name).join(", ")}`,
      noindex: c.items.length < 3 && !intro,
      ld: base && [trail.ld(path, c.name), { "@type": "ItemList", name: c.name, itemListElement: ordered(c.items).map((l, i) => ({ "@type": "ListItem", position: i + 1, url: abs(where(l)), name: l.name })) }],
      body: `${trail.html}<h1>${esc(c.name)}</h1><p class="lead">${esc(intro || count(c.items.length))}</p><div style="margin-top:28px">${list(ordered(c.items), "../")}</div>`,
      script: extra ? extra.script : "",
    });
  }

  for (const l of listings) {
    const path = where(l), trail = crumbs([[site.name, "index.html"], [l.category, catPath(l.cat)]]), place = [l.address, l.city].filter(Boolean).join(", ");
    const near = l.cat.items.filter((x) => x !== l);
    const facts = [
      ["Address", esc(place)],
      ["Phone", l.phone && `<a href="tel:${esc(l.phone.replace(/[^\d+]/g, ""))}">${esc(l.phone)}</a>`],
      ["Website", l.website && `<a href="${esc(l.website)}" rel="${extra?.featured(l) ? "sponsored noopener" : "noopener"}"${extra?.featured(l) ? ` data-paid="${esc(l.until)}"` : ""}>${esc(new URL(l.website).host.replace(/^www\./, ""))}</a>`],
      ["Hours", esc(l.hours)],
    ].filter(([, v]) => v);
    files[path] = shell(path, {
      title: `${l.name}${l.city ? `, ${l.city}` : ""} | ${site.name}`,
      description: l.description || `${l.name}: ${l.category}${place ? ` at ${place}` : ""}`,
      noindex: thin.has(l),
      ld: base && [trail.ld(path, l.name), {
        "@type": site.type || "LocalBusiness", name: l.name, url: abs(path),
        ...(l.description && { description: l.description }), ...(l.phone && { telephone: l.phone }), ...(l.website && { sameAs: l.website }),
        ...(place && { address: { "@type": "PostalAddress", ...(l.address && { streetAddress: l.address }), ...(l.city && { addressLocality: l.city }) } }),
        // Search engines read hours only in this exact shape, "Mo-Fr 09:00-17:00". Anything else stays as text on the page.
        ...(/^((Mo|Tu|We|Th|Fr|Sa|Su)([-,](Mo|Tu|We|Th|Fr|Sa|Su))* \d\d:\d\d-\d\d:\d\d(, |; )?)+$/.test(l.hours) && { openingHours: l.hours.split(/[;,] /) }),
      }],
      body: `${trail.html}<h1${extra ? extra.attrs(l) : ""}>${extra?.featured(l) ? extra.tag : ""}${esc(l.name)}</h1>${facts.length ? `<dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>` : ""}${l.description ? `<p class="text">${esc(l.description)}</p>` : ""}${l.tags.length ? `<p class="tags">${esc(l.tags.join(" · "))}</p>` : ""}${extra ? extra.listing(l) : ""}${near.length ? `<div class="head" style="margin-top:40px"><h2>More in ${esc(l.category)}</h2>${near.length > 5 ? `<a href="../${link(catPath(l.cat))}">All ${l.cat.items.length}</a>` : ""}</div>${list(near.slice(0, 5), "../")}` : ""}`,
      script: extra ? extra.script : "",
    });
  }

  const field = (id, label, attrs = "") => `<div><label for="${id}">${label}</label><input id="${id}" name="${id}" ${attrs}></div>`;
  ctx.field = field;
  ctx.form = (subject, inside, button) => {
    if (!site.form && !site.email) return `<p class="lead" style="margin-top:28px">This form is not set up yet.</p>`;
    return `<form data-send data-subject="${esc(subject)}" data-post="${esc(site.form || "")}" data-email="${esc(site.email || "")}" action="${esc(site.form || "mailto:" + site.email)}" method="post"${site.form ? "" : ' enctype="text/plain"'}>${Object.entries(site.formFields || {}).map(([k, v]) => `<input type="hidden" data-skip="1" name="${esc(k)}" value="${esc(v)}">`).join("")}${inside}<div class="hp" aria-hidden="true"><label>Leave this empty <input name="company_url" tabindex="-1" autocomplete="off"></label></div><button class="btn">${esc(button)}</button><p class="note" role="status"></p><div id="copy" hidden><label>Your text<textarea rows="8" readonly data-skip="1" name="copytext"></textarea></label></div></form>`;
  };
  files["submit.html"] = shell("submit.html", {
    title: `Add ${a} ${one} | ${site.name}`,
    description: `Send ${a} ${one} to ${site.name}.`,
    body: `<h1>Add ${a} ${esc(one)}</h1><p class="lead">We read every one before it goes on the site.</p>${ctx.form(`New ${one} for ${site.name}`,
      field("name", "Name", "required autocomplete=organization") +
      `<div><label for="category">Category</label><select id="category" name="category">${categories.map((c) => `<option>${esc(c.name)}</option>`).join("")}<option>Something else</option></select></div>` +
      field("city", "Town or city") + field("address", "Street address", "autocomplete=street-address") + field("phone", "Phone", "type=tel autocomplete=tel") + field("website", "Website", "inputmode=url autocomplete=url") +
      `<div><label for="description">What people should know</label><textarea id="description" name="description" rows="4"></textarea></div>` +
      field("email", "Your email, if we have a question", "type=email autocomplete=email"), "Send it")}`,
    script: site.form || site.email ? SEND : "",
  });
  if (!site.form && !site.email) warnings.push('site.json has no "email" or "form", so the submit page cannot send anything');

  files["404.html"] = shell("404.html", { title: `Not found | ${site.name}`, noindex: true, body: `<h1>That page is not here</h1><p class="lead"><a href="${base || ""}/">Go to the front page of ${esc(site.name)}</a>.</p>` });
  files["data.js"] = `window.DIR_DATA=${json(listings.map((l) => [l.name, l.category, l.city, link(where(l)), `${l.tags.join(" ")} ${l.description}`]))}`;

  extra?.pages(files);

  if (base) {
    const indexed = Object.keys(files).filter((p) => p.endsWith(".html") && !files[p].includes('<meta name="robots" content="noindex">'));
    files["sitemap.xml"] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexed.map((p) => `<url><loc>${esc(encodeURI(abs(p)))}</loc></url>`).join("\n")}\n</urlset>\n`;
    files["robots.txt"] = `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`;
  } else warnings.push('site.json has no "url", so there is no sitemap, canonical link or structured data');

  return {
    files,
    report: {
      listings: listings.length, categories: categories.length, skipped: data.skipped, unused: data.unused, warnings,
      ending: extra ? extra.ending : [],
      thin: [...thin].map(([l, why]) => `${l.name} (row ${l.row}): ${why}`),
    },
  };
}
