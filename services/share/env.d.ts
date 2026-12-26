// What `import { env, exports } from 'cloudflare:workers'` gives in tests: the bindings of `wrangler.toml` and the
// Worker's own handlers. (A script file, not a module, so the namespace merges with the runtime's.)
declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import('./src/index');
  }
  interface Env {
    SHARES: R2Bucket;
    ASSETS: Fetcher;
    CREATE_LIMITER: RateLimit;
    ACCESS_LIMITER: RateLimit;
    FILES_LIMITER: RateLimit;
  }
}
