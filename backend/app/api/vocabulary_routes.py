import json
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.core.security import enforce_rate_limit, sanitize_untrusted_text, verify_api_token
from app.database.db import get_conn, row_to_term_dict
from app.providers.base import ProviderConfigurationError, ProviderExecutionError
from app.providers.factory import get_llm_provider
from app.schemas.models import (
    DictionaryTermUpdate,
    ExtractResponse,
    ExtractedTermCandidate,
    VocabularyBatchProcessRequest,
    VocabularyItem,
    VocabularyLookupRequest,
    VocabularyProcessRequest,
    VocabularyProcessResponse,
    VocabularyReclassifyRequest,
    VocabularyRecordOut,
)
from app.services import dictionary_service
from app.services.vocabulary_nlp import (
    LEXICON,
    classify_word_difficulty,
    confidence_band,
    contextual_meaning_for_word,
    extract_candidates_nlp,
    infer_context_category,
    normalize_level,
    spelling_suggestions,
)

vocab_router = APIRouter(
    prefix="/api/vocabulary",
    dependencies=[Depends(enforce_rate_limit), Depends(verify_api_token)],
)


def _upsert_vocabulary_item(
    item: VocabularyItem,
    source_website: str = "",
    source_title: str = "",
    timestamp: str = "",
    original_context: str = "",
) -> dict:
    norm = dictionary_service.normalize_term(item.term)
    now = dictionary_service.utc_now_iso()
    new_ctx = (
        {
            "context": original_context or item.original_context,
            "source_website": source_website,
            "source_title": source_title,
            "timestamp": timestamp or item.timestamp,
            "date_seen": now,
        }
        if (original_context or item.original_context or source_title)
        else None
    )

    with get_conn() as conn:
        existing = conn.execute(
            "SELECT * FROM dictionary_terms WHERE normalized_term = ?", (norm,)
        ).fetchone()

        if existing:
            contexts = json.loads(existing["contexts"] or "[]")
            if new_ctx and not any(
                c.get("context") == new_ctx["context"] and c.get("timestamp") == new_ctx["timestamp"]
                for c in contexts
            ):
                contexts.append(new_ctx)

            conn.execute(
                """
                UPDATE dictionary_terms
                SET contexts = ?,
                    occurrence_count = occurrence_count + 1,
                    last_seen = ?,
                    last_updated = ?,
                    contextual_meaning = CASE WHEN ? != '' THEN ? ELSE contextual_meaning END
                WHERE id = ?
                """,
                (
                    json.dumps(contexts),
                    now,
                    now,
                    item.contextual_meaning,
                    item.contextual_meaning,
                    existing["id"],
                ),
            )
            updated = conn.execute(
                "SELECT * FROM dictionary_terms WHERE id = ?", (existing["id"],)
            ).fetchone()
            return row_to_term_dict(updated)

        term_id = str(uuid.uuid4())
        contexts = [new_ctx] if new_ctx else []
        conn.execute(
            """
            INSERT INTO dictionary_terms (
                id, term, normalized_term, pronunciation, part_of_speech,
                simple_definition, detailed_explanation, contextual_meaning,
                category, example, example_sentence, synonyms, related_terms,
                difficulty_level, source_website, source_title, timestamp, contexts,
                date_discovered, last_updated, last_seen, user_notes,
                favorite, understood, known, needs_revision, review_count,
                occurrence_count, confidence, confidence_level, provisional
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, 0, 0, 1, 0, 1, ?, ?, ?)
            """,
            (
                term_id,
                item.term.strip(),
                norm,
                item.pronunciation,
                item.part_of_speech,
                item.simple_definition,
                item.detailed_explanation,
                item.contextual_meaning,
                item.category,
                item.real_world_example,
                item.example_sentence,
                json.dumps(item.synonyms),
                json.dumps(item.related_terms),
                normalize_level(item.difficulty_level),
                source_website,
                source_title,
                timestamp or item.timestamp,
                json.dumps(contexts),
                now,
                now,
                now,
                item.confidence,
                item.confidence_level,
                1 if item.provisional else 0,
            ),
        )
        created = conn.execute(
            "SELECT * FROM dictionary_terms WHERE id = ?", (term_id,)
        ).fetchone()
        return row_to_term_dict(created)


async def _build_vocabulary_item(
    term: str,
    context: str,
    difficulty_hint: str,
    timestamp: str,
    confidence: float,
    llm_provider,
) -> VocabularyItem:
    low = term.strip().lower()
    lex = LEXICON.get(low)
    safe_ctx = sanitize_untrusted_text(context, max_len=4000)

    if lex and llm_provider.name == "mock":
        lvl = normalize_level(lex["level"])
        ctx_meaning = contextual_meaning_for_word(lex["term"], lex["simple"], safe_ctx)
        return VocabularyItem(
            term=lex["term"],
            pronunciation=lex.get("pronunciation", ""),
            part_of_speech=lex.get("pos", "Noun"),
            simple_definition=lex["simple"],
            detailed_explanation=f"{lex['simple']} Commonly classified at the {lvl} level.",
            contextual_meaning=ctx_meaning,
            example_sentence=f"The speaker used '{lex['term']}' while explaining {lex['category'].lower()}.",
            real_world_example=f"Understanding {lex['term']} helps follow discussions on {lex['category'].lower()}.",
            synonyms=lex.get("synonyms", []),
            related_terms=lex.get("related", []),
            difficulty_level=lvl,
            category=infer_context_category(safe_ctx, lex["category"]),
            original_context=safe_ctx,
            timestamp=timestamp,
            confidence=confidence,
            confidence_level=confidence_band(confidence),
            provisional=confidence < 0.8,
            uncertain=False,
            provider=llm_provider.name,
        )

    explained = await llm_provider.explain_term(
        term=term,
        transcript_context=safe_ctx,
        difficulty_level="Advanced" if difficulty_hint == "Hard" else difficulty_hint,
        timestamp=timestamp,
    )
    lvl = normalize_level(lex["level"] if lex else classify_word_difficulty(term, safe_ctx))
    conf = 0.45 if explained.uncertain else confidence
    c_band = confidence_band(conf)
    return VocabularyItem(
        term=explained.term,
        pronunciation=lex.get("pronunciation", "") if lex else "",
        part_of_speech=lex.get("pos", "Noun") if lex else "Noun",
        simple_definition=explained.simple_definition,
        detailed_explanation=explained.detailed_explanation,
        contextual_meaning=explained.contextual_meaning,
        example_sentence=explained.example_sentence,
        real_world_example=explained.real_world_example,
        synonyms=lex.get("synonyms", []) if lex else [],
        related_terms=explained.related_terms,
        difficulty_level=lvl,
        category=explained.category,
        original_context=safe_ctx,
        timestamp=timestamp,
        confidence=conf,
        confidence_level=c_band,
        provisional=c_band == "Medium",
        uncertain=explained.uncertain,
        spelling_suggestions=spelling_suggestions(term) if explained.uncertain else [],
        provider=llm_provider.name,
    )


@vocab_router.post("/process", response_model=VocabularyProcessResponse)
async def process_vocabulary(req: VocabularyProcessRequest) -> VocabularyProcessResponse:
    llm = get_llm_provider()
    safe_transcript = sanitize_untrusted_text(req.transcript)
    safe_context = sanitize_untrusted_text(req.context or req.transcript, max_len=4000)

    try:
        nlp_candidates = extract_candidates_nlp(safe_transcript, max_terms=req.max_terms)
        seen_lower = {c.term.lower() for c in nlp_candidates}

        if llm.name != "mock":
            llm_candidates = await llm.extract_terms(
                transcript=safe_transcript,
                context=safe_context,
                difficulty_level="Intermediate",
                max_terms=req.max_terms,
            )
            for lc in llm_candidates:
                if lc.term.lower() not in seen_lower:
                    seen_lower.add(lc.term.lower())
                    nlp_candidates.append(
                        type(nlp_candidates[0])(
                            term=lc.term,
                            difficulty_level=classify_word_difficulty(lc.term, safe_context),
                            category=lc.category,
                            confidence=lc.confidence,
                            confidence_level=confidence_band(lc.confidence),
                            reason=lc.reason,
                        )
                        if nlp_candidates
                        else None
                    )
    except ProviderConfigurationError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ProviderExecutionError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    items: list[VocabularyItem] = []
    saved_ids: list[str] = []

    for cand in [c for c in nlp_candidates if c is not None][: req.max_terms]:
        norm = dictionary_service.normalize_term(cand.term)
        with get_conn() as conn:
            existing_row = conn.execute(
                "SELECT id, familiarity_status FROM dictionary_terms WHERE normalized_term = ?",
                (norm,),
            ).fetchone()

        item = await _build_vocabulary_item(
            term=cand.term,
            context=safe_context,
            difficulty_hint=cand.difficulty_level,
            timestamp=req.timestamp,
            confidence=cand.confidence,
            llm_provider=llm,
        )

        if existing_row and existing_row["familiarity_status"] == "Mastered":
            # Increment occurrence_count in DB, but avoid repeatedly showing Mastered words
            _upsert_vocabulary_item(
                item=item,
                source_website=req.source_website,
                source_title=req.source_title,
                timestamp=req.timestamp,
                original_context=safe_context,
            )
            continue

        if existing_row:
            item.familiarity_status = existing_row["familiarity_status"]

        # Respect learner_level filter: skip Beginner when targeting Intermediate or Hard
        if req.learner_level == "Hard" and item.difficulty_level != "Hard":
            continue
        if req.learner_level == "Intermediate" and item.difficulty_level == "Beginner":
            continue

        items.append(item)
        # Save High and provisional Medium confidence items automatically; do not auto-save Low confidence
        if req.auto_save and item.confidence_level in {"High", "Medium"}:
            saved = _upsert_vocabulary_item(
                item=item,
                source_website=req.source_website,
                source_title=req.source_title,
                timestamp=req.timestamp,
                original_context=safe_context,
            )
            saved_ids.append(saved["id"])

    return VocabularyProcessResponse(items=items, saved_ids=saved_ids, provider=llm.name)


@vocab_router.post("/batch-process", response_model=list[VocabularyProcessResponse])
async def batch_process_vocabulary(req: VocabularyBatchProcessRequest) -> list[VocabularyProcessResponse]:
    results = []
    for seg in req.segments:
        results.append(await process_vocabulary(seg))
    return results


@vocab_router.post("/extract", response_model=ExtractResponse)
async def extract_vocabulary(req: VocabularyProcessRequest) -> ExtractResponse:
    llm = get_llm_provider()
    safe_transcript = sanitize_untrusted_text(req.transcript)
    nlp_candidates = extract_candidates_nlp(safe_transcript, max_terms=req.max_terms)
    return ExtractResponse(
        terms=[
            ExtractedTermCandidate(
                term=c.term,
                category=c.category,
                confidence=c.confidence,
                reason=f"[{c.difficulty_level}] {c.reason}",
                related_terms=[],
            )
            for c in nlp_candidates
        ],
        provider=llm.name,
    )


@vocab_router.post("/explain", response_model=VocabularyItem)
async def explain_vocabulary(req: VocabularyLookupRequest) -> VocabularyItem:
    llm = get_llm_provider()
    try:
        return await _build_vocabulary_item(
            term=req.term,
            context=req.context,
            difficulty_hint=classify_word_difficulty(req.term, req.context),
            timestamp=req.timestamp,
            confidence=0.9,
            llm_provider=llm,
        )
    except ProviderConfigurationError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@vocab_router.post("/lookup", response_model=VocabularyItem)
async def manual_lookup(req: VocabularyLookupRequest) -> VocabularyItem:
    llm = get_llm_provider()
    low = req.term.strip().lower()
    suggestions = spelling_suggestions(req.term)
    lex = LEXICON.get(low)

    if not lex and llm.name == "mock":
        # Do not invent meanings for unrecognized/misspelled words in deterministic mode
        is_known_acr = len(req.term.strip()) <= 6 and req.term.strip().isupper()
        if not is_known_acr:
            return VocabularyItem(
                term=req.term,
                simple_definition="Word not recognized with high confidence. Please check spelling or provide surrounding context.",
                detailed_explanation="PodVocab AI avoids inventing definitions for unrecognized or misspelled words.",
                contextual_meaning=req.context or "No context supplied.",
                difficulty_level=classify_word_difficulty(req.term, req.context),
                confidence=0.35,
                confidence_level="Low",
                provisional=False,
                uncertain=True,
                spelling_suggestions=suggestions,
                provider=llm.name,
            )

    try:
        item = await _build_vocabulary_item(
            term=req.term,
            context=req.context,
            difficulty_hint=classify_word_difficulty(req.term, req.context),
            timestamp=req.timestamp,
            confidence=0.92 if lex else 0.78,
            llm_provider=llm,
        )
        if req.save and item.confidence_level != "Low":
            _upsert_vocabulary_item(
                item=item,
                source_website=req.source_website,
                source_title=req.source_title,
                timestamp=req.timestamp,
                original_context=req.context,
            )
        return item
    except ProviderConfigurationError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@vocab_router.get("/statistics")
async def vocabulary_statistics() -> dict:
    with get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) FROM dictionary_terms").fetchone()[0]
        beginner = conn.execute(
            "SELECT COUNT(*) FROM dictionary_terms WHERE difficulty_level = 'Beginner'"
        ).fetchone()[0]
        intermediate = conn.execute(
            "SELECT COUNT(*) FROM dictionary_terms WHERE difficulty_level = 'Intermediate'"
        ).fetchone()[0]
        hard = conn.execute(
            "SELECT COUNT(*) FROM dictionary_terms WHERE difficulty_level IN ('Hard', 'Advanced')"
        ).fetchone()[0]
        learned = conn.execute(
            "SELECT COUNT(*) FROM dictionary_terms WHERE known = 1 OR understood = 1"
        ).fetchone()[0]
        awaiting = conn.execute(
            "SELECT COUNT(*) FROM dictionary_terms WHERE needs_revision = 1 AND known = 0"
        ).fetchone()[0]
        freq_rows = conn.execute(
            "SELECT id, term, difficulty_level, occurrence_count FROM dictionary_terms ORDER BY occurrence_count DESC, last_seen DESC LIMIT 5"
        ).fetchall()

    return {
        "total_detected": total,
        "beginner_count": beginner,
        "intermediate_count": intermediate,
        "hard_count": hard,
        "words_learned": learned,
        "awaiting_revision": awaiting,
        "most_frequent": [dict(r) for r in freq_rows],
    }


@vocab_router.post("/reclassify", response_model=VocabularyRecordOut)
async def reclassify_vocabulary(req: VocabularyReclassifyRequest) -> VocabularyRecordOut:
    existing = dictionary_service.get_term(req.term_id)
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vocabulary item not found.")

    new_level = classify_word_difficulty(existing["term"], req.new_context)
    new_ctx_meaning = contextual_meaning_for_word(
        existing["term"], existing["simple_definition"], req.new_context
    )
    now = dictionary_service.utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE dictionary_terms
            SET difficulty_level = ?, contextual_meaning = ?, last_updated = ?
            WHERE id = ?
            """,
            (new_level, new_ctx_meaning, now, req.term_id),
        )
    updated = dictionary_service.get_term(req.term_id)
    return VocabularyRecordOut(**updated)


@vocab_router.get("", response_model=list[VocabularyRecordOut])
async def list_vocabulary(
    search: str = Query(default=""),
    category: str = Query(default=""),
    difficulty: str = Query(default=""),
    known: str = Query(default=""),
    favorite_only: bool = Query(default=False),
    sort_by: str = Query(default="date_desc"),
) -> list[VocabularyRecordOut]:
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
        if difficulty == "Hard":
            query += " AND difficulty_level IN ('Hard', 'Advanced')"
        else:
            query += " AND difficulty_level = ?"
            params.append(difficulty)
    if known.lower() == "true":
        query += " AND (known = 1 OR understood = 1)"
    elif known.lower() == "false":
        query += " AND known = 0 AND understood = 0"
    if favorite_only:
        query += " AND favorite = 1"

    order_map = {
        "alpha_asc": "LOWER(term) ASC",
        "alpha_desc": "LOWER(term) DESC",
        "date_asc": "date_discovered ASC",
        "date_desc": "date_discovered DESC",
        "freq_desc": "occurrence_count DESC",
    }
    query += f" ORDER BY {order_map.get(sort_by, 'date_discovered DESC')}"

    with get_conn() as conn:
        rows = conn.execute(query, params).fetchall()
    return [VocabularyRecordOut(**row_to_term_dict(r)) for r in rows]


@vocab_router.get("/{term_id}", response_model=VocabularyRecordOut)
async def get_vocabulary_item(term_id: str) -> VocabularyRecordOut:
    item = dictionary_service.get_term(term_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vocabulary item not found.")
    return VocabularyRecordOut(**item)


@vocab_router.put("/{term_id}", response_model=VocabularyRecordOut)
async def update_vocabulary_item(term_id: str, patch: DictionaryTermUpdate) -> VocabularyRecordOut:
    updated = dictionary_service.update_term(term_id, patch)
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vocabulary item not found.")
    return VocabularyRecordOut(**updated)


@vocab_router.delete("/{term_id}")
async def delete_vocabulary_item(term_id: str) -> dict:
    if not dictionary_service.delete_term(term_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vocabulary item not found.")
    return {"deleted": True, "id": term_id}
