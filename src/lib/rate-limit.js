const buckets = new Map()

const CLEANUP_INTERVAL = 60_000
let cleanupTimer = null

function startCleanup() {
  if (cleanupTimer) return
  cleanupTimer = setInterval(() => {
    const now = Date.now()
    for (const [key, bucket] of buckets) {
      if (now - bucket.resetAt > 0) buckets.delete(key)
    }
    if (buckets.size === 0) {
      clearInterval(cleanupTimer)
      cleanupTimer = null
    }
  }, CLEANUP_INTERVAL)
  if (cleanupTimer.unref) cleanupTimer.unref()
}

export function rateLimit({ windowMs = 60_000, max = 5 } = {}) {
  return function check(key) {
    const now = Date.now()
    let bucket = buckets.get(key)

    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs }
      buckets.set(key, bucket)
      startCleanup()
    }

    bucket.count++

    if (bucket.count > max) {
      const retryAfter = Math.ceil((bucket.resetAt - now) / 1000)
      return { allowed: false, retryAfter }
    }

    return { allowed: true }
  }
}
