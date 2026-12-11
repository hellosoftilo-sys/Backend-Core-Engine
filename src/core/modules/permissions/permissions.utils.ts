export interface ParsedPermission {
  key: string;
  module: string;
  label: string;
}

function toTitleCase(input: string): string {
  return input
    .replace(/[-_]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Parses a permission key such as `"users.view"` or `"sales.create"` into
 * structured `{ key, module, label }` metadata for the permissions registry.
 */
export function parsePermissionKey(rawKey: string): ParsedPermission {
  const key = rawKey.trim();
  const dotIndex = key.indexOf('.');

  if (dotIndex === -1) {
    return {
      key,
      module: 'General',
      label: toTitleCase(key) || key,
    };
  }

  const moduleSegment = key.slice(0, dotIndex);
  const actionSegment = key.slice(dotIndex + 1).replace(/\./g, ' ');

  const moduleName = toTitleCase(moduleSegment) || 'General';
  const actionName = toTitleCase(actionSegment);
  const label = actionName ? `${actionName} ${moduleName}` : moduleName;

  return {
    key,
    module: moduleName,
    label,
  };
}

/**
 * Converts a human-readable role name (e.g. `"Sales Manager"`) into a URL-safe slug.
 */
export function slugifyRoleName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
