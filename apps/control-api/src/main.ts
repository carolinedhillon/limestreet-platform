import { ProposalAccessController } from './proposal-access';
import { ProposalsController } from './proposals';
import 'reflect-metadata';
import { TestReportsController } from './test-reports';
import { Body, Controller, Delete, DynamicModule, Get, Header, HttpCode, Module, Param, Post, Req, Res } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { Request, Response } from 'express';
import { json, type NextFunction } from 'express';
import { AccessGuard, access, catalogueToken, Identity } from './auth';
import { OperationsController } from './operations';
import { Registry, validateAppId, validateRegistration } from './registry';
import { createAzureReleaseStore } from './azure-release-store';
import { Publishing, RELEASE_STORE, ReleasesController, type ReleaseStore } from './releases';
import { ConnectorRegistry, ConnectorsController } from './connectors';
import { ExecutionBroker, ExecutionController } from './execution';
import { LocalAgent, LocalAgentController } from './local-agent';
import { AiGateway, AiGatewayController } from './ai-gateway';
import { Marketplace, MarketplaceController } from './marketplace';
import { DriveConnections, DriveController, GoogleDriveClient } from './google-drive';
import { ExternalAccess, ExternalAccessController } from './external-access';
import { ClientLogos, ClientLogosController } from './client-logos';
import { ACCESS_CONFIG, AccessController, AccessManagement, createAccessConfig } from './access-management';
import { BusinessController, BusinessService } from './business';
import { PremiumRuns } from './premium-runs';
import { serveWebApp } from './web';

@Controller('api/v1')
class RegistryController {
  constructor(private readonly registry: Registry, private readonly identity: Identity) {}

  @access('public')
  @Get('health')
  @Header('Cache-Control', 'no-store')
  health() {
    return { status: 'ok', mode: this.identity.mode === 'local' ? 'local-development' : 'oidc' };
  }

  @access('catalogue:read')
  @catalogueToken()
  @Get('apps')
  list() {
    return this.registry.list();
  }

  @access('catalogue:register')
  @catalogueToken()
  @Post('apps')
  create(@Body() body: unknown) {
    return this.registry.create(validateRegistration(body));
  }

  @access('catalogue:register')
  @catalogueToken()
  @Delete('apps/:id')
  @HttpCode(204)
  async remove(@Param('id') id: string) {
    await this.registry.remove(validateAppId(id));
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
  controllers: [ProposalAccessController, TestReportsController, ProposalsController, RegistryController, AuthController, ReleasesController, OperationsController, ConnectorsController, ExecutionController, LocalAgentController, AiGatewayController, MarketplaceController, ExternalAccessController, DriveController, ClientLogosController, AccessController, BusinessController],
  providers: [Registry, Identity, Publishing, ConnectorRegistry, ExecutionBroker, LocalAgent, AiGateway, Marketplace, ExternalAccess, DriveConnections, GoogleDriveClient, ClientLogos, AccessManagement, BusinessService, PremiumRuns,
    { provide: ACCESS_CONFIG, useFactory: createAccessConfig }, { provide: APP_GUARD, useClass: AccessGuard }],
})
class AppModule {
  static register(store?: ReleaseStore): DynamicModule {
    return {
      module: AppModule,
      providers: [{ provide: RELEASE_STORE, useFactory: () => store ?? createAzureReleaseStore() }],
    };
  }
}

export async function createApp(store?: ReleaseStore) {
  const app = await NestFactory.create(AppModule.register(store), { abortOnError: false });
  // Nest skips its global JSON parser if any router layer is named `jsonParser`, so wrap this one.
  const clientLogoParser = json({ limit: '3mb' });
  app.use('/api/v1/client-logos', function clientLogoJsonParser(req: Request, res: Response, next: NextFunction) {
    clientLogoParser(req, res, next);
  });
  await app.get(Identity).configure(app);
  serveWebApp(app);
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
