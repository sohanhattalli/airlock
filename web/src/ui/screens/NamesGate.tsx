import { ShieldAlert } from 'lucide-react';
import { Button } from '../primitives/Button';
import { Dialog, DialogContent } from '../primitives/Dialog';

/**
 * Basic shield only: before the first cloud call, lists name-like text the masking leaves
 * visible and asks. "Mask these" is the default (focused) action; sending them as written needs
 * an explicit "Send anyway".
 */
export function NamesGate({
  names,
  onMask,
  onSendAnyway,
  onCancel,
}: {
  names: readonly string[];
  onMask: () => void;
  onSendAnyway: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={names.length > 0} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent
        title="These look like names and are not masked"
        description="Without the on-device model, Airlock cannot check them. If you continue as they are, they will be sent to the cloud as written."
      >
        <ul className="flex flex-col gap-1.5">
          {names.map((n) => (
            <li key={n} className="flex items-center gap-2 text-body text-fg">
              <ShieldAlert className="size-4 shrink-0 text-sev-medium" aria-hidden="true" />
              {n}
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onSendAnyway}>
            Send anyway
          </Button>
          <Button variant="primary" onClick={onMask} autoFocus>
            Mask these
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
