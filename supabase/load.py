import csv
import os
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import unquote, urlparse

import psycopg
import pyarrow.dataset as ds
from psycopg import sql

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
# export local do Parquet da gold (hdfs dfs -get /datalake/gold/<t> data/gold_export/<t>): pyarrow não lê HDFS aqui
EXPORT = ROOT / "data" / "gold_export"
BENCH_HEADER = ("experimento,tecnologia,formato,fracao_dados,executores,repeticao,tempo_s,consulta,memoria_mb,cpu_pct,"
                "shuffle_mb,tarefas,linhas_resultado,latencia_rede_ms,tempo_servidor_ms,disco_mb,observacao,executado_em").split(",")

# dims primeiro (FKs), depois a fato e os agregados; parquet -> tabela do dw
TABLES = {
    "dim_tempo": "dim_tempo", "dim_municipio": "dim_municipio", "dim_cid_capitulo": "dim_cid_capitulo",
    "dim_faixa_etaria": "dim_faixa_etaria", "dim_carater": "dim_carater",
    "fato_internacao_recorte": "fato_internacao",
    "agg_mensal_uf_capitulo": "agg_mensal_uf_capitulo", "agg_anual_municipio": "agg_anual_municipio",
    "agg_anual_capitulo_faixa_sexo": "agg_anual_capitulo_faixa_sexo",
}


def load(conn_url: str) -> dict[str, float]:
    times, rows = {}, {}
    with psycopg.connect(conn_url) as conn:
        conn.execute((HERE / "schema.sql").read_text(encoding="utf-8"))
        for src, table in TABLES.items():
            dataset = ds.dataset(EXPORT / src, format="parquet", partitioning="hive")
            cols = [c for c in dataset.schema.names]
            t0 = time.time()
            n = 0
            with conn.cursor() as cur, cur.copy(
                sql.SQL("COPY dw.{} ({}) FROM STDIN").format(sql.Identifier(table), sql.SQL(", ").join(map(sql.Identifier, cols)))
            ) as copy:
                for batch in dataset.to_batches(columns=cols, batch_size=50_000):
                    for row in zip(*(batch.column(c).to_pylist() for c in cols)):
                        copy.write_row(row)
                    n += batch.num_rows
            conn.commit()
            times[table], rows[table] = time.time() - t0, n
            print(f"{table}: {n:,} linhas em {times[table]:.1f}s", flush=True)
        t0 = time.time()
        conn.execute("REFRESH MATERIALIZED VIEW dw.mv_mensal_capitulo_recorte")
        conn.commit()
        times["mv_mensal_capitulo_recorte"] = time.time() - t0
        rows["mv_mensal_capitulo_recorte"] = conn.execute("SELECT COUNT(*) FROM dw.mv_mensal_capitulo_recorte").fetchone()[0]
        print(f"mv_mensal_capitulo_recorte: {rows['mv_mensal_capitulo_recorte']:,} linhas em {times['mv_mensal_capitulo_recorte']:.1f}s")

    bench = ROOT / "benchmarks" / "resultados.csv"
    bench.parent.mkdir(exist_ok=True)
    new = not bench.exists()
    with open(bench, "a", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, BENCH_HEADER)
        if new:
            w.writeheader()
        for table, secs in times.items():
            w.writerow({"experimento": "E11", "tecnologia": "Supabase", "consulta": table, "tempo_s": round(secs, 2),
                        "linhas_resultado": rows[table], "observacao": "carga",
                        "executado_em": datetime.now().isoformat(timespec="seconds")})
    return times


if __name__ == "__main__":
    import argparse
    import sys

    from dotenv import load_dotenv

    ap = argparse.ArgumentParser()
    ap.add_argument("--roles-only", action="store_true", help="só aplica roles.sql e testa o acesso read-only")
    args = ap.parse_args()
    load_dotenv(ROOT / ".env")
    admin_url = os.environ["SUPABASE_DB_URL"]
    ro_url = os.environ.get("SUPABASE_RO_URL", "")
    ro = urlparse(ro_url)
    # no pooler o usuário vem como <role>.<project_ref>; o role de verdade é a parte antes do ponto
    role = unquote(ro.username).split(".")[0] if ro.username else None
    has_ro = bool(role and ro.password)
    if args.roles_only and not has_ro:
        sys.exit("SUPABASE_RO_URL vazio ou sem senha no .env: preencha com postgresql://<role>.<ref>:<senha>@<host>:5432/postgres")

    if not args.roles_only:
        load(admin_url)

    with psycopg.connect(admin_url) as conn:
        if has_ro:
            conn.execute(sql.SQL((HERE / "roles.sql").read_text(encoding="utf-8")).format(
                role=sql.Identifier(role), role_name=sql.Literal(role), password=sql.Literal(unquote(ro.password))))
        else:
            print("SUPABASE_RO_URL vazio ou sem senha: roles.sql não aplicado")
        objs = conn.execute("""SELECT c.relname, pg_total_relation_size(c.oid) FROM pg_class c
                               JOIN pg_namespace n ON n.oid = c.relnamespace
                               WHERE n.nspname = 'dw' AND c.relkind IN ('r', 'm') ORDER BY 2 DESC""").fetchall()
        db_size = conn.execute("SELECT pg_database_size(current_database())").fetchone()[0]

    if has_ro:
        with psycopg.connect(ro_url) as conn:
            n = conn.execute("SELECT COUNT(*) FROM dw.fato_internacao").fetchone()[0]
            print(f"ro: SELECT ok ({n:,} linhas)")
            try:
                conn.execute("INSERT INTO dw.dim_carater (id_carater, codigo, descricao) VALUES (99, '99', 'teste')")
                print("ro: ERRO, INSERT passou")
            except psycopg.errors.InsufficientPrivilege as e:
                print("ro: INSERT negado ->", str(e).strip().splitlines()[0])
            conn.rollback()

    if not args.roles_only:
        # só troca as linhas do supabase; o resto (ex.: mongo) fica como está
        out = ROOT / "reports" / "tamanhos.csv"
        kept = []
        if out.exists():
            with open(out, newline="", encoding="utf-8") as fh:
                kept = [r for r in csv.reader(fh) if r and r[0] not in ("servico", "supabase")]
        with open(out, "w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(["servico", "objeto", "bytes"])
            w.writerows([("supabase", f"dw.{name}", size) for name, size in objs])
            w.writerow(["supabase", "database_total", db_size])
            w.writerows(kept)
        print(f"total dw: {sum(s for _, s in objs) / 2**20:.1f} MB, banco: {db_size / 2**20:.1f} MB")
