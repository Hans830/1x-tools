import { cacheDelete, cacheGet, cacheSet, sha256Hex } from './cache';

const BASE = '/api';

export type Method = 'Bonus' | 'Total' | 'payout';

export interface SlipRequest {
  readonly summarize: boolean;
  readonly method: Method;
  readonly amount: number;
  readonly minimumMultiplier: number;
  readonly numberOfEventPerSlip: number;
}

export interface SlipResult {
  readonly text: string;
  readonly fromCache: boolean;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function request(method: string, path: string, body?: string, contentType?: string): Promise<string> {
  const headers: Record<string, string> = contentType ? { 'Content-Type': contentType } : {};
  const init: RequestInit = body === undefined ? { method, headers } : { method, headers, body };
  let response: Response;
  try {
    response = await fetch(BASE + path, init);
  } catch {
    throw new ApiError(0, 'Could not reach the server. Is SlipCreateServer running?');
  }
  const text = await response.text();
  if (!response.ok) throw new ApiError(response.status, text || `HTTP ${response.status}`);
  return text;
}

const lines = (text: string): string[] => text.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
const setPath = (date: string, n: number): string => `/days/${date}/sets/${n}`;

/** Set numbers that exist for the day, ascending. Never cached (cheap and changes often). */
export async function listSets(date: string): Promise<number[]> {
  const text = await request('GET', `/days/${date}/sets`);
  return lines(text).map((l) => Number(l.replace(/^set/i, ''))).filter(Number.isInteger);
}

export async function getMatches(date: string, n: number, force: boolean): Promise<string> {
  const key = `matches:${date}:${n}`;
  if (!force) {
    const hit = cacheGet(key);
    if (hit !== null) return hit;
  }
  const text = await request('GET', `${setPath(date, n)}/matches`);
  cacheSet(key, text);
  return text;
}

export async function putMatches(date: string, n: number, text: string): Promise<string> {
  const reply = await request('PUT', `${setPath(date, n)}/matches`, text, 'text/plain; charset=UTF-8');
  cacheDelete(`matches:${date}:${n}`);
  return reply;
}

export async function createSet(date: string, text: string): Promise<string> {
  return request('POST', `/days/${date}/sets`, text, 'text/plain; charset=UTF-8');
}

export async function listSlips(date: string, n: number): Promise<string[]> {
  return lines(await request('GET', `${setPath(date, n)}/slips`));
}

/** Slip file names contain a hash of their inputs, so their content never changes: cached for good. */
export async function getSlip(date: string, n: number, name: string): Promise<string> {
  const key = `slipfile:${date}:${n}:${name}`;
  const hit = cacheGet(key);
  if (hit !== null) return hit;
  const text = await request('GET', `${setPath(date, n)}/slips/${encodeURIComponent(name)}`);
  cacheSet(key, text);
  return text;
}

/** Identical request on identical matches content is answered from the cache without calling the server. */
export async function createSlips(date: string, n: number, req: SlipRequest): Promise<SlipResult> {
  const matches = await getMatches(date, n, false);
  const params = [req.method, req.amount, req.numberOfEventPerSlip, req.minimumMultiplier, req.summarize].join('|');
  const key = `create:${date}:${n}:${await sha256Hex(matches)}:${params}`;
  const hit = cacheGet(key);
  if (hit !== null) return { text: hit, fromCache: true };

  const form = new URLSearchParams({
    summarize: String(req.summarize),
    method: req.method,
    amount: String(req.amount),
    minimumMultiplier: String(req.minimumMultiplier),
    numberOfEventPerSlip: String(req.numberOfEventPerSlip),
  });
  const text = await request('POST', `${setPath(date, n)}/slips`, form.toString(),
    'application/x-www-form-urlencoded; charset=UTF-8');
  cacheSet(key, text);
  return { text, fromCache: false };
}
