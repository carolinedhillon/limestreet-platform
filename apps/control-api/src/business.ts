import { BadRequestException, Body, Controller, Get, HttpException, Injectable, OnModuleDestroy, Param, Post, Header } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { access } from './auth';
import { createPool } from './database';
import { browseSchema, databricksConfig, DatabricksError, readRecords } from './databricks';
import { getPipeline, getFeeds } from './life-pipeline';
import { getWorkspaceCost, getWorkspacePerformance } from './databricks-observability';

const noteLimit = 1000;

@Injectable()
export class BusinessService implements OnModuleDestroy {
  private readonly pool = createPool();

  async onModuleDestroy() {
    await this.pool.end();
  }

  async listNotes() {
    const { rows } = await this.pool.query('SELECT id, body, created_at FROM business_notes ORDER BY created_at DESC LIMIT 50');
    return rows.map((row) => ({ id: row.id, body: row.body, createdAt: row.created_at }));
  }

  async addNote(body: string) {
    const id = randomUUID();
    const { rows } = await this.pool.query(
      'INSERT INTO business_notes (id, body) VALUES ($1, $2) RETURNING id, body, created_at',
      [id, body],
    );
    return { id: rows[0].id, body: rows[0].body, createdAt: rows[0].created_at };
  }
}

function configured() {
  let config;
  try {
    config = databricksConfig();
  } catch (error) {
    throw new HttpException((error as Error).message, 500);
  }
  if (!config) throw new HttpException('Databricks is not configured for this server.', 503);
  return config;
}

async function withDatabricks<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof DatabricksError) throw new HttpException(error.message, error.status);
    throw error;
  }
}

function noteBody(body: unknown): string {
  const text = body && typeof body === 'object' ? (body as { body?: unknown }).body : undefined;
  if (typeof text !== 'string') throw new BadRequestException('Send a note body.');
  const trimmed = text.trim();
  if (trimmed.length < 1 || trimmed.length > noteLimit) throw new BadRequestException(`Notes must be 1 to ${noteLimit} characters.`);
  return trimmed;
}

@Controller('api/v1/business')
export class BusinessController {
  constructor(private readonly business: BusinessService) {}

  @access('business:read')
  @Get('schema')
  @Header('Cache-Control', 'no-store')
  schema() {
    const config = configured();
    return withDatabricks(() => browseSchema(config));
  }

  @access('business:read')
  @Get('pipeline')
  @Header('Cache-Control', 'no-store')
  pipeline() {
    const config = configured();
    return withDatabricks(() => getPipeline(config));
  }

  @access('business:read')
  @Get('pipeline/feeds')
  @Header('Cache-Control', 'no-store')
  feeds() {
    const config = configured();
    return withDatabricks(() => getFeeds(config));
  }

  @access('business:read')
  @Get('databricks/cost')
  @Header('Cache-Control', 'no-store')
  cost() {
    const config = configured();
    return withDatabricks(() => getWorkspaceCost(config));
  }

  @access('business:read')
  @Get('databricks/performance')
  @Header('Cache-Control', 'no-store')
  performance() {
    const config = configured();
    return withDatabricks(() => getWorkspacePerformance(config));
  }

  @access('business:read')
  @Get('tables/:schema/:table/records')
  @Header('Cache-Control', 'no-store')
  async records(@Param('schema') schema: string, @Param('table') table: string) {
    const config = configured();
    const result = await withDatabricks(() => readRecords(config, schema, table));
    if (!result) throw new HttpException('Table not found.', 404);
    return result;
  }

  @access('business:read')
  @Get('notes')
  @Header('Cache-Control', 'no-store')
  notes() {
    return this.business.listNotes();
  }

  @access('business:write')
  @Post('notes')
  create(@Body() body: unknown) {
    return this.business.addNote(noteBody(body));
  }
}
