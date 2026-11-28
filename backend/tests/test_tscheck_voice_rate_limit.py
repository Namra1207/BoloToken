"""Voice endpoints are rate limited: POST /api/voice/tts more than 60 times/minute from one
client gets 429; normal (low-volume) use is unaffected.

Fired concurrently (not serially) so all requests land inside the same rate-limit window —
serial requests at ~1.5s each (network TTS latency) never fill a 60/min bucket in real time.
"""

import asyncio

import httpx
import pytest


@pytest.mark.asyncio
async def test_tts_rate_limited_after_60_per_minute(backend_url):
    url = f"{backend_url}/api/voice/tts"
    payload = {"text": "hi", "language": "en", "tier": "basic"}

    async def one(c: httpx.AsyncClient) -> int:
        r = await c.post(url, json=payload)
        return r.status_code

    async with httpx.AsyncClient(timeout=30.0) as c:
        # normal use: a handful of calls must not be rate limited
        normal_codes = await asyncio.gather(*[one(c) for _ in range(5)])
        assert all(code == 200 for code in normal_codes), normal_codes

        # burst well past the 60/minute budget, fired concurrently so it lands in one window
        burst_codes = await asyncio.gather(*[one(c) for _ in range(70)])

    assert 429 in burst_codes, f"expected at least one 429 in burst, got: {set(burst_codes)}"
    ok_count = sum(1 for c in burst_codes if c == 200)
    too_many_count = sum(1 for c in burst_codes if c == 429)
    # allow some slack for the 5 normal calls already spent from the same minute bucket
    assert ok_count <= 65, f"rate limiter let through too many requests: {ok_count} 200s"
    assert too_many_count > 0
