import { env } from '../env'

/** Ephemeral state only: rate limits, permission cache, soft counters. Nothing authoritative lives here. */
export interface KeyValue {
  get(key: string): Promise<string | null>
  set(key: string, value: string, ttlSeconds?: number): Promise<void>
  del(...keys: string[]): Promise<void>
  /** Atomic increment; sets the TTL when the key is created. Returns the new value. */
  incr(key: string, ttlSeconds?: number): Promise<number>
  /** Atomic increment by `by`; sets the TTL when the key is created. Returns the new value. */
  incrBy(key: string, by: number, ttlSeconds?: number): Promise<number>
  /** Read-and-reset, used to flush soft counters. */
  getdel(key: string): Promise<string | null>
  scan(prefix: string): Promise<string[]>
}

class MemoryKV implements KeyValue {
  private m = new Map<string, { v: string; exp: number | null }>()
  private live(key: string) {
    const e = this.m.get(key)
    if (!e) return undefined
    if (e.exp !== null && e.exp <= Date.now()) { this.m.delete(key); return undefined }
    return e
  }
  async get(key: string) { return this.live(key)?.v ?? null }
  async set(key: string, value: string, ttl?: number) { this.m.set(key, { v: value, exp: ttl ? Date.now() + ttl * 1000 : null }) }
  async del(...keys: string[]) { keys.forEach((k) => this.m.delete(k)) }
  async incr(key: string, ttl?: number) {
    const e = this.live(key)
    const n = (e ? Number(e.v) : 0) + 1
    this.m.set(key, { v: String(n), exp: e ? e.exp : ttl ? Date.now() + ttl * 1000 : null })
    return n
  }
  async incrBy(key: string, by: number, ttl?: number) {
    const e = this.live(key)
    const n = (e ? Number(e.v) : 0) + by
    this.m.set(key, { v: String(n), exp: e ? e.exp : ttl ? Date.now() + ttl * 1000 : null })
    return n
  }
  async getdel(key: string) { const v = (this.live(key)?.v) ?? null; this.m.delete(key); return v }
  async scan(prefix: string) { return [...this.m.keys()].filter((k) => k.startsWith(prefix) && this.live(k)) }
}

class UpstashKV implements KeyValue {
  constructor(private url: string, private token: string) {}
  private async cmd<T>(...args: (string | number)[]): Promise<T> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) throw new Error(`kv ${res.status}`)
    return ((await res.json()) as { result: T }).result
  }
  get(key: string) { return this.cmd<string | null>('GET', key) }
  async set(key: string, value: string, ttl?: number) { await (ttl ? this.cmd('SET', key, value, 'EX', ttl) : this.cmd('SET', key, value)) }
  async del(...keys: string[]) { if (keys.length) await this.cmd('DEL', ...keys) }
  async incr(key: string, ttl?: number) {
    const n = await this.cmd<number>('INCR', key)
    if (n === 1 && ttl) await this.cmd('EXPIRE', key, ttl)
    return n
  }
  async incrBy(key: string, by: number, ttl?: number) {
    const n = await this.cmd<number>('INCRBY', key, by)
    if (n === by && ttl) await this.cmd('EXPIRE', key, ttl)
    return n
  }
  getdel(key: string) { return this.cmd<string | null>('GETDEL', key) }
  async scan(prefix: string) {
    const out: string[] = []
    let cursor = '0'
    do {
      const [next, keys] = await this.cmd<[string, string[]]>('SCAN', cursor, 'MATCH', `${prefix}*`, 'COUNT', 200)
      out.push(...keys)
      cursor = next
    } while (cursor !== '0')
    return out
  }
}

const g = globalThis as typeof globalThis & { __enclaveKV?: KeyValue }

export function kv(): KeyValue {
  if (g.__enclaveKV) return g.__enclaveKV
  const e = env()
  g.__enclaveKV = e.UPSTASH_REDIS_REST_URL && e.UPSTASH_REDIS_REST_TOKEN
    ? new UpstashKV(e.UPSTASH_REDIS_REST_URL, e.UPSTASH_REDIS_REST_TOKEN)
    : new MemoryKV()
  return g.__enclaveKV
}

/** KV is best-effort: callers choose fail-open or fail-closed explicitly. */
export async function safely<T>(op: () => Promise<T>, fallback: T): Promise<T> {
  try { return await op() } catch { return fallback }
}
