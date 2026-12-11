import { Inject, Injectable } from '@nestjs/common';
import {
  AI_LLM_PROVIDER,
  type AiCompletionOptions,
  type AiCompletionResponse,
  type AiStreamChunk,
} from './ai-gateway.interface.js';
import { BaseLlmService } from './base-llm.service.js';

@Injectable()
export class AiGatewayService {
  constructor(
    @Inject(AI_LLM_PROVIDER)
    private readonly llmProvider: BaseLlmService,
  ) {}

  get providerName(): string {
    return this.llmProvider.providerName;
  }

  async generateText(
    options: AiCompletionOptions,
  ): Promise<AiCompletionResponse> {
    return this.llmProvider.generateText(options);
  }

  streamText(options: AiCompletionOptions): AsyncIterable<AiStreamChunk> {
    return this.llmProvider.streamText(options);
  }

  async healthCheck(): Promise<{ ok: boolean; provider: string }> {
    return this.llmProvider.healthCheck();
  }
}
