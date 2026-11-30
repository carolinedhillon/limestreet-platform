import 'reflect-metadata';
import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Registry, validateRegistration } from './registry';

@Controller('api/v1')
class RegistryController {
  constructor(private readonly registry: Registry) {}

  @Get('health')
  health() {
    return { status: 'ok', mode: 'local-development' };
  }

  @Get('apps')
  list() {
    return this.registry.list();
  }

  @Post('apps')
  create(@Body() body: unknown) {
    return this.registry.create(validateRegistration(body));
  }
}

@Module({ controllers: [RegistryController], providers: [Registry] })
class AppModule {}

export async function createApp() {
  return NestFactory.create(AppModule, { abortOnError: false });
}

async function bootstrap() {
  const app = await createApp();
  app.enableShutdownHooks();
  await app.init();
  try {
    await app.listen(3000, '127.0.0.1');
  } catch (error) {
    await app.close();
    throw error;
  }
}

if (require.main === module) {
  void bootstrap().catch(error => {
    console.error('Could not start the Control API:', error.message);
    process.exitCode = 1;
  });
}
