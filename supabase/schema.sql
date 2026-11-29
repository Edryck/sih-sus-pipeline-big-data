DROP SCHEMA IF EXISTS dw CASCADE;
CREATE SCHEMA dw;

CREATE TABLE dw.dim_tempo (
    id_tempo integer PRIMARY KEY,
    ano integer NOT NULL,
    mes integer NOT NULL,
    trimestre integer NOT NULL,
    parcial boolean NOT NULL,
    nome_mes text NOT NULL
);

CREATE TABLE dw.dim_municipio (
    id_municipio integer PRIMARY KEY,
    cod_municipio_6 text,
    nome text NOT NULL,
    uf text,
    regiao text,
    lat double precision,
    lon double precision
);

CREATE TABLE dw.dim_cid_capitulo (
    id_cid_capitulo integer PRIMARY KEY,
    capitulo text NOT NULL,
    descricao text
);

CREATE TABLE dw.dim_faixa_etaria (
    id_faixa_etaria integer PRIMARY KEY,
    faixa text NOT NULL,
    ordem integer NOT NULL
);

CREATE TABLE dw.dim_carater (
    id_carater integer PRIMARY KEY,
    codigo text,
    descricao text NOT NULL
);

-- recorte de 2025 (hash do id_internacao); a fato completa (76,7 mi) não cabe no plano gratuito
CREATE TABLE dw.fato_internacao (
    id_internacao bigint PRIMARY KEY,
    n_aih text,
    id_tempo integer NOT NULL REFERENCES dw.dim_tempo,
    id_municipio_res integer NOT NULL REFERENCES dw.dim_municipio,
    id_municipio_hosp integer NOT NULL REFERENCES dw.dim_municipio,
    id_cid_capitulo integer NOT NULL REFERENCES dw.dim_cid_capitulo,
    id_faixa_etaria integer NOT NULL REFERENCES dw.dim_faixa_etaria,
    id_carater integer NOT NULL REFERENCES dw.dim_carater,
    sexo char(1),
    val_tot numeric(12,2),
    val_tot_real numeric(12,2),
    dias_perm integer,
    obito boolean,
    internado_fora_municipio boolean,
    ano smallint NOT NULL
);

CREATE INDEX ix_fato_tempo ON dw.fato_internacao (id_tempo);
CREATE INDEX ix_fato_mun_res ON dw.fato_internacao (id_municipio_res);
CREATE INDEX ix_fato_mun_hosp ON dw.fato_internacao (id_municipio_hosp);
CREATE INDEX ix_fato_cid ON dw.fato_internacao (id_cid_capitulo);
CREATE INDEX ix_fato_faixa ON dw.fato_internacao (id_faixa_etaria);
CREATE INDEX ix_fato_carater ON dw.fato_internacao (id_carater);
CREATE INDEX ix_fato_ano_mun_res ON dw.fato_internacao (ano, id_municipio_res);

-- agregados do período completo (2021-2026): a fato aqui é só um recorte, então entram como tabela
CREATE TABLE dw.agg_mensal_uf_capitulo (
    id_tempo integer NOT NULL,
    ano_mes char(7) NOT NULL,
    uf_residencia text NOT NULL,
    regiao_residencia text,
    id_cid_capitulo integer NOT NULL,
    capitulo text,
    internacoes bigint NOT NULL,
    obitos bigint,
    soma_val_tot numeric(18,2),
    soma_val_tot_real numeric(18,2),
    n_val_tot bigint,
    n_val_tot_real bigint,
    soma_dias_perm bigint,
    fora_municipio bigint
);
CREATE INDEX ix_agg_mensal_tempo ON dw.agg_mensal_uf_capitulo (id_tempo, uf_residencia);

CREATE TABLE dw.agg_anual_municipio (
    ano smallint NOT NULL,
    id_municipio_res integer NOT NULL,
    uf text,
    regiao text,
    internacoes bigint NOT NULL,
    obitos bigint,
    populacao bigint,
    taxa_100k double precision,
    PRIMARY KEY (ano, id_municipio_res)
);

CREATE TABLE dw.agg_anual_capitulo_faixa_sexo (
    ano smallint NOT NULL,
    id_cid_capitulo integer NOT NULL,
    id_faixa_etaria integer NOT NULL,
    sexo char(1) NOT NULL,
    internacoes bigint NOT NULL,
    obitos bigint,
    taxa_mortalidade double precision,
    media_dias_perm double precision,
    soma_dias_perm bigint,
    n_dias_perm bigint,
    PRIMARY KEY (ano, id_cid_capitulo, id_faixa_etaria, sexo)
);

CREATE MATERIALIZED VIEW dw.mv_mensal_capitulo_recorte AS
SELECT f.id_tempo, COALESCE(m.uf, 'ignorado') AS uf_residencia, f.id_cid_capitulo,
       COUNT(*) AS internacoes,
       SUM(CASE WHEN f.obito THEN 1 ELSE 0 END) AS obitos,
       SUM(f.val_tot) AS soma_val_tot,
       SUM(f.dias_perm) AS soma_dias_perm
FROM dw.fato_internacao f
JOIN dw.dim_municipio m ON m.id_municipio = f.id_municipio_res
GROUP BY f.id_tempo, COALESCE(m.uf, 'ignorado'), f.id_cid_capitulo;
CREATE UNIQUE INDEX ix_mv_mensal ON dw.mv_mensal_capitulo_recorte (id_tempo, uf_residencia, id_cid_capitulo);
