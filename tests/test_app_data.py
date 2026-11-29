import sys
from pathlib import Path

import psycopg
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "app"))
import data  # noqa: E402
from data import Filters, SourceUnavailable, mongo_overview, sql_overview  # noqa: E402

APP = str(Path(__file__).resolve().parent.parent / "app" / "streamlit_app.py")


def test_overview_sql_pushes_filters():
    sql, p = sql_overview(Filters("2023-01", "2023-12", ["SP"], [], []))
    assert "WHERE" in sql and p["ini"] == "2023-01" and p["ufs"] == ["SP"]


def test_mongo_overview_matches_filters():
    pipe = mongo_overview(Filters("2023-01", "2023-12", ["SP"], [], []))
    assert pipe[0]["$match"]["ano_mes"] == {"$gte": "2023-01", "$lte": "2023-12"}
    assert pipe[0]["$match"]["uf_residencia"] == {"$in": ["SP"]}


def test_empty_lists_mean_no_filter():
    assert "uf_residencia" not in mongo_overview(Filters("2021-01", "2026-09", [], [], []))[0]["$match"]


def test_map_year_clamped_to_2025():
    assert data.mapa_ano(Filters("2021-01", "2026-09", [], [], [])) == 2025
    assert data.mapa_ano(Filters("2021-01", "2023-05", [], [], [])) == 2023


def boom(source):
    raise psycopg.OperationalError("sem rede")


def test_query_failure_raises_source_unavailable(monkeypatch):
    monkeypatch.setattr(data, "get_conn", boom)
    with pytest.raises(SourceUnavailable):
        data.query("Supabase", "overview", Filters("2023-01", "2023-12", [], [], []))


def test_app_shows_error_and_keeps_rendering(monkeypatch):
    from streamlit.testing.v1 import AppTest

    monkeypatch.setattr(data, "get_conn", boom)
    at = AppTest.from_file(APP, default_timeout=60).run()
    assert not at.exception
    assert len(at.error) >= 1
    assert len(at.tabs) == 3
