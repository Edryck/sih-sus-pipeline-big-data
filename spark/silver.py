import argparse
import csv
import sys
from pathlib import Path

from pyspark.sql import SparkSession

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from tratamento import months_from_metadata, run  # noqa: E402

NAMENODE = "hdfs://namenode:9000"


def main() -> None:
    ap = argparse.ArgumentParser(description="bronze → silver no HDFS/YARN")
    ap.add_argument("--anos", nargs="+", type=int, help="padrão: todos os anos ok nos metadados")
    ap.add_argument("--ufs", nargs="+")
    ap.add_argument("--ipca-base", default="2026-09")
    args = ap.parse_args()

    anos = args.anos or sorted({2000 + int(r["arquivo"][4:6]) for r in csv.DictReader(
        open(ROOT / "reports" / "metadados_coleta.csv", newline="")) if r["status"] == "ok" and r["arquivo"].startswith("RD")})

    spark = SparkSession.builder.appName("silver").config("spark.sql.shuffle.partitions", "64").getOrCreate()
    try:
        # modo client: o driver roda no container e enxerga /work, então o log sai direto em reports/
        run(spark, f"{NAMENODE}/datalake/bronze", f"{NAMENODE}/datalake/silver", ROOT / "reports" / "log_limpeza.csv",
            anos, args.ufs, expected_months=None if args.ufs else months_from_metadata(anos), ipca_base=args.ipca_base)
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
