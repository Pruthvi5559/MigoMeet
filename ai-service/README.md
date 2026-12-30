# Suggestions service (optional)

MigoMeet works without this service. When it is running, and the host turns on "AI suggestions" for a meeting, it reads short pieces of consented speech and suggests questions, decisions and tasks to the host. It can also rewrite the confirmed notes as a catch-up draft. It never sends anything to a participant and never removes anyone.

It uses Claude Opus 5.6 (`claude-opus-5-6`) through the Claude API. Text sent to this model is kept by Anthropic for 30 days. If a request is declined by a safety check, the API retries it once on another Claude model.

## Run it

```bash
python -m venv .venv
.venv/bin/pip install -r requirements.txt     # Windows: .venv\Scripts\pip
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
AI_SERVICE_TOKEN=<a long random value> .venv/bin/uvicorn main:app --port 8000
```

Set the same `AI_SERVICE_TOKEN`, and `AI_SERVICE_URL=http://localhost:8000`, in `server/.env`. Keep the service on a private network.

## Limits

- The meeting server sends first names, short aliases, up to two minutes of speech text and the decision list. It sends no audio, video, email addresses or account ids.
- Each meeting can make 120 requests an hour, two at a time. When the limit is reached, or the service is slow or down, the built-in rules carry on.
- Nothing is stored by this service, and meeting text is never logged.

## Tests

```bash
pip install pytest httpx
pytest
```

The tests use a stand-in for the model, so they need no key and cost nothing.
