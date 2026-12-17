import { useState } from 'react';
import { getInclusion, getRootAt, type InclusionResponse, type RootAt } from './api';
import { verifyInclusionLocally, type LocalInclusionVerdict } from './verify-inclusion';
import { useI18n, dateLocale } from './i18n';

/** Portal del cliente: la tercera pata del sistema.
 *
 *  Lo que cambia respecto de la version anterior no es cosmetico. Antes el
 *  cliente le mandaba la hoja al servidor de la ENTIDAD y el servidor
 *  contestaba "verificado": el cliente le preguntaba al auditado si el
 *  auditado decia la verdad.
 *
 *  Ahora la entidad entrega el salt y los hermanos, el cliente escribe el
 *  saldo que cree tener, y ESTE navegador reconstruye la hoja con los mismos
 *  circuitos puros del contrato y la compara contra la raiz on-chain. La
 *  entidad no participa del calculo, asi que no puede mentir en el.
 */
export function Portal({
  accounts,
  onChainRoot,
  tokenRequired,
  emissions,
}: {
  accounts: { account: string; name: string }[];
  onChainRoot: string | null;
  tokenRequired: boolean;
  /** Emisiones exitosas del historial, la mas nueva primero. */
  emissions: { txId: string; attestedAt: string }[];
}) {
  const { t, lang } = useI18n();
  // Fecha de verificacion: por defecto la ultima emision.
  const [picked, setPicked] = useState('');
  const tx = picked || emissions[0]?.txId || '';
  const [rootAt, setRootAt] = useState<RootAt | null>(null);
  const [recordId, setRecordId] = useState<{ short: string; full: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const fmtDate = (epochSec: number) =>
    new Date(epochSec * 1000).toLocaleString(dateLocale(lang), { hour12: false });
  const [account, setAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [token, setToken] = useState('');
  const [proof, setProof] = useState<InclusionResponse | null>(null);
  const [verdict, setVerdict] = useState<LocalInclusionVerdict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** "1.234,50" / "1234.5" -> centavos. El cliente escribe como quiere. */
  const toCents = (raw: string): string | null => {
    const normalized = raw.trim().replace(/\s/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
    const [whole, frac = ''] = normalized.split('.');
    return `${whole}${frac.padEnd(2, '0')}`;
  };

  const run = async () => {
    setProof(null);
    setVerdict(null);
    setRootAt(null);
    setRecordId(null);
    setError(null);
    const cents = toCents(amount);
    if (!account || cents === null) {
      setError(t.own_balance_hint);
      return;
    }
    setBusy(true);
    try {
      // Con una emision elegida: el camino sale del snapshot de ESA emision y
      // la raiz con la que se compara es la que la cadena guardo en ESA fecha.
      // Sin emisiones (sitio sin historial): el comportamiento de siempre.
      const [p, root] = tx
        ? await Promise.all([getInclusion(account, token.trim() || undefined, tx), getRootAt(tx)])
        : [await getInclusion(account, token.trim() || undefined), null];
      setProof(p);
      setRootAt(root);
      const v = await verifyInclusionLocally(p, cents, root ? root.liabilitiesRoot : onChainRoot);
      setVerdict(v);
      if (root && v.leafHex) {
        setRecordId({ short: `${tx.slice(0, 12)}·${v.leafHex.slice(0, 12)}`, full: `${tx}·${v.leafHex}` });
      }
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="portal">
      <div className="private-banner">
        <span aria-hidden="true">◆</span>
        {t.portal_banner}
      </div>

      <section className="portal-card">
        <h3>{t.portal_title}</h3>
        <p className="portal-lead">{t.portal_lead}</p>

        <label className="portal-label" htmlFor="account">{t.account}</label>
        {accounts.length > 0 ? (
          <select id="account" data-tour="account" value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="">{t.choose_account}</option>
            {accounts.map((a) => (
              <option key={a.account} value={a.account}>
                {a.account} — {a.name}
              </option>
            ))}
          </select>
        ) : (
          <input
            id="account"
            data-tour="account"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            placeholder="AX-2026-0001"
          />
        )}

        {emissions.length > 0 && (
          <>
            <label className="portal-label" htmlFor="emission">{t.portal_date}</label>
            <select id="emission" value={tx} onChange={(e) => setPicked(e.target.value)}>
              {emissions.map((e, i) => (
                <option key={e.txId} value={e.txId}>
                  {fmtDate(Number(e.attestedAt))}{i === 0 ? ` (${t.portal_date_latest})` : ''}
                </option>
              ))}
            </select>
            <p className="portal-hint">{t.portal_date_hint}</p>
          </>
        )}

        <label className="portal-label" htmlFor="amount">{t.own_balance_input}</label>
        <input
          id="amount"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="5.935.828,61"
        />
        <p className="portal-hint">{t.own_balance_hint}</p>

        {tokenRequired && (
          <>
            <label className="portal-label" htmlFor="token">{t.access_token}</label>
            <input id="token" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
            <p className="portal-hint">{t.access_token_hint}</p>
          </>
        )}

        <button className="portal-verify" onClick={run} disabled={busy}>
          {busy ? t.portal_busy : t.verify_btn}
        </button>

        {error && <p className="portal-error" aria-live="polite">{error}</p>}

        {proof && verdict && (
          <div className={`portal-result ${verdict.verified ? 'ok' : 'bad'}`} aria-live="polite">
            <div className="portal-verdict">
              {verdict.verified
                ? t.included
                : `${t.not_verified}${
                    verdict.reason === 'no_attest' ? ` — ${t.no_attest_reason}` : t.not_verified_reason_root
                  }`}
            </div>
            <dl className="portal-detail">
              <div><dt>{t.account}</dt><dd>{proof.account}</dd></div>
              {recordId && rootAt && (
                <>
                  <div>
                    <dt>{t.record_id}</dt>
                    <dd>
                      <code title={recordId.full}>{recordId.short}</code>{' '}
                      <button
                        type="button"
                        className="portal-copy"
                        aria-label={t.copy_record}
                        title={t.copy_record}
                        onClick={() =>
                          navigator.clipboard.writeText(recordId.full).then(() => {
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1800);
                          })
                        }
                      >
                        {copied ? t.copied : '⧉'}
                      </button>
                    </dd>
                  </div>
                  <div><dt>{t.emission_date}</dt><dd>{fmtDate(rootAt.block.timestamp / 1000)}</dd></div>
                  <div><dt>{t.block_height}</dt><dd>{rootAt.block.height}</dd></div>
                  <div><dt>{t.tx_hash}</dt><dd className="portal-hash">{rootAt.txHash}</dd></div>
                </>
              )}
              <div><dt>{t.leaf}</dt><dd>{verdict.leafHex.slice(0, 34)}…</dd></div>
              <div><dt>{t.path}</dt><dd>{t.siblings(proof.path.length)}</dd></div>
              <div><dt>{t.reconstructed_root}</dt><dd>{verdict.rootHex.slice(0, 34)}…</dd></div>
            </dl>
            <p className="portal-note">{t.portal_note}</p>
            <p className="portal-note">{t.verify_local_note}</p>
            {rootAt && <p className="portal-note">{t.root_source_note}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
