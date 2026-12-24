// Redis giả lập dùng chung cho test
export const st = { kv: new Map<string, any>(), hashes: new Map<string, Map<string, any>>(), zsets: new Map<string, Map<string, number>>(), cmds: 0 };
export const resetFake = () => { st.kv.clear(); st.hashes.clear(); st.zsets.clear(); st.cmds = 0; };
const H = (k: string) => (st.hashes.get(k) || st.hashes.set(k, new Map()).get(k)!);
const Z = (k: string) => (st.zsets.get(k) || st.zsets.set(k, new Map()).get(k)!);
export class FakeRedis {
  async get(k: string) { st.cmds++; return st.kv.has(k) ? st.kv.get(k) : null; }
  async set(k: string, v: any, _o?: any) { st.cmds++; st.kv.set(k, v); return 'OK'; }
  async del(...ks: string[]) { st.cmds++; ks.forEach(k => { st.kv.delete(k); st.hashes.delete(k); }); return ks.length; }
  async incr(k: string) { return this.incrby(k, 1); }
  async incrby(k: string, n: number) { st.cmds++; const v = (Number(st.kv.get(k)) || 0) + n; st.kv.set(k, v); return v; }
  async expire() { st.cmds++; return 1; }
  async dbsize() { st.cmds++; return st.kv.size + st.hashes.size + st.zsets.size; }
  async keys(p: string) { st.cmds++; const re = new RegExp('^' + p.replace(/\*/g, '.*') + '$'); return [...st.kv.keys(), ...st.hashes.keys()].filter(k => re.test(k)); }
  async hget(k: string, f: string) { st.cmds++; return H(k).get(f) ?? null; }
  async hset(k: string, o: any) { st.cmds++; for (const [f, v] of Object.entries(o)) H(k).set(f, JSON.parse(JSON.stringify(v))); return 1; }
  async hgetall(k: string) { st.cmds++; return st.hashes.has(k) ? Object.fromEntries(H(k)) : null; }
  async hdel(k: string, f: string) { st.cmds++; H(k).delete(f); return 1; }
  async hmget(k: string, ...fs: string[]) { st.cmds++; return Object.fromEntries(fs.map(f => [f, H(k).get(f) ?? null])); }
  async zadd(k: string, ...items: { score: number; member: string }[]) { st.cmds++; items.forEach(i => Z(k).set(i.member, i.score)); return items.length; }
  async zrem(k: string, ...ms: string[]) { st.cmds++; ms.forEach(m => Z(k).delete(m)); return ms.length; }
  async zrange(k: string, a: number, b: number, o: any = {}) {
    st.cmds++; let z = [...Z(k).entries()].sort((x, y) => x[1] - y[1]);
    if (o.byScore) z = z.filter(([, s]) => s >= a && s <= b).slice(o.offset ?? 0, (o.offset ?? 0) + (o.count ?? 1e9));
    else z = z.slice(a, b === -1 ? undefined : b + 1);
    return o.withScores ? z.flatMap(([m, s]) => [m, s]) : z.map(([m]) => m);
  }
}
