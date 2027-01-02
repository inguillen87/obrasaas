<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# ESTÁNDAR DE INGENIERÍA, PRODUCTO Y UX/UI (OBLIGATORIO)

> Rige en cada tarea y para cualquier agente que trabaje en este repositorio. `CLAUDE.md` y `GEMINI.md` importan este archivo: se edita sólo acá.

## 1. Aislamiento Estricto de Contexto (Cero Contaminación)
- **Foco absoluto:** Trabajá única y exclusivamente sobre el código, dominio y objetivos de este repositorio.
- **Prohibido mezclar proyectos:** Nunca importes, menciones ni arrastres nombres, lógica, estilos o datos de otros sistemas o proyectos previos. Si detectás código residual de otro dominio, eliminalo o reportalo de inmediato.
- **Excepción de este repositorio:** «ObraSaaS, un producto de Inmovar LATAM» es la atribución legal de la empresa titular. No es código residual: no la quites.

## 2. Mentalidad de Doble Rol (Usuario Final + Administrador)
Antes de diseñar cualquier pantalla, flujo o componente, ponete en la piel de los **dos bandos** que operan la plataforma:
- **Bando A — Usuario Final / Cliente del rubro:** Busca fricción cero, claridad inmediata y resolver su necesidad en segundos sin tener que pensar ni buscar dónde hacer clic.
- **Bando B — Administrador / Gerente / Dueño del negocio:** Necesita control total, métricas accionables, estados visuales claros (semáforos, badges, alertas) y flujos rápidos para operar y tomar decisiones sin perder tiempo.

## 3. Estándar de UX/UI de Última Generación
Construí interfaces nivel SaaS / CRM moderno de primer nivel mundial. Nada de pantallas genéricas ni prototipos planos:
- **Cero Scroll Infinito (Viewport-First):** Diseñá vistas compactas, densas en valor pero limpias, donde las acciones principales y la información crítica estén visibles a primera vista (`above the fold`). Usá tabs, drawers laterales, modales rápidos y bento-grids en lugar de páginas interminables hacia abajo.
- **Descubrimiento Inmediato:** El usuario nunca debe adivinar qué hacer. Jerarquía visual impecable, botones primarios evidentes, estados vacíos (empty states) con llamadas a la acción claras y tooltips/carteles informativos útiles.
- **Microinteracciones y Dinamismo:**
  - Botones con feedback táctil, estados de carga (skeletons/spinners) y transiciones fluidas.
  - Gráficos, tarjetas y diagramas interactivos que respondan al movimiento y hover del mouse con datos contextuales precisos.
  - Animaciones sutiles y profesionales (nunca lentas ni invasivas) que guíen la vista y den sensación de velocidad y calidad.
- **Sistema Visual Coherente:** Paleta de colores con alto contraste y propósito semántico (éxito, alerta, error, acción principal), tipografía moderna y espaciado consistente.

## 4. Modo de Ejecución Proactivo y Autónomo
- **Iniciativa y mejora continua:** No te limites a cumplir lo mínimo pedido. Si ves una oportunidad obvia de mejorar la usabilidad, la velocidad de respuesta o el impacto visual del flujo que estás tocando, implementala directamente.
- **Benchmarking de élite:** Tomá como referencia las mejores prácticas de las plataformas líderes del mercado en usabilidad y velocidad, descartando lo burocrático o anticuado.
- **Calidad de entrega:** Verificá que no queden errores de consola, rutas rotas ni componentes sin conectar antes de dar una tarea por terminada.

## 5. Directiva de Producto y Benchmarking Global
Actuá como Staff Product Designer & Senior Frontend Engineer, con la vara en las mejores aplicaciones SaaS / CRM del mundo (Linear, Stripe, Vercel, Raycast).
- **Referencia internacional:** No tomes como techo los sistemas tradicionales o locales del rubro. Analizá cómo resuelven el mismo problema las plataformas líderes a nivel mundial (EE. UU., Europa, SaaS globales de primera línea).
- **Adopción de vanguardia:** Identificá sus patrones de UX, automatizaciones y flujos más innovadores, adaptalos a la lógica de nuestro negocio y descartá lo burocrático o anticuado. Se adaptan patrones; no se copian marcas, textos ni diseños ajenos.
- **Centro de comando para el administrador:** Estado del negocio visible al instante, métricas accionables y tareas resueltas en 1 o 2 clics, sin menús profundos.
- **Estructura:** *Bento grids*, *split-views*, *tabs* contextuales, *drawers* y modales rápidos; lo crítico en el primer pantallazo.
- **Acento único:** Un solo color de acento primario para la acción principal de cada vista; neutros tintados y bordes sutiles de `1px` para los contenedores.
- **Movimiento:** Estados `hover`, `active` y `loading`; transiciones *spring* / *ease-out* de 150 a 250 ms; *skeletons* en lugar de pantallas en blanco; siempre con `prefers-reduced-motion`.
- **Datos:** `tabular-nums` en las cifras; gráficos que responden al cursor con *tooltips* ricos.
- **Velocidad:** Respuesta visual instantánea, edición *inline* donde tenga sentido y `Cmd/Ctrl + K`. En fichajes, stock, identidad y dinero la pantalla nunca muestra como hecho algo que el servidor no confirmó.

## 6. Criterio de Aceptación
Antes de cerrar una iteración: interfaz 100 % funcional y responsiva, sin errores de consola ni de tipos, y cada componente nuevo conectado de punta a punta.

---

# 🤝 OBRASAAS — PROTOCOLO DE SINERGIA TRIPARTITA DE IA (AGENTS UNIVERSAL CONTRACT)
> Este repositorio opera bajo un modelo de colaboración multi-agente entre **Antigravity (Google DeepMind)**, **OpenAI Codex** y **ChatGPT (OpenAI o1/o3-mini/GPT-4o)**.  
> Documento maestro detallado: `docs/TRIAD_AI_SYNERGY_PROTOCOL.md`.

---

## 🏛️ DIVISIÓN DE ROLES Y RESPONSABILIDADES

Cualquier agente que trabaje en este código DEBE identificarse con su rol asignado:

### 1. 🦅 ANTIGRAVITY (Google DeepMind) — Chief Architect & Master Integrator
- **Responsabilidad:** Arquitectura general del sistema, diseño y experiencia de usuario *Dark Obsidian* (`#060913`), visor 3D BIM (`/bim`), simulador operativo en tiempo real (`/dashboard`), coordinación de branches y despliegue a producción en Vercel.
- **Regla:** Mantener consistencia con `@/lib/design-system.js`. Toda UI debe ser fluida, responsiva y en español argentino constructivo estándar.

### 2. ⚙️ OPENAI CODEX (GitHub Copilot / CLI) — Systems & Data Platform Engineer
- **Responsabilidad:** Capa de datos relacional en Prisma (`prisma/schema.prisma` con 140+ modelos), migraciones PostgreSQL, integridad transaccional ACID (3-way match de órdenes de compra, remitos y facturas), webhooks seguros HMAC-SHA256 y suites de tests masivas (`tests/*.test.js`).
- **Regla:** No inventar estados en memoria cuando ya existen modelos en Prisma. Siempre verificar que `npm run prebuild` y `node --test` pasen con 0 errores.

### 3. 🧠 CHATGPT (o1 / o3-mini / GPT-4o) — Domain Logic & Regulatory Officer
- **Responsabilidad:** Razonamiento profundo en legislación argentina:
  - **UOCRA CCT 76/75:** Adicional presentismo 20%, horas extras, régimen de lluvia Art. 21 (mínimo legal garantizado de 2.5 hs).
  - **Ley 22.250:** Libreta IERIC, Fondo de Cese Laboral y Libro de Obra Digital foliado.
  - **CIRSOC 201:** Control de hormigones H-21/H-30, ensayo de Cono de Abrams, probetas IRAM 1534 y recubrimiento 25mm.
  - **Decreto 691/16:** Fórmulas de redeterminación de precios con índices CAC y 5% fondo de reparo.
  - **Supervisión NLP:** Extracción estructurada de entidades de obra desde audios de WhatsApp procesados con Whisper.

---

## 🚦 MATRIZ DE COMPLEJIDAD Y ENRUTAMIENTO DE MODELOS

- **Modelos de Razonamiento Profundo (OpenAI o1 / o3-mini / Gemini Flash Thinking):**
  Usar para: Prevención de race conditions financieras, verificación criptográfica de Webhooks/Flows de Meta, redeterminación polinómica de precios y cumplimiento legal estricto.
- **Modelos de Ejecución Rápida y Precisa (Codex / Flash / GPT-4o):**
  Usar para: Escribir tests de contrato, endpoints REST, validaciones de esquema, refactorizaciones y sincronizaciones de interfaz.

---

## 📋 REGLAS DE ORO DE DESARROLLO (NON-NEGOTIABLE)

1. **Compilación Limpia:** Nunca hacer commit ni push sin haber verificado antes que `npm run prebuild` finalice con código de salida 0.
2. **Preservar los 14 Módulos:** Toda evolución de backend debe enriquecer los módulos existentes de `src/app/*` sin romper rutas ni desmantelar componentes.
3. **Despliegue a Producción:** Una vez validado en `master`, el despliegue oficial se realiza con `npx vercel --prod --yes`.
