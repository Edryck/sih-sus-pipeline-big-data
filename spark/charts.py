from pathlib import Path

import geopandas as gpd
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import plotly.graph_objects as go
import seaborn as sns

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "warehouse" / "resultados"
GOLD = ROOT / "data" / "gold_export"
OUT = ROOT / "reports" / "figuras"
SRC = "Fonte: SIH/SUS – DATASUS; IBGE"
SRC_BENCH = "Fonte: benchmarks do projeto (resultados.csv)"
PAL = sns.color_palette("colorblind")
BLUE, ORANGE, GREEN, RED, PURPLE, GREY = PAL[0], PAL[1], PAL[2], PAL[3], PAL[4], "#6b6b6b"

sns.set_theme(style="whitegrid", palette="colorblind")
plt.rcParams.update({"axes.grid.axis": "y", "axes.titleweight": "bold", "axes.titlesize": 12.5, "axes.titlelocation": "left"})


def br(n, dec=0):
    return f"{n:,.{dec}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def save(fig, name, src=SRC, note=None):
    bottom = 0.05
    if note:
        fig.text(0.01, 0.045, note, fontsize=8, color=GREY, ha="left", va="bottom")
        bottom = 0.12
    fig.text(0.01, 0.008, src, fontsize=8, color=GREY, ha="left", va="bottom")
    fig.tight_layout(rect=(0, bottom, 1, 1))
    fig.savefig(OUT / f"{name}.png", dpi=150, bbox_inches="tight", facecolor="white")
    plt.close(fig)


def title(fig, text):
    fig.suptitle(text, x=0.01, y=0.995, ha="left", fontsize=13, fontweight="bold")


# ---------- analíticos ----------

def chart_taxa_uf():
    q = pd.read_csv(RES / "q01.csv")
    q = q[q.ano.between(2021, 2025)]
    p = q.pivot(index="uf", columns="ano", values="taxa_100k")
    p = p.sort_values(2025, ascending=False)
    t = q.groupby("ano")[["internacoes", "populacao"]].sum()
    nat = t.internacoes / t.populacao * 1e5
    top, low = p.index[0], p.index[-1]
    fig, ax = plt.subplots(figsize=(8, 9))
    sns.heatmap(p, annot=p.map(br), fmt="", cmap="Blues", cbar_kws={"label": "internações por 100 mil hab."}, ax=ax, linewidths=0.5, annot_kws={"size": 8})
    ax.tick_params(axis="y", rotation=0)
    ax.collections[0].colorbar.ax.yaxis.set_major_formatter(lambda v, _: br(v))
    ax.set_xlabel("Ano")
    ax.set_ylabel("UF de residência (ordenadas pela taxa de 2025)")
    title(fig, f"{top} tem a maior taxa em 2025 ({br(p.loc[top, 2025])}) e {low} a menor ({br(p.loc[low, 2025])});\n"
               f"Brasil: {br(nat[2021])} em 2021 para {br(nat[2025])} por 100 mil em 2025")
    save(fig, "200_taxa_anual_uf")


def monthly():
    m = pd.read_parquet(GOLD / "agg_mensal_uf_capitulo")
    s = m.groupby("ano_mes").internacoes.sum().sort_index()
    s.index = pd.to_datetime(s.index + "-01")
    return s, s.rolling(12).mean()


def chart_serie_mensal():
    s, ma = monthly()
    full = s[s.index < "2026-01-01"]
    peak = full.idxmax()
    ini = full[full.index.year == 2021].mean()
    fim = full[full.index.year == 2025].mean()
    ttl = (f"Internações mensais: média de {br(ini / 1e3)} mil em 2021 para {br(fim / 1e3)} mil em 2025 "
           f"({(fim / ini - 1) * 100:+.0f}%)")
    ano = "2026 (parcial)"

    fig, ax = plt.subplots(figsize=(11, 5.2))
    ax.axvspan(pd.Timestamp("2026-01-01"), s.index[-1] + pd.Timedelta("20D"), color="#e6e6e6", zorder=0)
    ax.text(pd.Timestamp("2026-05-15"), s.max() * 0.08, "2026\n(parcial)", ha="center", va="bottom", fontsize=9, color=GREY)
    ax.plot(s.index, s.values, color=BLUE, lw=1.4, alpha=0.55, label="Internações no mês")
    ax.plot(ma.index, ma.values, color=ORANGE, lw=2.4, label="Média móvel de 12 meses")
    ax.annotate(f"pico {peak:%m/%Y}: {br(full.max() / 1e3)} mil", (peak, full.max()), xytext=(-70, 12),
                textcoords="offset points", fontsize=9, color="#333", arrowprops=dict(arrowstyle="-", color=GREY))
    ax.set_ylim(0, s.max() * 1.1)
    ax.yaxis.set_major_formatter(lambda v, _: br(v / 1e3))
    ax.set_ylabel("Internações por mês (milhares)")
    ax.set_xlabel("Mês de competência")
    ax.legend(loc="lower left", frameon=False)
    title(fig, ttl)
    save(fig, "201_serie_mensal")

    f = go.Figure()
    f.add_vrect(x0="2026-01-01", x1=str(s.index[-1].date()), fillcolor="#bbbbbb", opacity=0.25, line_width=0,
                annotation_text=ano, annotation_position="top left")
    f.add_scatter(x=s.index, y=s.values, name="Internações no mês", line=dict(color="#0072B2", width=1.5),
                  hovertemplate="%{x|%m/%Y}: %{y:,.0f}<extra>mês</extra>")
    f.add_scatter(x=ma.index, y=ma.values, name="Média móvel 12 meses", line=dict(color="#E69F00", width=3),
                  hovertemplate="%{x|%m/%Y}: %{y:,.0f}<extra>média 12m</extra>")
    f.update_layout(title=dict(text=ttl, x=0.01), template="plotly_white", hovermode="x unified",
                    yaxis=dict(title="Internações por mês", rangemode="tozero"), xaxis_title="Mês de competência",
                    legend=dict(orientation="h", y=-0.2),
                    annotations=[dict(text=SRC, xref="paper", yref="paper", x=0, y=-0.3, showarrow=False, font=dict(size=10, color="#666"))])
    f.write_html(OUT / "202_serie_mensal.html", include_plotlyjs="cdn")


def chart_mapa_municipio():
    a = pd.read_parquet(GOLD / "agg_anual_municipio")
    a = a[(a.ano == 2025) & (a.id_municipio_res > 0)].dropna(subset=["taxa_100k"])
    g = gpd.read_file(ROOT / "data" / "bronze" / "geo" / "municipio.gpkg")
    g["id6"] = (g.code_muni // 10).astype(int)
    uf = gpd.read_file(ROOT / "data" / "bronze" / "geo" / "uf.gpkg")
    g = g.merge(a[["id_municipio_res", "taxa_100k", "regiao"]], left_on="id6", right_on="id_municipio_res", how="left")
    med = a.taxa_100k.median()
    reg = a.groupby("regiao").taxa_100k.median().sort_values()
    bins = a.taxa_100k.quantile([0.2, 0.4, 0.6, 0.8]).values
    g["classe"] = np.where(g.taxa_100k.isna(), -1, np.digitize(g.taxa_100k, bins))
    cmap = sns.color_palette("YlOrBr", 5)
    fig, ax = plt.subplots(figsize=(8, 6.8))
    g[g.classe < 0].plot(ax=ax, color="#d0d0d0", lw=0)
    for c in range(5):
        g[g.classe == c].plot(ax=ax, color=cmap[c], lw=0)
    uf.boundary.plot(ax=ax, color="#444", lw=0.4)
    ax.set_axis_off()
    labels = [f"até {br(bins[0])}"] + [f"{br(bins[i])} a {br(bins[i + 1])}" for i in range(3)] + [f"acima de {br(bins[3])}"]
    ax.legend([plt.Rectangle((0, 0), 1, 1, color=c) for c in cmap], labels, title="Internações por 100 mil hab. (quintis)",
              loc="lower left", bbox_to_anchor=(0.0, 0.0), frameon=False, fontsize=8, title_fontsize=9)
    title(fig, f"Taxa municipal em 2025: mediana de {br(med)} por 100 mil; região {reg.index[-1]} tem a maior\n"
               f"mediana ({br(reg.iloc[-1])}) e {reg.index[0]} a menor ({br(reg.iloc[0])})")
    save(fig, "203_mapa_taxa_municipio_2025")


def chart_pandemia():
    q = pd.read_csv(RES / "q07.csv").set_index("capitulo")
    fig, ax = plt.subplots(figsize=(8, 5))
    w = 0.35
    x = np.arange(len(q))
    ax.bar(x - w / 2, q.internacoes_2021 / 1e3, w, color=BLUE, label="2021")
    ax.bar(x + w / 2, q.internacoes_2025 / 1e3, w, color=ORANGE, label="2025")
    for i, (c, r) in enumerate(q.iterrows()):
        ax.text(i - w / 2, r.internacoes_2021 / 1e3, br(r.internacoes_2021 / 1e3), ha="center", va="bottom", fontsize=9)
        ax.text(i + w / 2, r.internacoes_2025 / 1e3, br(r.internacoes_2025 / 1e3), ha="center", va="bottom", fontsize=9)
    ax.set_xticks(x, [f"Cap. {c}\n{r.descricao}".replace("Algumas doenças infecciosas e parasitárias", "Infecciosas e parasitárias").replace("Doenças do aparelho respiratório", "Aparelho respiratório") for c, r in q.iterrows()])
    ax.set_ylabel("Internações (milhares)")
    ax.yaxis.set_major_formatter(lambda v, _: br(v))
    ax.set_ylim(0, q[["internacoes_2021", "internacoes_2025"]].max().max() / 1e3 * 1.15)
    ax.legend(frameon=False)
    i, x_ = q.loc["I"], q.loc["X"]
    title(fig, f"Infecciosas (cap. I) caíram {br(abs(i.variacao_pct), 0)}% e respiratórias (cap. X)\n"
               f"subiram {br(x_.variacao_pct, 0)}% de 2021 a 2025")
    save(fig, "204_pandemia_cap_i_x")


def chart_carater():
    q = pd.read_csv(RES / "q08.csv")
    q = q[q.carater.isin(["urgência", "eletivo"]) & q.ano.between(2021, 2025)]
    fig, ax = plt.subplots(figsize=(8, 5))
    for c, col, lab in [("urgência", RED, "Urgência"), ("eletivo", BLUE, "Eletivo")]:
        d = q[q.carater == c]
        ax.plot(d.ano, d.pct_do_ano, marker="o", color=col, lw=2.4, ms=7, label=lab)
        for _, r in d.iterrows():
            ax.annotate(f"{br(r.pct_do_ano, 1)}%", (r.ano, r.pct_do_ano), xytext=(0, 9), textcoords="offset points", ha="center", fontsize=9)
    ax.set_xticks(range(2021, 2026))
    ax.set_ylim(0, 95)
    ax.set_ylabel("% das internações do ano")
    ax.set_xlabel("Ano")
    ax.legend(frameon=False, loc="center right")
    u = q[q.carater == "urgência"].set_index("ano").pct_do_ano
    e = q[q.carater == "eletivo"].set_index("ano").pct_do_ano
    title(fig, f"Eletivas passaram de {br(e[2021], 1)}% para {br(e[2025], 1)}% das internações (2021–2025);\n"
               f"urgência caiu de {br(u[2021], 1)}% para {br(u[2025], 1)}%")
    save(fig, "205_eletivas_urgencia")


def chart_fluxo():
    q = pd.read_csv(RES / "q09.csv").sort_values("internacoes").tail(15)
    tot = pd.read_csv(RES / "q09.csv").internacoes.sum()
    fig, ax = plt.subplots(figsize=(8, 6))
    lab = q.uf_residencia + " → " + q.uf_hospital
    ax.barh(lab, q.internacoes / 1e3, color=BLUE)
    for y, v in enumerate(q.internacoes / 1e3):
        ax.text(v, y, " " + br(v, 1), va="center", fontsize=9)
    ax.set_xlabel("Internações (milhares), UF de residência → UF do hospital")
    ax.set_xlim(0, q.internacoes.max() / 1e3 * 1.12)
    ax.grid(axis="x")
    ax.grid(axis="y", visible=False)
    top = q.iloc[-1]
    second = q.iloc[-2]
    title(fig, f"Fluxo entre UFs: {top.uf_residencia} → {top.uf_hospital} lidera com {br(top.internacoes / 1e3)} mil internações,\n"
               f"{top.internacoes / second.internacoes:.1f}x o segundo par ({second.uf_residencia} → {second.uf_hospital})".replace(".", ","))
    save(fig, "206_fluxo_residencia_hospital")


# ---------- desempenho ----------

def bench():
    d = pd.read_csv(ROOT / "benchmarks" / "resultados.csv")
    d["t"] = pd.to_numeric(d.tempo_s, errors="coerce")
    quente = d[~d.observacao.fillna("").str.contains("fria")]
    return d, quente


def med(df, **kw):
    for k, v in kw.items():
        df = df[df[k] == v]
    return df.t.median()


def chart_e1(d, q):
    e = q[q.experimento == "E1"]
    labels = {"pandas": "pandas (1 máquina, 6 GB)", "pyspark_local": "PySpark local", "pyspark_yarn": "PySpark YARN (4 exec.)"}
    fig, ax = plt.subplots(figsize=(8.5, 5.5))
    for (tech, col) in zip(labels, [ORANGE, GREEN, BLUE]):
        g = e[e.tecnologia == tech].groupby("fracao_dados").t.median()
        ax.plot(g.index * 100, g.values, marker="o", color=col, lw=2.2, label=labels[tech])
    fail = d[(d.experimento == "E1") & (d.tempo_s == "falha_memoria")]
    p50 = e[e.tecnologia == "pandas"].groupby("fracao_dados").t.median()
    if len(fail):
        ax.scatter([100], [p50.iloc[-1] * 2.3], marker="X", s=110, color=RED, zorder=5)
        ax.annotate("pandas: falha de memória a 100%\n(sem medida; posição ilustrativa)", (100, p50.iloc[-1] * 2.3), xytext=(-20, 28),
                    textcoords="offset points", ha="right", fontsize=9, color=RED, arrowprops=dict(arrowstyle="-", color=RED))
    ax.set_yscale("log")
    ax.set_ylim(top=p50.iloc[-1] * 8)
    ax.set_xticks([10, 25, 50, 100])
    ax.set_xlabel("Fração dos dados processada (%)")
    ax.set_ylabel("Tempo mediano (s, escala log)")
    ax.legend(frameon=False, loc="lower right")
    sl = e[(e.tecnologia == "pyspark_local") & (e.fracao_dados == 0.5)].t.median()
    title(fig, f"Em 50% dos dados o pandas leva {br(p50.iloc[-1], 1)} s contra {br(sl, 1)} s do Spark local\ne falha por memória a 100%")
    save(fig, "220_e1_tempo_fracao", SRC_BENCH)


def chart_e2(q):
    e = q[q.experimento == "E2"].groupby("executores").t.median()
    e.index = e.index.astype(int)
    sp = e.loc[1] / e
    fig, ax = plt.subplots(figsize=(7, 5))
    ax.plot(sp.index, sp.values, marker="o", color=BLUE, lw=2.4, label="Speedup medido")
    ax.plot(sp.index, sp.index, ls="--", color=GREY, label="Ideal (linear)")
    for n, v in sp.items():
        ax.annotate(f"{br(v, 2)}x\n({br(e[n], 1)} s)", (n, v), xytext=(8, -26), textcoords="offset points", fontsize=9)
    ax.set_xticks(sp.index)
    ax.set_xlabel("Executores (YARN)")
    ax.set_ylabel("Speedup (x vs. 1 executor)")
    ax.set_ylim(0.5, 4.4)
    ax.legend(frameon=False, loc="upper left")
    title(fig, f"Com 4 executores o speedup é {br(sp.loc[4], 2)}x (ideal: 4x),\neficiência de {br(sp.loc[4] / 4 * 100, 0)}%")
    save(fig, "221_e2_speedup", SRC_BENCH)


def chart_e4(q):
    e = q[q.experimento == "E4"].groupby("formato").agg(t=("t", "median"), disco=("disco_mb", "median"))
    e = e.loc[["csv", "parquet", "parquet_uf"]]
    nome = ["CSV", "Parquet", "Parquet particionado\npor UF"]
    cols = [ORANGE, BLUE, GREEN]
    fig, axs = plt.subplots(1, 2, figsize=(10, 5))
    for ax, col, ylab in [(axs[0], "disco", "Espaço em disco (GB)"), (axs[1], "t", "Tempo do filtro UF = SP (s, mediana)")]:
        v = e[col] / (1000 if col == "disco" else 1)
        ax.bar(nome, v, color=cols)
        for i, x in enumerate(v):
            ax.text(i, x, br(x, 1), ha="center", va="bottom", fontsize=10)
        ax.set_ylabel(ylab)
        ax.set_ylim(0, v.max() * 1.12)
        ax.grid(axis="x", visible=False)
    title(fig, f"Parquet ocupa {br(e.disco['csv'] / e.disco['parquet'], 1)}x menos disco que o CSV e filtra "
               f"{br(e.t['csv'] / e.t['parquet_uf'], 0)}x mais rápido\n(com partição por UF)")
    save(fig, "222_e4_formato", SRC_BENCH)


def chart_e5(q):
    e = q[q.experimento == "E5"].groupby(["consulta", "formato"]).t.median().unstack()
    fig, ax = plt.subplots(figsize=(7.5, 5))
    x = np.arange(len(e))
    w = 0.36
    ax.bar(x - w / 2, e.silver, w, color=ORANGE, label="Silver")
    ax.bar(x + w / 2, e.gold, w, color=BLUE, label="Gold")
    for i, (a, b) in enumerate(zip(e.silver, e.gold)):
        ax.text(i - w / 2, a, br(a, 1), ha="center", va="bottom", fontsize=9)
        ax.text(i + w / 2, b, br(b, 1), ha="center", va="bottom", fontsize=9)
    ax.set_xticks(x, [c.upper() for c in e.index])
    ax.set_ylabel("Tempo mediano (s)")
    ax.set_xlabel("Consulta analítica")
    ax.set_ylim(0, e.silver.max() * 1.12)
    ax.legend(frameon=False)
    r = e.silver / e.gold
    title(fig, f"A Gold é de {br(r.min(), 1)}x a {br(r.max(), 1)}x mais rápida que a Silver\n(maior ganho em {r.idxmax().upper()})")
    save(fig, "223_e5_silver_gold", SRC_BENCH)


def chart_e9_e10(q):
    sp = q[(q.experimento == "E9") & (q.tecnologia == "spark_sql")].groupby("consulta").t.median()
    e10 = q[(q.experimento == "E10") & q.latencia_rede_ms.notna() & q.tempo_servidor_ms.notna()]
    g = e10.groupby(["tecnologia", "consulta"]).agg(t=("t", "median"), rede=("latencia_rede_ms", "median"), srv=("tempo_servidor_ms", "median"))
    qs = sorted(sp.index)
    x = np.arange(len(qs))
    w = 0.27
    fig, axs = plt.subplots(1, 3, figsize=(15, 5), sharex=True)
    series = [("Spark SQL (E9)", ORANGE, sp.reindex(qs).values, None), ("Supabase", BLUE, g.loc["supabase"].reindex(qs).t.values, "supabase"),
              ("MongoDB", GREEN, g.loc["mongodb"].reindex(qs).t.values, "mongodb")]
    for ax, key, lab in [(axs[0], "t", "Tempo total (s, escala log)"), (axs[1], "rede", "Latência de rede (ms)"),
                         (axs[2], "srv", "Tempo no servidor (ms, escala log)")]:
        for i, (nome, col, tot, k) in enumerate(series):
            if key == "t":
                vals = tot
            elif k is None:
                continue
            else:
                vals = g.loc[k].reindex(qs)[key].values
            off = (i - 1) * w if key == "t" else (i - 1.5) * w * 1.3
            ax.bar(x + off, vals, w if key == "t" else w * 1.3, color=col, label=nome)
        if key != "rede":
            ax.set_yscale("log")
        ax.set_xticks(x, [c.upper() for c in qs], fontsize=8)
        ax.set_ylabel(lab)
        ax.set_xlabel("Consulta")
        ax.grid(axis="x", visible=False)
    h, l = axs[0].get_legend_handles_labels()
    for i, ax in enumerate(axs):
        lo, hi = ax.get_ylim()
        ax.set_ylim(lo, hi * 12 if ax.get_yscale() == "log" else hi * 1.4)
        ax.legend(h[i > 0:], l[i > 0:], frameon=False, fontsize=9, loc="upper right")
    ms = g.rede.groupby("tecnologia").median()
    ss = g.srv.groupby("tecnologia").median()
    title(fig, f"Supabase gasta a maior parte do tempo na rede (mediana {br(ms['supabase'])} ms vs {br(ss['supabase'])} ms no servidor);\n"
               f"MongoDB inverte: {br(ms['mongodb'])} ms de rede e {br(ss['mongodb'])} ms no servidor")
    note = ("Spark SQL roda no cluster (sem rede externa) e vem da execução E9; rede e servidor vêm do E10, execução separada.\n"
            "O tempo no servidor do MongoDB é o executionTimeMillis, que pode exceder o tempo total medido no cliente (ex.: q01).")
    save(fig, "224_e9_e10_motores", SRC_BENCH, note)


def chart_extras(q):
    fig, axs = plt.subplots(2, 2, figsize=(11, 8))
    e6 = q[q.experimento == "E6"].groupby("consulta").t.median()
    e7 = q[q.experimento == "E7"].groupby("consulta").t.median()
    e8 = q[q.experimento == "E8"].copy()
    e8["q"] = e8.consulta.str.rsplit("_shuffle_", n=1).str[0]
    e8["p"] = e8.consulta.str.rsplit("_", n=1).str[1].astype(int)
    e8 = e8.groupby(["q", "p"]).t.median().unstack(0)
    e12 = q[q.experimento == "E12"].groupby(["tecnologia", "formato", "consulta"]).t.median()

    ax = axs[0, 0]
    ax.bar(["Broadcast", "Sort-merge"], [e6.broadcast, e6.sortmerge], color=[BLUE, ORANGE])
    for i, v in enumerate([e6.broadcast, e6.sortmerge]):
        ax.text(i, v, br(v, 1), ha="center", va="bottom")
    ax.set_title(f"E6: broadcast join é {br(e6.sortmerge / e6.broadcast, 1)}x mais rápido")
    ax.set_ylabel("Tempo mediano (s)")
    ax.set_ylim(0, e6.max() * 1.15)
    ax = axs[0, 1]
    ax.bar(["Sem cache", "Com cache"], [e7.sem_cache, e7.com_cache], color=[BLUE, ORANGE])
    for i, v in enumerate([e7.sem_cache, e7.com_cache]):
        ax.text(i, v, br(v, 1), ha="center", va="bottom")
    ax.set_ylim(0, e7.max() * 1.15)
    ax.set_title(f"E7: cache {'piorou' if e7.com_cache > e7.sem_cache else 'melhorou'} o tempo ({br(e7.com_cache / e7.sem_cache, 1)}x)")
    ax.set_ylabel("Tempo mediano (s)")
    ax = axs[1, 0]
    for c, col, nm in [("municipio_mes", ORANGE, "município × mês"), ("uf_capitulo", BLUE, "UF × capítulo")]:
        ax.plot(e8.index, e8[c], marker="o", color=col, lw=2, label=nm)
    ax.set_xscale("log")
    ax.set_xticks(e8.index, e8.index)
    ax.set_xlabel("spark.sql.shuffle.partitions")
    ax.set_ylabel("Tempo mediano (s)")
    ax.legend(frameon=False)
    best = e8.mean(axis=1).idxmin()
    ax.set_title(f"E8: menor tempo médio com {best} partições de shuffle")
    ax = axs[1, 1]
    rows = []
    for (tech, qr) in [("supabase", "q01"), ("supabase", "q04"), ("supabase", "q09"), ("mongodb", "q01"), ("mongodb", "q04"), ("mongodb", "q09")]:
        rows.append((f"{'Supabase' if tech == 'supabase' else 'Mongo'}\n{qr}", e12.get((tech, "sem_indices", qr), np.nan), e12[(tech, "com_indices", qr)]))
    r = pd.DataFrame(rows, columns=["k", "sem_idx", "com_idx"])
    x = np.arange(len(r))
    ax.bar(x - 0.2, r.sem_idx, 0.4, color=ORANGE, label="Sem índices")
    ax.bar(x + 0.2, r.com_idx, 0.4, color=BLUE, label="Com índices")
    for i, rr in r.iterrows():
        if np.isnan(rr.sem_idx):
            ax.text(i - 0.2, 0.1, "timeout\n>330 s", ha="center", va="bottom", fontsize=7.5, color=RED, rotation=90)
    ax.set_xticks(x, r.k, fontsize=8)
    ax.set_ylabel("Tempo mediano (s)")
    ax.set_ylim(0, 4.8)
    ax.legend(frameon=False, fontsize=9, loc="upper right")
    ax.set_title("E12: índices no Mongo q01 evitaram timeout")
    for ax in axs.ravel():
        ax.title.set_fontsize(10.5)
        ax.grid(axis="x", visible=False)
    title(fig, f"Broadcast join ({br(e6.sortmerge / e6.broadcast, 1)}x) e {best} partições de shuffle aceleraram o Spark;\ncache dos dados piorou ({br(e7.com_cache / e7.sem_cache, 1)}x) e índices só evitaram o timeout no Mongo q01")
    save(fig, "225_e6_e7_e8_e12_ajustes", SRC_BENCH)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    chart_taxa_uf()
    chart_serie_mensal()
    chart_mapa_municipio()
    chart_pandemia()
    chart_carater()
    chart_fluxo()
    d, q = bench()
    chart_e1(d, q)
    chart_e2(q)
    chart_e4(q)
    chart_e5(q)
    chart_e9_e10(q)
    chart_extras(q)
