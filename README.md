# BIA Foresight

Plataforma privada de inteligencia comercial para BIA Honduras (piloto Marketing y Ventas): ventas internas del cubo → dashboard + asistente con evidencia, con perfiles Estándar/Plus.

Stack: Next.js (App Router, TS) · Tailwind · Supabase (Postgres, Storage, Auth) · OpenRouter · Resend · Vercel.

## Arranque

```sh
cp .env.example .env.local        # llenar con el proyecto Supabase de desarrollo
npm install
npx shadcn@latest init             # UI: preferencia shadcn/ui (no se pudo instalar en el scaffold inicial)
npm run dev
```

Base de datos: aplicar `supabase/migrations/*.sql` en orden (Supabase CLI `supabase db push` o SQL editor) y cargar `supabase/seed/homologacion_canal.csv` en `ventas.homologacion`.

Ingesta del histórico (G2):

```sh
XLSX_PATH="…/Data Historica.xlsx" npm run ingest
PARITY_DIR="…/marketing/analisis" PARITY_CARGA_ID=<uuid> npx vitest run tests/parity.test.ts   # paridad con el perfil en pandas
```

Los scripts de `scripts/` que escriben (`ingest`, `publicar`, `invitar`, `conocimiento:embeddings`, `correo:auth`) revisan `NEXT_PUBLIC_SUPABASE_URL` antes de tocar la base: si no es local, muestran el host y se detienen salvo que se confirme con `--nube` (o `CONFIRMAR_NUBE=1`), p. ej. `XLSX_PATH="…" npm run ingest -- --nube`. `banco:modelo` solo lee y avisa el destino. El criterio de «local» está en `scripts/destino.ts`.

La paridad solo corre si la base configurada es local; contra la nube `vitest.config.ts` quita las llaves y la prueba se salta sin fallar. Para comparar a propósito contra la nube (solo lee): `PRUEBAS_PERMITIR_NUBE=1` con ese mismo comando, nunca con `npm test` entero.

## Comprobaciones

Cada PR y cada push a `main` corren en GitHub Actions (`.github/workflows/ci.yml`), con el Node de `.nvmrc`, sin base ni secretos:

```sh
npm ci
npx tsc --noEmit
npm run lint      # eslint sobre todo el repo (src, tests, scripts y configs)
npm test          # sin base: solo las unitarias; las de integración se saltan
npm run build     # con variables de Supabase ficticias; no se conecta a nada
```

En local son los mismos comandos (sin `npm ci` si ya tienes `node_modules`). Qué corre `npm test` depende de `NEXT_PUBLIC_SUPABASE_URL` (de `.env.local` o del entorno):

- **Sin base o con una base en la nube**: solo las unitarias. Las de integración (`describe.skipIf`) aparecen como *skipped*; no es un fallo. Así corre el CI.
- **Con el Supabase local** (`npm run db:start` y las variables apuntando a él; `supabase status` muestra URL y llaves): además las de integración, que crean y borran usuarios, publican y retiran versiones y reescriben configuración. Por eso nunca corren contra la nube.

`tests/acciones-servidor.test.ts` revisa sin base que cada acción exportada de un archivo `"use server"` empiece llamando a una guarda de `src/lib/auth/acceso.ts` (`requerirAcceso`, `requerirAdmin`…); las de login y 2FA están en su lista de excepciones.

## Estructura

- `docs/GOALS.md` · `docs/SUPUESTOS.md` · `docs/backlog.md` — qué, con qué supuestos y en qué orden.
- `supabase/migrations/0001_init.sql` — cargas, publicaciones versionadas, homologación, hechos (24 campos + flags), perfiles.
- `supabase/migrations/0002_funciones.sql` — **único punto de cálculo**: `kpi_periodo`, `variacion_por_dimension`, `serie_mensual`, `control_mensual`.
- `src/lib/semantic/` — contrato tipado (zod) que usan dashboard, asistente y exportación.
- `src/lib/supabase/` — clientes (usuario con RLS / servicio).
- `src/app/` — Inicio (dashboard del prototipo), Asistente, Cargas y versiones, Conocimiento, Perfiles y accesos.
- `scripts/ingest.ts` — XLSX → `ventas.hecho` en streaming, idempotente por SHA-256, con flags (duplicado, discrepancia, fecha serial). Cierra la carga mes por mes; si el cierre se interrumpe, las filas se conservan y se reanuda con `npx tsx scripts/ingest.ts --cerrar <carga_id>` (más `--nube` si la base no es local).
- `tests/parity.test.ts` — totales mensuales en DB == `analisis/totales_por_mes.csv`.

## Reglas que no se negocian
- Importes en `numeric`; nunca redondear en JavaScript.
- Dashboard, chat y exportación leen la misma versión publicada y las mismas funciones SQL.
- Nunca "conciliado con BI" por coincidir con el Excel: requiere el reporte de BI. El Excel es la misma fuente que se cargó; el reporte de BI es la única comprobación independiente (el porqué completo, en `docs/runbook-mensual.md`, sección 5).
- `subgrupo` y datos de cliente no se envían al modelo de IA. Secretos solo en servidor.
