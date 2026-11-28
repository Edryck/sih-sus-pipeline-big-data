import ftplib
import os
import shutil

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

import coleta
from coleta import (
    RawParser,
    build_metadata,
    dbc_to_parquet,
    download_rd,
    expand_codes,
    extend_population,
    interpolate_population,
    is_complete,
    months_for,
    parse_cnv,
    rd_filename,
    with_retry,
)
from conftest import FIXTURES

FIX_DBC = FIXTURES / "RDAC2201.dbc"


def test_rd_filename():
    assert rd_filename("SP", 2022, 1) == "RDSP2201.dbc"


def test_is_complete_false_when_partial(tmp_path):
    p = tmp_path / "x.dbc"
    p.write_bytes(b"12")
    assert not is_complete(p, 10)
    assert is_complete(p, 2)


def test_is_complete_false_when_missing(tmp_path):
    assert not is_complete(tmp_path / "nope", 10)


def test_with_retry_succeeds_after_failures():
    calls = []

    def f():
        calls.append(1)
        if len(calls) < 3:
            raise OSError("drop")
        return "ok"

    assert with_retry(f, base_delay=0) == "ok"
    assert len(calls) == 3


def test_with_retry_reraises():
    def f():
        raise OSError("down")

    with pytest.raises(OSError):
        with_retry(f, attempts=2, base_delay=0)


def test_parse_cnv_fixture():
    df = parse_cnv(FIXTURES / "sample.cnv")
    assert list(df.columns) == ["codigo", "descricao"]
    assert df.iloc[0]["codigo"] == "A00-B99"
    assert df.iloc[0]["descricao"].startswith("I.   Algumas doenças")
    assert len(df) == 5


def test_expand_codes():
    assert expand_codes("A00-A02,B05") == ["A00", "A01", "A02", "B05"]
    assert expand_codes("A98-B01") == ["A98", "A99", "B00", "B01"]


def test_raw_parser_keeps_impossible_date():
    parser = RawParser.__new__(RawParser)  # construtor real exige uma tabela DBF
    assert parser.parse(None, b"20221399") == "20221399"


def test_dbc_to_parquet_all_strings(tmp_path):
    meta = dbc_to_parquet(FIX_DBC, tmp_path / "o.parquet")
    t = pq.read_table(tmp_path / "o.parquet")
    assert all(pa.types.is_string(f.type) for f in t.schema)
    assert meta["colunas_dbf"] == t.num_columns == 113
    assert meta["linhas"] == t.num_rows == 3977
    assert t.column("DT_INTER")[0].as_py() == "20211227"


class FakeFTP:
    def __init__(self, *a, **k):
        pass

    def login(self):
        pass

    def voidcmd(self, cmd):
        pass

    def size(self, path):
        raise ftplib.error_perm("550 The system cannot find the file specified.")

    def quit(self):
        pass


def test_download_missing_month_marked(monkeypatch, tmp_path):
    monkeypatch.setattr(coleta.ftplib, "FTP", FakeFTP)
    assert download_rd("AC", 2099, 1, tmp_path)["status"] == "ausente_ftp"


class SizeOkFTP(FakeFTP):
    def size(self, path):
        return 100


def test_missing_ftp_file_is_recorded(monkeypatch, tmp_path):
    monkeypatch.setattr(coleta.ftplib, "FTP", SizeOkFTP)
    monkeypatch.setattr(coleta.time, "sleep", lambda s: None)

    def boom(remote, local):
        raise ftplib.error_perm("550 arquivo sumiu")

    monkeypatch.setattr(coleta, "_fetch", boom)
    assert download_rd("AC", 2026, 9, tmp_path)["status"] == "ausente_ftp"


def test_months_for_partial_last_year():
    assert months_for(2026) == list(range(1, 10))
    assert months_for(2025) == list(range(1, 13))


def test_population_2026_repeats_2025():
    df = pd.DataFrame(
        {"cod_municipio_7": ["1", "1"], "ano": [2024, 2025], "populacao": [10, 12], "fonte": ["estimativa"] * 2}
    )
    out = extend_population(df, [2024, 2025, 2026])
    row = out[out["ano"] == 2026].iloc[0]
    assert row["populacao"] == 12 and row["fonte"] == "repetido_2025"


class FlakyFTP(FakeFTP):
    def size(self, path):
        raise ftplib.error_temp("425 Can't open data connection.")


def test_download_probe_error_marked_failed(monkeypatch, tmp_path):
    monkeypatch.setattr(coleta.ftplib, "FTP", FlakyFTP)
    monkeypatch.setattr(coleta.time, "sleep", lambda s: None)
    assert download_rd("AC", 2022, 1, tmp_path)["status"] == "failed"


def test_interpolate_missing_year():
    df = pd.DataFrame(
        {"cod_municipio_7": ["1", "1"], "ano": [2022, 2024], "populacao": [100, 120], "fonte": ["censo", "estimativa"]}
    )
    out = interpolate_population(df, [2022, 2023, 2024])
    row = out[out["ano"] == 2023].iloc[0]
    assert row["populacao"] == 110 and row["fonte"] == "interpolado"
    assert len(out) == 3


def test_metadata_identical_on_rerun(tmp_path):
    dbc_dir = tmp_path / "dbc"
    dbc_dir.mkdir()
    shutil.copy(FIX_DBC, dbc_dir / "RDAC2201.dbc")
    out = tmp_path / "bronze" / "sih_rd" / "ano=2022" / "uf=AC" / "RDAC2201.parquet"
    out.parent.mkdir(parents=True)
    dbc_to_parquet(dbc_dir / "RDAC2201.dbc", out)
    first = build_metadata(dbc_dir, tmp_path / "bronze" / "sih_rd", {})
    second = build_metadata(dbc_dir, tmp_path / "bronze" / "sih_rd", {})
    pd.testing.assert_frame_equal(first, second)
    assert first.iloc[0]["status"] == "ok" and first.iloc[0]["linhas"] == 3977


def test_municipios_keep_capitals_with_code_lists():
    mun = coleta.municipios_from_cnv(parse_cnv(FIXTURES / "sample_munic.cnv"))
    assert "355030" in set(mun["cod_municipio_6"])
    assert mun.set_index("cod_municipio_6").loc["355030", "nome"] == "SAO PAULO"
    assert "110001" in set(mun["cod_municipio_6"])


def test_failed_reconversion_drops_stale_parquet(monkeypatch, tmp_path):
    monkeypatch.setattr(coleta, "DBC_DIR", tmp_path / "dbc")
    monkeypatch.setattr(coleta, "RD_DIR", tmp_path / "rd")
    out = coleta._parquet_path("RDAC2201.dbc")
    out.parent.mkdir(parents=True)
    out.write_bytes(b"antigo")
    os.utime(out, (0, 0))
    (tmp_path / "dbc").mkdir()
    (tmp_path / "dbc" / "RDAC2201.dbc").write_bytes(b"corrompido")
    with pytest.raises(Exception):
        coleta._convert("RDAC2201.dbc")
    assert not out.exists()
