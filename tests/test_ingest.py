import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "hdfs"))

from ingest import add_ingestion_columns


def test_add_ingestion_columns_keeps_original_columns(spark):
    df = spark.createDataFrame([("1", "35"), ("2", "33")], ["N_AIH", "UF_ZI"])
    out = add_ingestion_columns(df, "RDSP2501.dbc", "2026-01-01T00:00:00")
    assert out.columns == ["N_AIH", "UF_ZI", "data_ingestao", "arquivo_origem"]
    rows = out.collect()
    assert [r["N_AIH"] for r in rows] == ["1", "2"]
    assert [r["UF_ZI"] for r in rows] == ["35", "33"]
    assert {r["arquivo_origem"] for r in rows} == {"RDSP2501.dbc"}


def test_add_ingestion_columns_accepts_column_and_sets_timestamp(spark):
    from pyspark.sql import functions as F

    df = spark.createDataFrame([("1",)], ["N_AIH"])
    out = add_ingestion_columns(df, F.lit("RDAC2201.dbc"), "2026-01-01T00:00:00").collect()[0]
    assert out["arquivo_origem"] == "RDAC2201.dbc"
    assert out["data_ingestao"] == "2026-01-01T00:00:00"
