// A fake server for `stack.test.ts`. It answers each HTTP request on the port of its first argument.
// With the flag `--ignore-term`, it ignores SIGTERM, so only a SIGKILL stops it.
// With the flag `--outside-listener`, it starts the listener in its own process group, as `cf dev`
// starts Vite, and stays alive until a signal. The listener ignores SIGTERM and outlives it.

const port = Number(process.argv[2]);
if (process.argv.includes('--outside-listener')) {
  Bun.spawn(['bun', 'run', import.meta.path, String(port), '--ignore-term'], { stdio: ['ignore', 'ignore', 'ignore'], detached: true }).unref();
  setInterval(() => {}, 1_000);
} else {
  if (process.argv.includes('--ignore-term')) {
    process.on('SIGTERM', () => {});
  }
  Bun.serve({ port, hostname: '127.0.0.1', fetch: () => new Response('ok') });
}
