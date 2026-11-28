#!/bin/bash
set -e
case "$ROLE" in
  namenode)
    [ -d /hadoop/dfs/name/current ] || hdfs namenode -format -nonInteractive -force
    exec hdfs namenode ;;
  datanode) exec hdfs datanode ;;
  resourcemanager) exec yarn resourcemanager ;;
  nodemanager) exec yarn nodemanager ;;
  client)
    # history server precisa do diretório de eventos antes de subir
    until hdfs dfs -mkdir -p /spark-events 2>/dev/null; do sleep 3; done
    spark-class org.apache.spark.deploy.history.HistoryServer > /proc/1/fd/1 2>&1 &
    exec jupyter notebook --ip=0.0.0.0 --port=8888 --no-browser --allow-root \
      --NotebookApp.token='' --ServerApp.token='' --notebook-dir=/work ;;
  *) exec "$@" ;;
esac
