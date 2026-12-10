# Hosting the web app on Cloudflare Pages

To use the web app on an iPhone without the iOS app, serve `web/` from Cloudflare Pages and add it to the Home Screen (#322). Pages gives an HTTPS URL, which the service worker needs: over plain `http://192.168.x.x` the app opens but does not install for offline use.

## One-time setup (Cloudflare dashboard)

1. Workers & Pages > Create > Pages > **Connect to Git**, and pick this repository.
2. Build settings:

   | Setting | Value |
   | --- | --- |
   | Production branch | `develop` |
   | Framework preset | None |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Root directory (Advanced) | `web` |

3. Leave the environment variables empty. **Do not add `VITE_VOICEVOX_API_KEY_POC`**: every `VITE_*` value is compiled into the public JS, so anyone with the URL could read the key. Enter a VOICEVOX endpoint and key in the app's Settings on each device instead.
4. Save and Deploy. The site is at `https://<project>.pages.dev`.

After that, every push to `develop` deploys production, and every other branch gets a preview URL.

The Node version comes from `web/.node-version` (24, the same as Web CI). Response headers come from `web/public/_headers`: `sw.js`, the manifest and `index.html` are always revalidated so a deploy is noticed, and the hashed files in `assets/` are cached for a year.

## Install on iPhone

1. Open the `pages.dev` URL in **Safari**.
2. Share > **Add to Home Screen**.
3. Open it once from the Home Screen while online. After that it starts offline too.

A new deploy shows the "新しいバージョンがあります" banner on the next launch (see [pwa.md](pwa.md)).

## What works there and what does not

| Feature | On Pages |
| --- | --- |
| Word list, practice, import / export | Works, offline too |
| Speech (Web Speech API) | Works, with the voices iOS has installed |
| Speech recognition | Works in Safari; less reliable than the iOS app |
| VOICEVOX (zundamon) | Only if an endpoint (and key) is set in Settings |
| Generate sentences with Claude Code | No: it needs the launcher on the same machine (`/api/*` on loopback). Settings shows it as unavailable |
| Local voice (Kokoro) | No, for the same reason |
| Zundamon avatar | No: the art is git-ignored, so the Pages build does not have it |

## Moving your words to the iPhone

Words are stored in the browser, per origin. The `pages.dev` site starts with the sample words, separate from the launcher at `127.0.0.1:5280`. Export from the launcher page, send the file to the iPhone (AirDrop, iCloud Drive), and import it in the Pages app.

## Who can see it

A `pages.dev` URL is public: anyone who knows it can open the app. Words and settings stay on each device, so they see only the empty app. To restrict access, put the site behind Cloudflare Access (not set up here).
