import { useI18n } from './i18n';

const CIRCUIT_URL = 'https://github.com/Jc-asastu/asfalia/blob/main/contracts/asfalia.compact';

/** Como se verifica, en cuatro pasos, y los tres conceptos que lo sostienen. */
export function HowToVerify() {
  const { t } = useI18n();
  return (
    <section className="how">
      <h3 className="how-title">{t.how_title}</h3>
      <ol className="how-steps">
        {t.how_steps.map(([title, body], i) => (
          <li key={title}>
            <span className="how-n">{i + 1}</span>
            <strong>{title}</strong>
            <p>{body}</p>
          </li>
        ))}
      </ol>
      <div className="how-explain">
        <article>
          <h4>{t.how_merkle_title}</h4>
          <p>{t.how_merkle_body}</p>
        </article>
        <article>
          <h4>{t.how_zk_title}</h4>
          <p>{t.how_zk_body}</p>
          <a href={CIRCUIT_URL} target="_blank" rel="noreferrer">
            {t.how_zk_link} →
          </a>
        </article>
        <article>
          <h4>{t.how_expiry_title}</h4>
          <p>{t.how_expiry_body}</p>
        </article>
      </div>
    </section>
  );
}
