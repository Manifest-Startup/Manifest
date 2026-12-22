---
description: See what Manifest is connected to and connect the rest - Open Media, GitHub, Gmail, Apollo.io, your OpenAI key, partners
argument-hint: "[service, e.g. gmail or openai]"
---

Call `connectors` and show me, in one short list, what's connected and what isn't, with what each missing one would unlock for me.

If I named a service ($ARGUMENTS), or once I pick one, call `start_integration_connection` with its serviceId. If it answers needs browser, give me the `connectUrl` with its message (a provider's sign-in, or Manifest's page where I paste a key; never ask me for a key or token here), wait until I say it's done, and check `connectors` again. Mention the Open Media plugin when Open Media is involved.
