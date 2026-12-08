# Пакет данных, не исполняемый контейнер: Hermes извлекает файлы через docker cp.
FROM scratch
COPY compose.stage.yaml release.env /
