import { openConsole, tick } from './support/console';
import { expect, test } from './support/test';

const RAW_ADDRESS = /^0:[0-9a-f]{64}$/;

test('demo#6 the lobby status bar shows the maintainer status', async ({ page }) => {
  await openConsole(page);
  const statusBar = page.getByTestId('status-bar');

  await expect(statusBar.getByTestId('maintainer-address')).toHaveAttribute('title', RAW_ADDRESS);
  await expect(statusBar.getByTestId('maintainer-ton')).toHaveText('1.000');
  await expect(statusBar.getByTestId('maintainer-sent')).toHaveText('0');
  await expect(statusBar.getByTestId('maintainer-state')).toHaveText('ok');
  await expect(statusBar.getByRole('button', { name: 'Faucet +10 TON' })).toBeVisible();
  await expect(statusBar.getByTestId('chain-time')).toHaveText('12:00:00');
  await expect(statusBar.getByTestId('time-offset')).toHaveText('0');

  await tick(page, 3);

  await expect(statusBar.getByTestId('chain-time')).toHaveText('12:00:03');
});
