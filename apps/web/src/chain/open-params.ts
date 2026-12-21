import { gameLobby } from '@stdg/contracts-ts';
import type { TableParamsInput } from './types';

/**
 * The table params of an `OpenTable` message from the params of the Open a table form.
 *
 * @param params - The params of the form.
 */
export const tableParamsOf = (params: TableParamsInput): gameLobby.TableParams =>
  gameLobby.TableParams.create({
    blind: params.blind,
    turnTime: BigInt(params.turnTime),
    deckCount: BigInt(params.deckCount),
    minPlayers: BigInt(params.minPlayers),
    maxSeats: BigInt(params.maxSeats),
  });
