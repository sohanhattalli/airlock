import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Teach tailwind-merge Airlock's type scale and radii, so `text-caption` (a size) never cancels
// `text-on-accent` (a colour).
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['caption', 'body', 'doc', 'title', 'heading', 'display'],
      radius: ['control', 'card', 'sheet'],
    },
  },
});

/** Joins class names and resolves Tailwind conflicts so the last class wins. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
