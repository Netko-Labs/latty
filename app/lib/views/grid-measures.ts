import { SPACE } from '@dashios/ui';

/** The ground's room left and right of the grid (the left holds the commands' marks), and above and below. */
export const MARGIN = SPACE.inset;
export const GRID_TOP = SPACE.s;
/** Both sides together: what fitting a grid to the window subtracts. */
export const GRID_INSET = { width: MARGIN * 2, height: GRID_TOP * 2 } as const;
