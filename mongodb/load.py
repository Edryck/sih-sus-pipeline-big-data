import csv
import os
import time
from datetime import datetime
from pathlib import Path

import pyarrow.dataset as ds

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
EXPORT = ROOT / "data" / "gold_export"
BENCH_HEADER = ("experimento,tecnologia,formato,fracao_dados,executores,repeticao,tempo_s,consulta,memoria_mb,cpu_pct,"
                "shuffle_mb,tarefas,linhas_resultado,latencia_rede_ms,tempo_servidor_ms,disco_mb,observacao,executado_em").split(",")

INDEXES = {
    "internacoes": [[("tempo.ano", 1), ("residencia.uf", 1)], [("tempo.id_tempo", 1)], [("cid.capitulo", 1)], [("hospital.uf", 1)]],
    "agg_mensal_uf_capitulo": [[("ano", 1), ("mes", 1)], [("id_tempo", 1)]],
    "agg_anual_municipio": [[("ano", 1), ("uf", 1)]],
    "agg_anual_capitulo_faixa_sexo": [[("ano", 1)]],
    "populacao": [[("ano", 1), ("id_municipio_res", 1)]],
}


def read(table: str):
    return ds.dataset(EXPORT / table, format="parquet", partitioning="hive")


def rows(table: str, batch: int):
    dataset = read(table)
    cols = dataset.schema.names
    for b in dataset.to_batches(batch_size=batch):
        yield [dict(zip(cols, r)) for r in zip(*(b.column(c).to_pylist() for c in cols))]


def load(uri: str, db: str, batch: int = 10_000) -> dict[str, float]:
    from pymongo import MongoClient

    database = MongoClient(uri)[db]
    dims = {t: {r[k]: r for chunk in rows(t, 10_000) for r in chunk}
            for t, k in [("dim_tempo", "id_tempo"), ("dim_municipio", "id_municipio"), ("dim_cid_capitulo", "id_cid_capitulo"),
                         ("dim_faixa_etaria", "id_faixa_etaria"), ("dim_carater", "id_carater")]}
    mun, tempo, cap, fx, car = (dims[k] for k in ("dim_municipio", "dim_tempo", "dim_cid_capitulo", "dim_faixa_etaria", "dim_carater"))

    def internacao(r):
        res, hosp, t = mun[r["id_municipio_res"]], mun[r["id_municipio_hosp"]], tempo[r["id_tempo"]]
        return {"_id": r["id_internacao"], "tempo": {"ano": t["ano"], "mes": t["mes"], "id_tempo": t["id_tempo"]},
                "residencia": {"municipio": res["nome"], "uf": res["uf"], "regiao": res["regiao"]},
                "hospital": {"municipio": hosp["nome"], "uf": hosp["uf"], "regiao": hosp["regiao"]},
                "cid": {"capitulo": cap[r["id_cid_capitulo"]]["capitulo"]},
                "paciente": {"faixa": fx[r["id_faixa_etaria"]]["faixa"], "sexo": r["sexo"]},
                "carater": car[r["id_carater"]]["descricao"], "val_tot": r["val_tot"], "val_tot_real": r["val_tot_real"],
                "dias_perm": r["dias_perm"], "obito": r["obito"], "fora_municipio": r["internado_fora_municipio"]}

    def mensal(r):
        t = tempo[r["id_tempo"]]
        return {**r, "ano": t["ano"], "mes": t["mes"], "nome_mes": t["nome_mes"], "descricao": cap[r["id_cid_capitulo"]]["descricao"]}

    def faixa_sexo(r):
        c, f = cap[r["id_cid_capitulo"]], fx[r["id_faixa_etaria"]]
        return {**r, "capitulo": c["capitulo"], "descricao": c["descricao"], "faixa": f["faixa"], "ordem": f["ordem"]}

    # populacao sai do agregado anual e fica referenciada; sem populacao nem taxa no doc do município
    def municipio(r):
        return {k: v for k, v in r.items() if k not in ("populacao", "taxa_100k")}

    jobs = [("internacoes", "fato_internacao_recorte", internacao), ("agg_mensal_uf_capitulo", "agg_mensal_uf_capitulo", mensal),
            ("agg_anual_municipio", "agg_anual_municipio", municipio),
            ("agg_anual_capitulo_faixa_sexo", "agg_anual_capitulo_faixa_sexo", faixa_sexo),
            ("populacao", "agg_anual_municipio", lambda r: {"ano": r["ano"], "id_municipio_res": r["id_municipio_res"], "populacao": r["populacao"]})]
    times, counts = {}, {}
    for coll, src, fn in jobs:
        database.drop_collection(coll)
        t0, n = time.time(), 0
        for chunk in rows(src, batch):
            docs = [fn(r) for r in chunk if coll != "populacao" or r["populacao"] is not None]
            if docs:
                database[coll].insert_many(docs, ordered=False)
                n += len(docs)
        for keys in INDEXES[coll]:
            database[coll].create_index(keys)
        times[coll], counts[coll] = time.time() - t0, n
        print(f"{coll}: {n:,} docs em {times[coll]:.1f}s", flush=True)

    bench = ROOT / "benchmarks" / "resultados.csv"
    new = not bench.exists()
    with open(bench, "a", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, BENCH_HEADER)
        if new:
            w.writeheader()
        for coll, secs in times.items():
            w.writerow({"experimento": "E11", "tecnologia": "MongoDB", "consulta": coll, "tempo_s": round(secs, 2),
                        "linhas_resultado": counts[coll], "observacao": "carga",
                        "executado_em": datetime.now().isoformat(timespec="seconds")})

    sizes = []
    for coll in INDEXES:
        s = database.command("collStats", coll)
        sizes.append(("mongodb", coll, s["size"] + s["totalIndexSize"]))
    st = database.command("dbStats")
    sizes.append(("mongodb", "database_total", int(st["dataSize"] + st["indexSize"])))
    tam = ROOT / "reports" / "tamanhos.csv"
    kept = [r for r in csv.reader(open(tam, encoding="utf-8")) if r and r[0] != "mongodb"]
    with open(tam, "w", newline="", encoding="utf-8") as fh:
        csv.writer(fh, lineterminator="\n").writerows(kept + [list(map(str, s)) for s in sizes])
    print(f"dataSize+indexSize: {sizes[-1][2] / 1e6:.1f} MB")
    return times


if __name__ == "__main__":
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
    load(os.environ["MONGO_URI"], os.environ["MONGO_DB"])
