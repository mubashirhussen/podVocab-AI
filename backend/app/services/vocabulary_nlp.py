import csv
import difflib
import re
from dataclasses import dataclass
from pathlib import Path

# Grammatical stopwords & ultra-common filler words to exclude from vocabulary candidates
STOPWORDS = {
    "the", "a", "an", "and", "or", "but", "if", "then", "else", "when", "while", "where",
    "who", "whom", "whose", "which", "that", "this", "these", "those", "i", "you", "he",
    "she", "it", "we", "they", "me", "him", "her", "us", "them", "my", "your", "his",
    "its", "our", "their", "mine", "yours", "ours", "theirs", "is", "am", "are", "was",
    "were", "be", "been", "being", "have", "has", "had", "having", "do", "does", "did",
    "doing", "will", "would", "shall", "should", "can", "could", "may", "might", "must",
    "to", "of", "in", "on", "at", "by", "for", "with", "about", "against", "between",
    "into", "through", "during", "before", "after", "above", "below", "from", "up",
    "down", "out", "off", "over", "under", "again", "further", "once", "here", "there",
    "all", "any", "both", "each", "few", "more", "most", "other", "some", "such", "no",
    "nor", "not", "only", "own", "same", "so", "than", "too", "very", "just", "now",
    "also", "well", "like", "really", "actually", "basically", "literally", "going",
    "thing", "things", "way", "today", "yesterday", "tomorrow", "people", "person",
    "time", "year", "years", "day", "days", "say", "said", "says", "know", "knew",
    "think", "thought", "see", "saw", "want", "wanted", "get", "got", "make", "made",
    "take", "took", "come", "came", "look", "looked", "use", "used", "using", "need",
    "needed", "because", "though", "although", "however", "therefore", "yes", "yeah",
    "okay", "ok", "right", "let", "lets", "let's", "one", "two", "three", "first",
    "wanting", "needing", "already", "several",
    # Basic everyday words that should not be flagged as Intermediate/Hard vocabulary
    "drinks", "drink", "coffee", "work", "working", "works", "worked", "decide", "decided",
    "invest", "invested", "investing", "construction", "constructions", "build", "building",
    "market", "markets", "school", "office", "family", "friend", "friends", "change", "changes",
    "create", "created", "reason", "moment", "course", "answer", "result", "results", "growth",
    "simple", "double", "single", "chance", "choice", "future", "public", "sector", "nature",
    "common", "strong", "normal", "matter", "social", "design", "record", "finish", "report",
    "return", "happen", "expect", "remain", "appear", "follow", "provide", "include", "require",
    "suggest", "believe", "explain", "discuss", "support", "control", "present", "produce",
    "receive", "achieve", "mention", "consider", "continue", "remember", "discover", "increase",
    "decrease", "compare", "connect", "protect", "collect", "prepare", "prevent", "respect",
    "confirm", "deliver", "replace", "explore", "balance", "benefit", "feature", "project",
    "program", "product", "service", "company", "country", "problem", "subject", "example",
    "pattern", "concept", "context", "article", "chapter", "section", "version", "history",
    "science", "student", "teacher", "manager", "partner", "customer", "million", "billion",
}

# Curated CEFR-inspired lexical knowledge base used for NLP classification,
# pronunciation, part of speech, synonyms, and deterministic offline/mock evaluation.
LEXICON: dict[str, dict] = {
    # LEVEL 1: BEGINNER (A1-A2)
    "improve": {
        "term": "Improve",
        "level": "Beginner",
        "pos": "Verb",
        "pronunciation": "im-PROOV",
        "category": "General Knowledge",
        "simple": "To make something better than it was before.",
        "synonyms": ["enhance", "upgrade", "better"],
        "related": ["progress", "optimize", "refine"],
    },
    "develop": {
        "term": "Develop",
        "level": "Beginner",
        "pos": "Verb",
        "pronunciation": "dih-VEL-uhp",
        "category": "Software Engineering",
        "simple": "To grow, build, or create something over time.",
        "synonyms": ["build", "create", "design"],
        "related": ["engineer", "implement", "prototype"],
    },
    "manage": {
        "term": "Manage",
        "level": "Beginner",
        "pos": "Verb",
        "pronunciation": "MAN-ij",
        "category": "Business",
        "simple": "To organize, control, or be responsible for a team, task, or system.",
        "synonyms": ["direct", "oversee", "handle"],
        "related": ["coordinate", "lead", "supervise"],
    },
    "reliable": {
        "term": "Reliable",
        "level": "Beginner",
        "pos": "Adjective",
        "pronunciation": "rih-LY-uh-buhl",
        "category": "Software Engineering",
        "simple": "Consistently working well and able to be trusted.",
        "synonyms": ["dependable", "trustworthy", "stable"],
        "related": ["resilience", "uptime", "fault-tolerant"],
    },
    "efficient": {
        "term": "Efficient",
        "level": "Beginner",
        "pos": "Adjective",
        "pronunciation": "ih-FISH-uhnt",
        "category": "General Knowledge",
        "simple": "Achieving maximum results with minimum wasted time, effort, or resources.",
        "synonyms": ["productive", "streamlined", "effective"],
        "related": ["optimization", "performance", "throughput"],
    },
    "approach": {
        "term": "Approach",
        "level": "Beginner",
        "pos": "Noun",
        "pronunciation": "uh-PROHCH",
        "category": "General Knowledge",
        "simple": "A particular way or method of dealing with a problem or task.",
        "synonyms": ["method", "strategy", "technique"],
        "related": ["framework", "methodology", "workflow"],
    },
    "process": {
        "term": "Process",
        "level": "Beginner",
        "pos": "Noun",
        "pronunciation": "PRAH-ses",
        "category": "General Knowledge",
        "simple": "A series of steps or actions taken to achieve a specific result.",
        "synonyms": ["procedure", "workflow", "routine"],
        "related": ["pipeline", "automation", "execution"],
    },
    "generate": {
        "term": "Generate",
        "level": "Beginner",
        "pos": "Verb",
        "pronunciation": "JEN-uh-rayt",
        "category": "Artificial Intelligence",
        "simple": "To produce or create something, such as text, energy, or ideas.",
        "synonyms": ["produce", "create", "yield"],
        "related": ["synthesis", "inference", "output"],
    },
    "llm": {
        "term": "LLM",
        "level": "Beginner",
        "pos": "Noun (Acronym)",
        "pronunciation": "el-el-em",
        "category": "Artificial Intelligence",
        "simple": "Large Language Model: an AI trained on large amounts of text to understand and generate language.",
        "synonyms": ["language model", "foundation model"],
        "related": ["transformer", "token", "RAG"],
    },
    "api": {
        "term": "API",
        "level": "Beginner",
        "pos": "Noun (Acronym)",
        "pronunciation": "ay-pee-eye",
        "category": "Software Engineering",
        "simple": "Application Programming Interface: a set of rules that lets two software programs talk to each other.",
        "synonyms": ["interface", "endpoint"],
        "related": ["REST", "SDK", "webhook"],
    },
    # LEVEL 2: INTERMEDIATE (B1-B2)
    "resilience": {
        "term": "Resilience",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "rih-ZIL-yuhns",
        "category": "Software Engineering",
        "simple": "The ability to recover quickly after difficulties or system failures.",
        "synonyms": ["adaptability", "robustness", "toughness"],
        "related": ["fault tolerance", "reliability", "redundancy"],
    },
    "implementation": {
        "term": "Implementation",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "im-pluh-men-TAY-shuhn",
        "category": "Software Engineering",
        "simple": "The practical process of putting a plan, design, or algorithm into working code or action.",
        "synonyms": ["execution", "deployment", "realization"],
        "related": ["architecture", "prototype", "integration"],
    },
    "optimization": {
        "term": "Optimization",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "op-tuh-muh-ZAY-shuhn",
        "category": "Software Engineering",
        "simple": "The process of making a system, design, or decision as effective and fast as possible.",
        "synonyms": ["tuning", "refinement", "streamlining"],
        "related": ["latency", "throughput", "efficiency"],
    },
    "architecture": {
        "term": "Architecture",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "AHR-kih-tek-cher",
        "category": "Software Engineering",
        "simple": "The high-level structure and organization of a software system and how its parts interact.",
        "synonyms": ["blueprint", "structure", "design"],
        "related": ["microservices", "scalability", "infrastructure"],
    },
    "compatibility": {
        "term": "Compatibility",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "kuhm-pat-uh-BIL-ih-tee",
        "category": "Software Engineering",
        "simple": "The ability of two systems, components, or formats to work together without conflict.",
        "synonyms": ["interoperability", "harmony"],
        "related": ["integration", "versioning", "standardization"],
    },
    "infrastructure": {
        "term": "Infrastructure",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "IN-fruh-struk-cher",
        "category": "Cloud Computing",
        "simple": "The underlying servers, networks, databases, and cloud services that keep an application running.",
        "synonyms": ["backbone", "platform", "foundation"],
        "related": ["Kubernetes", "cloud", "DevOps"],
    },
    "configuration": {
        "term": "Configuration",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "kuhn-fig-yuh-RAY-shuhn",
        "category": "DevOps",
        "simple": "The settings and parameters that control how a software system or device behaves.",
        "synonyms": ["setup", "settings", "parameters"],
        "related": ["environment variables", "deployment", "provisioning"],
    },
    "authentication": {
        "term": "Authentication",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "aw-then-tih-KAY-shuhn",
        "category": "Cybersecurity",
        "simple": "The process of verifying that a user or system is really who they claim to be.",
        "synonyms": ["verification", "identity check"],
        "related": ["authorization", "OAuth", "zero-trust"],
    },
    "scalability": {
        "term": "Scalability",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "skay-luh-BIL-ih-tee",
        "category": "Cloud Computing",
        "simple": "The ability of a system to handle growing amounts of users or data smoothly.",
        "synonyms": ["expandability", "elasticity"],
        "related": ["throughput", "load balancing", "Kubernetes"],
    },
    "rag": {
        "term": "RAG",
        "level": "Intermediate",
        "pos": "Noun (Acronym)",
        "pronunciation": "rag (Retrieval-Augmented Generation)",
        "category": "Artificial Intelligence",
        "simple": "A technique where an AI searches external documents for relevant facts before generating an answer.",
        "synonyms": ["grounded generation"],
        "related": ["embedding", "vector database", "LLM"],
    },
    "kubernetes": {
        "term": "Kubernetes",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "koo-ber-NET-eez",
        "category": "DevOps",
        "simple": "An open-source system that automates deploying, scaling, and managing containerized applications.",
        "synonyms": ["K8s", "container orchestrator"],
        "related": ["Docker", "microservices", "scalability"],
    },
    "ebitda": {
        "term": "EBITDA",
        "level": "Intermediate",
        "pos": "Noun (Acronym)",
        "pronunciation": "EE-bit-dah",
        "category": "Business",
        "simple": "Earnings Before Interest, Taxes, Depreciation, and Amortization—a measure of core operating profit.",
        "synonyms": ["operating cash flow proxy"],
        "related": ["margin", "valuation", "revenue"],
    },
    "cognitive dissonance": {
        "term": "Cognitive Dissonance",
        "level": "Intermediate",
        "pos": "Noun Phrase",
        "pronunciation": "KOG-nuh-tiv DIS-uh-nuhns",
        "category": "General Knowledge",
        "simple": "The mental discomfort felt when holding two conflicting beliefs or values at the same time.",
        "synonyms": ["mental conflict"],
        "related": ["confirmation bias", "psychology"],
    },
    "zero-trust": {
        "term": "Zero-Trust",
        "level": "Intermediate",
        "pos": "Noun / Adjective",
        "pronunciation": "ZEER-oh trust",
        "category": "Cybersecurity",
        "simple": "A security model requiring strict identity verification for every user and device, inside or outside the network.",
        "synonyms": ["never trust, always verify"],
        "related": ["authentication", "least privilege"],
    },
    "break down": {
        "term": "Break Down",
        "level": "Beginner",
        "pos": "Phrasal Verb",
        "pronunciation": "brayk down",
        "category": "General Knowledge",
        "simple": "To divide a complex topic or problem into smaller, easier-to-understand parts.",
        "synonyms": ["decompose", "analyze", "simplify"],
        "related": ["first principles", "analysis"],
    },
    "trade-off": {
        "term": "Trade-Off",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "TRAYD-awf",
        "category": "Business",
        "simple": "A balance achieved between two desirable but incompatible features, where gaining one means giving up some of the other.",
        "synonyms": ["compromise", "balance"],
        "related": ["optimization", "opportunity cost"],
    },
    # LEVEL 3: HARD / ADVANCED (C1-C2 & Specialized)
    "epistemology": {
        "term": "Epistemology",
        "level": "Hard",
        "pos": "Noun",
        "pronunciation": "ih-pis-tuh-MOL-uh-jee",
        "category": "Science",
        "simple": "The branch of philosophy that studies how we know what is true and the limits of human knowledge.",
        "synonyms": ["theory of knowledge"],
        "related": ["ontology", "empiricism", "metacognition"],
    },
    "convolution": {
        "term": "Convolution",
        "level": "Hard",
        "pos": "Noun",
        "pronunciation": "kon-vuh-LOO-shuhn",
        "category": "Deep Learning",
        "simple": "A mathematical operation that slides a filter over data (like an image) to detect patterns such as edges or shapes.",
        "synonyms": ["filtering operation"],
        "related": ["CNN", "kernel", "feature map"],
    },
    "asymptotic": {
        "term": "Asymptotic",
        "level": "Hard",
        "pos": "Adjective",
        "pronunciation": "as-im-TOT-ik",
        "category": "Mathematics",
        "simple": "Describing how a value or algorithm behaves as inputs grow infinitely large.",
        "synonyms": ["limiting", "long-run"],
        "related": ["Big-O notation", "complexity", "convergence"],
    },
    "heterogeneous": {
        "term": "Heterogeneous",
        "level": "Hard",
        "pos": "Adjective",
        "pronunciation": "het-er-uh-JEE-nee-uhs",
        "category": "Science",
        "simple": "Composed of many different or diverse kinds of parts rather than all the same type.",
        "synonyms": ["diverse", "varied", "mixed"],
        "related": ["homogeneous", "distributed systems"],
    },
    "ontological": {
        "term": "Ontological",
        "level": "Hard",
        "pos": "Adjective",
        "pronunciation": "on-tuh-LOJ-ih-kuhl",
        "category": "Science",
        "simple": "Relating to the fundamental nature of existence, being, or how concepts are categorized.",
        "synonyms": ["metaphysical", "existential"],
        "related": ["epistemology", "taxonomy", "knowledge graph"],
    },
    "deterministic": {
        "term": "Deterministic",
        "level": "Hard",
        "pos": "Adjective",
        "pronunciation": "dih-tur-muh-NIS-tik",
        "category": "Software Engineering",
        "simple": "Always producing the exact same output from the same input with no randomness.",
        "synonyms": ["predictable", "reproducible"],
        "related": ["stochastic", "idempotent", "state machine"],
    },
    "stochastic": {
        "term": "Stochastic",
        "level": "Hard",
        "pos": "Adjective",
        "pronunciation": "stuh-KAS-tik",
        "category": "Mathematics",
        "simple": "Involving randomness or probability that can be modeled statistically but not predicted with certainty.",
        "synonyms": ["probabilistic", "random"],
        "related": ["deterministic", "Monte Carlo", "gradient descent"],
    },
    "metacognition": {
        "term": "Metacognition",
        "level": "Hard",
        "pos": "Noun",
        "pronunciation": "met-uh-kog-NISH-uhn",
        "category": "Science",
        "simple": "Awareness and understanding of your own thought processes—thinking about how you think.",
        "synonyms": ["self-reflection", "cognitive awareness"],
        "related": ["epistemology", "self-regulation"],
    },
    "idempotent": {
        "term": "Idempotent",
        "level": "Hard",
        "pos": "Adjective",
        "pronunciation": "eye-dem-POH-tent",
        "category": "Backend Development",
        "simple": "An operation that gives the exact same result whether you run it once or repeat it many times.",
        "synonyms": ["repeatable-safe"],
        "related": ["deterministic", "REST API", "retry"],
    },
    "superposition": {
        "term": "Superposition",
        "level": "Hard",
        "pos": "Noun",
        "pronunciation": "soo-per-puh-ZISH-uhn",
        "category": "Science",
        "simple": "The combination or overlapping of two or more states, effects, or conditions.",
        "synonyms": ["overlapping states", "combination"],
        "related": ["juxtaposition", "quantum computing", "interference"],
    },
    "juxtaposition": {
        "term": "Juxtaposition",
        "level": "Hard",
        "pos": "Noun",
        "pronunciation": "juhk-stuh-puh-ZISH-uhn",
        "category": "General Knowledge",
        "simple": "Placing two different things close together so their differences or similarities become noticeable.",
        "synonyms": ["contrast", "comparison", "proximity"],
        "related": ["superposition", "contrast", "paradox"],
    },
    "profound": {
        "term": "Profound",
        "level": "Intermediate",
        "pos": "Adjective",
        "pronunciation": "pruh-FOWND",
        "category": "General Knowledge",
        "simple": "Very deep, intense, or showing great insight and understanding.",
        "synonyms": ["deep", "insightful", "significant"],
        "related": ["philosophical", "meaningful"],
    },
    "inevitable": {
        "term": "Inevitable",
        "level": "Intermediate",
        "pos": "Adjective",
        "pronunciation": "in-EV-ih-tuh-buhl",
        "category": "General Knowledge",
        "simple": "Certain to happen and impossible to avoid or prevent.",
        "synonyms": ["unavoidable", "certain", "inescapable"],
        "related": ["deterministic", "outcome"],
    },
    "ambiguous": {
        "term": "Ambiguous",
        "level": "Intermediate",
        "pos": "Adjective",
        "pronunciation": "am-BIG-yoo-uhs",
        "category": "General Knowledge",
        "simple": "Unclear or open to more than one possible interpretation.",
        "synonyms": ["vague", "unclear", "equivocal"],
        "related": ["nuance", "context"],
    },
    "unprecedented": {
        "term": "Unprecedented",
        "level": "Intermediate",
        "pos": "Adjective",
        "pronunciation": "un-PRES-ih-den-tid",
        "category": "General Knowledge",
        "simple": "Never done, seen, or known before in history.",
        "synonyms": ["unparalleled", "novel", "historic"],
        "related": ["innovation", "milestone"],
    },
    "hypothesis": {
        "term": "Hypothesis",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "hy-POTH-uh-sis",
        "category": "Science",
        "simple": "A proposed explanation or educated guess made as a starting point for further investigation.",
        "synonyms": ["theory", "proposition", "assumption"],
        "related": ["empirical", "experiment"],
    },
    "empirical": {
        "term": "Empirical",
        "level": "Hard",
        "pos": "Adjective",
        "pronunciation": "em-PIR-ih-kuhl",
        "category": "Science",
        "simple": "Based on observation, measurement, or experience rather than pure theory.",
        "synonyms": ["observational", "experimental", "evidence-based"],
        "related": ["hypothesis", "epistemology"],
    },
    "paradigm": {
        "term": "Paradigm",
        "level": "Hard",
        "pos": "Noun",
        "pronunciation": "PAIR-uh-dym",
        "category": "General Knowledge",
        "simple": "A typical example, pattern, or widely accepted way of thinking about something.",
        "synonyms": ["model", "framework", "worldview"],
        "related": ["paradigm shift", "methodology"],
    },
    "transformer": {
        "term": "Transformer",
        "level": "Intermediate",
        "pos": "Noun",
        "pronunciation": "trans-FOR-mer",
        "category": "Deep Learning",
        "simple": "A deep learning architecture that uses self-attention to understand relationships across long sequences of text.",
        "synonyms": ["attention model"],
        "related": ["LLM", "self-attention", "embedding"],
    },
    "model": {
        "term": "Model",
        "level": "Beginner",
        "pos": "Noun",
        "pronunciation": "MOD-uhl",
        "category": "General Knowledge",
        "simple": "A simplified representation or mathematical system used to understand, predict, or simulate something.",
        "synonyms": ["framework", "representation", "system"],
        "related": ["LLM", "simulation", "business model"],
    },
}

MULTIWORD_EXPRESSIONS = [
    "cognitive dissonance",
    "zero-trust",
    "break down",
    "trade-off",
    "machine learning",
    "deep learning",
    "neural network",
    "supply chain",
    "first principles",
    "product-market fit",
    "quantitative easing",
]

HARD_SUFFIXES = ("ology", "ological", "asticity", "morphism", "ization", "cognition", "genous")
INTERMEDIATE_SUFFIXES = ("tion", "ment", "bility", "ture", "ance", "ence", "ify", "ize")


@dataclass
class DetectedCandidate:
    term: str
    difficulty_level: str  # Beginner | Intermediate | Hard
    category: str
    confidence: float
    confidence_level: str  # High | Medium | Low
    reason: str


def normalize_level(level: str) -> str:
    low = (level or "").strip().lower()
    if low in {"beginner", "a1", "a2", "light", "1"}:
        return "Beginner"
    if low in {"hard", "advanced", "c1", "c2", "expert", "3"}:
        return "Hard"
    return "Intermediate"


def confidence_band(score: float) -> str:
    if score >= 0.8:
        return "High"
    if score >= 0.55:
        return "Medium"
    return "Low"


def segment_sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+|\n+", (text or "").strip())
    return [p.strip() for p in parts if p.strip()]


def infer_context_category(context: str, default_cat: str = "General Knowledge") -> str:
    c = (context or "").lower()
    if any(k in c for k in ("neural", "llm", "ai", "training", "weights", "rag", "transformer", "model")):
        return "Artificial Intelligence"
    if any(k in c for k in ("revenue", "profit", "ebitda", "market", "startup", "customer", "margin")):
        return "Business"
    if any(k in c for k in ("server", "kubernetes", "docker", "api", "latency", "cloud", "deploy")):
        return "Software Engineering"
    if any(k in c for k in ("quantum", "gene", "cell", "physics", "theory", "experiment")):
        return "Science"
    return default_cat


def contextual_meaning_for_word(word: str, simple: str, context: str) -> str:
    low = word.lower()
    c = (context or "").lower()
    if low == "model":
        if any(k in c for k in ("ai", "ml", "train", "llm", "neural", "weights", "predict")):
            return "In this AI/ML context, 'model' refers to a trained mathematical algorithm that learns patterns from data to make predictions or generate outputs."
        if any(k in c for k in ("business", "revenue", "pricing", "subscription", "company")):
            return "In this business context, 'model' refers to how a company creates value and generates revenue."
        if any(k in c for k in ("fashion", "runway", "brand", "photo")):
            return "In this context, 'model' refers to a person who showcases clothing or products."
    if context:
        return f"In this discussion ({context[:120]}), '{word}' means: {simple}"
    return simple


def classify_word_difficulty(word: str, context: str = "") -> str:
    low = word.strip().lower()
    if low in LEXICON:
        return LEXICON[low]["level"]
    # Acronym classification
    if re.fullmatch(r"[A-Z0-9-]{2,6}", word.strip()):
        return "Intermediate"
    if low.endswith(HARD_SUFFIXES) or len(low) >= 13:
        return "Hard"
    if low.endswith(INTERMEDIATE_SUFFIXES) or len(low) >= 9:
        return "Intermediate"
    return "Beginner"


def extract_candidates_nlp(transcript: str, max_terms: int = 8) -> list[DetectedCandidate]:
    text = (transcript or "").strip()
    if not text:
        return []
    lower = text.lower()
    seen: set[str] = set()
    results: list[DetectedCandidate] = []

    # 1. Multiword expressions & known lexicon phrases
    for phrase in MULTIWORD_EXPRESSIONS:
        if re.search(rf"\b{re.escape(phrase)}\b", lower):
            seen.add(phrase)
            entry = LEXICON.get(phrase)
            level = entry["level"] if entry else "Intermediate"
            cat = entry["category"] if entry else infer_context_category(text)
            results.append(
                DetectedCandidate(
                    term=entry["term"] if entry else phrase.title(),
                    difficulty_level=level,
                    category=cat,
                    confidence=0.92 if entry else 0.78,
                    confidence_level="High" if entry else "Medium",
                    reason="Multiword expression detected in transcript",
                )
            )

    # 2. Known lexicon words & acronyms
    tokens = re.findall(r"\b[A-Za-z][A-Za-z0-9-]{1,}\b", text)
    for tok in tokens:
        low = tok.lower()
        if low in STOPWORDS or low in seen:
            continue

        if low in LEXICON:
            seen.add(low)
            entry = LEXICON[low]
            results.append(
                DetectedCandidate(
                    term=entry["term"],
                    difficulty_level=entry["level"],
                    category=infer_context_category(text, entry["category"]),
                    confidence=0.94,
                    confidence_level="High",
                    reason="Matched curated CEFR-aligned lexicon",
                )
            )
            continue

        # Acronyms (2-6 uppercase letters)
        if re.fullmatch(r"[A-Z]{2,6}", tok) and tok not in {"THE", "AND", "FOR", "YOU", "ARE", "NOT", "USA"}:
            seen.add(low)
            results.append(
                DetectedCandidate(
                    term=tok,
                    difficulty_level="Intermediate",
                    category=infer_context_category(text, "Software Engineering"),
                    confidence=0.82,
                    confidence_level="High",
                    reason="Technical acronym detected",
                )
            )
            continue

        # Unfamiliar / complex single words (avoid proper nouns mid-sentence heuristic: skip capitalized non-start words unless all-caps)
        is_mid_proper = tok[0].isupper() and not text.startswith(tok)
        if not is_mid_proper and (len(low) >= 8 or low.endswith(HARD_SUFFIXES) or low.endswith(INTERMEDIATE_SUFFIXES)):
            seen.add(low)
            lvl = classify_word_difficulty(tok, text)
            results.append(
                DetectedCandidate(
                    term=tok,
                    difficulty_level=lvl,
                    category=infer_context_category(text),
                    confidence=0.68,
                    confidence_level="Medium",
                    reason="Complex/uncommon vocabulary candidate",
                )
            )

    return results[:max_terms]


def spelling_suggestions(term: str, limit: int = 3) -> list[str]:
    q = (term or "").strip().lower()
    if not q:
        return []
    keys = list(LEXICON.keys())
    matches = difflib.get_close_matches(q, keys, n=limit, cutoff=0.6)
    return [LEXICON[m]["term"] for m in matches]


def _load_c1_c2_csv() -> None:
    csv_path = Path(__file__).resolve().parent.parent / "data" / "c1_c2_vocabulary.csv"
    if not csv_path.exists():
        return
    domain_map = {
        "Tech": "Technology & Engineering",
        "Science": "Science & Medicine",
        "Health": "Science & Medicine",
        "Business": "Business & Economics",
        "Politics": "Academic & Philosophy",
        "Law": "Academic & Philosophy",
        "Philosophy": "Academic & Philosophy",
        "Psychology": "Academic & Philosophy",
        "Society": "General Knowledge",
        "Arts": "Extreme English & Rhetoric",
        "General": "Extreme English & Rhetoric",
    }
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            word = (row.get("word") or "").strip()
            key = word.lower()
            if not key or key in LEXICON:
                continue
            cefr = (row.get("cefr_level") or "C1").strip().upper()
            LEXICON[key] = {
                "term": word,
                "level": "Hard" if cefr == "C2" else "Intermediate",
                "pos": (row.get("part_of_speech") or "Noun").strip().capitalize(),
                "pronunciation": "",
                "category": domain_map.get((row.get("domain") or "").strip(), "Extreme English & Rhetoric"),
                "simple": (row.get("meaning") or "").strip(),
                "synonyms": [],
                "related": [],
                "example_sentence": (row.get("example_sentence") or "").strip(),
            }


_load_c1_c2_csv()
