import type { StateMessage } from '@stdg/backend-api';

export const Status = (state: StateMessage) => <div>{state.tableStatus}</div>;
