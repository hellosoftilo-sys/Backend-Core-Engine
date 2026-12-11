# Custom Client Modules (`src/custom/`)

This directory isolates **client-specific business logic, domain modules, and AI workflows** from the reusable Core Engine (`src/core/`).

## Rules for Forward Deployed Engineers

1. **Never modify `src/core/`** for client-specific requirements. Keep upgrades to the Core Engine conflict-free.
2. **Create feature modules** under `src/custom/modules/<feature>/` (e.g., `src/custom/modules/invoices/` or `src/custom/modules/copilot/`).
3. **Register them** in `src/custom/custom.module.ts`.

## Using Core Capabilities

Because `CoreModule` exports `PrismaModule`, `AuthModule`, `UsersModule`, `DashboardModule`, and `AiGatewayModule` (and `PrismaModule` and `AiGatewayModule` are `@Global()`), your custom modules automatically have access to:

- **Database:** Inject `PrismaService` directly.
- **Auth & RBAC:** All routes are protected by `JwtAuthGuard` and `RolesGuard` by default. Use `@Public()`, `@Roles(Role.ADMIN)`, and `@CurrentUser()`.
- **AI Gateway:** Inject `AiGatewayService` to call your configured LLM provider, or implement `BaseLlmService` and register it via `AiGatewayModule.withProvider(YourLlmService)`.
- **Response Wrapping:** Return plain data (or `{ data, meta }`) from controllers; `TransformInterceptor` wraps it in `{ success: true, message, data, meta? }` and `HttpExceptionFilter` formats errors as `{ success: false, message, error? }`.
