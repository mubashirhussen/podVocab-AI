import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.services.vocabulary_nlp import extract_candidates_nlp  # noqa: E402


def main() -> None:
    dataset_path = Path(__file__).resolve().parent / "eval_dataset.json"
    samples = json.loads(dataset_path.read_text(encoding="utf-8"))

    tp = 0
    fp = 0
    fn = 0
    cls_correct = 0
    cls_total = 0

    for sample in samples:
        expected = {k.lower(): v for k, v in sample["expected_terms"].items()}
        predicted_list = extract_candidates_nlp(sample["transcript"], max_terms=15)
        predicted = {p.term.lower(): p.difficulty_level for p in predicted_list}

        for term, level in predicted.items():
            if term in expected:
                tp += 1
                cls_total += 1
                if level == expected[term]:
                    cls_correct += 1
            else:
                fp += 1

        for term in expected:
            if term not in predicted:
                fn += 1

    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    cls_acc = cls_correct / cls_total if cls_total else 0.0

    print(f"Evaluation across {len(samples)} domains:")
    print(f"  TP={tp}, FP={fp}, FN={fn}")
    print(f"  Precision: {precision:.3f}")
    print(f"  Recall:    {recall:.3f}")
    print(f"  F1-Score:  {f1:.3f}")
    print(f"  Difficulty Classification Accuracy: {cls_acc:.3f} ({cls_correct}/{cls_total})")


if __name__ == "__main__":
    main()
