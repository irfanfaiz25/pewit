/** What the Worker is bound to (see `wrangler.toml`). There are no secrets. */
export interface Env {
  /** The bucket holding one object per share: the ciphertext, plus the token hash and the expiry as metadata. */
  SHARES: R2Bucket;
  /** The viewer's static files. */
  ASSETS: Fetcher;
  /** Creating a share, per IP. */
  CREATE_LIMITER: RateLimit;
  /** Reading, updating and removing a share, per IP. */
  ACCESS_LIMITER: RateLimit;
  /** Pictures, per IP: one page can load 200, and an office shares one address. */
  FILES_LIMITER: RateLimit;
}
