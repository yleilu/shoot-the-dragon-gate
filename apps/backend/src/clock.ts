/** The current time in Unix milliseconds. The backend reads its clock only here, so a test can fake it. */
export const nowMs = (): number => Date.now();
