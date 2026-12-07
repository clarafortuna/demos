# Unified CSR Portal demo

A standalone, no-backend demo of the Unified CSR Portal for field walkthroughs. It covers:

- **Leave Request**: the same screens and wording as the portal's Leave Request tab, styled by the portal's own `vacation.css`.
  - CSR: request form with entitlement balances, Requests and Available (calendar) tabs, cancel dialog.
  - Supervisor: CSR tab (roster, Scheduled Leave with Approve and Deny, Submit Leave on behalf with Exception), Overview (who is off and the seven-day allotment), and the Pending Requests queue with bulk actions and a day detail panel.
  - Portal rules apply: closed days, holidays, daily seats per function, balances, and same-date conflicts are refused with the portal's messages. A CSR request goes to Pending; a supervisor's on-behalf request is approved straight away.
- **Individual**: monthly performance tracks, KPI cards, review sign-off, employee interactions
- **Team** (supervisor): CSR profiles, team averages, pending and completed reviews, interaction insights, trend charts, leaderboard, metric heatmap

All people and numbers are fictional. Data is generated in the browser on load and kept **in memory only**: nothing is saved, no emails are sent, and a reload (or **Reset demo**) restores the starting data. Dates are generated relative to today, so the demo always looks current.

## Running it

Open `index.html` through any static web server, for example:

```powershell
python -m http.server 8000
```

Then browse to `http://localhost:8000/`. Opening the file directly from disk also works in most browsers.

Fonts and Chart.js load from public CDNs. Without internet the page still works, but the two charts on Team show a short notice instead.

## Hosting on GitHub Pages

1. Put the contents of this folder at the root of a private repo in the organization.
2. In the repo, go to **Settings → Pages**, and set **Source** to *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. Under **Visibility**, keep it **Private** so only signed-in organization members can open it.

## Suggested demo script

1. Switch **Viewing as** to a CSR (for example Maria Lopez). The page opens on **Leave Request**.
2. Show the **Available** calendar, then request dates. Try 12/24 (company closed) or a red day (at capacity) to show the refusal, then submit a good range. It appears as **Pending** and the balance drops.
3. Switch to the supervisor (Daniel Brooks). In **Pending Requests**, tick the new days and **Approve**, or open **View** for the day detail panel.
4. Show **Overview** (who is off this week and seats left), then the **CSR** tab: pick a CSR, cancel a scheduled day, or submit leave on their behalf with **Exception** on.
5. Switch back to the CSR to show the days now **Approved**.
6. Open **Team**, point out pending reviews, click a CSR to drill into **Individual**, and sign a review with **Review**.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page shell, demo banner, role switcher |
| `styles.css` | Shell, Individual and Team styles, matching the production portal |
| `vacation.css` | The portal's Leave Request stylesheet, copied unchanged |
| `data.js` | Fictional data generator, scoring thresholds, holidays and seat limits |
| `leave.js` | Leave Request tab: CSR and supervisor screens, rules, in-memory submit, approve, deny and cancel |
| `app.js` | Shell, Individual and Team views, review modal |
