import { getLanguage } from './language';

/**
 * The shape a translation must have: the English object's keys, nesting, tuple lengths and function
 * signatures, with every string widened (English objects are `as const`, so their strings are
 * literal types). A key missing from, or extra in, a translation fails typecheck.
 */
export type Shape<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends (...args: infer A) => infer R
        ? (...args: A) => Shape<R>
        : T extends object
          ? { [K in keyof T]: Shape<T[K]> }
          : T;

function isPlainObject(value: unknown): value is Record<PropertyKey, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * One set of strings in every language, read through the language in use *at the moment a string
 * is read*. `navStrings.banner.then` is English or Spanish depending on the setting right now, so
 * call sites (and module-level `const t = routingStrings.route`) need no change, and the type is
 * the English object's, so nothing about autocomplete or checking changes either.
 *
 * Nested objects come back as views onto the same path, so a reference kept from before a language
 * change follows it. Strings, arrays and functions are the translation's own values.
 */
export function localize<T extends object>(en: T, es: Shape<T>): T {
  const trees = { en, es } as const;
  const views = new Map<string, object>();

  const resolve = (path: readonly string[]): unknown => {
    let node: unknown = trees[getLanguage()];
    for (const key of path) {
      if (!isPlainObject(node)) return undefined;
      node = node[key];
    }
    return node;
  };

  const view = (path: readonly string[]): object => {
    const id = path.join('\u0000');
    let found = views.get(id);
    if (!found) {
      found = new Proxy(
        {},
        {
          get(_target, prop) {
            if (typeof prop === 'symbol') return undefined;
            const value = (resolve(path) as Record<string, unknown> | undefined)?.[prop];
            return isPlainObject(value) ? view([...path, prop]) : value;
          },
          has: (_target, prop) => {
            const node = resolve(path);
            return isPlainObject(node) && prop in node;
          },
          ownKeys: () => {
            const node = resolve(path);
            return isPlainObject(node) ? Reflect.ownKeys(node) : [];
          },
          getOwnPropertyDescriptor: (_target, prop) => {
            const node = resolve(path);
            if (!isPlainObject(node) || !Object.prototype.propertyIsEnumerable.call(node, prop)) {
              return undefined;
            }
            return { value: Reflect.get(node, prop), enumerable: true, configurable: true };
          },
        },
      );
      views.set(id, found);
    }
    return found;
  };

  return view([]) as T;
}
