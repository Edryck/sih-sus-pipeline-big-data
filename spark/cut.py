import argparse
from pathlib import Path

from pyspark.sql import DataFrame, SparkSession, functions as F

ROOT = Path(__file__).resolve().parents[1]
NAMENODE = "hdfs://namenode:9000"
GOLD = f"{NAMENODE}/datalake/gold"
METASTORE = ROOT / ".metastore"


def make_cut(fact: DataFrame, fraction: float, seed: int = 42) -> DataFrame:
    """Recorte de 2025 por hash do id_internacao: uniforme em cada uf_hospital x id_tempo e independente do particionamento."""
    h = F.pmod(F.xxhash64(F.col("id_internacao"), F.lit(seed)), F.lit(1_000_000))
    return fact.filter(F.col("ano") == 2025).filter(h < int(fraction * 1_000_000))


def main() -> None:
    ap = argparse.ArgumentParser(description="recorte 2025 da fato, estratificado, em dw.fato_internacao_recorte")
    ap.add_argument("--fraction", type=float, required=True)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()
    spark = (SparkSession.builder.appName("cut")
             .config("spark.sql.shuffle.partitions", "64")
             .config("spark.sql.warehouse.dir", GOLD)
             .config("spark.hadoop.javax.jdo.option.ConnectionURL",
                     f"jdbc:derby:;databaseName={METASTORE}/metastore_db;create=true")
             .config("spark.driver.extraJavaOptions", f"-Dderby.system.home={METASTORE}")
             .enableHiveSupport().getOrCreate())
    try:
        # a fato não tem uf_hospital; vem do município do hospital (-1 cai em 'ignorado')
        uf = spark.table("dw.dim_municipio").select(F.col("id_municipio").alias("id_municipio_hosp"),
                                                    F.col("uf").alias("uf_hospital"))
        fact = spark.table("dw.fato_internacao").filter(F.col("ano") == 2025).join(F.broadcast(uf), "id_municipio_hosp", "left")
        fact = fact.withColumn("uf_hospital", F.coalesce("uf_hospital", F.lit("ignorado")))
        total = fact.count()
        cut = make_cut(fact, args.fraction, args.seed).drop("uf_hospital")
        spark.sql("DROP TABLE IF EXISTS dw.fato_internacao_recorte")
        cut.coalesce(4).write.mode("overwrite").partitionBy("ano").option("path", f"{GOLD}/fato_internacao_recorte").saveAsTable("dw.fato_internacao_recorte")

        out = spark.table("dw.fato_internacao_recorte")
        rows = out.count()
        print(f"fato 2025: {total:,}  recorte: {rows:,}  fração real: {rows / total:.4%} (pedida {args.fraction})")
        want = fact.select("uf_hospital", "id_tempo").distinct().count()
        got = (out.join(F.broadcast(uf), "id_municipio_hosp", "left")
               .select(F.coalesce("uf_hospital", F.lit("ignorado")).alias("uf_hospital"), "id_tempo").distinct().count())
        print(f"estratos uf_hospital x mês: {got}/{want}")
        assert got == want, f"estratos faltando no recorte: {got}/{want}"
        assert out.select("id_internacao").distinct().count() == rows, "id_internacao repetido no recorte"
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
