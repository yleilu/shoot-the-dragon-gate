import type { Page } from '@playwright/test';
import { openConsole } from './support/console';
import { openTable, tableRows } from './support/lobby';
import { closePopover, expectReaction, logLength, settledReaction, submitAmount } from './support/reaction';
import type { BalanceAction, ExpectedReaction } from './support/reaction';
import { openTestTable } from './support/table';
import { expect, test } from './support/test';

// demo.md *Misuse cases* 25 to 28: amount texts that no message can carry, in the Deposit field,
// the Withdraw field and the blind field. Each one is a console refusal and sends no message.

const NOT_A_NUMBER = ['', 'abc', '1,5', '1.2.3', '.5'] as const;

const amountCases: readonly (readonly [string, ExpectedReaction])[] = [
  ['-5', { code: 'C2 NegativeAmount', why: '"-5" is less than 0.', fix: 'Type an amount of 0 or more.' }],
  ...NOT_A_NUMBER.map(
    (text) =>
      [
        text,
        {
          code: 'C1 NotAnAmount',
          why: `"${text}" is not a number. A DGS amount is digits with an optional point, for example 2.5.`,
          fix: 'Type a number, for example 2.5.',
        },
      ] as const,
  ),
  ['0.0000000001', { code: 'C3 TooManyDecimals', why: '"0.0000000001" has 10 decimals. DGS has 9 decimals.', fix: 'Type 9 decimals or fewer.' }],
  [
    '2000000000000000000000000000',
    {
      code: 'C4 AmountTooLarge',
      why: '"2000000000000000000000000000" is more than the largest amount that a message can carry.',
      fix: 'Type a smaller amount.',
    },
  ],
];

/** Runs each case in one field: `submit` types the text and presses the action, and gives the reaction scope. */
const checkEachCase = async (page: Page, submit: (text: string) => Promise<Parameters<typeof expectReaction>[0]>, testId: string): Promise<void> => {
  const sent = await logLength(page);

  await amountCases.reduce(async (previous, [text, expected]) => {
    await previous;
    await expectReaction(await submit(text), testId, expected);
  }, Promise.resolve());

  expect(await logLength(page)).toBe(sent);
};

(['Deposit', 'Withdraw'] as const satisfies readonly BalanceAction[]).forEach((action) => {
  test(`demo#8 cases 25 to 28: the ${action} field refuses each amount text that no message can carry, and sends nothing`, async ({
    page,
  }) => {
    await openTestTable(page);

    await checkEachCase(page, (text) => submitAmount(page, 'Alice', action, text), 'popover-result');

    await closePopover(page);
    await expect(page.getByTestId('row-result-Alice')).toHaveText('C4 AmountTooLarge');
  });
});

test('demo#8 cases 25 to 28: the blind field refuses each amount text that no message can carry, and opens no table', async ({
  page,
}) => {
  await openConsole(page);
  const form = page.getByTestId('open-form');

  await checkEachCase(
    page,
    async (text) => {
      await form.getByLabel('Blind (DGS)').fill(text);
      await openTable(page);
      await settledReaction(form, 'open-result');

      return form;
    },
    'open-result',
  );

  await expect(page.getByTestId('open-log').locator('[data-query-id]')).toHaveCount(0);
  await expect(tableRows(page)).toHaveCount(1);
});
