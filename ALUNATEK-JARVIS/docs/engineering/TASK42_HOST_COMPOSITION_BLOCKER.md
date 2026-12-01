# TASK 42 — Bloqueo de activación segura del Tool Gateway

**Proyecto:** ALUNATEK-JARVIS  
**Fecha:** 1 de diciembre de 2026  
**Resultado:** no se activó el Gateway en runtime normal. La composición disponible no puede habilitarse de forma segura con las fuentes de identidad y tenant actualmente configuradas.

## Causa confirmada

`src/tools/application.ts` crea un Gateway compartido y usa un engine vacío de reserva. `configureApplicationToolGateway(...)` permite inyectar contexto, Authorization Engine, audit sink y servicios, pero la búsqueda en los entrypoints de `agent/`, `apps/web/` y `src/` no encontró un composition root que lo invoque. La única configuración encontrada está en `tests/unit/knowledge.test.ts`; el camino de eval establece contexto/política sintéticos dentro del proceso de evaluación.

Sin host config, el contexto de runtime normal es `null`, la política es deny-all y las tools son denegadas. Esta conducta es el default-deny esperado; no existe un bug en el que una tool se autorice accidentalmente.

## Fuente de identidad disponible y límite

Las tools de Eve reciben `ToolContext`, que contiene `session.auth.current`. Eve 1.5.0 documenta ese valor como el resultado de la autenticación de la ruta/canal. En el canal actual:

- `localDev()` genera el caller reservado `local-dev` como stand-in y solo acepta tráfico de su servidor local de desarrollo.
- `vercelOidc()` verifica tokens OIDC de Vercel; ciertos callers externos pueden incluir subject y atributos.
- `placeholderAuth()` deniega solicitudes de navegador en producción hasta que se configure un autenticador de aplicación.

Esa sesión puede probar el caller autenticado, pero no define por sí sola un tenant JARVIS, su asignación de roles, su política RBAC/ABAC ni una política de autorización de negocio. No hay proveedor real de identidad/tenant en el proyecto. PostgreSQL tampoco está conectado para dar acceso operativo a auditoría durable, approvals o Knowledge.

El fixture JARVIS `tests/support/synthetic-dev-context.ts` está protegido para uso de pruebas/evals y rechaza marcadores de producción. Reutilizarlo para habilitar el chat normal contradiría ese límite. Transformar automáticamente el caller `local-dev` en un usuario/tenant con permisos también inventaría una asignación de autoridad no aprobada. Derivar tenant o permisos del prompt, de argumentos de tool o de atributos sin validar sería inseguro.

## Por qué no se añadió una composición parcial

Un wrapper que solo llamara `configureApplicationToolGateway` con identidad nula, política vacía o audit en memoria dejaría las tools denegadas y no cumpliría la activación solicitada. Un wrapper que generara principal, tenant o permisos para que las tools funcionen sería un bypass de las reglas de identidad y autorización.

No se modificó el Gateway para aceptar una identidad proveniente del modelo, ni se añadió una política permissive de desarrollo. Las tools actuales permanecen detrás de Registry, validación, autorización, scope, audit y el manejo de approvals implementados.

## Estado de las tools

- `system.status.read`: registrada y de solo lectura; no obtiene una identidad JARVIS normal fuera de eval, por lo que el Gateway la deniega.
- `knowledge.search`: registrada y expuesta por adapter Eve; además requiere contexto y policy válidos y un `KnowledgeService` conectado a PostgreSQL, que no está configurado en el arranque actual.
- `memory.search`: registrada dentro del Gateway, pero no tiene adapter en `agent/tools/`; no es visible al runtime de Eve.
- No se descubrió otra vía de ejecución directa de handlers desde los adapters Eve.

## Información requerida para continuar

Antes de implementar el composition root, el proyecto necesita una decisión/configuración aprobada que proporcione:

1. **Autenticador de aplicación** para identificar al usuario real del navegador/runtime; en el entorno local se debe decidir expresamente si el caller restringido `localDev()` puede recibir acceso a una capacidad limitada.
2. **Resolución tenant confiable** desde claims autenticados o una fuente de asignación host-side. El tenant no puede inferirse del texto de usuario ni establecerse de forma universal sin una decisión de tenancy.
3. **Política RBAC/ABAC** host-side que asigne roles y techos al principal y al agente, con permisos explícitos y reglas por scope/recurso.
4. **Modo y límites de auditoría**: seleccionar un sink durable y verificar PostgreSQL/migraciones antes de considerar audit de producción. El buffer en memoria de eval no sustituye auditoría durable.
5. **Configuración de Knowledge** si se quiere que `knowledge.search` sea funcional: DB y migraciones, KnowledgeService, identidad, policy y audit compatibles.

Una opción de desarrollo local con `localDev()` puede ser viable para una capacidad de bajo riesgo si el propietario del proyecto aprueba qué representa ese caller, qué tenant aislado usa y qué permisos limitados recibe. Esa decisión no se implementó aquí. Producción continuará denegando mientras no exista un autenticador y mapping de tenant/policy confiables.

## Validaciones de esta revisión

- Confirmada versión `eve@1.5.0` desde dependencias instaladas.
- Leídos el informe `docs/engineering/STANDARD_AUDIT.md`, contratos Identity/Authorization, Registry/Gateway, composición de aplicación, adapters Eve, canal y eval setup.
- Confirmado por búsqueda de referencias que no hay llamada de host a `configureApplicationToolGateway` fuera de pruebas.
- Revisada la documentación local de Eve sobre `ToolContext.session.auth.current`, route auth, `localDev()`, `vercelOidc()` y `placeholderAuth()`.
- Typecheck: `npm run typecheck` — correcto.
- Unit tests: `npm test` — 125 passed, 0 failed. Incluyen casos de default-deny, contexto inválido, RBAC/ABAC, aprobación y auditoría; no validan un host runtime integrado.
- Evals: `npm run eval` — 1 eval aprobada, 3 gates aprobados. Eve emitió una advertencia de Workflow SDK: falta declarar `queueAuthMode` para proteger la ruta de workflow; es una advertencia preexistente y no se cambió en esta tarea.
- Build Eve: `npm run build` — correcto. Eve advierte que no hay sandbox provider configurado para este build; no se habilitó sandbox.
- Build Web: no ejecutado, porque no se modificó la aplicación web.
- Escaneo de patrones comunes de claves/tokens en código, documentación y configuración (excluyendo env operativos y dependencias): cero coincidencias. No es una garantía general de ausencia de secretos.
- No se leyó ni modificó `.env`.
- No se cambiaron código, configuración, dependencias, migraciones, README ni pruebas. El build generó artefactos locales ignorados en `.eve/` y `.output/`.
- No hay una suite de integración host-runtime en los scripts inspeccionados. No se hizo llamada real a Gemini ni prueba de una tool desde una conversación normal.

## Recomendación

Siguiente decisión: aprobar una fuente de autenticación y mapping tenant/policy para el entorno de desarrollo antes de activar tools. Después se puede crear un composition root request-scoped que consuma el contexto autenticado de Eve y llame al Gateway existente. Hasta entonces, el comportamiento correcto es seguir denegando fuera de evals.
