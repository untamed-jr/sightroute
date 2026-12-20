/** WCAG 2 relative luminance of a #RRGGBB color. */
export function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG 2 contrast ratio of two #RRGGBB colors, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Evaluates the few MapLibre expression forms the app's camera styles use (`get`, `concat`,
 * `match`) for one feature's properties. Anything else is returned as is.
 */
export function evaluate(expr: unknown, props: Record<string, unknown>): unknown {
  if (!Array.isArray(expr)) return expr;
  const [op, ...args] = expr as [string, ...unknown[]];
  if (op === 'get') return props[args[0] as string];
  if (op === 'concat') return args.map((a) => String(evaluate(a, props))).join('');
  if (op === 'match') {
    const input = evaluate(args[0], props);
    for (let i = 1; i + 1 < args.length; i += 2) {
      const label = args[i];
      if (Array.isArray(label) ? label.includes(input) : label === input) {
        return evaluate(args[i + 1], props);
      }
    }
    return evaluate(args[args.length - 1], props);
  }
  throw new Error(`evaluate: unsupported expression ${String(op)}`);
}
