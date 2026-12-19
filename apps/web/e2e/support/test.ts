import { expect, test as base } from '@playwright/test';

interface NetworkGuard {
  readonly blockedUrls: readonly string[];
}

/**
 * The Playwright `test` with a network guard. A request to the origin of `baseURL` continues.
 * Each other request is aborted and recorded. After each test, the guard fails the test when
 * the record is not empty.
 */
export const test = base.extend<{ networkGuard: NetworkGuard }>({
  networkGuard: [
    async ({ context, baseURL }, use) => {
      const allowedOrigin = new URL(baseURL ?? 'http://localhost').origin;
      const blockedUrls: string[] = [];

      await context.route('**/*', async (route) => {
        const url = route.request().url();

        if (new URL(url).origin === allowedOrigin) {
          await route.continue();

          return;
        }

        blockedUrls.push(url);
        await route.abort();
      });
      await use({ blockedUrls });

      expect(blockedUrls, 'requests outside the local server').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
