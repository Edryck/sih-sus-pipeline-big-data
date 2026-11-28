# Plano de execução do Silver no Spark

Aplicação `application_1795890647136_0003` (YARN, 4 executores de 896m + 384m de overhead), run completo de 77.486.517 linhas em 73 min (19:10 a 20:23, hora do cluster). Dados vindos da History Server (`http://localhost:18080/api/v1/applications/application_1795890647136_0003/stages`).
O `explain("formatted")` abaixo vem de um `--dry-run` (`--anos 2021 --ufs AC`) que monta o mesmo plano sem gravar nada.

## Stages do run completo

Só os stages com mais de 1 task ou relevantes; os de 1 task com 0 s (leitura das tabelas auxiliares) foram omitidos. Duração em segundos (submissão até conclusão).

| Stage | Nome | Duração (s) | Shuffle read (MB) | Shuffle write (MB) | Tasks |
|---|---|---|---|---|---|
| 1 | toPandas at /work/src/tratamento.py:11 | 3 | 0 | 0 | 1 |
| 2 | parquet at NativeMethodAccessorImpl.ja | 5 | 0 | 0 | 4 |
| 8 | $anonfun$withThreadLocalCaptured$2 at  | 14 | 0 | 0 | 43 |
| 11 | $anonfun$withThreadLocalCaptured$2 at  | 1173 | 0 | 26,824 | 43 |
| 13 | count at NativeMethodAccessorImpl.java | 736 | 26,824 | 0 | 64 |
| 15 | $anonfun$withThreadLocalCaptured$2 at  | 6 | 0 | 0 | 64 |
| 22 | first at /work/src/tratamento.py:206 | 2 | 0 | 0 | 4 |
| 23 | first at /work/src/tratamento.py:206 | 3 | 0 | 0 | 4 |
| 31 | first at /work/src/tratamento.py:206 | 143 | 0 | 24 | 64 |
| 32 | first at /work/src/tratamento.py:206 | 281 | 0 | 110 | 64 |
| 34 | first at /work/src/tratamento.py:206 | 151 | 24 | 0 | 5 |
| 36 | first at /work/src/tratamento.py:206 | 25 | 110 | 0 | 5 |
| 38 | first at /work/src/tratamento.py:206 | 1573 | 0 | 0 | 64 |
| 40 | first at /work/src/tratamento.py:206 | 47 | 0 | 0 | 64 |
| 49 | $anonfun$withThreadLocalCaptured$2 at  | 101 | 0 | 9,724 | 64 |
| 52 | $anonfun$withThreadLocalCaptured$2 at  | 345 | 9,724 | 0 | 59 |

## Onde estão os shuffles e por quê

- **Stage 11 → 13 (dedup, `dropDuplicates` nas 113 colunas + uf)**: o maior shuffle do job, ~26,8 GB escritos e relidos. Hash por todas as colunas é inevitável: duas linhas só são duplicadas se coincidirem em tudo. Leva ~32 min (19:11 a 19:43) e é o motivo de persistir o resultado só com as 21 colunas úteis (`DISK_ONLY`): os passos seguintes não refazem esse shuffle.
- **Stages 31/32 → 34/36 (percentis por procedimento, `flag_iqr`)**: `groupBy(proc_rea)` + `percentile_approx` para `val_tot` e `dias_perm`; shuffle pequeno (24 MB e 110 MB) porque só passam as colunas agregadas. O resultado (quartis por procedimento) é pequeno e volta como **broadcast join** na tabela grande.
- **Stage 38 (agregação de qualidade, `first` em tratamento.py)**: sem shuffle, mas é o stage mais caro em CPU (6.212 s de tempo de executor, ~26 min): materializa o cache pós-joins (`persist DISK_ONLY`) e calcula os contadores do log de limpeza numa passada só.
- **Stages 49 → 52 (escrita)**: `repartition("ano", "uf_hospital")` gera shuffle de ~9,7 GB para que cada partição de saída vire poucos arquivos (um por `ano/uf_hospital`) em vez de 64 arquivos pequenos por partição.
- **Joins com IPCA, CID, municípios e população**: nenhum shuffle. Todas as tabelas são pequenas (milhares a poucas dezenas de milhares de linhas), então o Spark usa `BroadcastHashJoin` (`F.broadcast` explícito): o lado pequeno é enviado a cada executor e a tabela de 77 milhões de linhas não se move.

## explain("formatted") do write principal (resumo)

Árvore do plano físico (`--dry-run`, topo). O `Exchange` final é o `repartition(ano, uf_hospital)` que alimenta o `partitionBy`; cada `BroadcastHashJoin` abaixo dele é uma das tabelas pequenas (CID, municípios, população, IPCA, quartis do `flag_iqr`). Os blocos repetidos mais abaixo no plano completo são o `flag_iqr` relendo o DataFrame para calcular os quartis (no run real isso lê do cache `DISK_ONLY`, não recalcula).

```
== Physical Plan ==
AdaptiveSparkPlan (112)
+- Exchange (111)
   +- Project (110)
      +- BroadcastHashJoin LeftOuter BuildRight (109)
         :- Project (74)
         :  +- BroadcastHashJoin LeftOuter BuildRight (73)
         :     :- Project (38)
         :     :  +- BroadcastHashJoin LeftOuter BuildRight (37)
         :     :     :- Project (33)
         :     :     :  +- BroadcastHashJoin LeftOuter BuildRight (32)
         :     :     :     :- Project (27)
         :     :     :     :  +- BroadcastHashJoin LeftOuter BuildRight (26)
         :     :     :     :     :- Project (21)
```

Join com população (nó 32 do plano; chave composta município de residência + ano):

```
(32) BroadcastHashJoin
Left keys [2]: [munic_res#1013, cast(ano_cmpt#1010 as int)]
Right keys [2]: [munic_res#1004, ano_cmpt#1005]
Join type: LeftOuter
Join condition: None
```

Lado direito: `BroadcastExchange (31)` sobre `Scan parquet populacao_municipio_ano.parquet`. Plano completo em `reports/spark_silver_explain.txt`.

## Prints para o relatório (History Server, `http://localhost:18080/history/application_1795890647136_0003/`)

1. `/jobs/`: lista de jobs com a linha do tempo (Event Timeline) mostrando os executores.
2. `/stages/`: tabela de stages ordenada por duração (dedup 11 e 13, 38 e 49/52 no topo).
3. `/stages/stage/?id=11&attempt=0`: Summary Metrics e shuffle write de 26 GB.
4. `/stages/stage/?id=38&attempt=0`: distribuição de tasks (skew) do stage mais caro.
5. `/SQL/` e a execução do write principal: DAG com os `BroadcastHashJoin` e o `Exchange` final.
6. `/executors/`: 4 executores, GC time, shuffle read/write por executor.
7. `/storage/`: RDD persistido em `DISK_ONLY` (tamanho em disco do cache).
