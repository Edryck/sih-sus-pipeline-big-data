import argparse
import shutil
from pathlib import Path

import geopandas as gpd
from dotenv import dotenv_values
from pyspark.sql import DataFrame, SparkSession, functions as F

from tratamento import FAIXAS, REGIAO, ROOT, UF_SIGLA, _map

CARATER = [("01", "eletivo"), ("02", "urgência"), ("03", "acidente no local de trabalho ou a serviço da empresa"),
           ("04", "acidente no trajeto para o trabalho"), ("05", "outros tipos de acidente de trânsito"),
           ("06", "outros tipos de lesões e envenenamentos por agentes químicos/físicos")]
SEXO = {"masculino": "M", "feminino": "F"}
ROMANOS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI",
           "XVII", "XVIII", "XIX", "XX", "XXI", "XXII"]
MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro",
         "novembro", "dezembro"]
FAIXA_ORDEM = [f"{a}-{b}" for a, b in FAIXAS] + ["80+", "ignorado"]
GRAIN = ["id_tempo", "id_municipio_res", "uf_hospital", "id_cid_capitulo", "id_faixa_etaria", "sexo"]
FKS = {"id_tempo": "dim_tempo", "id_municipio_res": "dim_municipio(id_municipio)",
       "id_cid_capitulo": "dim_cid_capitulo", "id_faixa_etaria": "dim_faixa_etaria"}


def build_dims(silver: DataFrame, municipios: DataFrame, geo_path: Path) -> dict:
    spark = silver.sparkSession
    tempo = (silver.select("ano_mes").distinct()
             .select(F.regexp_replace("ano_mes", "-", "").cast("int").alias("id_tempo"),
                     F.substring("ano_mes", 1, 4).cast("int").alias("ano"),
                     F.substring("ano_mes", 6, 2).cast("int").alias("mes"))
             .withColumn("trimestre", F.ceil(F.col("mes") / 3).cast("int"))
             .withColumn("parcial", F.col("ano") == 2026)
             .withColumn("nome_mes", F.element_at(F.array(*map(F.lit, MESES)), F.col("mes")))
             .orderBy("id_tempo"))

    geo = gpd.read_file(geo_path)
    # centróide em coordenada projetada pra não dar warning/erro de geometria geográfica
    cent = geo.geometry.to_crs(5880).centroid.to_crs(4674)
    geo_pd = geo.assign(cod_municipio_6=geo.code_muni.astype("int64").astype(str).str[:6], lat=cent.y, lon=cent.x)
    geo_df = spark.createDataFrame(geo_pd[["cod_municipio_6", "lat", "lon"]])
    mun = (municipios.join(geo_df, "cod_municipio_6", "left")
           .select(F.col("cod_municipio_6").cast("int").alias("id_municipio"), "cod_municipio_6", "nome",
                   _map(UF_SIGLA)[F.substring("cod_municipio_6", 1, 2)].alias("uf"),
                   _map(REGIAO)[F.substring("cod_municipio_6", 1, 1)].alias("regiao"), "lat", "lon"))
    ign = spark.createDataFrame([(-1, "ignorado", "ignorado", "ignorado", "ignorado", None, None)], mun.schema)
    mun = mun.unionByName(ign)

    cap = (silver.select(F.col("cid_capitulo").alias("raw")).distinct()
           .withColumn("capitulo", F.when(F.col("raw") == "ignorado", "ignorado")
                       .otherwise(F.regexp_extract("raw", r"^([IVX]+)\.", 1)))
           .withColumn("descricao", F.when(F.col("raw") == "ignorado", "ignorado")
                       .otherwise(F.trim(F.regexp_extract("raw", r"^[IVX]+\.\s*(.*)$", 1))))
           .withColumn("id_cid_capitulo", F.coalesce(F.array_position(F.array(*map(F.lit, ROMANOS)), F.col("capitulo"))
                                                     .cast("int"), F.lit(-1)))
           .withColumn("id_cid_capitulo", F.when(F.col("id_cid_capitulo") == 0, -1).otherwise(F.col("id_cid_capitulo"))))
    faixa = spark.createDataFrame([(i + 1, f, i + 1) for i, f in enumerate(FAIXA_ORDEM)],
                                  "id_faixa_etaria int, faixa string, ordem int")
    carater = spark.createDataFrame([(int(c), c, d) for c, d in CARATER] + [(-1, "ignorado", "ignorado")],
                                    "id_carater int, codigo string, descricao string")
    return {"dim_tempo": tempo, "dim_municipio": mun, "dim_cid_capitulo": cap, "dim_faixa_etaria": faixa,
            "dim_carater": carater}


def build_fact(silver: DataFrame, dims: dict) -> DataFrame:
    cap = dims["dim_cid_capitulo"].select(F.col("raw").alias("cid_capitulo"), "id_cid_capitulo")
    faixa = dims["dim_faixa_etaria"].select(F.col("faixa").alias("faixa_etaria"), "id_faixa_etaria")
    # código válido mas fora da tabela TabWin vira -1 em vez de quebrar a FK
    mun = dims["dim_municipio"].select(F.col("cod_municipio_6").alias("munic_res"), F.col("id_municipio").alias("id_municipio_res"))
    # AIH longa permanência (IDENT=5) é continuação, não internação nova
    return (silver.filter(~F.col("longa_permanencia"))
            .withColumn("id_tempo", F.regexp_replace("ano_mes", "-", "").cast("int"))
            .join(F.broadcast(mun), "munic_res", "left")
            .withColumn("id_municipio_res", F.coalesce("id_municipio_res", F.lit(-1)))
            .join(F.broadcast(cap), "cid_capitulo", "left")
            .join(F.broadcast(faixa), "faixa_etaria", "left")
            .groupBy(*GRAIN)
            .agg(F.count(F.lit(1)).alias("qtd_internacoes"),
                 F.sum(F.col("obito").cast("int")).alias("qtd_obitos"),
                 F.sum("dias_perm").cast("long").alias("soma_dias_perm"),
                 F.sum("val_tot").alias("soma_val_tot"),
                 F.sum("val_tot_real").alias("soma_val_tot_real"),
                 F.sum(F.col("internado_fora_municipio").cast("int")).alias("qtd_fora_municipio")))


def build_fact_internacao(silver: DataFrame, dims: dict) -> DataFrame:
    cap = dims["dim_cid_capitulo"].select(F.col("raw").alias("cid_capitulo"), "id_cid_capitulo")
    faixa = dims["dim_faixa_etaria"].select(F.col("faixa").alias("faixa_etaria"), "id_faixa_etaria")
    carater = dims["dim_carater"].select(F.col("codigo").alias("car_int"), "id_carater")
    mun = dims["dim_municipio"].select(F.col("cod_municipio_6"), F.col("id_municipio"))
    mun_res = mun.select(F.col("cod_municipio_6").alias("munic_res"), F.col("id_municipio").alias("id_municipio_res"))
    mun_hosp = mun.select(F.col("cod_municipio_6").alias("munic_mov"), F.col("id_municipio").alias("id_municipio_hosp"))
    # AIH longa permanência (IDENT=5) é continuação, não internação nova.
    # id por hash e não monotonically_increasing_id: recortes, PK do Postgres e _id do Mongo têm que sobreviver a um rerun
    return (silver.filter(~F.col("longa_permanencia"))
            .join(F.broadcast(mun_res), "munic_res", "left")
            .join(F.broadcast(mun_hosp), "munic_mov", "left")
            .join(F.broadcast(cap), "cid_capitulo", "left")
            .join(F.broadcast(faixa), "faixa_etaria", "left")
            .join(F.broadcast(carater), "car_int", "left")
            .select(F.xxhash64("n_aih", "ano_mes", "uf_hospital", "cnes", "ident", "dt_inter", "dt_saida", "proc_rea",
                               "val_tot", "munic_res").alias("id_internacao"), "n_aih",
                    F.regexp_replace("ano_mes", "-", "").cast("int").alias("id_tempo"),
                    F.col("ano").cast("short").alias("ano"),
                    F.coalesce("id_municipio_res", F.lit(-1)).alias("id_municipio_res"),
                    F.coalesce("id_municipio_hosp", F.lit(-1)).alias("id_municipio_hosp"),
                    F.coalesce("id_cid_capitulo", F.lit(-1)).alias("id_cid_capitulo"),
                    F.coalesce("id_faixa_etaria", F.lit(len(FAIXA_ORDEM))).alias("id_faixa_etaria"),
                    F.coalesce("id_carater", F.lit(-1)).alias("id_carater"),
                    F.coalesce(_map(SEXO)[F.col("sexo")], F.lit("I")).alias("sexo"),
                    "val_tot", "val_tot_real", F.col("dias_perm").cast("int"), "obito",
                    F.when((F.col("id_municipio_res") == -1) | (F.col("id_municipio_hosp") == -1), None)
                    .otherwise(F.col("id_municipio_res") != F.col("id_municipio_hosp")).alias("internado_fora_municipio")))


def build_aggregates(fact: DataFrame, dims: dict, populacao: DataFrame) -> dict:
    mun = dims["dim_municipio"].select(F.col("id_municipio").alias("id_municipio_res"), "uf", "regiao")
    tempo = dims["dim_tempo"].select("id_tempo", F.format_string("%04d-%02d", "ano", "mes").alias("ano_mes"))
    cap = dims["dim_cid_capitulo"].select("id_cid_capitulo", "capitulo").distinct()
    pop = populacao.select(F.col("id_municipio").alias("id_municipio_res"), "ano", "populacao")
    # fração de 0 a 1 (não percentual); sum ignora NULL e count(when) conta só os True
    medidas = [F.count(F.lit(1)).alias("internacoes"), F.sum(F.col("obito").cast("int")).alias("obitos")]

    mensal = (fact.join(F.broadcast(mun), "id_municipio_res", "left").join(F.broadcast(tempo), "id_tempo", "left")
              .join(F.broadcast(cap), "id_cid_capitulo", "left")
              .groupBy("id_tempo", "ano_mes", F.coalesce("uf", F.lit("ignorado")).alias("uf_residencia"),
                       F.coalesce("regiao", F.lit("ignorado")).alias("regiao_residencia"), "id_cid_capitulo", "capitulo")
              .agg(*medidas, F.sum("val_tot").alias("soma_val_tot"), F.sum("val_tot_real").alias("soma_val_tot_real"),
                   F.count("val_tot").alias("n_val_tot"), F.count("val_tot_real").alias("n_val_tot_real"),
                   F.sum("dias_perm").cast("long").alias("soma_dias_perm"),
                   F.count(F.when(F.col("internado_fora_municipio"), 1)).alias("fora_municipio")))

    # município sem internação no ano entra com 0 (senão o mapa trata como sem dado); o -1 só existe se vier da fato
    anos = fact.select("ano").distinct()
    grade = dims["dim_municipio"].filter(F.col("id_municipio") != -1).select(F.col("id_municipio").alias("id_municipio_res")).crossJoin(anos)
    municipio = (fact.groupBy("ano", "id_municipio_res").agg(*medidas)
                 .join(grade, ["ano", "id_municipio_res"], "full")
                 .join(F.broadcast(mun), "id_municipio_res", "left")
                 .join(pop, ["id_municipio_res", "ano"], "left")
                 .withColumn("internacoes", F.coalesce("internacoes", F.lit(0).cast("long")))
                 .withColumn("obitos", F.coalesce("obitos", F.lit(0).cast("long")))
                 .select("ano", "id_municipio_res", "uf", "regiao", "internacoes", "obitos", "populacao",
                         F.when(F.col("populacao") > 0, F.col("internacoes") / F.col("populacao") * 100000)
                         .alias("taxa_100k")))

    perfil = (fact.groupBy("ano", "id_cid_capitulo", "id_faixa_etaria", "sexo")
              .agg(*medidas, F.avg("dias_perm").alias("media_dias_perm"),
                   F.sum("dias_perm").cast("long").alias("soma_dias_perm"), F.count("dias_perm").alias("n_dias_perm"))
              .withColumn("taxa_mortalidade", F.col("obitos") / F.col("internacoes"))
              .select("ano", "id_cid_capitulo", "id_faixa_etaria", "sexo", "internacoes", "obitos",
                      "taxa_mortalidade", "media_dias_perm", "soma_dias_perm", "n_dias_perm"))
    return {"agg_mensal_uf_capitulo": mensal, "agg_anual_municipio": municipio,
            "agg_anual_capitulo_faixa_sexo": perfil}


def write_tables(tables: dict, gold: Path) -> None:
    for name, df in tables.items():
        df.write.mode("overwrite").parquet(str(gold / name))
        tmp = gold / "csv" / f"_{name}"
        (df.coalesce(1).write.mode("overwrite").option("header", True).option("sep", ";")
         .option("encoding", "UTF-8").csv(str(tmp)))
        next(tmp.glob("part-*.csv")).replace(gold / "csv" / f"{name}.csv")
        shutil.rmtree(tmp)


def load_postgres(spark, tables: dict, env: dict) -> None:
    url = f"jdbc:postgresql://{env['PG_HOST']}:{env.get('PG_PORT', '5432')}/{env['PG_DB']}"
    props = {"user": env["PG_USER"], "password": env["PG_PASSWORD"], "driver": "org.postgresql.Driver"}
    jvm = spark._jvm
    jprops = jvm.java.util.Properties()
    jprops.setProperty("user", props["user"])
    jprops.setProperty("password", props["password"])

    def sql(*stmts):
        # DriverManager não enxerga jar do spark.jars.packages; instancia o driver direto
        conn = jvm.org.postgresql.Driver().connect(url, jprops)
        try:
            st = conn.createStatement()
            for s in stmts:
                st.execute(s)
        finally:
            conn.close()

    sql("CREATE SCHEMA IF NOT EXISTS dw", "DROP TABLE IF EXISTS dw.fato_internacao_mensal, dw.populacao_municipio_ano")
    # dims antes da fato, senão o DROP da dim quebra por causa da FK
    for name, df in tables.items():
        (df.write.mode("overwrite").option("batchsize", 50000).option("numPartitions", 4)
         .jdbc(url + "?reWriteBatchedInserts=true", f"dw.{name}", properties=props))
    pks = {"dim_tempo": "id_tempo", "dim_municipio": "id_municipio", "dim_cid_capitulo": "id_cid_capitulo",
           "dim_faixa_etaria": "id_faixa_etaria", "populacao_municipio_ano": "id_municipio, ano"}
    stmts = [f"ALTER TABLE dw.{t} ADD PRIMARY KEY ({c})" for t, c in pks.items()]
    stmts += [f"ALTER TABLE dw.fato_internacao_mensal ADD FOREIGN KEY ({c}) REFERENCES dw.{ref}"
              for c, ref in FKS.items()]
    stmts += [f"CREATE INDEX ON dw.fato_internacao_mensal ({c})" for c in FKS]
    stmts.append("ALTER TABLE dw.populacao_municipio_ano ADD FOREIGN KEY (id_municipio) "
                 "REFERENCES dw.dim_municipio(id_municipio)")
    sql(*stmts)


def main() -> None:
    ap = argparse.ArgumentParser(description="silver → gold (modelo estrela) + carga no PostgreSQL")
    ap.add_argument("--sem-postgres", action="store_true")
    args = ap.parse_args()
    env = {k: v for k, v in dotenv_values(ROOT / ".env").items() if v}
    use_pg = not args.sem_postgres and {"PG_HOST", "PG_DB", "PG_USER", "PG_PASSWORD"} <= env.keys()
    b = (SparkSession.builder.master("local[*]").appName("gold")
         .config("spark.driver.memory", "6g")
         .config("spark.sql.shuffle.partitions", "64")
         .config("spark.ui.showConsoleProgress", "false"))
    if use_pg:
        b = b.config("spark.jars.packages", "org.postgresql:postgresql:42.7.4")
    spark = b.getOrCreate()
    spark.sparkContext.setLogLevel("ERROR")

    bronze, gold = ROOT / "data" / "bronze", ROOT / "data" / "gold"
    silver = spark.read.parquet(str(ROOT / "data" / "silver" / "sih_rd"))
    municipios = spark.read.parquet(str(bronze / "aux" / "municipios.parquet"))
    tables = build_dims(silver, municipios, bronze / "geo" / "municipio.gpkg")
    tables = {k: v.cache() for k, v in tables.items()}
    fact = build_fact(silver, tables)
    pop = (spark.read.parquet(str(bronze / "ibge" / "populacao_municipio_ano.parquet"))
           .select(F.substring("cod_municipio_7", 1, 6).cast("int").alias("id_municipio"),
                   F.col("ano").cast("int"), F.col("populacao").cast("long"))
           .join(tables["dim_municipio"].select("id_municipio"), "id_municipio", "left_semi"))
    out = {**tables, "dim_cid_capitulo": tables["dim_cid_capitulo"].drop("raw"),
           "fato_internacao_mensal": fact, "populacao_municipio_ano": pop}
    write_tables(out, gold)

    out = {k: spark.read.parquet(str(gold / k)) for k in out}
    for k, df in out.items():
        print(f"{k}: {df.count():,}")
    total = out["fato_internacao_mensal"].agg(F.sum("qtd_internacoes")).first()[0]
    esperado = silver.filter(~F.col("longa_permanencia")).count()
    assert total == esperado, f"fato {total} != silver {esperado}"
    orfas = out["fato_internacao_mensal"].join(out["dim_municipio"].withColumnRenamed("id_municipio", "id_municipio_res"),
                                               "id_municipio_res", "left_anti").count()
    assert orfas == 0, f"{orfas} linhas da fato sem município na dimensão"

    if use_pg:
        load_postgres(spark, out, env)
        print("carga no PostgreSQL (schema dw) ok")
    else:
        print("PostgreSQL pulado (.env incompleto ou --sem-postgres)")


if __name__ == "__main__":
    main()
