/**
 * The version label in the word list header (#344). Kept apart from
 * vite.config.ts so a test can read it.
 *
 * The deployed site is built by Cloudflare Workers Builds with no build
 * variables and no .env, so the label falls back to what the build knows:
 * the package version, and the branch and commit that Workers Builds passes
 * in WORKERS_CI_BRANCH / WORKERS_CI_COMMIT_SHA. Values in .env still win.
 * Neither is secret, so compiling them into the public JS is fine.
 */
export function buildInfo(env: Record<string, string | undefined>, packageVersion: string) {
  const version = env.VITE_APP_VERSION || packageVersion
  const branch = env.WORKERS_CI_BRANCH
  const commit = env.WORKERS_CI_COMMIT_SHA?.slice(0, 7)
  const build = branch && commit ? `${branch}@${commit}` : branch || commit || 'local'
  return { version, env: env.VITE_APP_ENV || build }
}
