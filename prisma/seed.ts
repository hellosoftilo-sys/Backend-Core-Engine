import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import { PrismaClient, Role, UserStatus } from '../src/generated/prisma/client.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL environment variable is required to run seed.');
}

const adapter = new PrismaPg({ connectionString: databaseUrl });
const prisma = new PrismaClient({ adapter });

async function main(): Promise<void> {
  const email = (process.env.SEED_SUPER_ADMIN_EMAIL ?? 'admin@fde-core.local').toLowerCase().trim();
  const password = process.env.SEED_SUPER_ADMIN_PASSWORD ?? 'SuperAdmin!123';
  const name = process.env.SEED_SUPER_ADMIN_NAME ?? 'Super Admin';

  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing) {
    console.log(`SUPER_ADMIN already exists (${email}). Skipping creation.`);
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);

  await prisma.user.create({
    data: {
      email,
      name,
      passwordHash,
      role: Role.SUPER_ADMIN,
      status: UserStatus.ACTIVE,
      mustChangePassword: false,
    },
  });

  console.log(`Seeded SUPER_ADMIN account: ${email}`);
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
