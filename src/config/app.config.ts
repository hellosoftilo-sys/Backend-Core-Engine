import { registerAs } from '@nestjs/config';

export type StorageProviderType = 'local' | 'cloudinary' | 's3';

export interface AppConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  appName: string;
  appUrl: string;
  frontendUrl: string;
  features: {
    allowPublicRegistration: boolean;
  };
  cors: {
    origin: string[];
    credentials: boolean;
  };
  jwt: {
    accessSecret: string;
    refreshSecret: string;
    accessExpiry: string;
    refreshExpiry: string;
  };
  cookies: {
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'lax' | 'strict' | 'none';
    domain?: string;
    path: string;
    accessMaxAgeMs: number;
    refreshMaxAgeMs: number;
  };
  smtp: {
    host: string;
    port: number;
    user: string;
    pass: string;
    from: string;
    secure: boolean;
  };
  encryptionKey: string;
  vapid: {
    publicKey: string;
    privateKey: string;
    subject: string;
  };
  storage: {
    provider: StorageProviderType;
    maxFileSizeMb: number;
    maxFileSizeBytes: number;
    local: {
      uploadDir: string;
      appUrl: string;
    };
    cloudinary: {
      cloudName: string;
      apiKey: string;
      apiSecret: string;
    };
    s3: {
      bucket: string;
      region: string;
      accessKeyId: string;
      secretAccessKey: string;
      endpoint?: string;
      publicUrl?: string;
    };
  };
}

function parseDurationToMs(duration: string, fallbackMs: number): number {
  const match = /^(\d+)([smhd])$/i.exec(duration.trim());
  if (!match) return fallbackMs;
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return value * (multipliers[unit] ?? 1000);
}

export const appConfig = registerAs('app', (): AppConfig => {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const isProduction = nodeEnv === 'production';
  const frontendUrl = process.env.FRONTEND_URL ?? 'http://localhost:3001';
  const origins = frontendUrl
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const accessExpiry = process.env.JWT_ACCESS_EXPIRY ?? '15m';
  const refreshExpiry = process.env.JWT_REFRESH_EXPIRY ?? '7d';

  const cookieSecureEnv = process.env.COOKIE_SECURE;
  const secure =
    cookieSecureEnv !== undefined && cookieSecureEnv !== ''
      ? cookieSecureEnv.toLowerCase() === 'true' || cookieSecureEnv === '1'
      : isProduction;

  const port = Number(process.env.PORT ?? 3000);
  const appUrl = (process.env.APP_URL || `http://localhost:${port}`).replace(
    /\/+$/,
    '',
  );
  const storageProvider = (process.env.STORAGE_PROVIDER ??
    'local') as StorageProviderType;
  const maxFileSizeMb = Number(process.env.MAX_FILE_SIZE_MB ?? 10);

  return {
    nodeEnv,
    isProduction,
    port,
    appName: process.env.APP_NAME ?? 'FDE Core Engine',
    appUrl,
    frontendUrl: origins[0] ?? 'http://localhost:3001',
    features: {
      allowPublicRegistration:
        (process.env.ALLOW_PUBLIC_REGISTRATION ?? 'false').toLowerCase() === 'true' ||
        process.env.ALLOW_PUBLIC_REGISTRATION === '1',
    },
    cors: {
      origin: origins,
      credentials: true,
    },
    jwt: {
      accessSecret: process.env.JWT_ACCESS_SECRET ?? '',
      refreshSecret: process.env.JWT_REFRESH_SECRET ?? '',
      accessExpiry,
      refreshExpiry,
    },
    cookies: {
      httpOnly: true,
      secure,
      sameSite: isProduction ? 'none' : 'lax',
      domain: process.env.COOKIE_DOMAIN || undefined,
      path: '/',
      accessMaxAgeMs: parseDurationToMs(accessExpiry, 15 * 60_000),
      refreshMaxAgeMs: parseDurationToMs(refreshExpiry, 7 * 86_400_000),
    },
    smtp: {
      host: process.env.SMTP_HOST ?? '',
      port: Number(process.env.SMTP_PORT ?? 587),
      user: process.env.SMTP_USER ?? '',
      pass: process.env.SMTP_PASS ?? '',
      from: process.env.SMTP_FROM ?? 'noreply@fde-core.local',
      secure:
        (process.env.SMTP_SECURE ?? 'false').toLowerCase() === 'true' ||
        process.env.SMTP_SECURE === '1',
    },
    encryptionKey:
      process.env.APP_ENCRYPTION_KEY?.trim() ||
      process.env.JWT_ACCESS_SECRET ||
      '',
    vapid: {
      publicKey: process.env.VAPID_PUBLIC_KEY?.trim() ?? '',
      privateKey: process.env.VAPID_PRIVATE_KEY?.trim() ?? '',
      subject:
        process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@fde-core.local',
    },
    storage: {
      provider: storageProvider,
      maxFileSizeMb,
      maxFileSizeBytes: Math.round(maxFileSizeMb * 1024 * 1024),
      local: {
        uploadDir: process.env.LOCAL_UPLOAD_DIR?.trim() || 'uploads',
        appUrl,
      },
      cloudinary: {
        cloudName: process.env.CLOUDINARY_CLOUD_NAME?.trim() ?? '',
        apiKey: process.env.CLOUDINARY_API_KEY?.trim() ?? '',
        apiSecret: process.env.CLOUDINARY_API_SECRET?.trim() ?? '',
      },
      s3: {
        bucket: process.env.AWS_S3_BUCKET?.trim() ?? '',
        region: process.env.AWS_S3_REGION?.trim() ?? '',
        accessKeyId: process.env.AWS_ACCESS_KEY_ID?.trim() ?? '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY?.trim() ?? '',
        endpoint: process.env.AWS_S3_ENDPOINT?.trim() || undefined,
        publicUrl: process.env.AWS_S3_PUBLIC_URL?.trim() || undefined,
      },
    },
  };
});
