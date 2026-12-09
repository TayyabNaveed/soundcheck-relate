# How Soundcheck decides who hears a question

[Back to the rehearsal](../README.md)

Consider one viewer asking a question. Their playback enters the desk through an interface. The desk can send it to the room and to each call. A cable can be connected even while the corresponding mixer send is off. Soundcheck therefore distinguishes **possible routes** from **active routes**.

## 1. Build the patch

[graph.js](../graph.js) creates an in-memory Relate database for each evaluation. The worker reuses the loaded WebAssembly runtime and releases each database after returning the results.

| Graph element | Meaning |
| --- | --- |
| `Point` | A source, port, mixer stage or listener. A person can have separate source and listener points. |
| `Cable` | An inventory item with connector ends and an allocation state. |
| `FEEDS` | A directed signal link. Its properties identify the link, whether it is enabled and which resource it depends on. |
| `Rule` | A source and listener pair with a boolean requirement. True means delivery, false means exclusion. |

The ports query matches unused outputs, inputs and cables by signal type and connector. JavaScript preserves compatible assignments and chooses among matches. The resulting connections become directed links.

## 2. Find and verify the sends

Relate traverses possible paths and joins their endpoints to rules. It returns the mixer sends on those paths. JavaScript removes forbidden sends from the required set. Relate then traverses the proposed active mix. Soundcheck rejects a proposal if any rule still fails.

This is the active-path query from [the query definitions](../graph.js). The nine-hop bound fits the modeled desk. A larger topology would need its own bound and tests.

```cypher
MATCH p = (s:Point)-[:FEEDS*1..9]->(d:Point)
WHERE s.kind = 'source' AND d.kind = 'listener'
  AND all(r IN relationships(p) WHERE r.enabled AND (r.resource = '' OR r.resource <> $cut))
RETURN s.person AS source, d.person AS listener,
  [n IN nodes(p) | n.id] AS points,
  [r IN relationships(p) | r.id] AS links
```

With an empty `$cut`, every enabled route qualifies. The returned IDs explain the route in the graph. For a required pair, one or more matching rows passes. For an excluded pair, any matching row fails.

| Online question destination | Expected result after applying |
| --- | --- |
| Room | At least one active path |
| Remote guest | At least one active path |
| Online audience return | No active path |

The accepted setup stays available while a change is pending. Previewing a mix lets the operator hear the difference before applying it.

## 3. Rehearse a failure

![Connections ranked by newly broken listening checks](failures.png)

For each enabled resource, Soundcheck binds its ID to `$cut` and repeats the traversal. It counts rules that passed before the cut and fail afterward. Two speaker paths can protect the same room delivery. Losing their shared upstream signal can still silence both.

The ranking measures impact on listening rules. It makes no prediction about how likely a component is to fail. Only one resource is removed at a time.

## Follow the implementation

| File | Responsibility |
| --- | --- |
| [app.js](../app.js) | Collect requirements, manage edits and previews, render the stage, checks and graph. |
| [worker.js](../worker.js) | Load Relate WASM off the UI thread and return each evaluation. |
| [graph.js](../graph.js) | Build inventory and rules, run Cypher, verify mixes and rank failures. |
| [audio.js](../audio.js) | Open a sample’s gain when its source reaches the selected listener. Parallel paths do not double playback volume. |
| [serve.js](../serve.js) | Serve an explicit list of demo files and engine resources on loopback. |
