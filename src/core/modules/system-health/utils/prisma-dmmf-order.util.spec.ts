import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildPrismaDependencyPlan,
  parsePrismaSchemaModels,
  toPrismaDelegateKey,
  type DmmfModelLike,
} from './prisma-dmmf-order.util.js';

const createMockDelegate = () => ({
  findMany: vi.fn().mockResolvedValue([]),
  deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
  createMany: vi.fn().mockResolvedValue({ count: 0 }),
});

describe('prisma-dmmf-order.util', () => {
  it('maps PascalCase model names to camelCase delegate keys', () => {
    expect(toPrismaDelegateKey('CustomRole')).toBe('customRole');
    expect(toPrismaDelegateKey('User')).toBe('user');
    expect(toPrismaDelegateKey('InvoiceItem')).toBe('invoiceItem');
    expect(toPrismaDelegateKey('PushSubscription')).toBe('pushSubscription');
  });

  it('topologically sorts parent -> child -> grandchild models (Customer -> Invoice -> InvoiceItem)', () => {
    // Deliberately list children before parents in input metadata
    const dmmfModels: DmmfModelLike[] = [
      {
        name: 'InvoiceItem',
        fields: [
          { name: 'id', kind: 'scalar', type: 'String', isId: true },
          { name: 'invoiceId', kind: 'scalar', type: 'String' },
          {
            name: 'invoice',
            kind: 'object',
            type: 'Invoice',
            relationFromFields: ['invoiceId'],
          },
        ],
      },
      {
        name: 'Invoice',
        fields: [
          { name: 'id', kind: 'scalar', type: 'String', isId: true },
          { name: 'customerId', kind: 'scalar', type: 'String' },
          { name: 'issuedAt', kind: 'scalar', type: 'DateTime' },
          {
            name: 'customer',
            kind: 'object',
            type: 'Customer',
            relationFromFields: ['customerId'],
          },
          { name: 'items', kind: 'object', type: 'InvoiceItem', isList: true },
        ],
      },
      {
        name: 'Customer',
        fields: [
          { name: 'id', kind: 'scalar', type: 'String', isId: true },
          { name: 'name', kind: 'scalar', type: 'String' },
          { name: 'invoices', kind: 'object', type: 'Invoice', isList: true },
        ],
      },
    ];

    const prisma = {
      customer: createMockDelegate(),
      invoice: createMockDelegate(),
      invoiceItem: createMockDelegate(),
    };

    const plan = buildPrismaDependencyPlan(prisma, { dmmfModels });

    expect(plan.insertOrder).toEqual(['customer', 'invoice', 'invoiceItem']);
    expect(plan.deleteOrder).toEqual(['invoiceItem', 'invoice', 'customer']);
    expect(plan.byDelegateKey.invoice.dateTimeFields).toEqual(['issuedAt']);
  });

  it('handles self-referential relations without infinite loops', () => {
    const dmmfModels: DmmfModelLike[] = [
      {
        name: 'Product',
        fields: [
          { name: 'id', kind: 'scalar', type: 'String', isId: true },
          { name: 'categoryId', kind: 'scalar', type: 'String' },
          {
            name: 'category',
            kind: 'object',
            type: 'Category',
            relationFromFields: ['categoryId'],
          },
        ],
      },
      {
        name: 'Category',
        fields: [
          { name: 'id', kind: 'scalar', type: 'String', isId: true },
          { name: 'parentId', kind: 'scalar', type: 'String', isRequired: false },
          {
            name: 'parent',
            kind: 'object',
            type: 'Category',
            relationFromFields: ['parentId'],
          },
          { name: 'children', kind: 'object', type: 'Category', isList: true },
        ],
      },
    ];

    const prisma = {
      category: createMockDelegate(),
      product: createMockDelegate(),
    };

    const plan = buildPrismaDependencyPlan(prisma, { dmmfModels });

    expect(plan.insertOrder).toEqual(['category', 'product']);
    expect(plan.deleteOrder).toEqual(['product', 'category']);
    expect(plan.byDelegateKey.category.selfReferenceFields).toEqual([
      'parentId',
    ]);
  });

  it('parses the workspace prisma/schema.prisma and excludes missing delegates', () => {
    const schemaPath = path.resolve(process.cwd(), 'prisma', 'schema.prisma');
    const prisma = {
      customRole: createMockDelegate(),
      permission: createMockDelegate(),
      user: createMockDelegate(),
      rolePermission: createMockDelegate(),
      userPermission: createMockDelegate(),
      auditLog: createMockDelegate(),
      notification: createMockDelegate(),
      pushSubscription: createMockDelegate(),
      emailTemplate: createMockDelegate(),
      mailConfig: createMockDelegate(),
    };

    const plan = buildPrismaDependencyPlan(prisma, { schemaPath });

    // Parents must precede children
    expect(plan.insertOrder.indexOf('customRole')).toBeLessThan(
      plan.insertOrder.indexOf('user'),
    );
    expect(plan.insertOrder.indexOf('customRole')).toBeLessThan(
      plan.insertOrder.indexOf('rolePermission'),
    );
    expect(plan.insertOrder.indexOf('permission')).toBeLessThan(
      plan.insertOrder.indexOf('rolePermission'),
    );
    expect(plan.insertOrder.indexOf('user')).toBeLessThan(
      plan.insertOrder.indexOf('auditLog'),
    );
    expect(plan.insertOrder.indexOf('user')).toBeLessThan(
      plan.insertOrder.indexOf('notification'),
    );
    expect(plan.insertOrder.indexOf('user')).toBeLessThan(
      plan.insertOrder.indexOf('pushSubscription'),
    );
    expect(plan.byDelegateKey.auditLog.jsonFields).toEqual([
      'oldData',
      'newData',
    ]);
    expect(plan.byDelegateKey.user.dateTimeFields).toContain('createdAt');
  });

  it('parses custom models and composite primary keys from schema source', () => {
    const schema = `
      model Student {
        id        String   @id @default(uuid())
        createdAt DateTime @default(now())
        enrollments Enrollment[]
      }

      model Course {
        id String @id @default(uuid())
        enrollments Enrollment[]
      }

      model Enrollment {
        studentId String
        courseId  String
        student   Student @relation(fields: [studentId], references: [id])
        course    Course  @relation(fields: [courseId], references: [id])

        @@id([studentId, courseId])
      }
    `;

    const models = parsePrismaSchemaModels(schema);
    expect(models).toHaveLength(3);
    const enrollment = models.find((m) => m.name === 'Enrollment');
    expect(enrollment?.primaryKey?.fields).toEqual(['studentId', 'courseId']);
  });
});
