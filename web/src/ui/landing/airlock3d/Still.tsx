// Pre-rendered stills of the 3D airlock scene (AVIF with a WebP fallback, two widths each), made
// by scripts/airlock-stills.mjs from the real scene. Used on phones, under reduced motion, on
// low-power GPUs, as the poster while the scene loads, and as the "How it works" artwork.
import type { ThemeName } from '../../theme/palette';
import type { ShotName } from './story';
import { SHOTS } from './story';

const FILES = import.meta.glob<string>('./stills/*.{avif,webp}', {
  eager: true,
  query: '?no-inline',
  import: 'default',
});

/** The URL of one still file, or undefined if it has not been rendered yet. */
function url(name: ShotName, theme: ThemeName, width: number, ext: 'avif' | 'webp') {
  return FILES[`./stills/${name}-${theme}-${width}.${ext}`];
}

/** One still as a responsive <picture>; decorative (the captions carry the meaning). */
export function Still({
  name,
  theme,
  sizes,
  className,
  eager = false,
}: {
  name: ShotName;
  theme: ThemeName;
  sizes: string;
  className?: string;
  eager?: boolean;
}) {
  const { width, height } = SHOTS[name];
  const half = width / 2;
  const set = (ext: 'avif' | 'webp') =>
    [
      [url(name, theme, half, ext), half],
      [url(name, theme, width, ext), width],
    ]
      .filter(([u]) => u)
      .map(([u, w]) => `${u} ${w}w`)
      .join(', ');
  return (
    <picture>
      <source type="image/avif" srcSet={set('avif')} sizes={sizes} />
      <source type="image/webp" srcSet={set('webp')} sizes={sizes} />
      <img
        src={url(name, theme, width, 'webp')}
        width={width}
        height={height}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className={className}
      />
    </picture>
  );
}
