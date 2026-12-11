export type AiMessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface AiMessage {
  role: AiMessageRole;
  content: string;
}

export interface AiCompletionOptions {
  model?: string;
  messages: AiMessage[];
  temperature?: number;
  maxTokens?: number;
  metadata?: Record<string, unknown>;
}

export interface AiTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AiCompletionResponse {
  content: string;
  model: string;
  provider: string;
  usage?: AiTokenUsage;
  raw?: unknown;
}

export interface AiStreamChunk {
  delta: string;
  done: boolean;
}

export const AI_LLM_PROVIDER = Symbol('AI_LLM_PROVIDER');
