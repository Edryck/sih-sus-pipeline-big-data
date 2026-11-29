import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mongodb"))
from pipelines import PIPELINES  # noqa: E402


def test_pipelines_have_required_stages():
    assert len(PIPELINES) >= 6
    assert set(PIPELINES) <= {f"q{i:02d}" for i in range(1, 11)}
    for name, stages in PIPELINES.items():
        assert isinstance(stages, list) and all(isinstance(s, dict) for s in stages), name
        assert next(iter(stages[0])) in ("$match", "$group"), name
