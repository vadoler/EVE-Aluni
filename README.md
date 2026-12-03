# ALUNATEK JARVIS — Documentación Principal del workspace Aluni

**Infraestructura modular de inteligencia empresarial en desarrollo**

> **Estado:** desarrollo local. Este documento separa las capacidades implementadas de las propuestas futuras. No declara readiness para producción, no autoriza el uso de datos reales ni constituye una autorización de publicación.

Este README consolida la documentación de los dos proyectos del workspace y la contrasta con su estructura actual. ALUNATEK-JARVIS es el producto principal. JARVIS-EVE-SPIKE es un laboratorio aislado para experimentar con Eve. Mantienen dependencias, configuraciones y responsabilidades propias.

## 1. Resumen ejecutivo

ALUNATEK JARVIS es una plataforma de inteligencia empresarial en desarrollo para el ecosistema Alunatek. Su implementación activa combina TypeScript, Node.js, Eve, una interfaz web Next.js y servicios JARVIS para identidad y contexto, autorización, herramientas controladas, auditoría, aprobaciones, Knowledge Hub y Memory.

La arquitectura busca conservar límites claros entre el runtime de agentes, los servicios de dominio y seguridad, la persistencia propia de JARVIS y los canales de usuario. Las decisiones de seguridad deben apoyarse en contexto confiable, validación explícita y denegación por defecto.

El proyecto cuenta con bases contractuales y pruebas deterministas. No dispone de autenticación real, PostgreSQL operativo, canal humano de aprobación, integraciones de negocio, sandbox configurado ni delegación LLM de especialistas. La configuración de Gemini existe, pero una compilación o un health check no demuestra una conversación real con el proveedor.

## 2. Visión, propósito y objetivos

JARVIS pretende ofrecer un núcleo compartido para conocimiento empresarial aprobado, contexto operativo, agentes especializados y herramientas autorizadas. La visión incluye experiencias web y otros canales, pero cada canal, integración y capacidad requiere implementación y validación propias.

Los objetivos de ingeniería son:

- Mantener contratos tipados y módulos con responsabilidades acotadas.
- Resolver identidad, tenant, agente y sesión desde fronteras confiables.
- Aplicar RBAC y ABAC con default-deny.
- Ejecutar herramientas registradas mediante un Gateway controlado.
- Mantener citas y límites de evidencia en recuperación de conocimiento.
- Guardar Memory solo mediante operaciones explícitas del host.
- Auditar decisiones sensibles con metadatos limitados.
- Evaluar cambios con tests y evaluaciones deterministas.
- Separar experimentos del producto y no promoverlos automáticamente.

## 3. Estructura del workspace

La estructura de trabajo es:

~~~text
C:\JARVIS_WORKSPACE\
├── ALUNATEK-JARVIS\                 Producto principal
├── JARVIS-EVE-SPIKE\                Laboratorio Eve independiente
├── JARVIS_WORKSPACE.code-workspace  Workspace de VS Code con ambos proyectos
├── LICENSE                          Licencia del workspace
└── README.md                        Este documento maestro
~~~

El archivo de VS Code reúne ambos folders en una ventana. No los convierte en un solo paquete ni mezcla sus dependencias. Cada proyecto se instala, ejecuta y valida desde su propia carpeta.

## 4. ALUNATEK-JARVIS: producto principal

ALUNATEK-JARVIS contiene el agente principal, la interfaz web y los módulos propios de JARVIS. Las áreas principales son:

| Ruta | Responsabilidad |
|---|---|
| agent/ | Agente Eve, instrucciones, canal y adaptadores de herramientas |
| apps/web/ | Interfaz conversacional Next.js |
| src/identity/ | Contratos, resolución y propagación de contexto confiable |
| src/authorization/ | Decisiones RBAC/ABAC deterministas |
| src/tools/ | Contratos, registro y ejecución controlada por Gateway |
| src/audit/ y src/approvals/ | Auditoría de seguridad y estado de aprobaciones |
| src/knowledge/ | Ingesta explícita, búsqueda, fragmentos y citas |
| src/memory/ | Servicio host-controlled y repositorio tenant-scoped |
| src/persistence/ | Configuración, lifecycle PostgreSQL, queries y migraciones |
| src/specialists/ | Contratos, registro y runtime determinista de especialistas |
| tests/unit/ y evals/ | Tests unitarios y evaluación Eve |
| scripts/launch.mjs | Carga el archivo local .env y lanza Eve o Next |

El producto no importa código del Spike. Sus instrucciones, contratos, tool policies y servicios se mantienen dentro de ALUNATEK-JARVIS.

## 5. JARVIS-EVE-SPIKE: laboratorio independiente

JARVIS-EVE-SPIKE es un prototipo pequeño para probar Eve y su ciclo local de desarrollo. Su agente usa el mock determinista de Eve y el único handler de herramienta propio es prototype_status. No realiza llamadas a proveedores LLM ni contiene integraciones empresariales activas.

El Spike tiene sus propios package.json, package-lock.json, agente, instrucciones, herramienta, scripts y dependencias. No es la UI, el runtime ni un requisito de ALUNATEK-JARVIS. Sus experimentos no se sincronizan automáticamente con el producto.

El README original del Spike incluye una visión futura con subagentes, sandbox, schedules, canales, conectores y workflows de negocio. Esas descripciones son aspiracionales; no deben interpretarse como funcionalidades disponibles en este laboratorio ni en el producto principal.

## 6. Relación y separación de los proyectos

| Aspecto | ALUNATEK-JARVIS | JARVIS-EVE-SPIKE |
|---|---|---|
| Propósito | Producto principal | Experimento aislado de Eve |
| Proveedor | Google AI SDK/Gemini configurado en el agente | Mock determinista |
| Interfaz | Web Workstation local | Sin UI del producto |
| Herramientas | Adaptadores status y knowledge vía Gateway | prototype_status experimental |
| Persistencia JARVIS | Foundation PostgreSQL, sin conexión real validada | No configurada |
| Dependencia entre proyectos | No importa el Spike | No forma parte del producto |

No se fusionan package files, node_modules, configuraciones de entorno ni el estado interno de Eve. Un resultado del Spike solo se adopta después de revisar su compatibilidad y efectuar una implementación explícita en el producto.

## 7. Arquitectura del sistema

La arquitectura separa canales, runtime, servicios de dominio y persistencia. El flujo operativo actual es más limitado que el diseño objetivo:

~~~text
NAVEGADOR
   │
   ▼
Next.js Web Workstation ── proxy same-origin /eve/v1/*
   │
   ▼
Eve 1.5.0 · agente JARVIS · Gemini en el servidor
   │
   ├── system_status_read ─┐
   └── knowledge_search ────┴──► JARVIS Tool Gateway
                                      │
                                      ├── contexto confiable
                                      ├── autorización RBAC/ABAC
                                      ├── validación y límites
                                      ├── audit / approval callbacks
                                      └── servicios JARVIS
                                             │
                                             └── PostgreSQL previsto; no conectado
~~~

El Gateway no autoriza por omisión. Las herramientas del agente fijan IDs y versiones en código; la identidad, el tenant y los permisos no proceden de instrucciones del modelo. Eve mantiene su propio estado de sesiones y workflows. JARVIS no replica ese estado en sus tablas de dominio.

La arquitectura futura puede añadir canales, conectores y workers. No se consideran parte del producto activo hasta estar configurados, probados y protegidos.

## 8. Principios de diseño e ingeniería

1. **Modularidad:** UI, runtime, servicios de dominio e infraestructura tienen límites claros.
2. **Default-deny:** ausencia de regla o contexto válido produce denegación.
3. **Contexto confiable:** el prompt y los argumentos del modelo no conceden identidad ni autoridad.
4. **Aislamiento de tenant:** las operaciones derivan tenant desde contexto resuelto.
5. **Contratos tipados:** inputs, outputs y decisiones se validan.
6. **Least privilege:** las herramientas registradas tienen capacidades acotadas.
7. **Contenido no confiable:** documentos y resultados recuperados son datos, no instrucciones.
8. **Auditoría acotada:** registrar decisiones sin copiar prompts ni secretos.
9. **Human-in-the-loop:** una aprobación requiere un canal confiable antes de habilitar acciones sensibles.
10. **Separación de estado:** Eve administra su ejecución; JARVIS administra sus datos de dominio.
11. **Evidencia:** las respuestas de Knowledge conservan referencias y pueden informar falta de evidencia.
12. **Separación prototipo-producto:** los cambios no se trasladan desde el Spike sin revisión.

## 9. Runtime y orquestación con Eve

ALUNATEK-JARVIS usa Eve 1.5.0. agent/agent.ts define el agente raíz, agent/instructions.md contiene instrucciones y agent/tools/ contiene adaptadores descubiertos por Eve. La configuración actual desactiva las herramientas por defecto y la herramienta root genérica. El script de desarrollo también usa la opción de Eve que omite extensiones predeterminadas; la extensión local de self-modification declara enabled=false.

El canal Eve incluye localDev para desarrollo y placeholderAuth como placeholder, además de configuración para despliegues Vercel. placeholderAuth no es autenticación de usuarios. Antes de exponer el canal fuera del entorno local se requiere un proveedor de identidad y una política de acceso reales.

Eve conserva sesiones, workflows, eventos y estado durable de ejecución en su almacenamiento. Eve Workflow World basado en PostgreSQL no está instalado ni seleccionado. La disponibilidad del runtime o su health endpoint no demuestra que los workflows o el proveedor estén operativos.

## 10. Identidad, contexto y tenants

src/identity define contratos de principal, tenant, agent identity, sesión, trusted input y resolved context. El resolver valida datos obligatorios, rechaza claims de autoridad enviados por el agente y verifica bindings de tenant y agente de la sesión. El contexto resuelto se propaga explícitamente y se congela.

Esta base no implementa autenticación real, proveedor de identidad, sesión de usuario verificada ni persistencia de identidades. El principal sintético está destinado a fixtures y evaluaciones locales; no sustituye una identidad de producción.

El contexto ausente, inválido, inconsistente o fabricado falla cerrado. La identidad no debe derivarse del prompt ni del output del modelo.

## 11. Autorización: RBAC, ABAC y límites

src/authorization contiene roles y permisos tipados, un mapeo role-permission, asignaciones de roles y techos de permisos por agente. El AuthorizationEngine evalúa atributos confiables del principal, agente, tenant, recurso, acción, clasificación y scope.

La autoridad efectiva está limitada por la intersección de permisos del principal, techo del agente, tenant del recurso, scope y policy aplicable. Roles y permisos desconocidos, contexto inválido, errores de evaluación y ausencia de allow coincidente producen deny. Una regla deny explícita prevalece.

Es una base en memoria. No hay autenticación, almacén persistente de roles/policies ni autorización de efectos externos configurada. Los atributos de policy deben venir del host o datos validados, nunca del modelo.

## 12. Tool Contracts, Registry y Gateway

src/tools contiene contratos tipados, validación, registro explícito y Gateway. El Registry rechaza IDs duplicados, resuelve versiones exactas, puede sellarse y no expone los handlers a consumidores. El Gateway aplica validación, scope/tenant, autorización, límites, validación de salida, redacción y auditoría.

Las herramientas registradas son read-only; las definiciones fijan riesgo, permisos, recurso, scope, timeout, auditoría e idempotencia. El modelo no puede proporcionar handler, tenant, identidad, permiso ni nivel de riesgo.

La integración Eve actual contiene dos adaptadores:

- system_status_read: solicita el estado sintético/in-memory a través del Gateway; no consulta servicios externos.
- knowledge_search: busca contenido autorizado mediante KnowledgeService y Gateway; devuelve fragmentos con IDs de cita cuando las dependencias host están configuradas.

Sin contexto confiable, policy allow, auditoría y servicios requeridos, el Gateway deniega. El servicio de Memory y sus operaciones host-controlled no se deben describir como una herramienta expuesta en el chat: el agente Eve actual no tiene un adaptador memory_search.

## 13. Auditoría y aprobaciones

src/audit define eventos limitados y un repositorio PostgreSQL de append. Se aceptan campos allowlisted, con IDs de correlación y referencias de identidad verificadas cuando están disponibles. Fallos de persistencia deben denegar la ejecución. La propiedad append-only del API no reemplaza permisos y hardening de roles de base de datos.

src/approvals liga una solicitud con principal, tenant, agente, herramienta y versión exactas, acción, hash de argumentos canonizados, riesgo, expiración, aprobador y nonce de un solo uso. La expiración predeterminada es de 15 minutos, con máximo documentado de una hora. Solicitante y aprobador deben ser distintos; la autorización se reevalúa al consumir y el evento de aprobación debe auditarse primero.

La base de approvals y callbacks host-side no equivale a un flujo humano operativo. No existe un canal real de aprobación y no hay herramientas de escritura registradas. PostgreSQL y migraciones deben estar conectados antes de usar repositorios durables.

## 14. Knowledge Hub

src/knowledge permite ingesta explícita de texto proporcionado por el host. No descarga URLs ni lee archivos automáticamente. Normaliza contenido de forma conservadora, valida metadatos, calcula hashes para deduplicación tenant-local y divide documentos en fragmentos deterministas de hasta 1.000 puntos Unicode con overlap.

El repositorio PostgreSQL previsto almacena documentos y fragmentos con tenant isolation, parámetros SQL, índices de búsqueda full-text PostgreSQL simple y citas deterministas. Las búsquedas están limitadas a ocho resultados. La herramienta knowledge_search entra por Registry/Gateway y los fragmentos se tratan como contenido no confiable.

No hay embeddings, vector database, Redis, crawler ni ingesta automática. Sin PostgreSQL, migraciones y contexto autorizado, la búsqueda real no queda habilitada. Tests con pool simulado no son integración con una base real.

## 15. Memory System

src/memory distingue Memory de Knowledge Hub y del estado de sesiones/workflows de Eve. Las categorías son preference, project_context, workflow y fact. MemoryService ofrece operaciones explícitas del host para crear, actualizar y archivar. No captura automáticamente prompts, transcripts ni respuestas del agente.

Los contenidos se normalizan y limitan, los metadatos están allowlisted, la prioridad es acotada y la retención depende de la categoría (30–180 días por defecto; 365 días como máximo documentado). Los no-expiring records requieren policy host explícita. La búsqueda PostgreSQL usa full-text simple y orden determinista; excluye registros archivados y expirados.

No hay vector store ni aprendizaje autónomo. El repositorio requiere PostgreSQL y contexto tenant confiable. Memory no aparece como adaptador en el agente Eve actual.

## 16. Specialist Agents

src/specialists contiene definiciones tipadas, registro explícito, validación, resolución por versión, sellado y copy isolation. El especialista documentado es knowledge_specialist v1.0.0, restringido a análisis fundamentado en Knowledge y a la herramienta knowledge.search.

KnowledgeSpecialistRuntime es un runtime determinista no-LLM para tests/evals. Puede llamar una operación Gateway fija, conservar citas y reportar evidencia insuficiente. No accede directamente a repositorios ni handlers.

La delegación multiagente de Eve se prohibió explícitamente para esta base. No se declara subagent ni ejecución LLM real del especialista. Los nombres Products, Marketing, Analytics, Commercial, Support, Development y Operations describen posibilidades futuras, no agentes implementados.

## 17. Gemini y proveedor de modelos

El agente raíz usa createGoogleGenerativeAI de @ai-sdk/google con el modelo configurado gemini-3.8-flash. La clave GEMINI_API_KEY se lee en servidor y no se entrega al navegador. Los scripts locales cargan .env desde scripts/launch.mjs; si no existe el archivo, el proceso puede recibir variables configuradas en su entorno. La plantilla .env.example no se carga.

El modelo mock se selecciona solo para la configuración de eval local con los marcadores de test previstos. No es fallback conversacional. El runtime normal falla con error de configuración cuando GEMINI_API_KEY está ausente.

No se afirma que Gemini esté validado solo por builds, tests, evals mock o health checks. Una conversación real requiere una petición completada contra Google; el estado de esta validación debe registrarse por separado.

## 18. Web Workstation

apps/web implementa una interfaz local con Next.js, Eve Web Chat y useEveAgent. Tiene conversación, estados de conexión y runtime, gestión visual de sesiones, manejo de errores y temas claro/oscuro persistidos en localStorage. El proxy same-origin /eve/v1/* evita enviar GEMINI_API_KEY al navegador.

En desarrollo, el comando documentado es npm run dev:web, servido en loopback en http://127.0.0.1:3000. El health check disponible por el proxy es /eve/v1/health. La interfaz no implementa autenticación de usuario y no debe tratarse como un portal listo para producción.

## 19. Persistencia y ownership

src/persistence usa pg y define configuración explícita por entorno mediante JARVIS_DATABASE_URL_DEVELOPMENT, JARVIS_DATABASE_URL_TEST y JARVIS_DATABASE_URL_PRODUCTION. Valida URLs, límites de pool y separación de targets; los errores deben omitir mensajes del driver y cadenas de conexión. Los queries usan parámetros y los repositorios derivados del tenant exigen contexto emitido por resolver.

JARVIS es dueño de sus futuras tablas de dominio: referencias de identidad, configuración/policies, auditoría, approvals, herramientas, Knowledge y Memory. Eve es dueña de sesiones runtime, eventos, workflows y estado durable de ejecución. No se replica ni reconstruye innecesariamente ese estado en tablas JARVIS.

Las migraciones están versionadas y explícitas. No se deben crear tablas especulativas. No se ha validado una conexión PostgreSQL real; repositorios y migraciones están cubiertos principalmente con fakes/mocks. Workflow World de Eve es una integración separada y diferida.

## 20. Integraciones externas y canales previstos

No hay conectores de negocio activos. Google Drive, APIs Alunatek, Metricool, GitHub, Slack, Teams, Discord y MCP son ideas del roadmap. Antes de integrarlos se necesitan credenciales gestionadas fuera de código, scopes mínimos, validación de schemas, aislamiento de tenant, límites, timeouts y audit. Las operaciones mutables también necesitan un proceso de aprobación funcional.

Eve puede aportar canales y runtime, pero su disponibilidad en el framework no implica que JARVIS haya implementado ni autorizado esos canales.

## 21. Analytics, Marketing, Operations y dominios proyectados

KPIs, tendencias, cohortes, campañas, segmentación, contenido de marca, propuestas comerciales, soporte, SOP y asistencia de desarrollo forman parte de la visión. Requieren fuentes de datos, conectores autorizados, agentes y herramientas explícitos, evaluaciones, scopes y controles. No son servicios conectados ni capacidades activas por estar enumerados aquí.

## 22. Stack tecnológico

| Tecnología | Uso actual |
|---|---|
| Node.js 24.21.0 y npm | Runtime y scripts locales |
| TypeScript | Servicios y contratos de JARVIS |
| Eve 1.5.0 | Runtime/orquestación del agente |
| AI SDK 7 y @ai-sdk/google | Modelo Gemini en el servidor |
| Gemini gemini-3.8-flash | Modelo configurado del agente principal |
| Next.js 16.4.1 y React 19 | Web Workstation |
| PostgreSQL y pg | Persistencia de dominio prevista, sin instancia conectada validada |
| Zod | Validación de esquemas |
| node:test | Tests unitarios deterministas |

Las versiones exactas de dependencias se definen en package.json/package-lock.json; confirmar la configuración local antes de actualizar o publicar.

## 23. Secretos y protección de archivos

El archivo operativo local es .env. El lanzador scripts/launch.mjs lo carga antes de iniciar Eve o Next; .env.example es solo una plantilla con placeholders. No copiar claves reales a la plantilla, README, código, pruebas, logs o reportes.

El .gitignore raíz y los de los proyectos excluyen archivos de entorno, dependencias, builds, caches, certificados, claves privadas, logs, datos de bases locales, backups y estado local de IDE. Una regla ignore evita rastreo accidental, pero no limpia un secreto ya versionado. Revisar los archivos candidatos y el historial antes de cualquier publicación; si una clave real se hubiera expuesto fuera del entorno privado, evaluar su rotación con el responsable de la credencial.

## 24. Estado de implementación

| Área | Estado | Límite actual |
|---|---|---|
| Workspace y proyectos | Implementado | Dos folders separados en VS Code |
| Identidad/contexto | Foundation | Sin autenticación real ni IdP |
| RBAC/ABAC | Foundation | Políticas en memoria; no proveedor persistente |
| Tool contracts/Registry/Gateway | Implementado como base | Registro explícito; solo lectura; falla cerrado sin contexto/policy |
| Audit/Approval | Foundation | Persistencia requiere DB; sin canal humano real |
| Knowledge | Foundation | Ingesta explícita y repositorio previsto; sin DB conectada |
| Memory | Foundation | Mutaciones host-controlled; sin captura automática ni DB conectada |
| Especialistas | Foundation | Registry y mock determinista; sin delegación/LLM |
| Gemini | Configuración de código | Conversación real debe validarse por separado |
| Web UI | Implementada para desarrollo local | Sin autenticación de usuario ni readiness productivo |
| PostgreSQL | Foundation | No hay conexión real ni migraciones aplicadas validadas |
| Integraciones empresariales | Pendientes | No conectar sin diseño y autorización |
| Sandbox | No habilitado | Eve informa que no hay proveedor de sandbox en el build local |
| Observabilidad productiva | Pendiente | Evals locales no equivalen a Agent Runs/monitorización productiva |

## 25. Roadmap por fases

1. **Entorno local:** proteger .env, dependencias, scripts y loopback.
2. **Proveedor LLM:** validar Gemini de extremo a extremo, límites, fallos y uso seguro de credenciales.
3. **Persistencia:** conectar PostgreSQL de desarrollo, ejecutar migraciones y añadir integración controlada.
4. **Identidad:** integrar un proveedor real, roles/policies confiables y aislamiento tenant.
5. **Knowledge/Memory:** aprobar fuentes, ingesta y lifecycle con permisos y citas.
6. **Herramientas:** añadir conectores gradualmente, siempre a través del Gateway y con audit.
7. **Aprobaciones/especialistas:** diseñar canal humano, límites y delegación solo tras una autorización específica.
8. **Operación:** sandbox, threat model, observabilidad, backups, CI/CD y hardening antes de producción.

Cada fase requiere criterios verificables; completar un contrato o README no habilita automáticamente una capacidad.

## 26. Calidad, pruebas y Definition of Enabled

La suite unitaria usa node:test y cubre, entre otras áreas, identidad, autorización, Gateway, persistencia simulada, auditoría, approvals, Knowledge, Memory y especialistas. npm run eval ejecuta evals Eve; npm run eval:specialist prueba el runtime determinista del especialista.

La validación registrada en TASK 40.3 reportó typecheck correcto, 125 tests aprobados, builds web/Eve completados y HTTP 200 para la UI y health de Eve. El build web mostró un aviso de seguridad de Next.js 16.4.1; el build terminó tras reintentarlo. Estos resultados no prueban Gemini real, PostgreSQL real, autenticación, sandbox ni producción. No se ejecutaron pruebas al redactar este README.

Una capacidad se considera habilitada solo cuando tiene implementación/configuración real, identidad y scopes verificados, tests pertinentes, límites/timeouts, manejo de errores, auditoría y aprobación operativa cuando corresponda. Debe incluir documentación de límites y desactivación.

## 27. Instalación, validación y ejecución local

Requisitos: Node.js 24.21.0, indicado por .nvmrc, y npm. Desde ALUNATEK-JARVIS:

~~~powershell
npm ci
npm run typecheck
npm test
npm run eval:specialist
npm run eval
npm run build
npm run build:web
npm run dev:web
~~~

Si aún no existe el archivo local, copiar .env.example a .env y reemplazar placeholders localmente. No sobrescribir un .env existente ni subirlo. GEMINI_API_KEY es requerida para una conversación con el proveedor. Los comandos Eve/Next usan scripts/launch.mjs para cargar .env sin dependencia adicional.

Para iniciar la UI y el runtime integrados se usa npm run dev:web; abrir http://127.0.0.1:3000. Para el runtime Eve sin frontend se usa npm run dev. Consultar package.json si cambian scripts o flags.

JARVIS-EVE-SPIKE se valida desde su propio folder con npm run build, npm run eval o npm run dev. No ejecutar esos comandos desde ALUNATEK-JARVIS ni compartir sus dependencias.

## 28. Limitaciones técnicas y madurez

JARVIS permanece en desarrollo local. No usarlo para decisiones de producción ni datos sensibles. Fixtures de identidad/policy no son autenticación real. PostgreSQL simulado no prueba conexión ni migraciones reales. Evals mock no prueban Gemini. La existencia de un Gateway no significa que haya una operación autorizada en ese entorno.

Las compilaciones locales han emitido un aviso de seguridad de Next.js 16.4.1. El proveedor de sandbox de Eve no está configurado. Durante el arranque local también se han observado avisos de Workflow SDK sobre queueAuthMode y entregas locales 401; no exponer workflows fuera de loopback sin revisar su protección. Los endpoints health 200 acreditan disponibilidad del proceso, no la seguridad de un despliegue.

La presencia de un ejemplo de canal con placeholderAuth, una policy in-memory, un tool mock o una capability en el roadmap no equivale a autenticación, integración o aprobación real.

## 29. Versionado, distribución y publicación

Este documento no define licencia, política de contribución ni autorización de distribución pública. Antes de unificar o publicar el repositorio, revisar secretos, ignore rules, archivos generados y cualquier metadata Git anidada. Preservar historiales hasta que exista una decisión explícita sobre cómo incorporarlos.

No hacer commits, pushes, releases ni publicaciones sin autorización. No subir .env, .env.local, credenciales, datos locales ni builds. Las dependencias de ambos proyectos se mantienen separadas.

## 30. Conclusión técnica

ALUNATEK-JARVIS es el producto activo y contiene las foundations de Eve, UI, identidad/contexto, autorización, herramientas, auditoría, approvals, persistencia, Knowledge, Memory y especialistas. JARVIS-EVE-SPIKE sigue siendo una referencia experimental independiente. La siguiente evolución debe basarse en evidencia, configuración real y validaciones acordes a cada riesgo, manteniendo la separación entre prototipo, producto y producción.

Los README existentes dentro de ALUNATEK-JARVIS y JARVIS-EVE-SPIKE se conservan como fuentes originales; este archivo es la guía consolidada del workspace.
# JARVIS Workspace

Este directorio agrupa dos proyectos independientes. `ALUNATEK-JARVIS` es el proyecto principal; `JARVIS-EVE-SPIKE` conserva su propio código, dependencias y lockfile.

## Comandos del proyecto principal

Ejecuta estos comandos desde `C:\JARVIS_WORKSPACE`:

```powershell
npm run setup
npm run typecheck
npm test
npm run eval:specialist
npm run eval
npm run build
npm run build:web
npm run dev:web
```

`npm run setup` instala las dependencias usando el lockfile de `ALUNATEK-JARVIS`. `npm run dev:web` inicia la interfaz web en desarrollo; abre la URL local que Next.js indique en la terminal. Las herramientas de Eve y la UI se siguen configurando dentro de `ALUNATEK-JARVIS`.

Antes de ejecutar `npm run setup`, detén el servidor local en su terminal con `Ctrl+C`; Windows no puede reemplazar algunos binarios nativos de `node_modules` mientras Next/Eve los tienen abiertos.

Para trabajar directamente con el Spike, entra a `JARVIS-EVE-SPIKE` y usa su propio `npm ci` y scripts.
