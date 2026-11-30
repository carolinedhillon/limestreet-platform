import 'reflect-metadata';
import { Body, Controller, Get, Module, Post, Req, Res } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { Request, Response } from 'express';
import { AccessGuard, access, Identity } from './auth';
import { Registry, validateRegistration } from './registry';

@Controller('api/v1')
class RegistryController {
  constructor(private readonly registry: Registry, private readonly identity: Identity) {}

  @access('public')
  @Get('health')
  health() {
    return { status: 'ok', mode: this.identity.mode === 'local' ? 'local-development' : 'oidc' };
  }

  @access('catalogue:read')
  @Get('apps')
  list() {
    return this.registry.list();
  }

  @access('catalogue:register')
  @Post('apps')
  create(@Body() body: unknown) {
    return this.registry.create(validateRegistration(body));
  }
}

@Controller('api/v1/auth')
class AuthController {
  constructor(private readonly identity: Identity) {}

  @access('public')
  @Get('session')
  status(@Req() request: Request) {
    return this.identity.status(request);
  }

  @access('public')
  @Get('login')
  login(@Req() request: Request, @Res() response: Response) {
    return this.identity.signIn(request, response);
  }

  @access('public')
  @Get('callback')
  callback(@Req() request: Request, @Res() response: Response) {
    return this.identity.callback(request, response);
  }

  @access('public')
  @Post('logout')
  logout(@Req() request: Request, @Res() response: Response) {
    return this.identity.signOut(request, response);
  }
}

@Module({
  controllers: [RegistryController, AuthController],
  providers: [Registry, Identity, { provide: APP_GUARD, useClass: AccessGuard }],
})
class AppModule {}

export async function createApp() {
  const app = await NestFactory.create(AppModule, { abortOnError: false });
  await app.get(Identity).configure(app);
  return app;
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
