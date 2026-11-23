"""
NALAM entry point for the Deepgram Voice Agent bridge.

The reference implementation (`main.py`) is imported UNMODIFIED and every reference
function (`sts_sender`, `sts_receiver`, `twilio_receiver`, `load_config`, barge-in and
function-call handling) is reused as-is. This file only wraps them with the following
INTENTIONAL DEVIATIONS from the reference, each documented in docs/DEEPGRAM_PIPELINE.md:

1. Session lifecycle. The reference `twilio_handler` waits for ALL of its three tasks, but
   `sts_sender` never ends, so the Deepgram session stayed open after the call. Here the
   tasks are awaited with FIRST_COMPLETED; when any of them ends (Twilio stop/disconnect,
   Deepgram close/error, time limit) the others are cancelled, the Deepgram socket is closed
   and the Twilio socket is closed.
2. Authorisation. The reference accepts any connection. Here a session is only opened after
   the Twilio `start` event carries a short-lived, call-bound, single-use token signed by
   NALAM's `outbound-call` function (HMAC-SHA256, shared `STREAM_SIGNING_SECRET`).
3. Deepgram authentication. The reference authenticates with the ["token", key] WebSocket
   subprotocol. Deepgram documents an `Authorization: Token <key>` header for the Voice
   Agent endpoint, so that is the default; DEEPGRAM_AUTH_METHOD=subprotocol selects the
   reference method.
4. Limits and health. A cap on concurrent authorised calls, a wait limit for the `start`
   event, a hard call time limit, and a `/health` HTTP endpoint for hosting platforms.
"""
import asyncio
import hashlib
import hmac
import http
import json
import os
import re
import time

import websockets

import main  # the unmodified reference

DEEPGRAM_AGENT_URL = "wss://agent.deepgram.com/v1/agent/converse"
TOKEN_PURPOSE = "deepgram-stream"
MAX_TOKEN_LIFETIME_SECONDS = 3600
MAX_PENDING_CONNECTIONS = 20
MAX_PRE_START_MESSAGES = 10
CALL_ID_PATTERN = re.compile(r"^[0-9a-fA-F-]{36}$")
CALL_SID_PATTERN = re.compile(r"^CA[0-9a-fA-F]{32}$")

_active_calls = 0
_pending_connections = 0
_used_tokens = {}  # (call_id, expires) -> expires, for one-time use


class StartRejected(Exception):
    """The connection did not present a valid, authorised start event."""


def _int_env(name, default):
    try:
        value = int(os.getenv(name, ""))
        return value if value > 0 else default
    except ValueError:
        return default


def settings():
    return {
        "secret": os.getenv("STREAM_SIGNING_SECRET", ""),
        "max_concurrent_calls": _int_env("MAX_CONCURRENT_CALLS", 5),
        "start_timeout": _int_env("START_TIMEOUT_SECONDS", 10),
        "call_time_limit": _int_env("CALL_TIME_LIMIT_SECONDS", 240),
        "auth_method": os.getenv("DEEPGRAM_AUTH_METHOD", "header").strip().lower(),
    }


# ---- short-lived signed stream tokens (same format as signStreamToken in security.ts) ----

def sign_stream_token(call_id, secret, expires):
    mac = hmac.new(
        secret.encode(), f"{TOKEN_PURPOSE}:{call_id}:{expires}".encode(), hashlib.sha256
    ).hexdigest()
    return f"{expires}.{mac}"


def check_stream_token(call_id, token, secret, now=None):
    """Returns None when the token is valid, otherwise a short reason string."""
    now = int(time.time()) if now is None else now
    if not secret:
        return "no_secret"
    if not isinstance(token, str) or token.count(".") != 1:
        return "malformed"
    expires_text, _ = token.split(".")
    if not expires_text.isdigit():
        return "malformed"
    expires = int(expires_text)
    if expires < now:
        return "expired"
    if expires > now + MAX_TOKEN_LIFETIME_SECONDS:
        return "lifetime_too_long"
    expected = sign_stream_token(call_id, secret, expires)
    if not hmac.compare_digest(expected.encode(), token.encode()):
        return "bad_signature"
    return None


def authorise_start(start, secret, now=None):
    """Validates the `start` event. Returns None if authorised, otherwise a reason."""
    parameters = start.get("customParameters") or {}
    call_id = parameters.get("callId", "")
    call_sid = start.get("callSid", "")
    if not CALL_ID_PATTERN.match(call_id):
        return "invalid_call_id"
    if not CALL_SID_PATTERN.match(call_sid):
        return "invalid_call_sid"
    token = parameters.get("streamToken", "")
    reason = check_stream_token(call_id, token, secret, now)
    if reason:
        return reason
    current = int(time.time()) if now is None else now
    for key in [key for key, expires in _used_tokens.items() if expires < current]:
        del _used_tokens[key]
    key = (call_id, int(token.split(".")[0]))
    if key in _used_tokens:
        return "token_already_used"
    _used_tokens[key] = key[1]
    return None


# ---- Deepgram connection (deviation 3) ----

def sts_connect():
    method = settings()["auth_method"]
    if method == "subprotocol":
        return main.sts_connect()  # the reference method, unchanged
    if method != "header":
        raise Exception("DEEPGRAM_AUTH_METHOD must be 'header' or 'subprotocol'")
    api_key = os.getenv("DEEPGRAM_API_KEY")
    if not api_key:
        raise Exception("DEEPGRAM_API_KEY not found")
    return websockets.connect(
        DEEPGRAM_AGENT_URL, additional_headers={"Authorization": f"Token {api_key}"}
    )


class ReplayWebSocket:
    """Presents the messages already read (connected, start) before the live ones, so the
    reference `twilio_receiver` sees the complete, unmodified message sequence."""

    def __init__(self, ws, replay):
        self._ws = ws
        self._replay = replay

    def __aiter__(self):
        return self._iterate()

    async def _iterate(self):
        for message in self._replay:
            yield message
        async for message in self._ws:
            yield message

    async def send(self, message):
        await self._ws.send(message)

    async def close(self, *args, **kwargs):
        await self._ws.close(*args, **kwargs)


async def read_until_start(twilio_ws, timeout):
    replay = []
    loop = asyncio.get_running_loop()
    deadline = loop.time() + timeout
    while len(replay) < MAX_PRE_START_MESSAGES:
        remaining = deadline - loop.time()
        if remaining <= 0:
            raise StartRejected("start_timeout")
        try:
            raw = await asyncio.wait_for(twilio_ws.recv(), remaining)
        except asyncio.TimeoutError:
            raise StartRejected("start_timeout")
        replay.append(raw)
        try:
            data = json.loads(raw)
        except (TypeError, ValueError):
            raise StartRejected("invalid_json")
        event = data.get("event") if isinstance(data, dict) else None
        if event == "start":
            start = data.get("start")
            if not isinstance(start, dict):
                raise StartRejected("invalid_start")
            return replay, start
        if event != "connected":
            raise StartRejected("unexpected_event_before_start")
    raise StartRejected("too_many_messages_before_start")


async def run_session(twilio_ws, time_limit):
    """The reference twilio_handler body, with deviation 1 (clean teardown)."""
    audio_queue = asyncio.Queue()
    streamsid_queue = asyncio.Queue()
    tasks = []
    try:
        async with sts_connect() as sts_ws:
            await sts_ws.send(json.dumps(main.load_config()))
            tasks = [
                asyncio.ensure_future(main.sts_sender(sts_ws, audio_queue)),
                asyncio.ensure_future(main.sts_receiver(sts_ws, twilio_ws, streamsid_queue)),
                asyncio.ensure_future(main.twilio_receiver(twilio_ws, audio_queue, streamsid_queue)),
            ]
            done, _ = await asyncio.wait(
                tasks, timeout=time_limit, return_when=asyncio.FIRST_COMPLETED
            )
            if not done:
                print("[nalam] call time limit reached; ending session")
            for task in done:
                if not task.cancelled() and task.exception():
                    print(f"[nalam] session task ended with {type(task.exception()).__name__}")
    except Exception as error:  # connection or setup failure
        print(f"[nalam] session failed: {type(error).__name__}: {error}")
    finally:
        for task in tasks:
            if not task.done():
                task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        # leaving `async with` closed the Deepgram socket; now end the Twilio side
        await twilio_ws.close()


async def twilio_handler(twilio_ws):
    global _active_calls, _pending_connections
    cfg = settings()
    if _pending_connections >= MAX_PENDING_CONNECTIONS:
        await twilio_ws.close(1013, "busy")
        return
    _pending_connections += 1
    authorised = False
    try:
        try:
            replay, start = await read_until_start(twilio_ws, cfg["start_timeout"])
        except StartRejected as error:
            print(f"[nalam] connection rejected: {error}")
            await twilio_ws.close(1008, "start rejected")
            return
        reason = authorise_start(start, cfg["secret"])
        if reason:
            print(f"[nalam] connection rejected: {reason}")
            await twilio_ws.close(1008, "not authorised")
            return
        if _active_calls >= cfg["max_concurrent_calls"]:
            print("[nalam] connection rejected: concurrent call limit")
            await twilio_ws.close(1013, "busy")
            return
        _active_calls += 1
        authorised = True
    except websockets.ConnectionClosed:
        return
    finally:
        _pending_connections -= 1
    try:
        await run_session(ReplayWebSocket(twilio_ws, replay), cfg["call_time_limit"])
    finally:
        if authorised:
            _active_calls -= 1


async def health_check(connection, request):
    if request.path == "/health":
        return connection.respond(http.HTTPStatus.OK, "ok\n")
    return None


async def serve():
    if not settings()["secret"]:
        raise SystemExit("STREAM_SIGNING_SECRET is required (same value as the Supabase secret)")
    host = os.getenv("HOST", "127.0.0.1")
    port = _int_env("PORT", 5000)
    async with websockets.serve(twilio_handler, host, port, process_request=health_check):
        print(f"Started server on {host}:{port} (auth method: {settings()['auth_method']}).")
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(serve())
