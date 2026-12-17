# Maestro flows

End-to-end checks for the app shell, run in the cloud by `.eas/workflows/smoke.yml` (never on a local simulator).

- `opens-the-web-app.yaml`: the app launches and shows manifeststartup.com inside it.

Add a flow here for each native piece the shell adds (ADR 0030), and list it in the workflow.
