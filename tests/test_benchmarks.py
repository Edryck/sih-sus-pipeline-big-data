import csv
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "benchmarks"))
from run import COLUMNS, append, measure  # noqa: E402


def test_measure_marks_first_run_cold():
    rows = measure(lambda: 7, reps=2)
    assert len(rows) == 3
    assert rows[0]["observacao"] == "fria" and rows[1]["observacao"] == ""
    assert [r["repeticao"] for r in rows] == [0, 1, 2]
    assert all(r["linhas_resultado"] == 7 and r["memoria_mb"] > 0 for r in rows)


def test_measure_records_timeout():
    rows = measure(lambda: time.sleep(2) or 1, reps=1, timeout_s=1)
    assert rows[0]["tempo_s"] == "falha_tempo"


def test_measure_classifies_errors():
    def boom(msg):
        def f():
            raise RuntimeError(msg)
        return f
    assert measure(boom("ExecutorLostFailure x"), reps=0)[0]["tempo_s"] == "falha_memoria"
    assert measure(boom("space quota exceeded"), reps=0)[0]["tempo_s"] == "falha_cota"
    r = measure(boom("algo"), reps=0)[0]
    assert r["tempo_s"] == "falha_erro" and "algo" in r["observacao"]


def test_measure_stops_after_failure():
    def boom():
        raise RuntimeError("x")
    assert len(measure(boom, reps=3)) == 1


def test_append_writes_header_once(tmp_path):
    path = tmp_path / "r.csv"
    append([{"experimento": "E1", "tempo_s": 1}], path)
    append([{"experimento": "E2", "tempo_s": 2}], path)
    lines = path.read_text().splitlines()
    assert lines[0].split(",") == COLUMNS and len(lines) == 3
    assert [r["experimento"] for r in csv.DictReader(path.open())] == ["E1", "E2"]
