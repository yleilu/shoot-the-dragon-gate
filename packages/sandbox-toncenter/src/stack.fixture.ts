// A fake server for `stack.test.ts`. It answers each HTTP request on the port of its first argument.
// With the flag `--ignore-term`, it ignores SIGTERM, so only a SIGKILL stops it.

const port = Number(process.argv[2]);
if (process.argv.includes('--ignore-term')) {
  process.on('SIGTERM', () => {});
}
Bun.serve({ port, hostname: '127.0.0.1', fetch: () => new Response('ok') });
