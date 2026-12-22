from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import PlainTextResponse
from app.core.config import get_settings
from app.core.security import enforce_rate_limit, verify_api_token
from app.providers.base import ProviderConfigurationError, ProviderExecutionError
from app.providers.factory import get_llm_provider, get_stt_provider
from app.schemas.models import (
    DictionaryImportRequest,
    DictionaryTermCreate,
    DictionaryTermOut,
    DictionaryTermUpdate,
    ExplainedTerm,
    ExplainRequest,
    ExtractRequest,
    ExtractResponse,
    HealthResponse,
    PREDEFINED_CATEGORIES,
    ProcessTranscriptRequest,
    ProcessTranscriptResponse,
    ProviderTestRequest,
    ProviderTestResponse,
    RevisionSubmitRequest,
    TranscribeResponse,
)
from app.services import dictionary_service

router = APIRouter(
    prefix="/api",
    dependencies=[Depends(enforce_rate_limit), Depends(verify_api_token)],
)


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        status="ok",
        service="PodVocab AI Backend",
        llm_provider=settings.llm_provider,
        stt_provider=settings.stt_provider,
        llm_configured=bool(settings.llm_api_key or settings.llm_provider == "mock"),
        stt_configured=bool(settings.stt_api_key or settings.llm_api_key or settings.stt_provider == "mock"),
    )


@router.post("/transcribe", response_model=TranscribeResponse)
async def transcribe_audio(
    file: UploadFile = File(...),
    timestamp: str = Form(default=""),
) -> TranscribeResponse:
    settings = get_settings()
    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Audio file is empty.")
    if len(audio_bytes) > settings.max_audio_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Audio chunk exceeds maximum allowed size ({settings.max_audio_bytes} bytes).",
        )

    stt = get_stt_provider()
    try:
        result = await stt.transcribe(
            audio_bytes=audio_bytes,
            filename=file.filename or "chunk.webm",
            content_type=file.content_type or "audio/webm",
            timestamp=timestamp,
        )
        return TranscribeResponse(**result)
    except ProviderConfigurationError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ProviderExecutionError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.post("/terminology/extract", response_model=ExtractResponse)
async def extract_terminology(req: ExtractRequest) -> ExtractResponse:
    llm = get_llm_provider()
    try:
        terms = await llm.extract_terms(
            transcript=req.transcript,
            context=req.context,
            difficulty_level=req.difficulty_level,
            max_terms=req.max_terms,
        )
        return ExtractResponse(terms=terms, provider=llm.name)
    except ProviderConfigurationError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ProviderExecutionError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.post("/terminology/explain", response_model=ExplainedTerm)
async def explain_terminology(req: ExplainRequest) -> ExplainedTerm:
    llm = get_llm_provider()
    try:
        return await llm.explain_term(
            term=req.term,
            transcript_context=req.transcript_context,
            difficulty_level=req.difficulty_level,
            timestamp=req.timestamp,
        )
    except ProviderConfigurationError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ProviderExecutionError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.post("/terminology/process", response_model=ProcessTranscriptResponse)
async def process_transcript(req: ProcessTranscriptRequest) -> ProcessTranscriptResponse:
    llm = get_llm_provider()
    try:
        candidates = await llm.extract_terms(
            transcript=req.transcript,
            context=req.context,
            difficulty_level=req.difficulty_level,
            max_terms=4,
        )
        explanations: list[ExplainedTerm] = []
        saved_ids: list[str] = []

        for cand in candidates:
            explained = await llm.explain_term(
                term=cand.term,
                transcript_context=req.context or req.transcript,
                difficulty_level=req.difficulty_level,
                timestamp=req.timestamp,
            )
            explanations.append(explained)
            if req.auto_save:
                saved = dictionary_service.upsert_term(
                    DictionaryTermCreate(
                        term=explained.term,
                        simple_definition=explained.simple_definition,
                        detailed_explanation=explained.detailed_explanation,
                        contextual_meaning=explained.contextual_meaning,
                        category=explained.category,
                        example=explained.real_world_example,
                        example_sentence=explained.example_sentence,
                        related_terms=explained.related_terms,
                        difficulty_level=explained.difficulty_level,
                        source_website=req.source_website,
                        source_title=req.source_title,
                        timestamp=req.timestamp,
                        original_context=req.context or req.transcript,
                    )
                )
                saved_ids.append(saved["id"])

        return ProcessTranscriptResponse(
            explanations=explanations,
            saved_ids=saved_ids,
            provider=llm.name,
        )
    except ProviderConfigurationError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ProviderExecutionError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.get("/dictionary", response_model=list[DictionaryTermOut])
async def get_dictionary(
    search: str = Query(default=""),
    category: str = Query(default=""),
    difficulty: str = Query(default=""),
    favorite_only: bool = Query(default=False),
    sort_by: str = Query(default="date_desc"),
) -> list[DictionaryTermOut]:
    items = dictionary_service.list_terms(
        search=search,
        category=category,
        difficulty=difficulty,
        favorite_only=favorite_only,
        sort_by=sort_by,
    )
    return [DictionaryTermOut(**i) for i in items]


@router.post("/dictionary", response_model=DictionaryTermOut, status_code=status.HTTP_201_CREATED)
async def create_dictionary_term(payload: DictionaryTermCreate) -> DictionaryTermOut:
    item = dictionary_service.upsert_term(payload)
    return DictionaryTermOut(**item)


@router.get("/dictionary/export")
async def export_dictionary(format: str = Query(default="json")):
    items = dictionary_service.list_terms()
    if format.lower() == "csv":
        csv_text = dictionary_service.export_terms_csv(items)
        return PlainTextResponse(
            content=csv_text,
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=podvocab-dictionary.csv"},
        )
    return {"terms": items, "count": len(items)}


@router.post("/dictionary/import")
async def import_dictionary(payload: DictionaryImportRequest) -> dict:
    imported = [dictionary_service.upsert_term(t) for t in payload.terms]
    return {"imported_count": len(imported), "terms": imported}


@router.get("/dictionary/{term_id}", response_model=DictionaryTermOut)
async def get_dictionary_term(term_id: str) -> DictionaryTermOut:
    item = dictionary_service.get_term(term_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Term not found.")
    return DictionaryTermOut(**item)


@router.put("/dictionary/{term_id}", response_model=DictionaryTermOut)
async def update_dictionary_term(term_id: str, patch: DictionaryTermUpdate) -> DictionaryTermOut:
    item = dictionary_service.update_term(term_id, patch)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Term not found.")
    return DictionaryTermOut(**item)


@router.delete("/dictionary/{term_id}")
async def delete_dictionary_term(term_id: str) -> dict:
    deleted = dictionary_service.delete_term(term_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Term not found.")
    return {"deleted": True, "id": term_id}


@router.get("/statistics")
async def get_statistics() -> dict:
    return dictionary_service.get_statistics()


@router.post("/revision", response_model=DictionaryTermOut)
async def submit_revision(payload: RevisionSubmitRequest) -> DictionaryTermOut:
    item = dictionary_service.record_revision(payload.term_id, payload.understood)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Term not found.")
    return DictionaryTermOut(**item)


@router.get("/settings/providers")
async def get_provider_settings() -> dict:
    settings = get_settings()
    return {
        "llm_provider": settings.llm_provider,
        "llm_model": settings.llm_model,
        "llm_configured": bool(settings.llm_api_key or settings.llm_provider == "mock"),
        "stt_provider": settings.stt_provider,
        "stt_model": settings.stt_model,
        "stt_configured": bool(settings.stt_api_key or settings.llm_api_key or settings.stt_provider == "mock"),
        "categories": PREDEFINED_CATEGORIES,
    }


@router.post("/settings/test-connection", response_model=ProviderTestResponse)
async def test_provider_connection(req: ProviderTestRequest) -> ProviderTestResponse:
    llm_ok, llm_msg = True, "Skipped"
    stt_ok, stt_msg = True, "Skipped"

    if req.test_llm:
        try:
            llm_ok, llm_msg = await get_llm_provider().test_connection()
        except Exception as exc:
            llm_ok, llm_msg = False, str(exc)

    if req.test_stt:
        try:
            stt_ok, stt_msg = await get_stt_provider().test_connection()
        except Exception as exc:
            stt_ok, stt_msg = False, str(exc)

    return ProviderTestResponse(
        ok=llm_ok and stt_ok,
        llm_status=llm_msg,
        stt_status=stt_msg,
        detail="Provider connection check complete.",
    )
