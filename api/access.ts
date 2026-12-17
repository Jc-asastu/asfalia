import { createHash } from 'node:crypto';
import type * as http from 'node:http';

export type ServerScope = 'admin' | 'public';

export type ClientTokenRegistry = ReadonlyMap<string, string>;

const tokenDigest = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');

/**
 * ASFALIA_CLIENT_TOKENS is a JSON object whose keys are opaque access tokens
 * and whose values are the only account each token may read.
 */
export function loadClientTokenRegistry(
  raw: string | undefined = process.env.ASFALIA_CLIENT_TOKENS,
): ClientTokenRegistry {
  if (!raw?.trim()) return new Map();

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('ASFALIA_CLIENT_TOKENS must be a JSON object mapping tokens to accounts');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('ASFALIA_CLIENT_TOKENS must be a JSON object mapping tokens to accounts');
  }

  const registry = new Map<string, string>();
  for (const [token, account] of Object.entries(parsed as Record<string, unknown>)) {
    if (token.length < 16 || token.length > 256) {
      throw new Error('every client access token must contain between 16 and 256 characters');
    }
    if (typeof account !== 'string' || !account.trim()) {
      throw new Error('every client access token must map to a non-empty account');
    }
    registry.set(tokenDigest(token), account.trim());
  }
  return registry;
}

export function clientAccountFromRequest(
  req: http.IncomingMessage,
  registry: ClientTokenRegistry,
): string | null {
  const match = /^Bearer ([^\s]+)$/.exec(req.headers.authorization ?? '');
  if (!match) return null;
  return registry.get(tokenDigest(match[1])) ?? null;
}

export type InclusionAuth =
  | { ok: true; account: string }
  | { ok: false; status: 401 | 403; error: string };

/**
 * Decide, en el portal del cliente, para que cuenta se responde. La unica
 * cuenta posible es la del token: `?account=` solo puede coincidir con ella, y
 * ningun otro parametro (`tx`, el que venga) cambia esa decision.
 */
export function authorizeClientInclusion(
  params: URLSearchParams,
  authorized: string | null,
): InclusionAuth {
  if (!authorized) return { ok: false, status: 401, error: 'token de acceso invalido' };
  const requested = params.get('account');
  if (requested && requested !== authorized) {
    return { ok: false, status: 403, error: 'el token no autoriza esa cuenta' };
  }
  return { ok: true, account: authorized };
}
