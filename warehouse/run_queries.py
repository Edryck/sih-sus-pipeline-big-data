import re
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
NAMENODE = "hdfs://namenode:9000"
METASTORE = HERE.parent / ".metastore"


def load_queries(path) -> dict[str, str]:
    text = Path(path).read_text(encoding="utf-8")
    parts = re.split(r"^-- (q\d{2}):.*$", text, flags=re.M)
    return {parts[i]: parts[i + 1].strip().rstrip(";").strip() for i in range(1, len(parts), 2)}


def main() -> None:
    from pyspark.sql import SparkSession

    # derby embarcado: só uma sessão por vez abre o metastore
    spark = (SparkSession.builder.appName("queries")
             .config("spark.sql.warehouse.dir", f"{NAMENODE}/datalake/gold")
             .config("spark.hadoop.javax.jdo.option.ConnectionURL",
                     f"jdbc:derby:;databaseName={METASTORE}/metastore_db;create=true")
             .config("spark.driver.extraJavaOptions", f"-Dderby.system.home={METASTORE}")
             .enableHiveSupport().getOrCreate())
    spark.sparkContext.setLogLevel("ERROR")
    spark.sql("USE dw")
    out = HERE / "resultados"
    out.mkdir(exist_ok=True)
    only = sys.argv[1:]
    try:
        for name, sql in load_queries(HERE / "consultas.sql").items():
            if only and name not in only:
                continue
            t0 = time.time()
            df = spark.sql(sql).toPandas()
            df.to_csv(out / f"{name}.csv", index=False)
            print(f"{name}: {len(df)} linhas, {time.time() - t0:.1f}s", flush=True)
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
