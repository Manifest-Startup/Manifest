import asyncio
import json
import os
import re
import shutil
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

from dotenv import load_dotenv

try:
    import requests as _requests
except ImportError:
    _requests = None  # type: ignore[assignment]

from app.assets import ASSETS_DIR
from app.db.database import create_database_client, get_db_connection
from app.services.integrations.connections import connected_partner_names
from app.utils.logger import logger

if os.path.exists(".env"):
    load_dotenv()

logger.info("idea_utils loaded with PostgreSQL database")

PROJECT_ROOT = (
    Path(__file__).resolve().parents[4]
)  # repository root (generated/ lives here locally)
GENERATED_PDF_ROOT = PROJECT_ROOT / "generated" / "pdfs"
USPTO_COVERSHEET_TEMPLATE = ASSETS_DIR / "uspto" / "sb0016.pdf"


def _get_idea_user_id(idea_id):
    try:
        with get_db_connection() as conn, conn.cursor() as cur:
            cur.execute("SELECT user_id FROM ideas WHERE idea_id = %s", (idea_id,))
            row = cur.fetchone()
            return str(row["user_id"]) if row else None
    except RuntimeError as exc:
        logger.info(f"Falling back to database client for user lookup on idea_id {idea_id}: {exc}")
        result = (
            create_database_client()
            .table("ideas")
            .select("user_id")
            .eq("idea_id", idea_id)
            .single()
            .execute()
        )
        row = result.data if result else None
        return str(row["user_id"]) if row and row.get("user_id") else None


def _get_idea_owner_profile(idea_id):
    query = """
        SELECT
            i.user_id,
            u.email,
            u.first_name,
            u.last_name,
            u.username,
            u.address,
            u.state,
            u.country
        FROM ideas i
        LEFT JOIN users u ON u.user_id = i.user_id
        WHERE i.idea_id = %s
    """

    try:
        with get_db_connection() as conn, conn.cursor() as cur:
            cur.execute(query, (idea_id,))
            row = cur.fetchone()
            return dict(row) if row else None
    except RuntimeError as exc:
        logger.info(f"Falling back to database client for owner lookup on idea_id {idea_id}: {exc}")
        idea_result = (
            create_database_client()
            .table("ideas")
            .select("user_id")
            .eq("idea_id", idea_id)
            .single()
            .execute()
        )
        idea_row = idea_result.data if idea_result else None
        if not idea_row or not idea_row.get("user_id"):
            return None

        user_result = (
            create_database_client()
            .table("users")
            .select("user_id, email, first_name, last_name, username, address, state, country")
            .eq("user_id", idea_row["user_id"])
            .single()
            .execute()
        )
        user_row = user_result.data if user_result else {}
        profile = {"user_id": str(idea_row["user_id"])}
        profile.update(user_row or {})
        return profile


def _normalize_profile_text(value):
    if value is None:
        return ""
    return " ".join(str(value).split()).strip()


def _display_name_from_profile(profile):
    if not profile:
        return ""

    first_name = _normalize_profile_text(profile.get("first_name"))
    last_name = _normalize_profile_text(profile.get("last_name"))
    if first_name or last_name:
        return " ".join(part for part in [first_name, last_name] if part)

    username = _normalize_profile_text(profile.get("username"))
    if username:
        return username

    email = _normalize_profile_text(profile.get("email"))
    if email:
        return email.split("@", 1)[0]

    return ""


def _split_address_components(address):
    normalized = _normalize_profile_text(address)
    if not normalized:
        return {
            "street": "",
            "city": "",
            "state": "",
            "zip_code": "",
            "country": "",
        }

    parts = [part.strip() for part in normalized.split(",") if part.strip()]
    street = normalized
    city = ""
    state = ""
    zip_code = ""
    country = ""

    if len(parts) >= 2:
        street = parts[0]
        city = parts[1]
    if len(parts) >= 3:
        state_zip = parts[2].split()
        if state_zip:
            state = state_zip[0]
            if len(state_zip) > 1:
                zip_code = " ".join(state_zip[1:])
    if len(parts) >= 4:
        country = parts[3]

    return {
        "street": street,
        "city": city,
        "state": state,
        "zip_code": zip_code,
        "country": country,
    }


def _build_patent_coversheet_field_data(title, owner_profile):
    owner_profile = owner_profile or {}
    display_name = _display_name_from_profile(owner_profile)
    first_name = _normalize_profile_text(owner_profile.get("first_name"))
    last_name = _normalize_profile_text(owner_profile.get("last_name"))

    if not first_name and not last_name and display_name:
        name_parts = display_name.split()
        if len(name_parts) > 1:
            first_name = " ".join(name_parts[:-1])
            last_name = name_parts[-1]
        else:
            first_name = display_name

    address_parts = _split_address_components(owner_profile.get("address"))
    state = _normalize_profile_text(owner_profile.get("state")) or address_parts["state"]
    country = _normalize_profile_text(owner_profile.get("country")) or address_parts["country"]
    city = address_parts["city"]
    residence_location = ", ".join(part for part in [city, state or country] if part)

    email = _normalize_profile_text(owner_profile.get("email"))
    phone_number = _normalize_profile_text(owner_profile.get("phone_number"))

    return {
        "given_name": first_name,
        "family_name": last_name,
        "first_named_inventor": display_name if not (first_name or last_name) else "",
        "residence_location": residence_location,
        "title_of_invention": title,
        "name_of_applicant": display_name,
        "correspondence_address": address_parts["street"],
        "city": city,
        "state": state,
        "zip_code": address_parts["zip_code"],
        "country": country,
        "phone_number": phone_number,
        "email": email,
        "signature": display_name,
        "typed_or_printed_name": display_name,
        "registration_number": "",
        "telephone": phone_number,
        "docket_number": "",
        "date": datetime.utcnow().strftime("%m/%d/%Y"),
    }


def _update_idea_documents(idea_id, update_data):
    document_fields = {
        key: value for key, value in update_data.items() if key not in ("idea_id", "user_id")
    }
    if not document_fields:
        return

    try:
        with get_db_connection() as conn, conn.cursor() as cur:
            set_clauses = []
            values = []
            for key, value in document_fields.items():
                set_clauses.append(f"{key} = %s")
                values.append(value)
            values.append(idea_id)
            cur.execute(f"UPDATE ideas SET {', '.join(set_clauses)} WHERE idea_id = %s", values)
            conn.commit()
    except RuntimeError as exc:
        logger.info(f"Falling back to database client for idea update on idea_id {idea_id}: {exc}")
        create_database_client().table("ideas").update(document_fields).eq(
            "idea_id", idea_id
        ).execute()

    user_id = update_data.get("user_id")
    if user_id:
        from app.services.ideas.list_metadata import refresh_idea_list_metadata
        from app.services.shared import live_updates

        refresh_idea_list_metadata(create_database_client(), idea_id, str(user_id))
        live_updates.publish("documents", user_ids=[user_id], idea_id=idea_id)


def _upsert_generated_document(table_name, idea_id, user_id, description):
    payload = {
        "idea_id": idea_id,
        "user_id": user_id,
        "description": description,
    }

    try:
        with get_db_connection() as conn, conn.cursor() as cur:
            cur.execute(
                f"""
                        INSERT INTO {table_name} (idea_id, user_id, description)
                        VALUES (%s, %s, %s)
                        ON CONFLICT (idea_id) DO UPDATE SET description = EXCLUDED.description
                    """,
                (idea_id, user_id, description),
            )
            conn.commit()
    except RuntimeError as exc:
        logger.info(
            f"Falling back to database client for {table_name} upsert on idea_id {idea_id}: {exc}"
        )
        create_database_client().table(table_name).upsert(payload, on_conflict="idea_id").execute()


def _upsert_patent_pdfs(idea_id, user_id, title, spec_pdf_url, coversheet_pdf_url):
    import uuid

    ip_payload = {
        "ip_id": str(uuid.uuid4()),
        "idea_id": idea_id,
        "user_id": user_id,
        "type": "provisional_patent",
        "title_of_invention": title,
        "pdf_url": json.dumps(
            {
                "specification_pdf": spec_pdf_url,
                "coversheet_pdf": coversheet_pdf_url,
            }
        ),
        "status": "draft",
    }

    try:
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                        INSERT INTO intellectual_properties (ip_id, idea_id, user_id, type, title_of_invention, pdf_url, status)
                        VALUES (%s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (idea_id) DO UPDATE SET
                            pdf_url = EXCLUDED.pdf_url,
                            status = EXCLUDED.status
                    """,
                    (
                        ip_payload["ip_id"],
                        idea_id,
                        user_id,
                        ip_payload["type"],
                        title,
                        ip_payload["pdf_url"],
                        ip_payload["status"],
                    ),
                )
                conn.commit()
    except RuntimeError as exc:
        logger.info(
            f"Falling back to database client for patent PDF upsert on idea_id {idea_id}: {exc}"
        )
        create_database_client().table("intellectual_properties").upsert(
            ip_payload, on_conflict="idea_id"
        ).execute()


def _extract_markdown_section(section, text):
    match = re.search(rf"^# {re.escape(section)}\n(.+?)(?=^# |\Z)", text, re.DOTALL | re.MULTILINE)
    return match.group(1).strip() if match else ""


def reason_for(exc: Exception) -> str:
    """Why a document wasn't drafted, in words for the person."""
    from app.services.ai.agent_link import AgentLinkError
    from app.services.ai.credentials import KeyRejectedError, MissingOpenAIKeyError

    if isinstance(exc, AgentLinkError | KeyRejectedError | MissingOpenAIKeyError):
        return str(exc)
    return "Something went wrong while drafting. Try again."


def _draft_canvas(manager) -> str | None:
    manager.bmc.update()
    if not manager.bmc.summary:  # the canvas service logs its errors instead of raising them
        manager.bmc.update()
    if not manager.bmc.summary and isinstance(manager.bmc.last_error, Exception):
        raise manager.bmc.last_error
    return manager.bmc.summary


def _draft_similar_ideas(manager) -> str | None:
    manager.similar_ideas.update()
    return manager.get_similar_ideas()


def _draft_patent(manager) -> str | None:
    from app.services.documents.provisional_patent import ProvisionalPatent

    return ProvisionalPatent(manager).generate()


# Document kind (services/documents/authored.KINDS) -> how it is drafted, in this order.
DRAFTERS = {
    "business_model_canvas": _draft_canvas,
    "pitch_deck": lambda manager: manager.generate_pitch_deck(),
    "product_requirements_document": lambda manager: (
        manager.generate_product_requirements_document()
    ),
    "provisional_patent": _draft_patent,
    "similar_ideas": _draft_similar_ideas,
}


def _keep_in_versions(idea_id: str, column: str, description: str, text: str) -> None:
    """Versions are saved while their documents are still being drafted: complete the ones of
    this same note, so restoring one brings its documents back."""
    if column == "similar_ideas":  # versions don't store it
        return
    try:
        (
            create_database_client()
            .table("idea_versions")
            .update({column: text})
            .eq("idea_id", idea_id)
            .eq("description", description)
            .is_(column, None)
            .execute()
        )
    except Exception as exc:  # noqa: BLE001 — the document itself is saved
        logger.warning("[documents] version not completed: %s", type(exc).__name__)


def _owner_of(idea_id: str) -> tuple[dict | None, str | None]:
    """The owner's profile (for the patent cover sheet) and user id, as far as they are known."""
    profile, user_id = None, None
    try:
        profile = _get_idea_owner_profile(idea_id)
        user_id = str((profile or {}).get("user_id") or "") or _get_idea_user_id(idea_id)
    except Exception as e:
        logger.error(f"Error fetching owner for idea_id {idea_id}: {e}")
    return profile, user_id


def _draft_one(manager, kind: str, idea_id: str, user_id: str | None, description: str) -> str:
    """Write one document and save it at once."""
    from app.services.documents import authored

    text = DRAFTERS[kind](manager)
    if not text or not text.strip():
        raise RuntimeError("the draft came back empty")
    authored.save(idea_id=idea_id, owner_id=user_id, document_type=kind, content=text)
    _keep_in_versions(idea_id, authored.KINDS[kind].column, description, text.strip())
    return text


def generate_background_tasks(
    idea_description, idea_id, sio=None, sid=None, loop=None, *, only=None, on_saved=None
) -> dict[str, str]:
    """Draft an idea's documents (``only`` those kinds) and save each one as soon as it is
    written, so a later failure or a restart never loses a finished document. Returns the kinds
    that failed, with the reason; ``on_saved(kind)`` is called after each save."""
    from app.managers.manifest_manager import ManifestManager
    from app.services.ai.credentials import MissingOpenAIKeyError

    kinds = [kind for kind in DRAFTERS if only is None or kind in only]
    if not idea_description:
        logger.info(
            f"No description provided for idea_id {idea_id}. Skipping background generation."
        )
        return {}

    owner_profile, user_id = _owner_of(idea_id)

    # A manager of its own for this run: the idea description and partners live on it, so
    # concurrent runs for different ideas cannot overwrite each other.
    manager = ManifestManager.for_idea(idea_description, connected_partner_names(user_id))

    # No key, no documents: the app shows "add your OpenAI key" instead of a template
    # that was never drafted for this idea.
    if not manager.ai_layer.is_available():
        logger.info(f"No AI for idea_id {idea_id}: skipping document generation.")
        return dict.fromkeys(kinds, reason_for(MissingOpenAIKeyError()))

    failed: dict[str, str] = {}
    texts: dict[str, str] = {}
    for kind in kinds:
        try:
            text = _draft_one(manager, kind, idea_id, user_id, idea_description)
        except Exception as exc:  # noqa: BLE001 — the other documents still get drafted
            logger.error("[documents] %s failed for idea %s: %s", kind, idea_id, exc)
            failed[kind] = reason_for(exc)
            continue
        texts[kind] = text
        if on_saved:
            on_saved(kind)
        if kind == "provisional_patent":
            try:
                generate_patent_pdfs(idea_id, user_id, text, owner_profile=owner_profile)
            except Exception as exc:  # noqa: BLE001 — the draft itself is saved
                logger.error("[documents] patent PDFs failed for idea %s: %s", idea_id, exc)

    # The Socket.IO path of app.main: tell the asking client.
    if sio and loop:
        loop.call_soon_threadsafe(
            lambda: asyncio.create_task(sio.emit("similar_ideas_ready", {"idea_id": idea_id}))
        )
        if sid:
            result = {"idea_id": idea_id, "similarIdeas": texts.get("similar_ideas")}
            asyncio.run_coroutine_threadsafe(sio.emit("similar_ideas_result", result, to=sid), loop)
    return failed


def store_pdf_file(local_path, storage_bucket, storage_path):
    """Persist a generated PDF to the local web-served directory (fallback for local dev)."""
    source = Path(local_path)
    if not source.exists():
        raise FileNotFoundError(f"Generated PDF not found at {local_path}")

    destination = GENERATED_PDF_ROOT / storage_bucket / storage_path
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, destination)
    logger.info(f"Stored generated PDF at {destination}")
    return f"/generated/pdfs/{storage_bucket}/{storage_path}"


def _supabase_storage_url() -> str:
    return os.getenv("SUPABASE_URL", "").strip().rstrip("/")


def _supabase_api_key() -> str:
    return (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_KEY") or "").strip()


def _supabase_configured() -> bool:
    return bool(_supabase_storage_url() and _supabase_api_key())


def upload_bytes_to_supabase(
    payload: bytes, bucket: str, storage_path: str, content_type: str
) -> str:
    """Upload bytes to a public Supabase Storage bucket and return the public URL."""
    if _requests is None:
        raise RuntimeError("requests library is not available for Supabase upload")

    base_url = _supabase_storage_url()
    api_key = _supabase_api_key()
    auth_headers = {"apikey": api_key, "Authorization": f"Bearer {api_key}"}

    # Ensure bucket exists, create as public if missing.
    bucket_check = _requests.get(
        f"{base_url}/storage/v1/bucket/{quote(bucket, safe='')}",
        headers=auth_headers,
        timeout=20,
    )
    if bucket_check.status_code != 200:
        create = _requests.post(
            f"{base_url}/storage/v1/bucket",
            headers={**auth_headers, "Content-Type": "application/json"},
            json={"id": bucket, "name": bucket, "public": True},
            timeout=20,
        )
        if create.status_code not in {200, 201, 409}:
            create.raise_for_status()

    object_url = (
        f"{base_url}/storage/v1/object/{quote(bucket, safe='')}/{quote(storage_path, safe='/')}"
    )
    resp = _requests.post(
        object_url,
        headers={**auth_headers, "Content-Type": content_type, "x-upsert": "true"},
        data=payload,
        timeout=120,
    )
    if resp.status_code not in {200, 201}:
        resp.raise_for_status()

    return (
        f"{base_url}/storage/v1/object/public"
        f"/{quote(bucket, safe='')}/{quote(storage_path, safe='/')}"
    )


def _upload_pdf_to_supabase(local_path: str, bucket: str, storage_path: str) -> str:
    """Upload a PDF to Supabase Storage and return the public URL."""
    source = Path(local_path)
    if not source.exists():
        raise FileNotFoundError(f"Generated PDF not found at {local_path}")
    return upload_bytes_to_supabase(source.read_bytes(), bucket, storage_path, "application/pdf")


def upload_pdf_to_supabase_storage(local_path: str, storage_bucket: str, storage_path: str) -> str:
    """Upload a PDF to Supabase Storage when configured, otherwise store it locally."""
    if _supabase_configured():
        return _upload_pdf_to_supabase(local_path, storage_bucket, storage_path)
    return store_pdf_file(local_path, storage_bucket, storage_path)


def generate_patent_pdfs(idea_id: str, user_id: str, patent_draft: str, owner_profile=None):
    """
    Generate specification and coversheet PDFs from a patent draft text, upload them to
    Supabase Storage (or local fallback), persist URLs to the intellectual_properties table,
    and return (spec_pdf_url, coversheet_pdf_url).  Either value may be None on failure.
    """
    from app.services.documents.patent_pdf import (
        fill_coversheet_with_pypdf,
        generate_specification_pdf,
    )

    title = _extract_markdown_section("Title", patent_draft)
    abstract = _extract_markdown_section("Abstract", patent_draft)
    description = _extract_markdown_section("Description", patent_draft)
    claims = _extract_markdown_section("Claims", patent_draft)
    drawings = _extract_markdown_section("Suggested Drawings", patent_draft)

    if not (title and abstract and description and claims):
        logger.warning(f"[Patent] Skipping PDF generation for idea_id {idea_id}: missing sections")
        return None, None

    import uuid as _uuid

    ip_id = str(_uuid.uuid4())
    storage_bucket = "patents"
    spec_pdf_url = None
    coversheet_pdf_url = None

    spec_pdf_path = f"/tmp/specification_{idea_id}.pdf"
    try:
        generate_specification_pdf(spec_pdf_path, title, abstract, description, claims, drawings)
        spec_pdf_url = upload_pdf_to_supabase_storage(
            spec_pdf_path, storage_bucket, f"{ip_id}/specification.pdf"
        )
        logger.info(f"[Patent] Stored specification PDF at {spec_pdf_url}")
    except Exception as exc:
        logger.error(f"[Patent] Error generating/storing specification PDF: {exc}")

    coversheet_pdf_path = f"/tmp/coversheet_{idea_id}.pdf"
    try:
        if owner_profile is None:
            owner_profile = _get_idea_owner_profile(idea_id)
        field_data = _build_patent_coversheet_field_data(title, owner_profile)
        fill_coversheet_with_pypdf(str(USPTO_COVERSHEET_TEMPLATE), coversheet_pdf_path, field_data)
        coversheet_pdf_url = upload_pdf_to_supabase_storage(
            coversheet_pdf_path, storage_bucket, f"{ip_id}/coversheet.pdf"
        )
        logger.info(f"[Patent] Stored coversheet PDF at {coversheet_pdf_url}")
    except Exception as exc:
        logger.error(f"[Patent] Error generating/storing coversheet PDF: {exc}")

    if (spec_pdf_url or coversheet_pdf_url) and user_id:
        try:
            _upsert_patent_pdfs(idea_id, user_id, title, spec_pdf_url, coversheet_pdf_url)
            logger.info(
                f"[Patent] Saved patent PDFs to intellectual_properties for idea_id {idea_id}"
            )
        except Exception as exc:
            logger.error(f"[Patent] Error upserting patent PDFs: {exc}")

    return spec_pdf_url, coversheet_pdf_url
