"""Native-speaker translation review: admin overrides for any assistant/interface phrase.
Overrides are public (they are UI strings) and merged over the bundled translations."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from lib.auth import audit, require_admin
from lib.db import db
from models.models import TranslationIn, TranslationOverride

router = APIRouter(tags=["i18n"])


@router.get("/i18n/overrides")
async def overrides() -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    async for d in db.translation_overrides.find({}, {"_id": 0, "language": 1, "key": 1, "value": 1}):
        out.setdefault(d["language"], {})[d["key"]] = d["value"]
    return out


@router.get("/admin/translations", response_model=list[TranslationOverride])
async def list_overrides(language: str | None = None, _: dict = Depends(require_admin)):
    q = {"language": language} if language else {}
    docs = await db.translation_overrides.find(q, {"_id": 0}).sort("updated_at", -1).to_list(2000)
    return [TranslationOverride(**d) for d in docs]


@router.put("/admin/translations", response_model=TranslationOverride)
async def save_override(body: TranslationIn, user: dict = Depends(require_admin)):
    value = body.value.strip()
    if not value or not body.key.strip():
        raise HTTPException(status_code=422, detail="phrase cannot be empty")
    doc = {"language": body.language, "key": body.key.strip(), "value": value[:600],
           "updated_by": user["username"], "updated_at": datetime.now(timezone.utc)}
    await db.translation_overrides.update_one(
        {"language": doc["language"], "key": doc["key"]}, {"$set": doc}, upsert=True)
    await audit("translation_updated", actor=user["username"], role="admin",
                target=f"{body.language}.{body.key}")
    return TranslationOverride(**doc)


@router.delete("/admin/translations/{language}/{key}")
async def revert_override(language: str, key: str, user: dict = Depends(require_admin)):
    """Revert one phrase to the bundled translation (removes only that single override)."""
    res = await db.translation_overrides.delete_one({"language": language, "key": key})
    await audit("translation_reverted", actor=user["username"], role="admin", target=f"{language}.{key}")
    return {"ok": True, "removed": res.deleted_count}
