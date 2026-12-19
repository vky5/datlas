---
id: 20261012-scheduler-retry
title: Scheduler retries a placement on another worker when one refuses
level: detail
system: scheduler
status: proposed
date: 2026-10-12
tags: [scheduler]
realizes: [20261001-scheduler-random]
supersedes: []
---
## Decision
When a worker refuses a replica, the scheduler picks another worker and tries once more before reporting the deploy as failed.

## Example
1. A deploy asks for `replicas: 1` and the scheduler picks worker-2.
2. worker-2 is out of memory and refuses.
3. The scheduler picks worker-3, which starts the replica.
4. The placement is written to `mapping.yaml` with worker-3.

## Why
- One full worker should not fail a whole deploy.

## Alternatives rejected
- **Retry the same worker**: it refused for a reason that a second try won't fix.

## Diagram
```flowreel
theme: light
blocks:
  sched: {label: Scheduler}
  w2: {label: worker-2}
  w3: {label: worker-3}
  map: {label: mapping.yaml, shape: rect}
arrows:
  - sched -> w2
  - sched -> w3
  - sched -> map dashed
steps:
  - sched -> w2
  - [w2 -> sched red, say "worker-2 refuses"]
  - sched -> w3
  - w3 -> sched green
  - sched -> map
```
