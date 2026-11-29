-- q01: Qual a taxa anual de internação por 100 mil habitantes em cada UF de residência (2021-2025)?
-- população vem de agg_anual_municipio (única tabela do dw com população); só entram municípios-ano com
-- população conhecida, pra numerador e denominador serem do mesmo conjunto. Município sem internação
-- no ano fica na população com 0 internações (LEFT JOIN)
WITH internacoes AS (
    SELECT f.id_municipio_res, t.ano, COUNT(*) AS internacoes
    FROM fato_internacao f
    JOIN dim_tempo t ON t.id_tempo = f.id_tempo
    WHERE t.ano BETWEEN 2021 AND 2025
    GROUP BY f.id_municipio_res, t.ano
)
SELECT m.uf, p.ano, SUM(COALESCE(i.internacoes, 0)) AS internacoes, SUM(p.populacao) AS populacao,
       ROUND(SUM(COALESCE(i.internacoes, 0)) * 100000.0 / SUM(p.populacao), 1) AS taxa_100k
FROM agg_anual_municipio p
JOIN dim_municipio m ON m.id_municipio = p.id_municipio_res
LEFT JOIN internacoes i ON i.id_municipio_res = p.id_municipio_res AND i.ano = p.ano
WHERE p.ano BETWEEN 2021 AND 2025 AND p.populacao IS NOT NULL AND m.uf <> 'ignorado'
GROUP BY m.uf, p.ano
ORDER BY p.ano, taxa_100k DESC;

-- q02: Existe sazonalidade? Média de internações por mês do ano (2021-2025)
WITH mensal AS (
    SELECT t.ano, t.mes, t.nome_mes, COUNT(*) AS internacoes
    FROM fato_internacao f
    JOIN dim_tempo t ON t.id_tempo = f.id_tempo
    WHERE t.ano BETWEEN 2021 AND 2025
    GROUP BY t.ano, t.mes, t.nome_mes
)
SELECT mes, nome_mes, ROUND(AVG(internacoes), 0) AS media_internacoes, COUNT(*) AS anos
FROM mensal
GROUP BY mes, nome_mes
ORDER BY mes;

-- q03: Quais os 5 capítulos da CID com mais internações em cada região de residência (2021-2025)?
WITH contagem AS (
    SELECT m.regiao, c.capitulo, c.descricao, COUNT(*) AS internacoes
    FROM fato_internacao f
    JOIN dim_tempo t ON t.id_tempo = f.id_tempo
    JOIN dim_municipio m ON m.id_municipio = f.id_municipio_res
    JOIN dim_cid_capitulo c ON c.id_cid_capitulo = f.id_cid_capitulo
    WHERE t.ano BETWEEN 2021 AND 2025 AND m.regiao <> 'ignorado' AND c.capitulo <> 'ignorado'
    GROUP BY m.regiao, c.capitulo, c.descricao
),
ranking AS (
    SELECT regiao, capitulo, descricao, internacoes,
           ROW_NUMBER() OVER (PARTITION BY regiao ORDER BY internacoes DESC) AS posicao
    FROM contagem
)
SELECT regiao, posicao, capitulo, descricao, internacoes
FROM ranking
WHERE posicao <= 5
ORDER BY regiao, posicao;

-- q04: Qual o valor médio aprovado (nominal e real) por UF do hospital e capítulo da CID (2021-2025)?
SELECT m.uf AS uf_hospital, c.capitulo, COUNT(f.val_tot) AS internacoes_com_valor,
       ROUND(AVG(f.val_tot), 2) AS valor_medio_nominal,
       ROUND(AVG(f.val_tot_real), 2) AS valor_medio_real
FROM fato_internacao f
JOIN dim_tempo t ON t.id_tempo = f.id_tempo
JOIN dim_municipio m ON m.id_municipio = f.id_municipio_hosp
JOIN dim_cid_capitulo c ON c.id_cid_capitulo = f.id_cid_capitulo
WHERE t.ano BETWEEN 2021 AND 2025 AND m.uf <> 'ignorado' AND c.capitulo <> 'ignorado'
GROUP BY m.uf, c.capitulo
ORDER BY m.uf, c.capitulo;

-- q05: Qual a permanência média e a taxa de óbito por faixa etária e sexo (2021-2025)?
-- sexo ignorado (I) fica de fora
SELECT fx.ordem, fx.faixa, f.sexo, COUNT(*) AS internacoes,
       ROUND(AVG(f.dias_perm), 2) AS permanencia_media_dias,
       ROUND(100.0 * SUM(CASE WHEN f.obito THEN 1 ELSE 0 END) / COUNT(f.obito), 2) AS taxa_obito_pct
FROM fato_internacao f
JOIN dim_tempo t ON t.id_tempo = f.id_tempo
JOIN dim_faixa_etaria fx ON fx.id_faixa_etaria = f.id_faixa_etaria
WHERE t.ano BETWEEN 2021 AND 2025 AND f.sexo IN ('M', 'F')
GROUP BY fx.ordem, fx.faixa, f.sexo
ORDER BY fx.ordem, f.sexo;

-- q06: Que % das internações acontece fora do município de residência, por UF de residência e ano?
-- denominador só conta internações com os dois municípios conhecidos (internado_fora_municipio não nulo)
SELECT m.uf, t.ano, COUNT(f.internado_fora_municipio) AS internacoes_validas,
       ROUND(100.0 * SUM(CASE WHEN f.internado_fora_municipio THEN 1 ELSE 0 END)
             / COUNT(f.internado_fora_municipio), 2) AS pct_fora_municipio
FROM fato_internacao f
JOIN dim_tempo t ON t.id_tempo = f.id_tempo
JOIN dim_municipio m ON m.id_municipio = f.id_municipio_res
WHERE t.ano BETWEEN 2021 AND 2025 AND m.uf <> 'ignorado'
GROUP BY m.uf, t.ano
ORDER BY m.uf, t.ano;

-- q07: Pandemia: como variaram as internações dos capítulos I (infecciosas) e X (respiratórias), 2021 vs 2025?
SELECT c.capitulo, c.descricao,
       SUM(CASE WHEN t.ano = 2021 THEN 1 ELSE 0 END) AS internacoes_2021,
       SUM(CASE WHEN t.ano = 2025 THEN 1 ELSE 0 END) AS internacoes_2025,
       ROUND(100.0 * (SUM(CASE WHEN t.ano = 2025 THEN 1 ELSE 0 END) - SUM(CASE WHEN t.ano = 2021 THEN 1 ELSE 0 END))
             / NULLIF(SUM(CASE WHEN t.ano = 2021 THEN 1 ELSE 0 END), 0), 2) AS variacao_pct
FROM fato_internacao f
JOIN dim_tempo t ON t.id_tempo = f.id_tempo
JOIN dim_cid_capitulo c ON c.id_cid_capitulo = f.id_cid_capitulo
WHERE t.ano IN (2021, 2025) AND c.capitulo IN ('I', 'X')
GROUP BY c.capitulo, c.descricao
ORDER BY c.capitulo;

-- q08: Como evolui o caráter do atendimento (eletivo x urgência) por ano? As eletivas voltaram após a pandemia?
SELECT t.ano, ca.descricao AS carater, COUNT(*) AS internacoes,
       ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (PARTITION BY t.ano), 2) AS pct_do_ano
FROM fato_internacao f
JOIN dim_tempo t ON t.id_tempo = f.id_tempo
JOIN dim_carater ca ON ca.id_carater = f.id_carater
WHERE t.ano BETWEEN 2021 AND 2025
GROUP BY t.ano, ca.descricao
ORDER BY t.ano, internacoes DESC;

-- q09: Quais os 20 maiores fluxos de pacientes entre UFs (UF de residência -> UF do hospital, UFs diferentes)?
SELECT mr.uf AS uf_residencia, mh.uf AS uf_hospital, COUNT(*) AS internacoes
FROM fato_internacao f
JOIN dim_tempo t ON t.id_tempo = f.id_tempo
JOIN dim_municipio mr ON mr.id_municipio = f.id_municipio_res
JOIN dim_municipio mh ON mh.id_municipio = f.id_municipio_hosp
WHERE t.ano BETWEEN 2021 AND 2025
  AND mr.uf <> 'ignorado' AND mh.uf <> 'ignorado' AND mr.uf <> mh.uf
GROUP BY mr.uf, mh.uf
ORDER BY internacoes DESC, mr.uf, mh.uf
LIMIT 20;

-- q10: Quais municípios (do hospital) têm a maior taxa de óbito hospitalar em 2025, com pelo menos 1000 internações?
SELECT m.nome AS municipio, m.uf, COUNT(*) AS internacoes,
       SUM(CASE WHEN f.obito THEN 1 ELSE 0 END) AS obitos,
       ROUND(100.0 * SUM(CASE WHEN f.obito THEN 1 ELSE 0 END) / COUNT(*), 2) AS taxa_obito_pct
FROM fato_internacao f
JOIN dim_tempo t ON t.id_tempo = f.id_tempo
JOIN dim_municipio m ON m.id_municipio = f.id_municipio_hosp
WHERE t.ano = 2025 AND m.uf <> 'ignorado'
GROUP BY m.id_municipio, m.nome, m.uf
HAVING COUNT(*) >= 1000
ORDER BY taxa_obito_pct DESC, internacoes DESC, m.nome
LIMIT 50;
