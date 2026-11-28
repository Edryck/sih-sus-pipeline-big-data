from datetime import date

import pandas as pd

from gold import build_aggregates, build_dims, build_fact_internacao
from test_gold import CAP, _aux

COLS = ["n_aih", "ano_mes", "ano", "munic_res", "munic_mov", "uf_hospital", "cid_capitulo", "faixa_etaria", "sexo",
        "car_int", "obito", "longa_permanencia", "dias_perm", "val_tot", "val_tot_real", "internado_fora_municipio", "cnes",
        "ident", "dt_inter", "dt_saida", "proc_rea"]


def _silver(spark):
    rows = [
        ("1", "2022-01", 2022, "120040", "120040", "AC", CAP, "20-29", "feminino", "01", False, False, 2, 100.0, 120.0, False),
        ("2", "2022-01", 2022, "120040", "999999", "AC", CAP, "20-29", "feminino", "02", True, False, 3, 50.0, 60.0, True),
        ("3", "2022-01", 2022, "ignorado", "120040", "AC", CAP, "80+", "masculino", "ignorado", True, False, 1, None, None, True),
        ("4", "2026-02", 2026, "120040", "120040", "AM", "ignorado", "ignorado", "ignorado", "06", False, False, 4, 10.0, 12.0, False),
        ("5", "2026-02", 2026, "120040", "120040", "AM", "ignorado", "ignorado", "feminino", "99", False, False, 1, 10.0, 12.0, False),
        ("6", "2026-02", 2026, "120040", "120040", "AM", CAP, "20-29", "feminino", "02", True, True, 300, 999.0, 999.0, False),
        ("7", "2026-02", 2026, "999999", "ignorado", "AM", CAP, "20-29", "masculino", "03", False, False, 1, 10.0, 12.0, False),
    ]
    rows = [r + ("123", "1", date(2022, 1, 1), date(2022, 1, 2), "0301") for r in rows]
    return spark.createDataFrame(rows, COLS)


def _build(spark, tmp_path):
    silver = _silver(spark)
    mun, geo = _aux(spark, tmp_path)
    dims = build_dims(silver, mun, geo)
    return silver, dims, build_fact_internacao(silver, dims)


def test_fact_one_row_per_admission(spark, tmp_path):
    _, _, fact = _build(spark, tmp_path)
    fact = fact.toPandas()
    assert len(fact) == 6
    assert fact.obito.sum() == 2
    assert fact.id_internacao.is_unique
    assert set(fact.sexo) == {"M", "F", "I"}
    assert fact.val_tot.isna().sum() == 1
    assert set(fact.id_municipio_hosp) == {120040, -1}


def test_fact_fks_resolve(spark, tmp_path):
    _, dims, fact = _build(spark, tmp_path)
    fact = fact.toPandas()
    dims = {k: v.toPandas() for k, v in dims.items()}
    for col, dim in [("id_tempo", "dim_tempo"), ("id_cid_capitulo", "dim_cid_capitulo"),
                     ("id_faixa_etaria", "dim_faixa_etaria"), ("id_carater", "dim_carater")]:
        assert set(fact[col]) <= set(dims[dim][col]), col
    for col in ["id_municipio_res", "id_municipio_hosp"]:
        assert set(fact[col]) - {-1} <= set(dims["dim_municipio"].id_municipio)
    assert set(fact.id_carater) == {1, 2, 3, 6, -1}


def test_dim_carater_and_tempo(spark, tmp_path):
    _, dims, _ = _build(spark, tmp_path)
    c = dims["dim_carater"].toPandas().set_index("codigo")
    assert len(c) == 7 and c.loc["02", "descricao"] == "urgência" and c.loc["ignorado", "id_carater"] == -1
    t = dims["dim_tempo"].toPandas().set_index("id_tempo")
    assert t.loc[202201, "parcial"] == False and t.loc[202602, "parcial"] == True  # noqa: E712


def test_fora_municipio_null_when_unknown_side(spark, tmp_path):
    _, _, fact = _build(spark, tmp_path)
    f = fact.toPandas().set_index("n_aih")
    assert f.loc["1", "internado_fora_municipio"] == False  # noqa: E712
    assert f.loc["4", "internado_fora_municipio"] == False  # noqa: E712
    assert f.loc[["2", "3", "7"], "internado_fora_municipio"].isna().all()


def test_id_internacao_is_deterministic(spark, tmp_path):
    _, dims, fact = _build(spark, tmp_path)
    again = build_fact_internacao(_silver(spark), dims)
    assert sorted(fact.toPandas().id_internacao) == sorted(again.toPandas().id_internacao)


def test_aggregates_sum_to_fact(spark, tmp_path):
    _, dims, fact = _build(spark, tmp_path)
    pop = spark.createDataFrame([(120040, 2022, 100000)], "id_municipio int, ano int, populacao long")
    aggs = {k: v.toPandas() for k, v in build_aggregates(fact, dims, pop).items()}
    for name, df in aggs.items():
        assert df.internacoes.sum() == 6, name
    m = aggs["agg_anual_municipio"].set_index(["ano", "id_municipio_res"])
    assert m.loc[(2022, 120040), "taxa_100k"] == 2.0
    assert m.loc[(2026, 120040), "taxa_100k"] != m.loc[(2026, 120040), "taxa_100k"]
    assert m.loc[(2022, -1), "uf"] == "ignorado"
    mensal = aggs["agg_mensal_uf_capitulo"]
    assert set(mensal.uf_residencia) == {"AC", "ignorado"} and mensal.fora_municipio.sum() == 0
    assert mensal.obitos.sum() == 2 and mensal.soma_val_tot.sum() == 180.0
    p = aggs["agg_anual_capitulo_faixa_sexo"]
    assert p.taxa_mortalidade.between(0, 1).all()


def test_aggregates_exact_cases(spark, tmp_path):
    base = ("2022-01", 2022, "120040", "120040", "AC", CAP, "20-29", "feminino", "01", False, False, 2, 10.0, 12.0, False)
    rows = [("a%d" % i,) + base for i in range(5)]
    rows[0] = rows[0][:10] + (True,) + rows[0][11:]
    rows[1] = rows[1][:13] + (None, None) + rows[1][15:]
    rows[2] = rows[2][:4] + ("120050",) + rows[2][5:15] + (True,)
    rows = [r + ("123", "1", date(2022, 1, 1), date(2022, 1, 2), "0301") for r in rows]
    silver = spark.createDataFrame(rows, COLS)
    mun = spark.createDataFrame(pd.DataFrame({"cod_municipio_6": ["120040", "120050", "120060"], "nome": ["A", "B", "C"]}))
    _, geo = _aux(spark, tmp_path)
    dims = build_dims(silver, mun, geo)
    aggs = {k: v.toPandas() for k, v in
            build_aggregates(build_fact_internacao(silver, dims), dims,
                             spark.createDataFrame([(120040, 2022, 100000), (120060, 2022, 50000)],
                                                   "id_municipio int, ano int, populacao long")).items()}
    m = aggs["agg_anual_municipio"].set_index("id_municipio_res")
    assert m.loc[120040, "taxa_100k"] == 5.0 and m.loc[120040, "obitos"] == 1
    assert m.loc[120060, "internacoes"] == 0 and m.loc[120060, "taxa_100k"] == 0.0
    mensal = aggs["agg_mensal_uf_capitulo"].iloc[0]
    assert mensal.internacoes == 5 and mensal.n_val_tot_real == 4 and mensal.fora_municipio == 1
