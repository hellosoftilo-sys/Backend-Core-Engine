import { Logger, ValidationPipe } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule, ObserveInstrument } from './app.module.js';
import { appConfig } from './config/app.config.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, {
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

  await app.listen(config.port);
  logger.log(
    `${config.appName} listening on http://localhost:${config.port}/api/v1`,
  );
}

await bootstrap();
