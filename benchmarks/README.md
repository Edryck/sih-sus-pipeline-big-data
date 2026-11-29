# Benchmarks E1–E12

Resultados em `benchmarks/resultados.csv` (colunas em `COLUMNS`, `run.py`). Uso:

```
python benchmarks/run.py E3 --reps 5                          # experimentos sem Spark
spark-submit --master yarn benchmarks/run.py E2 --reps 5      # experimentos Spark (no container client)
```

## Protocolo

- Cada configuração roda `reps + 1` vezes: a repetição 0 é a fria (`observacao=fria`) e as 5 seguintes são as quentes. Relatório usa mediana e desvio padrão das quentes.
- `tempo_s` com `time.perf_counter`; `memoria_mb` é o pico de RSS da árvore do driver (JVM do spark-submit quando existe, com todos os descendentes; amostra a cada 0,2 s mais uma amostra final); `cpu_pct` é user+system dessa árvore / tempo de parede (pode passar de 100). Os executors ficam de fora: `spark_metrics` devolve `executor_peak_mb` (pico de heap+off-heap via `/allexecutors`), que vai em `observacao` como `exec_peak_mb=...`. Esse pico é acumulado na sessão, por isso cada configuração de executors usa sessão nova. A sessão do Spark deve ter `spark.executor.heartbeatInterval=3s` para o pico aparecer em jobs curtos.
- Spark: ação forçada em toda medição, `spark.catalog.clearCache()` entre repetições (inclusive no E7: cada repetição começa sem cache e recria o `cache()` dentro da medição) e sessão nova a cada configuração de executors. `tarefas` e `shuffle_mb` vêm da REST API da UI: `since = last_job_id(spark)` antes da `fn` e `spark_metrics(spark, since, until)` depois, somando todos os jobs da repetição (AQE gera vários). Se a REST API falhar, as linhas ficam e `observacao` recebe `metricas_indisponiveis`; `executores_concedidos=N` mostra quantos executors o YARN deu de fato.
- Falhas viram resultado: `falha_tempo` (timeout de 30 min), `falha_memoria` (MemoryError, Java OOM, ExecutorLostFailure, Container killed), `falha_cota` (quota do Mongo/Postgres) e `falha_erro` (qualquer outra, mensagem em `observacao`). Depois da primeira falha a configuração para, sem repetir.
- Timeout: a função roda numa thread daemon e o harness desiste de esperar. Thread Python não morre à força, então em Spark passamos `cancel=spark.sparkContext.cancelAllJobs`; fora do Spark a thread órfã fica rodando até acabar.
- Testes de nuvem (E9–E12) numa mesma janela, domingo 2026-11-29 (UTC): E9 17:22–17:28, E10 17:39–17:44 e E12 17:44–17:52. O E10 foi refeito às 17:39 porque a primeira tentativa travou numa conexão ociosa do Supabase (as linhas dela foram descartadas).

## Hardware

- Host: 8 cores, 17 GB de RAM (cerca de 7 GB livres com o sistema em uso).
- Containers (`docs/ambiente.md`): namenode 1 GB, datanode1/2 768 MB cada, resourcemanager 768 MB, nodemanager 6,5 GB (YARN: 6144 MB e 6 vcores), client 3 GB (driver 2g).
- Executors: 896m + 384m de overhead, 1 core; cabem 4. Spark 4.0.1, Hadoop 3.4.3, Java 17, Python 3.12.
- Nuvem: Supabase na AWS us-west-2 (plano free), MongoDB Atlas M0 na AWS sa-east-1, cliente no Brasil (container `client`, na máquina local).

## Plano de testes

| Exp | Hipótese | Configuração |
|---|---|---|
| E1 | PySpark local e no cluster escalam melhor que pandas; pandas estoura memória em 100%. | Leitura e agregação da Silver em 10/25/50/100% dos dados (lista fixa de anos/partições): pandas (pyarrow), PySpark `local[*]`, PySpark YARN com 4 executors. |
| E2 | Mais executors reduzem o tempo, com ganho menor que o linear (shuffle e 8 cores compartilhados). | YARN, dados completos, 1/2/4 executors de 1 core. |
| E3 | Schema explícito é mais rápido que `inferSchema`, que lê o arquivo duas vezes. | Leitura da Bronze em CSV de um ano, com `BRONZE_SCHEMA` vs `inferSchema`. |
| E4 | Parquet é bem menor e mais rápido que CSV; particionar por `uf_hospital` acelera o filtro por UF. | Um ano em CSV, Parquet e Parquet particionado por `uf_hospital`: `disco_mb` (`hdfs dfs -du -s`) e tempo do filtro `uf_hospital='SP'`. |
| E5 | A Gold (estrela) responde mais rápido que montar os joins na Silver a cada consulta. | q01, q03 e q05 na Silver (`sih_rd` + joins na hora) vs Gold. |
| E6 | Broadcast da população do IBGE vence o sort-merge join (sem shuffle da fato). | Join com `broadcast` vs `spark.sql.autoBroadcastJoinThreshold=-1`. |
| E7 | `cache()` da fato compensa a partir da 2ª consulta. | 5 consultas em sequência com `fact.cache()` vs sem. |
| E8 | Há um ponto ótimo de `shuffle.partitions`: poucas subutilizam, muitas pagam overhead de tarefas. | `spark.sql.shuffle.partitions` = 8/32/64/200. |
| E9 | Spark SQL ganha em volume, Supabase em consulta pontual/agregada indexada; Mongo fica entre os dois ou atrás, conforme o pipeline. | q01..q10 (Mongo: subconjunto implementado) no Spark SQL (tabela do recorte), Supabase (`SUPABASE_RO_URL`) e Mongo; tempo do cliente. |
| E10 | A latência de rede responde por boa parte do tempo nas consultas curtas. | Mesmas consultas: `latencia_rede_ms` = mediana de 5 `SELECT 1`/`ping`; `tempo_servidor_ms` do `EXPLAIN (ANALYZE, FORMAT JSON)` e do `executionStats.executionTimeMillis`. |
| E11 | Carga é dominada pela fato; Mongo carrega documentos mais devagar que o COPY do Postgres. | Tempo de carga por serviço (dimensões, fato, agregados). Fase 5 já gravou uma execução; repetir 5x em tabelas/coleção de rascunho só se a cota permitir, senão fica a execução única documentada. |
| E12 | Índices reduzem muito o tempo das consultas seletivas e pouco as que varrem tudo. | q01, q04 e q09 com e sem índices (Supabase: `DROP INDEX`/recriar em transação; Mongo: `drop_index`/`create_index`). |

## Como rodar (dentro do container `client`, `cd /work`)

Pré-requisito único: cópia local da silver, `hdfs dfs -get /datalake/silver/sih_rd/ano=* /work/data/silver_export/` (gitignored). Os experimentos rodam em sequência, nunca em paralelo (o YARN só comporta 4 executors e o metastore Derby aceita uma sessão).

```
python benchmarks/run.py E1 --tech pandas
spark-submit --master local[*] benchmarks/run.py E1
spark-submit --master yarn benchmarks/run.py E1
spark-submit --master yarn benchmarks/run.py E2     # idem E3 ... E8
```

`--smoke` roda só a menor configuração em ~10% dos dados (use com `--reps 1`). Cada configuração anexa suas linhas no CSV assim que termina.

Decisões dos experimentos:
- Operação padrão: ler + `groupBy(uf_residencia, cid_capitulo).count()` + `count()`.
- Fração de dados (E1, E2, E6, E7, E8): conjunto de partições (ano, uf_hospital) escolhido por ordem de `crc32` até somar a fração dos bytes do Parquet; é determinístico e aninhado (10% está dentro de 25%). A fração real vai em `observacao` (`bytes_pct`), porque as partições têm tamanhos diferentes.
- E1 pandas: teto de memória virtual (`RLIMIT_AS`) configurável por `PANDAS_MEM_GB` (padrão 2,5 GiB, que cabe no container `client` de 3 GB; a rodada oficial usou 6 GiB no host, a mesma memória que o YARN tem para os executores), e pool de memória `system` do Arrow, para estourar como `MemoryError`/`falha_memoria` em vez do OOM killer derrubar o processo e perder as linhas.
- E2: um executor tem 1 core; sessão nova por número de executors.
- E3: Bronze de 2025 exportada uma vez para CSV em `/benchmarks/csv_2025` (7,3 GB); schema explícito = `BRONZE_SCHEMA`.
- E4: Silver 2025 em `/benchmarks/e4/{csv,parquet,parquet_uf}` (criados na 1ª execução); CSV lido com schema explícito para o filtro não pagar inferência. `disco_mb` é o tamanho lógico (sem replicação). O Parquet particionado tem 27 arquivos (um por UF) contra 6 do Parquet simples, então parte do ganho/perda vem do número de arquivos pequenos, não só do particionamento.
- E5: um único processo com Hive (Derby). A versão Silver de q01 faz o join com a população do IBGE na hora; q03 (região via `bronze/aux/municipios`, capítulo e descrição extraídos do texto do CID) e q05 (lookup de faixa etária) refazem na hora as mesmas dimensões que o Gold usa, então Silver e Gold comparam o mesmo trabalho.
- E8 roda duas operações: `uf_capitulo` (poucas chaves) e `municipio_mes` (`munic_res` x `ano_mes`, muitas chaves), nos mesmos quatro valores de `shuffle.partitions`; a coluna `consulta` traz `<op>_shuffle_<n>`.
- E6 e E8: AQE desligado, senão o Spark troca o join sozinho e junta as partições do shuffle, e o experimento não mediria nada. `shuffle.partitions` padrão das demais é 64.
- E7: 25% dos dados para o cache caber melhor em 4 x 896m; as 5 consultas rodam em sequência sobre as colunas selecionadas, com o `cache()` dentro da medição. As duas variantes usam a mesma sessão, então `exec_peak_mb` é cumulativo: o da segunda inclui o da primeira. O mesmo vale para as quatro configurações do E8.

## Notas dos experimentos de nuvem (E9–E12)

```
spark-submit --master yarn benchmarks/run.py E9     # Spark SQL + Supabase + Mongo, tempo do cliente
python benchmarks/run.py E10                          # Supabase + Mongo, com latência e tempo do servidor
python benchmarks/run.py E12
```

- E9: q01..q10 nas três tecnologias. Spark SQL usa as tabelas `dw.agg_*` (q01, q02, q03, q05, q07) e `dw.fato_internacao_recorte` (as demais), a mesma fonte da validação entre motores (`warehouse/compare_engines.py`); Supabase usa `SUPABASE_RO_URL` e Mongo `MONGO_RO_URI`, com os pipelines de `mongodb/pipelines.py`. A fonte vai em `observacao`. `memoria_mb` das linhas de Supabase e Mongo do E9 é a da árvore do spark-submit (inclui a JVM do driver), então não serve de comparação; no E10 a medição é só do processo Python.
- E10: são as mesmas consultas do E9, sem o Spark, com `latencia_rede_ms` (mediana de 5 `SELECT 1` no Supabase ou `ping` no Mongo, logo antes de cada configuração) e `tempo_servidor_ms` (`EXPLAIN (ANALYZE, FORMAT JSON)` "Execution Time" no Postgres; `executionTimeMillis` do `explain` de aggregate no Mongo). O explain roda à parte, depois das repetições medidas, uma vez por repetição. `tempo_s` é o tempo do cliente dessa mesma execução. O E9 e o E10 não são a mesma rodada, então o cache do servidor pode diferenciar os dois (a Atlas M0 ficou mais rápida no E10 em q05 e q07).
- E11: execução única, dos loaders da Fase 5 (15 linhas). Não repetimos a carga do Mongo porque a Atlas M0 já usa cerca de 480 MB dos 512 MB de cota; pela mesma razão, e por simetria, a carga do Supabase também não foi repetida 5 vezes.
- E12: Supabase com `DROP INDEX` dos índices secundários das tabelas `dw.*` da consulta dentro de uma transação desfeita com `ROLLBACK` (nenhum dado muda); ao final confere `pg_indexes` contra o início. Mongo com `drop_index` e recriação do mesmo nome e chave nas coleções da consulta (q01 usa também `populacao` no `$lookup`), com verificação dos índices ao final; a consulta roda com `maxTimeMS` de 300 s. As consultas q01 do Supabase não têm índice secundário nas tabelas que usam (`indices_removidos=0`), então com e sem índice são a mesma coisa lá. O q01 do Mongo sem índice não termina em 5 min (`falha_tempo`, esperado: o `$lookup` vira varredura da `populacao` para cada documento).

## Estado

Harness e E1–E12 implementados e executados; resultados em `resultados.csv`.
