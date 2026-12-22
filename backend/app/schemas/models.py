from typing import Literal, Optional
from pydantic import BaseModel, Field

DifficultyLevel = Literal["Beginner", "Intermediate", "Advanced", "Hard"]
ConfidenceLevel = Literal["High", "Medium", "Low"]
FamiliarityStatus = Literal["Unknown", "Learning", "Familiar", "Mastered"]

PREDEFINED_CATEGORIES = [
    "Artificial Intelligence",
    "Machine Learning",
    "Deep Learning",
    "Data Science",
    "Python",
    "Java",
    "JavaScript",
    "Web Development",
    "Backend Development",
    "Frontend Development",
    "Cloud Computing",
    "DevOps",
    "Cybersecurity",
    "Database",
    "Networking",
    "Software Engineering",
    "Mathematics",
    "Science",
    "Business",
    "General Knowledge",
    "Other",
]


class HealthResponse(BaseModel):
    status: str
    service: str
    llm_provider: str
    stt_provider: str
    llm_configured: bool
    stt_configured: bool


class TranscribeResponse(BaseModel):
    text: str
    timestamp: str = ""
    language: str = "en"
    provider: str


class ExtractRequest(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=12000)
    context: str = Field(default="", max_length=4000)
    source_title: str = Field(default="", max_length=300)
    source_website: str = Field(default="", max_length=300)
    timestamp: str = Field(default="", max_length=32)
    difficulty_level: DifficultyLevel = "Intermediate"
    max_terms: int = Field(default=5, ge=1, le=15)


class ExtractedTermCandidate(BaseModel):
    term: str = Field(..., min_length=1, max_length=120)
    category: str = Field(default="Other", max_length=80)
    confidence: float = Field(default=0.8, ge=0.0, le=1.0)
    reason: str = Field(default="", max_length=300)
    related_terms: list[str] = Field(default_factory=list)


class ExtractResponse(BaseModel):
    terms: list[ExtractedTermCandidate]
    provider: str


class ExplainRequest(BaseModel):
    term: str = Field(..., min_length=1, max_length=120)
    transcript_context: str = Field(default="", max_length=4000)
    difficulty_level: DifficultyLevel = "Intermediate"
    source_website: str = Field(default="", max_length=300)
    source_title: str = Field(default="", max_length=300)
    timestamp: str = Field(default="", max_length=32)


class ExplainedTerm(BaseModel):
    term: str
    simple_definition: str
    detailed_explanation: str
    contextual_meaning: str
    real_world_example: str
    example_sentence: str
    category: str
    related_terms: list[str] = Field(default_factory=list)
    difficulty_level: DifficultyLevel = "Intermediate"
    original_context: str = ""
    timestamp: str = ""
    uncertain: bool = False
    provider: str = ""


class ProcessTranscriptRequest(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=12000)
    context: str = Field(default="", max_length=4000)
    difficulty_level: DifficultyLevel = "Intermediate"
    source_website: str = Field(default="", max_length=300)
    source_title: str = Field(default="", max_length=300)
    timestamp: str = Field(default="", max_length=32)
    auto_save: bool = False


class ProcessTranscriptResponse(BaseModel):
    explanations: list[ExplainedTerm]
    saved_ids: list[str] = Field(default_factory=list)
    provider: str


class ContextOccurrence(BaseModel):
    context: str
    source_website: str = ""
    source_title: str = ""
    timestamp: str = ""
    date_seen: str = ""


class DictionaryTermCreate(BaseModel):
    term: str = Field(..., min_length=1, max_length=120)
    simple_definition: str = Field(..., min_length=1, max_length=1000)
    detailed_explanation: str = Field(default="", max_length=3000)
    contextual_meaning: str = Field(default="", max_length=1500)
    category: str = Field(default="Other", max_length=80)
    example: str = Field(default="", max_length=1000)
    example_sentence: str = Field(default="", max_length=1000)
    related_terms: list[str] = Field(default_factory=list)
    difficulty_level: DifficultyLevel = "Intermediate"
    source_website: str = Field(default="", max_length=300)
    source_title: str = Field(default="", max_length=300)
    timestamp: str = Field(default="", max_length=32)
    original_context: str = Field(default="", max_length=2000)
    user_notes: str = Field(default="", max_length=2000)
    favorite: bool = False


class DictionaryTermUpdate(BaseModel):
    term: Optional[str] = Field(default=None, min_length=1, max_length=120)
    simple_definition: Optional[str] = Field(default=None, min_length=1, max_length=1000)
    detailed_explanation: Optional[str] = Field(default=None, max_length=3000)
    contextual_meaning: Optional[str] = Field(default=None, max_length=1500)
    category: Optional[str] = Field(default=None, max_length=80)
    example: Optional[str] = Field(default=None, max_length=1000)
    example_sentence: Optional[str] = Field(default=None, max_length=1000)
    related_terms: Optional[list[str]] = None
    difficulty_level: Optional[DifficultyLevel] = None
    user_notes: Optional[str] = Field(default=None, max_length=2000)
    favorite: Optional[bool] = None
    understood: Optional[bool] = None
    known: Optional[bool] = None
    familiarity_status: Optional[FamiliarityStatus] = None
    needs_revision: Optional[bool] = None


class DictionaryTermOut(BaseModel):
    id: str
    term: str
    simple_definition: str
    detailed_explanation: str
    contextual_meaning: str
    category: str
    example: str
    example_sentence: str
    related_terms: list[str]
    difficulty_level: str
    source_website: str
    source_title: str
    timestamp: str
    contexts: list[dict]
    date_discovered: str
    last_updated: str
    user_notes: str
    favorite: bool
    understood: bool
    needs_revision: bool
    review_count: int


class DictionaryImportRequest(BaseModel):
    terms: list[DictionaryTermCreate]


class RevisionSubmitRequest(BaseModel):
    term_id: str
    understood: bool


class ProviderTestRequest(BaseModel):
    test_llm: bool = True
    test_stt: bool = False


class ProviderTestResponse(BaseModel):
    ok: bool
    llm_status: str
    stt_status: str
    detail: str = ""


# --- Enhanced Automatic Vocabulary Detection & 3-Level Classification Schemas ---

class VocabularyItem(BaseModel):
    term: str
    pronunciation: str = ""
    part_of_speech: str = "Noun"
    simple_definition: str
    detailed_explanation: str
    contextual_meaning: str
    example_sentence: str = ""
    real_world_example: str = ""
    synonyms: list[str] = Field(default_factory=list)
    antonyms: list[str] = Field(default_factory=list)
    related_terms: list[str] = Field(default_factory=list)
    familiarity_status: FamiliarityStatus = "Unknown"
    difficulty_level: Literal["Beginner", "Intermediate", "Hard"] = "Intermediate"
    category: str = "General Knowledge"
    original_context: str = ""
    timestamp: str = ""
    confidence: float = Field(default=0.85, ge=0.0, le=1.0)
    confidence_level: ConfidenceLevel = "High"
    provisional: bool = False
    uncertain: bool = False
    spelling_suggestions: list[str] = Field(default_factory=list)
    alternatives: list[str] = Field(default_factory=list)
    provider: str = ""


class VocabularyProcessRequest(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=12000)
    context: str = Field(default="", max_length=4000)
    learner_level: Literal["All", "Beginner", "Intermediate", "Hard", "Advanced"] = "All"
    source_website: str = Field(default="", max_length=300)
    source_title: str = Field(default="", max_length=300)
    timestamp: str = Field(default="", max_length=32)
    auto_save: bool = True
    max_terms: int = Field(default=8, ge=1, le=20)


class VocabularyProcessResponse(BaseModel):
    items: list[VocabularyItem]
    saved_ids: list[str] = Field(default_factory=list)
    provider: str


class VocabularyBatchProcessRequest(BaseModel):
    segments: list[VocabularyProcessRequest] = Field(..., min_length=1, max_length=25)


class VocabularyLookupRequest(BaseModel):
    term: str = Field(..., min_length=1, max_length=120)
    context: str = Field(default="", max_length=4000)
    source_website: str = Field(default="", max_length=300)
    source_title: str = Field(default="", max_length=300)
    timestamp: str = Field(default="", max_length=32)
    save: bool = False


class VocabularyReclassifyRequest(BaseModel):
    term_id: str
    new_context: str = Field(..., min_length=1, max_length=4000)


class VocabularyRecordOut(BaseModel):
    id: str
    term: str
    pronunciation: str = ""
    part_of_speech: str = "Noun"
    simple_definition: str
    detailed_explanation: str
    contextual_meaning: str
    category: str
    example: str
    example_sentence: str
    synonyms: list[str] = Field(default_factory=list)
    antonyms: list[str] = Field(default_factory=list)
    related_terms: list[str] = Field(default_factory=list)
    familiarity_status: FamiliarityStatus = "Unknown"
    difficulty_level: str
    source_website: str
    source_title: str
    timestamp: str
    contexts: list[dict]
    date_discovered: str
    last_updated: str
    last_seen: str = ""
    user_notes: str
    favorite: bool
    understood: bool
    known: bool = False
    familiarity_status: str = "Unknown"
    antonyms: list[str] = Field(default_factory=list)
    needs_revision: bool
    review_count: int
    occurrence_count: int = 1
    confidence: float = 0.85
    confidence_level: str = "High"
    provisional: bool = False
