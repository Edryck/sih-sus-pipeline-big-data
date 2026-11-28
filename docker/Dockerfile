# estágio só pra baixar o hadoop; mesmas linhas de antes pra aproveitar o cache do build
FROM eclipse-temurin:17-jdk AS hadoop

ARG HADOOP_VERSION=3.4.3
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv curl procps \
 && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://archive.apache.org/dist/hadoop/common/hadoop-${HADOOP_VERSION}/hadoop-${HADOOP_VERSION}.tar.gz \
    | tar -xz -C /opt && ln -s /opt/hadoop-${HADOOP_VERSION} /opt/hadoop \
 && rm -rf /opt/hadoop/share/doc

# noble traz python 3.12; a tag 17-jdk já é ubuntu 26.04 com 3.14, sem wheel de pyarrow 21
FROM eclipse-temurin:17-jdk-noble
ARG HADOOP_VERSION=3.4.3
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv curl procps \
 && rm -rf /var/lib/apt/lists/*
COPY --from=hadoop /opt/hadoop-${HADOOP_VERSION} /opt/hadoop-${HADOOP_VERSION}
RUN ln -s /opt/hadoop-${HADOOP_VERSION} /opt/hadoop

# docker/wheels é cache opcional (rede lenta); vazio, o pip baixa do PyPI
COPY docker/wheels/ /tmp/wheels/
COPY docker/requirements-cluster.txt /work-requirements.txt
RUN python3 -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir --retries 10 --timeout 120 --find-links /tmp/wheels -r /work-requirements.txt \
 && rm -rf /tmp/wheels

ENV HADOOP_HOME=/opt/hadoop \
    HADOOP_CONF_DIR=/opt/hadoop/etc/hadoop \
    YARN_CONF_DIR=/opt/hadoop/etc/hadoop \
    PYSPARK_PYTHON=python3 \
    PYSPARK_DRIVER_PYTHON=python3 \
    PATH=/opt/venv/bin:/opt/hadoop/bin:/opt/hadoop/sbin:$PATH
# spark vem do próprio pyspark do pip, assim driver e executores usam a mesma versão
RUN ln -s "$(python3 -c 'import pyspark, os; print(os.path.dirname(pyspark.__file__))')" /opt/spark
ENV SPARK_HOME=/opt/spark PATH=/opt/spark/bin:$PATH

COPY docker/hadoop/ /opt/hadoop/etc/hadoop/
COPY docker/spark-defaults.conf /opt/spark/conf/spark-defaults.conf
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

WORKDIR /work
ENTRYPOINT ["/entrypoint.sh"]
