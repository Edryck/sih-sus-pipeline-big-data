import json
import os
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
BAD_UF = {"$nin": [None, "ignorado"]}  # no SQL, uf <> 'ignorado' também descarta uf nula
YEARS = {"$gte": 2021, "$lte": 2025}


def share(field, value):
    return {"$sum": {"$cond": [{"$eq": [field, value]}, "$internacoes", 0]}}


# q01, q02, q03, q05, q07 rodam nos agregados (mesma fonte do Supabase); o resto no recorte
SOURCE = {"q01": "agg_anual_municipio", "q02": "agg_mensal_uf_capitulo", "q03": "agg_mensal_uf_capitulo",
          "q04": "internacoes", "q05": "agg_anual_capitulo_faixa_sexo", "q06": "internacoes",
          "q07": "agg_anual_capitulo_faixa_sexo", "q08": "internacoes", "q09": "internacoes", "q10": "internacoes"}

PIPELINES = {
    "q01": [
        {"$match": {"ano": YEARS, "uf": BAD_UF}},
        {"$lookup": {"from": "populacao", "let": {"a": "$ano", "m": "$id_municipio_res"},
                     "pipeline": [{"$match": {"$expr": {"$and": [{"$eq": ["$ano", "$$a"]}, {"$eq": ["$id_municipio_res", "$$m"]}]}}}],
                     "as": "pop"}},
        {"$unwind": "$pop"},
        {"$group": {"_id": {"uf": "$uf", "ano": "$ano"}, "internacoes": {"$sum": "$internacoes"}, "populacao": {"$sum": "$pop.populacao"}}},
        {"$project": {"_id": 0, "uf": "$_id.uf", "ano": "$_id.ano", "internacoes": 1, "populacao": 1,
                      "taxa_100k": {"$round": [{"$divide": [{"$multiply": ["$internacoes", 100000]}, "$populacao"]}, 1]}}},
        {"$sort": {"ano": 1, "taxa_100k": -1}},
    ],
    "q02": [
        {"$match": {"ano": YEARS}},
        {"$group": {"_id": {"ano": "$ano", "mes": "$mes", "nome_mes": "$nome_mes"}, "internacoes": {"$sum": "$internacoes"}}},
        {"$group": {"_id": {"mes": "$_id.mes", "nome_mes": "$_id.nome_mes"}, "media": {"$avg": "$internacoes"}, "anos": {"$sum": 1}}},
        {"$project": {"_id": 0, "mes": "$_id.mes", "nome_mes": "$_id.nome_mes", "media_internacoes": {"$round": ["$media", 0]}, "anos": 1}},
        {"$sort": {"mes": 1}},
    ],
    "q03": [
        {"$match": {"ano": YEARS, "regiao_residencia": {"$ne": "ignorado"}, "capitulo": {"$ne": "ignorado"}}},
        {"$group": {"_id": {"regiao": "$regiao_residencia", "capitulo": "$capitulo", "descricao": "$descricao"},
                    "internacoes": {"$sum": "$internacoes"}}},
        {"$sort": {"internacoes": -1, "_id.capitulo": 1}},
        {"$group": {"_id": "$_id.regiao", "top": {"$push": {"capitulo": "$_id.capitulo", "descricao": "$_id.descricao", "internacoes": "$internacoes"}}}},
        {"$project": {"top": {"$slice": ["$top", 5]}}},
        {"$unwind": {"path": "$top", "includeArrayIndex": "posicao"}},
        {"$project": {"_id": 0, "regiao": "$_id", "posicao": {"$add": ["$posicao", 1]}, "capitulo": "$top.capitulo",
                      "descricao": "$top.descricao", "internacoes": "$top.internacoes"}},
        {"$sort": {"regiao": 1, "posicao": 1}},
    ],
    "q04": [
        {"$match": {"tempo.ano": YEARS, "hospital.uf": BAD_UF, "cid.capitulo": {"$ne": "ignorado"}}},
        {"$group": {"_id": {"uf": "$hospital.uf", "capitulo": "$cid.capitulo"},
                    "internacoes_com_valor": {"$sum": {"$cond": [{"$eq": [{"$type": "$val_tot"}, "double"]}, 1, 0]}},
                    "nominal": {"$avg": "$val_tot"}, "real": {"$avg": "$val_tot_real"}}},
        {"$project": {"_id": 0, "uf_hospital": "$_id.uf", "capitulo": "$_id.capitulo", "internacoes_com_valor": 1,
                      "valor_medio_nominal": {"$round": ["$nominal", 2]}, "valor_medio_real": {"$round": ["$real", 2]}}},
        {"$sort": {"uf_hospital": 1, "capitulo": 1}},
    ],
    "q05": [
        {"$match": {"ano": YEARS, "sexo": {"$in": ["M", "F"]}}},
        {"$group": {"_id": {"ordem": "$ordem", "faixa": "$faixa", "sexo": "$sexo"}, "internacoes": {"$sum": "$internacoes"},
                    "dias": {"$sum": "$soma_dias_perm"}, "n_dias": {"$sum": "$n_dias_perm"}, "obitos": {"$sum": "$obitos"}}},
        {"$project": {"_id": 0, "ordem": "$_id.ordem", "faixa": "$_id.faixa", "sexo": "$_id.sexo", "internacoes": 1,
                      "permanencia_media_dias": {"$round": [{"$divide": ["$dias", "$n_dias"]}, 2]},
                      "taxa_obito_pct": {"$round": [{"$multiply": [100, {"$divide": ["$obitos", "$internacoes"]}]}, 2]}}},
        {"$sort": {"ordem": 1, "sexo": 1}},
    ],
    "q06": [
        {"$match": {"tempo.ano": YEARS, "residencia.uf": BAD_UF}},
        {"$group": {"_id": {"uf": "$residencia.uf", "ano": "$tempo.ano"},
                    "internacoes_validas": {"$sum": {"$cond": [{"$eq": [{"$type": "$fora_municipio"}, "bool"]}, 1, 0]}},
                    "fora": {"$sum": {"$cond": [{"$eq": ["$fora_municipio", True]}, 1, 0]}}}},
        {"$project": {"_id": 0, "uf": "$_id.uf", "ano": "$_id.ano", "internacoes_validas": 1,
                      "pct_fora_municipio": {"$round": [{"$multiply": [100, {"$divide": ["$fora", "$internacoes_validas"]}]}, 2]}}},
        {"$sort": {"uf": 1, "ano": 1}},
    ],
    "q07": [
        {"$match": {"ano": {"$in": [2021, 2025]}, "capitulo": {"$in": ["I", "X"]}}},
        {"$group": {"_id": {"capitulo": "$capitulo", "descricao": "$descricao"}, "internacoes_2021": share("$ano", 2021),
                    "internacoes_2025": share("$ano", 2025)}},
        {"$project": {"_id": 0, "capitulo": "$_id.capitulo", "descricao": "$_id.descricao", "internacoes_2021": 1, "internacoes_2025": 1,
                      "variacao_pct": {"$cond": [{"$eq": ["$internacoes_2021", 0]}, None,
                                                 {"$round": [{"$multiply": [100, {"$divide": [{"$subtract": ["$internacoes_2025", "$internacoes_2021"]}, "$internacoes_2021"]}]}, 2]}]}}},
        {"$sort": {"capitulo": 1}},
    ],
    "q08": [
        {"$match": {"tempo.ano": YEARS}},
        {"$group": {"_id": {"ano": "$tempo.ano", "carater": "$carater"}, "internacoes": {"$sum": 1}}},
        {"$setWindowFields": {"partitionBy": "$_id.ano", "output": {"total": {"$sum": "$internacoes"}}}},
        {"$project": {"_id": 0, "ano": "$_id.ano", "carater": "$_id.carater", "internacoes": 1,
                      "pct_do_ano": {"$round": [{"$multiply": [100, {"$divide": ["$internacoes", "$total"]}]}, 2]}}},
        {"$sort": {"ano": 1, "internacoes": -1, "carater": 1}},
    ],
    "q09": [
        {"$match": {"tempo.ano": YEARS, "residencia.uf": BAD_UF, "hospital.uf": BAD_UF, "$expr": {"$ne": ["$residencia.uf", "$hospital.uf"]}}},
        {"$group": {"_id": {"r": "$residencia.uf", "h": "$hospital.uf"}, "internacoes": {"$sum": 1}}},
        {"$sort": {"internacoes": -1, "_id.r": 1, "_id.h": 1}},
        {"$limit": 20},
        {"$project": {"_id": 0, "uf_residencia": "$_id.r", "uf_hospital": "$_id.h", "internacoes": 1}},
    ],
    "q10": [
        {"$match": {"tempo.ano": 2025, "hospital.uf": BAD_UF}},
        {"$group": {"_id": {"municipio": "$hospital.municipio", "uf": "$hospital.uf"}, "internacoes": {"$sum": 1},
                    "obitos": {"$sum": {"$cond": [{"$eq": ["$obito", True]}, 1, 0]}}}},
        {"$match": {"internacoes": {"$gte": 1000}}},
        {"$project": {"_id": 0, "municipio": "$_id.municipio", "uf": "$_id.uf", "internacoes": 1, "obitos": 1,
                      "taxa_obito_pct": {"$round": [{"$multiply": [100, {"$divide": ["$obitos", "$internacoes"]}]}, 2]}}},
        {"$sort": {"taxa_obito_pct": -1, "internacoes": -1, "municipio": 1}},
        {"$limit": 50},
    ],
}


def run(db, name: str) -> list[dict]:
    return list(db[SOURCE[name]].aggregate(PIPELINES[name], allowDiskUse=True))


if __name__ == "__main__":
    from dotenv import load_dotenv
    from pymongo import MongoClient

    load_dotenv(HERE.parent / ".env")
    db = MongoClient(os.environ["MONGO_URI"])[os.environ["MONGO_DB"]]
    for name in PIPELINES:
        t0 = time.time()
        out = run(db, name)
        print(f"{name}: {len(out)} linhas em {time.time() - t0:.2f}s", flush=True)
    plan = db.command({"explain": {"aggregate": SOURCE["q01"], "pipeline": PIPELINES["q01"], "cursor": {}}, "verbosity": "executionStats"})
    (HERE / "explain_q01.json").write_text(json.dumps(plan, indent=2, default=str), encoding="utf-8")
    print("IXSCAN" in json.dumps(plan, default=str))
