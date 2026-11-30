import 'reflect-metadata';
import { BadRequestException, Body, Controller, Get, Module, Post, ConflictException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

type Profile = 'experience' | 'business' | 'intelligent';
type AppRecord = { id: string; name: string; profile: Profile };
@Controller('api/v1')
class RegistryController {
  private readonly apps: AppRecord[] = [{id:'discussion-studio',name:'Discussion Studio',profile:'experience'}];
  @Get('health') health() { return {status:'ok',mode:'local-development'}; }
  @Get('apps') list() { return this.apps; }
  @Post('apps') create(@Body() body: unknown) {
    if (!body || typeof body !== 'object') throw new BadRequestException('Invalid body');
    const {id,name,profile} = body as Record<string,unknown>;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(id) ||
        typeof name !== 'string' || !name.trim() || name.length > 120 ||
        typeof profile !== 'string' || !['experience','business','intelligent'].includes(profile)) {
      throw new BadRequestException('Invalid id, name or profile');
    }
    if (this.apps.some(a=>a.id===id)) throw new ConflictException('Application exists');
    const app = {id,name:name.trim(),profile:profile as Profile};
    this.apps.push(app);
    return app;
  }
}
@Module({controllers:[RegistryController]})
class AppModule {}
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000,'127.0.0.1');
}
void bootstrap();
