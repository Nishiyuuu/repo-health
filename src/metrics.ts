// A very small metrics registry that can print the Prometheus text format.

type Labels = Record<string, string>;

function labelText(labels: Labels): string {
  const entries = Object.entries(labels).sort(([a], [b]) => a.localeCompare(b));

  if (entries.length === 0) {
    return '';
  }

  const parts = entries.map(
    ([key, value]) => `${key}="${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`,
  );

  return `{${parts.join(',')}}`;
}

export class Metrics {
  private readonly counters = new Map<string, number>();
  private readonly gauges = new Map<string, number>();
  private readonly help = new Map<string, string>();

  describe(name: string, text: string): void {
    this.help.set(name, text);
  }

  increment(name: string, labels: Labels = {}, by = 1): void {
    const key = `${name}${labelText(labels)}`;

    this.counters.set(key, (this.counters.get(key) ?? 0) + by);
  }

  set(name: string, value: number, labels: Labels = {}): void {
    this.gauges.set(`${name}${labelText(labels)}`, value);
  }

  value(name: string, labels: Labels = {}): number | undefined {
    const key = `${name}${labelText(labels)}`;

    return this.counters.get(key) ?? this.gauges.get(key);
  }

  render(): string {
    const lines: string[] = [];
    const seen = new Set<string>();

    for (const [type, store] of [
      ['counter', this.counters],
      ['gauge', this.gauges],
    ] as const) {
      for (const [key, value] of [...store.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        const name = key.split('{')[0] ?? key;

        if (!seen.has(name)) {
          const text = this.help.get(name);

          if (text !== undefined) {
            lines.push(`# HELP ${name} ${text}`);
          }

          lines.push(`# TYPE ${name} ${type}`);
          seen.add(name);
        }

        lines.push(`${key} ${value}`);
      }
    }

    return `${lines.join('\n')}\n`;
  }
}
