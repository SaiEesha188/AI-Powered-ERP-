import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { AppError } from '@erp/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { CONFIG, type Config } from '../config.js';

export interface MessageRequest {
  system: string;
  messages: Anthropic.MessageParam[];
  tools?: Anthropic.Tool[];
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
}

/**
 * The one place the API talks to Claude. Off unless ANTHROPIC_API_KEY is set; tests replace it
 * with a scripted fake so no real request is made.
 */
@Injectable()
export class AiClient {
  readonly enabled: boolean;
  readonly model: string;
  private readonly client: Anthropic | null;

  constructor(@Inject(CONFIG) config: Config) {
    this.enabled = Boolean(config.ANTHROPIC_API_KEY);
    this.model = config.AI_MODEL;
    this.client = this.enabled ? new Anthropic({ apiKey: config.ANTHROPIC_API_KEY }) : null;
  }

  private get api() {
    if (!this.client) throw new AppError('conflict', 'The AI assistant is not set up: ask the platform team to configure ANTHROPIC_API_KEY');
    return this.client;
  }

  /** One turn of a tool-using conversation. Policy declines fall back to another model server-side. */
  async message(req: MessageRequest): Promise<Anthropic.Message> {
    const response = await this.api.beta.messages.create({
      model: this.model,
      max_tokens: req.maxTokens ?? 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: req.effort ?? 'medium' },
      system: req.system,
      messages: req.messages as Anthropic.Beta.BetaMessageParam[],
      tools: req.tools as Anthropic.Beta.BetaTool[] | undefined,
    });
    return response as unknown as Anthropic.Message;
  }

  /** A single structured answer validated against a zod schema. */
  async parse<T>(req: Omit<MessageRequest, 'tools'>, schema: z.ZodType<T>): Promise<T> {
    const response = await this.api.messages.parse({
      model: this.model,
      max_tokens: req.maxTokens ?? 2000,
      output_config: { effort: req.effort ?? 'low', format: zodOutputFormat(schema) },
      system: req.system,
      messages: req.messages,
    });
    if (response.stop_reason === 'refusal') throw new AppError('conflict', 'The assistant declined this request');
    if (!response.parsed_output) throw new AppError('conflict', 'The assistant gave an answer in an unexpected shape; try again');
    return response.parsed_output as T;
  }
}
