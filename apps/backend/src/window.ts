// The TON libraries need `globalThis.window = globalThis` at the entry of the Worker
// (architecture.md, *Maintainer key*). `index.ts` imports this module first, so the assignment runs
// before any TON library module loads.
(globalThis as { window?: unknown }).window = globalThis;
