# Hosting the web app on Cloudflare Workers

To use the web app on an iPhone without the iOS app, serve `web/` as static assets from Cloudflare Workers and add it to the Home Screen (#322). Cloudflare gives an HTTPS URL, which the service worker needs: over plain `http://192.168.x.x` the app opens but does not install for offline use.

The app is a static build (`web/dist`), so the Worker has no code: it serves the files and answers 404 for anything else, including `/api/*`.

The deploy settings live in `web/wrangler.jsonc` (#324): the Worker name, the assets directory and the compatibility date. Change them there, in a pull request, not in the dashboard.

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
   | Deploy command | `npx wrangler deploy` |
   | Root directory | `web` |
   | Build variables | none |

   In **監視パスを構築する (Build watch paths)** below it, set:

   | Field | Value |
   | --- | --- |
   | パスを含む (Include paths) | `web/*` (replace the default `*`) |
   | パスを除外する (Exclude paths) | `node_modules/**, .git/` (the default) |

   Save.

5. Switch to **プレビューのベース (Preview base)** in the same switch and turn **プレビューブランチのビルド (Preview branch builds)** off. Save.

   Other branches, pull requests included, are not built with the production settings. With preview builds on, the "Workers Builds" check of PR #323 failed at the build step with `ENOENT ... /opt/buildhome/repo/package.json`, so it ran from the repository root, and it kept failing after the preview base was set to root directory `web` with `npx wrangler versions upload`. Why the preview base was not applied is not known; preview URLs are not needed to use the app, so they are off.

   Do not put `versions upload` in the production deploy command: `develop` would then upload without ever going live.

6. Back on the **デプロイ (Deployments)** tab, deploy `develop`. "ビルドを再試行" on an old build may reuse the old settings; start a new deployment if it does. When every stage (initialize, clone, install, build, deploy) is green, the log ends with the URL `https://english-learn-app.<account>.workers.dev`.

After that, every push to `develop` deploys.

### Why these values

- **Root directory `web`**: the repository root has no `package.json`, so with `/` the build fails at once.
- **Deploy command `npx wrangler deploy`**: run in `web/` (the root directory above), it reads `web/wrangler.jsonc`:

  | Setting | Meaning |
  | --- | --- |
  | `name` | The Worker to deploy to. Must match the project name in the dashboard; it is also the first label of the `workers.dev` URL. |
  | `assets.directory` | `./dist`, the output of `npm run build`, uploaded as static assets with no Worker script. |
  | `compatibility_date` | Pins the Workers runtime's behaviour to that date's, so later runtime changes do not alter this Worker. It serves files only, so the date changes nothing today; revisit it if a Worker script is ever added. A future date is rejected. |

  `deploy` makes the upload live at once; `versions upload` only uploads.
- **Watch paths `web/*`**: with the default `*`, every push to `develop` builds and deploys, including changes to `docs/`, `aws/` and the iOS app that cannot change the web app. Only changes under `web/` (which holds `wrangler.jsonc`, `.node-version` and `public/_headers` too) start a build. This is not about cost: static assets are served free and without a request limit, and a build takes about a minute against the Free plan's 3,000 build minutes a month ([Workers Builds limits](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/), [static assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)). To deploy anyway after a change outside `web/`, use 新しいデプロイ (New deployment) on the Deployments tab.
- **No build variables**: do not add `VITE_VOICEVOX_API_KEY_POC`. Every `VITE_*` value is compiled into the public JS, so anyone with the URL could read the key. Enter a VOICEVOX endpoint and key in the app's Settings on each device instead. The version label in the word list header needs none either (#344): the build takes the version from `web/package.json` and the branch and commit from `WORKERS_CI_BRANCH` / `WORKERS_CI_COMMIT_SHA`, which Workers Builds sets itself, so it reads like `v0.1.0 · develop@a524cde`.

The Node version comes from `web/.node-version` (24, the same as Web CI). Response headers come from `web/public/_headers`, which Workers static assets read: `sw.js`, the manifest and `index.html` are always revalidated so a deploy is noticed, and the hashed files in `assets/` are cached for a year.

### Deploying from a Mac

The same file serves a deploy by hand, without the dashboard:

```bash
cd web
npm run build
npx wrangler deploy --dry-run   # check: lists the files it would upload
npx wrangler deploy             # needs `npx wrangler login` once
```

A push to `develop` deploys anyway; this is for checking the settings or deploying while Workers Builds is down.

**Check `web/.env` before building.** Workers Builds has no `.env`, but `npm run build` on a Mac reads `web/.env`, and every `VITE_*` value in it is compiled into the public JS that `wrangler deploy` uploads (#356). A `VITE_VOICEVOX_API_KEY_POC` there becomes readable by anyone with the URL, and `VITE_DEV_TOOLS=true` ships the Developer Tools page. Build with those lines commented out, or move `.env` aside for the build:

```bash
# Prints a count, never the values: 0 means safe to deploy.
grep -cE '^VITE_VOICEVOX_API_KEY_POC=.|^VITE_DEV_TOOLS=true' .env
```

### Moving an existing project to wrangler.jsonc

Projects set up before #324 have the long command `npx wrangler deploy --assets=./dist --name english-learn-app --compatibility-date=2026-12-01` in the dashboard. It keeps working after `wrangler.jsonc` reaches `develop`, since command-line flags override the file. Shorten the dashboard's deploy command to `npx wrangler deploy` **after** the merge, not before: before it, `develop` has no file and the bare command fails.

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
