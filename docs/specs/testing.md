---
title: Testing
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/principles]]"
  - "[[docs/specs/repository]]"
---

# Testing

## Requirements

### Purpose
This spec sets how the tests prove each intent (principle 4) with no human step (principle 8).

### Intent

## Design

## Acceptance criteria

## Open questions

- What do the four test layers hold: rules table, flow, money and invariants?
- How do the tests control the seed with `testing.setRandomSeed`?
- How do fuzz tests check the money invariant (principle 2)?
- What are the thresholds for coverage and for mutation tests?
- Which CI runs the tests?
