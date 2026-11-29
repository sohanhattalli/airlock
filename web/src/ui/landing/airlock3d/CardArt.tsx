// The "How it works" card artwork when the 3D airlock is on: stills rendered from the same scene,
// so the cards and the story share one art direction. Decorative; the card text carries the meaning.
import { useTheme } from '../../shell/theme';
import { Still } from './Still';
import type { ShotName } from './story';

/** One card's artwork, filling the card's illustration frame. */
export function CardArt({ name, wide }: { name: ShotName; wide: boolean }) {
  const theme = useTheme();
  return (
    <Still
      name={name}
      theme={theme}
      sizes={wide ? '(min-width: 768px) 66vw, 100vw' : '(min-width: 768px) 33vw, 100vw'}
      className="absolute inset-0 size-full object-cover"
    />
  );
}
