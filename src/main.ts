import { Logger, ValidationPipe } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import * as path from 'node:path';
import { AppModule, ObserveInstrument } from './app.module.js';
import { appConfig } from './config/app.config.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
  });

  const config = app.get<ConfigType<typeof appConfig>>(appConfig.KEY);

  app.enableShutdownHooks();
  app.use(helmet());
  app.use(cookieParser());

  app.enableCors({
    origin: config.cors.origin,
    credentials: config.cors.credentials,
  });

  app.setGlobalPrefix('api/v1', {
    exclude: ['health'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  if (config.storage.provider === 'local') {
    const uploadDir = config.storage.local.uploadDir
      .replace(/^[/\\]+|[/\\]+$/g, '')
      .replace(/\\/g, '/');
    app.useStaticAssets(path.resolve(process.cwd(), uploadDir), {
      prefix: `/${uploadDir}`,
    });
  }

  await app.listen(config.port);
  logger.log(
    `${config.appName} listening on http://localhost:${config.port}/api/v1`,
  );
}

await bootstrap();
