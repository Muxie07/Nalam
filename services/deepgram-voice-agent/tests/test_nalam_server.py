"""
Tests for the NALAM entry point (`nalam_server.py`): authorisation, session lifecycle,
reconnection, limits and audio flow. The reference `main.py` runs unmodified underneath.

These are AUTOMATED tests against a fake Deepgram server and a fake Twilio client. They are
not a real telephone call and prove nothing about live audio quality or live credentials.
"""
import asyncio
import base64
import json
import os
import sys
import time
import unittest
import uuid
from unittest import mock

import websockets

SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(SERVICE_DIR)
sys.path.insert(0, SERVICE_DIR)

import main  # noqa: E402
import nalam_server  # noqa: E402
from test_reference_bridge import FakeDeepgram  # noqa: E402

SECRET = "test-secret"
CALL_SID = "CA" + "0123456789abcdef" * 2
SESSION_COROUTINES = {"sts_sender", "sts_receiver", "twilio_receiver"}


def new_call_id():
    return str(uuid.uuid4())


def good_token(call_id, ttl=300):
    return nalam_server.sign_stream_token(call_id, SECRET, int(time.time()) + ttl)


def start_event(call_id, token, call_sid=CALL_SID):
    return {
        "event": "start",
        "start": {
            "streamSid": "MZ_TEST",
            "callSid": call_sid,
            "customParameters": {"callId": call_id, "streamToken": token},
        },
    }


class TwilioClient:
    def __init__(self, ws):
        self.ws = ws
        self.received = []
        self._reader = asyncio.create_task(self._read())

    async def _read(self):
        try:
            async for message in self.ws:
                self.received.append(json.loads(message))
        except websockets.ConnectionClosed:
            pass

    async def send(self, payload):
        await self.ws.send(payload if isinstance(payload, str) else json.dumps(payload))

    async def media(self, data, track="inbound"):
        await self.send({
            "event": "media",
            "media": {"track": track, "payload": base64.b64encode(data).decode()},
        })

    async def closed(self, timeout=3.0):
        await asyncio.wait_for(self.ws.wait_closed(), timeout)
        return self.ws.close_code

    async def close(self):
        self._reader.cancel()
        await self.ws.close()


async def wait_for(check, timeout=3.0):
    deadline = asyncio.get_running_loop().time() + timeout
    while not check():
        if asyncio.get_running_loop().time() > deadline:
            raise AssertionError("timed out waiting for state")
        await asyncio.sleep(0.01)


def session_tasks_alive():
    return [
        task for task in asyncio.all_tasks()
        if not task.done() and getattr(task.get_coro(), "__name__", "") in SESSION_COROUTINES
    ]


class Harness:
    def __init__(self, fake=None, env=None, connect_error=None):
        self.fake = fake or FakeDeepgram()
        self.env = {"STREAM_SIGNING_SECRET": SECRET}
        self.env.update(env or {})
        self.connect_error = connect_error
        self.clients = []

    async def __aenter__(self):
        nalam_server._used_tokens.clear()
        nalam_server._active_calls = 0
        nalam_server._pending_connections = 0
        self._env = mock.patch.dict(os.environ, self.env)
        self._env.start()
        await self.fake.start()
        fake_url = self.fake.url
        error = self.connect_error

        def fake_sts_connect():
            if error:
                raise error
            return websockets.connect(
                fake_url, additional_headers={"Authorization": "Token test-key"}
            )

        self._patch = mock.patch.object(nalam_server, "sts_connect", fake_sts_connect)
        self._patch.start()
        self.server = await websockets.serve(
            nalam_server.twilio_handler,
            "127.0.0.1",
            0,
            process_request=nalam_server.health_check,
        )
        self.port = self.server.sockets[0].getsockname()[1]
        return self

    async def __aexit__(self, *exc):
        for client in self.clients:
            await client.close()
        self.server.close()
        await self.server.wait_closed()
        self._patch.stop()
        await self.fake.stop()
        self._env.stop()

    async def connect(self):
        client = TwilioClient(await websockets.connect(f"ws://127.0.0.1:{self.port}"))
        self.clients.append(client)
        await client.send({"event": "connected"})
        return client

    async def authorised_call(self):
        client = await self.connect()
        call_id = new_call_id()
        await client.send(start_event(call_id, good_token(call_id)))
        return client, call_id


class TokenTests(unittest.TestCase):
    def test_matches_the_typescript_signer_test_vector(self):
        # Same vector as tests/unit/security.test.ts (signStreamToken).
        token = nalam_server.sign_stream_token(
            "123e4567-e89b-42d3-a456-426614174000", "test-secret", 1700000600
        )
        self.assertEqual(
            token,
            "1700000600.a80460d11e3cfdb6b4479cd911d343b231cc7b7b82ff879f397a8b6666f7bee4",
        )

    def test_check_stream_token_reasons(self):
        call_id, now = new_call_id(), 1_700_000_000
        token = nalam_server.sign_stream_token(call_id, SECRET, now + 300)
        check = nalam_server.check_stream_token
        self.assertIsNone(check(call_id, token, SECRET, now))
        self.assertEqual(check(call_id, token, SECRET, now + 301), "expired")
        self.assertEqual(check(new_call_id(), token, SECRET, now), "bad_signature")
        self.assertEqual(check(call_id, token, "other-secret", now), "bad_signature")
        self.assertEqual(check(call_id, "garbage", SECRET, now), "malformed")
        self.assertEqual(check(call_id, "", SECRET, now), "malformed")
        self.assertEqual(check(call_id, None, SECRET, now), "malformed")
        self.assertEqual(check(call_id, token, "", now), "no_secret")
        long_lived = nalam_server.sign_stream_token(call_id, SECRET, now + 7200)
        self.assertEqual(check(call_id, long_lived, SECRET, now), "lifetime_too_long")


class AuthenticationMethodTests(unittest.TestCase):
    def test_default_uses_the_documented_authorization_header(self):
        with mock.patch.dict(os.environ, {"DEEPGRAM_API_KEY": "abc123"}), \
                mock.patch.object(websockets, "connect") as connect:
            os.environ.pop("DEEPGRAM_AUTH_METHOD", None)
            nalam_server.sts_connect()
        connect.assert_called_once_with(
            "wss://agent.deepgram.com/v1/agent/converse",
            additional_headers={"Authorization": "Token abc123"},
        )

    def test_subprotocol_method_is_the_unchanged_reference_method(self):
        env = {"DEEPGRAM_API_KEY": "abc123", "DEEPGRAM_AUTH_METHOD": "subprotocol"}
        with mock.patch.dict(os.environ, env), mock.patch.object(websockets, "connect") as connect:
            nalam_server.sts_connect()
        connect.assert_called_once_with(
            "wss://agent.deepgram.com/v1/agent/converse", subprotocols=["token", "abc123"]
        )

    def test_endpoint_matches_the_reference(self):
        with mock.patch.dict(os.environ, {"DEEPGRAM_API_KEY": "k"}), \
                mock.patch.object(websockets, "connect") as connect:
            main.sts_connect()
        self.assertEqual(connect.call_args.args[0], nalam_server.DEEPGRAM_AGENT_URL)

    def test_missing_key_and_unknown_method_fail_loudly(self):
        env = {k: v for k, v in os.environ.items() if k != "DEEPGRAM_API_KEY"}
        with mock.patch.dict(os.environ, env, clear=True):
            with self.assertRaisesRegex(Exception, "DEEPGRAM_API_KEY not found"):
                nalam_server.sts_connect()
        with mock.patch.dict(os.environ, {"DEEPGRAM_AUTH_METHOD": "cookie"}):
            with self.assertRaisesRegex(Exception, "must be 'header' or 'subprotocol'"):
                nalam_server.sts_connect()


class AuthorisationTests(unittest.IsolatedAsyncioTestCase):
    async def test_unauthorised_connections_never_reach_deepgram(self):
        call_id = new_call_id()
        expired = nalam_server.sign_stream_token(call_id, SECRET, int(time.time()) - 5)
        cases = {
            "no token": start_event(call_id, ""),
            "bad signature": start_event(call_id, good_token(call_id)[:-4] + "0000"),
            "expired": start_event(call_id, expired),
            "token for another call": start_event(call_id, good_token(new_call_id())),
            "bad call sid": start_event(call_id, good_token(call_id), call_sid="CAnope"),
            "bad call id": start_event("not-a-uuid", good_token(call_id)),
            "not json": "this is not json",
            "media before start": {"event": "media", "media": {"track": "inbound", "payload": ""}},
        }
        async with Harness() as h:
            for label, payload in cases.items():
                with self.subTest(label):
                    client = await h.connect()
                    await client.send(payload)
                    self.assertEqual(await client.closed(), 1008)
            self.assertEqual(h.fake.connections_total, 0)

    async def test_secret_is_required_to_authorise(self):
        async with Harness(env={"STREAM_SIGNING_SECRET": ""}) as h:
            client = await h.connect()
            call_id = new_call_id()
            await client.send(start_event(call_id, good_token(call_id)))
            self.assertEqual(await client.closed(), 1008)
            self.assertEqual(h.fake.connections_total, 0)

    async def test_token_is_single_use(self):
        async with Harness() as h:
            first = await h.connect()
            call_id = new_call_id()
            token = good_token(call_id)
            await first.send(start_event(call_id, token))
            await wait_for(lambda: len(h.fake.text) == 1)
            second = await h.connect()
            await second.send(start_event(call_id, token))
            self.assertEqual(await second.closed(), 1008)
            self.assertEqual(h.fake.connections_total, 1)

    async def test_no_start_event_times_out(self):
        async with Harness(env={"START_TIMEOUT_SECONDS": "1"}) as h:
            client = await h.connect()
            self.assertEqual(await client.closed(timeout=4), 1008)
            self.assertEqual(h.fake.connections_total, 0)

    async def test_authorised_call_runs_the_reference_flow(self):
        async with Harness() as h:
            client, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) > 0)
            with open("config.json") as f:
                self.assertEqual(h.fake.text[0], json.load(f))
            self.assertEqual(h.fake.auth_headers[0], "Token test-key")
            await wait_for(lambda: any(m.get("event") == "media" for m in client.received))

    async def test_health_endpoint(self):
        async with Harness() as h:
            reader, writer = await asyncio.open_connection("127.0.0.1", h.port)
            writer.write(b"GET /health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
            await writer.drain()
            response = await asyncio.wait_for(reader.read(), 3)
            writer.close()
            self.assertTrue(response.startswith(b"HTTP/1.1 200"))
            self.assertIn(b"ok", response)


class LifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def assert_cleaned_up(self, h):
        await wait_for(lambda: len(h.fake.server.connections) == 0)
        await wait_for(lambda: not session_tasks_alive())
        await wait_for(lambda: nalam_server._active_calls == 0)

    async def test_twilio_stop_closes_deepgram_and_twilio(self):
        async with Harness() as h:
            client, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) > 0)
            await client.send({"event": "stop"})
            self.assertEqual(await client.closed(), 1000)
            await self.assert_cleaned_up(h)

    async def test_twilio_disconnect_closes_deepgram(self):
        async with Harness() as h:
            client, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) > 0)
            await client.ws.close()
            await self.assert_cleaned_up(h)

    async def test_twilio_abrupt_drop_closes_deepgram(self):
        async with Harness() as h:
            client, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) > 0)
            client.ws.transport.abort()
            await self.assert_cleaned_up(h)

    async def test_deepgram_failure_ends_the_call_and_cleans_up(self):
        async with Harness(fake=FakeDeepgram(drop_after_settings=True)) as h:
            client, _ = await h.authorised_call()
            self.assertEqual(await client.closed(), 1000)
            await self.assert_cleaned_up(h)

    async def test_deepgram_connection_failure_ends_the_call(self):
        async with Harness(connect_error=Exception("DEEPGRAM_API_KEY not found")) as h:
            client, _ = await h.authorised_call()
            self.assertEqual(await client.closed(), 1000)
            await self.assert_cleaned_up(h)

    async def test_time_limit_ends_everything(self):
        async with Harness(env={"CALL_TIME_LIMIT_SECONDS": "1"}) as h:
            client, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) > 0)
            self.assertEqual(await client.closed(timeout=4), 1000)
            await self.assert_cleaned_up(h)


class ReconnectionTests(unittest.IsolatedAsyncioTestCase):
    async def test_sequential_calls_each_get_a_fresh_clean_session(self):
        async with Harness() as h:
            for expected in (1, 2, 3):
                client, _ = await h.authorised_call()
                await wait_for(lambda: h.fake.connections_total == expected)
                await wait_for(lambda: len(h.fake.text) == expected)
                await client.send({"event": "stop"})
                await client.closed()
                await wait_for(lambda: len(h.fake.server.connections) == 0)
            self.assertEqual([m["type"] for m in h.fake.text], ["Settings"] * 3)

    async def test_a_rejected_attempt_does_not_block_the_next_call(self):
        async with Harness() as h:
            bad = await h.connect()
            await bad.send(start_event(new_call_id(), "1.deadbeef"))
            self.assertEqual(await bad.closed(), 1008)
            client, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) == 1)

    async def test_failed_deepgram_connection_releases_the_slot(self):
        async with Harness(env={"MAX_CONCURRENT_CALLS": "1"}, connect_error=Exception("down")) as h:
            first, _ = await h.authorised_call()
            await first.closed()
            await wait_for(lambda: nalam_server._active_calls == 0)
            h._patch.stop()  # Deepgram is "back": next call connects normally
            fake_url = h.fake.url
            h._patch = mock.patch.object(
                nalam_server,
                "sts_connect",
                lambda: websockets.connect(fake_url),
            )
            h._patch.start()
            second, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) == 1)

    async def test_concurrent_call_limit_and_release(self):
        async with Harness(env={"MAX_CONCURRENT_CALLS": "1"}) as h:
            first, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) == 1)
            second, _ = await h.authorised_call()
            self.assertEqual(await second.closed(), 1013)
            self.assertEqual(h.fake.connections_total, 1)
            await first.send({"event": "stop"})
            await first.closed()
            await wait_for(lambda: nalam_server._active_calls == 0)
            third, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) == 2)


class AudioFlowTests(unittest.IsolatedAsyncioTestCase):
    async def test_caller_audio_arrives_complete_ordered_and_unconverted(self):
        async with Harness() as h:
            client, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) > 0)
            sent = b""
            for index in range(100):  # 100 frames x 20 ms = 2 s of audio at Twilio's cadence
                frame = bytes([index % 256]) * 160
                sent += frame
                await client.media(frame)
                await asyncio.sleep(0.02)
            await wait_for(lambda: len(h.fake.binary) == 5)
            self.assertTrue(all(len(chunk) == 3200 for chunk in h.fake.binary))
            self.assertEqual(b"".join(h.fake.binary), sent)

    async def test_agent_audio_reaches_twilio_in_order_whatever_the_chunk_size(self):
        chunks = [b"\x01" * 80, b"\x02" * 160, b"\x03" * 4000, b"\x04" * 1]
        async with Harness(fake=FakeDeepgram(agent_audio=chunks)) as h:
            client, _ = await h.authorised_call()
            await wait_for(
                lambda: sum(1 for m in client.received if m.get("event") == "media") == 4
            )
            received = [
                base64.b64decode(m["media"]["payload"])
                for m in client.received
                if m.get("event") == "media"
            ]
            self.assertEqual(received, chunks)
            self.assertTrue(all(m["streamSid"] == "MZ_TEST" for m in client.received if m.get("event") == "media"))

    async def test_audio_shorter_than_one_chunk_is_not_sent_at_hangup(self):
        """Documented limitation inherited from the reference: the 3200-byte buffer is never
        flushed, so up to ~400 ms of the caller's last words are dropped."""
        async with Harness() as h:
            client, _ = await h.authorised_call()
            await wait_for(lambda: len(h.fake.text) > 0)
            for _ in range(10):
                await client.media(b"\x7f" * 160)
            await client.send({"event": "stop"})
            await client.closed()
            await asyncio.sleep(0.2)
            self.assertEqual(h.fake.binary, [])


if __name__ == "__main__":
    unittest.main()
