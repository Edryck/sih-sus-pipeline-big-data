import time
from dataclasses import dataclass
from typing import Literal

import pandas as pd
import streamlit as st

ANO_RECORTE = 2025
FAIXAS = ["0-4", "5-9", "10-14", "15-19", "20-29", "30-39", "40-49", "50-59", "60-69", "70-79", "80+", "ignorado"]


class SourceUnavailable(Exception):
    pass


@dataclass(frozen=True)
class Filters:
    ano_mes_ini: str
    ano_mes_fim: str
    ufs: list[str]
    regioes: list[str]
    capitulos: list[str]


def mapa_ano(f: Filters) -> int:
    return min(int(f.ano_mes_fim[:4]), ANO_RECORTE)


def recorte_meses(f: Filters) -> tuple[int, int] | None:
    # o recorte só tem 2025; fora disso não há o que mostrar
    ini, fim = f.ano_mes_ini, f.ano_mes_fim
    if ini[:4] > str(ANO_RECORTE) or fim[:4] < str(ANO_RECORTE):
        return None
    m_ini = int(ini[5:]) if ini[:4] == str(ANO_RECORTE) else 1
    m_fim = int(fim[5:]) if fim[:4] == str(ANO_RECORTE) else 12
    return m_ini, m_fim


@st.cache_resource(show_spinner=False)
def get_conn(source: str):
    try:
        if source == "Supabase":
            import psycopg

            return psycopg.connect(st.secrets["supabase"]["url"], autocommit=True, connect_timeout=10, prepare_threshold=None)
        from pymongo import MongoClient

        client = MongoClient(st.secrets["mongo"]["uri"], serverSelectionTimeoutMS=8000)
        client.admin.command("ping")
        return client[st.secrets["mongo"]["db"]]
    except Exception as e:
        raise SourceUnavailable(f"{source}: {type(e).__name__}") from e


# ---------- SQL ----------

def _agg_where(f: Filters) -> tuple[str, dict]:
    sql = ("WHERE ano_mes BETWEEN %(ini)s AND %(fim)s"
           " AND (cardinality(%(ufs)s::text[])=0 OR uf_residencia = ANY(%(ufs)s::text[]))"
           " AND (cardinality(%(regioes)s::text[])=0 OR regiao_residencia = ANY(%(regioes)s::text[]))"
           " AND (cardinality(%(caps)s::text[])=0 OR capitulo = ANY(%(caps)s::text[]))")
    return sql, {"ini": f.ano_mes_ini, "fim": f.ano_mes_fim, "ufs": f.ufs, "regioes": f.regioes, "caps": f.capitulos}


def sql_overview(f: Filters) -> tuple[str, dict]:
    w, p = _agg_where(f)
    return ("SELECT SUM(internacoes) AS internacoes, SUM(obitos) AS obitos, SUM(soma_val_tot_real) AS soma_val_tot_real,"
            f" SUM(n_val_tot_real) AS n_val_tot_real FROM dw.agg_mensal_uf_capitulo {w}"), p


def sql_serie_mensal(f: Filters) -> tuple[str, dict]:
    w, p = _agg_where(f)
    return (f"SELECT ano_mes, SUM(internacoes) AS internacoes, SUM(obitos) AS obitos FROM dw.agg_mensal_uf_capitulo {w}"
            " GROUP BY ano_mes ORDER BY ano_mes"), p


def sql_capitulos_top(f: Filters) -> tuple[str, dict]:
    w, p = _agg_where(f)
    return (f"SELECT capitulo, SUM(internacoes) AS internacoes, SUM(obitos) AS obitos FROM dw.agg_mensal_uf_capitulo {w}"
            " GROUP BY capitulo"), p


def sql_mapa_municipios(f: Filters) -> tuple[str, dict]:
    sql = ("SELECT id_municipio_res, uf, internacoes, obitos, populacao FROM dw.agg_anual_municipio WHERE ano = %(ano)s"
           " AND (cardinality(%(ufs)s::text[])=0 OR uf = ANY(%(ufs)s::text[]))"
           " AND (cardinality(%(regioes)s::text[])=0 OR regiao = ANY(%(regioes)s::text[]))")
    return sql, {"ano": mapa_ano(f), "ufs": f.ufs, "regioes": f.regioes}


def sql_detalhe_recorte(f: Filters) -> tuple[str, dict]:
    meses = recorte_meses(f) or (1, 0)
    sql = ("SELECT fx.faixa, COALESCE(fi.sexo, 'I') AS sexo, COUNT(*) AS internacoes,"
           " SUM(CASE WHEN fi.obito THEN 1 ELSE 0 END) AS obitos, SUM(fi.dias_perm) AS soma_dias_perm, COUNT(fi.dias_perm) AS n_dias_perm"
           " FROM dw.fato_internacao fi JOIN dw.dim_tempo t ON t.id_tempo = fi.id_tempo"
           " JOIN dw.dim_municipio m ON m.id_municipio = fi.id_municipio_res"
           " JOIN dw.dim_cid_capitulo c ON c.id_cid_capitulo = fi.id_cid_capitulo"
           " JOIN dw.dim_faixa_etaria fx ON fx.id_faixa_etaria = fi.id_faixa_etaria"
           " WHERE t.ano = %(ano)s AND t.mes BETWEEN %(m_ini)s AND %(m_fim)s"
           " AND (cardinality(%(ufs)s::text[])=0 OR m.uf = ANY(%(ufs)s::text[]))"
           " AND (cardinality(%(regioes)s::text[])=0 OR m.regiao = ANY(%(regioes)s::text[]))"
           " AND (cardinality(%(caps)s::text[])=0 OR c.capitulo = ANY(%(caps)s::text[]))"
           " GROUP BY fx.faixa, COALESCE(fi.sexo, 'I')")
    return sql, {"ano": ANO_RECORTE, "m_ini": meses[0], "m_fim": meses[1], "ufs": f.ufs, "regioes": f.regioes, "caps": f.capitulos}


# ---------- MongoDB ----------

def _agg_match(f: Filters) -> dict:
    m = {"ano_mes": {"$gte": f.ano_mes_ini, "$lte": f.ano_mes_fim}}
    for field, vals in (("uf_residencia", f.ufs), ("regiao_residencia", f.regioes), ("capitulo", f.capitulos)):
        if vals:
            m[field] = {"$in": list(vals)}
    return m


def _sums(*fields: str) -> dict:
    return {f: {"$sum": f"${f}"} for f in fields}


def mongo_overview(f: Filters) -> list[dict]:
    return [{"$match": _agg_match(f)},
            {"$group": {"_id": None, **_sums("internacoes", "obitos", "soma_val_tot_real", "n_val_tot_real")}}]


def mongo_serie_mensal(f: Filters) -> list[dict]:
    return [{"$match": _agg_match(f)}, {"$group": {"_id": "$ano_mes", **_sums("internacoes", "obitos")}},
            {"$sort": {"_id": 1}}]


def mongo_capitulos_top(f: Filters) -> list[dict]:
    return [{"$match": _agg_match(f)}, {"$group": {"_id": "$capitulo", **_sums("internacoes", "obitos")}}]


def mongo_mapa_municipios(f: Filters) -> list[dict]:
    m = {"ano": mapa_ano(f)}
    if f.ufs:
        m["uf"] = {"$in": list(f.ufs)}
    if f.regioes:
        m["regiao"] = {"$in": list(f.regioes)}
    return [{"$match": m},
            {"$lookup": {"from": "populacao", "let": {"a": "$ano", "i": "$id_municipio_res"},
                         "pipeline": [{"$match": {"$expr": {"$and": [{"$eq": ["$ano", "$$a"]}, {"$eq": ["$id_municipio_res", "$$i"]}]}}}],
                         "as": "pop"}},
            {"$project": {"_id": 0, "id_municipio_res": 1, "uf": 1, "internacoes": 1, "obitos": 1,
                          "populacao": {"$first": "$pop.populacao"}}}]


def mongo_detalhe_recorte(f: Filters) -> list[dict]:
    meses = recorte_meses(f) or (1, 0)
    m = {"tempo.ano": ANO_RECORTE, "tempo.mes": {"$gte": meses[0], "$lte": meses[1]}}
    for field, vals in (("residencia.uf", f.ufs), ("residencia.regiao", f.regioes), ("cid.capitulo", f.capitulos)):
        if vals:
            m[field] = {"$in": list(vals)}
    return [{"$match": m},
            {"$group": {"_id": {"faixa": "$paciente.faixa", "sexo": {"$ifNull": ["$paciente.sexo", "I"]}},
                        "internacoes": {"$sum": 1}, "obitos": {"$sum": {"$cond": ["$obito", 1, 0]}},
                        "soma_dias_perm": {"$sum": "$dias_perm"},
                        "n_dias_perm": {"$sum": {"$cond": [{"$ne": [{"$type": "$dias_perm"}, "null"]}, 1, 0]}}}}]


SQL = {"overview": sql_overview, "serie_mensal": sql_serie_mensal, "capitulos_top": sql_capitulos_top,
       "mapa_municipios": sql_mapa_municipios, "detalhe_recorte": sql_detalhe_recorte}
MONGO = {"overview": ("agg_mensal_uf_capitulo", mongo_overview), "serie_mensal": ("agg_mensal_uf_capitulo", mongo_serie_mensal),
         "capitulos_top": ("agg_mensal_uf_capitulo", mongo_capitulos_top), "mapa_municipios": ("agg_anual_municipio", mongo_mapa_municipios),
         "detalhe_recorte": ("internacoes", mongo_detalhe_recorte)}


def _run_sql(name: str, f: Filters) -> pd.DataFrame:
    sql, params = SQL[name](f)
    with get_conn("Supabase").cursor() as cur:
        cur.execute(sql, params)
        cols = [c.name for c in cur.description]
        return pd.DataFrame(cur.fetchall(), columns=cols)


def _run_mongo(name: str, f: Filters) -> pd.DataFrame:
    coll, build = MONGO[name]
    docs = list(get_conn("MongoDB")[coll].aggregate(build(f)))
    df = pd.DataFrame(docs)
    if "_id" in df:
        if name in ("serie_mensal", "capitulos_top"):
            df = df.rename(columns={"_id": "ano_mes" if name == "serie_mensal" else "capitulo"})
        elif name == "detalhe_recorte":
            df = pd.concat([pd.DataFrame(list(df.pop("_id"))), df], axis=1)
        else:
            df = df.drop(columns="_id")
    return df


def _normalize(name: str, df: pd.DataFrame) -> pd.DataFrame:
    if name == "overview":
        if df.empty or not df["internacoes"].iloc[0]:
            return pd.DataFrame()
        return df.astype(float)
    if df.empty:
        return df
    num = [c for c in df.columns if c not in ("ano_mes", "capitulo", "faixa", "sexo", "uf")]
    df[num] = df[num].astype(float)
    if name == "serie_mensal":
        return df.sort_values("ano_mes").reset_index(drop=True)
    if name == "capitulos_top":
        return df.sort_values(["internacoes", "capitulo"], ascending=[False, True]).head(10).reset_index(drop=True)
    if name == "mapa_municipios":
        df["taxa_100k"] = df["internacoes"] / df["populacao"] * 1e5
        return df.sort_values("id_municipio_res").reset_index(drop=True)
    df["ordem"] = df["faixa"].map({k: i for i, k in enumerate(FAIXAS)})
    return df.sort_values(["ordem", "sexo"]).drop(columns="ordem").reset_index(drop=True)


def query(source: Literal["Supabase", "MongoDB"], name: str, f: Filters) -> tuple[pd.DataFrame, float]:
    import psycopg
    import pymongo.errors

    run = _run_sql if source == "Supabase" else _run_mongo
    t0 = time.perf_counter()
    try:
        try:
            df = run(name, f)
        except (psycopg.OperationalError, psycopg.InterfaceError, pymongo.errors.AutoReconnect):
            # conexão cacheada pode ter morrido; limpa e tenta uma vez
            getattr(get_conn, "clear", lambda: None)()
            df = run(name, f)
    except SourceUnavailable:
        raise
    except (psycopg.OperationalError, psycopg.InterfaceError, pymongo.errors.PyMongoError) as e:
        raise SourceUnavailable(f"{source}: {type(e).__name__}") from e
    return _normalize(name, df), time.perf_counter() - t0
