import { CLIENT_VERSION } from '@/version';

/** The root of the console. */
export const App = (): React.JSX.Element => (
  <main className="min-h-screen p-8">
    <h1 className="text-lg font-bold">Dragon's Gate console</h1>
    <p className="font-mono text-sm text-muted-foreground">v{CLIENT_VERSION}</p>
  </main>
);
