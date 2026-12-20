export type SerialRunner = <T>(job: () => Promise<T>) => Promise<T>;

/** Returns a runner that runs one job at a time, in call order. A failed job does not stop later jobs. */
export const createSerialRunner = (): SerialRunner => {
  let tail: Promise<unknown> = Promise.resolve();

  return <T>(job: () => Promise<T>): Promise<T> => {
    const result = tail.then(job, job);
    tail = result.catch(() => undefined);

    return result;
  };
};
