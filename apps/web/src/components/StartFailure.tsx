import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface StartFailureProps {
  /** The error that stopped the start of the simulated chain. */
  readonly error: Error;
}

/** The frame of the start view with the failure line and the Reload button (demo.md *Page layout*). */
export const StartFailure = ({ error }: StartFailureProps): React.JSX.Element => (
  <div className="flex min-h-screen flex-col">
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-b bg-card px-8 py-3">
      <h1 className="text-[17px] font-bold">Shoot the Dragon's Gate</h1>
      <Badge className="rounded-md border-transparent bg-[#222226] text-muted-foreground">simulated chain · offline</Badge>
    </header>
    <main className="mx-auto flex w-full max-w-[1360px] flex-auto flex-col items-start gap-4 px-8 pt-6">
      <p role="alert" className="text-sm text-muted-foreground">{`⚠ The simulated chain did not start. ${error.name}: ${error.message}.`}</p>
      <Button onClick={() => window.location.reload()}>Reload</Button>
    </main>
  </div>
);
