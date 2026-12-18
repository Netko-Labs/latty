/** A drag stays with whoever received its press. The terminal can switch
 * tracking modes at any time, including between mouse down and up. */
import type { PointerInfo } from '@mirinjs/metal';
import type { Screen } from './screen.ts';

export interface MouseInput {
  t: 'mouse';
  phase: PointerInfo['phase'] | 'wheel';
  x: number;
  y: number;
  ctrl: boolean;
  alt: boolean;
  lines?: number;
}

export class MouseRoute {
  #local = true;
  #at = { x: 0, y: 0 };

  pointer(
    mode: Screen['mouse'],
    event: PointerInfo,
    position: { x: number; y: number },
    cell: { width: number; height: number },
  ): MouseInput | 'select' | null {
    // The PTY uses integer cell sizes even when the host measured a fractional advance.
    this.#at = {
      x: (position.x / cell.width) * Math.max(1, Math.round(cell.width)),
      y: (position.y / cell.height) * Math.max(1, Math.round(cell.height)),
    };
    if (event.phase === 'down') this.#local = !mode || event.modifiers?.shift === true;
    if (event.phase === 'hover') {
      if (mode !== 'any' || event.modifiers?.shift) return null;
    } else if (this.#local) return 'select';
    else if (!mode) return null;

    return {
      t: 'mouse',
      phase: event.phase,
      ...this.#at,
      ctrl: event.modifiers?.control === true,
      alt: event.modifiers?.alt === true,
    };
  }

  /** Metal reports wheel deltas alone. Use the latest position within the grid. */
  wheel(dy: number): MouseInput {
    return {
      t: 'mouse',
      phase: 'wheel',
      ...this.#at,
      lines: Number.isInteger(dy) ? dy * 3 : dy,
      ctrl: false,
      alt: false,
    };
  }
}
