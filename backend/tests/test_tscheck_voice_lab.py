"""Voice lab: POST /api/voice/tests computes wer/cer (identical text -> 0.0); the summary only
marks a language+engine 'pass' once it has >=10 samples. All sample rows created here are deleted
via the returned ids before the test ends."""

import uuid

from .conftest import api_url


async def test_identical_reference_and_hypothesis_score_zero_wer_cer(admin_aclient):
    admin = admin_aclient
    ids = []
    try:
        text = "TEST_ this is a clean reference sentence"
        r = admin.post("/voice/tests", json={
            "language": "en", "engine": "server_whisper", "category": "lab_check",
            "environment": "quiet", "speaker": "tscheck", "reference": text, "hypothesis": text,
            "latency_ms": 500, "detected_ok": True})
        assert r.status_code == 201, r.text
        body = r.json()
        ids.append(body["id"])
        assert body["wer"] == 0.0
        assert body["cer"] == 0.0
    finally:
        for i in ids:
            admin.delete(f"/voice/tests/{i}")


async def test_summary_passes_only_with_min_ten_samples(admin_aclient):
    admin = admin_aclient
    ids = []
    engine = f"tscheck_engine_{uuid.uuid4().hex[:6]}"  # unique key so we never touch real samples
    language = "en"
    try:
        for n in range(9):
            text = f"TEST_ sample number {n} for wer check"
            r = admin.post("/voice/tests", json={
                "language": language, "engine": engine, "category": "lab_check",
                "environment": "quiet", "speaker": "tscheck", "reference": text, "hypothesis": text,
                "latency_ms": 400, "detected_ok": True})
            assert r.status_code == 201, r.text
            ids.append(r.json()["id"])

        summary = admin.get("/voice/tests/summary")
        assert summary.status_code == 200
        row = next((x for x in summary.json()["rows"] if x["engine"] == engine and x["language"] == language), None)
        assert row is not None
        assert row["samples"] == 9
        assert row["passes"] is False, "must not pass with fewer than 10 samples"

        text10 = "TEST_ sample number 10 for wer check"
        r10 = admin.post("/voice/tests", json={
            "language": language, "engine": engine, "category": "lab_check",
            "environment": "quiet", "speaker": "tscheck", "reference": text10, "hypothesis": text10,
            "latency_ms": 400, "detected_ok": True})
        ids.append(r10.json()["id"])

        summary2 = admin.get("/voice/tests/summary")
        row2 = next(x for x in summary2.json()["rows"] if x["engine"] == engine and x["language"] == language)
        assert row2["samples"] == 10
        assert row2["passes"] is True, "10 identical (0 WER) samples must pass"
    finally:
        for i in ids:
            admin.delete(f"/voice/tests/{i}")
