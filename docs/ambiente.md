# Ambiente da etapa 2

## Host

- 8 cores, 17 GB de RAM (cerca de 7 GB livres com o sistema em uso).
- Docker Compose com uma única imagem (`sih-hadoop-spark:latest`, ~4,9 GB) que roda os 6 serviços.

## Versões (conferidas dentro do container `client`)

| Componente | Versão |
|---|---|
| Hadoop | 3.4.3 |
| Spark / PySpark | 4.0.1 (Scala 2.13.16) |
| Java | OpenJDK 17.0.21.1 |
| Python | 3.12.3 (venv, Ubuntu noble) |

## Containers

| Serviço | Papel | `mem_limit` | Cores |
|---|---|---|---|
| namenode | HDFS NameNode | 1 GB | compartilhados (sem limite de CPU) |
| datanode1 | HDFS DataNode | 768 MB | compartilhados |
| datanode2 | HDFS DataNode | 768 MB | compartilhados |
| resourcemanager | YARN ResourceManager | 768 MB | compartilhados |
| nodemanager | YARN NodeManager (roda os executors) | 6,5 GB | 6 vcores do YARN |
| client | driver Spark, Jupyter, history server, `/work` = repositório | 3 GB | compartilhados |

Nenhum container tem limite de CPU no compose; os 8 cores do host são divididos entre todos. O único teto de núcleos é o do YARN (6 vcores).

## Portas e UIs

| Serviço | URL |
|---|---|
| HDFS NameNode | http://localhost:9870 |
| YARN ResourceManager | http://localhost:8088 |
| Spark UI (job em execução, driver no client) | http://localhost:4040 |
| Spark History Server | http://localhost:18080 |
| Jupyter (só localhost) | http://127.0.0.1:8888 |

## HDFS

- `dfs.replication = 2` (2 datanodes), `dfs.blocksize = 128m`.
- Camadas do data lake: `/datalake/bronze`, `/datalake/silver`, `/datalake/gold`.
- Permissões desligadas (`dfs.permissions.enabled=false`), é ambiente de estudo.

## YARN e Spark

- NodeManager: `yarn.nodemanager.resource.memory-mb = 6144`, `cpu-vcores = 6`, `yarn.scheduler.maximum-allocation-mb = 6144`, verificação de vmem desligada.
- Spark (`docker/spark-defaults.conf`): executor 896m / 1 core / overhead 384m (4 x 1280 MB + AM cabem nos 6144 MB do NM; o `yarn.scheduler.minimum-allocation-mb` é 128 pra não arredondar o pedido pra 2048), driver 2g, event log em `hdfs:///spark-events` (lido pelo history server).
- Exemplo: `spark-submit --master yarn --num-executors 2 /work/docker/smoke.py`.

## Memória

- A soma dos `mem_limit` dá cerca de 12,8 GB, mas o uso ocioso fica em ~1,5 GB.
- O pico real é aproximadamente: containers do NodeManager (até 6144 MB) + driver no client (2g + overhead) + ~1,5 GB de daemons, ou seja, ~10 GB. Neste host (17 GB, ~7 GB livres) cabem 4 executors de 896m (+384m de overhead) em modo client; em modo cluster o driver de 2g não cabe junto.
- Em máquinas menores:
  - baixar `yarn.nodemanager.resource.memory-mb` e `yarn.scheduler.maximum-allocation-mb` (ex.: 3072) em `docker/hadoop/yarn-site.xml` e o `mem_limit` do nodemanager (valor do NM + 512m);
  - baixar `spark.driver.memory` (1g) e o `mem_limit` do client (2g);
  - usar `--num-executors 2`.
- Sintoma de pedir mais do que o NodeManager tem: o job fica em `ACCEPTED` para sempre, sem erro. Se acontecer, confira o pedido (executors x (memória + overhead)) contra o `memory-mb` do NM.

## Cache opcional de wheels

`docker/wheels/` guarda wheels cp312 para o build não depender de rede rápida. Só o `.gitkeep` vai pro git. Vazio, o pip baixa do PyPI normalmente. Para encher: `pip download --only-binary=:all: --python-version 3.12 --platform manylinux2014_x86_64 -d docker/wheels -r docker/requirements-cluster.txt`.

## Serviços em nuvem

| Serviço | Plano | Região | Acesso |
|---|---|---|---|
| Supabase (PostgreSQL 17.12) | Free | AWS us-west-2 (Oregon) | session pooler, porta 5432 |
| MongoDB Atlas | M0 | AWS sa-east-1 (São Paulo) | `mongodb+srv` |

- Atlas, usuários: `loader` (readWrite em `dw_sihsus`, usado na carga) e `dashboard` (somente leitura, usado pelo Streamlit).
- Atlas, lista de IPs: o IP do host e `0.0.0.0/0`. O `0.0.0.0/0` é necessário porque o Streamlit Community Cloud não tem IP fixo. O custo é deixar o cluster alcançável de qualquer IP, protegido só por usuário e senha; por isso o usuário do dashboard é só leitura e as credenciais ficam em `secrets.toml` (fora do git).
- Supabase Free pausa o projeto após 7 dias sem atividade; é preciso reativar no painel antes de apresentar.
- Cotas: Supabase 500 MB de banco, Atlas M0 512 MB. Meta: manter cada um em até 400 MB.
- Assimetria de latência: o Supabase está longe (Oregon) e o Atlas perto (São Paulo). Isso pesa nos benchmarks E9/E10, então comparar tempos de consulta sem considerar a rede engana.

## Credenciais

- `.env` (fora do git): modelo em `.env.example`. Chaves `SUPABASE_DB_URL`/`SUPABASE_RO_URL`, `MONGO_URI`/`MONGO_RO_URI`, `MONGO_DB`. `SUPABASE_RO_URL` é preenchida na fase 5.
- Streamlit: `.streamlit/secrets.toml` (ignorado) a partir de `.streamlit/secrets.toml.example`.
- Conectividade testada a partir do container `client`: Supabase `SELECT 1`, Atlas `ping` com o usuário de escrita e com o de leitura, todos ok.
