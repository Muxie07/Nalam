"""
Parity tests for the reference bridge (`main.py`), which is run UNMODIFIED.

A fake Deepgram Voice Agent server and a fake Twilio Media Stream client are started on
local ports. The only thing patched is `main.sts_connect`, so the reference's own
`twilio_handler`, `twilio_receiver`, `sts_sender`, `sts_receiver`, barge-in and function-call
code paths are what runs. A separate test checks that the real `sts_connect` opens the exact
endpoint with the exact subprotocols.

Run from the service directory:  .venv/Scripts/python -m unittest discover -s tests -v
"""
import asyncio
import base64
import json
import os
import sys
import unittest
from unittest import mock

import websockets

SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(SERVICE_DIR)  # main.load_config() opens "config.json" relative to the cwd
sys.path.insert(0, SERVICE_DIR)

import main  # noqa: E402  (the unmodified reference)


class FakeDeepgram:
    """Stand-in for wss://agent.deepgram.com/v1/agent/converse."""

    def __init__(
        self,
        function_calls=None,
        user_started_speaking=False,
        agent_audio=None,
        drop_after_settings=False,
    ):
        self.function_calls = function_calls or []
        self.user_started_speaking = user_started_speaking
        self.agent_audio = agent_audio if agent_audio is not None else [b"\xff" * 400]
        self.drop_after_settings = drop_after_settings
        self.text = []
        self.binary = []
        self.subprotocols = []
        self.auth_headers = []
        self.connections_total = 0
        self.server = None
        self.url = None

    async def handler(self, ws):
        self.connections_total += 1
        self.subprotocols.append(ws.subprotocol)
        self.auth_headers.append(ws.request.headers.get("Authorization"))
        await ws.send(json.dumps({"type": "Welcome", "request_id": "mock"}))
        async for message in ws:
            if isinstance(message, bytes):
                self.binary.append(message)
                continue
            decoded = json.loads(message)
            self.text.append(decoded)
            if decoded.get("type") == "Settings":
                await ws.send(json.dumps({"type": "SettingsApplied"}))
                for chunk in self.agent_audio:  # raw mulaw audio, as Deepgram sends it
                    await ws.send(chunk)
                if self.drop_after_settings:
                    await ws.close(1011, "simulated agent failure")
                    return
                if self.user_started_speaking:
                    await ws.send(json.dumps({"type": "UserStartedSpeaking"}))
                for call in self.function_calls:
                    await ws.send(json.dumps({
                        "type": "FunctionCallRequest",
                        "functions": [dict(call, client_side=True)],
                    }))

    async def start(self):
        def select_subprotocol(connection, offered):
            # Accept both auth styles: the ["token", key] subprotocol or none (header auth).
            return "token" if "token" in offered else None

        self.server = await websockets.serve(
            self.handler, "127.0.0.1", 0, select_subprotocol=select_subprotocol
        )
        port = self.server.sockets[0].getsockname()[1]
        self.url = f"ws://127.0.0.1:{port}"

    async def stop(self):
        self.server.close()
        await self.server.wait_closed()


class Harness:
    def __init__(self, fake):
        self.fake = fake
        self.bridge = None
        self.twilio = None
        self.received = []
        self._reader = None
        self._patch = None

    async def __aenter__(self):
        await self.fake.start()
        fake_url = self.fake.url

        def fake_sts_connect():
            # Same call shape as the reference's sts_connect, pointed at the local fake.
            return websockets.connect(fake_url, subprotocols=["token", "test-key"])

        self._patch = mock.patch.object(main, "sts_connect", fake_sts_connect)
        self._patch.start()
        self.bridge = await websockets.serve(main.twilio_handler, "127.0.0.1", 0)
        port = self.bridge.sockets[0].getsockname()[1]
        self.twilio = await websockets.connect(f"ws://127.0.0.1:{port}")
        self._reader = asyncio.create_task(self._read())
        await self.twilio.send(json.dumps({"event": "connected"}))
        await self.twilio.send(json.dumps({
            "event": "start",
            "start": {"streamSid": "MZ_TEST", "callSid": "CA_TEST"},
        }))
        return self

    async def __aexit__(self, *exc):
        self._reader.cancel()
        await self.twilio.close()
        self.bridge.close()
        self._patch.stop()
        await self.fake.stop()

    async def _read(self):
        try:
            async for message in self.twilio:
                self.received.append(json.loads(message))
        except websockets.ConnectionClosed:
            pass

    async def media(self, size, track="inbound"):
        await self.twilio.send(json.dumps({
            "event": "media",
            "media": {"track": track, "payload": base64.b64encode(b"\x7f" * size).decode()},
        }))

    async def wait_for(self, check, timeout=3.0):
        deadline = asyncio.get_running_loop().time() + timeout
        while not check():
            if asyncio.get_running_loop().time() > deadline:
                raise AssertionError("timed out waiting for state")
            await asyncio.sleep(0.01)


class ReferenceBridgeTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_sts_connect_uses_reference_endpoint_and_subprotocols(self):
        with mock.patch.object(main.websockets, "connect") as connect, \
                mock.patch.dict(os.environ, {"DEEPGRAM_API_KEY": "abc123"}):
            main.sts_connect()
        connect.assert_called_once_with(
            "wss://agent.deepgram.com/v1/agent/converse", subprotocols=["token", "abc123"]
        )

    async def test_sts_connect_raises_without_api_key(self):
        env = {k: v for k, v in os.environ.items() if k != "DEEPGRAM_API_KEY"}
        with mock.patch.dict(os.environ, env, clear=True):
            with self.assertRaisesRegex(Exception, "DEEPGRAM_API_KEY not found"):
                main.sts_connect()

    async def test_settings_message_is_config_json_and_sent_first(self):
        fake = FakeDeepgram()
        async with Harness(fake) as h:
            await h.wait_for(lambda: len(fake.text) > 0)
            with open("config.json") as f:
                self.assertEqual(fake.text[0], json.load(f))
            self.assertEqual(fake.subprotocols, ["token"])

    async def test_agent_audio_is_forwarded_to_twilio_unchanged(self):
        fake = FakeDeepgram()
        async with Harness(fake) as h:
            await h.wait_for(lambda: any(m.get("event") == "media" for m in h.received))
            media = next(m for m in h.received if m.get("event") == "media")
            self.assertEqual(media["streamSid"], "MZ_TEST")
            self.assertEqual(base64.b64decode(media["media"]["payload"]), b"\xff" * 400)

    async def test_inbound_audio_is_buffered_into_3200_byte_chunks(self):
        fake = FakeDeepgram()
        async with Harness(fake) as h:
            await h.wait_for(lambda: len(fake.text) > 0)
            for _ in range(19):
                await h.media(160)
            await h.media(160, track="outbound")  # ignored: only the inbound track is used
            await asyncio.sleep(0.15)
            self.assertEqual(fake.binary, [])
            await h.media(160)
            await h.wait_for(lambda: len(fake.binary) == 1)
            self.assertEqual(len(fake.binary[0]), 3200)

    async def test_user_started_speaking_sends_twilio_clear(self):
        fake = FakeDeepgram(user_started_speaking=True)
        async with Harness(fake) as h:
            await h.wait_for(lambda: any(m.get("event") == "clear" for m in h.received))
            clear = next(m for m in h.received if m.get("event") == "clear")
            self.assertEqual(clear, {"event": "clear", "streamSid": "MZ_TEST"})

    async def test_function_calls_use_reference_response_shape(self):
        calls = [
            {"id": "f1", "name": "get_drug_info", "arguments": json.dumps({"drug_name": "Aspirin"})},
            {"id": "f2", "name": "place_order",
             "arguments": json.dumps({"customer_name": "Asha", "drug_name": "ibuprofen"})},
            {"id": "f3", "name": "nope", "arguments": "{}"},
            {"id": "f4", "name": "get_drug_info", "arguments": "{}"},
        ]
        fake = FakeDeepgram(function_calls=calls)
        async with Harness(fake) as h:
            await h.wait_for(lambda: len(fake.text) >= 5)
            responses = fake.text[1:]
            for response in responses:
                self.assertEqual(set(response), {"type", "id", "name", "content"})
                self.assertEqual(response["type"], "FunctionCallResponse")
            self.assertEqual(json.loads(responses[0]["content"])["price"], 5.99)
            order = json.loads(responses[1]["content"])
            self.assertEqual((order["total"], order["quantity"]), (7.99, 20))
            self.assertRegex(order["message"], r"^Order \d+ placed: 20 Ibuprofen for \$7\.99$")
            self.assertEqual(json.loads(responses[2]["content"]), {"error": "Unknown function: nope"})
            self.assertEqual((responses[2]["id"], responses[2]["name"]), ("f3", "nope"))
            self.assertIn("Function call failed with:", json.loads(responses[3]["content"])["error"])
            self.assertEqual((responses[3]["id"], responses[3]["name"]), ("f4", "get_drug_info"))

    async def test_reference_leaves_agent_session_open_after_twilio_stop(self):
        """Characterisation of the reference, preserved for parity (not a desired behaviour).

        `asyncio.wait` in twilio_handler waits for ALL three tasks and `sts_sender` never
        ends, so after Twilio's `stop` the Deepgram session stays open. If the reference is
        ever changed to tear down, this test must be updated deliberately.
        """
        fake = FakeDeepgram()
        async with Harness(fake) as h:
            await h.wait_for(lambda: len(fake.text) > 0)
            await h.twilio.send(json.dumps({"event": "stop"}))
            await asyncio.sleep(0.5)
            self.assertEqual(len(fake.server.connections), 1)


if __name__ == "__main__":
    unittest.main()
