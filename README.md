# Turn a Google Sheet or CSV into a directory website you own

One command makes the whole site: search, category pages, a page for every listing, a submit form and a sitemap. Plain HTML files, any host, no database, no monthly fee.

- **Free here:** any number of listings and sites, for you or a client. Each page ends with a "Built with Directory Site" line, and we ask you to leave it in.
- **Paid, $99 once:** no such line, featured spots that businesses pay for through your own Stripe link and that come down on their end date, and a claim page for owners.
- **Try it with your own rows first, nothing to install:** https://anvolworks.com/kits/directory-site/?ref=github-google-sheet-directory-website&from=github

## Build one

Needs Node 18 or newer. No packages.

```bash
git clone https://github.com/ChrisWu132/google-sheet-directory-website.git
cd google-sheet-directory-website
node build.mjs
```

Open `directory/index.html`. That is the sample, 15 made-up bike shops.

For your own list, save the sheet as a CSV, use the column names in `DIRECTORY.md`, change `site.json`, and run:

```bash
node build.mjs my-listings.csv
```

**With Claude Code, Codex or Cursor**, say: "Read DIRECTORY.md and build my directory from my spreadsheet."

## When to pick something else

- You want visitor accounts, reviews or an admin area: a Next.js boilerplate such as Dirstarter or Mkdirs, or a WordPress plugin such as HivePress or GeoDirectory.
- You never want to run a command: a hosted builder such as SpreadSimple or Directify, for a monthly fee.
- You do not have a list yet. This does not find businesses for you.

## What it will not do

- A new row in the sheet does not appear by itself. You build again and upload.
- It holds a listing page back from search engines when there is almost nothing on it, and tells you which.

Made by Anvol, Inc. Free to use under `LICENSE.txt`; please do not sell it as a template of your own.
