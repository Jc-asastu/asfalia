/**
 * Superficie PUBLICA de Asfalia. Todo lo que se sirve aca sale de la cadena
 * (o del log de emisiones, que es un indice de transacciones publicas).
 *
 * Regla de oro: por estas rutas no puede pasar un saldo. Ni un endpoint de
 * libros, ni una prueba de inclusion, ni nada que dispare una emision. Lo que
 * un auditor ve, lo puede re-derivar del ledger por su cuenta.
 *
 * Este modulo lo montan los DOS servidores:
 *   - la consola de la entidad (api/server.ts), que ademas monta lo privado
 *   - el sitio publico (api/public-server.ts), que monta SOLO esto
 */
import * as http from 'node:http';
import { json } from './http-util';
import { computeScore } from '../src/score';

/** Una emision registrada. Cada fila apunta a su tx: todo es dato de cadena. */
export type LogEntry = {
  ts: number;
  trigger: 'heartbeat' | 'manual';
  ok: boolean;
  verdict: boolean | null;
  txId: string | null;
  attestedAt: string | null;
  validUntil: string | null;
  assetsCommitment: string | null;
  liabilitiesRoot: string | null;
  coverageTier: number | null;
  durationSec: number | null;
  error: string | null;
};

export type Job = {
  kind: 'attest' | 'settle' | null;
  running: boolean;
  phase: string;
  startedAt: number | null;
  finishedAt: number | null;
  durationSec: number | null;
  txId: string | null;
  paymentTxId: string | null;
  paymentTnight: number | null;
  error: string | null;
};

export type LedgerView = {
  verdict: boolean;
  attestedAt: bigint;
  validUntil: bigint;
  assetsCommitment: string;
  liabilitiesRoot: string;
  coverageTier: number;
} | null;

/**
 * Lo que la superficie publica necesita para responder. Notar que NO recibe
 * los libros, ni la wallet, ni forma de emitir: no puede filtrar lo que no
 * tiene.
 */
export type PublicDeps = {
  /**
   * Que listener esta respondiendo:
   *   'console' — consola de la entidad, en loopback. Habilita /console en la UI.
   *   'client'  — portal del cliente, expuesto, con token por cuenta.
   *   'public'  — sitio del auditor, sin nada de la entidad.
   */
  mode: 'console' | 'client' | 'public';
  /** Si este listener puede entregar pruebas de inclusion. */
  clientProof: boolean;
  network: string;
  contractAddress: string;
  /** Nombre visible de la entidad. No es un secreto. */
  entityName: string;
  /** URL del indexer, para las consultas GraphQL crudas. */
  indexer: string;
  readLedger: () => Promise<LedgerView>;
  /** El ledger tal como quedo tras la tx con ese HASH (via indexer). */
  readLedgerAt: (txHash: string) => Promise<LedgerView>;
  readHistory: () => LogEntry[];
  heartbeatSec: number | null;
  nextBeatAt: () => number | null;
  /** El job de emision en curso. En el sitio publico siempre es null. */
  job: () => Job | null;
};

const scanCache = new Map<string, unknown>();

async function gql(indexer: string, query: string) {
  const r = await fetch(indexer, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(8000),
  });
  return (await r.json()) as any;
}

type ResolvedTx = { hash: string; block: { height: number; timestamp: number; hash: string } };

/** identifier (lo que guarda el historial) -> hash + bloque reales, via el indexer. Cache en memoria. */
async function resolveTx(indexer: string, identifier: string): Promise<ResolvedTx | null> {
  const id = identifier.replace(/[^0-9a-fA-F]/g, '');
  if (!id) return null;
  if (!scanCache.has(id)) {
    const r = await gql(
      indexer,
      `{ transactions(offset: {identifier: "${id}"}) { hash block { height hash timestamp } } }`,
    );
    const tx = r?.data?.transactions?.[0];
    if (tx) scanCache.set(id, tx);
  }
  return (scanCache.get(id) as ResolvedTx | undefined) ?? null;
}

/**
 * Resuelve una ruta publica. Devuelve `true` si la manejo — el que llama
 * decide que hacer con lo que no cae aca.
 */
export async function handlePublicApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  d: PublicDeps,
): Promise<boolean> {
  if (req.method === 'GET' && url.pathname === '/api/state') {
    const ledger = await d.readLedger();
    json(res, 200, {
      mode: d.mode,
      capabilities: { entityConsole: d.mode === 'console', clientProof: d.clientProof },
      network: d.network,
      contractAddress: d.contractAddress,
      entity: d.entityName,
      ledger, // veredicto, tiempos, commitment y raiz — nada mas existe
      attest: d.job(),
      score: computeScore(d.readHistory(), d.heartbeatSec, Date.now()),
      heartbeat: d.heartbeatSec
        ? { sec: d.heartbeatSec, nextAt: d.nextBeatAt() ? Math.floor(d.nextBeatAt()! / 1000) : null }
        : null,
      now: Math.floor(Date.now() / 1000),
    });
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/history') {
    const history = d.readHistory();
    json(res, 200, {
      heartbeatSec: d.heartbeatSec,
      entries: history,
      score: computeScore(history, d.heartbeatSec, Date.now()),
    });
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/scan') {
    // Cabeza de la cadena + cada emision resuelta contra el indexer
    // (identifier -> hash real + bloque). Cache en memoria.
    const head = (await gql(d.indexer, '{ block { height hash timestamp } }'))?.data?.block ?? null;
    const rows: any[] = [];
    for (const e of d.readHistory().filter((x) => x.ok && x.txId).slice(-40)) {
      const id = e.txId!;
      const tx = await resolveTx(d.indexer, id);
      if (tx) rows.push({ identifier: id, verdict: e.verdict, trigger: e.trigger, ...tx });
    }
    rows.reverse(); // mas nuevas primero
    json(res, 200, { head, contractAddress: d.contractAddress, rows });
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/chain') {
    // La cadena de primera mano, segun el indexer. Sin parametros: la ultima
    // accion del contrato. Con ?tx=<id>: esa transaccion por su identifier.
    const txId = url.searchParams.get('tx');
    const query = txId
      ? `{ transactions(offset: {identifier: "${txId.replace(/[^0-9a-fA-F]/g, '')}"}) {
          hash block { height timestamp hash }
          contractActions { __typename address }
        } }`
      : `{ contractAction(address: "${d.contractAddress}") {
          __typename address
          transaction { hash block { height timestamp hash } }
        } }`;
    json(res, 200, await gql(d.indexer, query));
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/root') {
    // La raiz de pasivos que quedo en cadena en UNA emision: `?tx=<identifier>`.
    // Sale del historial de la cadena (indexer): identifier -> hash -> estado
    // del contrato tras esa tx. NUNCA del attest-log.json: ese lo escribe la
    // entidad auditada, y el cliente no le pregunta a la auditada cual fue su raiz.
    const tx = (url.searchParams.get('tx') ?? '').replace(/[^0-9a-fA-F]/g, '');
    if (!tx) { json(res, 400, { error: 'falta tx' }); return true; }
    const resolved = await resolveTx(d.indexer, tx);
    if (!resolved) { json(res, 404, { error: 'tx desconocida para el indexer' }); return true; }
    const l = await d.readLedgerAt(resolved.hash);
    if (!l) { json(res, 404, { error: 'esa tx no es una accion de este contrato' }); return true; }
    json(res, 200, {
      tx,
      txHash: resolved.hash,
      block: { height: resolved.block.height, timestamp: resolved.block.timestamp },
      liabilitiesRoot: l.liabilitiesRoot,
      coverageTier: l.coverageTier,
    });
    return true;
  }

  return false;
}
