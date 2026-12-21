import { useAtomValue } from 'jotai';
import type { OpenLogEntry, TableView } from '@/chain/types';
import { Spinner } from '@/components/ui/spinner';
import { formatDgs } from '@/game/format';
import { openResultAtom, snapshotAtom } from '@/state/atoms';

const HEAD = 'sticky top-0 bg-card px-2 py-1.5 text-left font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--line)]';
const CELL = 'border-t px-2 py-1.5';

/**
 * The label of the table that an open deployed, for example `Table #0`. Before the table shows in
 * `tables`, the label is its raw address.
 *
 * @param table - The raw address of the table.
 * @param tables - The tables of the snapshot.
 * @returns The label of the table.
 */
export const openedTableLabel = (table: string, tables: readonly TableView[]): string => {
  const view = tables.find(({ address }) => address === table);

  return view === undefined ? table : view.label;
};

const paramsText = ({ blind, minPlayers, maxSeats, turnTime, deckCount }: OpenLogEntry['params']): string =>
  `blind ${formatDgs(blind)} · seats ${minPlayers}–${maxSeats} · turn ${turnTime} s · decks ${deckCount}`;

const codeText = (result: Exclude<OpenLogEntry['result'], { readonly ok: true }>): string =>
  'code' in result ? `${result.code} ` : result.exitCode === null ? '' : `${result.exitCode} `;

const resultText = ({ result }: OpenLogEntry, tables: readonly TableView[]): string =>
  result.ok ? openedTableLabel(result.table, tables) : `${codeText(result)}${result.name}`;

/**
 * The Open log area of the lobby page: each `OpenTable` request of the console, newest first. An open
 * that waits for its result shows as a row with a spinner (demo.md *Reactions*, **Pending actions**).
 */
export const OpenLog = (): React.JSX.Element => {
  const { openLog, tables, pendingOpen } = useAtomValue(snapshotAtom);
  const open = useAtomValue(openResultAtom);
  const waiting = open === null || open.reaction.kind !== 'sending' || open.waiting === undefined ? null : open.waiting;

  return (
    <section aria-labelledby="open-log-heading" className="flex min-h-40 flex-auto flex-col gap-1.5 border-t pt-3">
      <h3 id="open-log-heading" className="text-[13px] font-semibold text-muted-foreground">
        OpenTable requests <span className="font-normal text-[var(--dim)]">· newest first</span>
      </h3>
      <div className="min-h-0 flex-auto overflow-auto">
        <table data-testid="open-log" className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th className={HEAD}>Query</th>
              <th className={HEAD}>Opener</th>
              <th className={HEAD}>Params</th>
              <th className={`${HEAD} text-right`}>Result</th>
            </tr>
          </thead>
          <tbody>
            {waiting === null ? null : (
              <tr data-testid="open-log-waiting">
                <td className={`${CELL} font-mono`}>{pendingOpen === null ? '—' : pendingOpen.queryId.toString()}</td>
                <td className={CELL}>{waiting.opener}</td>
                <td className={`${CELL} font-mono text-muted-foreground`}>{paramsText(waiting.params)}</td>
                <td className={CELL}>
                  <Spinner aria-label="Waits for the reply of the lobby" className="ml-auto" />
                </td>
              </tr>
            )}
            {openLog.length === 0 && waiting === null ? (
              <tr>
                <td colSpan={4} className={`${CELL} text-muted-foreground`}>
                  No request yet. Each open of the form shows here with the answer of the lobby.
                </td>
              </tr>
            ) : (
              openLog.map((entry) => (
                <tr key={entry.queryId.toString()} data-query-id={entry.queryId.toString()}>
                  <td className={`${CELL} font-mono`}>{entry.queryId.toString()}</td>
                  <td className={CELL}>{entry.opener}</td>
                  <td className={`${CELL} font-mono text-muted-foreground`}>{paramsText(entry.params)}</td>
                  <td className={`${CELL} text-right font-mono`}>{resultText(entry, tables)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
