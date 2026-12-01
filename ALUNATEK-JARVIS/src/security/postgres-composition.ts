import type { AuthorizationEngine } from "../authorization/engine.ts";
import { PostgresApprovalRepository } from "../approvals/postgres-repository.ts";
import { ApprovalService } from "../approvals/service.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import type { PostgresDatabase } from "../persistence/database.ts";
import { PostgresAuditEventRepository } from "../audit/postgres-repository.ts";
import { createToolGatewayAuditSink } from "../audit/tool-gateway-sink.ts";
import { SecurityAuditService } from "../audit/service.ts";
import type { ApplicationToolGatewayConfiguration } from "../tools/application.ts";

/**
 * Composes only JARVIS-owned PostgreSQL audit and approval services.
 * The caller must connect the database and run jarvisMigrations before enabling the Gateway.
 */
export function createPostgresSecurityServices(input: {
  database: Pick<PostgresDatabase, "query" | "transaction">;
  contextProvider: ApplicationToolGatewayConfiguration["contextProvider"];
  authorizationEngine: AuthorizationEngine;
  authorizeApprover: (identity: ResolvedIdentityContext) => boolean;
}): Readonly<{
  auditService: SecurityAuditService;
  approvalService: ApprovalService;
  gatewayConfiguration: ApplicationToolGatewayConfiguration;
}> {
  const auditService = new SecurityAuditService(new PostgresAuditEventRepository(input.database));
  const approvalService = new ApprovalService(
    new PostgresApprovalRepository(input.database),
    auditService,
    { authorizeApprover: input.authorizeApprover },
  );
  const gatewayConfiguration: ApplicationToolGatewayConfiguration = Object.freeze({
    contextProvider: input.contextProvider,
    authorizationEngine: input.authorizationEngine,
    auditSink: createToolGatewayAuditSink(auditService),
    approvalService,
  });
  return Object.freeze({ auditService, approvalService, gatewayConfiguration });
}
