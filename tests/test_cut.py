import importlib.util
from pathlib import Path

# carrega pelo caminho: pôr spark/ no sys.path faz "import gold" pegar spark/gold.py nos outros testes
_spec = importlib.util.spec_from_file_location("spark_cut", Path(__file__).resolve().parents[1] / "spark" / "cut.py")
_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_mod)
make_cut = _mod.make_cut


def _fact(spark):
    ufs, months = ["AC", "AM", "SP", "ignorado", "MG"], [202501, 202502, 202503, 202504, 202505, 202506]
    rows = [(i, 2025, ufs[i % 5], months[(i // 5) % 6]) for i in range(900)]
    rows += [(900 + i, 2024, "AC", 202412) for i in range(100)]
    return spark.createDataFrame(rows, "id_internacao long, ano int, uf_hospital string, id_tempo int")


def test_cut_is_deterministic_and_stratified(spark):
    fact = _fact(spark)
    a = {r[0] for r in make_cut(fact, 0.5).select("id_internacao").collect()}
    b = {r[0] for r in make_cut(fact.repartition(7), 0.5).select("id_internacao").collect()}
    assert a == b and 0 < len(a) < 900
    out = make_cut(fact, 0.5)
    assert out.filter("ano != 2025").count() == 0
    want = {(r[0], r[1]) for r in fact.filter("ano = 2025").select("uf_hospital", "id_tempo").collect()}
    got = {(r[0], r[1]) for r in out.select("uf_hospital", "id_tempo").collect()}
    assert got == want
