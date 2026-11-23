# Deepgram Voice Agent bridge

Unmodified copy of the DeepgramVoiceAgent reference (`main.py`, `config.json`,
`pharmacy_functions.py`, `pyproject.toml`, `.python-version`, `uv.lock`). The reference's own
`README.md` was empty.

It runs a WebSocket server on `localhost:5000`. Twilio Media Streams connect to it, and it
bridges the call audio (mulaw 8 kHz) to the Deepgram Voice Agent API.

```powershell
# one-time
py -3.13 -m venv .venv
.venv\Scripts\python -m pip install websockets==15.0.1 python-dotenv==1.1.1
copy .env.example .env   # then add DEEPGRAM_API_KEY

# run (from the repo root)
npm run voice-agent

# tests (from the repo root)
npm run test:python
```

Do not edit the reference files; the tests in `tests/` check parity against them. See
`docs/DEEPGRAM_PIPELINE.md` for the parity checklist, known behaviour and blockers.
