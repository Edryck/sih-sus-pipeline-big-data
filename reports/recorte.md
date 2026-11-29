# Recorte da fato para o Supabase e o MongoDB Atlas

## Método

A fato completa (`dw.fato_internacao`, 76.685.601 linhas) não cabe nos planos gratuitos (Supabase 500 MB, Atlas M0 512 MB; orçamento do projeto de 400 MB em cada um). O recorte é a fato de **2025** (14.513.314 linhas), amostrada por hash e materializada em `dw.fato_internacao_recorte` (`/datalake/gold/fato_internacao_recorte/`, particionada por `ano`).

A amostragem usa o hash do id: fica a linha com `pmod(xxhash64(id_internacao, semente), 1.000.000) < fração x 1.000.000`. Escolhi isso no lugar de `sampleBy` porque o hash depende só do id (que é determinístico), não do particionamento nem da ordem de execução: reexecutar dá exatamente as mesmas linhas, e as conferências de igualdade entre Spark, Supabase e MongoDB dependem dos mesmos ids. O hash é uniforme dentro de cada estrato, com a mesma fração em todos.

Para dimensionar, carreguei 100.000 linhas de 2025 (amostra aleatória da fato) em objetos temporários de cada serviço, com os índices planejados, e medi o tamanho:

- **Supabase:** schema `tmp_medicao`, tabela `fato_amostra` com os tipos do plano (`bigint` PK, `smallint`, `integer`, `numeric(12,2)`, `char(1)`, `boolean`), índice em cada FK (`id_tempo`, `id_municipio_res`, `id_municipio_hosp`, `id_cid_capitulo`, `id_faixa_etaria`, `id_carater`) e em `(ano, id_municipio_res)`. Carga via `COPY`, `VACUUM (ANALYZE)` e `pg_total_relation_size`.
- **MongoDB:** coleção `tmp_fato_amostra` com o documento denormalizado (`tempo`, `residencia`, `hospital`, `cid`, `paciente`, `carater`, medidas) e os índices `{tempo.ano, residencia.uf}`, `{tempo.id_tempo}`, `{cid.capitulo}`, `{hospital.uf}`. Carga via `insert_many` em lotes de 10 mil; tamanho = `dataSize + indexSize` (`collStats`).
- Dimensões (5) e agregados (3, com as linhas reais: 37.990, 33.432 e 3.041) foram carregados inteiros nos dois serviços, também com índices, para medir o custo fixo.
- A medição rodou no container `client` (psycopg e pymongo estão lá).
- Tudo foi apagado depois (schema e coleções `tmp_*` conferidos como inexistentes).

## Bytes por linha (100 mil linhas)

| Serviço | Tamanho total | Bytes/linha | Detalhe |
|---|---|---|---|
| Supabase (PostgreSQL) | 18.579.456 | **185,8** | heap 10.551.296 + índices 7.995.392 (inclui a PK) |
| MongoDB Atlas | 46.816.037 | **468,2** | dataSize 37.419.813 + indexSize 9.396.224 |

O MongoDB é o mais caro (2,5x): cada documento repete nome do município, UF, região, capítulo e faixa etária, e o BSON guarda os nomes dos campos em cada documento. Ele manda no orçamento. O `dataSize` é o tamanho sem compressão; o `storageSize` em disco (snappy) foi bem menor (8,7 MB nas 100 mil linhas), então a conta é conservadora.

Custo fixo (dimensões + agregados, `dataSize + indexSize` no Mongo, `pg_total_relation_size` no Postgres):

| Serviço | Dimensões + agregados |
|---|---|
| Supabase | 10.739.712 B (10,7 MB) |
| MongoDB Atlas | 21.206.629 B (21,2 MB) |

## Aritmética do orçamento (serviço mais caro: MongoDB)

Usei MB decimal (1 MB = 10^6 B), o que é um pouco mais conservador que MiB.

- Orçamento total: 400 MB; com margem de 20% = 320,0 MB.
- Menos dimensões + agregados: 320,0 − 21,2 = **298,8 MB** para a fato.
- Linhas: 298.793.371 / 468,16 = **638.229**.
- Fração: 638.229 / 14.513.314 = 0,04397; adotei **0,0439**.

Estimativa com a fração adotada (637.002 linhas): Mongo 298,2 + 21,2 = 319,4 MB (cerca de 80% de 400 MB); Supabase 118,3 + 10,7 = 129,0 MB (cerca de 32% de 400 MB, folga grande).

## Resultado

- Fato 2025: 14.513.314 linhas.
- **Recorte: 637.002 linhas** (4,3891% real, pedida 0,0439). `id_internacao` sem repetição.
- Estratos `uf_hospital x mês` de 2025: **324 de 324** presentes (27 UFs x 12 meses).
- Gerado com `docker compose exec client spark-submit --master yarn --num-executors 4 /work/spark/cut.py --fraction 0.0439`.
- Teste: `tests/test_cut.py` (determinismo com a mesma semente, inclusive após `repartition(7)`, e cobertura de todos os estratos com fração 0,5 numa fixture de 1.000 linhas).

## Por que estratificado

Uma amostra aleatória simples sub-representaria UFs e meses pequenos (alguns estratos têm poucas centenas de internações), e consultas por UF ou por mês poderiam voltar vazias ou com ruído grande. Com o corte por hash e a mesma fração em todos os estratos, cada UF e cada mês mantém a sua proporção real: somas e contagens do recorte escalam de forma uniforme (aproximadamente 1/0,0439) e as distribuições por UF, mês, capítulo e sexo ficam próximas das da fato inteira. A fato não tem `uf_hospital`; ele é derivado de `dim_municipio` pelo `id_municipio_hosp` (código desconhecido, -1, vira o estrato `ignorado`; nenhum caso apareceu em 2025).

## Limites

- O tamanho de cada estrato é aleatório (Bernoulli por hash): a cobertura dos 324 estratos é conferida no fim do `cut.py`, que falha se algum ficar vazio, mas não é garantida por construção para outras frações.
- O recorte só tem 2025; a análise histórica 2022-2026 vem dos agregados completos (`agg_*`), que são carregados inteiros e não do recorte. Totais absolutos calculados sobre o recorte são cerca de 4,4% dos reais.
- Bytes/linha medidos com 100 mil linhas; índices B-tree crescem um pouco mais que linearmente, daí a margem de 20%. O Postgres guarda `n_aih` (varchar(13)), que não está no documento do Mongo pelo desenho do plano.
- O limite de 512 MB do Atlas M0 também conta oplog/metadados; os 20% de margem cobrem isso. A medição real final do recorte carregado (Tasks 5.2 e 5.3) deve confirmar a estimativa.
- O recorte depende só dos ids; se o Gold for reconstruído com a mesma lógica de id, as mesmas linhas entram.
