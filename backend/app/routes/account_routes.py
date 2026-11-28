"""Account settings REST helpers (e.g. profile image upload)."""

from app.routes.dependencies import require_user_id
from app.services.identity import profile_picture
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

router = APIRouter(prefix="/api/account", tags=["account"])


@router.post("/profile-picture")
async def upload_profile_picture(
    file: UploadFile = File(...),
    user_id: str = Depends(require_user_id),
):
    """Store an avatar image and persist its URL on the user row.

    Uses durable Supabase Storage when configured (required on stateless hosts),
    otherwise the local generated-files web root (local development).
    """
    data = await file.read(profile_picture.MAX_BYTES + 1)
    try:
        public_path = profile_picture.store(user_id, data, file.content_type)
    except profile_picture.ProfilePictureError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from None
    return {"profilePictureUrl": public_path}
