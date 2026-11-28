import argparse
import csv
import re
import sys
import subprocess
from datetime import datetime
from pathlib import Path

from pyspark.sql import Column, DataFrame, SparkSession
from pyspark.sql import functions as F

ROOT = Path(__file__).resolve().parents[1]
LOCAL_BRONZE = ROOT / "data" / "bronze"
HDFS_BRONZE = "/datalake/bronze"
NAMENODE = "hdfs://namenode:9000"


def add_ingestion_columns(df: DataFrame, source_file: str | Column, ingested_at: str) -> DataFrame:
    # aceita Column pra poder derivar o arquivo de cada linha via input_file_name()
    origin = source_file if isinstance(source_file, Column) else F.lit(source_file)
    return df.withColumn("data_ingestao", F.lit(ingested_at)).withColumn("arquivo_origem", origin)


def hdfs(*args: str) -> str:
    return subprocess.run(["hdfs", "dfs", *args], check=True, capture_output=True, text=True).stdout


def main() -> None:
    ap = argparse.ArgumentParser(description="bronze local → HDFS")
    ap.add_argument("--anos", nargs="*", type=int, help="padrão: todos os anos locais")
    ap.add_argument("--fsck-only", action="store_true", help="só roda o fsck e grava reports/hdfs_fsck.txt")
    args = ap.parse_args()
    diverged = []

    if not args.fsck_only:
        spark = (SparkSession.builder.appName("ingest_bronze")
                 .config("spark.sql.sources.partitionOverwriteMode", "dynamic")
                 .getOrCreate())
        try:
            ingested_at = datetime.now().isoformat(timespec="seconds")
            local_years = sorted(int(p.name.split("=")[1]) for p in (LOCAL_BRONZE / "sih_rd").glob("ano=*"))
            years = [y for y in local_years if not args.anos or y in args.anos]

            # rm antes do put: senão o -put -f aninha (aux/CNV/CNV) na segunda rodada
            for sub in ("aux", "ibge", "geo"):
                hdfs("-rm", "-r", "-f", "-skipTrash", f"{HDFS_BRONZE}/{sub}")
                hdfs("-mkdir", "-p", f"{HDFS_BRONZE}/{sub}")
                hdfs("-put", "-f", *map(str, (LOCAL_BRONZE / sub).iterdir()), f"{HDFS_BRONZE}/{sub}/")

            expected = {}
            with open(ROOT / "reports" / "metadados_coleta.csv", newline="") as f:
                for r in csv.DictReader(f):
                    m = re.fullmatch(r"RD[A-Z]{2}(\d{2})\d{2}\.dbc", r["arquivo"])
                    if m and r["status"] == "ok":
                        expected[2000 + int(m[1])] = expected.get(2000 + int(m[1]), 0) + int(r["linhas"])

            for year in years:
                # executores no YARN não enxergam /work, então passa por um staging no HDFS
                stage = f"/tmp/ingest_stage/ano={year}"
                try:
                    hdfs("-rm", "-r", "-f", "-skipTrash", stage)
                    hdfs("-mkdir", "-p", "/tmp/ingest_stage")
                    hdfs("-put", str(LOCAL_BRONZE / "sih_rd" / f"ano={year}"), stage)
                    df = spark.read.parquet(f"{NAMENODE}{stage}")  # uf vem do nome da pasta
                    # RDSP2201.parquet -> RDSP2201.dbc
                    origin = F.concat(F.regexp_extract(F.input_file_name(), r"(RD[A-Z]{2}\d{4})\.parquet", 1), F.lit(".dbc"))
                    df = add_ingestion_columns(df, origin, ingested_at).withColumn("ano", F.lit(year))
                    df.write.mode("overwrite").partitionBy("ano", "uf").parquet(f"{NAMENODE}{HDFS_BRONZE}/sih_rd")
                finally:
                    hdfs("-rm", "-r", "-f", "-skipTrash", stage)

                got = spark.read.parquet(f"{NAMENODE}{HDFS_BRONZE}/sih_rd/ano={year}").count()
                ok = got == expected.get(year, 0)
                if not ok:
                    diverged.append(year)
                print(f"ano={year}: hdfs={got} metadados={expected.get(year, 0)} {'OK' if ok else 'DIVERGE'}")

            print(hdfs("-count", f"{HDFS_BRONZE}/sih_rd"))
        finally:
            spark.stop()

    # fsck só em carga completa ou com --fsck-only
    if args.fsck_only or not args.anos:
        # fsck sai com código != 0 quando CORRUPT, e o resumo ainda interessa
        out = subprocess.run(["hdfs", "fsck", HDFS_BRONZE, "-files", "-blocks", "-locations"],
                             capture_output=True, text=True).stdout
        keys = ("Status:", "Total size:", "Total blocks", "Average block replication:", "Total files:")
        summary = []
        for l in out.splitlines():
            l = l.strip()
            # o fsck repete Total size/files na seção de erasure coding (zerada)
            if l.startswith(keys) and not any(l.startswith(k) for k in {x.split(":")[0].split("\t")[0] for x in summary}):
                summary.append(l)
        (ROOT / "reports" / "hdfs_fsck.txt").write_text("\n".join(summary) + "\n")
        print("\n".join(summary))
        repl = [l for l in summary if l.startswith("Average block replication:")]
        assert repl, "fsck sem linha de replicação"
        if float(repl[0].split(":")[1]) != 2.0:
            print(f"AVISO: replicação média {repl[0]} (esperado 2.0)")

    if diverged:
        print(f"ERRO: contagem divergente nos anos {diverged}")
        sys.exit(1)


if __name__ == "__main__":
    main()
