import { describe, expect, test } from 'bun:test';
import { parseRoute, routeHash } from './route';

const TABLE = '0:4f1c00000000000000000000000000000000000000000000000000000000beef';

describe('route', () => {
  test('demo#1 parseRoute reads the lobby route and the table route', () => {
    expect(parseRoute('')).toEqual({ page: 'lobby' });
    expect(parseRoute('#/')).toEqual({ page: 'lobby' });
    expect(parseRoute(`#/table/${TABLE}`)).toEqual({ page: 'table', table: TABLE });
  });

  test('demo#1 parseRoute gives the lobby for an unknown hash', () => {
    expect(parseRoute('#/seat/1')).toEqual({ page: 'lobby' });
    expect(parseRoute('#/table/')).toEqual({ page: 'lobby' });
  });

  test('demo#1 routeHash writes the hash that parseRoute reads', () => {
    expect(routeHash({ page: 'lobby' })).toBe('#/');
    expect(routeHash({ page: 'table', table: TABLE })).toBe(`#/table/${TABLE}`);
    expect(parseRoute(routeHash({ page: 'table', table: TABLE }))).toEqual({ page: 'table', table: TABLE });
  });
});
