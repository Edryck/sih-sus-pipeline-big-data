# Internações hospitalares no SUS (SIH/RD), 2021–2026

## Projeto Final — Relatório integrado das Partes 1 e 2 · Introdução a Big Data e Data Analytics
Aluno: Edryck Freitas Nascimento

# 1. Resumo

O projeto estuda as internações pagas pelo SUS a partir do arquivo reduzido (RD) do SIH/SUS, cruzado com população e IPCA do IBGE. A Parte 1 cobriu 2022–2024 (40,0 milhões de AIHs) numa máquina só, com PySpark local e PostgreSQL. A Parte 2 ampliou a base para jan/2021–set/2026 (77.486.517 linhas; 2026 parcial) e a levou para um cluster Hadoop/Spark em Docker, com camadas Bronze, Silver e Gold no HDFS, um esquema estrela de 76.685.601 internações e uma camada de serviço no Supabase (PostgreSQL) e no MongoDB Atlas, consumida por um painel Streamlit. As três principais conclusões:

1. **Distribuir não compensou nesta escala.** Com 77 milhões de linhas (~2,4 GB de Parquet na fato), o Spark local foi mais rápido que o Spark no YARN em todas as frações (4,1 s × 7,0 s nos dados completos) e 4 executores deram speedup de só 2,04×. O que mais pesou no desempenho foi o desenho dos dados: Parquet no lugar de CSV (16× mais rápido, 24× com partição por UF, e 7,1× menor), schema explícito (3,9×), broadcast join (2,3×) e a Gold no lugar da Silver (até 4,4×). O pandas só falhou na base inteira (falta de memória com teto de 6 GB).
2. **Relacional serviu melhor ao consumo analítico.** As 10 consultas dão o mesmo resultado no Spark SQL, no Supabase e no MongoDB (10/10), mas o Supabase ocupou 2,3× menos espaço (141,8 MB × 327,4 MB), carregou 5,3× mais rápido e processou as consultas sobre o recorte em centenas de milissegundos, contra 1 a 4 s no MongoDB. O MongoDB só ganhou nas consultas curtas sobre agregados, porque está a 27 ms de rede (São Paulo) contra ~240 ms do Supabase (Oregon).
3. **Achados novos que a base ampliada permitiu:** de 2021 a 2025 a média mensal de internações subiu 26% (957 mil → 1,21 milhão), as internações por doenças infecciosas (cap. I) caíram 53%, o que coincide com o fim da fase aguda da COVID-19, as respiratórias (cap. X) subiram 84%, e as eletivas voltaram de 15,9% para 27,4% das internações.

# 2. Contexto e perguntas de pesquisa

O SIH/SUS registra cada internação paga pelo SUS numa Autorização de Internação Hospitalar (AIH). O arquivo RD traz, por AIH, o paciente (idade, sexo, município de residência), o diagnóstico principal (CID-10), o procedimento, o caráter do atendimento, as datas, a permanência, o óbito e o valor aprovado.

A pergunta central da Parte 2 é: **para esta base e estas consultas, quando vale a pena usar processamento distribuído, e qual modelo de armazenamento, relacional ou de documentos, serve melhor ao consumo analítico?** As perguntas de pesquisa da Parte 1 (tendência e taxa por 100 mil, causas, valor aprovado, permanência e óbito, internação fora do município) continuam, agora sobre 2021–2025, e a base ampliada abre perguntas novas:

1. Como a taxa anual por UF evoluiu de 2021 a 2025, e como ela se distribui entre os municípios?
2. Qual foi o efeito do fim da fase aguda da pandemia nas internações infecciosas e respiratórias?
3. As cirurgias e internações eletivas, adiadas na pandemia, voltaram?
4. Quais são os maiores fluxos de pacientes entre UFs (residência → hospital)?
5. Quais municípios têm as maiores taxas de óbito hospitalar em 2025?

# 3. Parte 1 resumida

O texto completo da Parte 1 está no Anexo A. Em resumo:

- **Fonte e volume.** DATASUS SIH/RD, 972 arquivos `.dbc` (27 UFs × 36 meses de 2022 a 2024), 40.048.092 AIHs e 113 colunas, iguais nos três anos. Fontes complementares: IBGE/SIDRA (população municipal e IPCA), tabelas do TabWin (CID-10 → capítulo, municípios) e malhas do `geobr`. 3,0 GB em DBC viraram 2,1 GB em Parquet; num mês de SP, ler 4 colunas levou 9,3 s no CSV e 0,8 s no Parquet.
- **Coleta.** O FTP do DATASUS derruba conexões (erro `425`), o que exigiu download em `.part` com conferência de tamanho, 5 tentativas e espera crescente. A tabela de CID em CSV citada na documentação não existe no FTP (veio do `.cnv` do TabWin) e a população de 2023 foi interpolada.
- **Qualidade e decisões.** Nenhuma linha foi apagada: os problemas foram corrigidos, viraram a categoria `ignorado` ou receberam flag. Principais regras (16 no log): outliers de `VAL_TOT` e `DIAS_PERM` por IQR dentro do procedimento são marcados e não removidos; AIH de longa permanência (`IDENT=5`) fica fora das contagens, por continuar uma internação já contada; `RACA_COR=99` vira `ignorado` (19% em 2022 e 0,02% em 2024); `VAL_TOT ≤ 0` vira nulo nas médias; `VAL_TOT` é o valor aprovado pelo SUS, e não o custo, e foi deflacionado pelo IPCA; `UF_ZI` é o município gestor, então a UF de residência vem de `MUNIC_RES`.
- **Achados da EDA.** As internações subiram de 12,4 milhões (2022) para 14,0 milhões (2024), com queda em jan–fev; a taxa bruta anual vai de 4.999 por 100 mil (SE) a 8.030 (PR). O cap. XV (gravidez, parto e puerpério) lidera com 16,6%. O valor médio aprovado vai de R\$ 911 (AP) a R\$ 2.089 (SC). A letalidade hospitalar sobe de 0,6% (20–29 anos) para 18,4% (80+), e as infecciosas têm a maior letalidade por causa. Em SE, 60% dos pacientes se internam fora do município onde moram.
- **Decisão que a Parte 2 revisita.** A Parte 1 concluiu que 40 milhões de linhas cabiam numa máquina com Spark local e Parquet, sem HDFS nem MongoDB. A Parte 2 testa essa conclusão com o dobro do volume (Seção 8).

# 4. Arquitetura da Parte 2

## 4.1 Ambiente

O cluster roda em Docker Compose num único host (8 cores, 17 GB de RAM, cerca de 7 GB livres com o sistema em uso), com uma imagem (`sih-hadoop-spark`) para os seis serviços: NameNode (1 GB), dois DataNodes (768 MB cada), ResourceManager (768 MB), NodeManager (6,5 GB; YARN com 6.144 MB e 6 vcores) e `client` (3 GB; driver Spark, Jupyter e History Server). Versões: Hadoop 3.4.3, Spark/PySpark 4.0.1 (Scala 2.13), OpenJDK 17 e Python 3.12. O HDFS usa replicação 2 e blocos de 128 MB.

Os executores têm 896 MB + 384 MB de overhead e 1 core. Esse tamanho saiu de um problema real: com o `yarn.scheduler.minimum-allocation-mb` padrão (1.024), o pedido de 1 GB + 384 MB era arredondado para 2.048 MB e só cabiam 2 executores. Baixando o mínimo para 128 MB e o executor para 896 MB, 4 × 1.280 MB mais o Application Master cabem nos 6.144 MB do NodeManager, o que o E2 precisa. O driver fica no `client` (modo client), porque em modo cluster o driver de 2 GB não cabe junto.

## 4.2 Camadas

| Camada | Conteúdo | Local | Volume |
|---|---|---|---|
| Bronze | RD convertido de DBC para Parquet, todas as colunas como texto, mais `data_ingestao` e `arquivo_origem` | `/datalake/bronze/sih_rd/ano=AAAA/` e `bronze/aux/` | 1.860 arquivos baixados, 77.486.517 linhas, 3,65 GB no HDFS |
| Silver | dados limpos e tipados, com as 16 regras do log | `/datalake/silver/sih_rd/`, Parquet por `ano`/`uf_hospital` | 77.486.517 linhas |
| Gold | esquema estrela e agregados, no catálogo Hive `dw` | `/datalake/gold/` | fato com 76.685.601 linhas, 2,43 GB |
| Serviço | dimensões, agregados e recorte da fato | Supabase (`dw`) e MongoDB Atlas (`dw_sihsus`) | 141,8 MB e 327,4 MB |

**Bronze.** O script de coleta da Parte 1 foi estendido para jan/2021–set/2026: 1.863 arquivos esperados (27 UFs × 69 meses), 1.860 baixados e 3 ausentes no FTP (AC 2026-08 e 2026-09, RR 2026-09), registrados em `reports/metadados_coleta.csv`. O IPCA foi atualizado até set/2026, que passou a ser a base do valor real. A ingestão (`hdfs/ingest.py`) confere, por ano, as linhas no HDFS contra a soma dos metadados. O `hdfs fsck` da Bronze deu `HEALTHY`: 3.653.714.836 B, 348 arquivos, 348 blocos e replicação média 2,0 (`reports/hdfs_fsck.txt`). Os blocos são pequenos (média de 10,5 MB), porque o Spark grava um arquivo por UF e ano.

**Silver.** O pipeline de limpeza da Parte 1 (`src/tratamento.py`) foi reescrito em PySpark e roda no YARN (`spark/silver.py`). A Bronze é lida com schema explícito (`StructType` com as 113 + 2 colunas); a inferência custa 3,9× mais na leitura de CSV (E3). As tabelas auxiliares (CID, municípios, população, IPCA e os quartis por procedimento usados no IQR) entram por **broadcast join**, então a tabela de 77 milhões de linhas não passa por shuffle nesses joins. A regra de duplicados usa a DataFrame API (`dropDuplicates` nas 113 colunas), e a série mensal por UF com média móvel de 12 meses usa Spark SQL com função de janela. A Silver é particionada por `ano` e `uf_hospital`: as duas colunas têm cardinalidade baixa (6 × 27), aparecem em quase todos os filtros e geram 162 partições de tamanho razoável; `ano_mes` geraria arquivos pequenos demais.

O run completo levou 73 min com 4 executores. Pelo History Server, o estágio mais caro é o `dropDuplicates`: 26,8 GB de shuffle escritos e relidos em cerca de 32 min, inevitáveis porque duas linhas só são duplicadas se coincidirem em todas as colunas. Por isso o resultado é persistido (`DISK_ONLY`) só com as 21 colunas úteis, e o shuffle não se repete. O `repartition(ano, uf_hospital)` da escrita gera outro shuffle, de 9,7 GB, para gravar poucos arquivos por partição (`reports/spark_silver_plano.md`).

A validação compara a Silver com a base tratada da Parte 1 por ano e UF do hospital, em contagem e soma de `val_tot`: **81 de 81** combinações (27 UFs × 2022–2024) conferem (`reports/validacao_silver.csv`). O log de limpeza (`reports/log_limpeza.csv`) mantém as 77.486.517 linhas; por exemplo, 800.916 AIHs de longa permanência, 5.477.775 `RACA_COR` ignorados e 8.928.229 outliers de valor marcados.

**Gold.** O data warehouse ficou na camada Gold, materializado em Parquet e registrado no catálogo Hive (`dw`, metastore Derby), e não como tabelas externas sobre a Silver. Assim, as chaves substitutas e os agregados são calculados uma vez, e o E5 mede o ganho disso. O custo é o espaço extra (2,43 GB da fato), pequeno para o HDFS. O metastore Derby aceita uma sessão por vez, o que obrigou a rodar os jobs em sequência.

**Serviço.** A Gold é publicada nos dois bancos em nuvem (Seção 6) e lida pelo painel Streamlit. O fluxo completo é: FTP DATASUS e API SIDRA → coleta → HDFS Bronze → Spark (Silver) → Spark (Gold, Hive) → recorte (`spark/cut.py`) → Supabase e MongoDB Atlas → painel.

# 5. Modelo dimensional

O processo de negócio é a internação hospitalar paga pelo SUS, e o grão da fato é **uma internação** (AIH), sem as AIHs de longa permanência, que continuam uma internação já contada. O esquema estrela (Figura 1) tem a fato `fato_internacao` (76.685.601 linhas, particionada por `ano`) e cinco dimensões. O dicionário completo está em `warehouse/dicionario_gold.md`.

![Figura 1 – Esquema estrela da Gold (catálogo `dw`). A fato aponta duas vezes para `dim_municipio`: residência e hospital.](../warehouse/modelo_estrela.png){width=62%}

| Dimensão | Linhas | Chave e atributos |
|---|---|---|
| `dim_tempo` | 69 | `id_tempo` (AAAAMM); ano, mês, trimestre, nome do mês, `parcial` (2026) |
| `dim_municipio` (geográfica) | 5.573 | código IBGE de 6 dígitos; nome, UF, região, latitude e longitude do centróide |
| `dim_cid_capitulo` | 22 | capítulo I a XXII; descrição |
| `dim_faixa_etaria` | 12 | 0–4 a 80+ e ignorado; ordem de exibição |
| `dim_carater` | 7 | eletivo, urgência e tipos de acidente |

As chaves substitutas são inteiras e estáveis: o código `-1` marca ausente ou inválido em todas as dimensões. A chave da fato, `id_internacao`, é um `xxhash64` das colunas que identificam a AIH (número, mês, UF, CNES, datas, procedimento, valor e município). Ela dá o mesmo valor a cada reexecução, o que o recorte e a validação entre bancos exigem, e o job verifica que não há repetição.

**Medidas.** Aditivas: contagem de internações, óbitos, `val_tot` (nominal), `val_tot_real` (IPCA, base set/2026) e `dias_perm`. Não aditivas, calculadas na consulta a partir das aditivas: taxa por 100 mil habitantes, taxa de óbito, valor médio, permanência média e percentual de internados fora do município (`internado_fora_municipio`, nulo quando um dos municípios é desconhecido). Por isso os agregados guardam somas e contagens (`soma_val_tot`, `n_val_tot` etc.) e não médias prontas, o que permite reagregar sem erro.

**Agregados.** Três tabelas: `agg_mensal_uf_capitulo` (mês × UF de residência × capítulo; 37.990 linhas), `agg_anual_municipio` (município × ano, com população e taxa; 33.432) e `agg_anual_capitulo_faixa_sexo` (3.041).

**Consultas.** As 10 consultas de `warehouse/consultas.sql` respondem às perguntas das Seções 2 e 3 e são as mesmas usadas no Supabase, no MongoDB e nos testes: q01 taxa anual por UF; q02 sazonalidade; q03 top 5 capítulos por região; q04 valor médio por UF do hospital e capítulo; q05 permanência e óbito por faixa e sexo; q06 percentual fora do município; q07 capítulos I e X, 2021 × 2025; q08 caráter do atendimento por ano; q09 top 20 fluxos entre UFs; q10 municípios com maior taxa de óbito em 2025. Os resultados sobre a Gold completa estão em `warehouse/resultados/`.

# 6. Camada de serviço

## 6.1 Recorte

A fato completa não cabe nos planos gratuitos (Supabase 500 MB, Atlas M0 512 MB, meta de 400 MB em cada). A camada de serviço recebe as dimensões e os agregados inteiros, que cobrem a análise histórica, e um **recorte da fato de 2025**: 637.002 internações, 4,39% das 14.513.314 de 2025. O recorte é o mesmo nos dois bancos (`dw.fato_internacao_recorte`).

O tamanho saiu de uma medição: 100 mil linhas carregadas em objetos temporários com os índices planejados custaram 185,8 B/linha no Supabase e 468,2 B/linha no MongoDB, que manda no orçamento. Com 20% de margem sobre 400 MB e descontados 21,2 MB de dimensões e agregados no Mongo, sobram 298,8 MB para a fato, ou seja, 638.229 linhas e fração de 0,0439. A amostra é estratificada por UF do hospital × mês: fica a linha em que `pmod(xxhash64(id_internacao, semente), 10⁶) < 0,0439 × 10⁶`. Em vez do `sampleBy`, o hash foi escolhido porque depende só do id: reexecutar dá as mesmas linhas, independentemente do particionamento, e a mesma fração em todos os estratos mantém as proporções por UF, mês, capítulo e sexo. Os 324 estratos (27 UFs × 12 meses) estão presentes (`reports/recorte.md`).

## 6.2 Supabase (PostgreSQL 17, AWS us-west-2)

O DDL (`supabase/schema.sql`) cria o esquema `dw` com as dimensões (chave substituta como PK), a fato do recorte com FKs e tipos enxutos (`smallint`, `integer`, `numeric(12,2)`, `char(1)`, `boolean`), os três agregados e a view materializada `mv_mensal_capitulo_recorte`. São 17 índices, contando as PKs: um por FK da fato e compostos nas colunas de filtro (ex.: `ano`, `id_municipio_res`). A carga usa `COPY` com psycopg. O painel acessa com o papel `dashboard_ro`, que só tem `SELECT` (o `INSERT` é negado). As consultas estão em `supabase/consultas.sql`, com `EXPLAIN ANALYZE` de três delas em `supabase/explain/`.

## 6.3 MongoDB Atlas (M0, AWS sa-east-1)

O banco `dw_sihsus` tem a coleção de fatos `internacoes`, desnormalizada, com as dimensões embutidas (`tempo`, `residencia`, `hospital`, `cid`, `paciente`, `carater` e as medidas), três coleções de agregados e `populacao`. **Embutir ou referenciar:** as dimensões são pequenas (7 a 5.573 linhas), não mudam no período e são sempre lidas junto com o fato, então vão embutidas, e q04, q06, q08, q09 e q10 rodam sem `$lookup`. A população é referenciada, porque é um dado externo por município e ano, usado só na q01; embutida, repetiria o mesmo valor em cada internação. Há índices compostos alinhados aos filtros, como `{tempo.ano, residencia.uf}`, além de `{tempo.id_tempo}`, `{cid.capitulo}` e `{hospital.uf}`, e o uso foi conferido com `explain()`. A carga usa `insert_many` em lotes de 10 mil, com um usuário de escrita (`loader`) e outro só de leitura (`dashboard`). As 10 consultas foram reescritas como pipelines de agregação em `mongodb/pipelines.py`.

## 6.4 Comparação relacional × documentos

As 10 consultas retornam os mesmos números nos três motores (**10/10**, `reports/validacao_motores.csv`): q01, q02, q03, q05 e q07 sobre os agregados e q04, q06, q08, q09 e q10 sobre o recorte, com linhas ordenadas, numéricos arredondados a 2 casas e tolerância de 0,01. A q09 empatava na 20ª posição e ganhou um desempate explícito na ordenação.

| Aspecto | Spark SQL (Gold no HDFS) | Supabase | MongoDB Atlas |
|---|---|---|---|
| Modelagem | estrela em Parquet, fato particionada por ano | mesma estrela, com PK/FK, índices e view materializada | fatos com dimensões embutidas; agregados; população referenciada |
| Linguagem | SQL | SQL | pipeline de agregação (JSON) |
| As 10 consultas | o mesmo SQL do Supabase, trocando a fato pelo recorte | naturais (joins, `ROW_NUMBER`, `SUM() OVER`) | todas portadas, mais verbosas: q01 com `$lookup`, q03 com `$group`/`$slice`/`$unwind`, q08 com `$setWindowFields` |
| Tamanho | fato 2,43 GB, recorte 21,4 MB | 141,8 MB (fato do recorte: 117,8 MB) | 327,4 MB (`internacoes`: 302,2 MB) |
| Carga (E11) | gerada pelo job Spark | 75,6 s (fato: 62,3 s) | 399,8 s (`internacoes`: 355,4 s) |
| Limitações | latência de job; sem índices; Derby com uma sessão | plano gratuito não comporta a fato inteira | duplicação das dimensões; joins só via `$lookup` |

Os tamanhos são `pg_database_size` no Supabase e `dataSize + indexSize` (`db.stats()`) no Mongo (`reports/tamanhos.csv`). O documento custa 2,5× mais por linha porque repete nomes de município, UF, região, capítulo e faixa, e o BSON guarda o nome dos campos em cada documento. Na cota do Atlas, que também conta oplog e metadados, o uso chegou a cerca de 480 dos 512 MB.

# 7. Resultados analíticos e painel

As figuras saem da Gold completa (`spark/charts.py`, `notebooks/06_visualizacoes.ipynb`). As taxas são brutas, por UF ou município de residência.

**Tendência e taxa.** A taxa nacional passou de 5.383 internações por 100 mil habitantes em 2021 para 6.800 em 2025. Em 2025, o PR tem a maior taxa (9.089) e RR a menor (4.950) (Figura 2). A média mensal subiu de 957 mil para 1,21 milhão (+26%), com a mesma sazonalidade da Parte 1: queda em jan–fev e pico no inverno (Figura 3; a versão interativa está em `reports/figuras/202_serie_mensal.html`). 2026 aparece sombreado por ser parcial.

![Figura 2 – Taxa anual de internações por 100 mil habitantes, por UF de residência, 2021–2025 (q01).](figuras/200_taxa_anual_uf.png){width=58%}

![Figura 3 – Internações mensais, 2021–set/2026, com média móvel de 12 meses.](figuras/201_serie_mensal.png){width=88%}

**Mapa municipal.** Em 2025, a mediana municipal é de 7.522 internações por 100 mil; o Sul tem a maior mediana (9.853) e o Nordeste a menor (6.179) (Figura 4). Parte dos valores extremos está em municípios pequenos, onde poucas internações movem muito a taxa.

![Figura 4 – Taxa de internações por 100 mil habitantes por município de residência, 2025 (quintis).](figuras/203_mapa_taxa_municipio_2025.png){width=62%}

**Pandemia e eletivas.** As internações por doenças infecciosas (cap. I, onde está a COVID-19 de 2021) caíram 53%, de 1,78 milhão em 2021 para 842 mil em 2025, e as respiratórias (cap. X) subiram 84%, de 774 mil para 1,42 milhão (Figura 5). As eletivas passaram de 15,9% para 27,4% das internações, e a urgência caiu de 83,4% para 72,1% (Figura 6). Isso é compatível com a retomada dos procedimentos adiados na pandemia, hipótese que não foi testada.

![Figura 5 – Internações dos capítulos I e X da CID-10 por ano, 2021–2025 (q07).](figuras/204_pandemia_cap_i_x.png){width=66%}

![Figura 6 – Participação de eletivas e urgências nas internações por ano (q08).](figuras/205_eletivas_urgencia.png){width=66%}

**Fluxos entre UFs e óbito.** O maior fluxo de pacientes entre UFs é GO → DF, com 232 mil internações em 2021–2025, 5,2× o segundo par (BA → PE) (Figura 7), o que é compatível com o peso do Entorno do DF. Na q10, os municípios com maior taxa de óbito hospitalar em 2025 (mínimo de 1.000 internações) chegam a 20,7% (Nerópolis/GO), mais de quatro vezes a taxa nacional de 4,8% (3.676.756 óbitos em 76.685.601 internações, 2021–set/2026); como o grão é o município do hospital, uma explicação provável (não medida) é a concentração de hospitais de referência para casos graves, e não o risco da população local.

![Figura 7 – Os 15 maiores fluxos de internação entre UFs (residência → hospital), 2021–2025 (q09).](figuras/206_fluxo_residencia_hospital.png){width=66%}

**Painel Streamlit.** O aplicativo (`app/streamlit_app.py`) está publicado em [https://sis-sus-big-data.streamlit.app/](https://sis-sus-big-data.streamlit.app/). Na barra lateral há o seletor de fonte (Supabase ou MongoDB) e os filtros de período, UF/região e capítulo da CID, aplicados na consulta ao banco. São três abas: visão geral (`st.metric` de internações, óbitos, taxa de óbito e valor médio real, mais a série mensal), análises (mapa coroplético municipal e o detalhe do recorte por faixa e sexo) e desempenho (gráficos a partir de `benchmarks/resultados.csv`). Cada bloco mostra a fonte usada e o tempo de resposta da consulta. As consultas usam `st.cache_data` com `ttl`, as conexões usam `st.cache_resource` e as credenciais vêm de `st.secrets`. Para o período inteiro, as duas fontes dão os mesmos números: 76.685.601 internações, 3.676.756 óbitos (4,79%) e valor médio real de R\$ 1.958,39 (conferência de igualdade entre as fontes feita com `app/data.py`, período inteiro). Tempos típicos: Supabase 250–500 ms e MongoDB 60–200 ms nos agregados.

[captura do painel pendente] — Figura 8: aba Visão geral (`reports/figuras/30_painel_visao_geral.png`).

[captura do painel pendente] — Figura 9: aba Análises, com o mapa (`reports/figuras/30_painel_analises.png`).

[captura do painel pendente] — Figura 10: aba Desempenho (`reports/figuras/30_painel_desempenho.png`).

# 8. Testes de desempenho

## 8.1 Plano e protocolo

Os 12 experimentos estão em `benchmarks/README.md` (hipóteses e configuração) e rodam com `benchmarks/run.py`. Cada configuração roda 6 vezes: a primeira é a execução fria e fica de fora, e as cinco quentes dão a **mediana ± desvio-padrão** das tabelas abaixo. O tempo é medido com `time.perf_counter`, e o Spark sempre executa uma ação (`count()` ou escrita), com `clearCache()` entre repetições e sessão nova a cada número de executores. Também são gravados memória máxima, CPU, número de tarefas e shuffle (pela REST API da Spark UI). Falhas viram resultado (`falha_memoria`, `falha_tempo`). Tudo fica numa linha por execução em `benchmarks/resultados.csv` (605 linhas). O hardware é o da Seção 4.1. Os testes de nuvem (E9, E10 e E12) rodaram na mesma janela, em 29/11/2026 entre 17h22 e 17h52 (UTC, conforme registrado em `benchmarks/README.md`). A operação padrão do Spark é ler a Silver, agregar por UF de residência × capítulo e contar. As frações de dados são conjuntos fixos e aninhados de partições (ano, UF).

## 8.2 Resultados

**E1 – Tecnologia × tamanho dos dados** (pandas com pyarrow e teto de memória de 6 GB, o mesmo que o YARN tem para os executores; Spark `local[*]`; Spark no YARN com 4 executores). Tempo em segundos:

| Fração | pandas | Spark local | Spark YARN (4 exec.) |
|---|---|---|---|
| 10% | 2,22 ± 0,16 | 1,00 ± 0,13 | 1,92 ± 0,37 |
| 25% | 5,41 ± 0,51 | 1,40 ± 0,19 | 2,45 ± 0,62 |
| 50% | 12,27 ± 1,66 | 2,07 ± 0,22 | 3,86 ± 0,71 |
| 100% | falha de memória | 4,08 ± 0,33 | 6,96 ± 0,82 |

O pandas cresce de forma linear em tempo e memória (3,1 GB de pico em 50%) e falha nos dados completos ao montar um array de 1,15 GiB. O Spark local vence o YARN em todas as frações: com os 8 cores na mesma máquina e só 1,6 MB de shuffle, uma explicação provável (não medida) é que o custo de coordenar executores e ler do HDFS pesa mais que o paralelismo (Figura 11).

![Figura 11 – E1: tempo por fração dos dados e tecnologia (escala log).](figuras/220_e1_tempo_fracao.png){width=62%}

**E2 – Número de executores** (YARN, dados completos, executores de 1 core): 1 executor 13,68 ± 0,38 s; 2 executores 8,87 ± 0,37 s; 4 executores 6,71 ± 1,08 s. O speedup com 4 executores é **2,04×** (eficiência de 51%). O ganho é menor que o linear; uma explicação provável é que os executores dividem os mesmos 8 cores e o mesmo disco com o HDFS e o driver (Figura 12).

![Figura 12 – E2: speedup em função do número de executores, comparado ao ideal.](figuras/221_e2_speedup.png){width=52%}

**E3 – Schema explícito × inferência** (leitura da Bronze de 2025 exportada em CSV, 7,5 GB): schema explícito 30,80 ± 0,77 s e `inferSchema` 119,89 ± 2,35 s. A inferência custa 3,9×, porque lê o arquivo inteiro uma vez a mais só para descobrir os tipos.

**E4 – Formato em disco** (Silver de 2025, filtro `uf_hospital = 'SP'`): CSV 3.777 MB e 22,25 ± 0,56 s; Parquet 530 MB e 1,37 ± 0,28 s; Parquet particionado por UF 518 MB e 0,92 ± 0,06 s. O Parquet ocupa 7,1× menos e filtra 16× mais rápido; com a partição por UF, 24× (Figura 13). A partição só lê o diretório de SP, mas parte da diferença vem do número de arquivos (27 contra 6).

![Figura 13 – E4: tamanho em disco e tempo do filtro por formato.](figuras/222_e4_formato.png){width=72%}

**E5 – Silver × Gold** (mesma consulta montando as dimensões na hora sobre a Silver ou lendo a Gold): q01 9,48 ± 1,05 s → 5,87 ± 2,63 s (1,6×); q03 82,89 ± 2,07 s → 18,85 ± 4,67 s (4,4×); q05 26,19 ± 1,58 s → 10,23 ± 2,27 s (2,6×). O maior ganho é na q03, em que a Silver precisa derivar região e capítulo do texto e embaralha 106 MB, contra 0,5 MB na Gold (Figura 14). A primeira versão da Silver no E5 não refazia todos os joins que a Gold já tem; ela foi corrigida para comparar o mesmo trabalho, e os números acima são os da versão corrigida.

![Figura 14 – E5: tempo das consultas q01, q03 e q05 na Silver e na Gold.](figuras/223_e5_silver_gold.png){width=60%}

**E6 – Broadcast × sort-merge join** (join da fato com a população do IBGE; AQE desligado para o Spark não trocar o join sozinho): broadcast 18,88 ± 4,19 s e sort-merge 42,53 ± 4,91 s, ou seja, 2,3×. Com broadcast, o shuffle cai de 118,5 MB para 0,08 MB, porque a tabela grande não se move.

**E7 – Cache** (25% dos dados, 5 consultas em sequência, com o `cache()` dentro da medição): com cache 34,37 ± 1,77 s e sem cache 10,69 ± 2,29 s. **O cache piorou o tempo em 3,2×**, ao contrário da hipótese. Uma explicação provável (não medida) é que materializar o cache custa mais que reler um Parquet já colunar e que, com executores de 896 MB, o cache não cabe inteiro em memória; nessas condições, 5 consultas não pagaram o investimento.

**E8 – Partições de shuffle** (AQE desligado; 8/32/64/200 partições). Agregação com poucas chaves (UF × capítulo): 9,45 ± 2,20; 8,58 ± 0,69; 8,86 ± 1,72; 6,80 ± 1,49 s. Com muitas chaves (município × mês): 10,13 ± 1,42; 9,78 ± 1,52; 9,31 ± 0,69; 6,88 ± 0,55 s. O valor de 200 foi o melhor nas duas operações, e entre 8 e 64 as diferenças ficam dentro do desvio. Não apareceu o custo de excesso de tarefas esperado; uma explicação provável é que, com mais partições, cada tarefa termina mais rápido e a carga se equilibra melhor entre os executores (Figura 16, com E6, E7 e E12).

**E9 – Spark SQL × Supabase × MongoDB** (q01–q10, tempo no cliente; Spark SQL sobre os agregados e o recorte no HDFS). Mediana em segundos:

| Motor | q01 | q02 | q03 | q04 | q05 | q06 | q07 | q08 | q09 | q10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Spark SQL | 1,59 | 1,29 | 1,34 | 1,73 | 0,79 | 0,92 | 0,58 | 1,21 | 0,84 | 0,72 |
| Supabase | 0,40 | 0,34 | 0,40 | 0,92 | 0,41 | 0,60 | 0,35 | 0,51 | 0,47 | 0,57 |
| MongoDB | 4,19 | 0,20 | 0,15 | 3,58 | 0,10 | 2,86 | 0,19 | 1,12 | 1,33 | 1,63 |

Os desvios ficam entre 0,03 e 0,37 s, exceto nas q01 (1,94 s) e q02 (0,65 s) do Spark. O Supabase é o mais regular: menos de 1 s em todas, apesar da rede até Oregon. O MongoDB ganha nos agregados pequenos (q02, q03, q05, q07) e perde nas consultas sobre o recorte (q04, q06, q08–q10) e na q01, que depende do `$lookup`. O Spark SQL paga entre 0,6 e 1,7 s de planejamento e agendamento de job mesmo em tabelas pequenas.

**E10 – Rede × servidor.** A latência de rede (mediana de 5 `SELECT 1` ou `ping`) foi de 220 a 308 ms no Supabase e de cerca de 27 ms no MongoDB (um pico de 165 ms na q05). Já o tempo no servidor (`EXPLAIN ANALYZE` e `executionStats`) se inverte: no Supabase vai de 0,3 ms (q07) a 419 ms (q04), e no MongoDB de 2 ms (q07) a 4.046 ms (q01), com 1 a 3 s nas consultas sobre o recorte. No Supabase, a rede supera o servidor em q01–q03, q05 e q07; na q04 o servidor pesa mais e na q06 os dois se equivalem. No MongoDB, domina o processamento (Figura 15). O tempo de servidor do Mongo foi medido num `explain` à parte e, em algumas consultas, passa do tempo no cliente, então deve ser lido como ordem de grandeza.

![Figura 15 – E9/E10: tempo total, latência de rede e tempo no servidor por consulta e motor.](figuras/224_e9_e10_motores.png){width=100%}

**E11 – Tempo de carga** (execução única): Supabase 75,6 s no total, dos quais 62,3 s na fato (`COPY`); MongoDB 399,8 s, dos quais 355,4 s em `internacoes` (`insert_many`). O Mongo foi 5,7× mais lento na fato; uma explicação provável é que ele monta e envia documentos maiores. A carga não foi repetida 5 vezes porque o Atlas M0 já estava com cerca de 480 dos 512 MB; por simetria, a do Supabase também não.

**E12 – Índices** (q01, q04 e q09 com e sem índices secundários; no Supabase, `DROP INDEX` numa transação desfeita com `ROLLBACK`). Supabase com/sem: q01 0,25/0,25 s (as tabelas da q01 não têm índice secundário); q04 0,82/0,95 s; q09 0,77/0,61 s. MongoDB com/sem: q01 3,95 ± 0,38 s / **falha por tempo** (330 s); q04 3,55/2,59 s; q09 1,23/1,15 s. Com 637 mil linhas, as consultas varrem quase tudo e o índice muda pouco ou até atrapalha (q04 no Mongo). A exceção é a q01 do Mongo, que roda sobre os agregados: sem índice, o `$lookup` provavelmente vira uma varredura da `populacao` para cada documento e não termina.

![Figura 16 – E6, E7, E8 e E12: broadcast, cache, partições de shuffle e índices.](figuras/225_e6_e7_e8_e12_ajustes.png){width=88%}

# 9. Discussão

**Quando o distribuído compensa nesta base.** Com 77 milhões de linhas e cerca de 2,4 GB em Parquet, não compensou num host único: o Spark local foi 1,7× mais rápido que o YARN nos dados completos (E1), e o cluster só tem ganho real contra o pandas, que falha por memória. O que fez diferença foram decisões de formato e de modelagem que também valem fora do cluster: Parquet (E4), schema explícito (E3), broadcast (E6) e a Gold pronta (E5). O HDFS e o YARN tendem a compensar quando o dado não cabe na memória e no disco de uma máquina, ou quando há máquinas de verdade: aqui, os 4 executores disputam os mesmos 8 cores, e a eficiência ficou em 51% (E2). Para esta base, a recomendação é **Spark local sobre Parquet para o processamento e a Gold** e um banco relacional para servir. O cluster deveria se tornar necessário com a série histórica completa do SIH (desde 2008), com mais fontes do DATASUS juntas (SIA, SIM) ou com nós físicos separados. O cache (E7) e os índices (E12) não são ganhos automáticos: dependem de memória livre e de consultas seletivas.

**Data warehouse.** A Gold custa um job e 2,43 GB a mais, mas encurta as consultas em 1,6× a 4,4× (E5), deixa as 10 consultas em SQL simples e portável, e permite que os agregados, com poucas dezenas de milhares de linhas, sirvam o painel sem tocar na fato.

**Relacional × documentos.** Para o consumo analítico desta base, o **Supabase** é a melhor escolha: o esquema estrela tem joins baratos sobre dimensões pequenas, ocupa 2,3× menos (o que dá espaço para um recorte maior no mesmo plano gratuito), carrega 5,3× mais rápido e processa as consultas sobre o recorte de 4 a 9× mais rápido no servidor. A desvantagem observada é a rede até Oregon, que domina as consultas curtas e tende a diminuir com um projeto em São Paulo. O **MongoDB** foi mais rápido nas leituras de agregados, pela região próxima, e o documento com dimensões embutidas dispensa joins, mas a duplicação consome a cota de 512 MB e as consultas com `$lookup` ou varredura do recorte são as mais lentas do teste. Ele tende a fazer mais sentido para servir documentos prontos (um painel por município, por exemplo) do que para agregações ad hoc. Os dois são gratuitos; o custo real é o limite de espaço, que neste projeto obrigou a usar um recorte de 4,39% de um ano.

# 10. Limitações e trabalhos futuros

- **Planos gratuitos:** a fato inteira não cabe; o serviço tem só um recorte de 2025 (totais absolutos sobre ele são cerca de 4,4% dos reais), e a série histórica vem dos agregados. O Supabase Free pausa após 7 dias sem uso. Recursos compartilhados aumentam a variação dos tempos, e as regiões diferentes (Oregon × São Paulo) distorcem a comparação de tempo total; por isso o E10 separa rede e servidor.
- **Cluster num host só:** os 6 containers dividem 8 cores e 17 GB, e os benchmarks medem coordenação mais do que paralelismo real. O pandas teve teto de 6 GB (o mesmo do YARN), e não toda a RAM do host. O E11 tem uma única execução, por causa da cota do Atlas.
- **Dados:** 2026 é parcial (até set/2026, sem AC ago–set e RR set), e os últimos meses podem crescer com AIHs apresentadas com atraso. As taxas são brutas (sem padronização por idade), `VAL_TOT` é o reembolso SUS, e não o custo, e a população de anos sem censo é estimada ou interpolada. O SIH não cobre a rede privada.
- **Trabalhos futuros:** taxas padronizadas por idade; série histórica desde 2008 em cluster com nós reais; modelos de risco de óbito; análise de rede dos fluxos entre municípios; Supabase na região de São Paulo para isolar o efeito da rede.

# 11. Referências e fontes de dados

- DATASUS. *Sistema de Informações Hospitalares do SUS (SIH/SUS), arquivos RD*. FTP `ftp.datasus.gov.br/dissemin/publicos/SIHSUS/200801_/Dados/`. Acesso em nov. 2026.
- DATASUS. *Informe Técnico SIH/SUS* (`IT_SIHSUS_1603.pdf`) e tabelas do TabWin (CID-10, municípios).
- IBGE. *SIDRA*: Censo 2022, estimativas de população e IPCA (tabela 1737). `https://sidra.ibge.gov.br`.
- IPEA. *geobr*: malhas municipais e estaduais.
- Apache Software Foundation. *Apache Hadoop 3.4* e *Apache Spark 4.0 Documentation*.
- Supabase. *Documentation*, planos e limites do plano Free. MongoDB. *Atlas M0 limits* e *Aggregation Pipeline*.
- Streamlit. *Documentation* (`st.cache_data`, `st.cache_resource`, `st.secrets`).
- Repositório do projeto: código, `benchmarks/resultados.csv`, `warehouse/consultas.sql`, `supabase/`, `mongodb/` e notebooks `01_ingestao` a `06_visualizacoes`.


<div style="page-break-before: always"></div>

# Anexo A – Relatório da Parte 1

*Texto da Parte 1 (2022–2024) mantido na íntegra; só os títulos e as figuras foram renumerados (A.1, Figura A1...).*

## A.1 Contexto e perguntas

O Sistema de Informações Hospitalares do SUS (SIH/SUS) registra cada internação paga pelo SUS numa Autorização de Internação Hospitalar (AIH). O arquivo reduzido (RD) traz, por AIH, o paciente (idade, sexo, raça/cor, município de residência), o diagnóstico principal (CID-10), o procedimento, as datas, a permanência, o óbito e o valor aprovado. O recorte do projeto cobre as 27 UFs e os 36 meses de 2022 a 2024, num pipeline reprodutível em camadas bronze → silver → gold, com PySpark e PostgreSQL. O trabalho busca um panorama geral e responde a cinco perguntas:

1. **Tendência:** como evoluíram as internações e a taxa bruta por 100 mil habitantes por UF de residência? Há sazonalidade?
2. **Causas:** quais capítulos da CID-10 mais internam?
3. **Valor aprovado:** qual o valor médio aprovado pelo SUS por internação, por UF do hospital?
4. **Permanência e óbito:** como a permanência e a letalidade hospitalar variam por idade, sexo e causa?
5. **Desigualdade regional:** que proporção dos pacientes se interna fora do município onde mora?

## A.2 Fontes e volume

| Fonte | Conteúdo | Acesso |
|---|---|---|
| DATASUS SIH/RD | 972 arquivos `.dbc` (27 UFs × 36 meses) | FTP `ftp.datasus.gov.br` |
| IBGE/SIDRA | população municipal (Censo 2022, estimativa 2024; 2023 interpolado) e IPCA mensal | API SIDRA |
| DATASUS TabWin | CID-10 → capítulo, códigos de município (`.cnv`, largura fixa) | FTP |
| IBGE/geobr | malhas de municípios e UFs | pacote `geobr` |

| Métrica | Valor |
|---|---|
| Arquivos / meses / UFs | 972 / 36 / 27 |
| Linhas (AIHs) | 40.048.092 |
| Colunas no DBF | 113, iguais nos três anos (hash do layout idêntico) |
| Tamanho DBC → Parquet bronze | 3,0 GB → 2,1 GB (snappy, todas as colunas como texto) |
| Silver tipada / gold | 1,6 GB (35 colunas) / fato com 12,7 mi linhas |

O Parquet compensou: num mês de SP (2,67 mi linhas), o CSV ocupa 1.265 MB e o Parquet 129 MB. Ler 4 colunas levou 9,3 s no CSV e 0,8 s no Parquet, porque o formato colunar só lê as colunas pedidas.

**Dificuldades da coleta.** O FTP do DATASUS derruba conexões com frequência (erro `425`). A solução foi gravar o download num `.part`, conferir o tamanho e só então renomear, com 5 tentativas e espera crescente; arquivos completos são pulados ao rodar de novo. O formato `.dbc` (DBF comprimido) exigiu o `pyreaddbc`. A tabela de CID em CSV citada na documentação não existe no FTP, então os capítulos vieram do `.cnv` do TabWin. A tabela 6579 do SIDRA não tem 2022 e 2023, então 2022 veio do Censo e 2023 foi interpolado linearmente. Os metadados de cada arquivo estão em `reports/metadados_coleta.csv`.

## A.3 Problemas de qualidade e decisões

Nenhuma linha foi apagada. Os problemas foram corrigidos, viraram a categoria `ignorado` ou foram marcados com uma flag. O log completo (16 regras) está em `reports/log_limpeza.csv` e é regravado a cada execução.

| Problema | Linhas afetadas | Decisão |
|---|---|---|
| Outlier de `VAL_TOT` (IQR por procedimento) | 4.673.037 | marcado, não removido: procedimentos caros são reais |
| Outlier de `DIAS_PERM` (IQR por procedimento) | 2.829.313 | marcado |
| `RACA_COR` = 99 (sem informação) | 2.778.438 | categoria `ignorado`; 19% em 2022 e 0,02% em 2024 |
| AIH de longa permanência (`IDENT=5`) | 417.700 | fica fora das contagens, porque continua uma internação já contada |
| `DIAS_PERM` ≠ saída − entrada | 413.848 | mantido o valor informado (regra de cobrança do SIH) |
| `VAL_TOT` ≤ 0 | 124.309 | vira nulo nas médias, mas a internação continua nas contagens |
| Idade inválida (> 120 anos ou código 0) | 454 | faixa `ignorado` |
| CID U09/U10 fora da tabela TabWin | 184 | atribuído ao capítulo XXII |

Outras decisões: `UF_ZI` é o município gestor, não a UF; a UF de residência vem de `MUNIC_RES` e a UF do hospital vem do arquivo. Os códigos de município de 7 dígitos foram cortados para 6, e `000000` virou `ignorado`. `VAL_TOT` é o **valor aprovado pelo SUS**, e não o custo real; ele foi deflacionado pelo IPCA para dez/2024. Duplicatas exatas: zero. Todas as repetições de `N_AIH` são AIHs de longa permanência.

## A.4 Resultados

**Q1 — Tendência.** As internações passaram de 12,4 milhões em 2022 para 14,0 milhões em 2024 (+13,4%). A série mostra queda em janeiro e fevereiro e alta de março a agosto (Figura A1). A queda em nov–dez de 2024 é, ao menos em parte, atraso de processamento: AIHs podem ser apresentadas até meses depois. A taxa bruta anual varia de 4.999 internações por 100 mil habitantes em SE a 8.030 no PR (Figura A2). Uma possível explicação para as taxas mais baixas (SE, RJ e outras) é a diferença de cobertura da rede SUS e de planos privados; o projeto não testou essa hipótese.

![Figura A1 – Internações SUS por mês, 2022–2024](figuras/01_internacoes_mensais.png){width=95%}

![Figura A2 – Taxa bruta anual de internações por 100 mil habitantes, por UF de residência](figuras/06_mapa_taxa_uf.png){width=55%}

**Q2 — Causas.** Gravidez, parto e puerpério (cap. XV) lideram com 16,6% das internações. Depois vêm lesões e causas externas (XIX, 11%), aparelho digestivo (XI), respiratório (X) e circulatório (IX) (Figura A3).

![Figura A3 – Capítulos da CID-10 com mais internações](figuras/02_capitulos_cid.png){width=85%}

**Q3 — Valor aprovado.** O valor médio aprovado por internação vai de R\$ 911 (AP) a R\$ 2.089 (SC), a preços de dez/2024 (Figura A4). Uma hipótese, não testada aqui, é a maior oferta de procedimentos de alta complexidade no Sul e Sudeste. O valor acompanha os dias de UTI (ρ = 0,46) mais do que a idade (ρ = 0,19), na correlação de Spearman sobre uma amostra de 2% (figura 5 do notebook da Parte 1).

![Figura A4 – Valor aprovado SUS médio por internação, por UF do hospital](figuras/03_valor_medio_uf_hospital.png){width=90%}

**Q4 — Permanência e óbito.** A permanência mediana sobe de 2 dias (20–29 anos) para 4 dias (80+). Homens ficam mais tempo entre 15 e 69 anos, e a diferença some acima de 70 anos. A letalidade hospitalar cresce com a idade, de 0,4% (5–9 anos) e 0,6% (20–29) para 7,4% (60–69) e 18,4% (80+); menores de 5 anos ficam em 1,6%, pelo peso dos recém-nascidos. Por causa, as doenças infecciosas (cap. I, que inclui sepse) têm a maior letalidade: 20,4% no Sudeste e 6,9% no Norte. Os códigos especiais (XXII, COVID-19) chegam a 17,4% no Centro-Oeste (Figura A5).

![Figura A5 – Letalidade hospitalar (%) por capítulo CID-10 e região de residência](figuras/09_letalidade_cid_regiao.png){width=70%}

**Q5 — Internação fora do município.** Em SE, 60% dos pacientes se internam fora do município onde moram; em PE, 58%; em ES, RN e AL, mais de 50%. No DF, praticamente 0%, porque o DF é um município só (Figura A6). Esses números mostram quanto a internação se concentra nas capitais e nos polos regionais, e o quanto o paciente precisa se deslocar.

![Figura A6 – Proporção de internados fora do município de residência, por UF de residência](figuras/07_fora_municipio.png){width=90%}

O notebook (`notebooks/projeto_final.ipynb`, seção 4) traz também a permanência por idade e sexo, a matriz de correlação e o antes/depois da limpeza. O dashboard em Power BI, montado sobre o schema `dw` do PostgreSQL, segue `reports/tutorial_powerbi.md`.

## A.5 Limitações

- As taxas são **brutas**: o denominador é a população total, sem padronização por idade. UFs mais envelhecidas tendem a ter taxas maiores.
- `VAL_TOT` é o valor de reembolso da tabela SUS, e não o custo real.
- A população de 2023 é interpolada; a de 2024 é estimativa.
- O SIH cobre só internações pagas pelo SUS. A rede privada e os planos de saúde ficam de fora, o que pesa mais nas UFs com mais beneficiários de planos.
- Os últimos meses podem estar incompletos por atraso no envio das AIHs.
- Hadoop (HDFS) e MongoDB não foram usados. Os 40 milhões de linhas cabem em uma máquina com Spark local e Parquet, e o dado é tabular e bem estruturado, o que favorece um banco relacional (PostgreSQL) para o modelo estrela.

## A.6 Próximos passos (Parte 2)

- Taxas padronizadas por idade, usando a população por faixa etária do IBGE.
- Séries temporais com decomposição de sazonalidade e previsão de demanda por UF.
- Modelos de risco de óbito hospitalar (idade, causa, UTI, região).
- Fluxos origem–destino entre municípios (pacientes que se deslocam), com análise de rede.
