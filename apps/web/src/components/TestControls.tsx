import { useAtomValue } from 'jotai';
import type { TableView } from '@/chain/types';
import { ChainTimeControl } from '@/components/ChainTimeControl';
import { NextCardsPopover } from '@/components/NextCardsPopover';
import { chainAtom } from '@/state/atoms';

/**
 * The test controls of a table page (demo.md *Test controls*): the next cards control and the
 * chain time control. They show only when the chain connection has test controls (simulated mode).
 */
export const TestControls = ({ table }: { readonly table: TableView }): React.JSX.Element | null => {
  const { testControls } = useAtomValue(chainAtom);
  if (testControls === null) {
    return null;
  }

  return (
    <div data-testid="test-controls" className="flex flex-wrap items-center gap-3">
      <span className="text-[13px] text-muted-foreground">Test controls</span>
      <NextCardsPopover table={table} testControls={testControls} />
      <ChainTimeControl testControls={testControls} />
    </div>
  );
};
