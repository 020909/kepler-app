# Organisation policy and your local profile (K31, M9)

## `.kepler/org.json`

A project can carry a policy. Every field only takes permissions away; a missing field restricts nothing.

```json
{
  "version": 1,
  "org": "Acme Robotics",
  "allowedProviders": ["local", "anthropic"],
  "allowedModels": ["claude-*", "qwen2.5-*"],
  "cloud": false,
  "remoteCompute": false,
  "telemetry": false,
  "armers": ["alice"]
}
```

| Field | Enforced at |
|---|---|
| `allowedProviders`, `allowedModels`, `cloud` | the agent's run start (`src/main/ipc/operation-agent.ts`) |
| `remoteCompute: false` | every model test and fine-tune start, from the screen, the agent or MCP (`guardedStart`) |
| `armers` | the arm gate (`armRefusal`), ahead of acknowledgement, envelope and dry run |

Sign it so a lab can tell its policy from an edited one:

```bash
openssl genpkey -algorithm ed25519 -out org-key.pem
node scripts/sign-org-policy.mjs .kepler/org.json org-key.pem
```

Settings › Profile shows `Acme policy · signed <key>`, `· unsigned`, or `· signature does not match`. A file that is not JSON applies the strictest policy (local model only, no Kaggle, nobody arms) until it is fixed.

## Your profile

Settings › Profile › **Export…** copies Kepler's own records on this Mac (its databases, JSON records, logs, model tests) into `kepler-profile-<date>/` with a SHA-256 manifest. No key or token is copied; they stay in the Keychain.

**Delete** needs the phrase `delete my profile`. It removes those records and Kepler's Keychain items (provider keys, Hub and Kaggle tokens, the signing key), leaves your projects and installed environments alone, and restarts Kepler empty.
