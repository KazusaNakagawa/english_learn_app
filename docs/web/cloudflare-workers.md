# Hosting the web app on Cloudflare Workers

To use the web app on an iPhone without the iOS app, serve `web/` as static assets from Cloudflare Workers and add it to the Home Screen (#322). Cloudflare gives an HTTPS URL, which the service worker needs: over plain `http://192.168.x.x` the app opens but does not install for offline use.

The app is a static build (`web/dist`), so the Worker has no code: it serves the files and answers 404 for anything else, including `/api/*`.

## One-time setup (Cloudflare dashboard, on a computer)

Nothing here is done on the iPhone.

1. Sign in at <https://dash.cloudflare.com> (a free account is enough).
2. Workers & Pages > Create > import a repository from GitHub, and pick this repository. Authorizing GitHub is done by the account owner.
3. Open the new project, then the **設定 (Settings)** tab. In a narrow window the tab is hidden behind the `>` at the right end of the tab bar.
4. Under **ビルド (Build)**, with **プロダクション (Production)** selected in the switch beside the heading, set **ビルド構成 (Build configuration)**:

   | Field | Value |
   | --- | --- |
   | Production branch | `develop` |
   | Build command | `npm run build` |
   | Deploy command | `npx wrangler deploy --assets=./dist --name english-learn-app --compatibility-date=2026-12-01` |
   | Root directory | `web` |
   | Build variables | none |

   Save.

5. Switch to **プレビューのベース (Preview base)** in the same switch. Other branches, pull requests included, build with these settings, which do not inherit the production ones: left at root directory `/`, every pull request gets a failing "Workers Builds" check (`ENOENT ... /opt/buildhome/repo/package.json`). With **プレビューブランチのビルド (Preview branch builds)** on, set:

   | Field | Value |
   | --- | --- |
   | Build command | `npm run build` |
   | Preview command | `npx wrangler versions upload --assets=./dist --name english-learn-app --compatibility-date=2026-12-01` |
   | Root directory | `web` |

   Save. `versions upload` uploads a version without deploying it to production. To skip pull request builds instead, turn Preview branch builds off.

   Do not put `versions upload` in the production deploy command: `develop` would then upload without ever going live.

6. Back on the **デプロイ (Deployments)** tab, deploy `develop`. "ビルドを再試行" on an old build may reuse the old settings; start a new deployment if it does. When every stage (initialize, clone, install, build, deploy) is green, the log ends with the URL `https://english-learn-app.<account>.workers.dev`.

After that, every push to `develop` deploys.

### Why these values

- **Root directory `web`**: the repository root has no `package.json`, so with `/` the build fails at once.
- **Deploy command flags**: a bare `npx wrangler deploy` needs a `wrangler.jsonc`, which the repository does not have. `--assets=./dist` uploads the build as static assets with no Worker script; `--name` must match the project name in the dashboard.
- **No build variables**: do not add `VITE_VOICEVOX_API_KEY_POC`. Every `VITE_*` value is compiled into the public JS, so anyone with the URL could read the key. Enter a VOICEVOX endpoint and key in the app's Settings on each device instead.

The Node version comes from `web/.node-version` (24, the same as Web CI). Response headers come from `web/public/_headers`, which Workers static assets read: `sw.js`, the manifest and `index.html` are always revalidated so a deploy is noticed, and the hashed files in `assets/` are cached for a year.

## Install on iPhone

Send the `workers.dev` URL to the iPhone (AirDrop, Messages), then add it from Safari or Chrome.

### Safari

1. Open the URL in Safari.
2. Open the share sheet: on iOS 26, the **…** button beside the address bar > 共有 (Share); on earlier iOS, the share button (a square with an arrow) at the bottom.
3. Scroll down and tap **ホーム画面に追加 (Add to Home Screen)**.
4. Check that **Webアプリとして開く (Open as Web App)** is on, then tap **追加 (Add)**.

### Chrome (iOS 16.4 or later)

1. Open the URL in Chrome.
2. Tap the **share icon** (a square with an arrow) in the address bar.
3. Tap **ホーム画面に追加 (Add to Home Screen)**, then **追加 (Add)**.

### After adding

1. Open the app **from the Home Screen** once while online. That visit stores the files it needs offline.
2. Turn on Airplane Mode and open it again to check that it starts offline.

The Home Screen icon comes from `web/public/apple-touch-icon.png`, linked in `web/index.html`: iOS ignores the manifest icons for it (always in Chrome). iOS keeps the icon it saw when the app was added, so an app added before the icon existed shows a letter ("E") instead. Remove it from the Home Screen and add it again.

The Home Screen app keeps its own storage, separate from the browser tab it was added from. Import your words inside the Home Screen app, not in the tab.

A new deploy shows the "新しいバージョンがあります" banner on the next launch (see [pwa.md](pwa.md)). If an old version stays without the banner, close the app and open it again.

## What works there and what does not

| Feature | On Workers |
| --- | --- |
| Word list, practice, import / export | Works, offline too |
| Speech (Web Speech API) | Works, with the voices iOS has installed |
| Speech recognition | Works in Safari; less reliable than the iOS app |
| VOICEVOX (zundamon) | Only if an endpoint (and key) is set in Settings |
| Generate sentences with Claude Code | No: it needs the launcher on the same machine (`/api/*` on loopback). Settings shows it as unavailable |
| Local voice (Kokoro) | No, for the same reason |
| Zundamon avatar | No: the art is git-ignored, so the Cloudflare build does not have it |

## Moving your words to the iPhone

Words are stored in the browser, per origin. The `workers.dev` site starts with the sample words, separate from the launcher at `127.0.0.1:5280`. Export from the launcher page, send the file to the iPhone (AirDrop, iCloud Drive), and import it in the installed app.

## Who can see it

A `workers.dev` URL is public: anyone who knows it can open the app. Words and settings stay on each device, so they see only the empty app. To restrict access, put the site behind Cloudflare Access (the project's Access tab; not set up here).
