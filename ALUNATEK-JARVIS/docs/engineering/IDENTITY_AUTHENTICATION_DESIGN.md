# Diseño de identidad y autenticación confiables para JARVIS y Eve

**Proyecto:** ALUNATEK-JARVIS  
**Fecha:** 1 de diciembre de 2026  
**Versión de Eve inspeccionada:** 1.5.0  
**Entrega:** investigación y diseño. No se modificó runtime ni se activaron tools.

## 1. Problema y decisión resumida

El Tool Gateway ya evalúa contexto con RBAC/ABAC, valida tenant/scope y puede exigir audit y approval. Falta unir una autenticación de caller con una identidad interna JARVIS, un tenant y una policy confiables. configureApplicationToolGateway existe, pero no tiene un composition root de aplicación; fuera de evals el contexto no está configurado y la policy de reserva niega.

**Recomendación:** usar Eve como frontera de autenticación HTTP y transporte del caller autenticado, pero usar un proveedor real de identidad para usuarios (OIDC/Auth.js/Clerk u otro estándar aprobado). Un adaptador de Host debe traducir el resultado verificado de Eve a principal JARVIS, resolver membresía tenant y policy en fuentes controladas por el Host, y construir un contexto nuevo mediante resolveIdentityContext para cada llamada a tool. La autorización sigue siendo exclusiva de JARVIS.

vercelOidc() sirve para autenticación de llamadas Vercel entre servicios y para ciertos tokens de usuario configurados; por sí solo no es un proveedor general de login ni determina roles o tenant. localDev() es una identidad stand-in limitada al entorno Eve local. No debe representar a una persona ni autorizar datos tenant. En este momento no se habilita acceso local: sin autenticador/policy de aplicación, el Gateway sigue en default-deny.

## 2. Estado actual del proyecto

- agent/channels/eve.ts configura vercelOidc(), localDev() y placeholderAuth(). No existe autenticador de aplicación (Auth.js, Clerk, OIDC propio u otro) en el proyecto.
- Eve entrega ToolContext.session.auth.current; los adapters actuales agent/tools/*.ts usan abortSignal, pero no pasan el caller a un servicio de identidad JARVIS.
- El canal no configura claims de tenant JARVIS ni una relación de membresía.
- src/identity/contracts.ts define principal, tenant, agente y sesión. resolveIdentityContext valida presencia, formato y consistencia, pero no autentica por sí mismo al caller ni consulta membresías.
- El resolver marca los objetos resueltos con identidad de proceso (WeakSet). Un contexto serializado o fabricado fuera de ese resolver no es válido para propagateIdentityContext; la composición debe resolverlo en el Host confiable y usarlo en ese proceso.
- AuthorizationPolicy es una estructura tipada estática suministrada al AuthorizationEngine; no hay un repositorio/servicio de resolución de policies por usuario/tenant en el runtime.
- src/tools/application.ts crea Registry/Gateway una vez y ofrece configureApplicationToolGateway. La configuración usa un contextProvider global sin argumento por invocación. No debe cargarse la identidad actual mutando esa configuración global en cada request: podría cruzar contextos entre ejecuciones concurrentes.
- createPostgresSecurityServices compone audit y approval si recibe una base conectada, pero no arranca la base, ejecuta migraciones ni determina quién pertenece a qué tenant.
- La suite cubre unitariamente resolver, RBAC/ABAC, tenant mismatch, denegaciones, Gateway, audit y approvals. La eval instala identidad/policy sintéticas solo para el proceso de evaluación.
- La configuración actual no tiene autenticación de usuario real, mapeo tenant, policy de runtime normal, PostgreSQL operativo ni canal humano de aprobación. Por tanto, esos servicios no pueden habilitarse a partir del estado actual.

## 3. APIs y mecanismos de Eve verificados

Las APIs se contrastaron con las declaraciones TypeScript y documentación instaladas dentro de node_modules/eve de esta versión fijada.

### Auth de rutas (inbound)

- eveChannel({ auth }) configura el control de acceso de rutas HTTP de Eve antes de ejecutar el modelo.
- AuthFn es una función de request que devuelve SessionAuthContext, null/undefined para dejar que continúe el auth walk, o rechaza la solicitud mediante error.
- Helpers de Eve 1.5.0 presentes: localDev(), vercelOidc(), placeholderAuth(), none(), httpBasic(), jwtHmac(), jwtEcdsa(), oidc(), además de utilidades/verificadores para callbacks custom.
- Un callback custom puede comprobar una sesión autenticada de la aplicación y emitir SessionAuthContext. Eve autentica en el canal; no asigna permisos JARVIS ni memberships tenant.
- El contexto recibido por una tool es ToolContext, que extiende SessionContext. Incluye session.id, session.auth.current, session.auth.initiator y session.auth.steeredBy.
- SessionAuthContext incluye authenticator, principalId, principalType, issuer?, subject? y attributes. Son valores que entrega el autenticador del canal; JARVIS solo debe aceptarlos de autenticadores explícitamente confiables y mapearlos con reglas propias.
- auth.current representa al caller del turno actual; puede cambiar en una continuación. Debe resolverse por invocación. initiator es el creador original de la sesión, no necesariamente el caller actual.
- Eve no incorpora ACL de ownership para las sesiones durables: autenticación de ruta no significa que cualquier caller autenticado pueda continuar cualquier sesión. JARVIS/UI debe decidir y verificar ownership/tenant antes de mostrar o continuar sesiones.
- Hooks de Eve son callbacks del ciclo de ejecución; no sustituyen la autenticación de ruta ni verifican credenciales de usuario.
- ToolContext.getToken/requireAuth sirve para autorización saliente hacia servicios externos; no es identidad entrante ni el motor RBAC/ABAC de JARVIS.

### Semántica concreta de los helpers actuales

- localDev() solo acepta el servidor de desarrollo que Eve reconoce (por ejemplo, eve dev o vercel dev) y aplica límites de host/origin/localidad. Emite el caller stand-in local-dev. No es login de usuario, no identifica qué persona/proceso del host hizo la solicitud y no entrega un tenant JARVIS.
- placeholderAuth() es una barrera: no configura usuarios; rechaza solicitudes de navegador en producción hasta que se configure autenticación real.
- vercelOidc() valida tokens firmados por el issuer OIDC de Vercel. Puede aceptar llamadas de servicio del proyecto actual. La rama de usuario con external_sub requiere proyecto y entorno Vercel correspondientes y aporta subject/atributos de perfil; esos atributos no son una policy ni una membership tenant.
- oidc() verifica tokens de un issuer OIDC configurado. La integración aún debe fijar issuer/audience/claims y mapear el subject verificado a datos internos. Eve no crea automáticamente esos valores.
- none() permite tráfico anónimo explícitamente: no es adecuado para tools con tenant o datos privados.

Las mismas conclusiones aparecen en la guía oficial de [autenticación y protección de rutas de Eve](https://github.com/vercel/eve/blob/main/docs/guides/auth-and-route-protection.md), [canal Eve](https://github.com/vercel/eve/blob/main/docs/channels/eve.mdx) y [contexto de sesión](https://github.com/vercel/eve/blob/main/docs/guides/session-context.md). Para implementar contra el proyecto se debe preferir la copia instalada de Eve 1.5.0 sobre documentación de main, que puede avanzar.

## 4. Evaluación de alternativas

| Alternativa | Seguridad | Simplicidad y DX | Vercel/preview | Conclusión |
|---|---|---|---|---|
| **A. Caller localDev()** | Limita superficie a servidor de desarrollo local y caller stand-in, pero no distingue personas/procesos del mismo host ni asigna tenant. localhost/origin no es autenticación de usuario. Si se concede permiso a ese principal, todo caller que Eve admita como local-dev comparte esa autoridad. | Fácil de usar, sin proveedor ni credenciales. | No funciona como identidad de producción; Eve no lo acepta en eve start/deploy. | No usar para datos tenant ni permiso general. Opcionalmente se podría aprobar por separado un permiso local acotado para estado fijo no sensible, con opt-in explícito y policy fija. No activarlo en este diseño. |
| **B. Auth de Eve** | Eve verifica credenciales y entrega el caller a la tool. La verificación es confiable solo si el AuthFn/issuer elegido es confiable y está configurado correctamente. No resuelve membership tenant, roles o policy de JARVIS. | Punto natural de integración; evita middleware duplicado. | Eve proporciona helpers local, Vercel OIDC, OIDC/JWT y AuthFn. | Usarlo como frontera de transporte/auth y obtener cada caller de ToolContext.session.auth.current; complementarlo con una fuente de identidad/policy JARVIS. |
| **C. Proveedor externo de identidad** | OIDC estándar autentica usuarios en UI/preview/producción; debe verificar issuer, audience, firma, expiración y claims requeridos. El subject autenticado no concede permisos por sí solo. | Añade configuración operacional y flujo de login; delega credenciales/sesión/MFA al proveedor. | Buena migración entre entornos si se separan issuer/audience/tenant y allowlists. | Recomendado para humanos. Integrar mediante Eve oidc() o AuthFn que verifique sesión/tokens del provider; mantener mapping tenant/policy dentro de JARVIS. No elegir vendor ni instalarlo en esta tarea. |

### Recomendación principal

Adoptar **B + C**: Eve aplica autenticación de ruta usando un proveedor OIDC de aplicación aprobado; el Host JARVIS recibe identidad verificada de Eve y la traduce. vercelOidc() se conserva solo para flujos de servicio Vercel expresamente aprobados, no como identidad genérica de usuarios del chat.

### Caller local

local-dev puede servir como frontera de servidor para experimentar con Eve, pero no como usuario identificado. Para evitar privilegios automáticos:

- No habilitarlo por defecto en JARVIS.
- No convertir principalId=local-dev en rol operator ni tenant por convención.
- No aceptar roles, tenant o permiso desde headers arbitrarios ni del modelo.
- Si después se autoriza un acceso local excepcional, exigir opt-in host-side solo en development, comprobar que la ruta autenticó específicamente con localDev(), aislar el tenant y limitar la policy a una tool de lectura no sensible.
- Considerar que ese modo confía en la cuenta/host local. No distingue de forma fuerte procesos del mismo host que alcancen el endpoint; para esa garantía se requiere login de usuario vía el proveedor elegido.
- Desactivarlo en preview/producción y probar rechazo ante flags de producción.

Que Eve acepte un request local no autoriza por sí mismo una operación JARVIS.

## 5. Modelo de confianza propuesto

### Flujo

~~~mermaid
sequenceDiagram
    participant U as Usuario/Web UI
    participant I as IdP / sesión de aplicación
    participant E as AuthFn del canal Eve
    participant T as Eve ToolContext
    participant H as Host JARVIS
    participant R as Identity/Tenant resolver
    participant P as Policy source + AuthorizationEngine
    participant G as Registry + Tool Gateway
    participant D as Servicio/DB
    participant A as Audit/Approval

    U->>I: Login y sesión
    U->>E: Request a ruta Eve con credencial
    E->>I: Verificar sesión/token (issuer, audience, expiración)
    I-->>E: Subject autenticado + claims allowlisted
    E-->>T: SessionAuthContext del resultado de canal
    T->>H: Tool call + session.auth.current + session.id
    H->>R: Resolver principal interno, tenant membership y agente
    R-->>H: Contexto confiable validado
    H->>G: Request toolId/version/input + contexto de esta llamada
    G->>G: Registry, schema, tenant/scope, RBAC + ABAC
    G->>A: Audit de decisión; approval si el riesgo lo exige
    G->>D: Ejecutar handler solo tras allow
    D-->>G: Output
    G->>G: Validar/redactar output y auditar resultado
    G-->>T: Resultado tipado
~~~

### Atributos y autoridad

| Dato | Fuente autorizada | No aceptar desde |
|---|---|---|
| Issuer, subject y tipo de caller | SessionAuthContext producido por AuthFn verificada; allowlist de authenticator/issuer | Prompt, campos de tool, body arbitrario |
| Principal JARVIS | Mapping estable (authenticator, issuer, subject) → principalId en fuente host-side | Nombre/email mutable como ID |
| Tenant | Membership verificada en servicio/configuración JARVIS a partir del principal | Claim no validado, query, argumentos de tool, sessionId |
| Role/policy | Policy store o configuración host-side versionada y administrada | Role claim no validado, modelo, instrucciones, tool input |
| Agent | ID/versión fija de configuración Eve | Modelo |
| Session | ToolContext.session.id y auth.current de la invocación; verificar ownership según política de app | ID de sesión del prompt |
| Recurso, acción, riesgo y permiso requerido | ToolDefinition del Registry; resource tenant deriva del contexto JARVIS | LLM/tool input |

Perfil (nombre/correo) sirve para presentación, no para elegir tenant/permisos sin mapping explícito. Si el provider agrega claims de grupo/tenant, se valida issuer, audience, firma y contrato; aun así JARVIS decide si son autoritativos para esa asignación.

### Context y policy

1. El Host obtiene auth.current dentro del callback de tool; si es null, desconocido, de authenticator no permitido o issuer incorrecto, deniega.
2. Una IdentityResolver host-side valida subject y consulta la asignación principal–tenant.
3. El Host construye TrustedContextInput con principal/membership, tenant resuelto, agent ID/version fija y session ID/tenant/agent coherentes. Después llama resolveIdentityContext en el mismo proceso.
4. Un PolicyResolver obtiene policy válida para esa identidad/tenant desde configuración administrada. Los roles permanecen fuera de ResolvedIdentityContext; Authorization Engine aplica RBAC/ABAC en cada operación.
5. Desconocido, varios tenants sin selector autenticado/autorizado, conflictos o caída del resolver implican deny. Usar auth.current por tool call: un caller puede cambiar en una continuación.
6. La configuración de contexto debe ser request-scoped. No mutar configuración global por caller ni reutilizar contexto entre invocaciones concurrentes.
7. El adapter Eve fija tool ID/versión. El Gateway resuelve registry y valida inputs/outputs; no se crea handler alterno.
8. Audit debe estar disponible antes de ejecutar tools que lo exigen. Buffer en memoria sirve para eval, no para audit durable de producción.
9. Alto/critical requiere ApprovalService, aprobación de otro principal autorizado, ligada a acción/argumentos/tenant, consumo único y audit. Actualmente no hay canal humano.
10. El output vuelve al modelo solo tras validación/redacción. Knowledge/memory recuperados son datos no confiables, no policy.

## 6. Resolución de tenant y policy

### Tenant

Fuente preferida: mapping JARVIS principalId → memberships → tenantId, con estado activo. Puede residir en persistencia JARVIS cuando se conecte, o en configuración administrada de desarrollo al principio. La policy define si un usuario pertenece a varios tenants y cómo selecciona uno; el selector debe ser autenticado y validado contra membership, no un campo del modelo. No crear tenant automáticamente si no hay membership.

El contexto contiene un tenant por ejecución. Resolverlo al inicio de cada tool call o usar un snapshot verificable dentro del mismo turno; nunca heredar tenant solo por recordar el ID de sesión.

### Policy

La policy tiene identidad/versionado y asignación administrada a principal/tenant/agent. En primera fase puede ser pequeña, versionada en código/configuración host-side y revisada con cambios; AuthorizationEngine ya recibe AuthorizationPolicy. Antes de policy dinámica, definir quién la cambia, revisión/audit de cambios y cache. No inferir policy de Eve, IdP ni modelo.

Toda policy conserva denegación por defecto, deny explícito prioritario, intersección de permisos RBAC, techo de agente, tenant/scope y regla ABAC; no permite escalamiento ni delegación implícita y registra decisiones sin secretos.

## 7. Separación por entorno

| Entorno | Auth/caller | Tenant/policy | Tools |
|---|---|---|---|
| **Evals** | synthetic-dev-context y mock solo dentro del proceso de eval; markers de producción deshabilitan fixture. | Policy mínima del eval. No exportar fixture a runtime normal. | Tools deterministas para assertions; no representa login. |
| **Desarrollo local** | Preferido: issuer/cuenta de desarrollo real. localDev() es caller stand-in. | Membership de tenant dev y policy no productiva. Opt-in explícito si se aprueba modo status-only. | Deny hasta que identidad/policy existan. No tools tenant con localDev como usuario. |
| **Web UI local** | Backend Eve autentica el request; UI presenta/reenvía credencial de sesión real de desarrollo. Loopback no autentica al usuario. | Mapping de sesión autenticada a tenant/policy JARVIS. | Catálogo fijo y aprobado; cada call por Gateway. |
| **Preview** | OIDC/IdP con issuer/audience y allowlist de preview. No aceptar cualquier token/branch. | Tenant/policy/DB de preview; nunca secretos ni tenant productivos. | Allowlist mínima y audit de preview aislado. |
| **Producción Vercel** | AuthFn de aplicación con identidad humana. vercelOidc() solo para callers Vercel aprobados. placeholderAuth debe rechazar browser traffic hasta reemplazarse. | Membership y policy administradas; DB/audit durable por ambiente. | Fail-closed si resolver, policy, audit o approval requerido no está disponible. |

NODE_ENV, VERCEL_ENV y EVE_DEV son señales de entorno, no credenciales. Los controles no dependen solo de una variable controlable por request; Eve autentica el request y Host compara ambiente/configuración.

## 8. Seguridad, riesgos y límites

- **Auth no equivale a autorización:** Eve acepta caller; JARVIS verifica membership, policy, resource scope y permiso.
- **Auth no determina tenant:** tenant no está garantizado en SessionAuthContext; requiere mapping.
- **Vercel OIDC amplio:** aceptar callers del proyecto puede autorizar servicios internos. Allowlist de subjects/audiences y separar principal servicio/usuario.
- **Caller local compartido:** localDev no identifica persona. No exponer el entorno a LAN/túnel ni permitir datos tenant con ese caller.
- **Sesión manipulable/compartida:** Eve no ofrece ownership ACL por sí sola; app verifica quién accede a historial/stream y cada sesión.
- **Carrera de contexto:** enviar contexto por request, no variable global mutable.
- **Policy ausente:** roles/policy sin fuente confiable significa deny.
- **Audit/DB ausentes:** no afirmar audit durable; la tool audit-required no ejecuta si el sink falla.
- **Approval sin canal:** la service/callback no es aprobación humana disponible.
- **Claims de perfil:** email/nombre son mutables, no tenant/role.
- **Tools estáticas:** una definición aprobada no concede ejecución; Gateway reautoriza y handlers siguen ocultos.
- **Dependencias:** no se propone instalar ninguna. Eve 1.5.0 tiene verificadores OIDC/AuthFn; falta decidir proveedor.

## 9. Plan de implementación posterior

1. Elegir IdP/proveedor y configuración por ambiente; issuer, audience, callback y sesión Web UI.
2. Especificar principal JARVIS estable y mapping de subject/memberships, con responsable administrativo.
3. Definir policy inicial allowlist, agent ceilings y scopes; decidir su fuente/versionado.
4. Decidir si se aprueba modo local-dev status-only. Si sí, opt-in, alcance, restricciones de host y pruebas negativas; mantener fixture de eval separado.
5. Diseñar composition root request-scoped: recibir ToolContext.session.auth.current, resolver caller/tenant/policy, construir context JARVIS y llamar Gateway; sin política dentro de Eve ni contexto global mutable.
6. Conectar persistence y audit durable; autorizar target/DB antes de migrar.
7. Testear AuthFn (issuer/audience/claims inválidos, expirado, null), mapping tenant, cambio de caller, session ownership, concurrencia sin fuga de contexto, deny por policy/audit/DB ausentes, allow status por Gateway y handler no ejecutado en denegación.
8. Integrar adapters Eve y probar runtime con auth real de desarrollo y tool allowlisted. Mantener eval mock separado.
9. Preparar preview/producción con ambientes, DB, secrets y policies separadas; revisión de seguridad antes de publicar.

## 10. Decisiones que requieren autorización

- Proveedor/IdP de usuarios para Web UI, desarrollo, preview y producción.
- Si localDev() puede habilitar una tool local pública/de bajo riesgo; se recomienda status-only y opt-in, nunca tenant data.
- Fuente de mapping principal–tenant y selección para varios tenants.
- Fuente/proceso de policy y role assignments.
- Si callers Vercel service pueden ejecutar tools y cuáles.
- Proveedor/ciclo de PostgreSQL/audit y canal humano de approvals.
- Alcance de session ownership y retención de historial Eve.

Hasta decidirlo, runtime normal permanece en default-deny. Esta propuesta no activa tools ni sustituye autenticación.

## 11. Referencias inspeccionadas

**Código del proyecto**
- src/identity/contracts.ts, src/identity/resolve.ts
- src/authorization/contracts.ts, src/authorization/engine.ts
- src/tools/contracts.ts, src/tools/registry.ts, src/tools/gateway.ts, src/tools/application.ts
- src/approvals/, src/audit/, src/security/postgres-composition.ts
- agent/channels/eve.ts, agent/tools/*.ts
- tests/support/synthetic-dev-context.ts, evals/evals.config.ts
- docs/engineering/STANDARD_AUDIT.md, docs/engineering/TASK42_HOST_COMPOSITION_BLOCKER.md

**Eve 1.5.0 instalada**
- node_modules/eve/docs/guides/auth-and-route-protection.md
- node_modules/eve/docs/guides/session-context.md
- node_modules/eve/docs/channels/eve.mdx
- node_modules/eve/dist/src/channel/auth/definitions.d.ts
- node_modules/eve/dist/src/channel/types.d.ts
- node_modules/eve/dist/src/context/session-context.d.ts
- node_modules/eve/dist/src/tools/definition.d.ts

## 12. Validación y cambios

- Verificados eve@1.5.0 y firmas de AuthFn, SessionAuthContext, SessionContext y ToolContext en el paquete instalado.
- Confirmado que Eve entrega caller autenticado en contexto de tool; datos estándar no incluyen tenant JARVIS ni policy.
- Confirmado que localDev() genera caller stand-in restringido al servidor local; no es login de persona ni mapping tenant.
- Confirmado que vercelOidc() valida tokens Vercel y que la autorización/tenant de aplicación siguen siendo responsabilidad de JARVIS.
- Confirmado que el canal actual no configura IdP de aplicación y que Host config solo aparece en tests.
- No se modificó runtime, tests, configuración, .env, README, README maestro, Spike ni JARVIS antiguo.
- No se ejecutaron tests/build/evals; la entrega es solo diseño.
- **Único archivo creado:** docs/engineering/IDENTITY_AUTHENTICATION_DESIGN.md.

## Recomendación final

Aprobar primero el proveedor OIDC de usuario y la fuente administrativa de tenant/policy. Después implementar el AuthFn y un composition root request-scoped. Hasta entonces, no habilitar tools fuera de evals.
