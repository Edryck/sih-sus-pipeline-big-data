import argparse
import csv
import sys
from pathlib import Path

import time

from pyspark.sql import SparkSession
from pyspark.sql.types import StringType, StructField, StructType

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from tratamento import build_serie_mensal, months_from_metadata, run  # noqa: E402

NAMENODE = "hdfs://namenode:9000"

# colunas do RD (reports/dicionario_dados.md) + as duas de ingestão; tudo string como na bronze
RD_COLS = [
    "UF_ZI", "ANO_CMPT", "MES_CMPT", "ESPEC", "CGC_HOSP", "N_AIH", "IDENT", "CEP", "MUNIC_RES", "NASC",
    "SEXO", "UTI_MES_IN", "UTI_MES_AN", "UTI_MES_AL", "UTI_MES_TO", "MARCA_UTI", "UTI_INT_IN", "UTI_INT_AN",
    "UTI_INT_AL", "UTI_INT_TO", "DIAR_ACOM", "QT_DIARIAS", "PROC_SOLIC", "PROC_REA", "VAL_SH", "VAL_SP",
    "VAL_SADT", "VAL_RN", "VAL_ACOMP", "VAL_ORTP", "VAL_SANGUE", "VAL_SADTSR", "VAL_TRANSP", "VAL_OBSANG",
    "VAL_PED1AC", "VAL_TOT", "VAL_UTI", "US_TOT", "DT_INTER", "DT_SAIDA", "DIAG_PRINC", "DIAG_SECUN",
    "COBRANCA", "NATUREZA", "NAT_JUR", "GESTAO", "RUBRICA", "IND_VDRL", "MUNIC_MOV", "COD_IDADE", "IDADE",
    "DIAS_PERM", "MORTE", "NACIONAL", "NUM_PROC", "CAR_INT", "TOT_PT_SP", "CPF_AUT", "HOMONIMO", "NUM_FILHOS",
    "INSTRU", "CID_NOTIF", "CONTRACEP1", "CONTRACEP2", "GESTRISCO", "INSC_PN", "SEQ_AIH5", "CBOR", "CNAER",
    "VINCPREV", "GESTOR_COD", "GESTOR_TP", "GESTOR_CPF", "GESTOR_DT", "CNES", "CNPJ_MANT", "INFEHOSP",
    "CID_ASSO", "CID_MORTE", "COMPLEX", "FINANC", "FAEC_TP", "REGCT", "RACA_COR", "ETNIA", "SEQUENCIA",
    "REMESSA", "AUD_JUST", "SIS_JUST", "VAL_SH_FED", "VAL_SP_FED", "VAL_SH_GES", "VAL_SP_GES", "VAL_UCI",
    "MARCA_UCI", "DIAGSEC1", "DIAGSEC2", "DIAGSEC3", "DIAGSEC4", "DIAGSEC5", "DIAGSEC6", "DIAGSEC7",
    "DIAGSEC8", "DIAGSEC9", "TPDISEC1", "TPDISEC2", "TPDISEC3", "TPDISEC4", "TPDISEC5", "TPDISEC6",
    "TPDISEC7", "TPDISEC8", "TPDISEC9",
]
BRONZE_SCHEMA = StructType([StructField(c, StringType()) for c in [*RD_COLS, "data_ingestao", "arquivo_origem"]])


def time_read(spark, path: str, explicit: bool) -> float:
    reader = spark.read.schema(BRONZE_SCHEMA) if explicit else spark.read
    if "csv" in path:
        reader = reader.option("header", True)
        reader = reader if explicit else reader.option("inferSchema", True)
        df = reader.csv(path)
    else:
        df = reader.parquet(path)
    t0 = time.perf_counter()
    df.count()
    return time.perf_counter() - t0


def main() -> None:
    ap = argparse.ArgumentParser(description="bronze → silver no HDFS/YARN")
    ap.add_argument("--anos", nargs="+", type=int, help="padrão: todos os anos ok nos metadados")
    ap.add_argument("--ufs", nargs="+")
    ap.add_argument("--ipca-base", default="2026-09")
    ap.add_argument("--dry-run", action="store_true", help="só imprime o explain do write principal, sem gravar")
    ap.add_argument("--serie-only", action="store_true", help="pula a transformação e recria só a serie_mensal_uf a partir da silver")
    args = ap.parse_args()

    anos = args.anos or sorted({2000 + int(r["arquivo"][4:6]) for r in csv.DictReader(
        open(ROOT / "reports" / "metadados_coleta.csv", newline="")) if r["status"] == "ok" and r["arquivo"].startswith("RD")})

    spark = SparkSession.builder.appName("silver").config("spark.sql.shuffle.partitions", "64").getOrCreate()
    try:
        silver = f"{NAMENODE}/datalake/silver"
        if not args.serie_only:
            # modo client: o driver roda no container e enxerga /work, então o log sai direto em reports/
            run(spark, f"{NAMENODE}/datalake/bronze", silver, ROOT / "reports" / "log_limpeza.csv", anos, args.ufs,
                expected_months=None if args.ufs else months_from_metadata(anos), ipca_base=args.ipca_base,
                explain=True, dry_run=args.dry_run)
        if not args.dry_run:
            build_serie_mensal(spark.read.parquet(f"{silver}/sih_rd")).write.mode("overwrite").parquet(f"{silver}/serie_mensal_uf")
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
