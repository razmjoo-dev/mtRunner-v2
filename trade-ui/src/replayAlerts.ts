/**
 * The box alerts during a replay. The chart does not tell an indicator's alert channels while it replays (its bars are not of
 * the market), so the app reads the flags itself on each step the replay shows. Pure: main.ts does the telling.
 */

/** A replay step, as the chart reports it (`replayStep`). */
export interface ReplayStep {
  /** The bar the replay shows now, in the chart's bars. */
  barIndex: number;
  /** When that bar opened. */
  time: number;
  /** What moved the replay: the clock (`play`), a jump (`seek`), or the bars under it changing (`series`). */
  cause?: 'play' | 'seek' | 'series';
}

/** Whether an indicator's flag is up in a bar's values (a box is made there). */
export function flagUp(entry: unknown, key: string): boolean {
  const value = (entry as Record<string, unknown> | null | undefined)?.[key];
  return typeof value === 'number' && value >= 0.5;
}

/** Each box alert is told once per bar it is made on, as the replay reaches that bar; a jump tells none and starts again from there. */
export class ReplayBoxAlerts {
  private told = new Map<string, number>();

  /**
   * The ids (`instanceId|key`) of the alerts to tell for this step: those whose flag is up on the bar shown and that have not
   * been told for that bar yet.
   */
  due(step: ReplayStep, candidates: { id: string; flagged: boolean }[]): string[] {
    if (step.cause === 'seek') {
      this.reset();
      return [];
    }
    const out: string[] = [];
    for (const { id, flagged } of candidates) {
      if (!flagged || this.told.get(id) === step.time) continue;
      this.told.set(id, step.time);
      out.push(id);
    }
    return out;
  }

  /** Forgets what was told: a replay that stops, or jumps. */
  reset(): void {
    this.told.clear();
  }
}
