import { describe, expect, it } from 'vitest'
import { buildInfo } from '../../build-info'

describe('buildInfo (#344)', () => {
  it('falls back to the package version and "local" with nothing set', () => {
    expect(buildInfo({}, '0.1.0')).toEqual({ version: '0.1.0', env: 'local' })
  })

  it('shows the branch and short commit that Workers Builds passes', () => {
    const env = { WORKERS_CI_BRANCH: 'develop', WORKERS_CI_COMMIT_SHA: 'a524cde0123456789abcdef0123456789abcdef0' }
    expect(buildInfo(env, '0.1.0')).toEqual({ version: '0.1.0', env: 'develop@a524cde' })
  })

  it('shows whichever of branch and commit is there', () => {
    expect(buildInfo({ WORKERS_CI_BRANCH: 'develop' }, '0.1.0').env).toBe('develop')
    expect(buildInfo({ WORKERS_CI_COMMIT_SHA: 'a524cde0123' }, '0.1.0').env).toBe('a524cde')
  })

  it('lets .env values win, and ignores them when empty', () => {
    const env = { VITE_APP_VERSION: '2.0.0', VITE_APP_ENV: 'poc', WORKERS_CI_BRANCH: 'develop', WORKERS_CI_COMMIT_SHA: 'a524cde0' }
    expect(buildInfo(env, '0.1.0')).toEqual({ version: '2.0.0', env: 'poc' })
    expect(buildInfo({ VITE_APP_VERSION: '', VITE_APP_ENV: '' }, '0.1.0')).toEqual({ version: '0.1.0', env: 'local' })
  })
})
