# MCP

What an MCP server is, how Kepler adds one, what an approval means, and where each claim is proved.

An MCP server is a program that offers tools over one of two transports: a child process speaking
JSON lines on its stdio, or an HTTP endpoint speaking Streamable HTTP. Kepler is a client. The
protocol work is `@modelcontextprotocol/sdk` (MIT, pinned 1.32.2); the parts this repository owns are
the deadline on every step, the classification of every failure into one sentence, the registry and
the approval rule.

## The security model

- **The config file never holds a secret.** `mcp.json` in the profile holds a server's id, name,
  transport, command (or URL), argument list, the *names* of environment variables, and the tools a
  person approved. Values go to the login keychain under `kepler-mcp-<id>`, as one JSON object, and
  the list says only `hasSecret: true`.
- **An approval is per server and per tool.** Approving `search_models` does not approve the
  `delete_dataset` a server adds next month. The check runs in the registry, so the settings button
  and the agent's tool take the same door.
- **Nothing is called before it is approved.** The registry checks existence, then enabled, then
  approval, and only then opens a connection: a refusal costs no process and no network.
- **A server's stderr is not inherited.** A banner printed by somebody else's program is noise nobody
  asked for; the failure sentences already carry what matters.

## What a person does

1. Add a server: a name and either a command with arguments (stdio) or a URL (http). The Hugging Face
   preset (`https://huggingface.co/mcp`) is one press; its tools need a token, which goes in the
   server's secret field and therefore into the keychain.
2. Turn it on. The row lists its transport and, once it answers, its tool count.
3. Approve the tools they want. Each tool appears with the description and schema the server
   published.
4. Use them — from the agent, whose `mcp_call` tool carries the approved list and each tool's schema.

## What the agent sees

One tool, `mcp_call`, declared in `src/main/mcp/tools.ts`. Its description is rebuilt for every
catalogue read and every run: it lists each approved tool by its stable id (`mcp.<server>.<tool>`)
with the schema the server published. The call takes the id and a JSON object of arguments.

Why one tool rather than one per server tool: this catalogue is typed — an argument is a string, a
number or a boolean — and an MCP schema is arbitrary JSON. Presenting them natively would mean
widening the shared tool type for every server, and dropping the schema would leave the model guessing
at arguments. The single tool keeps the catalogue honest and still tells the model exactly what exists
and what shape its arguments take. Native per-tool declaration is the follow-up when the catalogue's
type grows an opaque schema.

## Failure sentences

Every one of these is produced by `refusalOf` in `src/main/mcp/client.ts`, and each names the fact
rather than the transport:

| What happened | What a person reads |
| --- | --- |
| the command is not on the machine | the server could not be started, and the command is what to check |
| the endpoint refuses the connection | the server could not be reached, and the sentence quotes the socket's own reason |
| the program is not an MCP server | it answered, but not with an MCP handshake |
| it speaks another protocol version | it speaks a version this build does not, and nothing was called |
| it died mid-call | it stopped while the call was running, and its row can start it again |
| it never answers | the deadline passed and the call was abandoned, not left waiting |

No sentence carries a stack; `tests/mcp-client.test.ts` asserts that on the paths it can reach.

## Where it is proved

- `tests/mcp-client.test.ts`: a real stdio fixture lists and calls; a real Streamable HTTP fixture
  does the same; a missing command, a mute server, a nonsense program and a server that dies mid-call
  each produce their own refusal.
- `tests/mcp-registry.test.ts`: the config file holds the variable name and never its value; an
  approval survives a restart; an unapproved tool is refused; removing a server removes its secret;
  a server that cannot start is reported per row.
- `tests/mcp-agent-tool.test.ts`: `mcp_call` declares one tool on its channel, lists approved tools
  with their schemas, calls the fixture through the same interface every other tool uses, and refuses
  an unapproved tool with the registry's sentence.

## The preset

`MCP_PRESETS` in `src/shared/mcp.ts` holds one entry: Hugging Face at `https://huggingface.co/mcp`,
which answers a POST with JSON-RPC and refuses a GET with the instruction to use POST. Tests never
touch it.

## Kepler as an MCP server (K31)

Other agents can call Kepler's checks instead of re-deriving them. The server speaks MCP over stdio:

```sh
claude mcp add kepler -- node --experimental-strip-types /path/to/kepler-app/bin/kepler-mcp.mjs
```

| Tool | What it does | Writes or spends |
| --- | --- | --- |
| `kepler_data_quality` | Ranks a LeRobot v3 dataset's episodes worst first (idle, frozen joints, SPARC, shaky, dropped frames, clipped, short) | nothing |
| `kepler_audit` | Cadence, skew, joint range, duplicate initial states, resolution, stalls | nothing |
| `kepler_check_model` | Will a Hub LeRobot model run on a benchmark; one sentence, camera rename map | nothing (reads the Hub) |
| `kepler_test_model` | Starts a model test on the person's own free Kaggle T4 | **spends Kaggle GPU time** |
| `kepler_test_status` | A test's state, score, simulator faults and paired verdict | nothing |
| `kepler_score` | Scores a finished run folder, cross-checked against LeRobot's own counts | nothing |
| `kepler_compare` | Paired comparison on the same seeds (Tango interval, McNemar) | nothing |
| `kepler_verify` | Runs `bin/kepler-verify.mjs` on a signed bundle | nothing |

It runs from a source checkout (it imports `src/` with Node's type stripping); the packaged app does not ship it yet.
