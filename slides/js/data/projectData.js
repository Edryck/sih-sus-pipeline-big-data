export const SOURCE_NOTE = "Fonte: repositório sih-sus-pipeline-big-data (reports/relatorio.md, warehouse/resultados, benchmarks/resultados.csv)";

export const PART1 = {
  records: 40048092,
  files: 972,
  months: 36,
  states: 27,
  columns: 113,
  years: "2022 — 2024",
  dbcGb: 3.0,
  bronzeParquetGb: 2.1,
  silverGb: 1.6,
  silverColumns: 35,
  goldFactRows: 12742448,
  goldFactSum: 39630392,
  spMonthCsvMb: 1265,
  spMonthParquetMb: 129,
  spMonthCsvReadS: 9.3,
  spMonthParquetReadS: 0.8,
  admissions2022: 12.4,
  admissions2024: 14.0,
};

export const PART2 = {
  rows: 77486517,
  period: "jan/2021 — set/2026",
  files: 1860,
  factRows: 76685601,
  factGb: 2.43,
  bronzeHdfsGb: 3.65,
  cutRows: 637002,
  cutPct: 4.39,
  supabaseMb: 141.8,
  mongoMb: 327.4,
  supabaseLoadS: 75.6,
  mongoLoadS: 399.8,
  enginesMatch: "10/10",
  deaths: 3676756,
  deathRatePct: 4.79,
};

export const CLEANING_RULES_PART1 = [
  { problem: "Outlier de VAL_TOT (IQR por procedimento)", rows: 4673037, decision: "marcado, não removido" },
  { problem: "Outlier de DIAS_PERM (IQR por procedimento)", rows: 2829313, decision: "marcado" },
  { problem: "RACA_COR = 99 (sem informação)", rows: 2778438, decision: "categoria ignorado" },
  { problem: "AIH de longa permanência (IDENT=5)", rows: 417700, decision: "fora das contagens" },
  { problem: "DIAS_PERM ≠ saída − entrada", rows: 413848, decision: "mantido o valor informado" },
  { problem: "VAL_TOT ≤ 0", rows: 124309, decision: "nulo nas médias" },
  { problem: "Idade inválida (> 120 anos ou código 0)", rows: 454, decision: "faixa ignorado" },
  { problem: "CID U09/U10 fora da tabela TabWin", rows: 184, decision: "capítulo XXII" },
];

export const SOURCES = [
  { id: "DATASUS", title: "DATASUS · SIH/RD", body: "Parte 1: 972 arquivos .dbc (27 UFs × 36 meses, 2022–2024). Parte 2: 1.860 arquivos (27 UFs × 69 meses, jan/2021–set/2026; 3 ausentes no FTP). Cada linha é uma AIH paga pelo SUS.", detail: "FTP ftp.datasus.gov.br · TabWin (.cnv) para CID-10 e municípios" },
  { id: "IBGE", title: "IBGE · SIDRA", body: "População municipal (Censo 2022, estimativa 2024; 2023 interpolada) e malhas territoriais.", detail: "API SIDRA · geobr" },
  { id: "IPCA", title: "IPCA · IBGE", body: "Índice de preços usado para deflacionar o valor aprovado (VAL_TOT) a preços de dez/2024 na Parte 1 e de set/2026 na Parte 2.", detail: "SIDRA tabela 1737" },
];

export const STATE_RATE_2024 = {
  PR: 8609.8, SC: 8056.8, RO: 7694.9, MS: 7477.8, ES: 7473.4, RS: 7372.3, MG: 7300.0, MA: 7169.5, PE: 6915.5,
  AP: 6864.4, TO: 6721.0, GO: 6694.8, DF: 6506.3, MT: 6431.9, PA: 6421.5, BA: 6391.2, AC: 6318.4, PB: 6308.8,
  CE: 6305.8, PI: 6285.4, RN: 6245.3, SP: 6059.8, RR: 5382.6, AM: 5363.0, AL: 5350.2, RJ: 5197.9, SE: 5150.9,
};

export const STATE_ADMISSIONS_2024 = {
  SP: 2785887, MG: 1556556, PR: 1018083, BA: 949123, RJ: 895065, RS: 827906, PE: 659675, SC: 649252, CE: 582253,
  PA: 556379, MA: 502654, GO: 492098, PB: 261504, ES: 306567, MT: 246755, AM: 229601, MS: 216997, RN: 215218,
  PI: 212174, DF: 194071, AL: 172281, RO: 134370, SE: 118012, TO: 106013, AC: 55642, AP: 55110, RR: 38582,
};

export const ANNUAL_TOTALS = [
  { year: 2021, admissions: 11481942, rate: 5382.6 },
  { year: 2022, admissions: 12377318, rate: 6094.8 },
  { year: 2023, admissions: 13215246, rate: 6358.6 },
  { year: 2024, admissions: 14037828, rate: 6603.4 },
  { year: 2025, admissions: 14513314, rate: 6800.3 },
];

export const MONTHLY_AVERAGE = [
  1033727, 1008539, 1089608, 1085645, 1126022, 1105858, 1132245, 1141802, 1118359, 1123632, 1087806, 1071885,
];

export const MONTH_NAMES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export const TOP_CHAPTERS_BY_REGION = {
  "Norte": [["XV", "Gravidez, parto e puerpério", 1388968], ["XIX", "Lesões e causas externas", 667047], ["XI", "Aparelho digestivo", 550885], ["X", "Aparelho respiratório", 539318], ["I", "Infecciosas e parasitárias", 531690]],
  "Nordeste": [["XV", "Gravidez, parto e puerpério", 3406339], ["XIX", "Lesões e causas externas", 1894216], ["XI", "Aparelho digestivo", 1693923], ["X", "Aparelho respiratório", 1570076], ["I", "Infecciosas e parasitárias", 1505605]],
  "Centro-Oeste": [["XV", "Gravidez, parto e puerpério", 938017], ["XIX", "Lesões e causas externas", 714074], ["XI", "Aparelho digestivo", 511700], ["X", "Aparelho respiratório", 486714], ["IX", "Aparelho circulatório", 446336]],
  "Sudeste": [["XV", "Gravidez, parto e puerpério", 3823350], ["XIX", "Lesões e causas externas", 2795910], ["IX", "Aparelho circulatório", 2767570], ["XI", "Aparelho digestivo", 2659167], ["X", "Aparelho respiratório", 2334364]],
  "Sul": [["XV", "Gravidez, parto e puerpério", 1484631], ["IX", "Aparelho circulatório", 1262424], ["XIX", "Lesões e causas externas", 1248304], ["XI", "Aparelho digestivo", 1218034], ["X", "Aparelho respiratório", 1182552]],
};

export const AGE_SEX = [
  ["0-4", 2586209, 3187655, 1.71, 1.66],
  ["5-9", 768301, 1116345, 0.40, 0.32],
  ["10-14", 592266, 816191, 0.58, 0.50],
  ["15-19", 2295947, 857971, 0.28, 1.20],
  ["20-29", 8058419, 2396608, 0.30, 1.71],
  ["30-39", 5991141, 2755954, 0.78, 2.47],
  ["40-49", 3973958, 3298601, 2.41, 3.87],
  ["50-59", 3658094, 3931293, 4.72, 5.98],
  ["60-69", 3878139, 4460939, 7.46, 8.49],
  ["70-79", 3163802, 3415815, 11.15, 12.07],
  ["80+", 2462055, 1959306, 18.90, 18.97],
];

export const PANDEMIC_SHIFT = [
  { chapter: "I", label: "Infecciosas e parasitárias", y2021: 1784995, y2025: 841973, change: -52.83 },
  { chapter: "X", label: "Aparelho respiratório", y2021: 773653, y2025: 1424267, change: 84.10 },
];

export const ELECTIVE_SHARE = [
  { year: 2021, elective: 15.87, urgent: 83.40 },
  { year: 2022, elective: 21.61, urgent: 77.70 },
  { year: 2023, elective: 24.49, urgent: 74.83 },
  { year: 2024, elective: 26.85, urgent: 72.55 },
  { year: 2025, elective: 27.38, urgent: 72.05 },
];

export const TOP_FLOWS = [
  ["GO", "DF", 232368], ["BA", "PE", 44689], ["MG", "SP", 35326], ["MA", "PI", 32870], ["PE", "BA", 28486],
  ["SC", "PR", 16326], ["PR", "SC", 13972], ["PA", "AP", 13395], ["BA", "SE", 12061], ["SP", "MG", 11664],
  ["GO", "SP", 11507], ["MG", "DF", 11379], ["PB", "PE", 11335], ["MS", "PR", 11309], ["AM", "AC", 9579],
];

export const REGIONS = {
  "Norte": ["AC", "AM", "AP", "PA", "RO", "RR", "TO"],
  "Nordeste": ["AL", "BA", "CE", "MA", "PB", "PE", "PI", "RN", "SE"],
  "Centro-Oeste": ["DF", "GO", "MS", "MT"],
  "Sudeste": ["ES", "MG", "RJ", "SP"],
  "Sul": ["PR", "RS", "SC"],
};

export const REGION_COLORS = {
  "Norte": 0x5ad6a0,
  "Nordeste": 0x53d9e8,
  "Centro-Oeste": 0x9279dc,
  "Sudeste": 0x42a5d8,
  "Sul": 0xf1f5f9,
};

export const STAR_SCHEMA = {
  fact: {
    name: "fato_internacao",
    rows: "76.685.601 linhas (Parte 2) · grão: uma AIH",
    columns: ["id_internacao", "id_tempo", "id_municipio_res", "id_municipio_hosp", "id_cid_capitulo", "id_faixa_etaria", "id_carater", "sexo", "val_tot_real", "dias_perm", "obito"],
  },
  dimensions: [
    { key: "tempo", label: "Tempo", table: "dim_tempo", rows: "69 linhas", columns: ["id_tempo (AAAAMM)", "ano", "mes", "trimestre", "nome_mes"] },
    { key: "municipio", label: "Município", table: "dim_municipio", rows: "5.573 linhas", columns: ["id_municipio", "nome", "uf", "regiao", "lat / lon"] },
    { key: "doenca", label: "Doença", table: "dim_cid_capitulo", rows: "22 capítulos", columns: ["id_cid_capitulo", "capitulo", "descricao"] },
    { key: "faixa", label: "Faixa etária", table: "dim_faixa_etaria", rows: "12 faixas", columns: ["id_faixa_etaria", "faixa", "ordem"] },
    { key: "sexo", label: "Sexo", table: "sexo (atributo na fato)", rows: "M · F · I", columns: ["dimensão degenerada", "guardada na própria fato"] },
  ],
  extra: { table: "dim_carater", rows: "7 linhas", note: "eletivo, urgência e tipos de acidente" },
};

export const CLUSTER_NODES = [
  { name: "NameNode", role: "HDFS · metadados", memory: "1 GB" },
  { name: "DataNode 1", role: "HDFS · blocos", memory: "768 MB" },
  { name: "DataNode 2", role: "HDFS · blocos", memory: "768 MB" },
  { name: "ResourceManager", role: "YARN", memory: "768 MB" },
  { name: "NodeManager", role: "YARN · 4 executores", memory: "6,5 GB" },
  { name: "client", role: "driver Spark · Jupyter", memory: "3 GB" },
];
