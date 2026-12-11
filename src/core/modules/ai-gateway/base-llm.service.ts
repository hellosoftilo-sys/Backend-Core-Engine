import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type {
  AiCompletionOptions,
  AiCompletionResponse,
  AiStreamChunk,
} from './ai-gateway.interface.js';

/**
 * Abstract base class for LLM / Agent providers (OpenAI, Gemini, LangChain, etc.).
 * Client modules in `src/custom/modules/` can extend this class and bind it to
 * `AI_LLM_PROVIDER` (or pass it to `AiGatewayModule.forFeature()`).
 */
export abstract class BaseLlmService {
  abstract readonly providerName: string;

  abstract generateText(
    options: AiCompletionOptions,
  ): Promise<AiCompletionResponse>;

  abstract streamText(
    options: AiCompletionOptions,
  ): AsyncIterable<AiStreamChunk>;

  abstract healthCheck(): Promise<{ ok: boolean; provider: string }>;
}

/**
 * Default fallback provider used when no client LLM adapter is registered.
 */
@Injectable()
export class UnconfiguredLlmService extends BaseLlmService {
  readonly providerName = 'unconfigured';

  async generateText(
    _options: AiCompletionOptions,
  ): Promise<AiCompletionResponse> {
    throw new ServiceUnavailableException(
      'No LLM provider is configured. Register a BaseLlmService adapter in CustomModule.',
    );
  }

  streamText(_options: AiCompletionOptions): AsyncIterable<AiStreamChunk> {
    return {
      [Symbol.asyncIterator]() {
        return {
          next() {
            return Promise.reject(
              new ServiceUnavailableException(
                'No LLM provider is configured. Register a BaseLlmService adapter in CustomModule.',
              ),
            );
          },
        };
      },
    };
  }

  async healthCheck(): Promise<{ ok: boolean; provider: string }> {
    return { ok: false, provider: this.providerName };
  }
}
