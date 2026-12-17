import { lazy, Suspense, useEffect, useState } from 'react';
import { getHistory, type ServerState } from './api';
import { useI18n } from './i18n';
import { HowToVerify } from './HowToVerify';

const GoldField = lazy(() => import('./GoldField'));

/** El escalon que fijo el circuito, como cota: ">=110%". 0 = no solvente -> null.
 *  Nunca un ratio: el cliente no tiene montos, y el contrato tampoco los publica. */
function tierText(tier: number): string | null {
  return tier > 0 ? `≥${tier}%` : null;
}

/** Cuenta regresiva legible: dias/horas para la ventana de 24 h, mm:ss al final. */
function countdown(s: number): string {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** La puerta: hero con el campo de oro y UNA entrada — el portal público.
 *  La entidad no entra por acá: su consola es un programa local 24/7
 *  (link a la guía, nada más). Los balances no tienen puerta web. */
export function Landing({
  state,
  now,
  theme,
  onEnter,
}: {
  state: ServerState | null;
  now: number;
  theme: 'dark' | 'light';
  onEnter: () => void;
}) {
  const { t } = useI18n();
  const [emissions, setEmissions] = useState<number | null>(null);

  useEffect(() => {
    getHistory()
      .then((h) => setEmissions(h.entries.filter((e) => e.ok).length))
      .catch(() => {});
  }, []);

  const ledger = state?.ledger ?? null;
  const hasAttest = ledger && Number(ledger.attestedAt) > 0;
  const remaining = hasAttest ? Math.max(0, Number(ledger!.validUntil) - now) : 0;
  const fresh = hasAttest && remaining > 0;

  return (
    <main className="landing">
      <Suspense fallback={null}>
        <GoldField light={theme === 'light'} />
      </Suspense>

      <section className="hero">
        <div className="hero-kicker">{t.landing_kicker}</div>
        <h2 className="hero-title">ASFALIA</h2>
        <p className="hero-tagline">{t.landing_tagline}</p>
        <p className="hero-promise">{t.hero_promise}</p>

        {/* La promesa, verificable de un vistazo: escalon + vencimiento. */}
        <div className="hero-verdict" aria-live="polite">
          <div className={`tier-badge ${!hasAttest ? 'none' : ledger!.verdict ? 'ok' : 'bad'}`}>
            {!state
              ? '…'
              : !hasAttest
                ? t.tier_none
                : (tierText(ledger!.coverageTier) ?? t.not_solvent)}
          </div>
          <div className="tier-label">{t.tier_label}</div>
          {hasAttest && (
            <div className={`hero-expiry ${fresh ? 'valid' : 'expired'}`}>
              {fresh ? t.hero_expires_in(countdown(remaining)) : t.hero_expired}
            </div>
          )}
        </div>

        <button className="attest-btn hero-cta" onClick={onEnter}>
          {t.view_report} →
        </button>

        <p className="hero-sub">{t.landing_sub}</p>

        <div className="live-strip" aria-live="polite">
          <span className="live-item">
            <i className={`live-dot ${fresh ? 'ok' : 'off'}`} />
            {state ? `${t.network}: ${state.network}` : t.connecting}
          </span>
          {hasAttest && (
            <span className="live-item">
              {ledger!.verdict ? t.solvent : t.not_solvent} ·{' '}
              {fresh ? t.landing_live_fresh : t.landing_live_expired}
            </span>
          )}
          {emissions !== null && (
            <span className="live-item">{t.landing_emissions(emissions)}</span>
          )}
        </div>

      </section>

      <HowToVerify />

      <section className="entity-note">
        <p>
          {t.landing_entity_note}{' '}
          <a
            href="https://github.com/Jc-asastu/asfalia/blob/main/docs/deployment.md"
            target="_blank"
            rel="noreferrer"
          >
            {t.landing_link_guide}
          </a>
          {' · '}
          <a href="https://github.com/Jc-asastu/asfalia" target="_blank" rel="noreferrer">
            {t.landing_link_repo}
          </a>
        </p>
      </section>

      <footer className="landing-foot">
        <span>
          {t.contract}{' '}
          <a href="https://explorer.preview.midnight.network/" target="_blank" rel="noreferrer">
            {state ? `${state.contractAddress.slice(0, 20)}…` : '…'}
          </a>{' '}
          · Midnight Preview · Apache 2.0
        </span>
      </footer>
    </main>
  );
}
