from pyspark.sql import SparkSession

spark = SparkSession.builder.appName("smoke").getOrCreate()
spark.range(10_000_000).write.mode("overwrite").parquet("hdfs:///tmp/smoke")
print(spark.read.parquet("hdfs:///tmp/smoke").count())
spark.stop()
