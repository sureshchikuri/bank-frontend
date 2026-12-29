FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app
COPY pom.xml .
COPY src src
RUN mvn -B -DskipTests package
FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /app/target/bank-new-service-*.jar /app/bank.jar
USER 10001
ENTRYPOINT ["java","-jar","/app/bank.jar"]
