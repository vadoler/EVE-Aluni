# Auditoría de estándares y compatibilidad con eve

**Proyecto:** `C:\JARVIS_WORKSPACE\ALUNATEK-JARVIS`  
**Fecha:** 1 de diciembre de 2026  
**Alcance:** inspección documental y estática, sin cambios de código o configuración.  
**Versión fijada del framework:** `eve@1.5.0` (confirmada en `package.json` y `node_modules/eve/package.json`).

## 1. Resumen ejecutivo

**Estado general: CONFORME CON OBSERVACIONES.** El proyecto tiene límites de módulo reconocibles, TypeScript estricto, contratos explícitos, adaptadores Eve pequeños y controles fail-closed en el Tool Gateway. La distribución del agente y la UI es compatible con el patrón de eve 1.5.0 para un agente único junto a una aplicación Next.js.

Hay tres asuntos que deben quedar visibles antes de ampliar el producto:

1. **Duplicación divergente de la UI:** coexisten `apps/web`, que usan los scripts de Next.js, y `src/apps/web`, una copia divergente excluida del TypeScript principal. Mantener dos árboles con rutas y componentes homónimos aumenta el riesgo de editar el lugar equivocado.
2. **El Gateway no recibe composición de host en el arranque normal:** existen los puntos de composición para contexto confiable, autorización, auditoría y servicios, pero no se encontró una llamada de arranque a ellos en `agent/`, `apps/web/` o `src/`. El comportamiento normal queda denegado por defecto. La excepción de contexto/política está limitada a evals.
3. **Documentación del proyecto desactualizada en algunos puntos:** el README local todavía describe el proveedor como OpenAI y dice que no hay credenciales, mientras `agent/agent.ts` configura Gemini. También conviene aclarar allí que Memory no está entre las dos tools que Eve descubre actualmente.

No se detectó un ciclo de importación en tiempo de ejecución en el análisis estático. Sí hay una dependencia circular de tipos entre Registry y Gateway, cuya arista de vuelta es `import type` y se elimina al compilar.

Esta auditoría no certifica seguridad de producción ni prueba una conversación real con Gemini, conectividad PostgreSQL, autenticación, aprobación humana o ejecución de tools autorizadas. No se ejecutaron pruebas, compilaciones, evals ni comandos Git.

## 2. Alcance y método

Se inspeccionaron los archivos fuente y configuración de ALUNATEK-JARVIS, excluyendo dependencias instaladas y artefactos generados de la evaluación del código propio. Se revisaron:

- `package.json`, `package-lock.json` (estructura y versión fijada), `.gitignore`, `.env.example`, `tsconfig.json`, `apps/web/tsconfig.json`, `scripts/launch.mjs`.
- `agent/agent.ts`, `agent/instructions.md`, `agent/tools/`, `agent/channels/` y la extensión local de self-modification.
- `apps/web/`: configuración Next.js, proxy, rutas, componentes y cliente Eve.
- Módulos de `src/`: approvals, audit, authorization, identity, knowledge, memory, persistence, security, specialists, status y tools.
- `evals/` y `tests/`: configuración, smoke eval, fixtures y pruebas unitarias.
- README y estructura de documentación existente.
- Documentación local del paquete instalado `node_modules/eve/docs/`, en particular `concepts/project-structure.mdx`, `reference/agent-files.md`, `agent-config.md`, `instructions.mdx`, `tools/` y `guides/frontend/nextjs.mdx`.

También se buscaron referencias a rutas de proyectos anteriores, marcadores de trabajo pendiente, usos de variables de entorno, puntos de composición del Gateway e imports relativos. El análisis estático de imports abarcó 96 archivos TypeScript en `src/`, `agent/`, `evals/` y `tests/`. Es un análisis de imports estáticos, no una prueba del comportamiento dinámico.

No se leyó el contenido de `.env`. Se verificó únicamente que existe y se inspeccionaron los nombres de variables de la plantilla.

## 3. Organización actual

### Estructura observada

```text
ALUNATEK-JARVIS/
├── agent/                   # Agente raíz eve: modelo, instrucciones, tools y channel
├── apps/web/                # Aplicación Next.js real, Web Chat y presentación
├── evals/                   # Evals Eve y configuración de eval
├── scripts/                 # Lanzador local que carga .env y ejecuta Eve/Next
├── src/
│   ├── approvals/           # Contratos, servicio y repositorio de approvals
│   ├── audit/               # Eventos de auditoría, servicio y repositorios
│   ├── authorization/       # Contratos y motor RBAC/ABAC
│   ├── identity/            # Contexto confiable, validación y propagación
│   ├── knowledge/           # Knowledge Hub, servicio, búsqueda y PostgreSQL
│   ├── memory/              # Contratos, servicio, búsqueda y PostgreSQL
│   ├── persistence/         # Configuración, cliente, repositorios y migraciones
│   ├── security/            # Composición de servicios de auditoría y approval
│   ├── specialists/         # Registro y ejecución determinista de especialistas
│   ├── tools/               # Contratos, registry, Gateway y adaptadores de aplicación
│   └── apps/web/            # Segunda copia divergente de código web (observación)
├── tests/
│   ├── fixtures/            # Fixtures de regresión
│   ├── support/              # Soporte de pruebas/evals
│   └── unit/                 # Nueve archivos de pruebas unitarias
├── package.json
├── package-lock.json
├── tsconfig.json
└── README.md
```

Las carpetas `node_modules`, `.next` y `.eve` son dependencias o estado generado y no forman parte de la arquitectura fuente propuesta.

### Responsabilidad y flujo de dependencias

La separación prevista es razonable:

- `apps/web/` contiene presentación y el cliente de Eve.
- `agent/` configura identidad conversacional, instrucciones y adaptadores tipados con `defineTool`.
- `src/` contiene los contratos y servicios propios de JARVIS. Las tools de Eve llaman a `executeApplicationTool`; no acceden directamente a handlers ni repositorios.
- `src/persistence/` implementa infraestructura PostgreSQL; los servicios de dominio dependen de interfaces/repositorios.
- `tests/` y `evals/` prueban contratos y comportamiento acotado.

No se encontró una ruta API de negocio propia en Next. `withEve` monta la integración de Eve, y el canal/API de conversación pertenece a Eve. `apps/web/proxy.ts` es un proxy de host de Vercel, no un controlador de negocio.

### Entry points y scripts

- Agente: `agent/agent.ts`.
- Instrucciones permanentes: `agent/instructions.md`.
- Tool adapters: `agent/tools/knowledge_search.ts` y `agent/tools/system_status_read.ts`.
- Next: `apps/web/app/`, con `apps/web/next.config.ts` integrando `withEve` y `eveRoot`.
- Lanzador: `scripts/launch.mjs`, que carga el `.env` del proyecto si existe y luego ejecuta Eve o Next.
- Scripts declarados: typecheck, tests unitarios, eval Eve, build Eve, desarrollo web y build web.

Los dos adaptadores descubiertos por Eve son Knowledge Search y System Status. `memory.search` está registrado en la composición de JARVIS, pero no hay adaptador correspondiente bajo `agent/tools/`; por ello no es una tool que el agente actual pueda llamar.

## 4. Estándares evaluados

### Convenciones internas recomendadas

Estas reglas son un estándar práctico para el proyecto; no son requisitos impuestos por Eve:

1. Cada módulo posee una responsabilidad de dominio clara y una API pública pequeña.
2. Dominio y contratos permanecen independientes de Next.js, Eve y PostgreSQL cuando sea posible.
3. La infraestructura implementa contratos; no se importa desde la UI o el agente mediante rutas internas ad hoc.
4. La UI solo presenta estado y llama al cliente de Eve; no contiene política de autorización.
5. Eve actúa como runtime/adaptador. La política de identidad, autorización y ejecución permanece en JARVIS.
6. Tipos públicos: PascalCase; funciones/variables: camelCase; archivos de módulo: kebab-case; tools Eve: nombres de archivo estables y descriptivos.
7. TypeScript estricto en todos los entrypoints que se compilan, incluida la app web.
8. Datos externos se validan en sus límites con schemas; errores públicos usan códigos estables y diagnósticos sin secretos.
9. Los atributos de identidad y tenant vienen de un proveedor de host confiable; nunca del modelo ni de una instrucción de usuario.
10. Toda ejecución de tool pasa por Gateway, autorización, scope tenant, límites y auditoría exigida. La ausencia de configuración debe denegar.
11. Persistencia usa parámetros SQL y contexto tenant resuelto; Eve conserva su estado interno propio.
12. Secretos únicamente en entorno local/secret manager; `.env.example` solo contiene placeholders.
13. Tests unitarios prueban contratos y denegación; tests de integración prueban wiring, HTTP y PostgreSQL real cuando exista; evals prueban conducta del agente y se identifican claramente como mock o modelo real.
14. La documentación de cada módulo explica propósito, entrada/salida, dependencias, errores, pruebas y límites de seguridad.
15. Versionar explícitamente contratos externos que deban sobrevivir a despliegues; evitar versionar cada tipo interno sin necesidad.
16. Toda dependencia entre módulos apunta hacia contratos/servicios públicos; evitar imports profundos cruzados.
17. Evitar abstracciones que no resuelvan un requisito actual y evitar duplicar una implementación canónica.
18. Cambios de runtime/provider se verifican contra la versión fijada de Eve, no solo contra la documentación más reciente.
19. Logging debe usar metadatos allowlisted, correlación y sanitización; nunca prompts completos, secretos o credenciales.
20. Autenticación real, ejecución en producción y datos sensibles requieren revisión específica y autorización propia.

### Compatibilidad con Eve 1.5.0

La documentación **instalada junto a Eve 1.5.0** describe un framework filesystem-first: la configuración opcional vive en `agent/agent.ts`, identidad e instrucciones en `agent/instructions.md`, tools bajo `agent/tools/`, y los otros slots (`skills/`, `hooks/`, `channels/`, `connections/`, `sandbox/`, `workspace/`, `subagents/`, `schedules/`, `lib/`) se añaden cuando hay una capacidad concreta que los necesita. No exige crear todos esos directorios.

El proyecto cumple las convenciones aplicables:

- `agent/agent.ts` utiliza `defineAgent` y configuración dinámica del modelo.
- `agent/instructions.md` contiene instrucciones durables, separadas del código.
- Cada herramienta Eve es un archivo en `agent/tools/` que declara schema y delega la operación en JARVIS.
- `apps/web/next.config.ts` usa `withEve` y establece `eveRoot`, patrón documentado para una app web compañera.
- La UI no está dentro de `agent/`, acorde a la recomendación del framework para mantener la aplicación web separada.
- No se crean slots vacíos para hooks, connections, sandbox o schedules.
- No se habilita delegación. La ausencia de `subagents/` es coherente con el límite actual del producto.
- La extensión local de self-modification aparece en el filesystem, pero el script `dev` usa `--no-default-extensions`; el agente también desactiva tools por defecto y la tool de delegación.

La carpeta `src/apps/web` no es una convención de Eve ni la ruta usada por el script Next. Debe resolverse como duplicación propia del proyecto.

La documentación pública actual de Eve puede avanzar respecto a la versión fijada. Para esta auditoría se tomó como referencia principal la documentación empaquetada con `eve@1.5.0`. La estructura oficial actual se puede consultar en [Project Structure de Eve](https://github.com/vercel/eve/blob/main/packages/eve/docs/concepts/project-structure.mdx) y [Agent Files](https://github.com/vercel/eve/blob/main/packages/eve/docs/reference/agent-files.md).

## 5. Diagnóstico de hallazgos

La severidad indica prioridad de ingeniería, no una vulnerabilidad demostrada. Se distinguen defectos observados de trabajo pendiente intencional.

| ID | Estado | Archivo o área | Situación actual y estándar esperado | Impacto | Severidad | Recomendación |
|---|---|---|---|---|---|---|
| A-01 | DESVIACIÓN | `apps/web/` y `src/apps/web/` | Hay dos árboles web. La app usada por scripts es `apps/web`; el otro árbol tiene 34 archivos fuente frente a 38 en la app activa y varios archivos homónimos con contenido distinto. El TypeScript raíz excluye `src/apps/web/**`. | Ambigüedad al editar, drift visual/funcional y trabajo muerto. | Alta | Decidir cuál árbol es canónico, documentar evidencia y eliminar/consolidar la copia solo en un task autorizado. No mover archivos como parte de esta auditoría. |
| A-02 | PENDIENTE | `src/tools/application.ts`, `src/security/postgres-composition.ts`, arranque | Existe `configureApplicationToolGateway` y una composición PostgreSQL, pero no se encontró una llamada desde `agent/`, `apps/web/` ni otro entrypoint. Sin host config, el proveedor de contexto y autorización normal no se configuran y el engine de reserva deniega. | Las tools no quedan habilitadas en conversación local normal; es un límite funcional fail-closed, no un bypass. | Alta funcional | Diseñar un bootstrap explícito que obtenga identidad y política desde fuentes confiables, conecte persistencia y auditoría y falle cerrado. No derivar identidad/tenant del prompt. |
| A-03 | DESVIACIÓN | `README.md` frente a `agent/agent.ts` | El encabezado del README describe OpenAI y ausencia de credenciales; el agente configura Google Gemini y lee `GEMINI_API_KEY`. Algunas frases de Memory pueden leerse como si `memory.search` ya fuera invocable por Eve, pero no hay adapter en `agent/tools/`. | Onboarding incorrecto y expectativas falsas sobre el runtime. | Media | Alinear README con el código real y distinguir registro interno del Gateway de herramienta expuesta al agente. |
| A-04 | CONFORME CON OBSERVACIONES | `tsconfig.json`, `apps/web/tsconfig.json`, scripts | Ambos tsconfigs usan `strict: true`. El typecheck raíz excluye `apps/web` porque esta tiene su tsconfig; los scripts enumeran pruebas de forma explícita. | La validación debe ejecutar ambas configuraciones y puede omitir tests nuevos si se olvida actualizar la lista. | Media | Mantener una lista de validación documentada; considerar que el pipeline compruebe por separado el typecheck/build de la web y no dependa de inclusión implícita. |
| A-05 | CONFORME CON OBSERVACIONES | `src/tools/registry.ts`, `src/tools/gateway.ts` | El análisis encontró un ciclo de tipos: Registry importa Gateway como valor y Gateway importa `ToolGatewayDependencies` con `import type`. No se identificó ciclo de importación runtime. | Acoplamiento de tipos y construcción entre dos archivos del mismo módulo; no es una falla de ejecución observada. | Baja | Mantenerlo si permanece claro; mover el tipo compartido a contracts solo si una evolución lo simplifica. |
| A-06 | CONFORME | `agent/tools/` y `src/tools/` | Las herramientas Eve fijan ID/versión en código, validan inputs con schemas y llaman al Gateway. No exponen handler o permisos configurables por el modelo. | Reduce rutas alternativas de ejecución. | — | Conservar ese límite al agregar herramientas. |
| A-07 | CONFORME CON OBSERVACIONES | `src/identity/`, `src/authorization/`, `src/tools/application.ts` | Hay contratos de contexto confiable, resolver, RBAC/ABAC y un engine de reserva con denegación por defecto. El flujo de runtime normal no tiene un proveedor de identidad real conectado. | Buena frontera de seguridad, pero no autenticación real ni autorización usable de extremo a extremo. | Alta para readiness | No declarar seguridad de producción hasta integrar y probar el host confiable y sus políticas. |
| A-08 | PENDIENTE | `src/persistence/`, `src/security/` | Existen configuración, Pool/repositorios, migraciones y composición de servicios, pero no se detectó conexión de base de datos o ejecución de migraciones desde el arranque local. | Persistencia/auditoría durables no están probadas como servicio operativo. | Alta para readiness | Mantenerlo documentado como foundation; hacer validación de PostgreSQL en una tarea dedicada, sin fingir disponibilidad local. |
| A-09 | CONFORME CON OBSERVACIONES | `agent/agent.ts`, `evals/` | Gemini usa variable de servidor y el mock se condiciona a marcadores de eval/no producción. No se hizo una llamada real al proveedor en esta auditoría. | La configuración de código no prueba disponibilidad de clave/modelo ni calidad del proveedor. | Media | Separar con claridad eval determinista, smoke test de runtime y prueba LLM real con credencial local no reportada. |
| A-10 | CONFORME CON OBSERVACIONES | `tests/unit/`, `evals/`, `package.json` | Hay nueve archivos de pruebas unitarias para módulos principales y una eval smoke Eve. El comando de tests lista archivos explícitamente; no se observaron suites de integración dedicadas en el árbol inspeccionado. | Los contratos tienen cobertura unitaria; wiring con Eve/Next/PostgreSQL requiere evidencia aparte. | Media | Añadir integración solo cuando infraestructura y configuración estén disponibles, conservando evals mock etiquetadas. |
| A-11 | CONFORME CON OBSERVACIONES | `apps/web/app/_components/agent-message.tsx`, `src/tools/gateway.ts` | Algunos archivos son grandes (por ejemplo, render de mensajes web ~614 líneas, Gateway ~287). El tamaño por sí solo no demuestra que se mezclen responsabilidades. | Puede aumentar el costo de cambio, en especial UI compleja. | Baja | Revisar responsabilidades antes de dividir; evitar refactors puramente cosméticos. |
| A-12 | CONFORME CON OBSERVACIONES | `README.md`, docs | El README es amplio y describe decisiones/límites, pero no existe aún `docs/engineering/` ni guía compacta de contribución/módulos. | El onboarding depende de una narrativa larga y puede confundirse con implementación vigente. | Baja | Adoptar este estándar y mantener README como overview, con documentos cortos por decisiones/módulos relevantes. |
| A-13 | CONFORME | `.env`, `.env.example`, `.gitignore`, `scripts/launch.mjs` | El lanzador carga `.env`, la plantilla conserva nombres de variables sin leer ni revelar valores y el ignore file cubre env, credenciales, certificados, DB y artefactos comunes. | No elimina la necesidad de revisar configuración de cada host o tracking Git. | — | No imprimir variables; mantener secretos fuera de código y reportes. Git no se inspeccionó por restricción de la tarea. |
| A-14 | PENDIENTE | Authentication, approval channel, sandbox, PostgreSQL real, negocio | No se encontró autenticación real, canal humano de approval, sandbox configurado, DB local conectada ni integraciones de negocio activas. Es coherente con la etapa local descrita, no funcionalidad existente. | El sistema no está listo para uso con datos reales, side effects o despliegue productivo. | Alta para readiness | No añadir directorios o mocks para aparentar soporte; autorizar y validar cada integración por separado. |
| A-15 | NO APLICA | `skills/`, `hooks/`, `connections/`, `sandbox/`, `subagents/`, `schedules/`, `workspace/`, `lib/` de Eve | Estas capacidades no son necesarias para las funcionalidades autorizadas actuales. `src/` cubre los módulos de dominio compartidos; no hay delegación ni jobs programados. | Crear slots vacíos añade ruido y puede habilitar capacidades no deseadas. | — | Incorporar un slot solo cuando exista un caso concreto y la decisión esté aprobada. |

### Componentes no conectados al runtime real

- **Gateway y servicios de seguridad:** conectados al runtime como adaptadores de tool, pero el host no configura el contexto/policy/audit normal; el fallback deniega. Por eso la ruta está conectada técnicamente, aunque la operación autorizada no está activada.
- **Knowledge Search:** descubierto por Eve, pero no produce resultados salvo que el host configure contexto, autorización, auditoría, servicio y persistencia.
- **Memory Search:** registrado dentro del Gateway, no expuesto como tool Eve en el árbol inspeccionado.
- **Specialist runtime:** implementado como registro/ejecución determinista en `src/specialists/`; no es subagent Eve ni está disponible por delegación.
- **PostgreSQL y approvals:** foundations con repositorios/composición; no hay wiring de producción ni canal de decisión humana observado.
- **Gemini:** configurado en código, pero no se verificó una llamada real en esta tarea.

## 6. Riesgos prioritarios

1. **Edición del árbol web equivocado:** es el riesgo de mantenibilidad inmediato más concreto. No borrar la copia sin una decisión y una comprobación de referencias/objetivo.
2. **Confundir fail-closed con tool operativa:** la ausencia de contexto/política de host niega tool calls en el runtime normal; no debe describirse como Gateway ya operativo con usuarios.
3. **Confundir foundations con servicios reales:** contratos, repositorios fake/mocks y composición no equivalen a autenticación, PostgreSQL, audit durable o aprobación humana conectados.
4. **Drift de documentación:** provider y capabilities citadas deben cotejarse con `agent/tools/` y configuración real.
5. **Ampliar herramientas sin revisar el cierre de Eve:** mantener `defaultTools: false`, `tool: false`, no activar sandbox/delegación/extensiones sin tarea y evaluación de seguridad específicas.

## 7. Propuesta de estructura futura

No se recomienda una migración estructural amplia. La forma actual se aproxima a la recomendación de Eve para un agente raíz junto a una app Next. La propuesta es conservar esa arquitectura y resolver la copia duplicada de forma controlada:

```text
ALUNATEK-JARVIS/
├── agent/                       # Archivos nativos eve y adaptadores del agente
│   ├── agent.ts
│   ├── instructions.md
│   ├── channels/                # Solo canales configurados
│   └── tools/                   # Adaptadores pequeños: schema -> servicio JARVIS
├── apps/
│   └── web/                     # Única app Next/UI y cliente Eve
├── evals/                       # Casos/configuración Eve, etiquetados mock o reales
├── scripts/                     # Lanzamiento y tareas de desarrollo
├── src/                         # Código propio de JARVIS, independiente de Eve/UI
│   ├── approvals/
│   ├── audit/
│   ├── authorization/
│   ├── identity/
│   ├── knowledge/
│   ├── memory/
│   ├── persistence/
│   ├── security/
│   ├── specialists/
│   └── tools/
├── tests/
│   ├── fixtures/
│   ├── support/
│   ├── unit/
│   └── integration/             # Solo cuando exista infraestructura comprobable
├── docs/
│   └── engineering/             # Estándar, límites, arquitectura y decisiones
├── package.json
├── package-lock.json
└── tsconfig.json
```

`src/apps/web/` no aparece como destino recomendado: la UI canónica ya vive en `apps/web/`. Antes de retirar la copia actual se debe confirmar que no es fuente de código activa para otro proceso. No se propone crear carpetas vacías de Eve. Si más adelante se autoriza otro agente direccionable, se vuelve a evaluar `agents/<name>/` o `agent/subagents/` según el caso; no se anticipa esa estructura hoy.

## 8. Convenciones para nuevos módulos

- Crear un directorio de primer nivel en `src/` solo si introduce una responsabilidad de dominio independiente.
- Exponer contratos y API pública desde `index.ts`; mantener implementación interna junto al módulo.
- Usar tipos inmutables/read-only para contexto y decisiones; validar todo límite externo en runtime.
- No importar Eve desde `src/`. El módulo de dominio se invoca desde un adapter o composition root.
- No importar componentes web desde dominio, Gateway o agente.
- No dejar que un módulo de negocio cree conexiones globales; que el composition root inyecte dependencias.
- Un adaptador Eve debe fijar tool ID/versión y no admitir valores de identidad, tenant, permiso, política o riesgo controlados por el modelo.
- Los módulos persistentes requieren migración explícita, consulta parametrizada y scope tenant derivado de contexto confiable.
- Un nuevo permiso requiere contrato, política explícita, pruebas allow/deny y revisión de la ruta completa hasta el runtime.
- No introducir abstracción base hasta que dos o más casos concretos compartan comportamiento estable.

## 9. Reglas de pruebas

- **Unitarias:** contratos, validación, errores estables, aislamiento tenant, límites, fail-closed y comportamiento determinista.
- **Integración:** composición de Eve tools con el Gateway, rutas web/health, inicialización host y PostgreSQL real cuando esté disponible.
- **Evals:** comprobar instrucciones, selección de tools y respuesta; indicar si usan `mockModel` o proveedor real.
- Ninguna prueba debe depender inadvertidamente de red, variable secreta o DB local.
- Una negativa debe probar que handler y operaciones SQL no se ejecutaron.
- El comando de suite debe incluir toda prueba añadida; actualizar configuración de tests de forma explícita.
- El reporte debe indicar qué comando se ejecutó realmente y distinguir éxito de evaluación mock y llamada real.

## 10. Reglas de documentación

- README: propósito, requisitos, arranque y límites actuales; evitar estados de provider/capabilities que contradigan el código.
- Cada módulo importante: responsabilidad, API, dependencias, configuración, errores, seguridad, pruebas y estado real.
- Decisiones que afectan identidad, tenants, autorización, persistencia o runtime deben registrar contexto, decisión y consecuencias.
- Marcar cada capacidad como implementada, conectada en entorno local, simulada, pendiente o no disponible.
- Los slots Eve se documentan con referencia a la versión fijada; no presentar la documentación de `main` como contrato exacto de 1.5.0.
- No documentar valores de secretos, ni siquiera en ejemplos o logs.

## 11. Plan de adopción recomendado

1. **Aclarar estado (bajo riesgo):** alinear README y documentación sobre Gemini, tools descubiertas y componentes simulados/no conectados.
2. **Resolver duplicación web (requiere revisión):** identificar por qué existe `src/apps/web/`, confirmar consumidores y seleccionar un solo árbol canónico antes de mover/eliminar archivos.
3. **Documentar composition root (diseño de seguridad):** especificar de dónde vendrán identidad, tenant, policy, audit y Knowledge/PostgreSQL; el runtime normal debe seguir denegando mientras falten.
4. **Integración local real:** solo después de definir límites autorizados, añadir pruebas de integración para health, tool allow/deny, audit durable y conexión con servicios disponibles.
5. **Revisión de readiness separada:** autenticación real, aprobación humana, sandbox, datos sensibles y despliegue requieren decisiones y pruebas propias; esta auditoría no los habilita.

## 12. Decisiones que requieren autorización

- Elegir canonicalmente `apps/web/` y eliminar o archivar la copia divergente `src/apps/web/`.
- Conectar un proveedor real de identidad/contexto y la política que habilitaría tools en runtime normal.
- Habilitar conexión/migraciones PostgreSQL y decidir ciclo de vida local de auditoría.
- Exponer `memory.search` a Eve o mantenerlo solo como capacidad interna.
- Incorporar autenticación, canal humano de approvals, sandbox, delegación, integraciones o despliegue.

## 13. Validación y cambios

- **Pruebas/typecheck/build/evals:** no ejecutados. La solicitud fue una auditoría de inspección; no se afirma ningún resultado de ejecución.
- **Git:** no ejecutado, conforme a la restricción.
- **Archivos fuente/configuración:** sin cambios.
- **Único archivo nuevo:** `docs/engineering/STANDARD_AUDIT.md` (y los directorios necesarios para ubicarlo).
- **Spike, README maestro y proyecto Python antiguo:** no modificados.

## 14. Recomendación

**Siguiente task recomendado: cierre de deuda de documentación y decisión sobre el árbol web duplicado**, con alcance acotado. En paralelo, preparar una decisión explícita de composition root seguro antes de intentar que las tools funcionen fuera de eval. No se recomienda reorganizar el core ni crear slots Eve adicionales.
