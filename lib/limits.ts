import { createClient } from "redis";
import { randomUUID } from "node:crypto";

export function quotaConfig() {
  const url = process.env.CHAT_REDIS_URL;
  const limits = [process.env.CHAT_REQUESTS_PER_MINUTE, process.env.CHAT_CONCURRENT, process.env.CHAT_TOKENS_PER_DAY].map(Number);
  if (!url || !limits.every(n => Number.isSafeInteger(n) && n > 0)) throw new Error("Missing quota configuration");
  return {url, limits};
}

let connection: ReturnType<typeof connect> | undefined;
async function connect(url: string) {
  const client = createClient({url, disableOfflineQueue:true, socket:{connectTimeout:3000, reconnectStrategy:false}});
  client.on("error", () => {});
  await client.connect();
  return client;
}

// All instances share one Redis hash slot. Reserve before generation. Failed
// requests retain the spend reservation; a crash cannot undercharge the quota.
const keys = ["{plain-chat}:minute", "{plain-chat}:active", "{plain-chat}:day"];
const reserve = `
local now = tonumber(redis.call('TIME')[1])
local day = math.floor(now / 86400)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - 60)
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then return 'Request rate limit reached.' end
if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[2]) then return 'Another reply is in progress. Try again shortly.' end
local used = tonumber(redis.call('HGET', KEYS[3], tostring(day)) or '0')
if used + tonumber(ARGV[4]) > tonumber(ARGV[3]) then return 'Daily token reservation limit reached.' end
redis.call('HDEL', KEYS[3], tostring(day-1))
redis.call('HINCRBY', KEYS[3], tostring(day), ARGV[4])
redis.call('EXPIRE', KEYS[3], 172800)
redis.call('ZADD', KEYS[1], now, ARGV[5])
redis.call('EXPIRE', KEYS[1], 61)
redis.call('ZADD', KEYS[2], now+150, ARGV[5])
redis.call('EXPIRE', KEYS[2], 151)
return 'ok'`;

export async function acquire(tokens: number) {
  const {url, limits} = quotaConfig();
  connection ??= connect(url);
  const client = await connection.catch(e => { connection = undefined; throw e; });
  if (!client.isReady) { connection = undefined; throw new Error("Quota store offline"); }
  const id = randomUUID();
  const result = await client.eval(reserve, {keys, arguments:[...limits, tokens, id].map(String)});
  if (result !== "ok") return {denied: String(result)};
  return {release: async () => { await client.zRem(keys[1], id).catch(() => {}); }};
}
