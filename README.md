# KakiBudget

A spending tracker made of three static files (`index.html`, `style.css`, `app.js`).
It has no server and no database, so it runs on GitHub Pages as it is. It can also sync with a Google Sheet.

- **This month**: total, change from last month, list of expenses, breakdown by category
- **Totals**: this year, all time, monthly average, totals by year and by category, last-12-months chart
- Add, edit and delete expenses; search all expenses; track funds received
- **Google Sheet sync** (optional): the same data on every device, and you can edit it in the sheet too
- **Back up** (JSON), **Import** (JSON) and **CSV** export

## Where the data lives

- **Without the Google Sheet:** only in the browser you use (`localStorage`). Move it between devices with Back up / Import.
- **With the Google Sheet:** in your private Google Sheet, plus a copy in each browser so the app still works offline.
  Changes made offline are queued and sent when you're back online (the button shows "⚠ Not synced · N change(s) waiting").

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
5. Open the tracker, click **☁ Connect Google Sheet**, paste the URL and the key, and press **Connect**.
   - If this browser already has your data and the sheet is empty, it's uploaded to the sheet.
   - If both have data, you choose which copy to keep.
6. On every other phone or computer: open the site, click **☁ Connect Google Sheet**, and paste the same URL and key.

**First time with your old spreadsheet data:** Import `my-data/house-spending-data.json` (before or after connecting). It goes to the sheet too.

**Editing in the sheet:** you can add or change rows in the **Expenses** tab directly. Write dates as `2026-11-29`,
`2026-11` (month only) or `2025` (year only); `29/11/2026` also works. Rows the app can't read are skipped and
shown as "⚠ … sheet row(s) skipped". Hover the button to see which ones.

**Keep the key private.** Anyone with both the link and the key can read and change the data.
If it leaks, use **KakiBudget → Make a new secret key** and reconnect each device.

**If you change `Code.gs` later:** Deploy → **Manage deployments** → ✏️ → Version: **New version** → Deploy.
This keeps the same URL.

## Publish on GitHub Pages

1. Create a new repository on GitHub (e.g. `house-spending`).
2. Upload `index.html`, `style.css`, `app.js`, `README.md`, `.gitignore` and the `google-apps-script` folder.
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
