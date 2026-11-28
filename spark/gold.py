import argparse
import sys
import time
from pathlib import Path

from pyspark.sql import SparkSession, functions as F

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from gold import build_aggregates, build_dims, build_fact_internacao  # noqa: E402

NAMENODE = "hdfs://namenode:9000"
GOLD = f"{NAMENODE}/datalake/gold"
METASTORE = ROOT / ".metastore"


def main() -> None:
    ap = argparse.ArgumentParser(description="silver → gold (dimensões, fato e agregados) no catálogo dw")
    ap.add_argument("--only-aggregates", action="store_true", help="refaz só os agregados a partir da dw.fato_internacao")
    args = ap.parse_args()
    t0 = time.time()
    # derby embarcado: só uma sessão por vez abre o metastore; ele fica em /work/.metastore (gitignored)
    spark = (SparkSession.builder.appName("gold")
             .config("spark.sql.shuffle.partitions", "64")
             .config("spark.sql.warehouse.dir", GOLD)
             .config("spark.hadoop.javax.jdo.option.ConnectionURL",
                     f"jdbc:derby:;databaseName={METASTORE}/metastore_db;create=true")
             .config("spark.driver.extraJavaOptions", f"-Dderby.system.home={METASTORE}")
             .enableHiveSupport().getOrCreate())
    try:
        spark.sql("CREATE DATABASE IF NOT EXISTS dw")
        if not args.only_aggregates:
            silver = spark.read.parquet(f"{NAMENODE}/datalake/silver/sih_rd")
            municipios = spark.read.parquet(f"{NAMENODE}/datalake/bronze/aux/municipios.parquet")
            # o driver roda no container (modo client), então o gpkg sai do /work; executor nem precisa dele
            dims = build_dims(silver, municipios, ROOT / "data" / "bronze" / "geo" / "municipio.gpkg")
            dims = {k: v.cache() for k, v in dims.items()}
            fact = build_fact_internacao(silver, dims)
            out = {**dims, "dim_cid_capitulo": dims["dim_cid_capitulo"].drop("raw")}

            for name, df in out.items():
                spark.sql(f"DROP TABLE IF EXISTS dw.{name}")
                df.coalesce(1).write.mode("overwrite").option("path", f"{GOLD}/{name}").saveAsTable(f"dw.{name}")
            spark.sql("DROP TABLE IF EXISTS dw.fato_internacao")
            (fact.write.mode("overwrite").partitionBy("ano").option("path", f"{GOLD}/fato_internacao")
             .saveAsTable("dw.fato_internacao"))

            tables = {t: spark.table(f"dw.{t}") for t in [*out, "fato_internacao"]}
            for t, df in tables.items():
                print(f"{t}: {df.count():,}")
            esperado = silver.filter(~F.col("longa_permanencia")).count()
            fato = tables["fato_internacao"]
            print(f"silver sem longa permanência: {esperado:,}")
            assert fato.count() == esperado, "fato != silver sem longa permanência"
            assert fato.select("id_internacao").distinct().count() == esperado, "id_internacao repetido"
            fks = {"id_tempo": "dim_tempo", "id_municipio_res": "dim_municipio", "id_municipio_hosp": "dim_municipio",
                   "id_cid_capitulo": "dim_cid_capitulo", "id_faixa_etaria": "dim_faixa_etaria", "id_carater": "dim_carater"}
            for col, dim in fks.items():
                pk = col if not col.startswith("id_municipio") else "id_municipio"
                orfas = (fato.join(tables[dim].select(F.col(pk).alias(col)), col, "left_anti").count())
                print(f"fks órfãs {col}: {orfas}")
                assert orfas == 0, f"{orfas} FKs órfãs em {col}"
            nulos = fato.filter(F.col("internado_fora_municipio").isNull()).count()
            print(f"internado_fora_municipio nulo: {nulos:,} ({nulos / esperado:.2%})")
        dims = {t: spark.table(f"dw.{t}") for t in ["dim_tempo", "dim_municipio", "dim_cid_capitulo"]}
        pop = (spark.read.parquet(f"{NAMENODE}/datalake/bronze/ibge/populacao_municipio_ano.parquet")
               .select(F.substring("cod_municipio_7", 1, 6).cast("int").alias("id_municipio"),
                       F.col("ano").cast("int"), F.col("populacao").cast("long")))
        fato = spark.table("dw.fato_internacao")
        total = fato.count()
        for name, df in build_aggregates(fato, dims, pop).items():
            spark.sql(f"DROP TABLE IF EXISTS dw.{name}")
            df.coalesce(1).write.mode("overwrite").option("path", f"{GOLD}/{name}").saveAsTable(f"dw.{name}")
            t = spark.table(f"dw.{name}")
            soma = t.agg(F.sum("internacoes")).first()[0]
            print(f"{name}: {t.count():,} linhas, soma internacoes {soma:,} (fato {total:,})")
            assert soma == total, f"{name} não fecha com a fato"
        spark.sql("SHOW TABLES IN dw").show(truncate=False)
        print(f"tempo total: {time.time() - t0:.0f}s")
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
