from pathlib import Path

import pytest

SQL = Path(__file__).resolve().parents[1] / "warehouse" / "consultas.sql"


def test_load_queries_parses_ten():
    from importlib.machinery import SourceFileLoader

    mod = SourceFileLoader("run_queries", str(SQL.parent / "run_queries.py")).load_module()
    queries = mod.load_queries(SQL)
    assert list(queries) == [f"q{i:02d}" for i in range(1, 11)]
    assert all("SELECT" in q.upper() and not q.endswith(";") for q in queries.values())
