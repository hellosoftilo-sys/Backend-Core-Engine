import { Module } from '@nestjs/common';

/**
 * CustomModule is the single entry point for all client-specific business logic,
 * domain modules, and AI agent workflows under `src/custom/modules/`.
 *
 * Register client modules in `imports` and `exports` below without modifying `src/core/`.
 */
@Module({
  imports: [],
  providers: [],
  exports: [],
})
export class CustomModule {}
