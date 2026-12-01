import { randomUUID } from 'node:crypto';
import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Injectable,
  OnModuleDestroy, OnModuleInit, Param, Post,
} from '@nestjs/common';
import { access } from './auth';
import { createPool } from './database';

export type AiModel = {
  id: string;
  provider: string;
  status: 'enabled' | 'disabled';
  inputLimit: number;
  outputLimit: number;
};

const modelProbe = 'SELECT model_id, provider, status, input_limit, output_limit FROM ai_model_allowlist LIMIT 0';

const configuredModels: readonly AiModel[] = [
  {
    id: 'deterministic-evaluation',
    provider: 'local-evaluation',
    status: 'enabled',
    inputLimit: 16_384,
    outputLimit: 4_096,
  },
];

export function validateAiRequest(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid AI request');
  const value = body as Record<string, unknown>;
  if (typeof value.applicationId !== 'string' ||
      !/^[a-z0-9][a-z0-9-]{0,62}$/.test(value.applicationId) ||
      typeof value.modelId !== 'string' ||
      typeof value.prompt !== 'string' ||
      value.prompt.length < 1 || value.prompt.length > 65_536 ||
      !Array.isArray(value.tools) ||
      value.tools.some(tool => typeof tool !== 'string' || !/^[a-z][a-z0-9._-]{0,63}$/.test(tool))) {
    throw new BadRequestException('Invalid application, model, prompt or tool policy');
  }
  return {
    applicationId: value.applicationId,
    modelId: value.modelId,
    prompt: value.prompt,
    tools: [...new Set(value.tools as string[])],
  };
}

export function validateEvaluation(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid evaluation');
  const value = body as Record<string, unknown>;
  if (typeof value.applicationId !== 'string' ||
      !/^[a-z0-9][a-z0-9-]{0,62}$/.test(value.applicationId) ||
      typeof value.modelId !== 'string' ||
      typeof value.name !== 'string' || !value.name.trim() || value.name.length > 120 ||
      typeof value.prompt !== 'string' || value.prompt.length < 1 || value.prompt.length > 65_536 ||
      typeof value.expected !== 'string' || value.expected.length > 65_536) {
    throw new BadRequestException('Invalid evaluation fields');
  }
  return {
    applicationId: value.applicationId,
    modelId: value.modelId,
    name: value.name.trim(),
    prompt: value.prompt,
    expected: value.expected,
  };
}

@Injectable()
export class AiGateway implements OnModuleInit, OnModuleDestroy {
  private readonly pool = createPool();

  async onModuleInit() {
    const client = await this.pool.connect();
    try {
      await client.query(modelProbe);
      await client.query(
        `INSERT INTO ai_model_allowlist (model_id, provider, status, input_limit, output_limit)
         VALUES ('deterministic-evaluation', 'local-evaluation', 'enabled', 16384, 4096)
         ON CONFLICT (model_id) DO UPDATE
         SET provider = EXCLUDED.provider,
             status = EXCLUDED.status,
             input_limit = EXCLUDED.input_limit,
             output_limit = EXCLUDED.output_limit`,
      );
    } catch (error) {
      await this.pool.end();
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async models() {
    const result = await this.pool.query(
      'SELECT model_id, provider, status, input_limit, output_limit FROM ai_model_allowlist ORDER BY model_id',
    );
    return result.rows.map(row => ({
      id: row.model_id,
      provider: row.provider,
      status: row.status,
      inputLimit: row.input_limit,
      outputLimit: row.output_limit,
    }));
  }

  async setBudget(applicationId: string, body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid budget');
    const value = body as Record<string, unknown>;
    for (const key of ['maxRequests', 'maxInputTokens', 'maxOutputTokens']) {
      if (!Number.isInteger(value[key]) || (value[key] as number) < 0) throw new BadRequestException('Invalid budget');
    }
    await this.pool.query(
      `INSERT INTO ai_budget (application_id, max_requests, max_input_tokens, max_output_tokens)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (application_id) DO UPDATE
       SET max_requests = EXCLUDED.max_requests,
           max_input_tokens = EXCLUDED.max_input_tokens,
           max_output_tokens = EXCLUDED.max_output_tokens,
           updated_at = now()`,
      [applicationId, value.maxRequests, value.maxInputTokens, value.maxOutputTokens],
    );
    return this.getBudget(applicationId);
  }

  async getBudget(applicationId: string) {
    const result = await this.pool.query(
      `SELECT application_id, max_requests, max_input_tokens, max_output_tokens,
              requests_used, input_tokens_used, output_tokens_used
       FROM ai_budget WHERE application_id = $1`,
      [applicationId],
    );
    if (!result.rows[0]) {
      return {
        applicationId,
        maxRequests: 0,
        maxInputTokens: 0,
        maxOutputTokens: 0,
        requestsUsed: 0,
        inputTokensUsed: 0,
        outputTokensUsed: 0,
      };
    }
    const row = result.rows[0];
    return {
      applicationId: row.application_id,
      maxRequests: row.max_requests,
      maxInputTokens: row.max_input_tokens,
      maxOutputTokens: row.max_output_tokens,
      requestsUsed: row.requests_used,
      inputTokensUsed: row.input_tokens_used,
      outputTokensUsed: row.output_tokens_used,
    };
  }

  async setToolPolicy(applicationId: string, toolName: string, allowed: unknown) {
    if (!/^[a-z][a-z0-9._-]{0,63}$/.test(toolName) || typeof allowed !== 'boolean') {
      throw new BadRequestException('Invalid tool policy');
    }
    await this.pool.query(
      `INSERT INTO ai_tool_policy (application_id, tool_name, allowed)
       VALUES ($1, $2, $3)
       ON CONFLICT (application_id, tool_name) DO UPDATE SET allowed = EXCLUDED.allowed`,
      [applicationId, toolName, allowed],
    );
    return { applicationId, toolName, allowed };
  }

  async invoke(actor: string, body: unknown) {
    const request = validateAiRequest(body);
    const model = await this.pool.query(
      `SELECT model_id, provider, status, input_limit, output_limit
       FROM ai_model_allowlist WHERE model_id = $1`,
      [request.modelId],
    );
    if (!model.rows[0] || model.rows[0].status !== 'enabled') {
      throw new ForbiddenException('Model is not enabled');
    }
    const row = model.rows[0];
    if (Buffer.byteLength(request.prompt, 'utf8') > row.input_limit * 4) {
      throw new ForbiddenException('Prompt exceeds model input limit');
    }
    const budget = await this.getBudget(request.applicationId);
    const estimatedInputTokens = Math.ceil(Buffer.byteLength(request.prompt, 'utf8') / 4);
    if (budget.requestsUsed >= budget.maxRequests ||
        budget.inputTokensUsed + estimatedInputTokens > budget.maxInputTokens ||
        budget.maxOutputTokens < 1) {
      throw new ForbiddenException('AI budget exhausted');
    }
    for (const tool of request.tools) {
      const policy = await this.pool.query(
        `SELECT allowed FROM ai_tool_policy
         WHERE application_id = $1 AND tool_name = $2`,
        [request.applicationId, tool],
      );
      if (!policy.rows[0]?.allowed) throw new ForbiddenException(`Tool is not allowed: ${tool}`);
    }

    const id = randomUUID();
    const output = 'Deterministic gateway response: approved model and tool policy.';
    const outputTokens = Math.ceil(Buffer.byteLength(output, 'utf8') / 4);
    if (outputTokens > row.output_limit || budget.outputTokensUsed + outputTokens > budget.maxOutputTokens) {
      throw new ForbiddenException('AI output budget exhausted');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE ai_budget
         SET requests_used = requests_used + 1,
             input_tokens_used = input_tokens_used + $2,
             output_tokens_used = output_tokens_used + $3,
             updated_at = now()
         WHERE application_id = $1`,
        [request.applicationId, estimatedInputTokens, outputTokens],
      );
      await client.query(
        `INSERT INTO ai_gateway_audit (application_id, actor, action, model_id, detail)
         VALUES ($1, $2, 'requested', $3, $4)`,
        [request.applicationId, actor, request.modelId, { tools: request.tools, inputTokens: estimatedInputTokens, outputTokens }],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return { id, modelId: request.modelId, output, inputTokens: estimatedInputTokens, outputTokens };
  }

  async evaluate(actor: string, body: unknown) {
    const evaluation = validateEvaluation(body);
    const model = await this.pool.query(
      `SELECT model_id, status FROM ai_model_allowlist WHERE model_id = $1`,
      [evaluation.modelId],
    );
    if (!model.rows[0] || model.rows[0].status !== 'enabled') {
      throw new ForbiddenException('Model is not enabled');
    }
    const id = randomUUID();
    const actual = 'Deterministic local evaluation';
    const passed = evaluation.expected === actual;
    const score = passed ? 1 : 0;
    await this.pool.query(
      `INSERT INTO ai_evaluations
       (id, application_id, model_id, name, prompt, expected, actual, status, score)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, evaluation.applicationId, evaluation.modelId, evaluation.name, evaluation.prompt,
       evaluation.expected, actual, passed ? 'passed' : 'failed', score],
    );
    await this.pool.query(
      `INSERT INTO ai_gateway_audit (application_id, actor, action, model_id, detail)
       VALUES ($1, $2, 'evaluated', $3, $4)`,
      [evaluation.applicationId, actor, evaluation.modelId, { evaluationId: id, status: passed ? 'passed' : 'failed', score }],
    );
    return { id, status: passed ? 'passed' : 'failed', score, actual };
  }

  async evaluations(applicationId: string) {
    const result = await this.pool.query(
      `SELECT id, application_id, model_id, name, prompt, expected, actual, status, score, created_at, updated_at
       FROM ai_evaluations WHERE application_id = $1 ORDER BY created_at DESC`,
      [applicationId],
    );
    return result.rows.map(row => ({
      id: row.id,
      applicationId: row.application_id,
      modelId: row.model_id,
      name: row.name,
      prompt: row.prompt,
      expected: row.expected,
      actual: row.actual,
      status: row.status,
      score: Number(row.score),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    }));
  }
}

@Controller('api/v1/ai')
export class AiGatewayController {
  constructor(private readonly ai: AiGateway) {}

  @access('ai:use')
  @Get('models')
  models() {
    return this.ai.models();
  }

  @access('ai:use')
  @Post('invoke')
  invoke(@Body() body: unknown) {
    return this.ai.invoke('oidc-member', body);
  }

  @access('ai:manage')
  @Post('budgets/:applicationId')
  setBudget(@Param('applicationId') applicationId: string, @Body() body: unknown) {
    return this.ai.setBudget(applicationId, body);
  }

  @access('ai:manage')
  @Post('tools/:applicationId/:toolName')
  setToolPolicy(@Param('applicationId') applicationId: string, @Param('toolName') toolName: string, @Body() body: unknown) {
    const allowed = body && typeof body === 'object' ? (body as Record<string, unknown>).allowed : undefined;
    return this.ai.setToolPolicy(applicationId, toolName, allowed);
  }

  @access('ai:manage')
  @Post('evaluate')
  evaluate(@Body() body: unknown) {
    return this.ai.evaluate('oidc-member', body);
  }

  @access('ai:use')
  @Get('evaluations/:applicationId')
  evaluations(@Param('applicationId') applicationId: string) {
    return this.ai.evaluations(applicationId);
  }
}
