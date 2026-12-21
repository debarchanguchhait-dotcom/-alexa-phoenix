# ALEXA Phoenix — Agency Agent Starter

A lightweight starting point for a cloud-hosted multi-agent workspace.

## Included
- Cloudflare Worker API for health checks and task submission.
- Cloudflare D1 schema for task records.
- Gradio dashboard starter.
- Instructions for adding the complete [Agency Agents](https://github.com/msitarzewski/agency-agents) role library.

**Important:** Agency Agents is a collection of role definitions and instructions, not a running team of independent agents. A real orchestrator/runtime still needs to be added. This starter is not yet a production agency, durable queue, or guaranteed 24/7 service.

## Add the complete role library
Run this from a Git terminal:
```bash
git clone --depth 1 https://github.com/msitarzewski/agency-agents.git agency-agents
```
Keep the resulting `agency-agents/` folder beside `dashboard/` and `worker/`.

## Cloudflare setup
1. Create a D1 database and apply `worker/schema.sql`.
2. Configure the D1 binding named `DB`.
3. Set Worker secrets `ADMIN_TOKEN` and `GROQ_API_KEY`.
4. Optional: set `LOCAL_MODEL_URL` and `LOCAL_MODEL_API_KEY` for an OpenAI-compatible model endpoint (local-model routing is not wired into this starter yet).
5. Deploy the Worker from `worker/`.

Never put API keys or tokens in source files, commits, screenshots, or chat messages.

## Dashboard
Set private dashboard environment secrets:
- `ALEXA_API_URL`: deployed Worker URL
- `ALEXA_ADMIN_TOKEN`: same admin token as the Worker secret

## Current limitations
The task endpoint calls the model during the HTTP request. It does not yet provide background workers, task leasing, retries, durable queue processing, multi-agent scheduling, client handover, or uptime guarantees. Free hosting tiers may sleep, pause, or impose limits. Review provider terms and have a parent/guardian handle any account or billing steps required by a provider.
