import json
import sqlite3
from contextlib import contextmanager
from typing import Iterator
from app.core.config import get_settings

EXTRA_COLUMNS = {
    "pronunciation": "TEXT NOT NULL DEFAULT ''",
    "part_of_speech": "TEXT NOT NULL DEFAULT 'Noun'",
    "synonyms": "TEXT NOT NULL DEFAULT '[]'",
    "confidence": "REAL NOT NULL DEFAULT 0.85",
    "confidence_level": "TEXT NOT NULL DEFAULT 'High'",
    "provisional": "INTEGER NOT NULL DEFAULT 0",
    "occurrence_count": "INTEGER NOT NULL DEFAULT 1",
    "known": "INTEGER NOT NULL DEFAULT 0",
    "familiarity_status": "TEXT NOT NULL DEFAULT 'Unknown'",
    "antonyms": "TEXT NOT NULL DEFAULT '[]'",
    "last_seen": "TEXT NOT NULL DEFAULT ''",
}


def init_db(db_path: str | None = None) -> None:
    path = db_path or get_settings().database_path
    with sqlite3.connect(path) as conn:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS dictionary_terms (
                id TEXT PRIMARY KEY,
                term TEXT NOT NULL,
                normalized_term TEXT NOT NULL UNIQUE,
                simple_definition TEXT NOT NULL,
                detailed_explanation TEXT NOT NULL,
                contextual_meaning TEXT NOT NULL,
                category TEXT NOT NULL,
                example TEXT NOT NULL DEFAULT '',
                example_sentence TEXT NOT NULL DEFAULT '',
                related_terms TEXT NOT NULL DEFAULT '[]',
                difficulty_level TEXT NOT NULL DEFAULT 'Intermediate',
                source_website TEXT NOT NULL DEFAULT '',
                source_title TEXT NOT NULL DEFAULT '',
                timestamp TEXT NOT NULL DEFAULT '',
                contexts TEXT NOT NULL DEFAULT '[]',
                date_discovered TEXT NOT NULL,
                last_updated TEXT NOT NULL,
                user_notes TEXT NOT NULL DEFAULT '',
                favorite INTEGER NOT NULL DEFAULT 0,
                understood INTEGER NOT NULL DEFAULT 0,
                needs_revision INTEGER NOT NULL DEFAULT 1,
                review_count INTEGER NOT NULL DEFAULT 0,
                pronunciation TEXT NOT NULL DEFAULT '',
                part_of_speech TEXT NOT NULL DEFAULT 'Noun',
                synonyms TEXT NOT NULL DEFAULT '[]',
                confidence REAL NOT NULL DEFAULT 0.85,
                confidence_level TEXT NOT NULL DEFAULT 'High',
                provisional INTEGER NOT NULL DEFAULT 0,
                occurrence_count INTEGER NOT NULL DEFAULT 1,
                known INTEGER NOT NULL DEFAULT 0,
                last_seen TEXT NOT NULL DEFAULT ''
            );
            """
        )
        existing_cols = {
            row[1] for row in conn.execute("PRAGMA table_info(dictionary_terms)").fetchall()
        }
        for col, col_def in EXTRA_COLUMNS.items():
            if col not in existing_cols:
                conn.execute(f"ALTER TABLE dictionary_terms ADD COLUMN {col} {col_def};")

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS revision_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                term_id TEXT NOT NULL,
                understood INTEGER NOT NULL,
                reviewed_at TEXT NOT NULL
            );
            """
        )
        conn.commit()


@contextmanager
def get_conn(db_path: str | None = None) -> Iterator[sqlite3.Connection]:
    path = db_path or get_settings().database_path
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def row_to_term_dict(row: sqlite3.Row) -> dict:
    keys = row.keys()
    return {
        "id": row["id"],
        "term": row["term"],
        "pronunciation": row["pronunciation"] if "pronunciation" in keys else "",
        "part_of_speech": row["part_of_speech"] if "part_of_speech" in keys else "Noun",
        "simple_definition": row["simple_definition"],
        "detailed_explanation": row["detailed_explanation"],
        "contextual_meaning": row["contextual_meaning"],
        "category": row["category"],
        "example": row["example"],
        "example_sentence": row["example_sentence"],
        "synonyms": json.loads(row["synonyms"] or "[]") if "synonyms" in keys else [],
        "related_terms": json.loads(row["related_terms"] or "[]"),
        "difficulty_level": row["difficulty_level"],
        "source_website": row["source_website"],
        "source_title": row["source_title"],
        "timestamp": row["timestamp"],
        "contexts": json.loads(row["contexts"] or "[]"),
        "date_discovered": row["date_discovered"],
        "last_updated": row["last_updated"],
        "last_seen": row["last_seen"] if "last_seen" in keys and row["last_seen"] else row["last_updated"],
        "user_notes": row["user_notes"],
        "favorite": bool(row["favorite"]),
        "understood": bool(row["understood"]),
        "known": bool(row["known"]) if "known" in keys else bool(row["understood"]),
        "familiarity_status": row["familiarity_status"] if "familiarity_status" in keys else "Unknown",
        "antonyms": json.loads(row["antonyms"] or "[]") if "antonyms" in keys else [],
        "needs_revision": bool(row["needs_revision"]),
        "review_count": int(row["review_count"]),
        "occurrence_count": int(row["occurrence_count"]) if "occurrence_count" in keys else 1,
        "confidence": float(row["confidence"]) if "confidence" in keys else 0.85,
        "confidence_level": row["confidence_level"] if "confidence_level" in keys else "High",
        "provisional": bool(row["provisional"]) if "provisional" in keys else False,
    }
