import { DynamicModule, Global, Module, type Type } from '@nestjs/common';
import { AI_LLM_PROVIDER } from './ai-gateway.interface.js';
import { AiGatewayService } from './ai-gateway.service.js';
import { BaseLlmService, UnconfiguredLlmService } from './base-llm.service.js';

@Global()
@Module({
  providers: [
    UnconfiguredLlmService,
    {
      provide: AI_LLM_PROVIDER,
      useExisting: UnconfiguredLlmService,
    },
    AiGatewayService,
  ],
  exports: [AI_LLM_PROVIDER, AiGatewayService],
})
export class AiGatewayModule {
  static withProvider(providerClass: Type<BaseLlmService>): DynamicModule {
    return {
      module: AiGatewayModule,
      providers: [
        providerClass,
        {
          provide: AI_LLM_PROVIDER,
          useExisting: providerClass,
        },
        AiGatewayService,
      ],
      exports: [AI_LLM_PROVIDER, AiGatewayService],
    };
  }
}
