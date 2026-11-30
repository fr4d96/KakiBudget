# KakiBudget

A spending tracker made of three static files (`index.html`, `style.css`, `app.js`).
It has no server and no database, so it runs on GitHub Pages as it is. It can also sync with a Google Sheet.

- **Home**: this month's total, comparison with last month, daily average, daily/monthly chart, categories, recent expenses
- **Activity**: search, filter by month or all time, sort; tap any row to edit it
- **Add**: expense or refund, with an exact day, a month only, or a year only
- **Plan**: an optional monthly spending limit, and funds received (all-time)
- **More**: Insights (yearly and all-time totals), Google Sheet connection, backups, CSV export, App animations, sample data
- **Google Sheet sync** (optional): the same data on every device, and you can edit it in the sheet too

## Where the data lives

- **Without the Google Sheet:** only in the browser you use (`localStorage`). Move it between devices with **More → Download a backup / Import a backup**.
- **With the Google Sheet:** in your private Google Sheet, plus a copy in each browser so the app still works offline.
  Changes made offline are queued and sent when you're back online (the status shows "N changes waiting").

## Connect a Google Sheet (about 10 minutes, once)

1. Create a new Google Sheet (go to <https://sheets.new>), and name it e.g. *KakiBudget*.
2. In the sheet: **Extensions → Apps Script**. Delete the sample code, paste in everything from
   `google-apps-script/Code.gs`, then press **Save** (💾).
3. Go back to the sheet tab and reload it. A **KakiBudget** menu appears. Click **KakiBudget → Show secret key**.
   - The first time, Google asks for permission: **Continue** → choose your account → *"Google hasn't verified this app"*
     → **Advanced** → **Go to … (unsafe)** → **Allow**. This warning appears because the script is yours and not published; it only touches this sheet.
   - Click the menu item again if needed. Copy the key it shows. The **Expenses** and **Funds** tabs are now created.
4. Back in Apps Script: **Deploy → New deployment** → gear icon → **Web app**.
   - *Execute as:* **Me**
   - *Who has access:* **Anyone** (the secret key is what protects your data)
   - Press **Deploy** and copy the **Web app URL** (it ends in `/exec`).
5. Open the tracker, go to **More → Google Sheets connection**, paste the URL and the key, and press **Connect my Sheet**.
   - If this browser already has your data and the sheet is empty, it's uploaded to the sheet.
   - If both have data, you choose which copy to keep.
6. On every other phone or computer: open the site, go to **More → Google Sheets connection**, and paste the same URL and key.

**First time with your old spreadsheet data:** use **More → Import a backup** with `my-data/house-spending-data.json` (before or after connecting). It goes to the sheet too.

**Editing in the sheet:** you can add or change rows in the **Expenses** tab directly. Write dates as `2026-11-29`,
`2026-11` (month only) or `2025` (year only); `29/11/2026` also works. Rows the app can't read are skipped and
shown as "Synced · N rows skipped". Hover the sync status to see which ones.

**Keep the key private.** Anyone with both the link and the key can read and change the data.
If it leaks, use **KakiBudget → Make a new secret key** and reconnect each device.

**If you change `Code.gs` later:** Deploy → **Manage deployments** → ✏️ → Version: **New version** → Deploy.
This keeps the same URL.

## Using the app

- **Phone:** the bottom bar has Home, Activity, **Add** (the big button in the middle), Plan and More.
  **Wider screens:** a sidebar with the same pages plus Insights.
- **Sample mode:** a brand-new browser opens a clearly labelled sample. Sample records live only in memory:
  they are never saved, queued or sent to the Sheet. Press **Make it yours** to start your own tracker.
  A browser that already has your data, or a saved Sheet connection, opens your tracker directly.
- **Budgets** are spending limits, kept in this browser only (key `kakibudget.preferences.v2`). They are
  included in JSON backups but **not** sent to the Google Sheet. Funds stay all-time totals, not monthly income.
- **Amount privacy:** the eye button hides amounts on screen (a visual convenience, not encryption).
- **App animations:** buttons, sheets, totals and charts move gently, and saving shows a short confirmation.
  Turn it off in **More → App animations**. Your device's "reduce motion" setting always wins.
  See [ANIMATIONS.md](ANIMATIONS.md).
- **Payment QR codes:** tap the QR button (top bar), a chip in the **Pay** strip on Home, or open the site at
  `#pay` (good for a home-screen bookmark). Add, label, edit and delete codes there; each code can be saved as an image
  for your bank app's "scan from gallery", shared, or turned into a pre-filled *Food ordering* expense.
  Codes stay in this browser (key `kakibudget.qr.v1`) and are included in JSON backups, never sent to the Sheet.
  To copy them to another phone use **More → Send QR codes to another phone**, then **Import QR codes** there.
- **Keyboard:** `N` adds an expense, `P` shows payment QR codes, `/` searches, `Escape` closes a dialog.
- Saved on this device ≠ synced: the save confirmation means the record is stored in this browser;
  the sync status shows separately whether it has reached the Google Sheet.

**Storage keys** (unchanged from earlier versions): `house-spending-tracker.v1` (records),
`house-spending-tracker.sync` (Sheet link and key), `house-spending-tracker.queue` (changes waiting),
`kakibudget.preferences.v2` (budgets, amount privacy, animations).

**Tests:** `node tests/run.mjs` runs 221 browser checks in headless Chrome (Node 22+, no install needed if
Chrome for Testing is in the Playwright cache; otherwise set `CHROME_PATH`). They never contact Google.

## Publish on GitHub Pages

1. Create a new repository on GitHub (e.g. `house-spending`).
2. Upload `index.html`, `style.css`, `app.js`, `README.md`, `ANIMATIONS.md`, `.gitignore` and the `google-apps-script` folder.
   **Do not upload `my-data/`**: a Pages site is public.
3. **Settings → Pages**: Source *Deploy from a branch*, branch `main`, folder `/ (root)`, **Save**.
4. After a minute it's live at `https://<your-username>.github.io/house-spending/`.

### Custom domain (optional)

1. Buy a domain from any registrar (e.g. Namecheap, Cloudflare, Exabytes for `.my`).
2. In the repo: **Settings → Pages → Custom domain**, enter e.g. `spending.yourdomain.com` and press **Save**.
3. At your registrar's DNS settings, add:
   - for a **subdomain** like `spending.yourdomain.com`: a `CNAME` record `spending` → `<your-username>.github.io`
   - for the **bare domain** `yourdomain.com`: four `A` records → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
4. Wait for the DNS check to pass (minutes to a few hours), then tick **Enforce HTTPS**.
5. Recommended: verify the domain under your GitHub profile **Settings → Pages**, so nobody else can point it at their site.

Each web address has its own browser storage. After switching to the new domain, connect the Google Sheet
again (or Import a backup) on each device.

## Releasing

Before each push to `main`, bump the version in **both** places: `APP_VERSION` near the top of `app.js`,
and in `index.html` (the `kakibudget-version` meta tag and the `?v=` on `app.js` and `style.css`).
The host caches `app.js` for hours but the page for minutes; without a new version a phone can load the new page
with old code and show a blank, unresponsive app. `node tests/run.mjs release` checks the versions match.
