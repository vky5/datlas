# Writing a flowreel diagram

flowreel draws blocks with dots moving between them, in order. It is the right diagram when **the order of messages is the point**: a request bouncing between services, a retry, a cache miss then a hit. For structure (what talks to what), use D2 or Mermaid instead.

In a decision, put it under `## Diagram` as a fenced block:

````
```flowreel
blocks:
  client: Client
  api: API
  cache: Cache
arrows:
  - client -> api
  - api <-> cache
steps:
  - client -> api
  - api -> cache
  - [cache -> api red, say "cache miss"]
```
````

A standalone diagram is a file named `<name>.flow.yaml` anywhere in the project. datlas shows it under Diagram files.

## The three parts

**`blocks`**: the boxes. The key is the name used everywhere else; the value is its settings.

```yaml
blocks:
  api: API                                  # just a label
  db: {label: Postgres, shape: circle}      # shapes: box (default), rect, pill, circle
  queue: {label: Jobs, colour: purple}      # colour = outline; fill and text also exist
  worker: {right-of: queue, gap: 60}        # placed beside another block: right-of, left-of, above, below
  backup: {label: Backup, hidden: true}     # starts invisible; reveal it with a step
```

Leave out `size` too: a block grows to fit its label (circles wrap a long label onto two lines). Leave out positions: flowreel places blocks so the dots travel the shortest distance. Pin one only when the layout reads wrong (`at: [120, 200]` in pixels, or `at: [0.25, 0.5]` as shares of the canvas).

**`arrows`**: the lines that are always drawn. Dots follow them, curves included.

```yaml
arrows:
  - client -> api                  # arrowhead at api
  - api <-> cache curve=0.2        # both ends, bent
  - api -- db dashed               # plain line, no heads
  - api -> queue "enqueue"         # a label in quotes
  - worker -> db flow              # dashes keep moving: "this link is busy"
```

**`steps`**: what happens, top to bottom.

```yaml
steps:
  - client -> api                       # a dot from client to api, 1 second
  - api -> db 0.6s green                # time and colour
  - [api -> cache, api -> db]           # a list runs at the same time
  - say "cache miss" 1.2s               # a caption at the bottom
  - show backup                         # fade a hidden block in; also: hide backup
  - move worker to 0.8,0.5 1s           # slide a block somewhere new
  - pause 0.5s
  - api -> db "SELECT *"                # a label that rides on the dot
  - db -> api 8s teal &                 # &: start this and carry on; the next step doesn't wait
  - pulse db 1.2s                       # the block works by itself: its outline breathes
  - set db green "ready"                # change a block: outline colour, fill=, text= or label
  - set api -> db flow                  # change an arrow: flow / noflow, dashed / solid, a colour
  - repeat 3 [db -> api 0.4s blue]      # the bracket, three times over
```

What each one is for:

- **Label on a dot** when the reader needs to know what is being sent, and always when two dots move at once.
- **`&`** for something long that overlaps later steps, like a download running while other requests happen. Without it, a `[...]` list waits for its slowest part.
- **`set`** to show a state change: a task finishing (`set job green "done"`), a link becoming busy (`set a -> b flow`) and quiet again (`noflow`).
- **`pulse`** when a block does work by itself (looks something up, computes). Don't draw a round trip to a made-up block for that.
- **`repeat`** instead of copying the same line. For several steps repeated together:

```yaml
  - repeat: 3
    steps:
      - client -> api
      - api -> client
```

Colours: `amber orange red pink purple blue cyan teal green white grey black`, or six hex digits like `5cc8ff`. Use colour for meaning, not decoration: for example red for a failure and green for data coming back.

## Top-level settings (all optional)

```yaml
theme: light        # dark (default) or light
style: minimal      # minimal (default, flat) or glow (gradients, glow, comet tails)
size: [720, 400]    # canvas in pixels
title: Cache-aside read
```

For datlas, prefer `theme: light` so the diagram matches the light sheet other diagrams sit on, and keep the default `minimal` style.

## Rules

- **Never write `#` before a hex colour.** YAML treats ` #` as the start of a comment, so `red` works but `#ff0000` silently disappears. Write `ff0000`.
- **Never put `: ` inside a step.** `say "note: hi"` is read as a setting and fails. Rephrase without the colon.
- Block names are one word (`api`, `order_db`); the label is what people see.
- Keep it small: about 3 to 6 blocks and 4 to 10 steps. A story's diagram should be readable in one loop.
- Every name used in `arrows` and `steps` must be a block.

## Check it

If the `flowreel` command is available, save the block to a temp file and run:

```
npx -y @vky5/flowreel@^0.2.0 /tmp/check.yaml
```

It prints `wrote /tmp/check.svg (… loop)` when the scene is valid, or a one-line message saying exactly what is wrong (`step 'A -> B': there's no block called 'B'`). Fix and re-run until it writes the SVG. Without the command, datlas shows the same message in place of the diagram.
