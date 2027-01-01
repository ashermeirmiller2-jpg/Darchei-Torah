# Shivti

Shivti is a Torah listening application.

## For agents: shivti3 source of truth, audio rule, deploy recipe (updated Dec 24, 2026)

- **Source of truth:** GitHub `ashermeirmiller2-jpg/Darchei-Torah`, branch `shivti-3` (Mac code pushed Dec 24, 2026; head `ed21157` plus audio-fix commit `6c2558d`). Never deploy `shivti3` from an unsynced or stale copy.
- **Audio rule:** NEVER proxy audio bytes through Vercel (Fast Origin Transfer quota; 75% of 10GB burned Dec 2026). `darchei-torah-app/api/stream.mjs` 307-redirects to `https://darchei-torah.onrender.com/api/recordings/<id>`, which serves 206 ranges + CORS. Cloudflare Worker cache was tried and rejected (0.51–0.67s play start); Asher's target is `<100ms` press-play-to-sound.
- **Deploy recipe:**
  - Vercel project: `shivti3` (`prj_j0nHSDIBvsHGLGT6JnoMg0Xv4Cyo`)
  - Tool/call: `create_deployment`, `target: production`
  - `gitSource`: `github`, `repoId: 1500217578`, `ref: shivti-3`, `sha=<commit>`
  - `projectSettings`: `rootDirectory: darchei-torah-app`, `buildCommand: 'npm run build:web'`, `installCommand: 'npm install'`, `outputDirectory: dist`
  - No auto-deploy on push; deploy your own changes.
  - Never use `redeploy-withLatestCommit` (rebuilds old commit).
  - Without `rootDirectory`, the build fails with `ENOENT package.json`.
- **Production (Dec 24, 2026):** deployment `dpl_9wsY5WeCxwqfW3s5rqQvqh4S3Cws`, commit `6c2558d`, `shivti3.vercel.app`.
