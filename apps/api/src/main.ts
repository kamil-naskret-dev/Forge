import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/index';
import { LoggingInterceptor } from './common/interceptors/index';
import type { Env } from './config/index';
import cookieParser from 'cookie-parser';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService<Env, true>);

  app.use(cookieParser());

  app.setGlobalPrefix('api', { exclude: ['/health'] });

  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new LoggingInterceptor());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.enableCors({
    origin: config.get('FRONTEND_URL', { infer: true }),
    credentials: true,
  });

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Forge API')
    .setDescription('Real-time collaborative code editor API')
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'access-token')
    .addCookieAuth('refresh_token')
    .addTag('auth', 'Authentication & session management')
    .addTag('rooms', 'Room CRUD & membership')
    .addTag('files', 'File tree operations')
    .addTag('execution', 'Code execution via Judge0')
    .addTag('ai', 'AI assistant (streaming)')
    .addTag('chat', 'Real-time chat')
    .addTag('snapshots', 'Session snapshots & history')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: { persistAuthorization: true },
  });

  const port = config.get('PORT', { infer: true });
  await app.listen(port);

  Logger.log(`🚀 API running on http://localhost:${String(port)}/api`, 'Bootstrap');
  Logger.log(`📖 Docs at http://localhost:${String(port)}/api/docs`, 'Bootstrap');
}

void bootstrap();
