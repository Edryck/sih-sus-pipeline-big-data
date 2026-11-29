# Comparação dos modelos: Spark SQL × Supabase × MongoDB

As 10 consultas analíticas rodam nos três motores com o mesmo resultado (`validacao_motores.csv`, `warehouse/compare_engines.py`). q01, q02, q03, q05 e q07 usam os agregados do período completo (2021-2025). q04, q06, q08, q09 e q10 usam o recorte de 2025 (637.002 internações). A comparação ordena as linhas, arredonda os numéricos a 2 casas e aceita tolerância de 0,01.

| Aspecto | Spark SQL (Hive / Parquet) | Supabase (PostgreSQL) | MongoDB (Atlas) |
|---|---|---|---|
| Modelagem | Estrela no catálogo `dw`: fato particionada por ano e 5 dimensões em Parquet no HDFS, mais 3 agregados | Mesma estrela relacional, com PK/FK, índices e uma view materializada, além dos 3 agregados | Documentos: `internacoes` com as dimensões embutidas (tempo, residência, hospital, CID, faixa, caráter); 3 coleções de agregados; `populacao` referenciada |
| Linguagem | SQL (Spark SQL) | SQL (PostgreSQL) | Aggregation pipeline (JSON) |
| As 10 consultas | O mesmo SQL do Supabase roda sem mudança de dialeto (só troca `fato_internacao` por `fato_internacao_recorte`, ver abaixo) | Natural: joins e janelas (`ROW_NUMBER`, `SUM() OVER`) diretos | Todas portadas. Sem joins nas consultas do recorte (dimensões já no documento), mas q01 precisa de `$lookup` com `populacao`, q03 de `$group`/`$slice`/`$unwind` para o top-5 e q08 de `$setWindowFields`. Mais verboso |
| Tamanho | Parquet no HDFS: fato completa 2,43 GB e recorte 21,4 MB (sem replicação; `tamanhos.csv`) | 141,8 MB no total (fato do recorte: 117,8 MB) | 327,4 MB no total (`internacoes`: 302,2 MB), cerca de 2,3x o Supabase |
| Tempo de carga (E11) | Gold gerada por job Spark (fora do E11) | 75,6 s no total; fato 62,3 s | 399,8 s no total; `internacoes` 355,4 s (cerca de 5,7x o Supabase) |
| Limitações | Latência de job, sem índices; metastore Derby aceita uma sessão por vez | Plano gratuito não comporta os 76,7 mi da fato, por isso o recorte e os agregados; escala vertical | Documentos grandes por causa da duplicação das dimensões; joins só via `$lookup`; q10 e q09 exigem desempate explícito na ordenação |

## Embutir ou referenciar

As dimensões ficam embutidas em `internacoes` porque são pequenas (7 a 5.573 linhas), imutáveis dentro do período e sempre lidas junto com o fato. Assim q04, q06, q08, q09 e q10 rodam sem `$lookup`. O custo é a duplicação, que explica parte do tamanho maior. `populacao` fica em coleção própria e é referenciada, porque é um dado externo, por município e ano, e só a q01 o usa. Embutir a população repetiria o mesmo valor em todas as internações do município no ano.

## Ajustes feitos na validação

- Spark: a mesma consulta do Supabase roda no catálogo `dw` (agregados) ou com `dw.fato_internacao` trocada por `dw.fato_internacao_recorte` (recorte). Nenhuma outra adaptação de dialeto foi necessária.
- q09: o top 20 empatava na 20ª posição (69 internações) e cada motor desempatava de um jeito. O SQL ganhou `ORDER BY internacoes DESC, mr.uf, mh.uf`, igual ao pipeline Mongo.
