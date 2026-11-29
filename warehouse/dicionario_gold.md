# Dicionário de dados da Gold (catálogo `dw`)

Modelo estrela sobre a Silver (`sih_rd`, SIH/SUS RD, 2021 a set/2026). Diagrama em `modelo_estrela.png` (fonte em `modelo_estrela.dbml`).
Nota: o `main()` de `src/gold.py` é o caminho da Parte 1 (`fato_internacao_mensal`, `populacao_municipio_ano`, local + PostgreSQL) e não faz parte do `dw` da Parte 2; as tabelas daqui são geradas por `spark/gold.py`.

Código `-1` (ou `ignorado`) nas dimensões marca valor ausente/inválido na origem.

## fato_internacao (76.685.601 linhas, particionada por `ano`)

Uma linha por internação. AIH de longa permanência (IDENT=5) fica de fora por ser continuação.

| Coluna | Tipo | Descrição | Origem |
|---|---|---|---|
| id_internacao | bigint | Chave substituta da internação | `xxhash64` de n_aih, ano_mes, uf_hospital, cnes, ident, dt_inter, dt_saida, proc_rea, val_tot, munic_res |
| n_aih | string | Número da AIH | Silver `n_aih` |
| id_tempo | int | FK para dim_tempo (AAAAMM) | Silver `ano_mes` sem o hífen |
| id_municipio_res | int | FK para dim_municipio, município de residência | Silver `munic_res` (-1 se ausente/fora da tabela) |
| id_municipio_hosp | int | FK para dim_municipio, município do hospital | Silver `munic_mov` (-1 se ausente) |
| id_cid_capitulo | int | FK para dim_cid_capitulo | Silver `cid_capitulo` |
| id_faixa_etaria | int | FK para dim_faixa_etaria | Silver `faixa_etaria` (12 = ignorado) |
| id_carater | int | FK para dim_carater | Silver `car_int` |
| sexo | string | M, F ou I (ignorado) | Silver `sexo` (masculino/feminino) |
| val_tot | double | Valor total aprovado, nominal (R$) | Silver `val_tot` |
| val_tot_real | double | Valor total corrigido para preços reais | Silver `val_tot_real` |
| dias_perm | int | Dias de permanência | Silver `dias_perm` |
| obito | boolean | Internação terminou em óbito | Silver `obito` |
| internado_fora_municipio | boolean | Residência diferente do município do hospital; nulo se algum dos dois é ignorado | Derivada: `id_municipio_res <> id_municipio_hosp` |
| ano | smallint | Ano da internação (coluna de partição) | Silver `ano` |

## dim_tempo

| Coluna | Tipo | Descrição | Origem |
|---|---|---|---|
| id_tempo | int | Chave AAAAMM | Silver `ano_mes` |
| ano | int | Ano | Derivada de `ano_mes` |
| mes | int | Mês (1 a 12) | Derivada de `ano_mes` |
| trimestre | int | Trimestre (1 a 4) | Derivada: `ceil(mes / 3)` |
| parcial | boolean | Ano incompleto (2026) | Derivada: `ano = 2026` |
| nome_mes | string | Nome do mês em português | Derivada de `mes` |

## dim_municipio

| Coluna | Tipo | Descrição | Origem |
|---|---|---|---|
| id_municipio | int | Código IBGE de 6 dígitos; -1 = ignorado | Bronze `aux/municipios` (`cod_municipio_6`) |
| cod_municipio_6 | string | Código IBGE de 6 dígitos como texto | Bronze `aux/municipios` |
| nome | string | Nome do município | Bronze `aux/municipios` |
| uf | string | Sigla da UF | Derivada dos 2 primeiros dígitos do código |
| regiao | string | Região do país | Derivada do 1º dígito do código |
| lat | double | Latitude do centróide | Malha municipal (gpkg), centróide em SIRGAS 2000 |
| lon | double | Longitude do centróide | Malha municipal (gpkg) |

O id `0` ("Ignorado ou exterior") vem da tabela de municípios com `uf`, `regiao`, `lat` e `lon` nulos; o `-1` usa `ignorado`.

## dim_cid_capitulo

| Coluna | Tipo | Descrição | Origem |
|---|---|---|---|
| id_cid_capitulo | int | Número do capítulo (I=1 ... XXII=22); -1 = ignorado | Derivada do algarismo romano |
| capitulo | string | Algarismo romano do capítulo | Silver `cid_capitulo` (parte antes do ponto) |
| descricao | string | Descrição do capítulo | Silver `cid_capitulo` (parte depois do ponto) |

## dim_faixa_etaria

| Coluna | Tipo | Descrição | Origem |
|---|---|---|---|
| id_faixa_etaria | int | Chave (1 a 12) | Derivada da ordem das faixas |
| faixa | string | Faixa etária (0-4, 5-9, ..., 80+, ignorado) | Silver `faixa_etaria` |
| ordem | int | Ordem de exibição | Derivada |

## dim_carater

| Coluna | Tipo | Descrição | Origem |
|---|---|---|---|
| id_carater | int | Chave (1 a 6; -1 = ignorado) | Derivada de `codigo` |
| codigo | string | Código do caráter de atendimento (01 a 06) | Silver `car_int` |
| descricao | string | Eletivo, urgência, tipos de acidente... | Tabela de domínio do SIH |

## agg_mensal_uf_capitulo

Agregado por mês, UF de residência e capítulo.

| Coluna | Tipo | Descrição | Origem |
|---|---|---|---|
| id_tempo | int | Mês (AAAAMM) | fato_internacao |
| ano_mes | string | Mês no formato AAAA-MM | dim_tempo |
| uf_residencia | string | UF de residência (`ignorado` se ausente) | dim_municipio |
| regiao_residencia | string | Região de residência | dim_municipio |
| id_cid_capitulo | int | Capítulo da CID | fato_internacao |
| capitulo | string | Algarismo romano | dim_cid_capitulo |
| internacoes | bigint | Contagem de internações | `count(*)` |
| obitos | bigint | Contagem de óbitos | `sum(obito)` |
| soma_val_tot | double | Soma do valor nominal | `sum(val_tot)` |
| soma_val_tot_real | double | Soma do valor real | `sum(val_tot_real)` |
| n_val_tot | bigint | Linhas com valor nominal não nulo | `count(val_tot)` |
| n_val_tot_real | bigint | Linhas com valor real não nulo | `count(val_tot_real)` |
| soma_dias_perm | bigint | Soma dos dias de permanência | `sum(dias_perm)` |
| fora_municipio | bigint | Internações fora do município de residência | `count` dos `internado_fora_municipio` verdadeiros |

## agg_anual_municipio

Uma linha por município e ano (municípios sem internação entram com 0).

| Coluna | Tipo | Descrição | Origem |
|---|---|---|---|
| ano | smallint | Ano | fato_internacao |
| id_municipio_res | int | Município de residência | fato_internacao / dim_municipio |
| uf | string | UF | dim_municipio |
| regiao | string | Região | dim_municipio |
| internacoes | bigint | Internações de residentes | `count(*)` |
| obitos | bigint | Óbitos | `sum(obito)` |
| populacao | bigint | População estimada do ano | Bronze IBGE `populacao_municipio_ano` |
| taxa_100k | double | Internações por 100 mil habitantes | `internacoes / populacao * 100000` |

## agg_anual_capitulo_faixa_sexo

| Coluna | Tipo | Descrição | Origem |
|---|---|---|---|
| ano | smallint | Ano | fato_internacao |
| id_cid_capitulo | int | Capítulo da CID | fato_internacao |
| id_faixa_etaria | int | Faixa etária | fato_internacao |
| sexo | string | M, F ou I | fato_internacao |
| internacoes | bigint | Internações | `count(*)` |
| obitos | bigint | Óbitos | `sum(obito)` |
| taxa_mortalidade | double | Fração de óbitos (0 a 1) | `obitos / internacoes` |
| media_dias_perm | double | Permanência média | `avg(dias_perm)` |
| soma_dias_perm | bigint | Soma dos dias | `sum(dias_perm)` |
| n_dias_perm | bigint | Linhas com `dias_perm` não nulo | `count(dias_perm)` |
