// src/ledger-at.ts — el estado publico del contrato EN UNA ACCION PASADA.
//
// El ledger on-chain solo guarda la ultima `liabilitiesRoot`; las anteriores
// hay que pedirselas al historial de la cadena, via el indexer. Este modulo es
// el UNICO lugar donde se decodifica ese estado, y lo comparten la conexion de
// la entidad (src/contract.ts) y la vista publica (src/public-view.ts).
//
// Puro: sin disco, sin wallet, sin libros. Por eso el sitio publico puede
// importarlo (scripts/public-surface-check.ts lo sigue verificando).
import { ContractState } from '@midnight-ntwrk/compact-runtime';

/** El estado publico completo. Seis campos: ninguno es un saldo. */
export type PublicLedger = {
  verdict: boolean;
  attestedAt: bigint;
  validUntil: bigint;
  assetsCommitment: string;
  liabilitiesRoot: string;
  coverageTier: number;
};

/** Lo que devuelve `ledger()` del contrato compilado, llevado a tipos de la API. */
export function toPublicLedger(l: any): PublicLedger {
  return {
    verdict: l.verdict as boolean,
    attestedAt: l.attestedAt as bigint,
    validUntil: l.validUntil as bigint,
    assetsCommitment: Buffer.from(l.assetsCommitment).toString('hex'),
    liabilitiesRoot: Buffer.from(l.liabilitiesRoot).toString('hex'),
    coverageTier: Number(l.coverageTier),
  };
}

/**
 * Decodifica el `state` hex que devuelve el indexer: un ContractState
 * serializado ("midnight:contract-state[v8]:..."). `ledgerFn` es el `ledger()`
 * del contrato compilado.
 */
export function decodeLedgerState(
  stateHex: string,
  ledgerFn: (data: ContractState['data']) => unknown,
): PublicLedger {
  const cs = ContractState.deserialize(Uint8Array.from(Buffer.from(stateHex, 'hex')));
  return toPublicLedger(ledgerFn(cs.data));
}

/**
 * El estado del contrato justo despues de la transaccion `txHash`. Se pide por
 * HASH (no por altura de bloque: el indexer devuelve null en alturas donde el
 * contrato no tuvo accion). null si esa tx no toco este contrato.
 */
export async function readLedgerAtTx(
  indexer: string,
  contractAddress: string,
  txHash: string,
  ledgerFn: (data: ContractState['data']) => unknown,
): Promise<PublicLedger | null> {
  const hash = txHash.replace(/[^0-9a-fA-F]/g, ''); // va dentro de la query: solo hex
  const r = await fetch(indexer, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query: `{ contractAction(address: "${contractAddress.replace(/[^0-9a-zA-Z]/g, '')}", offset: { transactionOffset: { hash: "${hash}" } }) { state } }`,
    }),
    signal: AbortSignal.timeout(8000),
  });
  const state: string | undefined = ((await r.json()) as any)?.data?.contractAction?.state;
  return state ? decodeLedgerState(state, ledgerFn) : null;
}
