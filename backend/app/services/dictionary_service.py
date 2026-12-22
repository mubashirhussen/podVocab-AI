import csv
import io
import json
import uuid
from datetime import datetime, timezone
from app.database.db import get_conn, row_to_term_dict
from app.schemas.models import DictionaryTermCreate, DictionaryTermUpdate


def normalize_term(term: str) -> str:
    return " ".join((term or "").strip().lower().split())


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def upsert_term(payload: DictionaryTermCreate) -> dict:
    norm = normalize_term(payload.term)
    now = utc_now_iso()
    new_context = (
        {
            "context": payload.original_context,
            "source_website": payload.source_website,
            "source_title": payload.source_title,
            "timestamp": payload.timestamp,
            "date_seen": now,
        }
        if payload.original_context or payload.source_title
        else None
    )

    with get_conn() as conn:
        existing = conn.execute(
            "SELECT * FROM dictionary_terms WHERE normalized_term = ?", (norm,)
        ).fetchone()

        if existing:
            contexts = json.loads(existing["contexts"] or "[]")
            if new_context and not any(
                c.get("context") == new_context["context"] and c.get("timestamp") == new_context["timestamp"]
                for c in contexts
            ):
                contexts.append(new_context)

            conn.execute(
                """
                UPDATE dictionary_terms
                SET contexts = ?,
                    contextual_meaning = CASE WHEN ? != '' THEN ? ELSE contextual_meaning END,
                    source_website = CASE WHEN ? != '' THEN ? ELSE source_website END,
                    source_title = CASE WHEN ? != '' THEN ? ELSE source_title END,
                    timestamp = CASE WHEN ? != '' THEN ? ELSE timestamp END,
                    last_updated = ?
                WHERE id = ?
                """,
                (
                    json.dumps(contexts),
                    payload.contextual_meaning,
                    payload.contextual_meaning,
                    payload.source_website,
                    payload.source_website,
                    payload.source_title,
                    payload.source_title,
                    payload.timestamp,
                    payload.timestamp,
                    now,
                    existing["id"],
                ),
            )
            updated = conn.execute(
                "SELECT * FROM dictionary_terms WHERE id = ?", (existing["id"],)
            ).fetchone()
            return row_to_term_dict(updated)

        term_id = str(uuid.uuid4())
        contexts = [new_context] if new_context else []
        conn.execute(
            """
            INSERT INTO dictionary_terms (
                id, term, normalized_term, simple_definition, detailed_explanation,
                contextual_meaning, category, example, example_sentence, related_terms,
                difficulty_level, source_website, source_title, timestamp, contexts,
                date_discovered, last_updated, user_notes, favorite, understood, needs_revision, review_count
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 0)
            """,
            (
                term_id,
                payload.term.strip(),
                norm,
                payload.simple_definition.strip(),
                (payload.detailed_explanation or payload.simple_definition).strip(),
                (payload.contextual_meaning or payload.simple_definition).strip(),
                payload.category.strip() or "Other",
                payload.example.strip(),
                payload.example_sentence.strip(),
                json.dumps(payload.related_terms),
                payload.difficulty_level,
                payload.source_website.strip(),
                payload.source_title.strip(),
                payload.timestamp.strip(),
                json.dumps(contexts),
                now,
                now,
                payload.user_notes.strip(),
                1 if payload.favorite else 0,
            ),
        )
        created = conn.execute(
            "SELECT * FROM dictionary_terms WHERE id = ?", (term_id,)
        ).fetchone()
        return row_to_term_dict(created)


def list_terms(
    search: str = "",
    category: str = "",
    difficulty: str = "",
    favorite_only: bool = False,
    sort_by: str = "date_desc",
) -> list[dict]:
    query = "SELECT * FROM dictionary_terms WHERE 1=1"
    params: list = []

    if search:
        like = f"%{search.strip()}%"
        query += " AND (term LIKE ? OR simple_definition LIKE ? OR user_notes LIKE ?)"
        params.extend([like, like, like])
    if category:
        query += " AND category = ?"
        params.append(category)
    if difficulty:
        query += " AND difficulty_level = ?"
        params.append(difficulty)
    if favorite_only:
        query += " AND favorite = 1"

    order_map = {
        "alpha_asc": "LOWER(term) ASC",
        "alpha_desc": "LOWER(term) DESC",
        "date_asc": "date_discovered ASC",
        "date_desc": "date_discovered DESC",
    }
    query += f" ORDER BY {order_map.get(sort_by, 'date_discovered DESC')}"

    with get_conn() as conn:
        rows = conn.execute(query, params).fetchall()
    return [row_to_term_dict(r) for r in rows]


def get_term(term_id: str) -> dict | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM dictionary_terms WHERE id = ?", (term_id,)).fetchone()
    return row_to_term_dict(row) if row else None


def update_term(term_id: str, patch: DictionaryTermUpdate) -> dict | None:
    existing = get_term(term_id)
    if not existing:
        return None

    data = patch.model_dump(exclude_unset=True)
    if not data:
        return existing

    fields = []
    values = []
    for key, val in data.items():
        if key == "term" and val:
            fields.append("term = ?")
            values.append(val.strip())
            fields.append("normalized_term = ?")
            values.append(normalize_term(val))
        elif key == "related_terms" and val is not None:
            fields.append("related_terms = ?")
            values.append(json.dumps(val))
        elif key in {"favorite", "understood", "known", "needs_revision"} and val is not None:
            fields.append(f"{key} = ?")
            values.append(1 if val else 0)
        elif val is not None:
            fields.append(f"{key} = ?")
            values.append(val)

    fields.append("last_updated = ?")
    values.append(utc_now_iso())
    values.append(term_id)

    with get_conn() as conn:
        conn.execute(f"UPDATE dictionary_terms SET {', '.join(fields)} WHERE id = ?", values)
    return get_term(term_id)


def delete_term(term_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM dictionary_terms WHERE id = ?", (term_id,))
    return cur.rowcount > 0


def export_terms_csv(terms: list[dict]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "ID",
            "Term",
            "Simple Definition",
            "Detailed Explanation",
            "Contextual Meaning",
            "Category",
            "Example",
            "Difficulty",
            "Source Website",
            "Source Title",
            "Timestamp",
            "Date Discovered",
            "Favorite",
            "User Notes",
        ]
    )
    for t in terms:
        writer.writerow(
            [
                t["id"],
                t["term"],
                t["simple_definition"],
                t["detailed_explanation"],
                t["contextual_meaning"],
                t["category"],
                t["example"],
                t["difficulty_level"],
                t["source_website"],
                t["source_title"],
                t["timestamp"],
                t["date_discovered"],
                t["favorite"],
                t["user_notes"],
            ]
        )
    return buf.getvalue()


def record_revision(term_id: str, understood: bool) -> dict | None:
    term = get_term(term_id)
    if not term:
        return None
    now = utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE dictionary_terms
            SET understood = ?,
                needs_revision = ?,
                review_count = review_count + 1,
                last_updated = ?
            WHERE id = ?
            """,
            (1 if understood else 0, 0 if understood else 1, now, term_id),
        )
        conn.execute(
            "INSERT INTO revision_logs (term_id, understood, reviewed_at) VALUES (?, ?, ?)",
            (term_id, 1 if understood else 0, now),
        )
    return get_term(term_id)


def get_statistics() -> dict:
    with get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) FROM dictionary_terms").fetchone()[0]
        learned = conn.execute("SELECT COUNT(*) FROM dictionary_terms WHERE understood = 1").fetchone()[0]
        needs_rev = conn.execute("SELECT COUNT(*) FROM dictionary_terms WHERE needs_revision = 1").fetchone()[0]
        favorites = conn.execute("SELECT COUNT(*) FROM dictionary_terms WHERE favorite = 1").fetchone()[0]

        cat_rows = conn.execute(
            "SELECT category, COUNT(*) as total, SUM(understood) as learned FROM dictionary_terms GROUP BY category"
        ).fetchall()
        daily_reviews = conn.execute(
            "SELECT COUNT(*) FROM revision_logs WHERE date(reviewed_at) = date('now')"
        ).fetchone()[0]
        weekly_reviews = conn.execute(
            "SELECT COUNT(*) FROM revision_logs WHERE datetime(reviewed_at) >= datetime('now', '-7 days')"
        ).fetchone()[0]

    return {
        "total_discovered": total,
        "total_learned": learned,
        "needs_revision": needs_rev,
        "favorites": favorites,
        "daily_reviews": daily_reviews,
        "weekly_reviews": weekly_reviews,
        "categories": [
            {
                "category": r["category"],
                "total": r["total"],
                "learned": r["learned"] or 0,
            }
            for r in cat_rows
        ],
    }
