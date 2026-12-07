// Live MCP server status, as reported by each chat's Claude process at startup.
export interface McpLive { name: string; status: string }

const latest = new Map<string, McpLive[]>();
const subs = new Set<() => void>();
const key = (cwd: string) => cwd.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();

export function publishMcp(cwd: string, servers: McpLive[]) {
  latest.set(key(cwd), servers);
  subs.forEach((f) => f());
}
export const getMcp = (cwd: string) => latest.get(key(cwd)) ?? null;
export function onMcp(fn: () => void) {
  subs.add(fn);
  return () => void subs.delete(fn);
}
