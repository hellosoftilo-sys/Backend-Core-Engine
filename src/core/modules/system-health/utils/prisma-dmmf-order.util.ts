import * as fs from 'node:fs';
import * as path from 'node:path';
import { Prisma } from '../../../../generated/prisma/client.js';

export interface DmmfFieldLike {
  name: string;
  kind: string;
  type: string;
  isList?: boolean;
  isRequired?: boolean;
  relationFromFields?: readonly string[];
  isId?: boolean;
}

export interface DmmfModelLike {
  name: string;
  fields: readonly DmmfFieldLike[];
  primaryKey?: {
    fields: readonly string[];
  } | null;
}

export interface DiscoveredPrismaModel {
  modelName: string;
  delegateKey: string;
  dateTimeFields: string[];
  jsonFields: string[];
  selfReferenceFields: string[];
  primaryKeyFields: string[];
}

export interface PrismaDependencyPlan {
  models: DiscoveredPrismaModel[];
  insertOrder: string[];
  deleteOrder: string[];
  byDelegateKey: Record<string, DiscoveredPrismaModel>;
}

export interface DiscoverPrismaModelsOptions {
  dmmfModels?: readonly DmmfModelLike[];
  schemaPath?: string;
}

/**
 * Converts a PascalCase Prisma model name (e.g. `CustomRole`, `InvoiceItem`)
 * into its camelCase PrismaClient delegate key (e.g. `customRole`, `invoiceItem`).
 */
export function toPrismaDelegateKey(modelName: string): string {
  if (!modelName) {
    return modelName;
  }
  return modelName.charAt(0).toLowerCase() + modelName.slice(1);
}

/**
 * Checks whether a PrismaClient (or transaction client) exposes a working delegate
 * with a `findMany` method for the given camelCase delegate key.
 */
export function hasPrismaDelegate(prisma: unknown, delegateKey: string): boolean {
  if (!prisma || typeof prisma !== 'object') {
    return false;
  }
  const candidate = (prisma as Record<string, unknown>)[delegateKey];
  return (
    Boolean(candidate) &&
    typeof (candidate as { findMany?: unknown }).findMany === 'function'
  );
}

/**
 * Parses `model <Name> { ... }` blocks from a Prisma schema string into
 * DMMF-compatible model metadata, including scalar types (`DateTime`, `Json`),
 * `@id` / `@@id` primary keys, and `@relation(fields: [...])` foreign keys.
 */
export function parsePrismaSchemaModels(schemaSource: string): DmmfModelLike[] {
  const modelBlocks: Array<{ name: string; body: string }> = [];
  const modelHeaderRegex = /^\s*model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/gm;

  let match: RegExpExecArray | null;
  while ((match = modelHeaderRegex.exec(schemaSource)) !== null) {
    const modelName = match[1];
    const openBraceIndex = match.index + match[0].length - 1;
    let depth = 1;
    let cursor = openBraceIndex + 1;

    while (cursor < schemaSource.length && depth > 0) {
      const ch = schemaSource[cursor];
      if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
      }
      cursor += 1;
    }

    if (depth === 0) {
      const body = schemaSource.slice(openBraceIndex + 1, cursor - 1);
      modelBlocks.push({ name: modelName, body });
    }
  }

  const knownModelNames = new Set(modelBlocks.map((m) => m.name));
  const models: DmmfModelLike[] = [];

  for (const block of modelBlocks) {
    const fields: DmmfFieldLike[] = [];
    let compositePrimaryKey: string[] | null = null;

    const lines = block.body.split(/\r?\n/);
    for (const rawLine of lines) {
      const withoutComment = rawLine.replace(/\/\/.*$/, '').trim();
      if (!withoutComment) {
        continue;
      }

      if (withoutComment.startsWith('@@')) {
        const compositeIdMatch = withoutComment.match(
          /^@@id\s*\(\s*\[([^\]]+)\]/,
        );
        if (compositeIdMatch) {
          compositePrimaryKey = compositeIdMatch[1]
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean);
        }
        continue;
      }

      const fieldMatch = withoutComment.match(
        /^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_]*)(\[\]|\?)?(.*)$/,
      );
      if (!fieldMatch) {
        continue;
      }

      const [, fieldName, fieldType, modifier = '', attributes = ''] = fieldMatch;
      const isList = modifier === '[]';
      const isRequired = modifier !== '?';
      const isRelation = knownModelNames.has(fieldType);
      const isId = /(?:^|\s)@id(?:\s|\(|$)/.test(attributes);

      let relationFromFields: string[] | undefined;
      if (isRelation) {
        const relationMatch = attributes.match(
          /@relation\s*\([^)]*fields:\s*\[([^\]]+)\]/,
        );
        if (relationMatch) {
          relationFromFields = relationMatch[1]
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean);
        }
      }

      fields.push({
        name: fieldName,
        kind: isRelation ? 'object' : 'scalar',
        type: fieldType,
        isList,
        isRequired,
        isId,
        ...(relationFromFields ? { relationFromFields } : {}),
      });
    }

    models.push({
      name: block.name,
      fields,
      primaryKey: compositePrimaryKey ? { fields: compositePrimaryKey } : null,
    });
  }

  return models;
}

/**
 * Resolves schema model metadata from (in order):
 * 1. Explicit `options.dmmfModels`
 * 2. `Prisma.dmmf.datamodel.models` (if populated at runtime)
 * 3. `prisma/schema.prisma` (Prisma 7 `prisma-client` generator fallback)
 * 4. `prisma._runtimeDataModel.models` or delegate keys on `prisma`
 */
function resolveRawModels(
  prisma: unknown,
  options?: DiscoverPrismaModelsOptions,
): readonly DmmfModelLike[] {
  if (options?.dmmfModels && options.dmmfModels.length > 0) {
    return options.dmmfModels;
  }

  const runtimeDmmfModels = (
    Prisma as unknown as {
      dmmf?: { datamodel?: { models?: readonly DmmfModelLike[] } };
    }
  ).dmmf?.datamodel?.models;

  if (Array.isArray(runtimeDmmfModels) && runtimeDmmfModels.length > 0) {
    return runtimeDmmfModels;
  }

  const candidateSchemaPaths = options?.schemaPath
    ? [options.schemaPath]
    : [path.resolve(process.cwd(), 'prisma', 'schema.prisma')];

  for (const schemaPath of candidateSchemaPaths) {
    try {
      if (fs.existsSync(schemaPath) && fs.statSync(schemaPath).isFile()) {
        const content = fs.readFileSync(schemaPath, 'utf8');
        const parsed = parsePrismaSchemaModels(content);
        if (parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Fall through to runtimeDataModel / delegate inspection
    }
  }

  const runtimeDataModel = (
    prisma as {
      _runtimeDataModel?: {
        models?: Record<string, { fields?: readonly DmmfFieldLike[] }>;
      };
    }
  )?._runtimeDataModel;

  if (runtimeDataModel?.models && typeof runtimeDataModel.models === 'object') {
    return Object.entries(runtimeDataModel.models).map(([name, def]) => ({
      name,
      fields: def.fields ?? [],
    }));
  }

  if (prisma && typeof prisma === 'object') {
    const delegateModels: DmmfModelLike[] = [];
    for (const key of Object.keys(prisma)) {
      if (key.startsWith('$') || key.startsWith('_')) {
        continue;
      }
      if (hasPrismaDelegate(prisma, key)) {
        const modelName = key.charAt(0).toUpperCase() + key.slice(1);
        delegateModels.push({ name: modelName, fields: [] });
      }
    }
    return delegateModels;
  }

  return [];
}

/**
 * Discovers all active Prisma models on `prisma` and computes an FK-safe
 * topological sort (`insertOrder`: parents before children, `deleteOrder`:
 * children before parents). Self-referential relations are excluded from
 * topological edges and recorded in `selfReferenceFields` for two-pass restore.
 */
export function buildPrismaDependencyPlan(
  prisma: unknown,
  options?: DiscoverPrismaModelsOptions,
): PrismaDependencyPlan {
  const rawModels = resolveRawModels(prisma, options);

  const activeRawModels = rawModels.filter((model) =>
    hasPrismaDelegate(prisma, toPrismaDelegateKey(model.name)),
  );

  const activeModelNames = new Set(activeRawModels.map((m) => m.name));
  const discoveredByName = new Map<string, DiscoveredPrismaModel>();
  const dependencies = new Map<string, Set<string>>();
  const dependents = new Map<string, Set<string>>();

  for (const model of activeRawModels) {
    dependencies.set(model.name, new Set());
    dependents.set(model.name, new Set());
  }

  for (const model of activeRawModels) {
    const delegateKey = toPrismaDelegateKey(model.name);
    const dateTimeFields: string[] = [];
    const jsonFields: string[] = [];
    const selfReferenceFields: string[] = [];
    const idFields: string[] = [];

    for (const field of model.fields) {
      if (field.isId) {
        idFields.push(field.name);
      }

      if (field.kind !== 'object') {
        if (field.type === 'DateTime') {
          dateTimeFields.push(field.name);
        } else if (field.type === 'Json') {
          jsonFields.push(field.name);
        }
        continue;
      }

      const fkFields = field.relationFromFields ?? [];
      if (fkFields.length === 0) {
        continue;
      }

      const targetModel = field.type;
      if (targetModel === model.name) {
        for (const fkField of fkFields) {
          if (!selfReferenceFields.includes(fkField)) {
            selfReferenceFields.push(fkField);
          }
        }
        continue;
      }

      if (activeModelNames.has(targetModel)) {
        dependencies.get(model.name)!.add(targetModel);
        dependents.get(targetModel)?.add(model.name);
      }
    }

    const primaryKeyFields =
      idFields.length > 0
        ? idFields
        : model.primaryKey?.fields && model.primaryKey.fields.length > 0
          ? [...model.primaryKey.fields]
          : ['id'];

    discoveredByName.set(model.name, {
      modelName: model.name,
      delegateKey,
      dateTimeFields,
      jsonFields,
      selfReferenceFields,
      primaryKeyFields,
    });
  }

  // Kahn's algorithm for deterministic topological sort (parents before children)
  const inDegree = new Map<string, number>();
  const queue: string[] = [];

  for (const model of activeRawModels) {
    const deg = dependencies.get(model.name)?.size ?? 0;
    inDegree.set(model.name, deg);
    if (deg === 0) {
      queue.push(model.name);
    }
  }

  const sortedModelNames: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    sortedModelNames.push(current);

    for (const child of dependents.get(current) ?? []) {
      const nextDeg = (inDegree.get(child) ?? 1) - 1;
      inDegree.set(child, nextDeg);
      if (nextDeg === 0) {
        queue.push(child);
      }
    }
  }

  // Guard against mutual FK cycles between distinct models
  if (sortedModelNames.length < activeRawModels.length) {
    for (const model of activeRawModels) {
      if (!sortedModelNames.includes(model.name)) {
        sortedModelNames.push(model.name);
      }
    }
  }

  const orderedModels = sortedModelNames.map(
    (name) => discoveredByName.get(name)!,
  );
  const insertOrder = orderedModels.map((m) => m.delegateKey);
  const deleteOrder = [...insertOrder].reverse();

  const byDelegateKey: Record<string, DiscoveredPrismaModel> = {};
  for (const model of orderedModels) {
    byDelegateKey[model.delegateKey] = model;
  }

  return {
    models: orderedModels,
    insertOrder,
    deleteOrder,
    byDelegateKey,
  };
}
