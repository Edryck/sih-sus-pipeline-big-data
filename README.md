# Internações hospitalares no SUS (SIH/RD) — Projeto Final, Partes 1 e 2

Pipeline sobre as internações do SUS (SIH/RD, DATASUS). A Parte 1 (2022–2024) fez coleta, EDA, limpeza, visualizações e Power BI numa máquina só. A Parte 2 amplia para jan/2021–set/2026 (77.486.517 linhas; 2026 parcial) e leva tudo para HDFS + Spark (Bronze, Silver e Gold), publica a Gold no Supabase e no MongoDB Atlas e serve um painel Streamlit, com testes de desempenho E1–E12.

- Painel: [https://sis-sus-big-data.streamlit.app/](https://sis-sus-big-data.streamlit.app/)
- Relatório integrado: `reports/relatorio-parte-2.pdf` (a Parte 1 completa está no Anexo A)
- Slides: `slides/index.html`

## Onde está cada entregável

| Item do PDF (Entregáveis finais) | Arquivo(s) |
|---|---|
| Notebooks numerados | `notebooks/01_ingestao.ipynb` … `06_visualizacoes.ipynb`; Parte 1 revisada em `notebooks/projeto_final.ipynb` |
| Relatório (≤ 20 páginas sem anexos) | `reports/relatorio.md` → `reports/relatorio-parte-2.pdf` / `.docx` |
| Painel Streamlit | `app/streamlit_app.py`, `app/data.py`, `app/requirements.txt`; link acima |
| Apresentação (15 min) | `slides/index.html` (+ `slides/img/`) |
| Código e scripts de ingestão | `src/coleta.py`, `hdfs/ingest.py` |
| Scripts de processamento | `spark/silver.py`, `spark/validate_silver.py`, `spark/gold.py`, `spark/cut.py`, `spark/charts.py` |
| Scripts de carga | `supabase/load.py`, `mongodb/load.py` |
| Benchmark | `benchmarks/run.py`, `benchmarks/README.md` |
| Cluster | `docker-compose.yml`, `docker/`, `docs/ambiente.md` |
| Diagrama do modelo dimensional | `warehouse/modelo_estrela.png` (fonte `modelo_estrela.dbml`); dicionário `warehouse/dicionario_gold.md` |
| `supabase/schema.sql`, `supabase/consultas.sql` | idem (+ `supabase/roles.sql`, `supabase/explain/`) |
| `mongodb/pipelines.py` | idem |
| Consultas no Spark SQL | `warehouse/consultas.sql`, resultados em `warehouse/resultados/` |
| `.env.example` | idem, sem credenciais |
| `resultados.csv` | `benchmarks/resultados.csv` |
| Comparação dos modelos, recorte, tamanhos | `reports/comparacao_modelos.md`, `reports/recorte.md`, `reports/tamanhos.csv`, `reports/validacao_motores.csv` |
| Validação da Silver, fsck, plano Spark | `reports/validacao_silver.csv`, `reports/hdfs_fsck.txt`, `reports/spark_silver_plano.md` |
| Gráficos | `reports/figuras/200–206` (analíticos), `220–225` (desempenho) |
| README | este arquivo |

# Parte 2

## Pré-requisitos

- Docker com Compose; host com ~17 GB de RAM e 8 cores (o cluster usa até ~10 GB; para máquinas menores veja `docs/ambiente.md`, seção Memória).
- Contas gratuitas no Supabase (projeto Free) e no MongoDB Atlas (cluster M0), com um usuário de escrita e um só de leitura em cada.
- `.env` na raiz, copiado de `.env.example` (fora do git). Chaves: `SUPABASE_DB_URL`, `SUPABASE_RO_URL`, `MONGO_URI`, `MONGO_RO_URI`, `MONGO_DB`.
- Para o painel: `.streamlit/secrets.toml` a partir de `.streamlit/secrets.toml.example` (também fora do git).
- `.venv` do host como na Parte 1 (`pip install -r requirements.txt`): é usada pelo pandas do E1, pelos gráficos e pelo Streamlit.

## Subir o cluster

```bash
docker compose up -d                       # namenode, 2 datanodes, resourcemanager, nodemanager, client
docker compose exec client spark-submit --master yarn --num-executors 2 /work/docker/smoke.py
```

UIs: HDFS 9870, YARN 8088, Spark UI 4040, History Server 18080, Jupyter 8888 (detalhes em `docs/ambiente.md`). O repositório aparece como `/work` no container `client`.

## Pipeline completo (em ordem)

Rodar um passo por vez: o YARN comporta 4 executores e o metastore Derby aceita uma sessão.

```bash
# 1. coleta (host): SIH/RD 2021–set/2026, IBGE, IPCA, auxiliares → data/bronze
.venv/bin/python src/coleta.py
# 2. Bronze no HDFS (+ fsck em reports/hdfs_fsck.txt)
docker compose exec client spark-submit --master yarn /work/hdfs/ingest.py
# 3. Silver (~73 min com 4 executores) e validação contra a Parte 1
docker compose exec client spark-submit --master yarn --num-executors 4 /work/spark/silver.py --ipca-base 2026-09
docker compose exec client bash -lc 'cd /work && spark-submit --master local[4] --driver-memory 2g spark/validate_silver.py'
# 4. Gold (catálogo Hive dw) e as 10 consultas
docker compose exec client spark-submit --master yarn /work/spark/gold.py
docker compose exec client bash -lc 'cd /work && spark-submit --master yarn warehouse/run_queries.py'
# 5. recorte da fato (2025, 4,39%)
docker compose exec client spark-submit --master yarn --num-executors 4 /work/spark/cut.py --fraction 0.0439
# 6. carga nos bancos em nuvem
docker compose exec client python /work/supabase/load.py
docker compose exec client python /work/supabase/load.py --roles-only   # papel somente leitura
docker compose exec client python /work/mongodb/load.py
docker compose exec client python /work/mongodb/pipelines.py            # roda os pipelines e grava o explain
# 7. validação entre motores (reports/validacao_motores.csv)
docker compose exec client bash -lc 'cd /work && spark-submit --master local[4] --driver-memory 2g warehouse/compare_engines.py'
```

Testes rápidos: `--anos 2022 --ufs AC` no `silver.py`, `--anos 2022` no `ingest.py`, `--dry-run` no `silver.py` (só o explain).

## Benchmarks (E1–E12)

Protocolo e plano em `benchmarks/README.md`. Pré-requisito: `docker compose exec client hdfs dfs -get /datalake/silver/sih_rd/ano=* /work/data/silver_export/`. Comandos Spark dentro do container `client` (`cd /work`):

```bash
PANDAS_MEM_GB=6 .venv/bin/python benchmarks/run.py E1 --tech pandas   # no host (rodada oficial)
spark-submit --master local[*] benchmarks/run.py E1
spark-submit --master yarn benchmarks/run.py E1
spark-submit --master yarn benchmarks/run.py E2    # idem E3, E4, E5, E6, E7, E8
spark-submit --master yarn benchmarks/run.py E9    # Spark SQL + Supabase + MongoDB
python benchmarks/run.py E10
python benchmarks/run.py E12
```

O E11 é a execução única das cargas do passo 6 (não repetida pela cota do Atlas M0). `--smoke --reps 1` roda só a menor configuração. Tudo vai para `benchmarks/resultados.csv`.

## Gráficos e painel

```bash
.venv/bin/python spark/charts.py                       # reports/figuras/200–206 e 220–225
.venv/bin/streamlit run app/streamlit_app.py           # painel local
```

Painel publicado: [https://sis-sus-big-data.streamlit.app/](https://sis-sus-big-data.streamlit.app/). O Supabase Free pausa após 7 dias sem uso: abrir o painel na véspera da apresentação.

### Alternativa: Ngrok

Se não quiser usar a Streamlit Community Cloud, rode o painel localmente e exponha com Ngrok:

1. Crie `.streamlit/secrets.toml` a partir de `.streamlit/secrets.toml.example`, com as credenciais somente leitura.
2. `pip install -r app/requirements.txt`
3. `streamlit run app/streamlit_app.py --server.port 8501`
4. Em outro terminal: `ngrok http 8501` e abra a URL https gerada.

## Relatório e slides

- Relatório: mesmos comandos de PDF da Parte 1 (seção abaixo); para o DOCX, `pandoc relatorio.md -o relatorio.docx --resource-path=.` dentro de `reports/`.
- Slides: abrir `slides/index.html` no Chrome ou Firefox (funciona por `file://`). Setas/Espaço avançam, `N` mostra as notas, `F` tela cheia, `#7` na URL vai ao slide 7.
- PDF dos slides: Chrome → Ctrl+P → "Salvar como PDF", margens "Nenhuma", marcar "Gráficos de plano de fundo" (um slide por página, 1920×1080).

# Parte 1

Pipeline reprodutível sobre as internações do SUS (SIH/RD, DATASUS): coleta, análise exploratória, limpeza, visualizações e um dashboard no Power BI. Recorte: 27 UFs, 2022–2024.

## Estrutura

```
src/         coleta.py, tratamento.py, gold.py
notebooks/   projeto_final.ipynb (benchmark, EDA, limpeza, gráficos)
data/        bronze/ silver/ gold/  (não versionados; recriados pelos scripts)
reports/     ficha, dicionário, metadados, log de limpeza, tutorial do Power BI, relatório
tests/       testes pytest
```

## Pré-requisitos

- Linux, Python 3.12 (testado), Java 17 ou 21 (testado com 21)
- ~15 GB livres em disco, 16 GB+ de RAM
- Para compilar o `pyreaddbc`: `sudo apt install build-essential python3-dev`

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/pytest -q
```

## Ordem de execução

1. `python src/coleta.py` — baixa SIH/RD, IBGE, IPCA, tabelas auxiliares → `data/bronze`
2. `notebooks/projeto_final.ipynb` seções 1–2 — benchmark e EDA
3. `python src/tratamento.py` — bronze → silver + `reports/log_limpeza.csv`
4. `python src/gold.py` — silver → gold (modelo estrela) + carga no PostgreSQL
5. `notebooks/projeto_final.ipynb` seções 3–4 — limpeza e gráficos

Para testar rápido num subconjunto: `--ufs AC --anos 2022`.

## Coleta (`src/coleta.py`)

```bash
.venv/bin/python src/coleta.py                 # tudo (~3 GB de DBC, ~70 min a ~700 KB/s)
.venv/bin/python src/coleta.py --only rd       # só SIH/RD (também: ibge, aux, geo)
```

- Pode rodar de novo à vontade: arquivos completos são pulados, e downloads interrompidos (`.part`) são refeitos.
- Resultado de referência (08/11/2026): 972 arquivos, 40.048.092 linhas, 113 colunas em todos os anos. São 3,0 GB em DBC e 2,1 GB em Parquet; os DBC originais ficam em `data/bronze/dbc/`.
- Metadados em `reports/metadados_coleta.csv`; dicionário em `reports/dicionario_dados.md`.

## Limpeza (`src/tratamento.py`)

```bash
.venv/bin/python src/tratamento.py               # base inteira, ~23 min; checa 36 meses, 27 UFs e joins
.venv/bin/python src/tratamento.py --ufs AC --anos 2022   # teste rápido
```

Saídas: `data/silver/sih_rd/ano=/uf_hospital=` (Parquet tipado, 35 colunas, ~1,6 GB) e `reports/log_limpeza.csv` (problema · decisão · justificativa · linhas antes/depois/afetadas), regravado a cada execução.

## Gold (`src/gold.py`)

```bash
.venv/bin/python src/gold.py                 # ~5 min com carga no Postgres
.venv/bin/python src/gold.py --sem-postgres  # só Parquet + CSV
```

Modelo estrela, grão mês × município de residência × UF do hospital × capítulo CID × faixa etária × sexo. AIH de longa permanência (`IDENT=5`) fica fora. Saídas: `data/gold/<tabela>/` (Parquet) e `data/gold/csv/<tabela>.csv` (`;`, UTF-8), e no Postgres o schema `dw`.

| Tabela | Linhas |
|---|---|
| `fato_internacao_mensal` | 12.742.448 (soma = 39.630.392 internações) |
| `dim_tempo` | 36 |
| `dim_municipio` | 5.573 (inclui `-1` = ignorado; lat/lon do centróide) |
| `dim_cid_capitulo` | 21 (cap. XX, causas externas, não aparece como diagnóstico principal) |
| `dim_faixa_etaria` | 12 |
| `populacao_municipio_ano` | 16.710 |

O script confere que a soma da fato bate com a silver e que não há município órfão. A carga só roda com o `.env` completo; ela recria as tabelas e cria PK, FK e índices.

## Banco no Ubuntu Server

```bash
sudo -u postgres psql -c "CREATE USER sih_user WITH PASSWORD '...'" -c "CREATE DATABASE sih OWNER sih_user"
# /etc/postgresql/*/main/postgresql.conf
listen_addresses = '*'
# /etc/postgresql/*/main/pg_hba.conf
host  sih  sih_user  192.168.3.0/24  scram-sha-256
sudo ufw allow from 192.168.3.0/24 to any port 5432
sudo systemctl restart postgresql
psql -h <ip> -U sih_user sih -c 'select count(*) from dw.fato_internacao_mensal'
```

Credenciais vão no `.env` (fora do git), seguindo o `.env.example`.

## Visualizações, Power BI e relatório

- `notebooks/projeto_final.ipynb` seção 4: 9 gráficos com título calculado dos dados, salvos em `reports/figuras/` (o notebook inteiro roda em ~25 min).
- `reports/tutorial_powerbi.md`: passo a passo do dashboard (VM, conexão no Postgres, modelo, DAX, 2 páginas, plano B por Samba).
- `reports/relatorio.md` → `reports/relatorio-parte-2.pdf`. Para gerar o PDF sem LaTeX:

```bash
cd reports
../.venv/lib/python3.12/site-packages/pypandoc/files/pandoc relatorio.md -s --css relatorio.css -o /tmp/relatorio.html
../.venv/bin/python -c "import weasyprint; weasyprint.HTML('/tmp/relatorio.html', base_url='.').write_pdf('relatorio-parte-2.pdf', stylesheets=['relatorio.css'])"
```

## Reprodução de ponta a ponta

| Etapa | Comando | Tempo aprox. |
|---|---|---|
| Coleta | `.venv/bin/python src/coleta.py` | ~70 min (FTP) |
| Limpeza | `.venv/bin/python src/tratamento.py` | ~23 min |
| Gold + Postgres | `.venv/bin/python src/gold.py` | ~5 min |
| Notebook | `.venv/bin/jupyter nbconvert --to notebook --execute --inplace notebooks/projeto_final.ipynb` | ~25 min |
| Relatório | comandos acima | < 1 min |
