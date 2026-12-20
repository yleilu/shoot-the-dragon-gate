/** The page that the hash of the URL names (`#/` is the lobby, `#/table/<address>` is a table). */
export type Route = { readonly page: 'lobby' } | { readonly page: 'table'; readonly table: string };

const TABLE_PREFIX = '#/table/';

/** Reads a route from a `location.hash` value. Each hash that names no table gives the lobby. */
export const parseRoute = (hash: string): Route => {
  const table = hash.startsWith(TABLE_PREFIX) ? hash.slice(TABLE_PREFIX.length) : '';

  return table === '' ? { page: 'lobby' } : { page: 'table', table };
};

/** Writes the `location.hash` value of a route. */
export const routeHash = (route: Route): string => (route.page === 'lobby' ? '#/' : `${TABLE_PREFIX}${route.table}`);
