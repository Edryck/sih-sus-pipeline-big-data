import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import pandas as pd
import plotly.express as px
import streamlit as st

import data
from data import Filters, SourceUnavailable

BLUE, ORANGE, GREEN, RED, GREY = "#0173b2", "#de8f05", "#029e73", "#d55e00", "#6b6b6b"
SRC = "Fonte: SIH/SUS – DATASUS; IBGE"
UFS = ("AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO").split()
REGIOES = ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul"]
CAPITULOS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII",
             "XIX", "XX", "XXI", "XXII", "ignorado"]
MESES = [f"{a}-{m:02d}" for a in range(2021, 2027) for m in range(1, 13) if f"{a}-{m:02d}" <= "2026-09"]
SEXO = {"F": "Feminino", "M": "Masculino", "I": "Ignorado"}
LAYOUT = dict(margin=dict(l=10, r=10, t=40, b=10), font=dict(size=13), plot_bgcolor="rgba(0,0,0,0)")

st.set_page_config(page_title="Internações SIH/SUS", layout="wide")


def br(n, dec=0):
    return f"{n:,.{dec}f}".replace(",", "X").replace(".", ",").replace("X", ".")


@st.cache_data(ttl=600, show_spinner=False)
def run(source, name, f):
    return data.query(source, name, f)




@st.cache_resource
def geojson():
    return json.loads((HERE / "municipios.geojson").read_text(encoding="utf-8"))


def fetch(name, f, source):
    # cada bloco trata a própria falha: uma fonte fora do ar não derruba o resto
    try:
        df, secs = run(source, name, f)
    except SourceUnavailable as e:
        st.error(f"Fonte indisponível. {e}")
        return None
    except Exception as e:
        st.error(f"Erro ao consultar {source}: {type(e).__name__}")
        return None
    if df.empty:
        st.info("Sem dados para os filtros escolhidos")
        return None
    return df, secs


def foot(source, secs, extra=""):
    st.caption(f"{source} · {secs * 1000:,.0f} ms · {SRC}{extra}".replace(",", "."))


st.sidebar.header("Filtros")
source = st.sidebar.radio("Fonte de dados", ["Supabase", "MongoDB"])
ini, fim = st.sidebar.select_slider("Período (ano-mês)", options=MESES, value=(MESES[0], MESES[-1]))
ufs = st.sidebar.multiselect("UF de residência", UFS)
regioes = st.sidebar.multiselect("Região de residência", REGIOES)
capitulos = st.sidebar.multiselect("Capítulo CID-10", CAPITULOS)
f = Filters(ini, fim, ufs, regioes, capitulos)

st.title("Internações hospitalares do SUS")
st.caption("SIH/SUS, jan/2021 a set/2026. Os blocos 'mapa' e 'detalhe do recorte' usam dados de 2025.")

tab_geral, tab_analises, tab_desempenho = st.tabs(["Visão geral", "Análises", "Desempenho"])

with tab_geral:
    r = fetch("overview", f, source)
    if r:
        d, secs = r
        row = d.iloc[0]
        c = st.columns(4)
        c[0].metric("Internações", br(row.internacoes))
        c[1].metric("Óbitos", br(row.obitos))
        c[2].metric("Taxa de óbito", f"{br(row.obitos / row.internacoes * 100, 2)}%")
        c[3].metric("Valor médio real", f"R$ {br(row.soma_val_tot_real / row.n_val_tot_real, 2)}" if row.n_val_tot_real else "n/d")
        foot(source, secs, " · valores deflacionados")
    r = fetch("serie_mensal", f, source)
    if r:
        d, secs = r
        d["taxa_obito"] = d.obitos / d.internacoes * 100
        a, b = st.columns(2)
        fig = px.line(d, x="ano_mes", y="internacoes", title="Internações por mês", color_discrete_sequence=[BLUE],
                      labels={"ano_mes": "Mês", "internacoes": "Internações"})
        fig.update_layout(**LAYOUT, yaxis_tickformat=",.0f", separators=",.")
        a.plotly_chart(fig, use_container_width=True)
        fig = px.line(d, x="ano_mes", y="taxa_obito", title="Taxa de óbito por mês (%)", color_discrete_sequence=[ORANGE],
                      labels={"ano_mes": "Mês", "taxa_obito": "Óbitos por 100 internações"})
        fig.update_layout(**LAYOUT, separators=",.")
        b.plotly_chart(fig, use_container_width=True)
        foot(source, secs)

with tab_analises:
    ano = data.mapa_ano(f)
    st.subheader(f"Taxa de internação por município, {ano}")
    st.caption("Ano = fim do período (no máximo 2025). Filtro de capítulo não se aplica a este mapa.")
    r = fetch("mapa_municipios", f, source)
    if r:
        d, secs = r
        d["id"] = d.id_municipio_res.astype(int).astype(str)
        gj = geojson()
        names = {x["properties"]["id"]: x["properties"]["nome"] for x in gj["features"]}
        d["Município"] = d.id.map(names)
        d = d.dropna(subset=["taxa_100k"])
        # choropleth_map desenha em WebGL; o px.choropleth (SVG) travava o navegador com 5,5 mil municípios
        fig = px.choropleth_map(d, geojson=gj, locations="id", featureidkey="properties.id", color="taxa_100k",
                                map_style="white-bg", center={"lat": -15, "lon": -54}, zoom=2.7,
                                # poucos municípios-polo passam de 30 mil; corta no p98 pra não lavar o resto do mapa
                                color_continuous_scale="Blues", range_color=(0, d.taxa_100k.quantile(0.98)), hover_name="Município",
                                hover_data={"id": False, "uf": True, "internacoes": ":,.0f", "taxa_100k": ":,.0f"},
                                labels={"taxa_100k": "Internações por 100 mil hab.", "internacoes": "Internações", "uf": "UF"})
        fig.update_traces(marker_line_width=0)
        fig.update_layout(**LAYOUT, height=560, separators=",.", coloraxis_colorbar_title="por 100 mil hab.")
        st.plotly_chart(fig, use_container_width=True)
        foot(source, secs)

    st.subheader("Capítulos com mais internações")
    r = fetch("capitulos_top", f, source)
    if r:
        d, secs = r
        d = d.sort_values("internacoes")
        fig = px.bar(d, x="internacoes", y="capitulo", orientation="h", text=d.internacoes.map(br),
                     color_discrete_sequence=[BLUE], labels={"internacoes": "Internações", "capitulo": "Capítulo CID-10"})
        fig.update_traces(textposition="outside", cliponaxis=False)
        fig.update_yaxes(type="category")
        fig.update_layout(**LAYOUT, height=420, xaxis_tickformat=",.0f", separators=",.")
        st.plotly_chart(fig, use_container_width=True)
        foot(source, secs, " · 10 maiores")

    st.subheader("Detalhe do recorte (2025)")
    st.caption("O recorte é uma amostra de 2025 (4,39% das internações); o período é limitado a 2025.")
    r = fetch("detalhe_recorte", f, source)
    if r:
        d, secs = r
        d["Sexo"] = d.sexo.map(SEXO)
        fig = px.bar(d, x="faixa", y="internacoes", color="Sexo", barmode="group",
                     color_discrete_map={"Feminino": ORANGE, "Masculino": BLUE, "Ignorado": GREY},
                     labels={"faixa": "Faixa etária (anos)", "internacoes": "Internações no recorte"})
        fig.update_layout(**LAYOUT, yaxis_tickformat=",.0f", separators=",.")
        st.plotly_chart(fig, use_container_width=True)
        t = d.assign(**{"Taxa de óbito (%)": (d.obitos / d.internacoes * 100).round(2),
                        "Permanência média (dias)": (d.soma_dias_perm / d.n_dias_perm).round(1)})
        st.dataframe(t[["faixa", "Sexo", "internacoes", "obitos", "Taxa de óbito (%)", "Permanência média (dias)"]]
                     .rename(columns={"faixa": "Faixa", "internacoes": "Internações", "obitos": "Óbitos"}), hide_index=True)
        foot(source, secs, " · recorte de 2025")

with tab_desempenho:
    path = HERE.parent / "benchmarks" / "resultados.csv"
    if not path.exists():
        st.info("Sem dados de benchmark")
    else:
        b = pd.read_csv(path)
        b["tempo_s"] = pd.to_numeric(b.tempo_s, errors="coerce")
        b = b[b.experimento.isin(["E9", "E10"]) & ~b.observacao.fillna("").str.startswith("fria")].dropna(subset=["tempo_s"])
        g = b.groupby(["consulta", "tecnologia"]).tempo_s.median().reset_index()
        g["tecnologia"] = g.tecnologia.map({"spark_sql": "Spark SQL", "supabase": "Supabase", "mongodb": "MongoDB"})
        fig = px.bar(g, x="consulta", y="tempo_s", color="tecnologia", barmode="group",
                     color_discrete_map={"Spark SQL": GREEN, "Supabase": BLUE, "MongoDB": ORANGE},
                     labels={"consulta": "Consulta", "tempo_s": "Mediana do tempo (s)", "tecnologia": "Tecnologia"},
                     title="Tempo das consultas q01 a q08, execuções quentes (mediana)")
        fig.update_layout(**LAYOUT, separators=",.")
        st.plotly_chart(fig, use_container_width=True)
        st.caption("Fonte: benchmarks do projeto (benchmarks/resultados.csv), experimentos E9 e E10.")
