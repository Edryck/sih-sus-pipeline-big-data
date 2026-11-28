import re
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

HERE = Path(__file__).resolve().parent
# sem dot/dbdiagram offline: desenha o .dbml na mão com matplotlib
tabs = {name: [re.match(r"\s*(\w+) (\w+)(.*)", ln).groups() for ln in body.strip().splitlines()]
        for name, body in re.findall(r"Table (\w+) \{(.*?)\n\}", (HERE / "modelo_estrela.dbml").read_text(), re.S)}
pos = {"fato_internacao": (0, 0), "dim_tempo": (-5.2, 4.2), "dim_municipio": (5.2, 4.2),
       "dim_cid_capitulo": (-5.2, -4.2), "dim_faixa_etaria": (0, -5.6), "dim_carater": (5.2, -4.2)}
W = 3.6
fig, ax = plt.subplots(figsize=(13, 10))
ax.set_xlim(-8, 8); ax.set_ylim(-8, 7); ax.axis("off")
size = {n: (W, 0.32 * (len(c) + 1)) for n, c in tabs.items()}
for n, (cx, cy) in pos.items():
    w, h = size[n]
    ax.add_patch(plt.Rectangle((cx - w / 2, cy - h / 2), w, h, fc="#dbe9f6" if n.startswith("fato") else "#f7f7f7", ec="#333", zorder=3))
    ax.text(cx, cy + h / 2 - 0.16, n, ha="center", va="center", weight="bold", fontsize=9, zorder=4)
    for i, (c, t, k) in enumerate(tabs[n]):
        y = cy + h / 2 - 0.16 - 0.32 * (i + 1)
        ax.text(cx - w / 2 + 0.1, y, c, fontsize=7.5, va="center", weight="bold" if "pk" in k or "ref:" in k else "normal", zorder=4)
        ax.text(cx + w / 2 - 0.1, y, t, fontsize=7, va="center", ha="right", color="#666", zorder=4)


def arrow(p, q, label=None, lpos=0.5):
    ax.annotate("", xy=q, xytext=p, zorder=5, arrowprops=dict(arrowstyle="->", color="#555", shrinkA=0, shrinkB=0))
    if label:
        ax.text(p[0] + (q[0] - p[0]) * lpos, p[1] + (q[1] - p[1]) * lpos, label, fontsize=7.5, ha="center", va="center",
                zorder=6, bbox=dict(fc="white", ec="none", pad=1))


def exit_point(a, b):
    # ponto onde o segmento centro->centro sai da caixa de a
    (ax_, ay), (bx, by), (w, h) = pos[a], pos[b], size[a]
    vx, vy = bx - ax_, by - ay
    k = min((w / 2) / abs(vx) if vx else 1e9, (h / 2) / abs(vy) if vy else 1e9)
    return ax_ + vx * k, ay + vy * k


for d in ["dim_tempo", "dim_cid_capitulo", "dim_faixa_etaria", "dim_carater"]:
    arrow(exit_point("fato_internacao", d), exit_point(d, "fato_internacao"))
# duas FKs pra dim_municipio: a seta sai da linha de cada coluna da fato
row_y = {c: size["fato_internacao"][1] / 2 - 0.16 - 0.32 * (i + 1) for i, (c, _, _) in enumerate(tabs["fato_internacao"])}
mun_bottom = pos["dim_municipio"][1] - size["dim_municipio"][1] / 2
fx = W / 2
arrow((fx, row_y["id_municipio_res"]), (pos["dim_municipio"][0] - 0.9, mun_bottom), "id_municipio_res", 0.45)
arrow((fx, row_y["id_municipio_hosp"]), (pos["dim_municipio"][0] + 0.9, mun_bottom), "id_municipio_hosp", 0.6)
ax.set_title("Modelo estrela da Gold (catálogo dw)")
fig.savefig(HERE / "modelo_estrela.png", dpi=130, bbox_inches="tight")
