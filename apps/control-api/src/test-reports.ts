import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { access } from './auth';

@Controller('api/v1/test-reports')
export class TestReportsController {
  @Get(':suite')
  @access('access:manage')
  async report(@Param('suite') suite: string) {
    if (!/^[a-z][a-z0-9-]{0,60}$/.test(suite)) throw new NotFoundException();
    try {
      return JSON.parse(await readFile(join(__dirname, 'test-reports', suite + '.json'), 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new NotFoundException();
      throw error;
    }
  }
}
