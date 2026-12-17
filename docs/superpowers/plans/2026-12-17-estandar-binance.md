# Estándar Binance — plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan checkboxes (`- [ ]`).

**Objetivo:** llevar Asfalia al estándar de experiencia y de ejecución de
[binance.com/en/proof-of-reserves](https://www.binance.com/en/proof-of-reserves) sin
romper la tesis de privacidad, y conservando lo que Binance no tiene: el certificado
**vence**.

**Decisiones tomadas (Juan, 2026-12-17):**
1. **Ratio por rango, probado en el circuito.** Binance publica "1:1". Asfalia publica
   el escalón más alto que cumple (≥100 / ≥105 / ≥110 / ≥120 / ≥150 %), nunca el
   número exacto.
2. **Verificación del cliente por fecha.** Como Wallet > Audit de Binance: el cliente
   elige una emisión del historial y ve su leaf y su Record ID. La verificación corre en
   su navegador contra el root on-chain **de esa emisión**.

**Arquitectura:** tres fases, un PR cada una y el CI como juez.
- Fase 1 toca el contrato. Implica redeploy porque cambia la dirección del contrato.
- Fase 2 agrega snapshots privados por emisión del lado de la entidad y la lectura del
  root histórico desde el indexer.
- Fase 3 rehace las vistas públicas siguiendo la estructura de la página de Binance.

**Stack:** Compact 0.31.1 (con `compact update` en el CI), `@midnight-ntwrk/compact-runtime`
(simulador), Node 22, tsx, React 19 + Vite, `node:test`.

**Toolchain:** la notebook de Juan (Windows) no tiene `compact`. El loop TDD del
contrato corre en el job `Contract (compile + circuit suite)` del CI: se pushea el branch
y se mira el job. Hay una alternativa local en WSL Ubuntu (instalar compact 0.31.1 ahí).
Para la UI, `gh run download <run> -n contract-module -D contracts/managed/asfalia/contract`
trae el contrato compilado del CI.

---

## Mapa de archivos

| Archivo | Fase | Responsabilidad |
|---|---|---|
| `contracts/asfalia.compact` | 1 | nuevo `ledger coverageTier` + `circuit coverageTierOf` |
| `scripts/circuit-check.ts` | 1 | casos de borde del escalón |
| `src/public-view.ts`, `src/contract.ts` | 1 | exponer `coverageTier` en `readLedger()` |
| `api/routes-public.ts` (`LogEntry`) | 1 | registrar el escalón en el historial |
| `ui/src/api.ts` | 1, 2 | tipos `coverageTier`, `getInclusion(account, token, tx)`, `getRootAt(tx)` |
| `src/snapshots.ts` (nuevo) | 2 | archivar y leer las cuentas congeladas de cada emisión |
| `scripts/snapshots-check.ts` (nuevo) | 2 | chequeo del archivo de snapshots |
| `api/server.ts` | 2 | escribir el snapshot al emitir; `/api/inclusion?tx=` |
| `src/public-view.ts` + `api/routes-public.ts` | 2 | `/api/root?tx=`: el root de una emisión pasada, leído del indexer |
| `ui/src/Portal.tsx` | 2 | selector de emisión, Record ID |
| `ui/src/Landing.tsx`, `ui/src/Certificate.tsx`, `ui/src/HowToVerify.tsx` (nuevo), `ui/src/i18n.tsx`, `ui/src/styles.css` | 3 | estructura visual Binance |

---

## FASE 1 — Ratio por rango en el circuito (PR `contract/coverage-tier`)

### Task 1.1: Spike de compilación de la multiplicación

En Compact, `*` sobre `Uint` ensancha el tipo. Antes de escribir los tests, hay que
confirmar que la comparación `a * 100 >= l * k` compila con `a, l : Uint<68>`.

**Archivos:** modificar `contracts/asfalia.compact`

- [ ] **Paso 1:** `git checkout -b contract/coverage-tier`
- [ ] **Paso 2:** agregar después de `ownerKeyFor` (≈ línea 99):

```compact
// Escalon de cobertura: el porcentaje mas alto de la tabla que los activos
// cubren. Publica una COTA del ratio, nunca el ratio. 0 = no solvente.
// a*100 >= l*k  <=>  a/l >= k%   (sin division: el circuito no la tiene barata)
export circuit coverageTierOf(a: Uint<68>, l: Uint<68>): Uint<8> {
  const a100 = a * 100;
  return a100 >= l * 150 ? 150 as Uint<8>
    : a100 >= l * 120 ? 120 as Uint<8>
    : a100 >= l * 110 ? 110 as Uint<8>
    : a100 >= l * 105 ? 105 as Uint<8>
    : a100 >= l * 100 ? 100 as Uint<8>
    : 0 as Uint<8>;
}
```

- [ ] **Paso 3:** pushear y mirar el job `Contract`:
  `git push -u origin contract/coverage-tier && gh run watch`.
  Esperado: compila. Si el compilador rechaza el tipo de `a * 100` (o la comparación
  entre anchos distintos), castear explícitamente:
  `const a100 = (a * 100) as Uint<76>;` y `(l * 150) as Uint<76>`, que caben porque
  2^68·150 < 2^76. Anotar en el commit cuál forma compiló.
- [ ] **Paso 4:** commit con el mensaje `Contrato: coverageTierOf (spike de compilacion)`.

### Task 1.2: Tests del escalón (TDD)

**Archivos:** modificar `scripts/circuit-check.ts`. Agregar el bloque antes de
`console.log("\n  Circuito attest — privacidad\n")`.

- [ ] **Paso 1:** escribir los tests.

```ts
console.log("\n  Circuito attest — escalon de cobertura\n");

// Activos limpios: 1000,00 en un solo item, para que los bordes sean aritmetica exacta.
const ASSETS_1000 = [1000_00n, 0n, 0n, 0n, 0n, 0n, 0n, 0n];
const owing = (total: bigint) => makeClients([total, ...Array(15).fill(0n)]);
const tier = (liab: bigint) => attest(ASSETS_1000, owing(liab)).ledger.coverageTier;

expect("sin pasivos: escalon maximo (150)", tier(0n), 150n);
expect("150% exacto: 666,66 de pasivo da 150", tier(666_66n), 150n);
expect("un centavo arriba del borde de 150 baja a 120", tier(666_67n), 120n);
expect("110% exacto: 909,09 da 110", tier(909_09n), 110n);
expect("909,10 ya no cubre 110: cae a 105", tier(909_10n), 105n);
expect("pasivos = activos: escalon 100", tier(1000_00n), 100n);
expect("un centavo de mas: escalon 0", tier(1000_01n), 0n);
{
  const r = attest(ASSETS_1000, owing(909_09n));
  expect("verdict y escalon nunca se contradicen (solvente)", r.ledger.verdict, r.ledger.coverageTier >= 100n);
  const s = attest(ASSETS_1000, owing(1000_01n));
  expect("verdict y escalon nunca se contradicen (insolvente)", s.ledger.verdict, s.ledger.coverageTier >= 100n);
}
```

Cuentas de los bordes, con A = 100000 centavos y 100·A = 10.000.000:
150·66666 = 9.999.900 ≤ ✓, 150·66667 = 10.000.050 > ✗;
110·90909 = 9.999.990 ≤ ✓, 110·90910 = 10.000.100 > ✗ y 105·90910 = 9.545.550 ≤ ✓.

- [ ] **Paso 2:** push. Esperado: el job `Contract` falla con
  `dio undefined, esperaba 150` (el ledger todavía no tiene `coverageTier`).

### Task 1.3: Publicar el escalón en `attest`

**Archivos:** modificar `contracts/asfalia.compact`.

- [ ] **Paso 1:** debajo de `export ledger liabilitiesRoot: Bytes<32>;` agregar:

```compact
// Escalon de cobertura (100/105/110/120/150, 0 si no solvente). Una cota
// publica del ratio activos/pasivos — el ratio exacto nunca sale.
export ledger coverageTier: Uint<8>;
```

- [ ] **Paso 2:** en `attest`, reemplazar
  `verdict = disclose(totalAssets >= totalLiabilities);` por:

```compact
  const tierNow = coverageTierOf(totalAssets, totalLiabilities);
  coverageTier = disclose(tierNow);
  verdict = disclose(tierNow >= 100);
```

`settle` no cambia: sigue exigiendo `verdict`.

- [ ] **Paso 3:** push. Esperado: suite verde con 25 + 9 = **34 casos**. Ninguna de las
  pruebas de privacidad existentes ("ningun saldo aparece en el estado publico") debería
  romperse.
- [ ] **Paso 4:** commit con el mensaje `Contrato: el escalon de cobertura se publica y el veredicto sale de el`.

### Task 1.4: Leer el escalón desde TS

**Archivos:** `src/public-view.ts:36-85`, `src/contract.ts` (su `readLedger`),
`api/routes-public.ts:18-30` (`LogEntry`), `api/server.ts:135-148` (`appendHistory`),
`ui/src/api.ts` (tipos `ChainState` y `LogEntry`).

- [ ] **Paso 1:** en ambos `readLedger()`, agregar `coverageTier: Number(l.coverageTier)` y
  en el tipo `PublicLedger` agregar `coverageTier: number`.
- [ ] **Paso 2:** en `LogEntry` agregar `coverageTier: number | null;` y en `appendHistory`
  agregar `coverageTier: job.error ? null : (ledger?.coverageTier ?? null),`.
- [ ] **Paso 3:** en `ui/src/api.ts` agregar `coverageTier: number` al estado on-chain y
  `coverageTier: number | null` a la entrada del historial.
- [ ] **Paso 4:** `npm run typecheck && cd ui && npm run typecheck && npm test`. Esperado: verde.
- [ ] **Paso 5:** actualizar el README: en la tabla "What is public" agregar
  `coverage tier (≥100/105/110/120/150 %)`; en "What the circuit guarantees" agregar un
  bullet **Coverage tier, not ratio**; y cambiar el conteo a 34 casos en las líneas 116 y 144.
- [ ] **Paso 6:** commit, PR y CI verde. El PR tiene que avisar que **es un contrato nuevo:
  requiere `npm run setup` (redeploy)** y que el historial viejo queda con
  `coverageTier: null`.

---

## FASE 2 — Verificación por fecha (PR `client/verificacion-por-fecha`)

### Task 2.1: Spike — ¿el indexer devuelve el estado del contrato en una tx pasada?

El ledger solo guarda el **último** `liabilitiesRoot`. El root de una emisión vieja
tiene que salir de la cadena, no del `attest-log.json` de la entidad, porque si no el
cliente vuelve a preguntarle al auditado.

- [ ] **Paso 1:** con el root instalado (`npm ci`), revisar la firma:
  `grep -n "queryContractState" node_modules/@midnight-ntwrk/midnight-js-types/dist/*.d.ts`.
  Buscar un segundo parámetro de config (`{ type: 'blockHeight', blockHeight }` o
  `{ type: 'blockHash', blockHash }`).
- [ ] **Paso 2:** contra la red de preview, con una emisión real del historial:

```ts
// scratch: tsx spike-root-at.ts <contract> <blockHeight>
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { networkConfig } from './src/network-config';
const cfg = networkConfig('preview');
const p = indexerPublicDataProvider(cfg.indexer, cfg.indexerWS);
const st = await p.queryContractState(process.argv[2], { type: 'blockHeight', blockHeight: Number(process.argv[3]) });
const { ledger } = await import('./contracts/managed/asfalia/contract/index.js');
console.log(Buffer.from(ledger(st!.data).liabilitiesRoot).toString('hex'));
```

  Esperado: el root que coincide con `liabilitiesRoot` de esa entrada en `attest-log.json`.
- [ ] **Paso 3:** si `queryContractState` no acepta altura, usar la GraphQL directa
  (el mismo `gql()` de `routes-public.ts`):
  `{ contractAction(address: "...", offset: { blockOffset: { height: N } }) { state } }`
  y deserializar con `ContractState.deserialize(Buffer.from(state, 'hex'))` de
  `@midnight-ntwrk/compact-runtime`.
- [ ] **Paso 4:** anotar en el PR cuál camino funcionó. **Si ninguno funciona, parar y
  avisar a Juan**: el plan B es guardar el root en un ledger `Map<Uint<64>, Bytes<32>>`
  por `attestedAt`, y eso es otro cambio de contrato.

### Task 2.2: Snapshots privados por emisión

Hoy `/api/inclusion` usa `users` (los libros **actuales**). Para responder por una fecha
pasada, la entidad necesita las cuentas tal como estaban al emitir. El snapshot es
privado y se guarda en la máquina de la entidad, junto a `attest-log.json`.

**Archivos:** crear `src/snapshots.ts` y `scripts/snapshots-check.ts`; modificar
`package.json` (script `check:snapshots`), `.gitignore` y `.github/workflows/ci.yml`
(job rápido, junto a `check:access`).

- [ ] **Paso 1:** escribir el chequeo.

```ts
// scripts/snapshots-check.ts — el archivo de snapshots: escribe, lee, y no
// acepta un txId que se escape del directorio.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import assert from 'node:assert/strict';
import { saveSnapshot, loadSnapshot } from '../src/snapshots';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asfalia-snap-'));
const users = [{ account: 'A-1', name: 'x', cents: '100', idHex: 'aa', saltHex: 'bb' }];

saveSnapshot(dir, 'ab12', users);
assert.deepEqual(loadSnapshot(dir, 'ab12'), users);
assert.equal(loadSnapshot(dir, 'ffff'), null);
assert.throws(() => saveSnapshot(dir, '../evil', users), /txId/);
assert.throws(() => loadSnapshot(dir, '../evil'), /txId/);
console.log('  snapshots: OK');
```

- [ ] **Paso 2:** `npx tsx scripts/snapshots-check.ts`. Esperado: FAIL, `Cannot find module '../src/snapshots'`.
- [ ] **Paso 3:** implementar.

```ts
// src/snapshots.ts — las cuentas congeladas de cada emision, por txId.
// PRIVADO: vive al lado de los libros, nunca en el sitio publico
// (check:public lo tiene que seguir frenando).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DemoUser } from './entity-data';

const TX = /^[0-9a-fA-F]+$/;
const file = (dir: string, txId: string) => {
  if (!TX.test(txId)) throw new Error(`txId invalido: ${txId}`);
  return path.join(dir, `${txId}.json`);
};

export function saveSnapshot(dir: string, txId: string, users: DemoUser[]): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file(dir, txId), JSON.stringify(users));
}

export function loadSnapshot(dir: string, txId: string): DemoUser[] | null {
  const f = file(dir, txId);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}
```

- [ ] **Paso 4:** `npx tsx scripts/snapshots-check.ts`. Esperado: `snapshots: OK`.
- [ ] **Paso 5:** agregar `"check:snapshots": "tsx scripts/snapshots-check.ts"` a
  `package.json`, el paso al job rápido de `ci.yml` y `data/snapshots/` a `.gitignore`.
- [ ] **Paso 6:** correr `npm run check:public`. Esperado: verde, porque `public-server.ts`
  no importa `snapshots.ts`. Commit.

### Task 2.3: La entidad archiva al emitir y responde por fecha

**Archivos:** `api/server.ts`.

- [ ] **Paso 1:** arriba, junto a `LOG_FILE`:

```ts
const SNAPSHOT_DIR = process.env.ASFALIA_SNAPSHOTS ?? path.resolve(path.dirname(LOG_FILE), 'snapshots');
```

- [ ] **Paso 2:** en `runJob`, justo después de `job.txId = txId;`:

```ts
    if (kind === 'attest') saveSnapshot(SNAPSHOT_DIR, txId, users);
```

  `users` es el mismo arreglo que se cargó en el private state de esta emisión. Si
  `PUT /api/book` lo muta durante una emisión, ese bug ya existía; el snapshot no lo
  agrava porque se toma después del proof.
- [ ] **Paso 3:** en `handleInclusion`, reemplazar las dos líneas de `idx`/`proof` por:

```ts
  const tx = url.searchParams.get('tx');
  const book = tx ? loadSnapshot(SNAPSHOT_DIR, tx) : users;
  if (!book) { json(res, 404, { error: 'no hay snapshot de esa emision' }); return true; }
  const idx = book.findIndex((u) => u.account === account);
  if (idx < 0) { json(res, 404, { error: 'cuenta desconocida' }); return true; }
  const proof = await inclusionProof(book.map(toClientAccount), idx, book[idx].account);
  json(res, 200, { account: proof.account, saltHex: book[idx].saltHex, path: proof.path, tx });
```

  Si el `txId` es inválido, `loadSnapshot` lanza. Envolverlo para que devuelva 400 en vez
  de 500.
- [ ] **Paso 4:** extender `scripts/access-check.ts`: un token del cliente A pidiendo
  `?account=B&tx=...` sigue dando 403. El `tx` no puede saltear el chequeo de cuenta.
- [ ] **Paso 5:** `npm run typecheck && npm run check:access`. Commit.

### Task 2.4: Root histórico desde la cadena (ruta pública)

**Archivos:** `src/public-view.ts` y `src/contract.ts` (agregar `readLedgerAt(blockHeight)`
con el camino que funcionó en 2.1), `api/routes-public.ts`.

- [ ] **Paso 1:** en `routes-public.ts`, debajo de `/api/chain`:

```ts
  if (req.method === 'GET' && url.pathname === '/api/root') {
    // El root de UNA emision pasada, leido del indexer a la altura de su bloque.
    // Nunca del attest-log: ese lo escribe la entidad.
    const tx = (url.searchParams.get('tx') ?? '').replace(/[^0-9a-fA-F]/g, '');
    if (!tx) { json(res, 400, { error: 'falta tx' }); return true; }
    const r = await gql(d.indexer, `{ transactions(offset: {identifier: "${tx}"}) { hash block { height timestamp } } }`);
    const t = r?.data?.transactions?.[0];
    if (!t) { json(res, 404, { error: 'tx desconocida' }); return true; }
    const l = await d.readLedgerAt(t.block.height);
    json(res, 200, { tx, txHash: t.hash, block: t.block, liabilitiesRoot: l?.liabilitiesRoot ?? null, coverageTier: l?.coverageTier ?? null });
    return true;
  }
```

  Agregar `readLedgerAt: (h: number) => Promise<PublicLedger | null>` al tipo de deps
  (≈ línea 75) y pasarlo desde `server.ts` y `public-server.ts`.
- [ ] **Paso 2:** probarlo contra preview con un `txId` real del historial. El root tiene
  que coincidir con el spike 2.1. Commit.

**Techo conocido** (para anotar en el PR y en `docs/deployment.md`): el portal del cliente
lo sirve la entidad, así que `/api/root` le llega desde la entidad. La mitigación es que
la UI muestre el `txHash` y el bloque con un link al sitio público del auditor o al
explorador, para que el cliente pueda contrastarlos. Que el navegador consulte el indexer
directo depende de que tenga CORS; eso queda como spike aparte, no en este PR.

### Task 2.5: Portal con selector de emisión y Record ID

**Archivos:** `ui/src/api.ts`, `ui/src/Portal.tsx`, `ui/src/i18n.tsx` (claves en `en` y `es`).

- [ ] **Paso 1:** en `api.ts`:

```ts
export type RootAt = { tx: string; txHash: string; block: { height: number; timestamp: number }; liabilitiesRoot: string | null; coverageTier: number | null };
export async function getRootAt(tx: string): Promise<RootAt> {
  const r = await fetch(`/api/root?tx=${encodeURIComponent(tx)}`);
  if (!r.ok) throw new Error(`root ${r.status}`);
  return r.json();
}
```

  Agregar el parámetro `tx?: string` a `getInclusion`, que lo manda como `&tx=`.
- [ ] **Paso 2:** test en `ui/src/api.root.test.ts`, con el mismo patrón que
  `api.scan.test.ts`: un 200 devuelve el objeto y un 404 rechaza. Correr `npm test`
  (en `ui/`) primero en rojo y después en verde.
- [ ] **Paso 3:** en `Portal.tsx`:
  - Nueva prop `emissions: { txId: string; attestedAt: string }[]`, que sale de las
    entradas `ok` de `/api/history` (más nuevas primero).
  - Un `<select>` "Fecha de verificación", con la vigente por defecto.
  - En `run()`: `const [p, root] = await Promise.all([getInclusion(account, token, tx), getRootAt(tx)]);`
    y `verifyInclusionLocally(p, cents, root.liabilitiesRoot)`.
  - En el resultado, mostrar el **Record ID** = `${tx.slice(0,12)}·${verdict.leafHex.slice(0,12)}`
    (copiable completo), la fecha de la emisión, el bloque y el `txHash`.
- [ ] **Paso 4:** pasar `emissions` desde `App.tsx:173`. Correr
  `cd ui && npm run typecheck && npm test && npm run build` (el build usa el contrato
  bajado del CI). Commit, PR y CI verde.

---

## FASE 3 — Estructura visual Binance (PR `ui/estandar-binance`)

La página de Binance, de arriba a abajo: hero con una promesa y un CTA → bloque de
metadatos del reporte → tres tarjetas de valor → explicador de Merkle → explicador de
zk → "cómo verificar" en 4 pasos. La adaptamos con lo nuestro: el vencimiento va en el
hero y el escalón reemplaza al "1:1".

### Task 3.1: Hero con escalón y vencimiento

**Archivos:** `ui/src/Landing.tsx:38-64`, `ui/src/i18n.tsx`.

- [ ] **Paso 1:** reemplazar el contenido de `<section className="hero">` por: título y
  la promesa `t.hero_promise` ("Assets cover client balances — proven, never shown." /
  "Los activos cubren los saldos de clientes: probado, nunca mostrado."), un badge
  grande `≥{coverageTier}%` (o `NO SOLVENTE` si es 0), la cuenta regresiva
  `t.hero_expires(validUntil)` y el CTA `t.view_report` → `onEnter`.
- [ ] **Paso 2:** test `ui/src/Landing.tier.test.cjs`, con el patrón AST de
  `App.theme.test.cjs`: verificar que el badge lee `coverageTier` y no un ratio calculado.
- [ ] **Paso 3:** `cd ui && npm test && npm run build`. Commit.

### Task 3.2: Bloque de metadatos del reporte

**Archivos:** `ui/src/Certificate.tsx`. Arriba de `record_title`.

- [ ] **Paso 1:** un `<dl className="report-meta">` con: Fecha de emisión (`attestedAt`),
  Vence (`validUntil`), Mecanismo ("ZK · Compact · Midnight"), Merkle root (copiable),
  Assets commitment (copiable), Contrato (copiable) y un botón **Descargar certificado**,
  que baja como `.json` el ledger público más el `txId`. Es el equivalente de
  "Download All Address": lo público, entero, para verificarlo afuera. El botón de copiar
  ya existe en la cabecera (commit e767402): reusarlo, no duplicarlo.
- [ ] **Paso 2:** commit.

### Task 3.3: "Cómo verificar" en 4 pasos

**Archivos:** crear `ui/src/HowToVerify.tsx`; montarlo en `Landing.tsx` debajo del hero.

- [ ] **Paso 1:** cuatro pasos fijos desde i18n:
  1. La entidad emite (daemon local, cada 24 h): ni un saldo sale de su máquina.
  2. La cadena guarda el veredicto, el escalón, el root y la fecha de vencimiento.
  3. Entrás al portal de tu entidad y elegís la fecha.
  4. Tu navegador reconstruye tu hoja y la compara contra el root on-chain.

  Más dos explicadores cortos (Merkle y ZK) con link al contrato en GitHub, y uno propio
  que Binance no tiene: **"Por qué vence"**.
- [ ] **Paso 2:** el test de i18n existente (`i18n.test.ts`) ya chequea que `en` y `es`
  tengan las mismas claves. Correr `npm test`. Commit, PR, CI verde y capturas de
  pantalla en el PR (claro y oscuro, desktop y angosto).

---

## Fuera de este plan (anotado, no se hace)

- **Rotar el salt en cada emisión.** Con salt fijo, una hoja idéntica en dos fechas
  revela que el saldo no cambió. Es una mejora real de privacidad, pero cambia el
  formato de los libros. Hacerla después de la Fase 2.
- **Que el navegador lea el indexer directo** (CORS), para sacar a la entidad del camino
  del root. Va como spike propio.
- **Issue #8** (portar el PR #4): sigue aparte. La Fase 2 no toca `attest-history`.
