"""Admin can change the website footer (text + links + show/hide toggle).

PUT /api/admin/settings accepts footer_text, footer_links, show_footer; GET /api/display/branding
(public, unauthenticated) reflects them. An unsafe link scheme (javascript:) is rejected with 422.
Restores the original defaults in a finally block so the seeded app state is unchanged afterward.
"""

import httpx
import pytest

DEFAULT_FOOTER_TEXT = "BoloToken Clinic \u00b7 The Queue That Speaks Your Language"


@pytest.fixture
def anon(backend_url):
    with httpx.Client(base_url=f"{backend_url}/api", timeout=30.0) as c:
        yield c


def test_admin_can_edit_footer_text_and_links_then_restore(admin_aclient, anon):
    admin = admin_aclient

    # sanity: capture current state so we always restore exactly, regardless of prior residue
    before = anon.get("/display/branding").json()

    try:
        new_text = "TSCHECK Footer Text for Automated Testing"
        new_links = [{"label": "Call us", "url": "tel:+919800000000"}]
        r = admin.put(
            "/admin/settings",
            json={"footer_text": new_text, "footer_links": new_links, "show_footer": True},
        )
        assert r.status_code == 200, r.text

        branding = anon.get("/display/branding").json()
        assert branding["footer_text"] == new_text
        assert branding["footer_links"] == new_links
        assert branding["show_footer"] is True

        # hide the footer
        r2 = admin.put("/admin/settings", json={"show_footer": False})
        assert r2.status_code == 200, r2.text
        assert anon.get("/display/branding").json()["show_footer"] is False

        # unsafe scheme rejected
        r3 = admin.put(
            "/admin/settings",
            json={"footer_links": [{"label": "bad", "url": "javascript:alert(1)"}]},
        )
        assert r3.status_code == 422, r3.text
    finally:
        restore = admin.put(
            "/admin/settings",
            json={
                "footer_text": before.get("footer_text", DEFAULT_FOOTER_TEXT),
                "footer_links": before.get("footer_links", []),
                "show_footer": before.get("show_footer", True),
            },
        )
        assert restore.status_code == 200, restore.text
        restored = anon.get("/display/branding").json()
        assert restored["footer_text"] == before.get("footer_text", DEFAULT_FOOTER_TEXT)
        assert restored["footer_links"] == before.get("footer_links", [])
        assert restored["show_footer"] == before.get("show_footer", True)
