import argparse
import csv
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.request
import zlib
from datetime import datetime
from pathlib import Path
from typing import Callable

import psutil

COLUMNS = ["experimento", "tecnologia", "formato", "fracao_dados", "executores", "repeticao",
           "tempo_s", "consulta", "memoria_mb", "cpu_pct", "shuffle_mb", "tarefas", "linhas_resultado",
           "latencia_rede_ms", "tempo_servidor_ms", "disco_mb", "observacao", "executado_em"]
ROOT = Path(__file__).resolve().parents[1]
CSV_PATH = ROOT / "benchmarks" / "resultados.csv"

# nome -> função(reps); cada experimento anexa suas linhas no CSV por configuração (uma queda não perde o resto)
EXPERIMENTS: dict[str, Callable[[int], None]] = {}

MEMORY_MARKERS = ("memoryerror", "bad_alloc", "out of memory", "outofmemoryerror", "executorlostfailure", "container killed", "java heap space", "gc overhead limit")
QUOTA_MARKERS = ("space quota", "disk full", "quota", "no space left")


def classify(exc: BaseException) -> tuple[str, str]:
    msg = f"{type(exc).__name__}: {exc}"
    low = msg.lower()
    if "exceeded time limit" in low or "maxtimems" in low:  # maxTimeMS do Mongo
        return "falha_tempo", msg[:300]
    if isinstance(exc, MemoryError) or any(m in low for m in MEMORY_MARKERS):
        return "falha_memoria", msg[:300]
    if any(m in low for m in QUOTA_MARKERS):
        return "falha_cota", msg[:300]
    return "falha_erro", msg[:300]


def measure(fn: Callable[[], int], reps: int = 5, timeout_s: int = 1800,
            cancel: Callable[[], None] | None = None, reset: Callable[[], None] | None = None) -> list[dict]:
    """Roda fn reps+1 vezes (repeticao 0 = fria). Nunca levanta.

    O timeout roda fn numa thread daemon; Python não mata thread, então no estouro chamamos
    `cancel` (ex.: spark.sparkContext.cancelAllJobs) e seguimos sem esperar. Depois de uma
    falha paramos as repetições, porque a thread órfã ainda pode estar usando recurso.
    """
    rows = []
    # com spark-submit o driver é a JVM pai do python, então a árvore começa nela
    me = psutil.Process(os.getpid())
    parent = me.parent()
    root = parent if parent is not None and "java" in parent.name().lower() else me
    for rep in range(reps + 1):
        if reset:
            reset()
        row = {c: "" for c in COLUMNS}
        row["repeticao"] = rep
        row["observacao"] = "fria" if rep == 0 else ""
        out: dict = {}

        def target():
            try:
                out["rows"] = fn()
            except BaseException as exc:  # noqa: BLE001 - qualquer erro vira linha de resultado
                out["exc"] = exc

        state = {"peak": 0, "cpu": 0.0}

        def sample():
            try:
                tree = [root] + root.children(recursive=True)
                rss = cpu = 0
                for p in tree:
                    try:
                        rss += p.memory_info().rss
                        t = p.cpu_times()
                        cpu += t.user + t.system
                    except psutil.Error:
                        pass
                state["peak"] = max(state["peak"], rss)
                state["cpu"] = cpu
            except psutil.Error:
                pass

        stop = threading.Event()

        def loop():
            while not stop.is_set():
                sample()
                stop.wait(0.2)

        sample()
        cpu0 = state["cpu"]
        sampler = threading.Thread(target=loop, daemon=True)
        worker = threading.Thread(target=target, daemon=True)
        t0 = time.perf_counter()
        sampler.start()
        worker.start()
        worker.join(timeout_s)
        elapsed = time.perf_counter() - t0
        stop.set()
        sampler.join()
        sample()  # última amostra, senão fn rápida volta sem nenhuma

        row["memoria_mb"] = round(state["peak"] / 2**20, 1)
        row["cpu_pct"] = round(max(state["cpu"] - cpu0, 0) / elapsed * 100, 1) if elapsed > 0 else 0
        row["executado_em"] = datetime.now().isoformat(timespec="seconds")
        if worker.is_alive():
            if cancel:
                try:
                    cancel()
                except Exception:  # noqa: BLE001
                    pass
            row["tempo_s"] = "falha_tempo"
            row["observacao"] = f"timeout {timeout_s}s" + (" (fria)" if rep == 0 else "")
            rows.append(row)
            break
        if "exc" in out:
            row["tempo_s"], msg = classify(out["exc"])
            row["observacao"] = msg + (" (fria)" if rep == 0 else "")
            rows.append(row)
            break
        row["tempo_s"] = round(elapsed, 4)
        row["linhas_resultado"] = out["rows"]
        rows.append(row)
    return rows


def _spark_get(spark, path):
    sc = spark.sparkContext
    url = f"{sc.uiWebUrl.rstrip('/')}/api/v1/applications/{sc.applicationId}/{path}"
    with urllib.request.urlopen(url, timeout=10) as r:
        return json.load(r)


def last_job_id(spark) -> int:
    return max((j["jobId"] for j in _spark_get(spark, "jobs")), default=-1)


def spark_metrics(spark, since_job: int, until_job: int | None = None) -> dict:
    """Tarefas e shuffle (read+write, MB) dos jobs com since_job < jobId <= until_job (AQE quebra a query em vários).

    executor_peak_mb é o pico acumulado da sessão (por isso uma sessão nova por config de executors).
    """
    jobs = []
    for _ in range(4):  # a UI atrasa um pouco pra refletir os jobs terminados
        new = [j for j in _spark_get(spark, "jobs") if since_job < j["jobId"] <= (until_job if until_job is not None else 10**9)]
        if jobs and len(new) == len(jobs):
            break
        jobs = new
        time.sleep(0.5)
    ids = {i for j in jobs for i in j["stageIds"]}
    stages = [s for s in _spark_get(spark, "stages") if s["stageId"] in ids]
    shuffle = sum(s["shuffleReadBytes"] + s["shuffleWriteBytes"] for s in stages)
    peaks = []
    for e in _spark_get(spark, "allexecutors"):
        m = e.get("peakMemoryMetrics") or {}
        if e["id"] != "driver" and "JVMHeapMemory" in m:
            peaks.append(m["JVMHeapMemory"] + m.get("JVMOffHeapMemory", 0))
    granted = len([e for e in _spark_get(spark, "executors") if e["id"] != "driver"])
    return {"tarefas": sum(s["numTasks"] for s in stages), "shuffle_mb": round(shuffle / 2**20, 2),
            "executor_peak_mb": round(max(peaks, default=0) / 2**20, 1), "executores_concedidos": granted}


def append(rows: list[dict], path: str | Path = CSV_PATH) -> None:
    path = Path(path)
    new = not path.exists() or path.stat().st_size == 0
    with path.open("a", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, restval="", extrasaction="ignore")
        if new:
            w.writeheader()
        w.writerows(rows)


NAMENODE = "hdfs://namenode:9000"
SILVER = f"{NAMENODE}/datalake/silver/sih_rd"
EXPORT = ROOT / "data" / "silver_export"  # cópia local da silver (hdfs dfs -get), pra pandas e pros tamanhos das frações
GROUP = ["uf_residencia", "cid_capitulo"]
SMOKE = False
TECH = "spark"
ONLY = ""


def grid(values):
    return values[:1] if SMOKE else values


def frac(full: float = 1.0) -> float:
    return 0.10 if SMOKE else full


def make_spark(name: str, executors: int = 4, hive: bool = False, **conf):
    from pyspark.sql import SparkSession

    b = (SparkSession.builder.appName(f"bench_{name}").config("spark.executor.instances", executors)
         .config("spark.executor.heartbeatInterval", "3s").config("spark.sql.shuffle.partitions", "64"))
    if hive:  # derby embarcado: só uma sessão por vez abre o metastore
        metastore = ROOT / ".metastore"
        b = (b.config("spark.sql.warehouse.dir", f"{NAMENODE}/datalake/gold")
             .config("spark.hadoop.javax.jdo.option.ConnectionURL", f"jdbc:derby:;databaseName={metastore}/metastore_db;create=true")
             .config("spark.driver.extraJavaOptions", f"-Dderby.system.home={metastore}").enableHiveSupport())
    for k, v in conf.items():
        b = b.config(k, v)
    spark = b.getOrCreate()
    spark.sparkContext.setLogLevel("ERROR")
    return spark


def tech_of(spark) -> dict:
    local = spark.sparkContext.master.startswith("local")
    return {"tecnologia": "pyspark_local" if local else "pyspark_yarn",
            "executores": "local" if local else spark.sparkContext.getConf().get("spark.executor.instances")}


def label(rows: list[dict], note: str = "", **fields) -> list[dict]:
    for r in rows:
        r.update(fields)
        r["observacao"] = " ".join(x for x in (r["observacao"], note) if x)
    append(rows)
    return rows


def bench(spark, fn, reps: int, note: str = "", clear: bool = True, **fields) -> list[dict]:
    spans = []

    def wrapped():
        start = last_job_id(spark)
        n = fn()
        spans.append((start, last_job_id(spark)))
        return n

    rows = measure(wrapped, reps, cancel=spark.sparkContext.cancelAllJobs,
                   reset=spark.catalog.clearCache if clear else None)
    try:
        for r, (a, b) in zip(rows, spans):
            m = spark_metrics(spark, a, b)
            r["tarefas"], r["shuffle_mb"] = m["tarefas"], m["shuffle_mb"]
        m = spark_metrics(spark, 10**9)  # pico é acumulado na sessão
        extra = f"exec_peak_mb={m['executor_peak_mb']} executores_concedidos={m['executores_concedidos']}"
    except Exception:  # noqa: BLE001 - métrica é bônus, não pode perder as linhas medidas
        extra = "metricas_indisponiveis"
    return label(rows, f"{note} {extra}".strip(), **{**tech_of(spark), **fields})


def partitions(fraction: float) -> tuple[list[str], float]:
    """Partições (ano, uf_hospital) em ordem de crc32 até somar a fração dos bytes; determinístico e aninhado."""
    size = {f"{d.parent.name}/{d.name}": sum(f.stat().st_size for f in d.iterdir()) for d in EXPORT.glob("ano=*/uf_hospital=*")}
    total, acc, chosen = sum(size.values()), 0, []
    for d in sorted(size, key=lambda d: zlib.crc32(d.encode())):
        if acc >= fraction * total:
            break
        chosen.append(d)
        acc += size[d]
    return sorted(chosen), acc / total


def read_silver(spark, fraction: float):
    dirs, pct = partitions(fraction)
    note = f"particoes={len(dirs)} bytes_pct={pct * 100:.1f}"
    if pct > 0.999:
        return spark.read.parquet(SILVER), note
    return spark.read.option("basePath", SILVER).parquet(*[f"{SILVER}/{d}" for d in dirs]), note


def hdfs_du_mb(path: str) -> float:
    out = subprocess.run(["hdfs", "dfs", "-du", "-s", path], capture_output=True, text=True, check=True).stdout
    return round(int(out.split()[0]) / 2**20, 1)


def hdfs_exists(path: str) -> bool:
    return subprocess.run(["hdfs", "dfs", "-test", "-d", path]).returncode == 0


def e1(reps: int) -> None:
    for f in grid([0.10, 0.25, 0.50, 1.00]):
        dirs, pct = partitions(f)
        note = f"particoes={len(dirs)} bytes_pct={pct * 100:.1f}"
        if TECH == "pandas":
            import resource

            os.environ["ARROW_DEFAULT_MEMORY_POOL"] = "system"  # o jemalloc reserva memória virtual demais pro teto abaixo
            import pyarrow.parquet as pq
            # teto de memória virtual pra estourar como MemoryError em vez do OOM killer matar o processo todo
            mem_gb = float(os.environ.get("PANDAS_MEM_GB", "2.5"))
            resource.setrlimit(resource.RLIMIT_AS, (int(mem_gb * 2**30),) * 2)
            files = [str(x) for d in dirs for x in (EXPORT / d).glob("*.parquet")]
            rows = measure(lambda: len(pq.read_table(files, columns=GROUP).to_pandas().groupby(GROUP).size()), reps)
            label(rows, f"{note} teto_gb={mem_gb:g}", experimento="E1", tecnologia="pandas", formato="parquet", fracao_dados=f)
        else:
            spark = make_spark("e1")
            try:
                df, note = read_silver(spark, f)
                bench(spark, lambda: df.groupBy(GROUP).count().count(), reps, note, experimento="E1", formato="parquet", fracao_dados=f)
            finally:
                spark.stop()


def e2(reps: int) -> None:
    for n in grid([1, 2, 4]):
        spark = make_spark("e2", executors=n)
        try:
            df, note = read_silver(spark, frac())
            bench(spark, lambda: df.groupBy(GROUP).count().count(), reps, note, experimento="E2", formato="parquet", fracao_dados=frac())
        finally:
            spark.stop()


def e3(reps: int) -> None:
    sys.path.insert(0, str(ROOT / "spark"))
    from silver import BRONZE_SCHEMA

    path = f"{NAMENODE}/benchmarks/csv_2025"
    spark = make_spark("e3")
    try:
        if not hdfs_exists(path):
            cols = BRONZE_SCHEMA.fieldNames()
            spark.read.parquet(f"{NAMENODE}/datalake/bronze/sih_rd").filter("ano = 2025").select(*cols) \
                .write.option("header", True).csv(path)
        for mode in ("schema_explicito", "inferSchema"):
            reader = spark.read.option("header", True)
            reader = reader.schema(BRONZE_SCHEMA) if mode == "schema_explicito" else reader.option("inferSchema", True)
            bench(spark, lambda: reader.csv(path).groupBy("UF_ZI", "SEXO").count().count(), reps, mode,
                  experimento="E3", formato="csv", fracao_dados=1.0, consulta=mode, disco_mb=hdfs_du_mb(path))
    finally:
        spark.stop()


def e4(reps: int) -> None:
    base = f"{NAMENODE}/benchmarks/e4"
    spark = make_spark("e4")
    try:
        silver = spark.read.parquet(SILVER)
        if not hdfs_exists(f"{base}/parquet_uf"):
            year = silver.filter("ano = 2025")
            year.write.mode("overwrite").option("header", True).csv(f"{base}/csv")
            year.write.mode("overwrite").parquet(f"{base}/parquet")
            year.write.mode("overwrite").partitionBy("uf_hospital").parquet(f"{base}/parquet_uf")
        for fmt in ("csv", "parquet", "parquet_uf"):
            r = spark.read.option("header", True).schema(silver.schema).csv(f"{base}/{fmt}") if fmt == "csv" \
                else spark.read.parquet(f"{base}/{fmt}")
            bench(spark, lambda: r.filter("uf_hospital = 'SP'").groupBy(GROUP).count().count(), reps, "filtro uf_hospital=SP",
                  experimento="E4", formato=fmt, fracao_dados=1.0, consulta="filtro_sp", disco_mb=hdfs_du_mb(f"{base}/{fmt}"))
    finally:
        spark.stop()


SILVER_QUERIES = {
    # o Gold só tem internação nova (sem AIH de longa permanência), então a Silver filtra igual
    "q01": """WITH i AS (SELECT munic_res, ano, COUNT(*) AS n FROM sih WHERE ano BETWEEN 2021 AND 2025 AND NOT longa_permanencia GROUP BY munic_res, ano)
        SELECT m.uf AS uf_residencia, p.ano, SUM(COALESCE(i.n, 0)) AS internacoes, SUM(p.populacao) AS populacao,
               ROUND(SUM(COALESCE(i.n, 0)) * 100000.0 / SUM(p.populacao), 1) AS taxa_100k
        FROM pop p JOIN mun m ON m.cod_municipio_6 = p.munic_res
        LEFT JOIN i ON i.munic_res = p.munic_res AND i.ano = p.ano
        WHERE p.ano BETWEEN 2021 AND 2025 AND m.uf <> 'ignorado' GROUP BY m.uf, p.ano ORDER BY p.ano, taxa_100k DESC""",
    "q03": r"""WITH cap AS (SELECT DISTINCT cid_capitulo AS raw, regexp_extract(cid_capitulo, '^([IVX]+)\\.', 1) AS capitulo,
               trim(regexp_extract(cid_capitulo, '^[IVX]+\\.\\s*(.*)$', 1)) AS descricao FROM sih),
        c AS (SELECT m.regiao, cap.capitulo, cap.descricao, COUNT(*) AS internacoes
              FROM sih f JOIN mun m ON m.cod_municipio_6 = f.munic_res JOIN cap ON cap.raw = f.cid_capitulo
              WHERE f.ano BETWEEN 2021 AND 2025 AND NOT f.longa_permanencia AND m.regiao <> 'ignorado' AND cap.raw <> 'ignorado' AND cap.capitulo <> ''
              GROUP BY m.regiao, cap.capitulo, cap.descricao),
        r AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY regiao ORDER BY internacoes DESC) AS posicao FROM c)
        SELECT regiao, posicao, capitulo, descricao, internacoes FROM r WHERE posicao <= 5 ORDER BY regiao, posicao""",
    "q05": """SELECT fx.ordem, fx.faixa, CASE f.sexo WHEN 'masculino' THEN 'M' ELSE 'F' END AS sexo, COUNT(*) AS internacoes, ROUND(AVG(f.dias_perm), 2) AS permanencia_media_dias,
        ROUND(100.0 * SUM(CASE WHEN f.obito THEN 1 ELSE 0 END) / COUNT(f.obito), 2) AS taxa_obito_pct
        FROM sih f JOIN faixa fx ON fx.faixa = f.faixa_etaria
        WHERE f.ano BETWEEN 2021 AND 2025 AND NOT f.longa_permanencia AND f.sexo IN ('masculino', 'feminino')  -- a Silver guarda o sexo por extenso, o Gold em M/F
        GROUP BY fx.ordem, fx.faixa, f.sexo ORDER BY fx.ordem, sexo""",
}


def e5(reps: int) -> None:
    sys.path.insert(0, str(ROOT / "warehouse"))
    sys.path.insert(0, str(ROOT / "src"))
    from pyspark.sql import functions as F
    from run_queries import load_queries
    from tratamento import FAIXAS, REGIAO, UF_SIGLA, _map

    gold = load_queries(ROOT / "warehouse" / "consultas.sql")
    spark = make_spark("e5", hive=True)
    try:
        spark.sql("USE dw")
        spark.read.parquet(SILVER).createOrReplaceTempView("sih")
        # mesmas lookups que o Gold usa nas dimensões, montadas na hora
        spark.read.parquet(f"{NAMENODE}/datalake/bronze/aux/municipios.parquet") \
            .select("cod_municipio_6", _map(UF_SIGLA)[F.substring("cod_municipio_6", 1, 2)].alias("uf"),
                    _map(REGIAO)[F.substring("cod_municipio_6", 1, 1)].alias("regiao")).createOrReplaceTempView("mun")
        faixas = [f"{a}-{b}" for a, b in FAIXAS] + ["80+", "ignorado"]
        spark.createDataFrame([(f, i + 1) for i, f in enumerate(faixas)], "faixa string, ordem int").createOrReplaceTempView("faixa")
        spark.read.parquet(f"{NAMENODE}/datalake/bronze/ibge/populacao_municipio_ano.parquet") \
            .selectExpr("substring(cod_municipio_7, 1, 6) AS munic_res", "cast(ano AS int) AS ano", "populacao").createOrReplaceTempView("pop")
        for q in grid(list(SILVER_QUERIES)):
            for layer, sql in (("silver", SILVER_QUERIES[q]), ("gold", gold[q])):
                if ONLY and ONLY != f"{layer}:{q}":
                    continue
                bench(spark, lambda: spark.sql(sql).count(), reps, experimento="E5", formato=layer, fracao_dados=1.0, consulta=q)
    finally:
        spark.stop()


def e6(reps: int) -> None:
    from pyspark.sql import functions as F

    spark = make_spark("e6", **{"spark.sql.adaptive.enabled": "false"})
    try:
        df, note = read_silver(spark, frac())
        df = df.drop("populacao")  # a silver já traz a população; derruba pra o join fazer o trabalho
        pop = spark.read.parquet(f"{NAMENODE}/datalake/bronze/ibge/populacao_municipio_ano.parquet") \
            .select(F.substring("cod_municipio_7", 1, 6).alias("munic_res"), F.col("ano").cast("int").alias("ano"), "populacao")
        for mode in ("broadcast", "sortmerge"):
            spark.conf.set("spark.sql.autoBroadcastJoinThreshold", "10485760" if mode == "broadcast" else "-1")
            right = F.broadcast(pop) if mode == "broadcast" else pop
            bench(spark, lambda: df.join(right, ["munic_res", "ano"]).groupBy("uf_residencia").agg(F.sum("populacao")).count(),
                  reps, f"{note} aqe=off", experimento="E6", formato="parquet", fracao_dados=frac(), consulta=mode)
    finally:
        spark.stop()


def e7(reps: int) -> None:
    from pyspark.sql import functions as F

    spark = make_spark("e7")
    try:
        silver, note = read_silver(spark, frac(0.25))
        cols = ["uf_residencia", "cid_capitulo", "faixa_etaria", "sexo", "dias_perm", "val_tot", "uf_hospital"]
        for mode in ("com_cache", "sem_cache"):
            def five():
                df = silver.select(*cols)
                df = df.cache() if mode == "com_cache" else df
                qs = [df.groupBy("uf_residencia").count(), df.groupBy("cid_capitulo").agg(F.avg("dias_perm")),
                      df.groupBy("faixa_etaria", "sexo").agg(F.sum("val_tot")), df.groupBy("uf_hospital").agg(F.max("val_tot")),
                      df.groupBy(GROUP).count()]
                return [q.count() for q in qs][-1]
            bench(spark, five, reps, note, experimento="E7", formato="parquet", fracao_dados=frac(0.25), consulta=mode)
    finally:
        spark.stop()


def e8(reps: int) -> None:
    spark = make_spark("e8", **{"spark.sql.adaptive.enabled": "false"})  # com AQE o Spark junta as partições e o sweep não mede nada
    try:
        df, note = read_silver(spark, frac())
        for n in grid([8, 32, 64, 200]):
            spark.conf.set("spark.sql.shuffle.partitions", str(n))
            ops = {"uf_capitulo": lambda: df.groupBy(GROUP).count().count(),  # poucas chaves
                   "municipio_mes": lambda: df.groupBy("munic_res", "ano_mes").count().count()}  # muitas chaves
            for op, fn in ops.items():
                bench(spark, fn, reps, f"{note} aqe=off shuffle_partitions={n}",
                      experimento="E8", formato="parquet", fracao_dados=frac(), consulta=f"{op}_shuffle_{n}")
    finally:
        spark.stop()


def median_ms(fn, n: int = 5) -> float:
    ts = []
    for _ in range(n):
        t0 = time.perf_counter()
        fn()
        ts.append((time.perf_counter() - t0) * 1000)
    return round(sorted(ts)[n // 2], 2)


def mongo_server_ms(plan) -> tuple[float | None, str]:
    """Tempo do servidor no explain de aggregate: o campo muda de lugar conforme o pipeline, então varre o JSON todo."""
    found = {"executionTimeMillis": [], "executionTimeMillisEstimate": []}

    def walk(x):
        for k, v in (x.items() if isinstance(x, dict) else enumerate(x) if isinstance(x, list) else ()):
            if k in found and isinstance(v, (int, float)):
                found[k].append(v)
            walk(v)

    walk(plan)
    for k, v in found.items():
        if v:
            return float(max(v)), k
    return None, "sem_tempo_no_explain"


def cloud_env():
    import psycopg
    from dotenv import load_dotenv
    from pymongo import MongoClient

    load_dotenv(ROOT / ".env")
    for d in ("warehouse", "mongodb"):
        sys.path.insert(0, str(ROOT / d))
    from run_queries import load_queries
    return psycopg, MongoClient, load_queries(ROOT / "supabase" / "consultas.sql")


def cloud(reps: int, exp: str) -> None:
    """E9: tempo do cliente. E10: as mesmas consultas, com latência de rede e tempo do servidor nas mesmas linhas."""
    psycopg, MongoClient, queries = cloud_env()
    from compare_engines import AGG
    from pipelines import PIPELINES, SOURCE, run

    names = grid(list(queries))
    if exp == "E9":
        spark = make_spark("e9", hive=True)
        try:
            for q in names:
                # no Spark a fato do recorte tem outro nome (igual à validação entre motores)
                sql = queries[q] if q in AGG else re.sub(r"dw\.fato_internacao\b", "dw.fato_internacao_recorte", queries[q])
                bench(spark, lambda: len(spark.sql(sql).collect()), reps, f"fonte={'agg' if q in AGG else 'recorte'}",
                      experimento="E9", tecnologia="spark_sql", formato="hive", consulta=q)
        finally:
            spark.stop()
    # conexão do Supabase nova por consulta, com keepalive: uma conexão ociosa já morreu no meio do E10 e travou o cliente
    pg_opts = {"autocommit": True, "connect_timeout": 15, "keepalives": 1, "keepalives_idle": 20, "keepalives_interval": 10, "keepalives_count": 3}
    with MongoClient(os.environ["MONGO_RO_URI"]) as client:
        db = client[os.environ["MONGO_DB"]]
        for q in names:
            pg = psycopg.connect(os.environ["SUPABASE_RO_URL"], **pg_opts)

            def pg_explain():
                return pg.execute("EXPLAIN (ANALYZE, FORMAT JSON) " + queries[q]).fetchone()[0][0]["Execution Time"]

            def mongo_explain():
                plan = db.command({"explain": {"aggregate": SOURCE[q], "pipeline": PIPELINES[q], "cursor": {}, "allowDiskUse": True},
                                   "verbosity": "executionStats"})
                return mongo_server_ms(plan)

            for tech, fn, ping, explain in (
                    ("supabase", lambda: len(pg.execute(queries[q]).fetchall()), lambda: pg.execute("SELECT 1").fetchall(), pg_explain),
                    ("mongodb", lambda: len(run(db, q)), lambda: db.command("ping"), mongo_explain)):
                fields = {"experimento": exp, "tecnologia": tech, "consulta": q}
                if exp == "E10":
                    fields["latencia_rede_ms"] = median_ms(ping)
                rows = measure(fn, reps)
                note = ""
                if exp == "E10":  # explain roda à parte, fora do tempo medido
                    for r in rows:
                        res = explain()
                        r["tempo_servidor_ms"], src = (round(res, 3), "") if tech == "supabase" else (res[0], res[1])
                        note = src
                label(rows, f"servidor={note}" if note else "", **fields)
            pg.close()


def e9(reps: int) -> None:
    cloud(reps, "E9")


def e10(reps: int) -> None:
    cloud(reps, "E10")


def e12(reps: int) -> None:
    """Consultas com e sem índices. Supabase: DROP INDEX dentro de transação com ROLLBACK; Mongo: drop_index e recria."""
    psycopg, MongoClient, queries = cloud_env()
    from pipelines import PIPELINES, SOURCE

    qs = grid(["q01", "q04", "q09"])
    # coleções que cada pipeline toca; q01 consulta a população por $lookup
    colls = {"q01": ["agg_anual_municipio", "populacao"], "q04": ["internacoes"], "q09": ["internacoes"]}
    list_idx = """SELECT i.schemaname || '.' || i.indexname FROM pg_indexes i WHERE i.schemaname = 'dw' AND i.tablename = ANY(%s)
                  AND i.indexname NOT IN (SELECT conname FROM pg_constraint WHERE contype IN ('p', 'u'))"""
    with psycopg.connect(os.environ["SUPABASE_DB_URL"], connect_timeout=15, keepalives=1, keepalives_idle=20, keepalives_interval=10, keepalives_count=3) as pg:
        all_idx = lambda: sorted(r[0] for r in pg.execute("SELECT schemaname || '.' || indexname FROM pg_indexes WHERE schemaname = 'dw'").fetchall())  # noqa: E731
        before = all_idx()
        pg.rollback()
        for q in qs:
            tables = sorted(set(re.findall(r"dw\.(\w+)", queries[q])))
            for mode in ("com_indices", "sem_indices"):
                try:
                    dropped = []
                    if mode == "sem_indices":
                        dropped = [r[0] for r in pg.execute(list_idx, (tables,)).fetchall()]
                        for name in dropped:
                            pg.execute(f"DROP INDEX {name}")
                    rows = measure(lambda: len(pg.execute(queries[q]).fetchall()), reps)
                finally:
                    pg.rollback()  # desfaz os DROP INDEX; nenhum dado muda
                label(rows, f"indices_removidos={len(dropped)}", experimento="E12", tecnologia="supabase", formato=mode, consulta=q)
        assert all_idx() == before, "índices do Supabase diferentes do início"
    with MongoClient(os.environ["MONGO_URI"]) as client:
        db = client[os.environ["MONGO_DB"]]
        before = {c: db[c].index_information() for c in {x for v in colls.values() for x in v}}
        for q in qs:
            for mode in ("com_indices", "sem_indices"):
                dropped = 0
                try:
                    if mode == "sem_indices":
                        for c in colls[q]:
                            for name in [n for n in db[c].index_information() if n != "_id_"]:
                                db[c].drop_index(name)
                                dropped += 1
                    # maxTimeMS: sem índice o $lookup do q01 pode não terminar; o servidor aborta em vez de ficar rodando órfão
                    rows = measure(lambda: len(list(db[SOURCE[q]].aggregate(PIPELINES[q], allowDiskUse=True, maxTimeMS=300_000))), reps, timeout_s=330)
                finally:
                    for c in colls[q]:
                        for name, spec in before[c].items():
                            if name not in db[c].index_information():
                                db[c].create_index(spec["key"], name=name)
                label(rows, f"indices_removidos={dropped}", experimento="E12", tecnologia="mongodb", formato=mode, consulta=q)
        now = {c: db[c].index_information() for c in before}
        assert {c: {n: v["key"] for n, v in d.items()} for c, d in now.items()} == {c: {n: v["key"] for n, v in d.items()} for c, d in before.items()}, "índices do Mongo diferentes do início"


EXPERIMENTS.update({"E9": e9, "E10": e10, "E12": e12, "E1": e1, "E2": e2, "E3": e3, "E4": e4, "E5": e5, "E6": e6, "E7": e7, "E8": e8})


def main() -> None:
    ap = argparse.ArgumentParser(description="roda um experimento do benchmark e anexa em resultados.csv")
    ap.add_argument("experiment", help="E1..E12")
    ap.add_argument("--reps", type=int, default=5)
    ap.add_argument("--tech", choices=["spark", "pandas"], default="spark", help="só E1: pandas roda sem Spark")
    ap.add_argument("--smoke", action="store_true", help="só a menor configuração, em 10%% dos dados")
    ap.add_argument("--only", default="", help="só E5: roda uma consulta, ex.: silver:q05")
    args = ap.parse_args()
    global SMOKE, TECH, ONLY
    SMOKE, TECH, ONLY = args.smoke, args.tech, args.only
    name = args.experiment.upper()
    if name not in EXPERIMENTS:
        raise SystemExit(f"experimento {name} não implementado (disponíveis: {sorted(EXPERIMENTS) or 'nenhum'})")
    EXPERIMENTS[name](args.reps)


if __name__ == "__main__":
    main()
