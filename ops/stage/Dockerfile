FROM python:3.12.16-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64 AS runtime
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
COPY ops/local-backend/requirements.lock.txt /app/requirements.lock.txt
RUN pip install --no-cache-dir --no-compile --require-hashes --only-binary=:all: -r requirements.lock.txt
COPY vendor/fanfy /app/vendor/fanfy
COPY backend /app/backend
# Не включаем local_session.py и инструменты выдачи сессий в stage-образ.
COPY ops/local-backend/bootstrap.py ops/local-backend/fixtures.json ops/local-backend/healthcheck.py ops/local-backend/relay.py /app/ops/local-backend/
COPY ops/stage/bootstrap.py ops/stage/relay.py /app/ops/stage/
CMD ["python", "-B", "ops/stage/bootstrap.py"]

FROM runtime AS tests
COPY ops/stage/test_stage.py /app/ops/stage/test_stage.py
RUN python -B -m unittest discover -s ops/stage -p "test_*.py" -v

FROM runtime AS production
