import pg from 'pg';

export type Db = pg.Pool;

// A pool or a single client inside a transaction.
export type Queryable = Pick<pg.Pool, 'query'>;

export function createPool(connectionString: string, schema?: string): Db {
  const pool = new pg.Pool({
    connectionString,
    ...(schema === undefined ? {} : { options: `-c search_path=${schema}` }),
  });

  pool.on('error', (error) => {
    console.error(
      JSON.stringify({ level: 'error', msg: 'idle db client failed', error: error.message }),
    );
  });

  return pool;
}
