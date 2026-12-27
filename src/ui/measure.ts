import type {Measure} from '../lib/stack';

const pen = document.createElement('canvas').getContext('2d')!;

/** Real text widths from the browser. Load the fonts before trusting the result. */
export const measure: Measure = (text, size, family, weight) => {
  pen.font = `${weight} ${size}px "${family}"`;
  return pen.measureText(text).width;
};
