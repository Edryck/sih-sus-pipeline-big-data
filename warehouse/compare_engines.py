import os
import re
import sys
from decimal import Decimal
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "warehouse"))
sys.path.insert(0, str(ROOT / "mongodb"))
from pipelines import SOURCE, run  # noqa: E402
from run_queries import load_queries  # noqa: E402

NAMENODE = "hdfs://namenode:9000"
METASTORE = ROOT / ".metastore"
AGG = {"q01", "q02", "q03", "q05", "q07"}


def normalize(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.columns = [c.lower() for c in df.columns]
    for c in df.columns:
        if df[c].map(lambda v: isinstance(v, Decimal)).any():
            df[c] = df[c].astype(float)
    keys = [c for c in df.columns if df[c].dtype == object or df[c].dtype == bool]
    nums = [c for c in df.columns if c not in keys]
    for c in keys:
        df[c] = df[c].astype(str)
    for c in nums:
        df[c] = df[c].astype(float).round(2)
    df = df[sorted(keys) + sorted(nums)]
    return df.sort_values(list(df.columns), na_position="last").reset_index(drop=True), keys, nums


def same(a: pd.DataFrame, b: pd.DataFrame) -> bool:
    (a, ka, na), (b, kb, nb) = normalize(a), normalize(b)
    if list(a.columns) != list(b.columns):
        print("  colunas diferentes:", list(a.columns), list(b.columns))
        return False
    if len(a) != len(b):
        return False
    if not a[ka].equals(b[kb]):
        return False
    return all(np.allclose(a[c], b[c], atol=0.011, equal_nan=True) for c in na)


def main() -> None:
    import psycopg
    from dotenv import load_dotenv
    from pymongo import MongoClient
    from pyspark.sql import SparkSession

    load_dotenv(ROOT / ".env")
    spark = (SparkSession.builder.appName("compare_engines")
             .config("spark.sql.warehouse.dir", f"{NAMENODE}/datalake/gold")
             .config("spark.hadoop.javax.jdo.option.ConnectionURL",
                     f"jdbc:derby:;databaseName={METASTORE}/metastore_db;create=true")
             .config("spark.driver.extraJavaOptions", f"-Dderby.system.home={METASTORE}")
             .enableHiveSupport().getOrCreate())
    spark.sparkContext.setLogLevel("ERROR")
    queries = load_queries(ROOT / "supabase" / "consultas.sql")
    only = sys.argv[1:]
    mongo = MongoClient(os.environ["MONGO_URI"])[os.environ["MONGO_DB"]]
    rows = []
    try:
        with psycopg.connect(os.environ["SUPABASE_DB_URL"]) as pg:
            for name, sql in queries.items():
                if only and name not in only:
                    continue
                # no Spark a fato do recorte tem outro nome; os agregados e dims têm o mesmo
                spark_sql = sql if name in AGG else re.sub(r"dw\.fato_internacao\b", "dw.fato_internacao_recorte", sql)
                a = spark.sql(spark_sql).toPandas()
                with pg.cursor() as cur:
                    cur.execute(sql)
                    b = pd.DataFrame(cur.fetchall(), columns=[d.name for d in cur.description])
                c = pd.DataFrame(run(mongo, name))
                ok_ab, ok_ac = same(a, b), same(a, c)
                print(f"{name}: spark={len(a)} supabase={len(b)} mongo={len(c)} spark=supabase:{ok_ab} spark=mongo:{ok_ac}", flush=True)
                rows.append({"consulta": name, "fonte": "agg" if name in AGG else "recorte", "spark_linhas": len(a),
                             "supabase_linhas": len(b), "mongo_linhas": len(c), "iguais": ok_ab and ok_ac})
    finally:
        spark.stop()
    if not only:
        pd.DataFrame(rows).to_csv(ROOT / "reports" / "validacao_motores.csv", index=False)


if __name__ == "__main__":
    main()
