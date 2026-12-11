import { z } from 'zod';

const booleanString = (defaultValue: boolean) =>
  z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((val) => {
      if (val === undefined) return defaultValue;
      if (typeof val === 'boolean') return val;
      return val.toLowerCase() === 'true' || val === '1';
    });

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRY: z.string().default('15m'),
  JWT_REFRESH_EXPIRY: z.string().default('7d'),

  ALLOW_PUBLIC_REGISTRATION: booleanString(false),
  APP_NAME: z.string().min(1).default('FDE Core Engine'),
  FRONTEND_URL: z.string().min(1).default('http://localhost:3001'),

  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SECURE: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === '') return undefined;
      if (typeof val === 'boolean') return val;
      return val.toLowerCase() === 'true' || val === '1';
    }),

  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().default('noreply@fde-core.local'),
  SMTP_SECURE: booleanString(false),

  APP_ENCRYPTION_KEY: z.string().optional().default(''),
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().optional().default('mailto:admin@fde-core.local'),

  OBSERVE_APP_KEY: z.string().optional().default(''),
  OBSERVE_APP_SECRET: z.string().optional().default(''),

  // Media & Storage
  STORAGE_PROVIDER: z.enum(['local', 'cloudinary', 's3']).default('local'),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().default(10),

  LOCAL_UPLOAD_DIR: z.string().trim().min(1).default('uploads'),
  APP_URL: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || /^https?:\/\/.+/.test(val), {
      message: 'APP_URL must be a valid HTTP/HTTPS URL',
    }),

  CLOUDINARY_CLOUD_NAME: z.string().trim().optional().default(''),
  CLOUDINARY_API_KEY: z.string().trim().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().trim().optional().default(''),

  AWS_S3_BUCKET: z.string().trim().optional().default(''),
  AWS_S3_REGION: z.string().trim().optional().default(''),
  AWS_ACCESS_KEY_ID: z.string().trim().optional().default(''),
  AWS_SECRET_ACCESS_KEY: z.string().trim().optional().default(''),
  AWS_S3_ENDPOINT: z.string().trim().optional().default(''),
  AWS_S3_PUBLIC_URL: z.string().trim().optional().default(''),
})
  .superRefine((env, ctx) => {
    if (env.STORAGE_PROVIDER === 'cloudinary') {
      const required = [
        'CLOUDINARY_CLOUD_NAME',
        'CLOUDINARY_API_KEY',
        'CLOUDINARY_API_SECRET',
      ] as const;

      for (const key of required) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when STORAGE_PROVIDER is "cloudinary"`,
          });
        }
      }
    }

    if (env.STORAGE_PROVIDER === 's3') {
      const required = [
        'AWS_S3_BUCKET',
        'AWS_S3_REGION',
        'AWS_ACCESS_KEY_ID',
        'AWS_SECRET_ACCESS_KEY',
      ] as const;

      for (const key of required) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when STORAGE_PROVIDER is "s3"`,
          });
        }
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Environment validation failed: ${issues}`);
  }
  return result.data;
}
