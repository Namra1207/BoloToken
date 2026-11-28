"""Logo branding: admin can upload a small PNG logo (persists via PUT /api/admin/settings
logo_data, readable from public GET /api/display/branding), and the API rejects non-image data
(422) and oversized payloads (>500KB). Logo is restored to default afterward."""

import base64

import pytest

from .conftest import api_url

TINY_PNG = base64.b64encode(bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108"
    "0600000031b26b1f0000000a4944415478da63000100000500"
    "01d3101b4b0000000049454e44ae426082")).decode()


def test_admin_can_set_and_reset_logo(admin_aclient):
    admin = admin_aclient
    data_uri = f"data:image/png;base64,{TINY_PNG}"
    try:
        put_resp = admin.put("/admin/settings", json={"logo_data": data_uri})
        assert put_resp.status_code == 200, put_resp.text
        assert put_resp.json()["logo_data"] == data_uri

        branding = admin.get(api_url("/display/branding"))
        assert branding.status_code == 200, branding.text
        assert branding.json()["logo_data"] == data_uri
    finally:
        reset_resp = admin.put("/admin/settings", json={"logo_data": ""})
        assert reset_resp.status_code == 200, reset_resp.text
        branding2 = admin.get(api_url("/display/branding"))
        assert branding2.json()["logo_data"] == ""


def test_non_image_logo_data_rejected(admin_aclient):
    admin = admin_aclient
    r = admin.put("/admin/settings", json={"logo_data": "data:text/plain;base64,aGVsbG8="})
    assert r.status_code == 422, r.text


def test_oversized_logo_rejected(admin_aclient):
    admin = admin_aclient
    huge_b64 = base64.b64encode(b"\x00" * 600_000).decode()
    r = admin.put("/admin/settings", json={"logo_data": f"data:image/png;base64,{huge_b64}"})
    assert r.status_code in (413, 422), r.text
