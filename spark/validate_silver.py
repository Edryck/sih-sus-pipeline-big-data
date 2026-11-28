import sys
from pathlib import Path

from pyspark.sql import SparkSession, functions as F

ROOT = Path(__file__).resolve().parents[1]
NEW = "hdfs://namenode:9000/datalake/silver/sih_rd"
PART1 = "file:///work/data/silver/sih_rd"


def main() -> None:
    # rodar com --master local[4]: os executores do YARN não enxergam file:///work, só o container client
    spark = SparkSession.builder.appName("validate_silver").getOrCreate()
    new = spark.read.parquet(NEW)
    p1 = spark.read.parquet(PART1)

    per_part = new.groupBy("ano", "uf_hospital").agg(F.count("*").alias("linhas"), F.round(F.sum("val_tot"), 2).alias("val_tot"))
    old = p1.groupBy("ano", "uf_hospital").agg(F.count("*").alias("linhas_parte1"), F.round(F.sum("val_tot"), 2).alias("val_tot_parte1"))

    # val_tot_real fica de fora: a base do IPCA mudou (2024-12 -> 2026-09)
    cmp = (per_part.filter(F.col("ano").between(2022, 2024))
           .join(old, ["ano", "uf_hospital"], "full_outer")
           .select("ano", "uf_hospital", F.col("linhas").alias("linhas_silver"), "linhas_parte1",
                   F.col("val_tot").alias("val_tot_silver"), "val_tot_parte1")
           .withColumn("confere", F.coalesce((F.col("linhas_silver") == F.col("linhas_parte1"))
                                             & (F.col("val_tot_silver") == F.col("val_tot_parte1")), F.lit(False)))
           .orderBy("ano", "uf_hospital").toPandas())
    cmp.to_csv(ROOT / "reports" / "validacao_silver.csv", index=False)
    per_part.select("ano", "uf_hospital", "linhas").orderBy("ano", "uf_hospital").toPandas().to_csv(
        ROOT / "reports" / "linhas_particao_silver.csv", index=False)

    total = new.count()
    nulls = new.agg(*[F.sum(F.col(c).isNull().cast("long")).alias(c) for c in new.columns]).first().asDict()
    import pandas as pd
    pd.DataFrame({"coluna": list(nulls), "nulos": list(nulls.values())}).assign(
        pct=lambda d: (d.nulos / total * 100).round(4)).sort_values("nulos", ascending=False).to_csv(
        ROOT / "reports" / "nulos_silver.csv", index=False)

    print("total", total, "confere", cmp.confere.value_counts().to_dict(), file=sys.stderr)
    spark.stop()


if __name__ == "__main__":
    main()
