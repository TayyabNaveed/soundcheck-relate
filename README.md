# Soundcheck

**Rehearse a hybrid conference from every seat.**

An online viewer asks a question. The room needs to hear it. The remote panelist needs to hear it too. Send the same mix back to the viewer and they hear their own voice.

Soundcheck lets an event crew catch that mistake before doors open. Change who needs to hear whom, listen to the proposed mix, and trace the signal through the mixer. You can also disconnect a cable in the simulation and see exactly who loses audio.

[Run locally](#run-locally) · [Try a rehearsal](#try-a-rehearsal) · [Explore the graph](docs/graph.md)

![Soundcheck showing a hybrid panel, two room speakers and all twelve listening checks passing](docs/rehearsal.png)

## Run locally

Use Node.js 24 with npm and a recent Chrome browser. Headphones make it easier to hear the changes. No audio equipment, microphone permission, database server, account or API key is required.

```sh
git clone https://github.com/TayyabNaveed/soundcheck-relate.git
cd soundcheck-relate
npm ci
npm start
```

Open **[http://127.0.0.1:4173](http://127.0.0.1:4173)**. Keep the terminal running. Press Ctrl+C to stop.

The install downloads the pinned Relate package. After installation the rehearsal runs locally. Use the server URL so the browser can load the worker and WebAssembly module.

## Try a rehearsal

Select **Set up rehearsal**, keep the default panel, then select **Build with Relate**. Press **Play** to start the sample voices.

| Action | What to listen or look for |
| --- | --- |
| Enable **Online audience** and select **Apply changes**. | Viewers can follow the discussion. |
| Select **Remote guest** under **Listen as**, then enable **Viewers can ask questions**. | A new source needs a route to the guest and the room. |
| Compare **Listen before fix** and **Hear proposed mix**. | The missing question becomes audible. Watch the level meter as the viewer speaks. |
| Select **Apply changes**. Switch between **Room** and **Online audience** during the question. | The room hears the question. The viewer’s own return stays silent during their question. This is called a *mix-minus* feed. |
| Open **View Relate graph**. | Follow the highlighted route and expand the queries to inspect the evidence. |
| Close the graph and open **What could break?** | Simulate a failure, inspect the affected listeners, then select **Restore setup**. |

For a second experiment, compare losing one of two room speakers with losing the only speaker. A missing connection matters when it removes the **last working path** to a listener.

## Why a graph?

A mixer setting alone cannot tell you whether a viewer hears an echo. The answer depends on every enabled connection between that viewer’s input and return. The same reachability check answers three questions.

- **Delivery** — Is there at least one path to everyone who needs the signal?
- **Exclusion** — Are there zero paths back to the caller who produced it?
- **Resilience** — Which passing checks fail if one connection or send disappears?

![Relate graph highlighting the online question through the mixer to the room](docs/graph.png)

[Relate](https://github.com/relatedb/relate) runs as WebAssembly in a browser worker. It matches compatible ports and cables, traverses routes, joins routes to listening rules and checks the resulting mix. JavaScript selects compatible assignments, compares changes and drives Web Audio from the returned paths. The diagram and the sound use the same routing results.

Read the [graph walkthrough](docs/graph.md) for the actual Cypher, failure simulation and source map.

## Troubleshooting

- **No sound** — Press Play, check the selected seat and wait for the next speaker. Try Room as a reference. A caller’s own voice should disappear on their return.
- **Port occupied** — Stop the other server or run `SOUNDCHECK_PORT=4174 npm start` and open that port.
- **Unexpected setup** — Select Start over or reload. The rehearsal lives in memory.
- **No available microphone** — Room questions share one of four modeled microphone inputs. Reduce the panel size to free one.

## Scope and credits

Soundcheck simulates mono routing on a subset of an X32 Rack, with a separate USB interface per call and direct monitoring off. Online questions share one moderated feed. Some roles reuse sample voices. Attendance describes the event and does not predict acoustic coverage. The app does not control hardware, model acoustic feedback or guarantee an optimal patch. Verify the physical setup at the venue.

Built for the [Relate by Neo4j Hackathon](https://relate.devpost.com/). The only npm runtime dependency is [@relate/relate-wasm 1.4.0](https://www.npmjs.com/package/@relate/relate-wasm/v/1.4.0) (Apache-2.0). Node.js serves the files. Browser Web Workers, SVG and Web Audio handle computation, drawing and playback.

The rehearsal uses four synthetic voices generated with [TTSMaker](https://ttsmaker.com/) under its [audio usage terms](https://ttsmaker.com/terms-of-service). The online viewer introduces themselves as joining remotely. The room microphone uses a shorter cut of the same question. FFmpeg trims the recordings and balances playback levels. All audio ships with the demo.

OpenAI Codex assisted development, testing and documentation. The landing illustration was generated with OpenAI image generation. No AI model runs during rehearsal. The screenshots come from the working application.
