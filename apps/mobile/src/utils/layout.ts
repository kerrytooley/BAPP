/** Window width (pt) from which we treat the screen as tablet-sized (iPad portrait is 744+). */
export const WIDE_LAYOUT_MIN_WIDTH = 600;

/** Window width (pt) from which a tablet has room for four grid columns (iPad landscape). */
const EXTRA_WIDE_LAYOUT_MIN_WIDTH = 900;

export const isWideLayout = (windowWidth: number): boolean => windowWidth >= WIDE_LAYOUT_MIN_WIDTH;

/** Columns for tile grids: 2 on phones, 3 on portrait tablets, 4 on landscape tablets. */
export const gridColumns = (windowWidth: number): number => {
    if (windowWidth >= EXTRA_WIDE_LAYOUT_MIN_WIDTH) return 4;
    if (isWideLayout(windowWidth)) return 3;
    return 2;
};
