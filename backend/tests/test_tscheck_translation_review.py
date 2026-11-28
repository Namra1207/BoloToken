"""Admin translation overrides: PUT /api/admin/translations stores an override that GET
/api/i18n/overrides exposes to the patient UI; non-admin is rejected; revert removes it."""

import uuid

from .conftest import api_url


async def test_admin_can_save_and_revert_translation_override(admin_aclient):
    admin = admin_aclient
    key = f"tscheck_phrase_{uuid.uuid4().hex[:8]}"
    lang = "hi"
    value = "TEST_ अनुवाद जांच"

    put_resp = admin.put("/admin/translations", json={
        "language": lang, "key": key, "value": value})
    assert put_resp.status_code == 200, put_resp.text
    assert put_resp.json()["value"] == value

    overrides = admin.get("/i18n/overrides")
    assert overrides.status_code == 200, overrides.text
    body = overrides.json()
    assert lang in body and key in body[lang] and body[lang][key] == value

    list_resp = admin.get("/admin/translations", params={"language": lang})
    assert list_resp.status_code == 200
    assert any(row["key"] == key and row["value"] == value for row in list_resp.json())

    revert_resp = admin.delete(f"/admin/translations/{lang}/{key}")
    assert revert_resp.status_code == 200, revert_resp.text

    overrides_after = admin.get("/i18n/overrides")
    after_body = overrides_after.json()
    assert key not in after_body.get(lang, {}), "reverted key must disappear from overrides"


async def test_non_admin_rejected_on_translations_endpoint(aclient):
    r = await aclient.put(api_url("/admin/translations"), json={
        "language": "hi", "key": "tscheck_unauth", "value": "x"})
    assert r.status_code in (401, 403), r.text

    r2 = await aclient.get(api_url("/admin/translations"))
    assert r2.status_code in (401, 403), r2.text
